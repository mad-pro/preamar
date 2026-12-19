import type { Banco } from '../banco/conexao.ts';
import { peso, type Historia } from '../edicoes/publicar.ts';
import { catalogoDeAssuntos } from '../historias/assuntos.ts';
import { filtroDosTermos } from '../historias/vigias.ts';
import { DIA } from '../tempo.ts';
import { normalizar } from '../texto.ts';

/** O que a pessoa quer ver e o que ela não quer, em termos separados por vírgula. */
export interface Gosto {
  id: number;
  interesses: string;
  ruido: string;
}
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

interface Toque {
  /** Está no título ou no resumo: a notícia fala disso. */
  fala: string[];
  /** Só aparece no corpo do texto: a notícia cita de passagem. */
  cita: string[];
  foco: boolean;
}
function toques(db: Banco, termos: readonly Termo[], ids: readonly number[]): Map<number, Toque> {
  const achados = new Map<number, Toque>();
  if (!ids.length) return achados;
  // Comparar aqui é bem mais rápido do que mandar a lista inteira para o banco a cada termo.
  const pedidos = new Set(ids);
  const primeiro = ids.reduce((m, id) => Math.min(m, id), Infinity);
  const procurar = (colunas: string, termo: string) =>
    db.todos<{ id: number }>('select rowid id from busca where busca match ? and rowid >= ?', `{${colunas}} : (${filtroDosTermos(termo)})`, primeiro).filter((x) => pedidos.has(x.id));
  for (const { texto: termo, foco } of termos) {
    // Tema só é marcado pelo título, então vale como assunto da notícia. Empresa e produto também vêm do corpo.
    const tema = TEMAS.has(normalizar(termo));
    const fala = new Set(procurar(tema ? 'titulo sintese assuntos' : 'titulo sintese', termo).map((x) => x.id));
    const cita = tema ? [] : procurar('assuntos', termo).map((x) => x.id).filter((id) => !fala.has(id));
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
const motivosDe = (t: Toque | undefined): string[] => (!t ? [] : t.fala.length ? t.fala : t.cita.length >= 2 ? t.cita : []);

export function tocaNosInteresses(db: Banco, interesses: string, ids: number[]): Set<number> {
  return new Set([...toques(db, lerTermos(interesses), ids)].filter(([, t]) => motivosDe(t).length).map(([id]) => id));
}

export const periodos = { dia: { dias: 1, nome: '24 horas' }, tres_dias: { dias: 3, nome: '3 dias' }, semana: { dias: 7, nome: '7 dias' } } as const;
export type PeriodoDoFiltro = keyof typeof periodos;
export const ehPeriodoDoFiltro = (v: unknown): v is PeriodoDoFiltro => typeof v === 'string' && Object.hasOwn(periodos, v);
const LIMITE: Record<PeriodoDoFiltro, number> = { dia: 15, tres_dias: 25, semana: 40 };

const NOTA_MINIMA = 5;
/** Notícia de nicho tem nota baixa, mas é justamente o que a pessoa pediu. */
const NOTA_DO_INTERESSE = 3;
const GRANDE = 15;
const GRANDES = 3;
/** Uma fonte só não toma a lista inteira, por mais que publique. */
const POR_FONTE = 3;

export interface Escolhida {
  historia: Historia;
  /** Toca numa prioridade, marcada com asterisco. */
  foco: boolean;
  motivos: string[];
  /** Versões anteriores do mesmo projeto que saíram no período e ficaram resumidas nesta. */
  anteriores: number;
}
export interface ParaMim {
  desde: Date;
  lidas: number;
  total: number;
  itens: Escolhida[];
  grandes: Historia[];
  ruido: { historia: Historia; termo: string }[];
}

/** Separa o que entrou no período: o que interessa, o que é grande demais para ignorar e o que é ruído. */
export function paraMim(db: Banco, gosto: Gosto, agora: Date, periodo: PeriodoDoFiltro = 'dia'): ParaMim {
  const desde = new Date(agora.getTime() - periodos[periodo].dias * DIA);
  const todas = db.todos<Historia>('select * from historias where (usuario_id is null or usuario_id = ?) and primeira_em > ? and primeira_em <= ?', gosto.id, desde, agora);
  const ids = todas.map((h) => h.id);
  const interesses = toques(db, lerTermos(gosto.interesses), ids);
  const barulho = toques(db, lerTermos(gosto.ruido), ids);
  // Só as histórias de uma fonte só: quando vários veículos deram a notícia, ela vale por si.
  const deUmaFonte = new Map(
    db.todos<{ h: number; f: number; lancamento: number }>(
      "select p.historia_id h, min(p.fonte_id) f, min(f.tipo = 'lancamentos') lancamento from publicacoes p join fontes f on f.id = p.fonte_id where p.historia_id in (select value from json_each(?)) group by p.historia_id having min(p.fonte_id) = max(p.fonte_id)", JSON.stringify(ids),
    ).map((x) => [x.h, x]),
  );

  const r: ParaMim = { desde, lidas: todas.filter((h) => h.nota >= NOTA_MINIMA).length, total: 0, itens: [], grandes: [], ruido: [] };
  const meus: (Escolhida & { valor: number })[] = [];
  const porProjeto = new Map<number, (typeof meus)[number]>();
  const resto: Historia[] = [];
  for (const historia of todas.sort((a, b) => b.primeira_em.localeCompare(a.primeira_em) || b.id - a.id)) {
    const toque = interesses.get(historia.id);
    // Na fonte que a própria pessoa somou, uma citação já basta.
    const propria = historia.usuario_id !== null;
    const motivos = propria && toque && !toque.fala.length ? toque.cita : motivosDe(toque);
    const termo = toque?.foco ? undefined : barulho.get(historia.id)?.fala[0];
    if (termo) {
      if (motivos.length || historia.nota >= NOTA_MINIMA) r.ruido.push({ historia, termo });
      continue;
    }
    const origem = deUmaFonte.get(historia.id);
    const minima = origem?.lancamento || propria ? 0 : toque?.fala.length ? NOTA_DO_INTERESSE : NOTA_MINIMA;
    if (!motivos.length || historia.nota < minima) {
      if (!propria) resto.push(historia);
      continue;
    }
    const projeto = origem?.lancamento ? origem.f : undefined;
    const nova = projeto === undefined ? undefined : porProjeto.get(projeto);
    if (nova) {
      nova.anteriores++;
      continue;
    }
    const item = { historia, foco: toque?.foco ?? false, motivos, anteriores: 0, valor: peso(historia) + 1.5 * Math.min(3, toque?.fala.length ?? 0) };
    meus.push(item);
    if (projeto !== undefined) porProjeto.set(projeto, item);
  }
  meus.sort((a, b) => Number(b.foco) - Number(a.foco) || b.valor - a.valor);
  r.total = meus.length;
  const porFonte = new Map<number, number>();
  const variadas = meus.filter(({ historia }) => {
    const fonte = deUmaFonte.get(historia.id)?.f;
    if (fonte === undefined) return true;
    porFonte.set(fonte, (porFonte.get(fonte) ?? 0) + 1);
    return porFonte.get(fonte)! <= POR_FONTE;
  });
  r.itens = variadas.slice(0, LIMITE[periodo]).map(({ valor: _, ...item }) => item);
  r.grandes = resto.filter((h) => peso(h) >= GRANDE).sort((a, b) => peso(b) - peso(a)).slice(0, GRANDES);
  r.ruido.sort((a, b) => peso(b.historia) - peso(a.historia));
  return r;
}

/** Notícias do filtro de alguém que ainda estão no idioma da fonte. O texto vai para o redator, e de quem é o filtro, não. */
export function semTextoNosFiltros(db: Banco, agora: Date, porPessoa = 6): number[] {
  const pessoas = db.todos<Gosto>("select id, interesses, ruido from usuarios where interesses <> ''");
  return [...new Set(pessoas.flatMap((p) => paraMim(db, p, agora).itens.filter((i) => i.historia.usuario_id === null && i.historia.sintese_por === null).slice(0, porPessoa).map((i) => i.historia.id)))];
}
