import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mesmaHistoria, type Candidata } from '../src/historias/agrupar.ts';
import { assuntosDe, ehSobreIa } from '../src/historias/assuntos.ts';
import { categoriaDe, secaoCerta } from '../src/historias/categoria.ts';
import { dominioOficial, evidenciaDe } from '../src/historias/confianca.ts';
import { notaDe } from '../src/historias/nota.ts';
import { nomesProprios, quantias } from '../src/historias/pistas.ts';
import { Raridade, tracar } from '../src/historias/semelhanca.ts';

// Manchetes inventadas, no formato das que aparecem de verdade. Servem também de vocabulário para medir raridade.
const FUNDO = [
  'OpenAI launches new voice model for developers', 'Google releases Gemini update with longer context', 'Anthropic opens office in Tokyo', 'Meta cuts prices of smart glasses',
  'Startup raises $20 million for robot warehouse', 'Regulators question chip exports', 'Como usar IA para estudar', 'Governo discute regras para IA em escolas', 'New benchmark tests agents on spreadsheets',
  'Hospital uses AI to read scans', 'NVIDIA shows new data center rack', 'Microsoft adds Copilot to more apps', 'Researchers find flaw in safety tests', 'Universidade cria curso de IA', 'Apple delays assistant upgrade',
  'Company brings an advantage to teams', 'Making data work for everyone', 'Security teams adopt agents', 'Cloud costs fall as chips improve', 'Artists sue image generator',
];
const raridade = new Raridade();
for (const t of FUNDO) raridade.somar(tracar(t, ''));

let n = 0;
const c = (titulo: string, extra: Partial<Candidata> & { trecho?: string } = {}): Candidata => {
  n++;
  return { fonteId: n, url: `site${n}.com/a`, quando: Date.parse('2026-12-18T12:00:00Z'), lancamento: false, nivel: 'imprensa', idioma: 'en', ligacoes: new Set(), traco: tracar(titulo, extra.trecho ?? ''), ...extra };
};
const junta = (a: Candidata, b: Candidata) => mesmaHistoria(a, b, raridade) > 0;

test('a mesma notícia em redações diferentes vira uma história', () => {
  assert.ok(junta(c('Orbita wants to solve protein folding. It needs help from labs'), c('Orbita Wants to Solve Protein Folding. It Needs Help From Labs')));
  assert.ok(junta(c('DeepSeek mira avaliação de US$ 90 bilhões em IPO, diz agência'), c('DeepSeek planeja IPO de US$ 90 bilhões e quer entrar na bolsa')));
  assert.ok(junta(c('Gemini Cobalto'), c('Google launches Gemini Cobalto, a fast model for everyday work')), 'título curto cabe no longo');
  assert.ok(junta(c('Qualquer coisa', { url: 'x.com/igual' }), c('Outro texto', { url: 'x.com/igual' })), 'mesmo endereço');
  assert.ok(junta(c('What the Cobalto launch means for schools', { ligacoes: new Set(['deepmind.google/cobalto']) }), c('Introducing Cobalto for schools', { url: 'deepmind.google/cobalto' })), 'um aponta para o outro');
});

test('a mesma notícia em português e em inglês vira uma história', () => {
  const pt = c('Modo Farol chega ao Windows e controla o computador pelo ChatGPT', { idioma: 'pt' });
  assert.ok(junta(pt, c('ChatGPT’s Farol mode is now on Windows')));
  assert.ok(!junta(pt, c('ChatGPT gets cheaper plan for Windows schools')), 'mesma empresa, outro assunto');
});

test('pistas que sobrevivem à tradução', () => {
  const nomes = (titulo: string, trecho: string, idioma = 'en') => [...nomesProprios(titulo, trecho, idioma)];
  assert.deepEqual(nomes('A Big Title Here', 'The family of Joana Prado sued. Elon Musk’s Grok and Google DeepMind are cited.'), ['Joana Prado']);
  assert.deepEqual(nomes('Família de Joana Prado processa', 'A Pessoa do Ano mora na Coreia do Sul.', 'pt'), ['Joana Prado']);
  assert.deepEqual([...quantias('offers $100m to labs')], [...quantias('oferece até US$ 100 mi a laboratórios')]);
  assert.deepEqual([...quantias('US$ 1,5 bilhão')], [...quantias('$1.5 billion')]);
  assert.deepEqual([...quantias('custa US$ 20 por mês e R$ 1.500 por ano')], []);
  assert.notDeepEqual([...quantias('R$ 100 mi')], [...quantias('US$ 100 mi')]);
});

