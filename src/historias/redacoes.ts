import { normalizar } from '../texto.ts';

/**
 * Redações conhecidas que chegam pelo agregador, e o nome que elas usam lá. Duas com a mesma notícia valem como confirmação.
 * Site que não está aqui aparece na lista de links, mas não confirma nada: muitos só copiam.
 */
const CONHECIDAS: readonly (readonly [chave: string, padrao: RegExp])[] = [
  ['agencia-brasil', /^agencia brasil/], ['band', /^band(?: ?news)?(?: tv| fm)?$/], ['bbc', /^bbc\b/], ['bloomberg', /^bloomberg\b/], ['canaltech', /^canaltech$/],
  ['carta-capital', /^carta ?capital$/], ['cnbc', /\bcnbc\b/], ['cnn', /^cnn\b/], ['convergencia-digital', /^convergencia ?digital$/], ['correio-braziliense', /^correio braziliense$/],
  ['dw', /^(?:dw|deutsche welle)\b/], ['epoca-negocios', /^epoca negocios$/], ['estadao', /^(?:o )?estadao\b|^o estado de s/], ['estado-de-minas', /^estado de minas$/], ['exame', /^exame$/],
  ['fast-company', /^fast company\b/], ['folha', /^folha(?: de s\. ?paulo)?$/], ['forbes', /^forbes\b/], ['g1', /^g1\b/], ['gazeta-do-povo', /^gazeta do povo$/], ['gzh', /^(?:gzh|zero hora)$/],
  ['infomoney', /^infomoney$/], ['istoe', /^isto ?e\b/], ['itatiaia', /\bitatiaia$/], ['jota', /^jota$/], ['metropoles', /^metropoles$/], ['mobile-time', /^mobile time$/], ['neofeed', /^neofeed$/],
  ['nexo', /^nexo(?: jornal)?$/], ['o-globo', /^o globo$/], ['olhar-digital', /^olhar digital$/], ['poder360', /^poder ?360$/], ['r7', /^r7\b/], ['reuters', /^reuters$/], ['sbt', /^sbt\b/],
  ['startups', /^startups$/], ['tecmundo', /^tecmundo$/], ['tecnoblog', /^tecnoblog$/], ['terra', /^terra$/], ['ti-inside', /^ti inside\b/], ['uol', /^uol\b/], ['valor', /^valor (?:economico|investe)$/], ['veja', /^veja\b/],
];

/** Um nome só para a mesma redação: "Exame" lida direto e "Exame" vinda do agregador são uma. */
export function redacaoConhecida(nome: string): string | null {
  const n = normalizar(nome);
  return CONHECIDAS.find(([, padrao]) => padrao.test(n))?.[0] ?? null;
}
