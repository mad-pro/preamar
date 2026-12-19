import assert from 'node:assert/strict';
import { test } from 'node:test';
import { semearFontes } from '../src/coleta/coletor.ts';
import { exportarConta } from '../src/contas/usuarios.ts';
import type { Historia } from '../src/edicoes/publicar.ts';
import { unir } from '../src/historias/agrupar.ts';
import { paraMim, semTextoNosFiltros } from '../src/interesses/filtro.ts';
import { arrumarTermos, descreverInteresses, LETRAS_DO_FILTRO, lerTermos } from '../src/interesses/termos.ts';
import { contarSalvas, listarSalvas, mudarSalva } from '../src/interesses/salvas.ts';
import { gravarSintese } from '../src/redacao/redator.ts';
import { alertasDe, atualizarRepositorios, guardarRepositorio, lerEndereco, listarRepositorios, type Repositorio } from '../src/repositorios/repositorios.ts';
import type { Buscador } from '../src/rede.ts';
import { acervo, AGORA, bancoNovo, em, fonte, historia, publicacao } from './apoio.ts';

function banco() {
  const db = bancoNovo();
  for (const n of ['Ana', 'Bia']) db.rodar("insert into usuarios (email, nome, senha_hash, criado_em) values (?, ?, 'x', ?)", `${n}@x.com`, n, AGORA);
  acervo(db);
  return db;
}
const titulos = (hs: readonly { historia: Historia }[]) => hs.map((x) => x.historia.titulo);

test('termos: limpa, tira repetido e entende prioridade', () => {
  assert.equal(arrumarTermos(' Claude  Code,, claude code ; * Mini Dólar\n*claude code, , *'), '*Claude Code, *Mini Dólar');
  assert.deepEqual(lerTermos('n8n, *MCP'), [{ texto: 'n8n', foco: false }, { texto: 'MCP', foco: true }]);
  assert.equal(descreverInteresses('*MCP, n8n'), 'Prioridade: MCP. Também interessa: n8n.');
  assert.equal(descreverInteresses('n8n'), 'n8n.');
  const longo = arrumarTermos(Array.from({ length: 79 }, (_, i) => `termo bem comprido número ${i}`).join(','));
  assert.ok(longo.length <= LETRAS_DO_FILTRO && /número \d+$/.test(longo), 'corta em termo inteiro');
});

test('filtro: entra quem fala do assunto, sai o ruído, e a prioridade vence', () => {
  const db = banco();
  historia(db, 'Câmera nova faz reconhecimento facial sem internet', { quando: em(-5) });
  historia(db, 'Processo contra reconhecimento facial em estádio', { quando: em(-5) });
  historia(db, 'n8n ganha painel de custos', { quando: em(-6), nivel: 'oficial', peso: 5 });
  historia(db, 'Processo contra o n8n termina em acordo', { quando: em(-6) });
  historia(db, 'Banco usa planilhas para crédito', { quando: em(-6), trecho: 'O texto cita o Claude de passagem.' });
  historia(db, 'Escola troca programas de aula', { quando: em(-6), trecho: 'Testaram o Claude e depois o Ollama na mesma turma.' });
  historia(db, 'n8n antigo demais', { quando: em(-40) });
  const ver = (interesses: string, ruido = '') => paraMim(db, { id: 1, interesses, ruido }, AGORA);
  const r = ver('*reconhecimento facial, n8n, Claude, Ollama', 'processo');
  assert.deepEqual(titulos(r.itens).slice(0, 2).sort(), ['Câmera nova faz reconhecimento facial sem internet', 'Processo contra reconhecimento facial em estádio'].sort(), 'prioridade primeiro, mesmo com ruído');
  assert.deepEqual(titulos(r.itens).slice(2).sort(), ['Escola troca programas de aula', 'n8n ganha painel de custos'], 'uma citação não basta, duas bastam');
  assert.deepEqual(r.ruido.map((x) => [x.historia.titulo, x.termo]), [['Processo contra o n8n termina em acordo', 'processo']]);
  assert.deepEqual(ver('').itens, []);
  assert.equal(paraMim(db, { id: 1, interesses: 'n8n', ruido: '' }, AGORA, 'tres_dias').total, 3);
});

