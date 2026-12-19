import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportarConta } from '../src/contas/usuarios.ts';
import type { Historia } from '../src/edicoes/publicar.ts';
import { unir } from '../src/historias/agrupar.ts';
import { tipoDe } from '../src/historias/tipo.ts';
import { relevancias, type Gosto } from '../src/interesses/aprender.ts';
import { entender } from '../src/interesses/facetas.ts';
import { paraMim, semTextoNosFiltros } from '../src/interesses/filtro.ts';
import { avaliar, avaliacoesDe, contarAprendizado, contarPreferencia, esquecerPreferencia, esquecerTudo, guardarPreferencia, historiasParaCalibrar, ignorarFaceta, lembrar, memoriaEmFrases, preferenciasDe, registrarAbertura } from '../src/interesses/memoria.ts';
import { mudarSalva } from '../src/interesses/salvas.ts';
import { acervo, AGORA, bancoNovo, em, fonte, historia } from './apoio.ts';

type Db = ReturnType<typeof bancoNovo>;
const ana: Gosto = { id: 1, interesses: '', ruido: '' };
const bia: Gosto = { id: 2, interesses: '', ruido: '' };
function banco() {
  const db = bancoNovo();
  for (const n of ['Ana', 'Bia']) db.rodar("insert into usuarios (email, nome, senha_hash, criado_em) values (?, ?, 'x', ?)", `${n}@x.com`, n, AGORA);
  acervo(db);
  return db;
}
const ler = (db: Db, id: number) => db.um<Historia>('select * from historias where id = ?', id)!;
const nota = (db: Db, quem: Gosto, id: number, estrelas: number, p: { pesou?: ('assunto' | 'tipo' | 'fonte' | 'ja_sabia')[]; comentario?: string } = {}) => avaliar(db, quem, ler(db, id), { estrelas, canal: 'portal', ...p }, AGORA);
const espera = (db: Db, quem: Gosto, id: number) => relevancias(db, quem, [ler(db, id)], AGORA).get(id)?.estrelas ?? 3;
const perto = (a: number, b: number, folga: number, m: string) => assert.ok(Math.abs(a - b) <= folga, `${m}: ${a.toFixed(2)} perto de ${b}`);

// Um assunto e um tipo em cada título, para dar para saber o que ensinou o quê.
const guias = ['How to build a kitchen timer with Ollama', 'How to build a garden robot with Cursor', 'Como montar um painel de vendas com n8n'];
const dinheiro = ['Mistral raises $90 million from old investors', 'Cohere raises $70 million for new offices', 'Runway raises $55 million after long talks'];

test('tipo separa jeitos de notícia dentro do mesmo assunto', () => {
  for (const [titulo, tipo, extra] of [
    ['Claude Code 2.1.353', 'versao'], ['Qualquer coisa', 'versao', { soLancamento: true }], ['How to build agents with n8n', 'guia'], ['Como montar um robô de vendas', 'guia'], ['Startup raises $40 million', 'dinheiro'],
    ['Câmara adia votação do Marco Legal da IA', 'lei'], ['Cursor vs. Copilot: my verdict', 'teste'], ['VS Code ganha painel novo', 'lancamento'], ['Golpistas usam IA para clonar voz', 'seguranca'], ['How Acme uses Claude to answer tickets', 'caso'],
    ['Neural scaling in mice', 'estudo', { categoria: 'pesquisa' }], ['Weekly notes', 'opiniao', { categoria: 'analise' }], ['Cordas e nós', 'outro'],
  ] as const) assert.equal(tipoDe({ titulo, categoria: 'ferramentas', ...extra }), tipo, titulo);
});

test('aprende com poucas notas: sobe o parecido com o que agradou, desce o outro, e não inventa sobre o resto', () => {
  const db = banco();
  const g = guias.map((t) => historia(db, t));
  const d = dinheiro.map((t) => historia(db, t));
  const neutra = historia(db, 'Baleias aparecem perto do porto');
  assert.equal(relevancias(db, ana, [ler(db, g[0]!)], AGORA).size, 0, 'sem nota não há palpite');
  for (const id of g.slice(0, 2)) nota(db, ana, id, 5);
  for (const id of d.slice(0, 2)) nota(db, ana, id, 1);
  const [guia, rodada, resto] = [espera(db, ana, g[2]!), espera(db, ana, d[2]!), espera(db, ana, neutra)];
  assert.ok(guia > 3.4 && rodada < 2.6, `${guia} ${rodada}`);
  perto(resto, 3, 0.25, 'assunto que ninguém avaliou');
  assert.equal(espera(db, bia, g[2]!), 3, 'a nota da Ana não ensina nada sobre a Bia');
});

