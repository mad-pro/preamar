import { significativas } from '../texto.ts';
import { assuntosDe } from './assuntos.ts';

export interface Traco {
  titulo: Set<string>;
  corpo: Set<string>;
  /** Empresas e pessoas citadas no título, com o produto trocado pela dona. */
  nomes: Set<string>;
  /** Números de versão ("5.5", "v2.1.353", "o3"). Dois lançamentos com versões diferentes não são a mesma notícia. */
  versoes: Set<string>;
}

// Produto e dona contam como um nome só: "Google lança Gemini X" e "Google lança Gemini Y" não têm dois nomes em comum.
const DONA: Record<string, string> = {
  chatgpt: 'openai', gpt: 'openai', codex: 'openai', sora: 'openai', 'sam-altman': 'openai',
  claude: 'anthropic', 'claude-code': 'anthropic', 'dario-amodei': 'anthropic',
  gemini: 'google', deepmind: 'google', gemma: 'google', veo: 'google', 'nano-banana': 'google', lyria: 'google', notebooklm: 'google', 'demis-hassabis': 'google', 'sundar-pichai': 'google',
  llama: 'meta', muse: 'meta', 'mark-zuckerberg': 'meta', copilot: 'microsoft', github: 'microsoft', 'satya-nadella': 'microsoft',
  grok: 'spacex', xai: 'spacex', 'elon-musk': 'spacex', tesla: 'spacex', 'jensen-huang': 'nvidia', qwen: 'alibaba', kimi: 'moonshot', glm: 'zai', siri: 'apple', alexa: 'amazon',
};

/** Tira plural e flexão, para "agente" e "agentes" contarem como a mesma palavra. */
export const raiz = (p: string) => (/\d/.test(p) || p.length < 5 ? p : p.replace(/(?:ies|es|s|ed|ing|mente)$/, ''));

// Num site só de IA, estas palavras estão em tudo e não distinguem nada.
const DO_RAMO = new Set(['ai', 'ia', 'ias', 'ais', 'inteligencia', 'artificial', 'intelligence', 'ainews']);
/** As palavras de um texto que dizem alguma coisa num site só de IA. */
export const uteis = (s: string) => significativas(s).filter((p) => !DO_RAMO.has(p));

export function tracar(titulo: string, trecho: string): Traco {
  const t = uteis(titulo);
  const versoes = new Set<string>();
  for (const p of t) {
    const m = /^(?:([a-z]+)-?)?v?(\d+(?:\.\d+)*)([a-z]?)$/.exec(p);
    if (m && (m[1] || m[2]!.includes('.')) && !/^(19|20)\d\d$/.test(m[2]!)) versoes.add(m[2]!);
  }
  return {
    titulo: new Set(t.map(raiz)),
    corpo: new Set(uteis(trecho.slice(0, 700)).slice(0, 70).map(raiz)),
    nomes: new Set(assuntosDe(titulo).filter((a) => a.tipo !== 'tema').map((a) => DONA[a.chave] ?? a.chave)),
    versoes,
  };
}

/** Quanto cada palavra distingue uma notícia da outra. Palavra rara pesa mais. */
export class Raridade {
  readonly #vezes = new Map<string, number>();
  #total = 0;

  somar(t: Traco) {
    this.#total++;
    for (const p of new Set([...t.titulo, ...t.corpo])) this.#vezes.set(p, (this.#vezes.get(p) ?? 0) + 1);
  }
  de(p: string): number {
    return Math.log(1 + (this.#total + 1) / ((this.#vezes.get(p) ?? 0) + 0.5));
  }
}

const PESO_TITULO = 3;

/** Cosseno entre os dois textos, com o título valendo mais que o corpo. De 0 a 1. */
export function semelhanca(a: Traco, b: Traco, r: Raridade): number {
  const peso = (t: Traco, p: string) => (t.titulo.has(p) ? PESO_TITULO : t.corpo.has(p) ? 1 : 0) * r.de(p);
  let produto = 0;
  let na = 0;
  let nb = 0;
  for (const p of new Set([...a.titulo, ...a.corpo])) {
    const pa = peso(a, p);
    na += pa * pa;
    produto += pa * peso(b, p);
  }
  for (const p of new Set([...b.titulo, ...b.corpo])) nb += peso(b, p) ** 2;
  return na && nb ? produto / Math.sqrt(na * nb) : 0;
}

/** Quanto do título mais curto aparece no outro. "Gemini Helium" cabe inteiro em "Gemini Helium já está disponível". */
export function contido(a: Traco, b: Traco, r: Raridade): { parte: number; palavras: number } {
  const soma = (l: Iterable<string>) => [...l].reduce((n, p) => n + r.de(p), 0);
  const iguais = emComum(a.titulo, b.titulo);
  const menor = Math.min(soma(a.titulo), soma(b.titulo));
  return { parte: menor ? soma(iguais) / menor : 0, palavras: iguais.length };
}

export const emComum = <T>(a: Set<T>, b: Set<T>) => [...a].filter((x) => b.has(x));
export const versoesDiferentes = (a: Traco, b: Traco) => a.versoes.size > 0 && b.versoes.size > 0 && emComum(a.versoes, b.versoes).length === 0;
