import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Agenda } from '../src/edicoes/agenda.ts';
import { agoraDe, edicaoPedida } from '../src/edicoes/leitura.ts';
import { itensDe, publicar, umaPorVeiculo, vezAtual, type FonteDoItem } from '../src/edicoes/publicar.ts';
import { agrupar, reunirPorPistas, unir } from '../src/historias/agrupar.ts';
import { estrearVigia, rodarVigias } from '../src/historias/vigias.ts';
import { gravarSintese, materialDe, RedacaoParada, redigir, type Redator, type Sintese } from '../src/redacao/redator.ts';
import { acervo, AGORA, bancoNovo, em, fonte, historia, publicacao } from './apoio.ts';

const sintese = (titulo: string, p: Partial<Sintese> = {}): Sintese => ({ titulo, resumo: 'A empresa contou o que mudou e quando começa a valer.', importa: 'Quem usa paga menos.', categoria: 'ferramentas', relevancia: 'media', ...p });
const redatorDe = (f: (titulo: string) => Sintese): Redator => ({ nome: 'teste', escrever: async (m) => f(m.fontes[0]!.titulo) });
const ctx = (db: ReturnType<typeof bancoNovo>, redator: Redator | null = null, agora = AGORA) => ({ db, redator, agora: () => agora });

test('publica uma vez só, com as notícias do período e sem notícia de fonte própria', async () => {
  const db = bancoNovo();
  db.rodar("insert into usuarios (email, nome, senha_hash, criado_em) values ('a@a.com', 'Ana', 'x', ?)", AGORA);
  acervo(db);
  historia(db, 'OpenAI abre laboratório em Curitiba', { quando: em(-5), nivel: 'oficial', peso: 5 });
  historia(db, 'Claude ganha modo de leitura', { quando: em(-60) });
  historia(db, 'Gemini chega depois do fechamento', { quando: em(-0.2) });
  historia(db, 'Segredo da fonte privada sobre OpenAI', { dono: 1, quando: em(-4) });
  const vez = vezAtual(AGORA);
  const [a, b] = await Promise.all([publicar(ctx(db), vez), publicar(ctx(db), vez)]);
  assert.equal(a!.edicao.id, b!.edicao.id);
  const titulos = itensDe(db, a!.edicao.id).map((i) => i.titulo);
  assert.ok(titulos.includes('OpenAI abre laboratório em Curitiba'));
  for (const t of ['Claude ganha modo de leitura', 'Gemini chega depois do fechamento', 'Segredo da fonte privada sobre OpenAI']) assert.ok(!titulos.includes(t), t);
  assert.deepEqual(agoraDe(db, 1, AGORA).historias.map((h) => h.titulo), ['Gemini chega depois do fechamento']);
});

test('comentário novo sobre notícia velha não a traz de volta', async () => {
  const db = bancoNovo();
  acervo(db);
  const id = historia(db, 'OpenAI compra fábrica de robôs em Joinville', { quando: em(-70), peso: 5 });
  publicacao(db, fonte(db, { nivel: 'comunidade' }), 'OpenAI compra fábrica de robôs em Joinville: o que pensar', { quando: em(-2) });
  agrupar(db, AGORA);
  historia(db, 'Mistral abre escritório em Lisboa', { quando: em(-3), peso: 5 });
  const { edicao } = (await publicar(ctx(db), vezAtual(AGORA)))!;
  assert.ok(!itensDe(db, edicao.id).some((i) => i.historia_id === id));
});

