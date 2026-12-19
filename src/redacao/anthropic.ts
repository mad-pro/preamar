import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { ConfigDaRedacao } from '../config.ts';
import { categorias } from '../historias/categoria.ts';
import { esquemaSintese, INSTRUCOES, RedacaoParada, type Correcao, type Material, type Redator, type Sintese } from './redator.ts';

// Modelos que aceitam reserva automática quando o filtro de segurança recusa um texto inofensivo.
const COM_RESERVA = /^claude-(?:fable-5-[12]|opus-5(?:-5)?|sonnet-5-5)$/;

/** Separa o erro que vale para todas as notícias do que vale só para esta. */
function traduzir(e: unknown, modelo: string): unknown {
  if (!(e instanceof Anthropic.APIError)) return e;
  if (e.status === 401 || e.status === 403) return new RedacaoParada('A chave da API foi recusada.');
  if (e.status === 402 || /credit balance/i.test(e.message)) return new RedacaoParada('A conta da API está sem saldo.');
  if (e.status === 404) return new RedacaoParada(`O modelo ${modelo} não existe para esta chave.`);
  if (e.status === 429) return new RedacaoParada('O limite da API foi atingido.');
  return e;
}
const pedido = ({ selo, fontes }: Material) => JSON.stringify({ selo, fontes });

/** O material e, na segunda vez, o texto anterior com o que precisa mudar. */
const conversa = (m: Material, c?: Correcao): { role: 'user' | 'assistant'; content: string }[] => [
  { role: 'user', content: pedido(m) },
  ...(c ? [
    { role: 'assistant' as const, content: JSON.stringify(c.anterior) },
    { role: 'user' as const, content: `Reescreva com estas correções e mantenha o resto, no mesmo formato e sem acrescentar fatos:\n${c.problemas.map((p) => `- ${p}`).join('\n')}` },
  ] : []),
];

export function redatorAnthropic(modelo: string, cliente = new Anthropic({ timeout: 90_000 })): Redator {
  return {
    nome: modelo,
    async escrever(material, correcao) {
      try {
        const r = await cliente.beta.messages.parse({
          model: modelo,
          max_tokens: 8000,
          system: INSTRUCOES,
          output_config: { effort: 'low', format: betaZodOutputFormat(esquemaSintese) },
          messages: conversa(material, correcao),
          ...(COM_RESERVA.test(modelo) ? { betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const } : {}),
        });
        if (r.stop_reason === 'refusal') throw new Error('O modelo recusou o texto.');
        if (r.stop_reason === 'max_tokens' || !r.parsed_output) throw new Error('A resposta veio incompleta.');
        return r.parsed_output;
      } catch (e) {
        throw traduzir(e, modelo);
      }
    },
  };
}

export const ENDERECO_DO_MIMO = 'https://api.xiaomimimo.com/anthropic';

// O MiMo fala o formato do Claude, mas não garante o esquema da resposta. O formato vai no pedido e é conferido aqui.
const FORMATO = `

Responda só com um objeto JSON, sem nada antes ou depois, com estes cinco campos de texto:
{"titulo": "até 100 caracteres", "resumo": "2 ou 3 frases curtas", "importa": "1 frase, ou vazio", "categoria": "${Object.keys(categorias).join(' | ')}", "relevancia": "alta | media | baixa"}`;

function lerJson(texto: string): Sintese {
  const inicio = texto.indexOf('{');
  const fim = texto.lastIndexOf('}');
  if (inicio < 0 || fim < inicio) throw new Error('A resposta não trouxe o resumo no formato pedido.');
  let dados: unknown;
  try {
    dados = JSON.parse(texto.slice(inicio, fim + 1));
  } catch {
    throw new Error('A resposta não trouxe o resumo no formato pedido.');
  }
  const r = esquemaSintese.safeParse(dados);
  if (!r.success) throw new Error(`Resposta fora do formato: ${r.error.issues.map((i) => i.path.join('.')).join(', ')}.`);
  return r.data;
}

export function redatorMimo(modelo: string, cliente: Anthropic): Redator {
  return {
    nome: modelo,
    async escrever(material, correcao) {
      const tentar = async () => {
        const r = await cliente.messages.create({
          model: modelo,
          max_tokens: 2000,
          system: INSTRUCOES + FORMATO,
          // Resumo curto não precisa de raciocínio longo, que aqui vem ligado e é cobrado como saída.
          thinking: { type: 'disabled' },
          messages: conversa(material, correcao),
        });
        if (r.stop_reason === 'max_tokens') throw new Error('A resposta veio incompleta.');
        return lerJson(r.content.map((b) => (b.type === 'text' ? b.text : '')).join(''));
      };
      try {
        // Formato errado costuma ser acaso: vale uma segunda tentativa.
        return await tentar().catch((e: unknown) => (e instanceof Anthropic.APIError ? Promise.reject(e) : tentar()));
      } catch (e) {
        throw traduzir(e, modelo);
      }
    },
  };
}

export function criarRedator(c: ConfigDaRedacao, chaveDoMimo = process.env['MIMO_API_KEY']): Redator | null {
  if (!c.ligada) return null;
  if (c.provedor === 'anthropic') return redatorAnthropic(c.modelo);
  return redatorMimo(c.modelo, new Anthropic({ apiKey: null, authToken: (chaveDoMimo ?? '').trim(), baseURL: c.endereco ?? ENDERECO_DO_MIMO, timeout: 90_000 }));
}
