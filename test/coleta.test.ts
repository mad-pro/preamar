import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalogo } from '../src/coleta/catalogo.ts';
import { lerFonte, semearFontes, tituloDeLancamento, type Fonte } from '../src/coleta/coletor.ts';
import { enderecoCanonico, enderecoLimpo } from '../src/coleta/endereco.ts';
import { lerAgregado, lerFeed } from '../src/coleta/leitor.ts';
import { ErroDeRede, type Buscador, type RespostaRede } from '../src/rede.ts';
import { dataLocal } from '../src/tempo.ts';
import { AGORA, bancoNovo, em, fonte } from './apoio.ts';

const rss = (itens: string) => `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>Jornal &amp; Cia</title><link>https://jornal.com/</link>${itens}</channel></rss>`;
const item = (t: string, extra = '', link = `https://jornal.com/${encodeURIComponent(t)}`) => `<item><title>${t}</title><link>${link}</link>${extra}</item>`;
const resposta = (texto: string, p: Partial<RespostaRede> = {}): RespostaRede => ({ status: 200, url: '', cabecalhos: {}, texto, ...p });

test('lê RSS com CDATA, entidades e HTML sem deixar marcação passar', () => {
  const { titulo, itens } = lerFeed(rss(item('<![CDATA[IA &amp; <b>escola</b>]]>', '<pubDate>Fri, 18 Dec 2026 10:00:00 GMT</pubDate><description>&lt;p&gt;Um &lt;a href="https://fonte.com/x?utm_source=a"&gt;texto&lt;/a&gt;&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;</description>', '/noticia?utm_campaign=z&amp;id=3')), 'https://jornal.com/feed');
  assert.equal(titulo, 'Jornal & Cia');
  assert.equal(itens[0]!.titulo, 'IA & escola');
  assert.equal(itens[0]!.url, 'https://jornal.com/noticia?id=3');
  assert.equal(itens[0]!.trecho, 'Um texto');
  assert.deepEqual(itens[0]!.ligacoes, ['fonte.com/x']);
  assert.equal(itens[0]!.publicadaEm!.toISOString(), '2026-12-18T10:00:00.000Z');
});

test('lê Atom e escolhe o link da página', () => {
  const { itens } = lerFeed('<feed xmlns="http://www.w3.org/2005/Atom"><title>X</title><link rel="self" href="https://x.dev/feed"/><link href="https://x.dev/"/><entry><id>1</id><title type="html">A &amp;amp; B</title><link rel="edit" href="https://x.dev/e"/><link rel="alternate" href="https://x.dev/a"/><updated>2026-12-18T01:00:00Z</updated></entry></feed>', 'https://x.dev/feed');
  assert.deepEqual([itens[0]!.url, itens[0]!.titulo], ['https://x.dev/a', 'A & B']);
});

test('conteúdo que não é feed e link perigoso são recusados', () => {
  assert.throws(() => lerFeed('<html><body>oi</body></html>', 'https://x.com'));
  assert.throws(() => lerFeed('{"a":1}', 'https://x.com'));
  assert.equal(lerFeed(rss(item('Oi', '', 'javascript:alert(1)')), 'https://x.com').itens.length, 0);
  const bomba = `<!DOCTYPE r [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]>${rss(item('&b;&b;'))}`;
  assert.ok(lerFeed(bomba, 'https://x.com').itens[0]!.titulo.length < 20, 'entidade declarada não é expandida');
});

test('agregado separa o veículo do título', () => {
  const [i] = lerAgregado(rss(item('Escola adota IA - Diário do Vale', '<source url="https://vale.com">Diário do Vale</source><description>lixo</description>')), 'https://news.google.com/rss');
  assert.deepEqual([i!.titulo, i!.autor, i!.trecho], ['Escola adota IA', 'Diário do Vale', '']);
});

test('lançamento leva o nome do projeto e versão de teste fica de fora', () => {
  assert.equal(tituloDeLancamento('v2.1.353', 'Claude Code'), 'Claude Code 2.1.353');
  assert.equal(tituloDeLancamento('rust-v0.60.0', 'Codex'), 'Codex 0.60.0');
  assert.equal(tituloDeLancamento('n8n@1.2.0', 'n8n'), 'n8n 1.2.0');
  for (const t of ['0.61.0-alpha.3', 'v1.0.0-rc1', 'v2.0.0-beta', 'nightly']) assert.equal(tituloDeLancamento(t, 'X'), null, t);
});

