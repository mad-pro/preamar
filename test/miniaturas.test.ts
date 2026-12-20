import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import sharp from 'sharp';
import { lerFeed } from '../src/coleta/leitor.ts';
import { nomeDoAgente, permite, podeLer, regrasDoRobots } from '../src/coleta/robots.ts';
import { unir } from '../src/historias/agrupar.ts';
import { capaDaPagina, carregarSharp, ehFoto, encolher, limparMiniaturas, Miniaturas, prepararMiniaturas } from '../src/imagens/miniaturas.ts';
import { pedir, type Buscador, type RespostaRede } from '../src/rede.ts';
import { AGORA, bancoNovo, em, historia } from './apoio.ts';
import { subir } from './servidor.ts';

const foto = (largura: number, altura: number, cor: string) => sharp({ create: { width: largura, height: altura, channels: 3, background: cor } }).jpeg().toBuffer();
const resposta = (url: string, status: number, texto = '', tipo = 'text/plain'): RespostaRede => ({ status, url, cabecalhos: { 'content-type': tipo }, texto });

test('imagem do feed: mídia, miniatura, anexo e a primeira foto do texto que não é ícone', () => {
  const rss = `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>T</title><link>https://jornal.com.br/</link>
    <item><title>Um</title><link>https://jornal.com.br/1</link><media:content url="https://cdn.jornal.com.br/a-140.jpg" medium="image" width="140"/><media:content url="https://cdn.jornal.com.br/a.jpg" medium="image" width="460"/></item>
    <item><title>Dois</title><link>https://jornal.com.br/2</link><media:group><media:thumbnail url="https://i.ytimg.com/vi/x/hq.jpg"/></media:group></item>
    <item><title>Três</title><link>https://jornal.com.br/3</link><enclosure url="https://jornal.com.br/c.png" type="image/png" length="1"/></item>
    <item><title>Quatro</title><link>https://jornal.com.br/4</link><content:encoded><![CDATA[<img src="https://contador.com/x.gif" width="1" height="1"><img src="/fotos/d.webp" width="800">]]></content:encoded></item>
    <item><title>Cinco</title><link>https://jornal.com.br/5</link><description><![CDATA[<img src="https://jornal.com.br/logo.svg"> só texto]]></description><enclosure url="https://jornal.com.br/e.mp3" type="audio/mpeg" length="1"/></item>
  </channel></rss>`;
  assert.deepEqual(lerFeed(rss, 'https://jornal.com.br/feed').itens.map((i) => i.imagem), [
    'https://cdn.jornal.com.br/a.jpg', 'https://i.ytimg.com/vi/x/hq.jpg', 'https://jornal.com.br/c.png', 'https://jornal.com.br/fotos/d.webp', null,
  ]);
  const atom = '<feed xmlns="http://www.w3.org/2005/Atom"><title>A</title><link href="https://blog.com/"/><entry><title>X</title><id>x</id><link href="https://blog.com/x"/><link rel="enclosure" type="image/jpeg" href="https://blog.com/x.jpg"/></entry></feed>';
  assert.equal(lerFeed(atom, 'https://blog.com/feed').itens[0]!.imagem, 'https://blog.com/x.jpg');
});