test('dizer o que pesou separa o assunto do tipo', () => {
  const ver = (pesou: 'assunto' | 'tipo') => {
    const db = banco();
    const base = historia(db, 'Mistral raises $90 million from old investors');
    const mesmoAssunto = historia(db, 'Como instalar o Mistral em casa');
    const mesmoTipo = historia(db, 'Runway raises $55 million after long talks');
    nota(db, ana, base, 1, { pesou: [pesou] });
    return { assunto: espera(db, ana, mesmoAssunto), tipo: espera(db, ana, mesmoTipo) };
  };
  const [porAssunto, porTipo] = [ver('assunto'), ver('tipo')];
  assert.ok(porAssunto.assunto < porAssunto.tipo - 0.2, JSON.stringify(porAssunto));
  assert.ok(porTipo.tipo < porTipo.assunto - 0.2, JSON.stringify(porTipo));
});

test('o comentário também diz o que pesou, e "já sabia" quase não conta', () => {
  const efeito = (p: { comentario?: string; pesou?: 'ja_sabia'[] }) => {
    const db = banco();
    const a = historia(db, 'Mistral raises $90 million from old investors');
    const b = historia(db, 'Como instalar o Mistral em casa');
    nota(db, ana, a, 1, p);
    return 3 - espera(db, ana, b);
  };
  const puro = efeito({});
  assert.ok(efeito({ comentario: 'não quero mais saber da Mistral' }) > puro * 1.3);
  assert.ok(efeito({ pesou: ['ja_sabia'] }) < puro * 0.5);
});

test('a nota conta o que ensinou, com a previsão de antes, e dá para mudar e tirar', () => {
  const db = banco();
  const a = historia(db, guias[0]!);
  const r = nota(db, ana, a, 5);
  assert.equal(r.prevista, 3);
  assert.match(contarAprendizado(r), /^Vou mostrar mais: .*(?:guia prático|Ollama)/);
  nota(db, ana, a, 2);
  const g = avaliacoesDe(db, 1, [a]).get(a)!;
  assert.deepEqual([g.estrelas, g.prevista], [2, 3], 'guarda a previsão de antes da primeira nota');
  avaliar(db, ana, ler(db, a), { comentario: 'Longo <b>demais</b>', canal: 'mcp' }, AGORA);
  assert.deepEqual([avaliacoesDe(db, 1, [a]).get(a)!.estrelas, avaliacoesDe(db, 1, [a]).get(a)!.comentario], [2, 'Longo demais'], 'comentar não apaga a nota');
  avaliar(db, ana, ler(db, a), { estrelas: null, canal: 'portal' }, AGORA);
  assert.equal(avaliacoesDe(db, 1, [a]).get(a)!.estrelas, null, 'o comentário fica');
  assert.equal(contarAprendizado(avaliar(db, ana, ler(db, a), { estrelas: null, comentario: '', canal: 'portal' }, AGORA)), 'Nota tirada.');
  assert.equal(avaliacoesDe(db, 1, [a]).size, 0);
  assert.equal(espera(db, ana, historia(db, guias[1]!)), 3);
});

test('salvar e abrir ensinam menos do que dar nota', () => {
  const medir = (f: (db: Db, id: number) => unknown) => {
    const db = banco();
    const a = historia(db, guias[0]!);
    const b = historia(db, guias[1]!);
    f(db, a);
    return espera(db, ana, b) - 3;
  };
  const [abriu, salvou, deu5] = [medir((db, id) => registrarAbertura(db, 1, id, AGORA)), medir((db, id) => mudarSalva(db, 1, id, 'salvar', AGORA)), medir((db, id) => nota(db, ana, id, 5))];
  assert.ok(abriu > 0 && salvou > abriu * 2 && deu5 > salvou * 2, `${abriu} ${salvou} ${deu5}`);
});

