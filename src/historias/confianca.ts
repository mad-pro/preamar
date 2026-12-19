import type { Nivel } from '../coleta/catalogo.ts';

/**
 * O selo é uma regra que qualquer pessoa pode conferir. Ele não diz que a notícia é verdadeira:
 * diz quem está contando.
 *   direta  quem fez publicou no próprio endereço
 *   varias  duas redações ou mais noticiaram
 *   uma     só uma fonte até agora
 */
export type Evidencia = 'direta' | 'varias' | 'uma';

export const selos: Record<Evidencia, { nome: string; explica: string }> = {
  direta: { nome: 'Direto da fonte', explica: 'Quem fez publicou no próprio site.' },
  varias: { nome: 'Mais de um veículo', explica: 'Duas redações ou mais deram a mesma notícia.' },
  uma: { nome: 'Uma fonte só', explica: 'Por enquanto só uma fonte fala disso. Vale esperar confirmação.' },
};

const DOMINIOS_OFICIAIS = [
  'openai.com', 'anthropic.com', 'claude.com', 'deepmind.google', 'blog.google', 'research.google', 'ai.google.dev', 'ai.meta.com', 'about.fb.com', 'mistral.ai', 'x.ai',
  'qwen.ai', 'deepseek.com', 'moonshot.ai', 'kimi.com', 'z.ai', 'cohere.com', 'nvidia.com', 'microsoft.com', 'apple.com', 'aws.amazon.com', 'github.blog', 'huggingface.co', 'arxiv.org',
  'modelcontextprotocol.io', 'cursor.com', 'thinkingmachines.ai', 'elevenlabs.io', 'stability.ai', 'perplexity.ai',
];

export function dominioOficial(urlCanonica: string): boolean {
  const host = urlCanonica.split('/')[0]!;
  return DOMINIOS_OFICIAIS.some((d) => host === d || host.endsWith(`.${d}`));
}

export interface VozDaHistoria {
  /** Quem fala: o número da fonte ou o nome da redação. */
  fonteId: number | string;
  nivel: Nivel;
  /** Agregador: o item só aponta para a página de outra pessoa. */
  agregador: boolean;
  urlCanonica: string;
}

export function evidenciaDe(vozes: readonly VozDaHistoria[]): { evidencia: Evidencia; veiculos: number } {
  const diretas = vozes.some((v) => (v.agregador ? dominioOficial(v.urlCanonica) : v.nivel === 'oficial' || v.nivel === 'pesquisa'));
  const redacoes = new Set(vozes.filter((v) => !v.agregador && v.nivel === 'imprensa').map((v) => v.fonteId));
  // O agregador só conta quando aponta para um endereço que nenhuma outra fonte trouxe.
  const proprias = new Set(vozes.filter((v) => !v.agregador).map((v) => v.fonteId));
  const enderecos = new Set(vozes.filter((v) => !v.agregador).map((v) => v.urlCanonica));
  const deFora = new Set(vozes.filter((v) => v.agregador && !enderecos.has(v.urlCanonica)).map((v) => v.urlCanonica.split('/')[0]!));
  return { evidencia: diretas ? 'direta' : redacoes.size >= 2 ? 'varias' : 'uma', veiculos: Math.max(1, proprias.size + (proprias.size ? 0 : deFora.size)) };
}