test('edição publicada não muda, e a notícia só volta se a confirmação mudar', async () => {
  const db = bancoNovo();
  acervo(db);
  const id = historia(db, 'Anthropic compra estúdio de jogos Pixelada', { quando: em(-5), peso: 5 });
  const noite = (await publicar(ctx(db), vezAtual(AGORA)))!.edicao;
  const antes = itensDe(db, noite.id);
  assert.equal(antes.find((i) => i.historia_id === id)!.evidencia, 'uma');

  const manha = new Date('2026-12-19T10:05:00Z');
  publicacao(db, fonte(db), 'Anthropic compra estúdio de jogos Pixelada por valor não revelado', { quando: new Date('2026-12-19T03:00:00Z') });
  historia(db, 'Mistral abre escritório em Lisboa', { quando: new Date('2026-12-19T04:00:00Z'), peso: 5 });
  agrupar(db, manha);
  const outra = (await publicar(ctx(db, null, manha), vezAtual(manha)))!.edicao;
  const item = itensDe(db, outra.id).find((i) => i.historia_id === id)!;
  assert.deepEqual([item.evidencia, item.atualizacao], ['varias', 1]);
  assert.deepEqual(itensDe(db, noite.id), antes);

  const noite2 = new Date('2026-12-19T21:05:00Z');
  historia(db, 'Qwen publica guia para professores', { quando: new Date('2026-12-19T15:00:00Z'), peso: 5 });
  const terceira = (await publicar(ctx(db, null, noite2), vezAtual(noite2)))!.edicao;
  assert.ok(!itensDe(db, terceira.id).some((i) => i.historia_id === id), 'sem mudança, não repete');
});

test('com redator, junta a mesma notícia em dois idiomas e usa o texto novo', async () => {
  const db = bancoNovo();
  acervo(db);
  const pt = historia(db, 'Receita vai cobrar robôs que declaram imposto', { quando: em(-6), peso: 5 });
  const en = historia(db, 'Tax agency to bill bots filing returns', { quando: em(-5), peso: 5 });
  assert.notEqual(pt, en);
  const r = redatorDe((t) => (/Receita|Tax/.test(t) ? sintese('Receita Federal vai cobrar robôs que declaram imposto', { resumo: 'A Receita Federal vai cobrar de robôs que declaram imposto de renda.' }) : sintese(`Nota sobre ${t}`)));
  const { edicao, redacao } = (await publicar(ctx(db, r), vezAtual(AGORA)))!;
  const iguais = itensDe(db, edicao.id).filter((i) => i.titulo.includes('Receita Federal'));
  assert.equal(iguais.length, 1);
  assert.equal(JSON.parse(iguais[0]!.fontes).length, 2);
  assert.equal(iguais[0]!.evidencia, 'varias');
  assert.ok(redacao!.escritas > 0);
});

const idDe = (db: ReturnType<typeof bancoNovo>, publicacaoId: number) => db.um<{ h: number }>('select historia_id h from publicacoes where id = ?', publicacaoId)!.h;

test('nome próprio raro junta a mesma notícia contada em dois idiomas', () => {
  const db = bancoNovo();
  acervo(db);
  const pt = publicacao(db, fonte(db, { idioma: 'pt' }), 'Padeiro de Olinda deixa o Grok cuidar do forno', { quando: em(-6), trecho: 'O teste de Caio Brandt durou uma semana.' });
  const en = publicacao(db, fonte(db), 'Grok Ran a Bakery Oven for Seven Days', { quando: em(-4), trecho: 'According to the owner, Caio Brandt, no bread was burned.' });
  const r = agrupar(db, AGORA);
  assert.equal(idDe(db, pt), idDe(db, en));
  assert.ok(r.mexidas.has(idDe(db, pt)) && r.mexidas.size === 1);
  assert.equal(db.um<{ evidencia: string }>('select evidencia from historias where id = ?', idDe(db, pt))!.evidencia, 'varias');
  assert.equal(reunirPorPistas(db, AGORA).size, 0, 'rodar de novo não muda nada');
});