test('filtro: versões do mesmo projeto viram uma linha', () => {
  const db = banco();
  const f = fonte(db, { tipo: 'lancamentos', nivel: 'oficial', peso: 5 });
  for (const [i, v] of ['2.1.1', '2.1.2', '2.1.3'].entries()) {
    db.rodar("insert into publicacoes (fonte_id, guid, url, url_canonica, titulo, publicada_em, coletada_em) values (?, ?, ?, ?, ?, ?, ?)", f, v, `https://x.com/${v}`, `x.com/${v}`, `Claude Code ${v}`, em(-9 + i), em(-9 + i));
  }
  historia(db, 'Claude Code chega às escolas técnicas', { quando: em(-3) });
  const { itens } = paraMim(db, { id: 1, interesses: 'Claude Code', ruido: '' }, AGORA);
  assert.deepEqual(itens.map((i) => [i.historia.titulo, i.anteriores]).sort(), [['Claude Code 2.1.3', 2], ['Claude Code chega às escolas técnicas', 0]]);
});

test('filtro: uma fonte só não lota a lista', () => {
  const db = banco();
  const blog = fonte(db, { peso: 4 });
  for (const t of ['MCP na padaria', 'MCP no hospital', 'MCP para advogados', 'MCP em barcos', 'MCP e poesia']) publicacao(db, blog, t, { quando: em(-5) });
  historia(db, 'MCP ganha edição de bolso', { quando: em(-5) });
  const r = paraMim(db, { id: 1, interesses: 'MCP', ruido: '' }, AGORA);
  assert.deepEqual([r.total, r.itens.length], [6, 4]);
  assert.ok(titulos(r.itens).includes('MCP ganha edição de bolso'));
});

test('filtro: notícia enorme aparece à parte, e fonte de outra pessoa nunca', () => {
  const db = banco();
  const grande = historia(db, 'OpenAI muda tudo no ChatGPT', { quando: em(-4), nivel: 'oficial', peso: 5 });
  gravarSintese(db, grande, { titulo: 'OpenAI muda tudo no ChatGPT', resumo: 'A empresa trocou o modelo padrão de todo mundo.', importa: '', categoria: 'modelos', relevancia: 'alta' }, 'x', AGORA);
  db.rodar('update historias set nota = 14 where id = ?', grande);
  historia(db, 'Boletim privado sobre mini dólar', { dono: 2, quando: em(-4) });
  historia(db, 'Minha fonte fala de outra coisa', { dono: 1, quando: em(-4) });
  historia(db, 'Minha fonte fala de mini dólar', { dono: 1, quando: em(-4) });
  const r = paraMim(db, { id: 1, interesses: 'mini dólar', ruido: '' }, AGORA);
  assert.deepEqual(titulos(r.itens), ['Minha fonte fala de mini dólar'], 'da fonte própria, só o que toca na lista');
  assert.deepEqual(r.grandes.map((h) => h.id), [grande]);
});

test('o redator adianta o que está no filtro de alguém, menos o que é de fonte própria', () => {
  const db = banco();
  db.rodar("update usuarios set interesses = 'n8n' where id = 1");
  const a = historia(db, 'n8n ganha painel de custos', { quando: em(-3) });
  historia(db, 'n8n no boletim da Ana', { quando: em(-3), dono: 1 });
  assert.deepEqual(semTextoNosFiltros(db, AGORA), [a]);
  gravarSintese(db, a, { titulo: 'n8n mostra quanto custa', resumo: 'O painel mostra o gasto de cada fluxo de trabalho.', importa: '', categoria: 'ferramentas', relevancia: 'media' }, 'x', AGORA);
  assert.deepEqual(semTextoNosFiltros(db, AGORA), []);
});