test('entende a anotação: o que é mais, o que é menos, e só o que existe', () => {
  const db = banco();
  historia(db, 'Colheita de soja ganha drone com câmera');
  historia(db, 'Tradutor de bolso roda e gera legenda no celular');
  fonte(db, { nome: 'Jornal do Porto' });
  for (const [texto, mais, menos] of [
    ['Quero mais tutorial de n8n e menos notícia de investimento', ['guia prático', 'n8n'], ['empresas e dinheiro']],
    ['Não quero mais processo na justiça nem fofoca', [], ['justiça, leis e política']],
    ['Prefiro o Claude Code. Evite propaganda', ['Claude Code'], ['caso de cliente']],
    ['Me interessa colheita de soja, mas não me mostre podcast', ['colheita de soja'], ['opinião e conversa']],
    ['Menos coisa do Jornal do Porto', [], ['Jornal do Porto']],
    ['Só mostre se eu puder testar hoje', [], []],
    ['Mais drone que roda no celular, menos tradutor que gera legenda', ['drone', 'celular'], ['tradutor', 'legenda']],
  ] as const) assert.deepEqual(entender(db, 1, texto), { mais: [...mais], menos: [...menos] }, texto);
});

test('anotação vale na hora, vence a lista e some quando a pessoa apaga', () => {
  const db = banco();
  const rodada = historia(db, dinheiro[0]!);
  const p = guardarPreferencia(db, 1, { texto: 'Menos notícia de investimento', origem: 'pessoa' }, AGORA);
  assert.match(contarPreferencia(p), /quer menos: empresas e dinheiro/);
  assert.ok(espera(db, ana, rodada) < 2);
  assert.ok(esquecerPreferencia(db, 1, p.id) && !esquecerPreferencia(db, 1, p.id));
  assert.equal(espera(db, ana, rodada), 3);
  const doOutro = guardarPreferencia(db, 2, { texto: 'Anotação da Bia', mais: ['justiça, leis e política', 'Mistral', 'mistral'], origem: 'assistente' }, AGORA);
  assert.deepEqual(preferenciasDe(db, 2)[0]!.mais, ['justiça, leis e política', 'mistral'], 'nome com vírgula fica inteiro');
  assert.equal(esquecerPreferencia(db, 1, doOutro.id), false, 'ninguém apaga a anotação do outro');
  const comMistral = { ...ana, interesses: '*Mistral' };
  const antes = paraMim(db, comMistral, AGORA).itens.length;
  guardarPreferencia(db, 1, { texto: 'Chega de Mistral', origem: 'pessoa' }, AGORA);
  assert.ok(espera(db, comMistral, rodada) < 3 && paraMim(db, comMistral, AGORA).itens.length === antes, 'desce, mas prioridade não some por palpite');
  assert.throws(() => guardarPreferencia(db, 1, { texto: 'oi', origem: 'pessoa' }, AGORA), /uma frase/);
  assert.match(contarPreferencia({ mais: [], menos: [] }), /não muda a ordem/);
});

test('Para mim usa o que aprendeu: esconde, descobre e conta por quê', () => {
  const db = banco();
  const n8n = { ...ana, interesses: 'n8n' };
  const ruins = ['n8n raises $10 million from banks', 'Layoffs hit the n8n office in Berlin', 'Old investors leave n8n after a bad quarter', 'n8n shares fall on weak revenue'].map((t, i) => historia(db, t, { quando: em(-2 - i) }));
  const boa = historia(db, 'Como montar um painel de vendas com n8n', { quando: em(-3) });
  for (const id of ruins.slice(0, 3)) nota(db, n8n, id, 1, { pesou: ['tipo'] });
  const ids = (l: { historia: Historia }[]) => l.map((x) => x.historia.id);
  const r = paraMim(db, n8n, AGORA);
  assert.deepEqual(ids(r.itens), [boa]);
  assert.deepEqual(new Set(ids(r.baixas)), new Set(ruins));
  assert.deepEqual(r.baixas.filter((b) => b.relevancia).map((b) => b.historia.id), [ruins[3]!], 'a quarta foi palpite; as outras, nota da pessoa');

  const guiaNovo = historia(db, 'Passo a passo: estação do tempo na varanda', { quando: em(-2) });
  assert.ok(!ids(paraMim(db, n8n, AGORA).itens).includes(guiaNovo));
  for (const t of [...guias.slice(0, 2), 'How to build a tiny greenhouse with LangChain', 'How to build a bird counter with vLLM']) nota(db, n8n, historia(db, t, { quando: em(-60) }), 5, { pesou: ['tipo'] });
  const achada = paraMim(db, n8n, AGORA).itens.find((i) => i.historia.id === guiaNovo)!;
  assert.ok(achada.descoberta && achada.motivos.length === 0, 'fora da lista, mas parecida com o que ela gosta');
  assert.equal(paraMim(db, bia, AGORA).itens.length, 0);
});