test('mesma empresa e mesmo valor no título juntam, mesmo com a notícia em três histórias', () => {
  const db = bancoNovo();
  acervo(db);
  const p = (titulo: string, idioma: 'pt' | 'en', quando = -4) => publicacao(db, fonte(db, { idioma }), titulo, { quando: em(quando) });
  const multa = [p('Google settles with regulator for $3B over school searches', 'en', -9), p('Google vai pagar multa de US$ 3 bilhões e escolas poderão desligar buscas', 'pt', -7), p('Google recua e aceita pagar US$ 3 bi em processo das escolas', 'pt', -3)];
  // O mesmo valor em duas notícias do mesmo idioma que não têm mais nada em comum: aí a de outro idioma não diz de qual fala.
  const duvida = [p('NVIDIA recebe US$ 5 bilhões de fundo asiático para crescer em robótica', 'pt'), p('Fábrica da NVIDIA em Manaus vai custar US$ 5 bilhões e abrir mil vagas', 'pt'), p('NVIDIA plans $5B for a new site', 'en')];
  const longe = [p('Meta compra laboratório por US$ 7 milhões', 'pt', -90), p('Meta fined $7 million', 'en')];
  agrupar(db, AGORA);
  assert.equal(new Set(multa.map((x) => idDe(db, x))).size, 1);
  for (const grupo of [duvida, longe]) assert.equal(new Set(grupo.map((x) => idDe(db, x))).size, grupo.length);
});

test('figura pública, mesma fonte e empresa diferente não juntam', () => {
  const db = bancoNovo();
  acervo(db);
  const trecho = 'O senador Caio Brandt falou sobre o caso.';
  const tres = ['Senado ouve NVIDIA sobre chips', 'NVIDIA perde contrato no Canadá', 'Ações da NVIDIA sobem na sexta'].map((t) => publicacao(db, fonte(db, { idioma: 'pt' }), t, { trecho }));
  const jornal = fonte(db, { idioma: 'pt' });
  const mesma = ['Meta abre loja em Natal', 'Multa contra a Meta cai pela metade'].map((t) => publicacao(db, jornal, t, { trecho: 'Foto de Lia Torres.' }));
  const outras = ['Apple adia relógio', 'Mistral contrata cem pessoas'].map((t) => publicacao(db, fonte(db, { idioma: 'pt' }), t, { trecho: 'Segundo Rui Sampaio, do banco.' }));
  agrupar(db, AGORA);
  for (const grupo of [tres, mesma, outras]) assert.equal(new Set(grupo.map((p) => idDe(db, p))).size, grupo.length);
});

test('repetida que já saiu duas vezes é unida, e a edição publicada só muda o link', async () => {
  const db = bancoNovo();
  acervo(db);
  const a = historia(db, 'Grok vence torneio de xadrez em Manaus', { quando: em(-6), peso: 5 });
  const b = historia(db, 'Chess club crowns a chatbot as champion', { quando: em(-5), peso: 5 });
  const { edicao } = (await publicar(ctx(db), vezAtual(AGORA)))!;
  const antes = itensDe(db, edicao.id);
  unir(db, a, b);
  const depois = itensDe(db, edicao.id);
  assert.deepEqual(depois.map((i) => i.titulo), antes.map((i) => i.titulo));
  assert.equal(depois.filter((i) => i.historia_id === a).length, 2);
});

test('resumo é refeito quando chegam mais fontes, e a principal vai na frente', async () => {
  const db = bancoNovo();
  const id = historia(db, 'Grok Cobalto chega ao editor de código', { quando: em(-6), nivel: 'oficial', peso: 1 });
  let vezes = 0;
  const r: Redator = { nome: 'teste', escrever: async (m) => (vezes++, sintese(`Versão ${vezes} com ${m.fontes.length} fontes`)) };
  const escrever = () => redigir(db, r, [id], () => AGORA);
  await escrever();
  await escrever();
  assert.equal(vezes, 1, 'sem novidade não escreve de novo');
  publicacao(db, fonte(db, { nivel: 'comunidade' }), 'Grok Cobalto chega ao editor de código, o que achei', { quando: em(-5) });
  agrupar(db, AGORA);
  await escrever();
  assert.equal(vezes, 1, 'comentário não é fonte nova');
  publicacao(db, fonte(db, { peso: 5 }), 'xAI lança Grok Cobalto, que chega ao editor de código e ao aplicativo', { quando: em(-4) });
  agrupar(db, AGORA);
  await escrever();
  assert.equal(vezes, 2);
  assert.match(materialDe(db, id).fontes[0]!.titulo, /^xAI lança/);
});

