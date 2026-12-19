import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import type { ConfigDaRedacao } from '../config.ts';
import { categorias } from '../historias/categoria.ts';
import { tipos } from '../historias/tipo.ts';
import { APRESENTAR, esquemaApresentacao } from '../repositorios/apresentar.ts';
import { esquemaSintese, esquemaTolerante, INSTRUCOES, RedacaoParada, type Correcao, type Material, type Redator } from './redator.ts';
import { COMPARAR, confirmados, esquemaComparacao } from './repetidas.ts';
import { esquemaTraducao, TRADUZIR } from './traducao.ts';

// Modelos que aceitam reserva automática quando o filtro de segurança recusa um texto inofensivo.
const COM_RESERVA = /^claude-(?:fable-5-[12]|opus-5(?:-5)?|sonnet-5-5)$/;

/** Separa o erro que vale para todas as notícias do que vale só para esta. */
function traduzirErro(e: unknown, modelo: string): unknown {
  if (!(e instanceof Anthropic.APIError)) return e;
  if (e.status === 401 || e.status === 403) return new RedacaoParada('A chave da API foi recusada.');
  if (e.status === 402 || /credit balance/i.test(e.message)) return new RedacaoParada('A conta da API está sem saldo.');
  if (e.status === 404) return new RedacaoParada(`O modelo ${modelo} não existe para esta chave.`);
  if (e.status === 429) return new RedacaoParada('O limite da API foi atingido.');
  return e;
}

type Conversa = { role: 'user' | 'assistant'; content: string }[];
const pedido = (dados: unknown): Conversa => [{ role: 'user', content: JSON.stringify(dados) }];

/** O material e, na segunda vez, o texto anterior com o que precisa mudar. */
const conversa = ({ selo, fontes }: Material, c?: Correcao): Conversa => [
  ...pedido({ selo, fontes }),
  ...(c ? [
    { role: 'assistant' as const, content: JSON.stringify(c.anterior) },
    { role: 'user' as const, content: `Reescreva com estas correções e mantenha o resto, no mesmo formato e sem acrescentar fatos:\n${c.problemas.map((p) => `- ${p}`).join('\n')}` },
  ] : []),
];

export function redatorAnthropic(modelo: string, cliente = new Anthropic({ timeout: 90_000 })): Redator {
  async function pedir<T extends z.ZodType>(system: string, messages: Conversa, esquema: T): Promise<z.output<T>> {
    try {
      const r = await cliente.beta.messages.parse({
        model: modelo,
        max_tokens: 8000,
        system,
        output_config: { effort: 'low', format: betaZodOutputFormat(esquema) },
        messages,
        ...(COM_RESERVA.test(modelo) ? { betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const } : {}),
      });
      if (r.stop_reason === 'refusal') throw new Error('O modelo recusou o texto.');
      if (r.stop_reason === 'max_tokens' || !r.parsed_output) throw new Error('A resposta veio incompleta.');
      return r.parsed_output as z.output<T>;
    } catch (e) {
      throw traduzirErro(e, modelo);
    }
  }
  return {
    nome: modelo,
    escrever: (material, correcao) => pedir(INSTRUCOES, conversa(material, correcao), esquemaSintese),
    traduzir: async (itens) => (await pedir(TRADUZIR, pedido(itens), esquemaTraducao)).itens,
    comparar: async (pares) => confirmados((await pedir(COMPARAR, pedido(pares), esquemaComparacao)).pares),
    apresentar: (r) => pedir(APRESENTAR, pedido(r), esquemaApresentacao),
  };
}

export const ENDERECO_DO_MIMO = 'https://api.xiaomimimo.com/anthropic';

