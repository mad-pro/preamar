import { cortar } from '../texto.ts';
import type { Sintese } from './redator.ts';

/** Tira travessão e espaço sobrando, e corta em palavra inteira. */
export const limpar = (s: string, max: number) => cortar(s.replace(/\s*[—–]\s*/g, ', ').replace(/\s+/g, ' ').trim(), max);

/** Termos que o leitor comum não conhece, e como dizer a mesma coisa. Vale para as instruções e para a conferência. */
const GLOSSARIO: readonly [termo: string, padrao: RegExp, troca: string][] = [
  ['agêntico', /\bagêntic[oa]s?\b/iu, 'com agentes, que fazem tarefas sozinhos'],
  ['benchmark', /\bbenchmarks?\b/iu, 'teste comparativo'],
  ['brief', /\bbriefs?\b/iu, 'roteiro de campanha'],
  ['checkpoint', /\bcheckpoints?\b/iu, 'versão do modelo'],
  ['deploy', /\bdeploys?\b/iu, 'colocar no ar'],
  ['embedding e espaço vetorial', /\bembeddings?\b|\bespaço vetorial\b/iu, 'forma de comparar textos e imagens pelo sentido'],
  ['escalonamento', /\bescalonamento\b/iu, 'aumento de tamanho do modelo'],
  ['fine-tuning', /\bfine[- ]tuning\b/iu, 'ajuste com dados próprios'],
  ['full-duplex', /\bfull[- ]duplex\b/iu, 'fala e ouve ao mesmo tempo'],
  ['inferência', /\binferência\b/iu, 'o uso do modelo depois de pronto'],
  ['IPO', /\bIPO\b/u, 'abertura de capital na bolsa'],
  ['kernel', /\bkernels?\b/iu, 'programa que faz o chip trabalhar'],
  ['LLM', /\bLLMs?\b/u, 'modelo de linguagem'],
  ['open source', /\bopen[- ]source\b/iu, 'código aberto'],
  ['open weights', /\bopen[- ]weights?\b/iu, 'modelo aberto, que qualquer um pode baixar'],
  ['pré-treino', /\bpré-treino\b|\bpré-treinamento\b/iu, 'a primeira fase, em que o modelo aprende com muito texto'],
  ['reverse acquihire', /\bacqui-?hires?\b/iu, 'contratar a equipe inteira em vez de comprar a empresa'],
  ['tokenizer', /\btokeni[sz](?:er|ador)(?:e?s)?\b/iu, 'a parte que divide o texto em pedaços'],
  ['workflow', /\bworkflows?\b/iu, 'rotina de trabalho'],
];
export const glossario = GLOSSARIO.map(([termo, , troca]) => `${termo}: ${troca}`).join('; ');

const PLURAL: Record<string, string> = { chega: 'chegam', sai: 'saem', surge: 'surgem', falta: 'faltam', existe: 'existem', aparece: 'aparecem', entra: 'entram', vem: 'vêm', resta: 'restam' };
const NUMERO = '(?:[2-9]|\\d{2,}|dois|duas|três|quatro|cinco|seis|sete|oito|nove|dez|doze|quinze|vinte|várias|vários|novas|novos)';
const TEMPO = '(?:segundos|minutos|horas|dias|semanas|meses|anos|vezes|pontos)';
// "Também chega 15 vozes". Só no começo da oração, onde o sujeito vem depois do verbo.
const CONCORDANCIA = new RegExp(`((?:^|[.;:,] |\\b(?:também|ainda|agora|onde|quando|e) )(?:também )?)(${Object.keys(PLURAL).join('|')}) (?=${NUMERO} (?!${TEMPO}\\b)\\p{L}+s\\b)`, 'giu');

const FEMININAS = 'OpenAI|Anthropic|Meta|Microsoft|NVIDIA|Nvidia|Apple|Amazon|Mistral|Alibaba|Samsung|Xiaomi|Tesla|SpaceX|xAI|Cloudflare|IBM|AMD|Intel|Adobe|Oracle|Perplexity|Moonshot|DeepSeek|Thinking Machines';
const artigo = (m: string, novo: string) => (m[0] === m[0]!.toUpperCase() ? novo[0]!.toUpperCase() + novo.slice(1) : novo);
const maiuscula = (antes: string, verbo: string, plural: string) => antes + (verbo[0] === verbo[0]!.toUpperCase() ? plural[0]!.toUpperCase() + plural.slice(1) : plural);

