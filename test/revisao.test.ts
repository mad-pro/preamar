import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Sintese } from '../src/redacao/redator.ts';
import { escreverRevisado, INSTRUCOES, RedacaoParada, type Correcao, type Redator } from '../src/redacao/redator.ts';
import { acertar, acertarFrase, problemasDe } from '../src/redacao/revisao.ts';

const s = (p: Partial<Sintese> = {}): Sintese => ({ titulo: 'Empresa lança assistente de voz', resumo: 'A empresa lançou um assistente que atende por voz.', importa: '', categoria: 'ferramentas', relevancia: 'media', ...p });
const material = { id: 1, selo: 'Direto da fonte', fontes: [] };

test('conserta gênero, plural, grafia e número', () => {
  for (const [antes, depois] of [
    ['Também chega 15 vozes novas e acesso pelo API para quem programa.', 'Também chegam 15 vozes novas e acesso pela API para quem programa.'],
    ['Quem usa a API da Google paga menos.', 'Quem usa a API do Google paga menos.'],
    ['Eles são co-fundadores da empresa.', 'Eles são cofundadores da empresa.'],
    ['Roda em placa com 24GB de memória.', 'Roda em placa com 24 GB de memória.'],
    ['Tem ganhos em codificação agêntica.', 'Tem ganhos em programação com agentes.'],
    ['Lançou dois modelos de peso aberto menores.', 'Lançou dois modelos abertos menores.'],
    ['Custa $0.02 por minuto e US$20 por mês.', 'Custa US$ 0,02 por minuto e US$ 20 por mês.'],
    ['Segundo o Exame, o repórter do BBC testou.', 'Segundo a Exame, o repórter da BBC testou.'],
  ] as const) assert.equal(acertar(antes), depois);
});

test('não mexe no que já está certo', () => {
  for (const t of [
    'O aplicativo chega 15 minutos depois e sai dois dias antes.', 'Chegam 15 vozes.', 'O API Gateway ganhou um painel.', 'A API do Google custa US$ 1,50.', 'O fundo tem R$ 1.500 por aluno.',
    'A nota caiu no Exame Nacional do Ensino Médio, diz o Reuters Institute.', 'Segundo o The Verge, o teste acabou.',
    'O Google lançou o modelo.', 'A versão 2.5 do modelo sai hoje.', 'Na Googleplex, a equipe comemorou.',
  ]) assert.equal(acertarFrase(t), t);
});

test('na frase, a empresa leva artigo; no título, não', () => {
  assert.equal(acertarFrase('OpenAI otimizou os modelos. Google fez o mesmo.'), 'A OpenAI otimizou os modelos. O Google fez o mesmo.');
  assert.equal(acertarFrase('OpenAI e Anthropic anunciaram um acordo.'), 'OpenAI e Anthropic anunciaram um acordo.');
  assert.equal(acertar('OpenAI acelera modelos'), 'OpenAI acelera modelos');
});

test('aponta termo sem explicação e frase vaga, e aceita termo explicado', () => {
  assert.deepEqual(problemasDe(s()), []);
  assert.match(problemasDe(s({ resumo: 'A equipe ajustou um kernel em 28 horas.' }))[0]!, /"kernel"/);
  assert.deepEqual(problemasDe(s({ resumo: 'A equipe ajustou o kernel, o programa que faz o chip trabalhar.' })), []);
  assert.deepEqual(problemasDe(s({ resumo: 'A empresa fez IPO (abertura de capital na bolsa).' })), []);
  assert.match(problemasDe(s({ importa: 'O caso coloca em foco os riscos.' }))[0]!, /concreto/);
  for (const termo of ['kernel', 'tokenizer', 'chegam 15 vozes']) assert.ok(INSTRUCOES.includes(termo), termo);
});

test('pede uma correção só e fica com a melhor versão', async () => {
  const ruim = s({ resumo: 'A equipe ajustou um kernel e rodou um benchmark.' });
  const redator = (segunda: () => Sintese) => {
    const pedidos: (Correcao | undefined)[] = [];
    const r: Redator = { nome: 'teste', escrever: async (_m, c) => (pedidos.push(c), c ? segunda() : ruim) };
    return { r, pedidos };
  };
  const boa = redator(() => s());
  assert.deepEqual(await escreverRevisado(boa.r, material), s());
  assert.equal(boa.pedidos.length, 2);
  assert.deepEqual([boa.pedidos[1]!.anterior, boa.pedidos[1]!.problemas.length], [ruim, 2]);

  assert.equal(await escreverRevisado(redator(() => ruim).r, material), ruim, 'não melhorou, fica a primeira');
  assert.equal(await escreverRevisado(redator(() => { throw new Error('formato'); }).r, material), ruim, 'falha na correção não perde o texto');
  await assert.rejects(escreverRevisado(redator(() => { throw new RedacaoParada('chave'); }).r, material), RedacaoParada);
  let vezes = 0;
  await escreverRevisado({ nome: 'teste', escrever: async () => (vezes++, s()) }, material);
  assert.equal(vezes, 1, 'texto bom não gasta segunda chamada');
});