// O MiMo fala o formato do Claude, mas não garante o esquema da resposta. O formato vai no pedido e é conferido aqui.
const soJson = (exemplo: string) => `\n\nResponda só com um objeto JSON, sem nada antes ou depois, neste formato:\n${exemplo}`;
const chaves = (o: object) => Object.keys(o).join(' | ');
const FORMATOS = {
  sintese: soJson(`{"titulo": "até 100 caracteres", "resumo": "2 ou 3 frases curtas", "importa": "1 frase, ou vazio", "categoria": "${chaves(categorias)}", "relevancia": "alta | media | baixa", "tipo": "${chaves(tipos)}"}`),
  traducao: soJson(`{"itens": [{"n": 1, "titulo": "título em português", "resumo": "1 ou 2 frases, ou vazio", "secao": "${chaves(categorias)}", "tipo": "${chaves(tipos)}"}]}\nA lista tem um item para cada item recebido, na mesma ordem.`),
  comparacao: soJson('{"pares": [{"n": 1, "a": "quem fez o quê", "b": "quem fez o quê", "mesmo": false}]}\nA lista tem um item para cada par recebido, na mesma ordem.'),
  apresentacao: soJson('{"o_que_e": "1 ou 2 frases", "para_quem": "1 frase", "precisa": "1 frase, ou vazio", "cuidado": "1 frase, ou vazio"}'),
};
/** Um item estragado não derruba os outros do lote: quem chama confere cada um. */
const loteSolto = z.object({ itens: z.array(z.unknown()) });
const paresSoltos = z.object({ pares: z.array(z.unknown()) });

function lerJson<T extends z.ZodType>(texto: string, esquema: T): z.output<T> {
  const inicio = texto.indexOf('{');
  const fim = texto.lastIndexOf('}');
  if (inicio < 0 || fim < inicio) throw new Error('A resposta não veio no formato pedido.');
  let dados: unknown;
  try {
    dados = JSON.parse(texto.slice(inicio, fim + 1));
  } catch {
    throw new Error('A resposta não veio no formato pedido.');
  }
  const r = esquema.safeParse(dados);
  if (!r.success) throw new Error(`Resposta fora do formato: ${r.error.issues.map((i) => i.path.join('.')).join(', ')}.`);
  return r.data;
}

export function redatorMimo(modelo: string, cliente: Anthropic): Redator {
  async function pedir<T extends z.ZodType>(system: string, messages: Conversa, esquema: T, max_tokens = 2000): Promise<z.output<T>> {
    const tentar = async () => {
      const r = await cliente.messages.create({
        model: modelo,
        max_tokens,
        system,
        // Texto curto não precisa de raciocínio longo, que aqui vem ligado e é cobrado como saída.
        thinking: { type: 'disabled' },
        messages,
      });
      if (r.stop_reason === 'max_tokens') throw new Error('A resposta veio incompleta.');
      return lerJson(r.content.map((b) => (b.type === 'text' ? b.text : '')).join(''), esquema);
    };
    try {
      // Formato errado costuma ser acaso: vale uma segunda tentativa.
      return await tentar().catch((e: unknown) => (e instanceof Anthropic.APIError ? Promise.reject(e) : tentar()));
    } catch (e) {
      throw traduzirErro(e, modelo);
    }
  }
  return {
    nome: modelo,
    escrever: (material, correcao) => pedir(INSTRUCOES + FORMATOS.sintese, conversa(material, correcao), esquemaTolerante),
    traduzir: async (itens) => (await pedir(TRADUZIR + FORMATOS.traducao, pedido(itens), loteSolto, 6000)).itens,
    comparar: async (pares) => confirmados((await pedir(COMPARAR + FORMATOS.comparacao, pedido(pares), paresSoltos, 6000)).pares),
    apresentar: (r) => pedir(APRESENTAR + FORMATOS.apresentacao, pedido(r), esquemaApresentacao),
  };
}

export function criarRedator(c: ConfigDaRedacao, chaveDoMimo = process.env['MIMO_API_KEY']): Redator | null {
  if (!c.ligada) return null;
  if (c.provedor === 'anthropic') return redatorAnthropic(c.modelo);
  return redatorMimo(c.modelo, new Anthropic({ apiKey: null, authToken: (chaveDoMimo ?? '').trim(), baseURL: c.endereco ?? ENDERECO_DO_MIMO, timeout: 90_000 }));
}