const FEMININO: Record<string, string> = { pelo: 'pela', do: 'da', no: 'na', ao: 'à', um: 'uma', o: 'a' };
/** Veículos que pedem artigo feminino: a Exame, a BBC. O Exame Nacional é outra coisa. */
const VEICULAS = String.raw`BBC|CNN|CartaCapital|Folha|Forbes|Bloomberg|Reuters(?! Institute)|VEJA|Veja|WIRED|Wired|Exame(?! (?:Nacional|Unificado|de|do|da)(?!\p{L}))`;

/** Conserta o que tem resposta certa sempre: gênero, plural, grafia e número. Não mexe no sentido. */
export function acertar(texto: string): string {
  return texto
    .replace(CONCORDANCIA, (_t, antes: string, verbo: string) => `${maiuscula(antes, verbo, PLURAL[verbo.toLowerCase()]!)} `)
    .replace(/(?<!\p{L})([Pp]elo|[Dd]o|[Nn]o|[Aa]o|[Uu]m|[Oo])(s?) (APIs?)(?!\p{L}| \p{Lu})/gu, (_t, a: string, s: string, api: string) => `${artigo(a, FEMININO[a.toLowerCase()]!)}${s} ${api}`)
    .replace(new RegExp(`(?<!\\p{L})([Pp]elo|[Dd]o|[Nn]o|[Aa]o|[Oo]) (${VEICULAS})(?!\\p{L})`, 'gu'), (_t, a: string, nome: string) => `${artigo(a, FEMININO[a.toLowerCase()]!)} ${nome}`)
    .replace(/(?<!\p{L})(pela|da|na|à) (Google|GitHub)(?!\p{L})/giu, (_t, a: string, nome: string) => `${artigo(a, ({ pela: 'pelo', da: 'do', na: 'no', à: 'ao' } as Record<string, string>)[a.toLowerCase()]!)} ${nome}`)
    .replace(/(^|[.!?] )A (Google|GitHub)(?!\p{L})/gu, '$1O $2')
    .replace(/\b([Cc])o-(fund\p{L}+)/gu, '$1o$2')
    .replace(/\b(?:codificação|programação) agêntica\b/giu, 'programação com agentes')
    .replace(/\b(modelos?) (?:de|com|em) pesos? abertos?\b/giu, (_t, m: string) => `${m} ${m.toLowerCase().endsWith('s') ? 'abertos' : 'aberto'}`)
    .replace(/(\d)(GB|MB|TB|GHz|MHz|kWh|MW|GW)\b/g, '$1 $2')
    .replace(/(?<![\p{L}$])(?:US)?\$ ?(?=\d)/gu, 'US$ ')
    .replace(/((?:US|R)\$ ?\d+)\.(\d{1,2})(?!\d)/g, '$1,$2');
}

/** Frase corrida pede artigo: "A OpenAI otimizou". Título não passa por aqui. */
export const acertarFrase = (texto: string) =>
  acertar(texto)
    .replace(new RegExp(`(^|[.!?] )(${FEMININAS}) (?!(?:e|de|do|da)\\b)(?=\\p{Ll})`, 'gu'), '$1A $2 ')
    .replace(/(^|[.!?] )(Google|GitHub) (?!(?:e|de|do|da)\b)(?=\p{Ll})/gu, '$1O $2 ');

const VAGAS = /\b(?:mostra o peso|coloca(?:m)? em foco|acende o alerta|pode influenciar|levanta (?:a )?quest(?:ão|ões)|reforça a importância|marca um novo capítulo|divisor de águas)\b/iu;
// Termo seguido de explicação está resolvido: "kernel, o programa que...", "IPO (abertura de capital)".
const EXPLICADO = /^\s*(?:\(|, (?:o|a|os|as|um|uma|que|ou seja|isto é|quando|em que)\b)/iu;

/** O que ficou ruim e só quem escreve resolve. Vazio quer dizer pronto. */
export function problemasDe(s: Sintese): string[] {
  const achados: string[] = [];
  const texto = [s.titulo, s.resumo, s.importa].map(acertar).join('\n');
  for (const [termo, padrao, troca] of GLOSSARIO) {
    const m = padrao.exec(texto);
    if (m && !EXPLICADO.test(texto.slice(m.index + m[0].length))) achados.push(`"${termo}" aparece sem explicação. Diga de outro jeito (${troca}) ou explique na mesma frase.`);
  }
  const vaga = VAGAS.exec(s.importa);
  if (vaga) achados.push(`"${vaga[0]}" não diz nada de concreto. Conte o efeito para alguém ou deixe "importa" vazio.`);
  if (s.titulo.length > 110) achados.push(`O título tem ${s.titulo.length} letras. Passe para até 100.`);
  return achados;
}