test('memória: conclui, sugere, mede o acerto e aceita correção', () => {
  const db = banco();
  const gosto = { ...ana, interesses: 'Mistral, n8n' };
  for (const [i, t] of ['Mistral opens office in Recife', 'Mistral talks to farmers', 'Mistral hires a chef', 'Mistral paints the building', 'Mistral sponsors a race'].entries()) nota(db, gosto, historia(db, t, { quando: em(-2 - i) }), 1, { pesou: ['assunto'] });
  for (const t of ['Ollama chega ao Recife', 'Ollama ajuda padarias', 'Ollama na sala de aula', 'Ollama no barco', 'Ollama na feira']) nota(db, gosto, historia(db, t), 5, { pesou: ['assunto'] });
  nota(db, gosto, historia(db, 'Cordas e nós'), 4, { comentario: 'Boa para ler no fim de semana.' });
  const m = lembrar(db, gosto, AGORA);
  assert.deepEqual([m.notas, m.comentarios], [11, 1]);
  assert.equal(m.mais[0]!.nome, 'Ollama');
  assert.deepEqual([m.mais[0]!.media, m.mais[0]!.n], [5, 5]);
  assert.ok(m.menos.some((c) => c.nome === 'Mistral'));
  assert.ok(m.sugestoes.some((s) => s.acao === 'somar' && s.termo === 'Ollama') && m.sugestoes.some((s) => s.acao === 'tirar' && s.termo === 'Mistral'), JSON.stringify(m.sugestoes));
  assert.ok(m.acerto!.quantas === 5 && m.acerto!.agora < m.acerto!.antes + 0.5);
  const frases = memoriaEmFrases(db, gosto, AGORA);
  assert.match(frases.join('\n'), /nota alta a: Ollama \(média 5,0 em 5\)[\s\S]*nota baixa a: Mistral[\s\S]*Sobre "Cordas e nós" \(dei 4 de 5\): Boa para ler/);

  const nova = historia(db, 'Ollama ganha loja de bairro');
  const antes = espera(db, gosto, nova);
  assert.ok(ignorarFaceta(db, 1, 'a:ollama', true, AGORA));
  assert.ok(!lembrar(db, gosto, AGORA).mais.some((c) => c.nome === 'Ollama') && lembrar(db, gosto, AGORA).ignoradas[0]!.nome === 'Ollama');
  assert.ok(espera(db, gosto, nova) < antes);
  assert.equal(ignorarFaceta(db, 1, 'x:qualquer', true, AGORA), false);
  assert.ok((exportarConta(db, 1) as { avaliacoes: unknown[] }).avaliacoes.length === 11);
  esquecerTudo(db, 1);
  assert.deepEqual([lembrar(db, gosto, AGORA).notas, espera(db, gosto, nova), lembrar(db, gosto, AGORA).ignoradas.length], [0, 3, 0]);
});

test('duas notícias viram uma: fica a nota mais recente', () => {
  const db = banco();
  const [a, b] = [historia(db, 'Gemini aprende libras'), historia(db, 'Chess club crowns a chatbot')];
  avaliar(db, ana, ler(db, a), { estrelas: 2, canal: 'portal' }, em(-3));
  avaliar(db, ana, ler(db, b), { estrelas: 5, comentario: 'mudei de ideia', canal: 'portal' }, em(-1));
  avaliar(db, bia, ler(db, b), { estrelas: 4, canal: 'portal' }, em(-1));
  unir(db, a, b);
  assert.deepEqual([avaliacoesDe(db, 1, [a]).get(a)!.estrelas, avaliacoesDe(db, 1, [a]).get(a)!.comentario, avaliacoesDe(db, 2, [a]).get(a)!.estrelas], [5, 'mudei de ideia', 4]);
});

test('calibrar mostra notícias variadas que ainda não têm nota', () => {
  const db = banco();
  const ids = [...dinheiro, ...guias, 'Câmara adia de novo a votação da lei', 'Golpistas usam voz clonada em Natal'].map((t, i) => historia(db, t, { quando: em(-1 - i), peso: 5 }));
  nota(db, ana, ids[0]!, 1);
  const escolhidas = historiasParaCalibrar(db, ana, AGORA, 4);
  assert.equal(escolhidas.length, 4);
  assert.ok(!escolhidas.some((h) => h.id === ids[0]));
  assert.ok(new Set(escolhidas.map((h) => tipoDe({ titulo: h.titulo, categoria: h.categoria }))).size >= 3, escolhidas.map((h) => h.titulo).join(' | '));
  db.rodar("update usuarios set interesses = '' where id = 1");
  assert.ok(Array.isArray(semTextoNosFiltros(db, AGORA)));
});
