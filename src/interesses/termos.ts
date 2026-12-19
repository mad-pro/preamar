import type { Banco } from '../banco/conexao.ts';
import { catalogoDeAssuntos } from '../historias/assuntos.ts';
import { filtroDosTermos } from '../historias/vigias.ts';
import { normalizar } from '../texto.ts';

export const LETRAS_DO_FILTRO = 1600;
const MAXIMO_DE_TERMOS = 80;

export interface Termo {
  texto: string;
  /** Veio com asterisco: aparece primeiro e o ruído não esconde. */
  foco: boolean;
}

/** Tira espaço, repetição e termo vazio. Maiúscula não faz diferença. */
export function lerTermos(bruto: string): Termo[] {
  const vistos = new Map<string, Termo>();
  for (const parte of bruto.split(/[,;\n]/)) {
    const foco = /^\s*\*/.test(parte);
    const texto = parte.replaceAll('*', ' ').replace(/\s+/g, ' ').trim();
    const chave = normalizar(texto);
    if (filtroDosTermos(texto)) vistos.set(chave, { texto: vistos.get(chave)?.texto ?? texto, foco: foco || (vistos.get(chave)?.foco ?? false) });
  }
  return [...vistos.values()].slice(0, MAXIMO_DE_TERMOS);
}
/** Em frase, para o assistente entender o que pesa mais. */
export function descreverInteresses(bruto: string): string {
  const termos = lerTermos(bruto);
  const nomes = (foco: boolean) => termos.filter((t) => t.foco === foco).map((t) => t.texto).join(', ');
  return [nomes(true) && `Prioridade: ${nomes(true)}.`, nomes(false) && `${nomes(true) ? 'Também interessa: ' : ''}${nomes(false)}.`].filter(Boolean).join(' ');
}
/** Para guardar: limpo e sem cortar um termo no meio. */
export function arrumarTermos(bruto: string): string {
  let lista = lerTermos(bruto);
  const escrita = () => lista.map((t) => `${t.foco ? '*' : ''}${t.texto}`).join(', ');
  while (escrita().length > LETRAS_DO_FILTRO) lista = lista.slice(0, -1);
  return escrita();
}

const TEMAS = new Set(catalogoDeAssuntos.filter((a) => a.tipo === 'tema').map((a) => normalizar(a.nome)));

export interface Toque {
  /** Está no título ou no resumo: a notícia fala disso. */
  fala: string[];
  /** Só aparece no corpo do texto: a notícia cita de passagem. */
  cita: string[];
  foco: boolean;
}
/** As mesmas palavras são procuradas a cada página e por muita gente. O achado vale até entrar ou mudar alguma notícia. */
const guardados = new WeakMap<Banco, { versao: string; achados: Map<string, ReadonlySet<number>> }>();
const TERMOS_GUARDADOS = 4000;
function ondeAparece(db: Banco, colunas: string, termo: string): ReadonlySet<number> {
  // A segunda parte muda quando outro processo escreve no banco, como os comandos de manutenção.
  const versao = `${db.buscaMudou}|${db.um<{ data_version: number }>('pragma data_version')!.data_version}`;
  let g = guardados.get(db);
  if (g?.versao !== versao || g.achados.size > TERMOS_GUARDADOS) guardados.set(db, (g = { versao, achados: new Map() }));
  const chave = `${colunas}|${normalizar(termo)}`;
  let ids = g.achados.get(chave);
  if (!ids) g.achados.set(chave, (ids = new Set(db.todos<{ id: number }>('select rowid id from busca where busca match ?', `{${colunas}} : (${filtroDosTermos(termo)})`).map((x) => x.id))));
  return ids;
}

export function toques(db: Banco, termos: readonly Termo[], ids: readonly number[]): Map<number, Toque> {
  const achados = new Map<number, Toque>();
  if (!ids.length) return achados;
  const procurar = (colunas: string, termo: string) => { const onde = ondeAparece(db, colunas, termo); return onde.size ? ids.filter((id) => onde.has(id)) : []; };
  for (const { texto: termo, foco } of termos) {
    // Tema só é marcado pelo título, então vale como assunto da notícia. Empresa e produto também vêm do corpo.
    const tema = TEMAS.has(normalizar(termo));
    const fala = new Set(procurar(tema ? 'titulo sintese assuntos' : 'titulo sintese', termo));
    const cita = tema ? [] : procurar('assuntos', termo).filter((id) => !fala.has(id));
    for (const [ids, onde] of [[fala, 'fala'], [cita, 'cita']] as const) for (const id of ids) {
      const t = achados.get(id) ?? { fala: [], cita: [], foco: false };
      if (onde === 'fala' && foco) {
        t.foco = true;
        t.fala.unshift(termo);
      } else t[onde].push(termo);
      achados.set(id, t);
    }
  }
  return achados;
}

/** Uma citação de passagem não basta. Duas, de interesses diferentes, já dizem que a notícia é do ramo da pessoa. */
export const motivosDe = (t: Toque | undefined): string[] => (!t ? [] : t.fala.length ? t.fala : t.cita.length >= 2 ? t.cita : []);