test('endereço canônico ignora rastreio, www e barra final', () => {
  assert.equal(enderecoCanonico('http://www.Site.com/a/?utm_source=x&b=2&a=1#topo'), 'site.com/a?a=1&b=2');
  assert.equal(enderecoLimpo('https://ft.com/c/1?syn-25a6b1a6=1'), 'https://ft.com/c/1');
  assert.equal(enderecoCanonico('mailto:a@b.com'), null);
});

test('leitura da fonte: novidade, repetição, data errada, sem data, 304 e erro', async () => {
  const db = bancoNovo();
  const id = fonte(db, { url: 'https://jornal.com/feed' });
  const ver = () => db.um<Fonte>('select * from fontes where id = ?', id)!;
  let agora = AGORA;
  let proxima: () => RespostaRede = () => resposta('');
  const pedidos: Record<string, string>[] = [];
  const buscar: Buscador = async (_u, o) => { pedidos.push(o?.cabecalhos ?? {}); return proxima(); };
  const ler = () => lerFonte({ db, buscar, agora: () => agora }, ver());
  const data = (d: Date) => `<pubDate>${d.toUTCString()}</pubDate>`;

  proxima = () => resposta(rss(item('Nova', data(em(-1))) + item('Velha', data(em(-24 * 40))) + item('Sem data') + item('Do futuro', data(em(24 * 9)))), { cabecalhos: { etag: '"1"' } });
  assert.equal((await ler()).novas, 1, 'na primeira leitura, item sem data confiável não é novidade');
  proxima = () => resposta(rss(item('Nova', data(em(-1))) + item('Sem data') + item('Outra sem data')));
  agora = em(1);
  assert.equal((await ler()).novas, 1);
  assert.equal(pedidos[1]!['if-none-match'], '"1"');
  assert.equal(db.um<{ data_estimada: number }>("select data_estimada from publicacoes where titulo = 'Outra sem data'")!.data_estimada, 1);

  proxima = () => resposta('', { status: 304 });
  assert.equal((await ler()).situacao, 'sem-novidade');
  proxima = () => resposta('', { status: 429, cabecalhos: { 'retry-after': '7200' } });
  assert.equal((await ler()).situacao, 'erro');
  assert.equal(ver().proxima_em, new Date(agora.getTime() + 7_200_000).toISOString(), 'respeita o tempo pedido pelo site');
  let falhou = false;
  const instavel: Buscador = async () => { if (!falhou) { falhou = true; throw new ErroDeRede('conexao', 'caiu'); } return resposta('', { status: 304 }); };
  assert.equal((await lerFonte({ db, buscar: instavel, agora: () => agora }, ver())).situacao, 'sem-novidade', 'tenta de novo na falha passageira');
  assert.equal(ver().falhas, 0);
});

test('fonte que só informa o dia mantém o dia certo em Brasília', async () => {
  const db = bancoNovo();
  const id = fonte(db, { url: 'https://jornal.com/feed' });
  const buscar: Buscador = async () => resposta(rss(item('Só o dia', '<pubDate>Thu, 17 Dec 2026 00:00:00 GMT</pubDate>')));
  await lerFonte({ db, buscar, agora: () => AGORA }, db.um<Fonte>('select * from fontes where id = ?', id)!);
  const p = db.um<{ publicada_em: string; data_estimada: number }>('select * from publicacoes')!;
  assert.deepEqual([dataLocal(new Date(p.publicada_em)), p.data_estimada], ['2026-12-17', 2]);
});

test('catálogo: chaves e endereços únicos, e a escolha do painel é respeitada', () => {
  assert.equal(new Set(catalogo.map((f) => f.chave)).size, catalogo.length);
  assert.equal(new Set(catalogo.map((f) => enderecoCanonico(f.url))).size, catalogo.length);
  const db = bancoNovo();
  semearFontes(db, AGORA);
  const ativas = () => db.um<{ n: number }>('select sum(ativa) n from fontes')!.n;
  assert.equal(ativas(), catalogo.filter((f) => !f.desligada).length);
  db.rodar("update fontes set ativa = 0 where chave = 'openai'");
  db.rodar("update fontes set ativa = 1 where chave = 'venturebeat'");
  const antes = ativas();
  semearFontes(db, AGORA);
  assert.equal(ativas(), antes);
});
