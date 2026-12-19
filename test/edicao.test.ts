import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Agenda } from '../src/edicoes/agenda.ts';
import { agoraDe, edicaoPedida } from '../src/edicoes/leitura.ts';
import { itensDe, publicar, vezAtual } from '../src/edicoes/publicar.ts';
import { agrupar } from '../src/historias/agrupar.ts';
import { estrearVigia, rodarVigias } from '../src/historias/vigias.ts';
import { gravarSintese, RedacaoParada, type Redator, type Sintese } from '../src/redacao/redator.ts';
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