test('robots.txt: vale o grupo com o nosso nome, a regra mais longa e, no empate, a que permite', () => {
  const texto = `# comentário
User-agent: *
Disallow: /

User-agent: Outro
user-agent: FEED-READER
Disallow: /noticias/  # fim de linha
Allow: /noticias/aberta$
Disallow: /fotos/
Allow: /fotos/*.jpg$
Disallow: /p
Allow: /p
Disallow: /pq
Sitemap: https://site.com/mapa.xml`;
  const regras = regrasDoRobots(texto, nomeDoAgente('feed-reader/1.0'));
  for (const [caminho, pode] of [
    ['/', true], ['/noticias/x', false], ['/noticias/aberta', true], ['/noticias/aberta2', false], ['/noticias/foto.jpg', false], ['/fotos/a.jpg', true], ['/fotos/a.jpg?w=1', false], ['/fotos/a.png', false],
    ['/p', true], ['/pq', false], ['/pr', true],
  ] as const) assert.equal(permite(regras, caminho), pode, caminho);
  assert.equal(permite(regrasDoRobots('User-agent: *\nDisallow: /', 'feed-reader'), '/qualquer'), false, 'sem grupo nosso, vale o *');
  assert.equal(permite(regrasDoRobots('User-agent: OutroBot\nDisallow: /', 'feed-reader'), '/x'), true, 'regra para outro leitor não vale para nós');
  assert.equal(nomeDoAgente('Mozilla/5.0 (compatible; feed-reader/1.0)'), 'mozilla');
});

test('robots.txt: sem arquivo pode, servidor com erro não pode, e a resposta fica guardada por um dia', async () => {
  const db = bancoNovo();
  let agora = AGORA;
  const pedidos: string[] = [];
  const status: Record<string, number> = { 'https://sem.com': 404, 'https://quebrado.com': 503, 'https://regras.com': 200 };
  const buscar: Buscador = async (url) => {
    pedidos.push(url);
    return resposta(url, status[new URL(url).origin]!, 'User-agent: *\nDisallow: /fechado');
  };
  const ctx = { db, buscar, agora: () => agora, agente: 'feed-reader/1.0' };
  assert.equal(await podeLer(ctx, 'https://sem.com/a'), true);
  assert.equal(await podeLer(ctx, 'https://quebrado.com/a'), false);
  assert.deepEqual([await podeLer(ctx, 'https://regras.com/aberto'), await podeLer(ctx, 'https://regras.com/fechado/1')], [true, false]);
  assert.equal(pedidos.length, 3, 'um pedido por site');
  agora = new Date(AGORA.getTime() + 2 * 3_600_000);
  await podeLer(ctx, 'https://quebrado.com/b');
  await podeLer(ctx, 'https://sem.com/b');
  assert.equal(pedidos.length, 4, 'o site com erro é consultado de novo depois de uma hora; o outro, só no dia seguinte');
});

test('a capa que a página oferece para quem compartilha o link', () => {
  assert.equal(capaDaPagina('<head><meta content="https://img.site.com/a.jpg?w=1200&amp;h=630" property="og:image"></head>', 'https://site.com/n/1'), 'https://img.site.com/a.jpg?w=1200&h=630');
  assert.equal(capaDaPagina('<meta name="twitter:image" content="/capas/b.png"><meta property="og:title" content="x">', 'https://site.com/n/1'), 'https://site.com/capas/b.png');
  assert.equal(capaDaPagina('<meta property="og:image" content="data:image/png;base64,AAAA">', 'https://site.com/'), null);
  assert.equal(capaDaPagina('<p>sem capa</p>', 'https://site.com/'), null);
});

test('só foto vira miniatura: 640 por 360, sem ícone, faixa nem SVG', async () => {
  const s = (await carregarSharp())!;
  const r = await encolher(s, await foto(1600, 900, '#1c6f8c'));
  assert.ok(r && r.chave.length === 32 && ehFoto(r.dados));
  const m = await sharp(r.dados).metadata();
  assert.deepEqual([m.format, m.width, m.height], ['webp', 640, 360]);
  for (const [w, h] of [[200, 120], [2400, 300], [400, 900]] as const) assert.equal(await encolher(s, await foto(w, h, '#000000')), null, `${w} × ${h}`);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="700"><rect width="1200" height="700"/></svg>');
  assert.equal(ehFoto(svg), false);
  assert.equal(await encolher(s, svg), null);
  assert.equal(await encolher(s, Buffer.from('não é imagem')), null);
});