test('assuntos vizinhos não se misturam', () => {
  assert.ok(!junta(c('OpenAI and Acme expand partnership on support tools', { fonteId: 900 }), c('OpenAI and Zeta expand partnership at annual event', { fonteId: 900 })), 'mesma fonte');
  assert.ok(!junta(c('Claude Code 2.1.4'), c('Claude Code 2.1.5')), 'versões diferentes');
  assert.ok(!junta(c('Making data security an advantage in the AI era'), c('Acme is making AI everyone’s advantage')), 'palavras soltas em comum');
  assert.ok(!junta(c('Gemini Cobalto is available today'), c('Gemini Ferro finds security flaws')), 'mesma família, outro produto');
  assert.ok(!junta(c('Gemini Cobalto'), c('Gemini Cobalto', { quando: Date.parse('2026-12-01T12:00:00Z') })), 'fora da janela');
  assert.ok(!junta(c('Ollama 0.9.1', { lancamento: true }), c('Ollama 0.9.1 runs new models', {})), 'lançamento de código fica separado');
});

test('selo sai de quem publicou, não do texto', () => {
  const v = (fonteId: number, nivel: 'oficial' | 'pesquisa' | 'imprensa' | 'comunidade', urlCanonica = `f${fonteId}.com/a`, agregador = false) => ({ fonteId, nivel, urlCanonica, agregador });
  assert.deepEqual(evidenciaDe([v(1, 'oficial')]), { evidencia: 'direta', veiculos: 1 });
  assert.deepEqual(evidenciaDe([v(1, 'imprensa')]), { evidencia: 'uma', veiculos: 1 });
  assert.deepEqual(evidenciaDe([v(1, 'imprensa'), v(1, 'imprensa', 'f1.com/b')]), { evidencia: 'uma', veiculos: 1 }, 'a mesma redação duas vezes não confirma nada');
  assert.deepEqual(evidenciaDe([v(1, 'imprensa'), v(2, 'imprensa')]), { evidencia: 'varias', veiculos: 2 });
  assert.deepEqual(evidenciaDe([v(1, 'imprensa'), v(2, 'comunidade')]), { evidencia: 'uma', veiculos: 2 }, 'comentário não confirma');
  assert.deepEqual(evidenciaDe([v(9, 'comunidade', 'anthropic.com/news/x', true)]), { evidencia: 'direta', veiculos: 1 }, 'agregador que aponta para quem fez');
  assert.deepEqual(evidenciaDe([v(9, 'comunidade', 'f1.com/a', true), v(1, 'imprensa')]), { evidencia: 'uma', veiculos: 1 }, 'agregador da mesma matéria não soma');
  assert.ok(dominioOficial('docs.anthropic.com/x') && !dominioOficial('notanthropic.com/x') && !dominioOficial('anthropic.com.golpe.net/x'));
});

test('filtro de veículo geral deixa passar só o que é de IA', () => {
  for (const t of ['Justiça analisa uso de IA em escolas', 'ChatGPT ganha modo novo', 'O que muda com a inteligência artificial', 'Anthropic contrata no Brasil']) assert.ok(ehSobreIa(t), t);
  for (const [t, corpo] of [
    ['Motorola Edge cai de preço na Amazon', 'O celular tem câmera com IA e tela grande. Veja a oferta.'],
    ['Apple declara modelos obsoletos', 'A lista foi atualizada hoje.'],
    ['Ele ia embora quando a luz acabou', ''],
    ['Meta de emissões fica para 2030', ''],
  ] as const) assert.ok(!ehSobreIa(t, corpo), t);
});

test('nomes ambíguos respeitam a grafia', () => {
  const chaves = (t: string) => assuntosDe(t).map((a) => a.chave);
  assert.ok(chaves('Meta libera Muse no Brasil').includes('meta'));
  assert.ok(!chaves('A meta de vendas subiu').includes('meta'));
  assert.ok(!chaves('Move the cursor to the left').includes('cursor'));
  assert.deepEqual(chaves('Claude Code 2.1.353').sort(), ['claude', 'claude-code']);
  assert.ok(chaves('GPT-6.3 Astra chega ao ChatGPT').includes('gpt'));
});

test('categoria por regra', () => {
  assert.equal(categoriaDe('Startup raises $40 million to build agents', ''), 'mercado');
  assert.equal(categoriaDe('Câmara adia votação do Marco Legal da IA', ''), 'mercado');
  assert.equal(categoriaDe('Introducing GPT-9 for long documents', ''), 'modelos');
  assert.equal(categoriaDe('We must slow down | Maria Silva', ''), 'analise');
  assert.equal(categoriaDe('Editor ganha plugin de agentes', ''), 'ferramentas');
  assert.equal(categoriaDe('Qualquer título', '', 'pesquisa'), 'pesquisa');
});

