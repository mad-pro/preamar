import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Banco } from '../src/banco/conexao.ts';
import { consultar, historiaVisivel, reabrir } from '../src/busca/consultar.ts';
import { lerPergunta, periodoDaPergunta } from '../src/busca/pergunta.ts';
import { assinaturaDe, cancelarNoFim, mudarPlano, saldoDe } from '../src/contas/assinaturas.ts';
import { planos } from '../src/contas/planos.ts';
import { criarUsuario } from '../src/contas/usuarios.ts';
import { acervo, AGORA, bancoNovo, em, historia } from './apoio.ts';

const pessoa = async (db: Banco, email: string, cadastro: 'aberto' = 'aberto') => (await criarUsuario(db, { nome: 'Pessoa Teste', email, senha: 'quatro palavras bem soltas' }, cadastro, AGORA)).id;
async function cenario() {
  const db = bancoNovo();
  acervo(db);
  await pessoa(db, 'dona@teste.com');
  return { db, ana: await pessoa(db, 'ana@teste.com') };
}
const pedir = (db: Banco, id: number, pergunta: string, agora = AGORA) => consultar(db, id, { pergunta, canal: 'portal' }, agora);

test('só cobra quando encontra', async () => {
  const { db, ana } = await cenario();
  const achou = pedir(db, ana, 'O que saiu sobre o Gemini?');
  assert.equal(achou.motivo, 'cobrada');
  assert.equal(achou.saldo.restam, planos.praia.consultas - 1);
  assert.match(achou.itens[0]!.titulo, /Gemini/);
  assert.equal(pedir(db, ana, 'receita de bolo de cenoura').motivo, 'sem-cobertura');
  assert.equal(pedir(db, ana, 'o que mudou?').motivo, 'sem-assunto');
  assert.equal(saldoDe(db, ana, AGORA).usadas, 1);
});

test('repetir a pergunta no mesmo ciclo não cobra, nem com outra ordem de palavras', async () => {
  const { db, ana } = await cenario();
  pedir(db, ana, 'chips exports regulators');
  assert.equal(pedir(db, ana, 'Regulators: exports de chips?').motivo, 'repetida');
  assert.equal(saldoDe(db, ana, AGORA).usadas, 1);
  assert.equal(pedir(db, ana, 'chips exports regulators', new Date('2027-01-20T12:00:00Z')).creditos, 1, 'no ciclo seguinte volta a cobrar');
});

test('sem saldo avisa que existe resposta, sem entregar e sem cobrar', async () => {
  const { db, ana } = await cenario();
  for (const q of ['Gemini', 'OpenAI', 'Anthropic', 'Mistral', 'NVIDIA']) assert.equal(pedir(db, ana, q).motivo, 'cobrada', q);
  const r = pedir(db, ana, 'Microsoft Copilot');
  assert.equal(r.motivo, 'sem-saldo');
  assert.ok(r.total > 0 && r.itens.length === 0);
  assert.equal(pedir(db, ana, 'Gemini').motivo, 'repetida', 'o que já foi pago continua aberto');
  assert.equal(saldoDe(db, ana, AGORA).restam, 0);
});

test('página seguinte não cobra e consulta de outra pessoa não abre', async () => {
  const { db, ana } = await cenario();
  const sobreKimi = [
    'Kimi chega aos hospitais públicos de Recife', 'Escolas rurais testam Kimi na alfabetização', 'Kimi K9 lê plantas de engenharia', 'Banco troca atendimento por Kimi', 'Preço do Kimi cai pela metade', 'Kimi ganha aplicativo para relógio',
    'Museu usa Kimi para legendar acervo', 'Governo do Chile contrata Kimi', 'Falha no Kimi expôs histórico de buscas', 'Kimi traduz libras em tempo real', 'Fazendas adotam Kimi contra pragas', 'Orquestra compõe com ajuda do Kimi',
  ];
  for (const t of sobreKimi) historia(db, t, { quando: em(-3) });
  const r = pedir(db, ana, 'Kimi');
  assert.equal(r.total, 12);
  assert.equal(r.itens.length, 8);
  const p2 = reabrir(db, ana, r.codigo, 2, AGORA)!;
  assert.equal(p2.itens.length, 4);
  assert.equal(new Set([...r.itens, ...p2.itens].map((i) => i.id)).size, 12);
  assert.equal(saldoDe(db, ana, AGORA).usadas, 1);
  assert.equal(reabrir(db, await pessoa(db, 'bia@teste.com'), r.codigo, 1, AGORA), null);
});

test('fonte própria só aparece para quem cadastrou', async () => {
  const { db, ana } = await cenario();
  const bia = await pessoa(db, 'bia@teste.com');
  const id = historia(db, 'Boletim interno da Fazenda Aurora fala de drones', { dono: ana });
  assert.equal(pedir(db, ana, 'Fazenda Aurora drones').itens[0]?.id, id);
  assert.equal(pedir(db, bia, 'Fazenda Aurora drones').motivo, 'sem-cobertura');
  assert.ok(historiaVisivel(db, ana, id) && !historiaVisivel(db, bia, id));
});