test('a rede devolve a imagem em bytes quando pedido', async () => {
  const srv: Server = createServer((_req, res) => res.writeHead(200, { 'content-type': 'image/jpeg' }).end(Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x80])));
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  after(() => srv.close());
  const r = await pedir(new URL(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/f.jpg`), {}, 1000, AbortSignal.timeout(4000), true);
  assert.deepEqual([r.texto, [...r.bytes!]], ['', [0xff, 0xd8, 0xff, 0x00, 0x80]]);
});

test('prepara a miniatura do feed, a da capa quando o site permite, e nunca a arte repetida', async () => {
  const db = bancoNovo();
  const guarda = new Miniaturas(':memory:');
  const imagens = new Map([['https://cdn.um.com/a.jpg', await foto(1200, 700, '#1c6f8c')], ['https://cdn.dois.com/capa.jpg', await foto(1000, 600, '#a3125c')]]);
  const generica = await foto(900, 500, '#14212b');
  const pedidos: string[] = [];
  const buscar: Buscador = async (url, o = {}) => {
    pedidos.push(url);
    const u = new URL(url);
    if (u.pathname === '/robots.txt') return u.hostname === 'fechado.com' ? resposta(url, 200, 'User-agent: *\nDisallow: /') : resposta(url, 404);
    if (u.hostname === 'dois.com') return resposta(url, 200, '<html><head><meta content="https://cdn.dois.com/capa.jpg" property="og:image"></head></html>', 'text/html');
    if (u.hostname === 'fechado.com') return resposta(url, 200, '<meta property="og:image" content="https://cdn.dois.com/capa.jpg">', 'text/html');
    const bytes = u.hostname === 'cdn.generica.com' ? generica : imagens.get(url);
    assert.ok(o.comoBytes, 'imagem é pedida em bytes');
    return bytes ? { ...resposta(url, 200, '', 'image/jpeg'), bytes } : resposta(url, 404);
  };
  const um = historia(db, 'Orbita mostra robô de cozinha em feira', { url: 'https://um.com/n', nome: 'Jornal Um', quando: em(-3) });
  db.rodar("update publicacoes set imagem = 'https://cdn.um.com/a.jpg' where historia_id = ?", um);
  const dois = historia(db, 'Padaria de Olinda testa forno com câmera', { url: 'https://dois.com/n', nome: 'Revista Dois', quando: em(-3) });
  const fechado = historia(db, 'Escola de Natal adota tablet de leitura', { url: 'https://fechado.com/n', quando: em(-3) });
  const ctx = { db, buscar, agora: () => AGORA, agente: 'feed-reader/1.0', guarda };
  assert.deepEqual(await prepararMiniaturas(ctx), { feitas: 2, sem: 1 });
  const ver = (id: number) => db.um<{ miniatura: string | null; miniatura_de: string | null }>('select miniatura, miniatura_de from historias where id = ?', id)!;
  assert.equal(ver(um).miniatura_de, 'Jornal Um');
  assert.equal(ver(dois).miniatura_de, 'Revista Dois');
  assert.ok(guarda.ler(ver(um).miniatura!) && guarda.ler(ver(dois).miniatura!));
  assert.equal(ver(fechado).miniatura, null);
  assert.ok(!pedidos.some((u) => u.startsWith('https://fechado.com/n')), 'a página do site que proíbe não é aberta');
  assert.deepEqual({ ...db.um<{ imagem: string; capa_lida: number }>('select imagem, capa_lida from publicacoes where historia_id = ?', dois) }, { imagem: 'https://cdn.dois.com/capa.jpg', capa_lida: 1 });
  assert.deepEqual(await prepararMiniaturas(ctx), { feitas: 0, sem: 0 }, 'a que falhou espera duas horas para tentar de novo');

  // Três notícias, três endereços, a mesma imagem: é arte de seção.
  const genericas = ['Lula visita fábrica de chips em Manaus', 'Feira de Caruaru ganha balança falante', 'Museu de Olinda restaura quadro com robô'].map((t, n) => {
    const id = historia(db, t, { url: `https://g${n}.com/n`, quando: em(-2) });
    db.rodar('update publicacoes set imagem = ? where historia_id = ?', `https://cdn.generica.com/${n}.jpg`, id);
    return id;
  });
  await prepararMiniaturas(ctx);
  assert.deepEqual(genericas.map((id) => ver(id).miniatura), [null, null, null]);
  assert.equal(db.um<{ n: number }>('select count(*) n from capas_genericas')!.n, 1);

  // Ao juntar duas, a que fica sem imagem herda a da outra. Imagem de notícia velha sai do arquivo.
  unir(db, fechado, um);
  assert.equal(ver(fechado).miniatura_de, 'Jornal Um');
  db.rodar('update historias set ultima_em = ? where id = ?', new Date(AGORA.getTime() - 100 * 86_400_000), fechado);
  assert.equal(limparMiniaturas(db, guarda, AGORA), 2, 'a da notícia velha e a arte genérica que tinha sido guardada');
  assert.equal(ver(fechado).miniatura, null);
});

