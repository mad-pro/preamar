import type { Banco } from '../banco/conexao.ts';
import { peso, type Historia } from '../edicoes/publicar.ts';
import { DIA } from '../tempo.ts';
import { modeloDe, relevancias, type Gosto, type Relevancia } from './aprender.ts';
import { avaliacoesDe } from './memoria.ts';
import { lerTermos, motivosDe, toques } from './termos.ts';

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
/** Medido em simulação: com a relevância pesando assim, 48 notas triplicam o acerto do topo da lista. */
const PESO_DA_RELEVANCIA = 8;
const PESO_DA_IMPORTANCIA = 0.2;
const DESCOBERTA = { estrelas: 3.8, aprendido: 0.6 };
const BAIXA = { estrelas: 2.2, aprendido: -0.5 };

export interface Escolhida {
  historia: Historia;
  /** Toca numa prioridade, marcada com asterisco. */
  foco: boolean;
  motivos: string[];
  /** Não está na lista da pessoa, mas é parecida com o que ela avaliou bem. */
  descoberta: boolean;
  relevancia: Relevancia | undefined;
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
  /** Escondidas pelo que as notas ensinaram. Sem relevância quando foi a própria pessoa que deu nota baixa. */
  baixas: { historia: Historia; relevancia: Relevancia | undefined }[];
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

  const r: ParaMim = { desde, lidas: todas.filter((h) => h.nota >= NOTA_MINIMA).length, total: 0, itens: [], grandes: [], ruido: [], baixas: [] };
  const aprendidas = modeloDe(db, gosto, agora).ensinou ? relevancias(db, gosto, todas, agora) : new Map<number, Relevancia>();
  const notas = avaliacoesDe(db, gosto.id, ids);
  const meus: (Escolhida & { valor: number; frente: boolean })[] = [];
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
    const relevancia = aprendidas.get(historia.id);
    const minha = notas.get(historia.id)?.estrelas ?? null;
    const estrelas = minha ?? relevancia?.estrelas ?? (toque?.foco ? 4.6 : motivos.length ? 3.9 : 3);
    const descoberta = !motivos.length && !propria && historia.nota >= NOTA_MINIMA && (minha ?? 0) < 3 && relevancia !== undefined && relevancia.estrelas >= DESCOBERTA.estrelas && relevancia.aprendido >= DESCOBERTA.aprendido;
    // Só esconde quem tem motivo para aparecer: o resto já não apareceria. Prioridade nunca some por palpite, só por nota da própria pessoa.
    if (motivos.length && (minha !== null ? minha <= 2 : !toque?.foco && relevancia !== undefined && relevancia.estrelas <= BAIXA.estrelas && relevancia.aprendido <= BAIXA.aprendido)) {
      r.baixas.push({ historia, relevancia: minha === null ? relevancia : undefined });
      continue;
    }
    const minima = origem?.lancamento || propria ? 0 : toque?.fala.length ? NOTA_DO_INTERESSE : NOTA_MINIMA;
    if (!descoberta && (!motivos.length || historia.nota < minima)) {
      if (!propria && estrelas > 2.5) resto.push(historia);
      continue;
    }
    const projeto = origem?.lancamento ? origem.f : undefined;
    const nova = projeto === undefined ? undefined : porProjeto.get(projeto);
    if (nova) {
      nova.anteriores++;
      continue;
    }
    const item = { historia, foco: toque?.foco ?? false, motivos, descoberta, relevancia, anteriores: 0, valor: estrelas * PESO_DA_RELEVANCIA + Math.min(25, peso(historia)) * PESO_DA_IMPORTANCIA + 0.3 * Math.min(3, toque?.fala.length ?? 0), frente: (toque?.foco ?? false) && estrelas >= 3.4 };
    meus.push(item);
    if (projeto !== undefined) porProjeto.set(projeto, item);
  }
  // Prioridade vai na frente, a não ser que as notas digam que aquele tipo não presta.
  meus.sort((a, b) => Number(b.frente) - Number(a.frente) || b.valor - a.valor);
  r.total = meus.length;
  const porFonte = new Map<number, number>();
  const variadas = meus.filter(({ historia }) => {
    const fonte = deUmaFonte.get(historia.id)?.f;
    if (fonte === undefined) return true;
    porFonte.set(fonte, (porFonte.get(fonte) ?? 0) + 1);
    return porFonte.get(fonte)! <= POR_FONTE;
  });
  r.itens = variadas.slice(0, LIMITE[periodo]).map(({ valor: _v, frente: _f, ...item }) => item);
  r.grandes = resto.filter((h) => peso(h) >= GRANDE).sort((a, b) => peso(b) - peso(a)).slice(0, GRANDES);
  r.ruido.sort((a, b) => peso(b.historia) - peso(a.historia));
  return r;
}

/** Notícias do filtro de alguém que ainda estão no idioma da fonte. O texto vai para o redator, e de quem é o filtro, não. */
export function semTextoNosFiltros(db: Banco, agora: Date, porPessoa = 6): number[] {
  const pessoas = db.todos<Gosto>("select id, interesses, ruido from usuarios u where interesses <> '' or exists (select 1 from avaliacoes a where a.usuario_id = u.id)");
  return [...new Set(pessoas.flatMap((p) => paraMim(db, p, agora).itens.filter((i) => i.historia.usuario_id === null && i.historia.sintese_por === null).slice(0, porPessoa).map((i) => i.historia.id)))];
}
