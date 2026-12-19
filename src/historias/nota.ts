import type { Assunto } from './assuntos.ts';
import type { Categoria } from './categoria.ts';

export interface DadosDaNota {
  titulo: string;
  categoria: Categoria;
  pesoDaFonte: number;
  veiculos: number;
  pontosHn: number;
  votosDeArtigo: number;
  assuntos: readonly Assunto[];
  soLancamento: boolean;
  direta: boolean;
}

// Caso de cliente e parceria comercial saem nos mesmos canais dos anúncios de verdade, mas raramente mudam algo para quem lê.
// "How to" e "how we" ficam de fora: um é passo a passo e o outro é quem fez contando como fez.
export const PUBLICIDADE =
  /^how (?!to\b|we\b|i\b|you\b|gpt|claude|gemini).{2,60}\b(?:lets?|uses?|using|brings?|built|builds?|building|turns?|scales?|helps?|saves?|cuts?|creates?|is|are|made|makes|transform\w*|improv\w+|automat\w+|puts?|runs?|gets?)\b|\b\d+(?:\.\d+)?x (?:as )?fast\w*\b.{0,40}\bwith\b|\bworks with (?:claude|chatgpt|openai)|^at .{2,40}, an? .{3,60}\b(?:turns?|builds?|uses?|ships?)\b|\b(?:builds?|built|completes?|turns?|keeps?|secures?|automates?|scales?|cuts?|ships?)\b.{3,70}\bwith\b.{0,30}\b(?:codex|chatgpt|claude|gemini|copilot)\b|\bexpands? partnership|\bcustomer stor|\bwebinar\b|\b(?:meet|hear) .{2,40}\bat\b|\bmaking ai\b|\bpowered by\b.{0,30}\bbedrock\b|\bnow available (?:in|on) (?:the )?aws\b|[’']s .{3,40} on (?:why|how|what|the)\b/i;
// Vitrine de loja. "Oferta", "deal" e "sale" sozinhos ficam de fora: são também compra de empresa, acordo e venda de dívida.
const VITRINE = /\bem (?:promo[cç][aã]o|oferta)\b|\bpromo[cç][oõ]es d[aeo]\b|\bcupo(?:m|ns) de\b|\blifetime (?:deal|subscription|access)\b|\b(?:best|top)\b.{0,40}\bdeals\b|\b\d+% (?:off\b|de desconto)|\b(?:menor pre[cç]o|lowest price)\b/i;
const MENOR = /\byear in review\b|\brecap\b|\bretrospectiva\b|^(?:entenda|veja|confira|saiba|como|o que e|5|7|10)\b|\bdicas\b|\bprompts? para\b/i;

/** Nota de importância. Serve para ordenar a edição, e não aparece para o leitor. */
export function notaDe(d: DadosDaNota): number {
  let n = d.pesoDaFonte * 1.6 + 3.2 * Math.log2(1 + d.veiculos);
  const nomes = d.assuntos.filter((a) => a.tipo !== 'tema');
  if (d.categoria === 'modelos') n += 2;
  if (d.categoria === 'analise') n -= 1;
  // Artigo avulso de repositório com centenas por dia: só sobe se alguém mais falar dele.
  if (d.categoria === 'pesquisa' && d.pesoDaFonte === 1 && d.veiculos === 1) n -= 2.5;
  if (d.direta && !d.soLancamento) n += 0.6;
  if (nomes.some((a) => a.deIa)) n += 1.2;
  n += Math.min(0.9, nomes.length * 0.3);
  if (d.pontosHn > 60) n += Math.min(4, Math.log2(d.pontosHn / 60));
  if (d.votosDeArtigo > 10) n += Math.min(2, Math.log10(d.votosDeArtigo));
  if (d.soLancamento) n -= /\.0(?:\.0)?(?:\s|$)/.test(d.titulo) ? 1 : 4;
  if (PUBLICIDADE.test(d.titulo) || VITRINE.test(d.titulo)) n -= 5;
  else if (MENOR.test(d.titulo)) n -= 2;
  if (/^(?:ask|show|tell) hn\b/i.test(d.titulo)) n -= 4;
  return Math.round(Math.max(0, n) * 100) / 100;
}