test('o mesmo jornal aparece uma vez na lista de fontes', () => {
  const f = (nome: string, url: string) => ({ nome, url }) as FonteDoItem;
  assert.deepEqual(umaPorVeiculo([f('Jornal A', '1'), f('Jornal A', '2'), f('Jornal B', '3')]).map((x) => x.url), ['1', '3']);
});

test('falha do redator não segura a edição', async () => {
  const db = bancoNovo();
  acervo(db);
  historia(db, 'Gemini lê plantas de prédio', { quando: em(-3), peso: 5, trecho: 'Texto original da fonte sobre plantas.' });
  let chamadas = 0;
  const parado: Redator = { nome: 'x', escrever: async () => { chamadas++; throw new RedacaoParada('A chave da API foi recusada.'); } };
  const r = (await publicar(ctx(db, parado), vezAtual(AGORA)))!;
  assert.equal(r.redacao!.parou, 'A chave da API foi recusada.');
  assert.ok(chamadas <= 4, 'para de insistir quando o erro vale para todas');
  const item = itensDe(db, r.edicao.id).find((i) => i.titulo === 'Gemini lê plantas de prédio')!;
  assert.deepEqual([item.resumo, item.sintese_por], ['Texto original da fonte sobre plantas.', null]);
});

test('síntese é conferida antes de gravar', () => {
  const db = bancoNovo();
  const id = historia(db, 'Uma notícia qualquer de IA');
  assert.throws(() => gravarSintese(db, id, { ...sintese('Título bom'), categoria: 'inventada' }, 'x', AGORA));
  assert.throws(() => gravarSintese(db, id, sintese('Oi'), 'x', AGORA));
  gravarSintese(db, id, sintese('Título com travessão — aqui.', { importa: '' }), 'x', AGORA);
  const h = db.um<{ sintese_titulo: string; sintese_importa: string | null }>('select * from historias where id = ?', id)!;
  assert.deepEqual([h.sintese_titulo, h.sintese_importa], ['Título com travessão, aqui', null]);
});

test('agenda publica a edição perdida ao voltar e não repete', async () => {
  const db = bancoNovo();
  let agora = new Date('2026-12-19T12:10:00Z'); // 9h10: as 7h passaram com o servidor desligado
  acervo(db);
  historia(db, 'OpenAI muda preço do plano básico', { quando: new Date('2026-12-19T06:00:00Z'), peso: 5 });
  const agenda = new Agenda({ db, buscar: async () => { throw new Error('sem rede'); }, redator: null, agora: () => agora, coletaMinutos: 30 });
  await agenda.passo();
  await agenda.passo();
  const edicoes = db.todos<{ data: string; periodo: string }>('select data, periodo from edicoes');
  assert.deepEqual(edicoes.map((e) => `${e.data} ${e.periodo}`), ['2026-12-19 manha']);
  agora = new Date('2026-12-21T09:30:00Z'); // passou do atraso aceito: edição velha não sai
  await agenda.passo();
  assert.equal(db.um<{ n: number }>('select count(*) n from edicoes')!.n, 1);
});