test('seção escolhida pelo redator é conferida', () => {
  const ver = (sugerida: Parameters<typeof secaoCerta>[0], titulo: string, p: { resumo?: string; confirmada?: boolean; fontes?: { titulo: string; categoria: string | null }[] } = {}) =>
    secaoCerta(sugerida, { titulo, resumo: p.resumo ?? 'Um resumo qualquer.', confirmada: p.confirmada ?? false, fontes: p.fontes ?? [{ titulo: 'A headline', categoria: null }] });
  assert.equal(ver('analise', 'Processo diz que robô de conversa incentivou apostas'), 'mercado');
  assert.equal(ver('analise', 'Empresa publica relatório sobre as eleições', { confirmada: true }), 'mercado');
  assert.equal(ver('analise', 'Pesquisadora deixa laboratório e pede freio na IA', { resumo: 'Ela pediu demissão na sexta.', fontes: [{ titulo: 'Why I quit | Joana Prado', categoria: null }, { titulo: 'Researcher resigns', categoria: null }] }), 'mercado');
  assert.equal(ver('analise', 'Colunista defende lei para a IA', { fontes: [{ titulo: 'We need a law | Joana Prado', categoria: null }] }), 'analise', 'coluna continua opinião');
  assert.equal(ver('analise', 'Boletim comenta nova lei', { fontes: [{ titulo: 'Weekly', categoria: 'analise' }] }), 'analise', 'a fonte é de análise');
  assert.equal(ver('analise', 'Empresa publica relatório sobre as eleições', { confirmada: true, fontes: [] }), 'mercado', 'só agregador apontando para quem fez');
  assert.equal(ver('analise', 'Repórter testa conselhos de beleza do Claude'), 'analise', 'relato sem sinal de notícia');
  assert.equal(ver('analise', 'Laboratório lança modelo de voz em tempo real', { confirmada: true }), 'modelos', 'mais de um veículo deu: é notícia');
  assert.equal(ver('analise', 'Provas matemáticas com o Gemini', { confirmada: true, fontes: [{ titulo: 'Proofs', categoria: 'pesquisa' }] }), 'pesquisa');
  assert.equal(ver('modelos', 'OpenAI acelera modelos em chips novos'), 'ferramentas');
  assert.equal(ver('modelos', 'Anthropic vai bloquear uso do Claude em pesquisa'), 'mercado');
  assert.equal(ver('modelos', 'Gemini Cobalto chega ao editor', { fontes: [{ titulo: 'Google launches Gemini Cobalto, a fast new model', categoria: null }] }), 'modelos');
  assert.equal(ver('pesquisa', 'Qualquer coisa'), 'pesquisa');
  assert.equal(ver('analise', 'Guia explica mistura de especialistas', { resumo: 'O modelo tem 1,1 trilhão de parâmetros e usa 55 bilhões por vez.' }), 'analise', 'tamanho de modelo não é dinheiro');
  assert.equal(ver('analise', 'Orbita paga US$ 5 bilhões por modelo de 2 trilhões de parâmetros'), 'mercado');
});

test('nota: anúncio com cobertura vale mais que caso de cliente e correção de versão', () => {
  const base = { categoria: 'ferramentas' as const, pesoDaFonte: 5, veiculos: 1, pontosHn: 0, votosDeArtigo: 0, assuntos: assuntosDe('OpenAI'), soLancamento: false, direta: true };
  const anuncio = notaDe({ ...base, titulo: 'OpenAI opens new API for agents', veiculos: 3, pontosHn: 600 });
  const cliente = notaDe({ ...base, titulo: 'How Acme uses OpenAI to answer tickets' });
  const correcao = notaDe({ ...base, titulo: 'Codex 0.12.7', pesoDaFonte: 3, soLancamento: true });
  for (const titulo of ['At Acme, a designer turns ideas into software with Codex', 'How teams across Acme build software with Codex', 'Acme completes 3 months of work in 2 days with Codex']) assert.ok(anuncio > notaDe({ ...base, titulo }) + 8, titulo);
  for (const titulo of ['OpenAI builds a new data center', 'How to build an agent with OpenAI', 'How we built our voice agent']) assert.ok(notaDe({ ...base, titulo }) > cliente + 4, titulo);
  assert.ok(anuncio > cliente + 8 && anuncio > correcao + 8, `${anuncio} ${cliente} ${correcao}`);
  const simples = notaDe({ ...base, titulo: 'OpenAI opens an office' });
  for (const titulo of ['Celulares com câmera de 50 MP e IA em promoção', 'This Lifetime Deal Puts Five Chatbots in One Place', 'The best Monday deals on smart speakers', 'Robô aspirador com IA sai com 40% de desconto']) assert.ok(notaDe({ ...base, titulo }) <= simples - 4, titulo);
  for (const titulo of ['Data centre partner pays steep cost on debt sale', 'Acme adapta ofertas para reter clientes', 'The $3 billion deal behind the new lab', 'Conselho recusa oferta pela empresa']) assert.equal(notaDe({ ...base, titulo }), simples, titulo);
});