test('salvas: por pessoa, com lida, e seguem a notícia quando duas viram uma', () => {
  const db = banco();
  const a = historia(db, 'Gemini aprende libras');
  const b = historia(db, 'Chess club crowns a chatbot');
  mudarSalva(db, 1, a, 'salvar', em(-1));
  mudarSalva(db, 1, a, 'salvar', AGORA);
  mudarSalva(db, 1, b, 'salvar', AGORA);
  assert.deepEqual([contarSalvas(db, 1), contarSalvas(db, 2)], [{ paraLer: 2, lidas: 0 }, { paraLer: 0, lidas: 0 }]);
  mudarSalva(db, 1, b, 'lida', AGORA);
  assert.deepEqual([listarSalvas(db, 1, false).map((h) => h.id), listarSalvas(db, 1, true).map((h) => h.id)], [[a], [b]]);
  mudarSalva(db, 2, b, 'salvar', AGORA);
  unir(db, a, b);
  assert.deepEqual([listarSalvas(db, 1, false).map((h) => h.id), listarSalvas(db, 2, false).map((h) => h.id)], [[a], [a]]);
  assert.equal((exportarConta(db, 1) as { salvas: unknown[] }).salvas.length, 1);
  mudarSalva(db, 1, a, 'tirar', AGORA);
  assert.deepEqual(contarSalvas(db, 1), { paraLer: 0, lidas: 0 });
});

test('endereço de repositório: aceita as formas comuns e recusa o resto', () => {
  for (const t of ['https://github.com/Dono/projeto.x', 'github.com/Dono/projeto.x/tree/main?tab=readme', 'git@github.com:Dono/projeto.x.git', ' Dono/projeto.x ']) assert.equal(lerEndereco(t), 'Dono/projeto.x', t);
  for (const t of ['', 'projeto', 'https://gitlab.com/a/b', 'https://github.com.golpe.net/a/b', 'https://github.com/dono', 'dono/..', 'a b/c', 'file:///etc/passwd', 'https://github.com/-x/y']) assert.equal(lerEndereco(t), null, t);
});

test('repositório: dados do GitHub entram, envelhecem e não somem quando ele falha', async () => {
  const db = banco();
  let resposta: () => { status: number; texto: string } = () => ({ status: 403, texto: '' });
  let pedidos = 0;
  const buscar: Buscador = async (url) => (pedidos++, { url, cabecalhos: {}, ...resposta() });
  let agora = AGORA;
  const ctx = { db, buscar, agora: () => agora };
  const por = { endereco: 'dono/projeto', porQue: 'Serve para testar a lista.', nivel: 'conhecer' as const, usuarioId: 1 };
  await assert.rejects(guardarRepositorio(ctx, { ...por, porQue: 'curto' }), /Conte em uma frase/);
  assert.equal((await guardarRepositorio(ctx, por)).semDados, true, 'GitHub no limite não impede de entrar');
  const dados = { full_name: 'dono/projeto', description: 'x', stargazers_count: 10, license: { spdx_id: 'MIT' }, pushed_at: '2026-12-01T00:00:00Z' };
  resposta = () => ({ status: 200, texto: JSON.stringify(dados) });
  assert.equal(await atualizarRepositorios(ctx), 1);
  assert.equal(await atualizarRepositorios(ctx), 0, 'uma vez por dia');
  agora = new Date(AGORA.getTime() + 25 * 3_600_000);
  resposta = () => ({ status: 500, texto: '' });
  await atualizarRepositorios(ctx);
  assert.deepEqual([listarRepositorios(db)[0]!.estrelas, listarRepositorios(db)[0]!.problema], [10, null]);
  agora = new Date(agora.getTime() + 25 * 3_600_000);
  resposta = () => ({ status: 404, texto: '' });
  await atualizarRepositorios(ctx);
  assert.match(alertasDe(listarRepositorios(db)[0]!, agora)[0]!, /Não está mais no GitHub/);
  assert.equal(pedidos, 4);
  const ficha = { problema: null, conferido_em: 'x', licenca: null, arquivado: 0, enviado_em: '2026-01-01T00:00:00Z' } as Repositorio;
  assert.deepEqual(alertasDe(ficha, AGORA).map((t) => t.split(':')[0]), ['O GitHub não achou a licença', 'Parado há mais de seis meses.']);
});

test('catálogo: toda fonte entra no banco sem endereço repetido', () => {
  const db = bancoNovo();
  semearFontes(db, AGORA);
  assert.ok(db.um<{ n: number }>('select count(*) n from fontes where ativa = 1')!.n >= 108);
});