test('pedido de edição que não existe explica o que há', async () => {
  const db = bancoNovo();
  assert.match((edicaoPedida(db, undefined, undefined, AGORA) as { aviso: string }).aviso, /Ainda não há/);
  acervo(db);
  historia(db, 'OpenAI lança algo hoje', { quando: em(-3), peso: 5 });
  await publicar(ctx(db), vezAtual(AGORA));
  assert.ok('edicao' in edicaoPedida(db, 'hoje', undefined, AGORA));
  assert.match((edicaoPedida(db, '2026-01-01', 'manha', AGORA) as { aviso: string }).aviso, /edição da noite de 18 de dezembro/);
  assert.match((edicaoPedida(db, 'amanhã', undefined, AGORA) as { aviso: string }).aviso, /Não entendi/);
});

test('vigia acha pelos termos, não repete e não vê fonte de outra pessoa', () => {
  const db = bancoNovo();
  for (const n of [1, 2]) db.rodar("insert into usuarios (email, nome, senha_hash, criado_em) values (?, 'P', 'x', ?)", `p${n}@x.com`, AGORA);
  const v = db.rodar("insert into vigias (usuario_id, nome, termos, criada_em) values (1, 'Nota fiscal', 'nota fiscal, NF-e, \"', ?)", AGORA).id;
  const a = historia(db, 'Gemini lê nota fiscal amassada');
  const b = historia(db, 'Nota sobre processo fiscal');
  const c = historia(db, 'Emissor de NF-e ganha IA');
  const d = historia(db, 'Boletim privado fala de nota fiscal', { dono: 2 });
  assert.equal(estrearVigia(db, v, AGORA), 2);
  assert.equal(rodarVigias(db, [a, b, c, d], AGORA), 0);
  assert.deepEqual(db.todos<{ historia_id: number }>('select historia_id from achados order by 1').map((x) => x.historia_id), [a, c].sort((x, y) => x - y));
});

test('um link por veículo, e o direto ganha do agregador', () => {
  const nomes = (...ns: string[]) => umaPorVeiculo(ns.map((nome) => ({ nome }) as FonteDoItem)).map((f) => f.nome);
  assert.deepEqual(nomes('G1 (via Google Notícias)', 'G1', 'G1', 'UOL (via Google Notícias)', 'UOL (via Google Notícias)', 'Exame'), ['G1', 'UOL (via Google Notícias)', 'Exame']);
});

test('selo conta a redação conhecida que chega pelo agregador, e não conta site desconhecido nem a mesma duas vezes', () => {
  const db = bancoNovo();
  acervo(db);
  const google = fonte(db, { nome: 'Google Notícias', tipo: 'agregado', nivel: 'comunidade', idioma: 'pt', peso: 1 });
  const contar = (titulo: string, direta: string | null, autores: string[]) => {
    const ids = autores.map((autor) => { const id = publicacao(db, google, titulo, { quando: em(-3) }); db.rodar('update publicacoes set autor = ? where id = ?', autor, id); return id; });
    if (direta) ids.push(publicacao(db, fonte(db, { nome: direta, idioma: 'pt' }), titulo, { quando: em(-4) }));
    agrupar(db, AGORA);
    assert.equal(new Set(ids.map((id) => idDe(db, id))).size, 1);
    const h = db.um<{ evidencia: string; veiculos: number }>('select evidencia, veiculos from historias where id = ?', idDe(db, ids[0]!))!;
    return [h.evidencia, h.veiculos];
  };
  assert.deepEqual(contar('Prefeitura de Natal testa semáforo que conta pedestre', 'Folha de S.Paulo', ['UOL Economia', 'InfoMoney']), ['varias', 3]);
  assert.deepEqual(contar('Feira de Caruaru ganha tradutor de bolso para turista', null, ['VEJA', 'Times Brasil | CNBC']), ['varias', 2]);
  assert.deepEqual(contar('Museu de Olinda restaura quadro com robô pintor', null, ['portaldaesquina.com.br', 'Folha da Esquina']), ['uma', 1]);
  assert.deepEqual(contar('Ônibus de Belém avisa a lotação antes da parada', 'Exame', ['Exame']), ['uma', 1]);
});
