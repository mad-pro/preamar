import { normalizar } from '../texto.ts';
import { assuntosDe } from './assuntos.ts';

// Duas ou mais palavras com maiúscula, sem nada no meio: "Joana Prado" passa, "Coreia do Sul" e "Pessoa do Ano" não.
const NOME = /(?<![\p{L}\p{N}])\p{Lu}[\p{Ll}'’-]+(?: \p{Lu}[\p{L}'’-]*\p{Ll})+/gu;
const INICIO = 700;

const ESCALA: Record<string, number> = {
  m: 1e6, mi: 1e6, mn: 1e6, million: 1e6, milhao: 1e6, milhoes: 1e6, b: 1e9, bi: 1e9, bn: 1e9, billion: 1e9, bilhao: 1e9, bilhoes: 1e9,
  t: 1e12, tri: 1e12, trillion: 1e12, trilhao: 1e12, trilhoes: 1e12,
};

/** Nomes próprios citados no texto. Título em inglês fica de fora: lá toda palavra leva maiúscula. */
export function nomesProprios(titulo: string, trecho: string, idioma: string): Set<string> {
  const texto = trecho.slice(0, INICIO) + (idioma === 'pt' ? ` . ${titulo}` : '');
  const nomes = (texto.match(NOME) ?? []).map((n) => n.replace(/['’]s$/, ''));
  // Empresa e produto do catálogo aparecem em notícia demais para servir de pista.
  return new Set(nomes.filter((n) => !assuntosDe(n).length));
}

const QUANTIA = /(us\$|r\$|\$|€|£)\s?(\d[\d.,]*)\s?([a-z]+)?/g;

/** Valores de um milhão para cima, iguais em qualquer idioma: "$100m" e "US$ 100 mi" viram a mesma pista. */
export function quantias(texto: string): Set<string> {
  const achadas = new Set<string>();
  for (const [, moeda, numero, unidade] of normalizar(texto).matchAll(QUANTIA)) {
    const escala = ESCALA[unidade ?? ''];
    const limpo = numero!.replace(/[.,]$/, '');
    const valor = escala ? Number(limpo.replace(',', '.')) * escala : Number(limpo.replace(/[.,](?=\d{3}(?:\D|$))/g, ''));
    if (valor >= 1e6) achadas.add(`${moeda === '$' ? 'us$' : moeda} ${Math.round(valor)}`);
  }
  return achadas;
}

export const semQuantias = (texto: string) => normalizar(texto).replace(QUANTIA, ' ');

/** O que sobrevive à tradução: quem é citado e de quanto dinheiro se fala. */
export const pistasDe = (titulo: string, trecho: string, idioma: string) =>
  new Set([...nomesProprios(titulo, trecho, idioma), ...quantias(`${titulo} . ${trecho.slice(0, INICIO)}`)]);