test('citação solta no corpo não vale crédito', async () => {
  const { db, ana } = await cenario();
  historia(db, 'Mãe processa plataforma de vídeos', { trecho: 'O advogado da família disse que a ferramenta falhou.' });
  assert.equal(pedir(db, ana, 'ferramentas para advogados').motivo, 'sem-cobertura');
  historia(db, 'Nova ferramenta revisa contratos para advogados');
  const r = pedir(db, ana, 'ferramentas para advogados');
  assert.equal(r.motivo, 'cobrada');
  assert.equal(r.itens[0]!.titulo, 'Nova ferramenta revisa contratos para advogados');
});

test('pergunta em português alcança título em inglês', async () => {
  const { db, ana } = await cenario();
  for (const [q, titulo] of [['novidades para hospitais', /Hospital/], ['robôs', /Robot/], ['direitos autorais de artistas', /Artists|Music label/], ['regulação no Brasil', /Marco Legal/], ['modelos abertos da Mistral', /Mistral/], ['segurança', /safety/]] as const) {
    const r = pedir(db, ana, q);
    assert.ok(r.total > 0, q);
    mudarPlano(db, ana, 'costa', 'teste', AGORA);
    assert.match(pedir(db, ana, q).itens[0]!.titulo, titulo, q);
  }
});

test('período da pergunta em português', () => {
  const p = (t: string) => { const { periodo: r } = periodoDaPergunta(t, new Date('2026-12-19T15:00:00Z')); return [r.de?.toISOString() ?? null, r.ate?.toISOString() ?? null]; };
  assert.deepEqual(p('o que saiu hoje'), ['2026-12-19T03:00:00.000Z', null]);
  assert.deepEqual(p('novidades de ontem'), ['2026-12-18T03:00:00.000Z', '2026-12-19T02:59:59.999Z']);
  assert.deepEqual(p('mudou algo esta semana?'), ['2026-12-14T03:00:00.000Z', null]);
  assert.deepEqual(p('modelos Gemini desde junho'), ['2026-06-01T03:00:00.000Z', null]);
  assert.deepEqual(p('entre 1 e 5 de dezembro'), ['2026-12-01T03:00:00.000Z', '2026-12-06T02:59:59.999Z']);
  assert.deepEqual(p('em janeiro'), ['2026-01-01T03:00:00.000Z', '2026-02-01T02:59:59.999Z']);
  assert.deepEqual(p('no mês passado'), ['2026-11-01T03:00:00.000Z', '2026-12-01T02:59:59.999Z']);
  assert.deepEqual(p('nos últimos 10 dias'), ['2026-12-09T15:00:00.000Z', null]);
  assert.deepEqual(p('agentes de código'), [null, null]);
});

test('aspas, sinais e texto enorme não quebram a busca', async () => {
  const { db, ana } = await cenario();
  for (const q of ['"', '"" OR *', "'; drop table busca; --", 'NEAR(a b)', 'titulo:gemini', '🙂🙂', 'a'.repeat(5000), 'gemini '.repeat(900), '( ) { } ^ - +', 'C++ e C#']) assert.doesNotThrow(() => pedir(db, ana, q), q.slice(0, 30));
  assert.ok(lerPergunta('GPT-5.5 e Qwen3.5', AGORA).grupos.some((g) => g.formas.includes('"gpt 5 5"')));
});

test('plano: troca vale na hora, cancelamento só no fim do ciclo', async () => {
  const { db, ana } = await cenario();
  assert.equal(saldoDe(db, ana, AGORA).plano.chave, 'praia');
  mudarPlano(db, ana, 'costa', 'teste', AGORA);
  pedir(db, ana, 'Gemini');
  assert.equal(saldoDe(db, ana, AGORA).restam, planos.costa.consultas - 1);
  cancelarNoFim(db, ana, true, AGORA);
  const antes = new Date('2027-01-18T21:29:00Z');
  const depois = new Date('2027-01-18T21:31:00Z');
  assert.equal(assinaturaDe(db, ana, antes).plano, 'costa');
  const novo = saldoDe(db, ana, depois);
  assert.deepEqual([novo.plano.chave, novo.usadas, novo.cancelaNoFim], ['praia', 0, false]);
});

test('crédito não acumula e ciclo atrasado é alcançado de uma vez', async () => {
  const { db, ana } = await cenario();
  mudarPlano(db, ana, 'costa', 'teste', new Date('2026-08-31T12:00:00Z'));
  const s = saldoDe(db, ana, AGORA);
  assert.equal(s.cicloInicio, '2026-11-30T12:00:00.000Z');
  assert.equal(s.renovaEm, '2026-12-31T12:00:00.000Z');
  assert.equal(s.restam, planos.costa.consultas);
});
