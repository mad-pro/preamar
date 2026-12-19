import { normalizar } from '../texto.ts';
import type { Assunto } from './assuntos.ts';

export const categorias = {
  modelos: 'Modelos',
  ferramentas: 'Produtos e ferramentas',
  pesquisa: 'Pesquisa',
  mercado: 'Empresas, dinheiro e leis',
  analise: 'Análise e opinião',
} as const;
export type Categoria = keyof typeof categorias;
export const ehCategoria = (v: unknown): v is Categoria => typeof v === 'string' && Object.hasOwn(categorias, v);

const MODELOS = new RegExp(
  [
    String.raw`\b(?:gpt|claude|gemini|gemma|llama|muse|qwen|grok|glm|kimi|deepseek|mistral|phi|veo|sora|lyria|nemotron|opus|sonnet|haiku|fable|nano banana)[- ](?:[a-z]+[- ])?v?\d[\w.]*`,
    String.raw`\b(?:new|fast|frontier|open|open[- ]weight|open[- ]source|reasoning|image|video|voice|small|local|novo|novos)\b.{0,40}\b(?:models?|modelos?)\b`,
    String.raw`\b(?:lanca|apresenta|introducing|launch\w*|releas\w+)\b.{0,50}\b(?:models?|modelos?)\b`,
    String.raw`\bmodelo de linguagem\b|\bsystem card\b|\bopen[- ]weights?\b`,
  ].join('|'),
);
const MERCADO =
  /\b(?:fund(?:ing|ed)?|raises?|raised|valuation|billion|million|[\d.]+ ?(?:bi|mi)|bilh(?:ao|oes)|bilionari\w+|milh(?:ao|oes)|acqui\w+|compra|investi\w+|ipo|stock|shares|acoes|lawsuit|sues?|sued|suing|processa|court|judge|justica|tribunal|congress\w*|camara|senate|senado|deputad\w+|governo|government|ftc|regulat\w+|regulacao|marco legal|ai act|antitrust|antitruste|bans?|banned|law|laws|lei|layoffs?|demiss\w+|demite\w*|resign\w*|steps? down|renuncia|ceo|revenue|receita|export|tariffs?|pentagon|union|sindicato|copyright|trump|xi|g20)\b|\$\d/;
const PESQUISA = /\b(?:paper|stud(?:y|ies)|estudos?|arxiv|benchmark\w*|datasets?|researchers (?:find|found|show|say|built|develop)\w*|pesquisadores)\b/;
const FERRAMENTAS =
  /\b(?:sdk|api|cli|plugins?|extension|changelog|release|developers?|desenvolvedor\w*|coding|codex|copilot|agents?|agentes?|assistente|mcp|workflows?|integrat\w+|codigo aberto|kubernetes|deploy\w*|inference|apps?|windows|voz|voice|now available|ja esta disponivel)\b/;

// Coluna assinada: "Título | Nome da Pessoa", "Título | Letters", "Opinião: ...".
const OPINIAO = /\|\s*(?:(?:brief )?letters?|\p{Lu}[\p{L}'’.-]+(?: \p{L}[\p{L}'’.-]+){1,3}(?: and others)?)\s*$|^(?:opini[aã]o|opinion|an[aá]lise|editorial)\s*[:|]/iu;

/** Palpite por regra: primeiro o que a fonte é, depois o que o título diz. Quem escreve a síntese pode corrigir. */
export function categoriaDe(titulo: string, trecho: string, daFonte?: string | null, assuntos: Iterable<Assunto> = []): Categoria {
  const t = normalizar(titulo);
  if (daFonte === 'pesquisa' || daFonte === 'analise') return daFonte;
  if (OPINIAO.test(titulo)) return 'analise';
  if (MERCADO.test(t)) return 'mercado';
  if (MODELOS.test(t)) return 'modelos';
  if (ehCategoria(daFonte)) return daFonte;
  if (PESQUISA.test(t)) return 'pesquisa';
  if (FERRAMENTAS.test(t)) return 'ferramentas';
  if ([...assuntos].some((a) => a.tipo === 'produto' && a.padrao.test(a.exato ? titulo : t))) return 'ferramentas';
  return MERCADO.test(normalizar(trecho.slice(0, 300))) ? 'mercado' : 'ferramentas';
}
