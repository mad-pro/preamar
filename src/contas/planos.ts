/** Preços e limites são ponto de partida para teste. Mudar aqui muda no site, na ajuda e no assistente. */
export interface Plano {
  chave: ChaveDePlano;
  nome: string;
  centavos: number;
  consultas: number;
  fontes: number;
  vigias: number;
  para: string;
}
export type ChaveDePlano = 'praia' | 'costa' | 'altomar';

export const planos: Record<ChaveDePlano, Plano> = {
  praia: { chave: 'praia', nome: 'Praia', centavos: 0, consultas: 5, fontes: 0, vigias: 0, para: 'Para ler as duas edições e perguntar de vez em quando.' },
  costa: { chave: 'costa', nome: 'Costa', centavos: 2900, consultas: 40, fontes: 10, vigias: 3, para: 'Para quem pergunta toda semana e tem fontes do próprio ramo.' },
  altomar: { chave: 'altomar', nome: 'Alto-mar', centavos: 7900, consultas: 150, fontes: 25, vigias: 10, para: 'Para quem trabalha com isso e quer temas vigiados o dia todo.' },
};
export const ehPlano = (v: unknown): v is ChaveDePlano => typeof v === 'string' && Object.hasOwn(planos, v);
export const precoDe = (p: Plano) => (p.centavos ? `R$ ${(p.centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: p.centavos % 100 ? 2 : 0 })}` : 'Grátis');