test('a imagem só sai para quem pode ver a notícia, e aparece no cartão e na página', async () => {
  const s = await subir({}, { agora: () => AGORA });
  try {
    const ana = s.navegador();
    await ana.cadastrar('ana@teste.com', 'Ana');
    const bia = s.navegador();
    await bia.cadastrar('bia@teste.com', 'Bia');
    const idAna = s.db.um<{ id: number }>("select id from usuarios where email = 'ana@teste.com'")!.id;
    const geral = historia(s.db, 'Gemini aprende a ler notas fiscais amassadas', { nome: 'Jornal Um', quando: em(-1), peso: 5, nivel: 'oficial' });
    const propria = historia(s.db, 'Feira de Caruaru usa balança que fala', { quando: em(-1), dono: idAna });
    const sharpCarregada = (await carregarSharp())!;
    const [a, b] = [await encolher(sharpCarregada, await foto(1200, 700, '#1c6f8c')), await encolher(sharpCarregada, await foto(1200, 700, '#a3125c'))];
    for (const [id, m] of [[geral, a!], [propria, b!]] as const) {
      s.sistema.miniaturas!.guardar(m.chave, m.dados, AGORA);
      s.db.rodar("update historias set miniatura = ?, miniatura_de = 'Jornal Um' where id = ?", m.chave, id);
    }
    assert.equal((await s.navegador().abrir(`/miniaturas/${a!.chave}.webp`)).status, 303, 'sem conta, vai para o login');
    const r = await bia.abrir(`/miniaturas/${a!.chave}.webp`);
    assert.deepEqual([r.status, r.cabecalhos.get('content-type'), r.cabecalhos.get('cache-control')], [200, 'image/webp', 'private, max-age=31536000, immutable']);
    assert.equal((await bia.abrir(`/miniaturas/${b!.chave}.webp`)).status, 404, 'a imagem da fonte própria de outra pessoa não sai');
    assert.equal((await ana.abrir(`/miniaturas/${b!.chave}.webp`)).status, 200);
    for (const torto of ['/miniaturas/..%2F..%2Fetc.webp', `/miniaturas/${a!.chave}.png`, '/miniaturas/0123.webp']) assert.equal((await bia.abrir(torto)).status, 404, torto);
    assert.match((await bia.abrir(`/historias/${geral}`)).texto, /<figure class="capa-grande"><img src="\/miniaturas\/[a-f0-9]{32}\.webp"[^>]*alt=""[\s\S]*?Imagem: Jornal Um<\/figcaption>/);
    assert.match((await bia.abrir('/agora')).texto, /<article class="historia com-capa"[\s\S]*?<div class="capa"><img src="\/miniaturas\/[a-f0-9]{32}\.webp"[^>]*alt=""/);
  } finally {
    await s.fechar();
  }
});
