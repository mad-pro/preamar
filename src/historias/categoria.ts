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

/** O que entra em cada seção. É o que o redator recebe e o que o portal segue. */
export const definicoes: Record<Categoria, string> = {
  modelos: 'lançamento, atualização, preço ou avaliação de um modelo de IA. Não basta a notícia citar um modelo.',
  ferramentas: 'recurso, aplicativo, integração, API ou infraestrutura que alguém já usa ou vai usar.',
  pesquisa: 'estudo, artigo científico ou experimento com método e resultado.',
  mercado: 'empresas, dinheiro, contratações e demissões, processos na justiça, leis, governo, eleições, segurança pública e regras de uso que uma empresa impõe.',
  analise: 'só coluna assinada, ensaio, entrevista ou relato pessoal. Notícia sobre algo polêmico não é opinião.',
};
export const ehCategoria = (v: unknown): v is Categoria => typeof v === 'string' && Object.hasOwn(categorias, v);

const MODELOS = new RegExp(
  [
    // Claude Code e Gemini CLI têm número de versão, mas são programas e não modelos.
    String.raw`\b(?:gpt|claude(?! code)|gemini(?! cli)|gemma|llama|muse|qwen|grok|glm|kimi|deepseek|mistral|phi|veo|sora|lyria|nemotron|opus|sonnet|haiku|fable|nano banana)[- ](?:[a-z]+[- ])?v?\d[\w.]*`,
    String.raw`\b(?:new|fast|frontier|open|open[- ]weight|open[- ]source|reasoning|image|video|voice|small|local|novo|novos)\b.{0,40}\b(?:models?|modelos?)\b`,
    String.raw`\b(?:lanca|apresenta|introducing|launch\w*|releas\w+)\b.{0,50}\b(?:models?|modelos?)\b`,
    String.raw`\bmodelo de linguagem\b|\bsystem card\b|\bopen[- ]weights?\b`,
  ].join('|'),
);
const MERCADO =
  /\b(?:fund(?:ing|ed)?|raises?|raised|valuation|billion|million|[\d.]+ ?(?:bi|mi)|bilh(?:ao|oes)|bilionari\w+|milh(?:ao|oes)|acqui\w+|compra|investi\w+|ipo|stock|shares|acoes|lawsuit|sues?|sued|suing|processa(?:d[oa]s?|m)?|processo (?:diz|acusa|contra|na justica)|acao judicial|court|judge|justica|tribunal|congress\w*|camara|senate|senado|deputad\w+|governo|government|ftc|regulat\w+|regulacao|marco legal|ai act|antitrust|antitruste|bans?|banned|law|laws|lei|layoffs?|demiss\w+|demite\w*|resign\w*|steps? down|quits?|renuncia|elections?|voters?|eleic\w+|eleitor\w*|vai bloquear|bloqueia|proib\w+|ceo|revenue|receita|export|tariffs?|pentagon|union|sindicato|copyright|trump|xi|g20)\b|\$\d/;
const PESQUISA = /\b(?:paper|stud(?:y|ies)|estudos?|arxiv|benchmark\w*|datasets?|researchers (?:find|found|show|say|built|develop)\w*|pesquisadores)\b/;
const FERRAMENTAS =
  /\b(?:sdk|api|cli|plugins?|extension|changelog|release|developers?|desenvolvedor\w*|coding|codex|copilot|agents?|agentes?|assistente|mcp|workflows?|integrat\w+|codigo aberto|kubernetes|deploy\w*|inference|apps?|windows|voz|voice|now available|ja esta disponivel)\b/;

// Coluna assinada: "Título | Nome da Pessoa", "Título | Letters", "Opinião: ...".
const OPINIAO = /\|\s*(?:(?:brief )?letters?|\p{Lu}[\p{L}'’.-]+(?: \p{L}[\p{L}'’.-]+){1,3}(?: and others)?)\s*$|^(?:opini[aã]o|opinion|an[aá]lise|editorial)\s*[:|]/iu;

/** "1,1 trilhão de parâmetros" é tamanho de modelo, e não dinheiro. O que tem cifrão continua valendo. */
const semTamanho = (t: string) =>
  /\bparamet(?:ros?|ers?)\b/.test(t) ? t.replace(/(?<![\d.,$]|\$ )\b\d[\d.,]* ?(?:(?:bi|mi|tri)lh(?:ao|oes)|(?:b|m|tr)illion|bi|mi|tri)\b/g, ' ') : t;
const ehMercado = (t: string) => MERCADO.test(semTamanho(t));

/** Palpite por regra: primeiro o que a fonte é, depois o que o título diz. Quem escreve a síntese pode corrigir. */
export function categoriaDe(titulo: string, trecho: string, daFonte?: string | null, assuntos: Iterable<Assunto> = []): Categoria {
  const t = normalizar(titulo);
  if (daFonte === 'pesquisa' || daFonte === 'analise') return daFonte;
  if (OPINIAO.test(titulo)) return 'analise';
  if (ehMercado(t)) return 'mercado';
  if (MODELOS.test(t)) return 'modelos';
  if (ehCategoria(daFonte)) return daFonte;
  if (PESQUISA.test(t)) return 'pesquisa';
  if (FERRAMENTAS.test(t)) return 'ferramentas';
  if ([...assuntos].some((a) => a.tipo === 'produto' && a.padrao.test(a.exato ? titulo : t))) return 'ferramentas';
  return ehMercado(normalizar(trecho.slice(0, 300))) ? 'mercado' : 'ferramentas';
}

interface ParaConferir {
  titulo: string;
  resumo: string;
  /** Saiu direto de quem fez ou em mais de um veículo. Nos dois casos é notícia, e não a opinião de alguém. */
  confirmada: boolean;
  fontes: readonly { titulo: string; categoria: string | null }[];
}

/** Confere a seção que o redator escolheu. Só corrige os dois enganos comuns: notícia em "opinião" e assunto qualquer em "modelos". */
export function secaoCerta(sugerida: Categoria, { titulo, resumo, confirmada, fontes }: ParaConferir): Categoria {
  const palpite = () => {
    const c = categoriaDe(titulo, resumo, fontes.length > 0 && fontes.every((f) => f.categoria === 'pesquisa') ? 'pesquisa' : null);
    return c === 'analise' ? 'mercado' : c;
  };
  if (sugerida === 'modelos' && ![titulo, ...fontes.map((f) => f.titulo)].some((x) => MODELOS.test(normalizar(x)))) return palpite();
  if (sugerida === 'analise') {
    const opiniao = fontes.some((f) => f.categoria === 'analise') || (fontes.length > 0 && fontes.every((f) => OPINIAO.test(f.titulo)));
    if (!opiniao && (confirmada || ehMercado(normalizar(`${titulo} . ${resumo}`)))) return palpite();
  }
  return sugerida;
}
