import type { Banco } from '../banco/conexao.ts';
import { assuntosDe } from '../historias/assuntos.ts';
import { filtroDosTermos } from '../historias/vigias.ts';
import { DIA, HORA, dataLocal, dataPorExtenso, dataValida, somarDias } from '../tempo.ts';
import { normalizar } from '../texto.ts';
import { itensDe, nomesDePeriodo, peso, ultimaEdicao, type Edicao, type Historia, type ItemDeEdicao, type Periodo } from './publicar.ts';

/** Encontra a edição pedida, ou explica o que existe no lugar dela. */
export function edicaoPedida(db: Banco, data: string | undefined, periodo: Periodo | undefined, agora: Date): { edicao: Edicao; itens: ItemDeEdicao[] } | { aviso: string } {
  const hoje = dataLocal(agora);
  const dia = !data ? undefined : data === 'hoje' ? hoje : data === 'ontem' ? somarDias(hoje, -1) : data;
  if (dia && !dataValida(dia)) return { aviso: 'Não entendi a data. Use AAAA-MM-DD, "hoje" ou "ontem".' };
  const edicao = db.um<Edicao>('select * from edicoes where (? is null or data = ?) and (? is null or periodo = ?) order by fim desc limit 1', dia, dia, periodo, periodo);
  if (edicao) return { edicao, itens: itensDe(db, edicao.id) };
  const ultima = ultimaEdicao(db);
  if (!ultima) return { aviso: 'Ainda não há edição publicada. A primeira sai no próximo horário, às 7h ou às 18h de Brasília.' };
  return { aviso: `Não há ${periodo ? nomesDePeriodo[periodo].toLowerCase() : 'edição'} em ${dia ? dataPorExtenso(dia) : 'nenhum dia'}. A mais recente é a ${nomesDePeriodo[ultima.periodo].toLowerCase()} de ${dataPorExtenso(ultima.data)}.` };
}

export function daEdicao(db: Banco, data: string, periodo: Periodo) {
  const edicao = db.um<Edicao>('select * from edicoes where data = ? and periodo = ?', data, periodo);
  if (!edicao) return null;
  return {
    edicao,
    itens: itensDe(db, edicao.id),
    anterior: db.um<Edicao>('select * from edicoes where fim < ? order by fim desc limit 1', edicao.fim),
    seguinte: db.um<Edicao>('select * from edicoes where fim > ? order by fim limit 1', edicao.fim),
  };
}

const NOTA_MINIMA = 5;

/** O que entrou depois da última edição (ou desde quando a pessoa pedir), da mais importante para a menos. */
export function agoraDe(db: Banco, usuarioId: number, agora: Date, { desde, limite = 30 }: { desde?: Date; limite?: number } = {}): { desde: Date; total: number; historias: Historia[] } {
  const ultima = ultimaEdicao(db);
  const inicio = desde ?? (ultima ? new Date(ultima.fim) : new Date(agora.getTime() - DIA));
  const todas = db
    .todos<Historia>(
      `select * from historias where (usuario_id is null or usuario_id = ?) and primeira_em > ? and nota >= ?
         and (? or id not in (select historia_id from edicao_itens where historia_id is not null))`,
      usuarioId, inicio, NOTA_MINIMA, desde !== undefined,
    )
    .sort((a, b) => peso(b) - peso(a) || b.primeira_em.localeCompare(a.primeira_em));
  return { desde: inicio, total: todas.length, historias: todas.slice(0, limite) };
}

/** Das fontes que a própria pessoa cadastrou, no período da edição. */
export const minhasNovidades = (db: Banco, usuarioId: number, e: Edicao) =>
  db.todos<Historia>('select * from historias where usuario_id = ? and ultima_em > ? and primeira_em <= ? order by ultima_em desc limit 12', usuarioId, e.inicio, e.fim);

export function tocaNosInteresses(db: Banco, interesses: string, ids: number[]): Set<number> {
  const filtro = filtroDosTermos(interesses);
  if (!filtro || !ids.length) return new Set();
  return new Set(
    db.todos<{ id: number }>('select rowid id from busca where busca match ? and rowid in (select value from json_each(?))', `{titulo sintese assuntos} : (${filtro})`, JSON.stringify(ids)).map((x) => x.id),
  );
}

export interface AssuntoNoAcervo {
  id: number;
  chave: string;
  nome: string;
  tipo: string;
  total: number;
  ultima_em: string;
}
export const assuntosDoAcervo = (db: Banco, usuarioId: number) =>
  db.todos<AssuntoNoAcervo>(
    `select a.id, a.chave, a.nome, a.tipo, count(*) total, max(h.ultima_em) ultima_em from assuntos a join historias_assuntos x on x.assunto_id = a.id join historias h on h.id = x.historia_id
      where h.usuario_id is null or h.usuario_id = ? group by a.id order by total desc, a.nome`, usuarioId,
  );

export function assuntoPorNome(db: Banco, nome: string): { achado?: { id: number; chave: string; nome: string }; parecidos: { nome: string }[] } {
  const limpo = normalizar(nome);
  const todos = db.todos<{ id: number; chave: string; nome: string }>('select id, chave, nome from assuntos order by nome');
  const chaves = assuntosDe(nome).map((a) => a.chave);
  const achado = todos.find((a) => a.chave === limpo || normalizar(a.nome) === limpo) ?? todos.find((a) => chaves.includes(a.chave));
  return { ...(achado ? { achado } : {}), parecidos: achado ? [] : todos.filter((a) => normalizar(a.nome).includes(limpo.slice(0, 4))).slice(0, 6) };
}

export function historiasDoAssunto(db: Banco, usuarioId: number, assuntoId: number, { desde, limite = 30, pular = 0 }: { desde?: Date; limite?: number; pular?: number } = {}) {
  const onde = `from historias h join historias_assuntos x on x.historia_id = h.id where x.assunto_id = ? and (h.usuario_id is null or h.usuario_id = ?) and (? is null or h.ultima_em >= ?)`;
  return {
    total: db.um<{ n: number }>(`select count(*) n ${onde}`, assuntoId, usuarioId, desde, desde)!.n,
    historias: db.todos<Historia>(`select h.* ${onde} order by h.primeira_em desc, h.id desc limit ? offset ?`, assuntoId, usuarioId, desde, desde, limite, pular),
  };
}

/** Achados ainda não vistos, por vigia. Ao ler, ficam marcados como vistos. */
export function novosAchados(db: Banco, usuarioId: number, agora: Date): { vigias: number; grupos: { nome: string; historias: Historia[] }[] } {
  return db.transacao(() => {
    const vigias = db.todos<{ id: number; nome: string }>('select id, nome from vigias where usuario_id = ? and ativa = 1 order by nome', usuarioId);
    const grupos = vigias.flatMap((v) => {
      const historias = db.todos<Historia>('select h.* from achados a join historias h on h.id = a.historia_id where a.vigia_id = ? and a.visto_em is null order by h.ultima_em desc limit 15', v.id);
      for (const h of historias) db.rodar('update achados set visto_em = ? where vigia_id = ? and historia_id = ?', agora, v.id, h.id);
      return historias.length ? [{ nome: v.nome, historias }] : [];
    });
    return { vigias: vigias.length, grupos };
  });
}

/** Publicações por hora do dia em Brasília: é a curva da maré. A linha prevista é a média dos dias anteriores. */
export function mareDoDia(db: Banco, inicioDoDia: Date, agora: Date): { horas: number[]; media: number[] | null; total: number } {
  const contar = (de: Date, ate: Date) =>
    db.todos<{ t: string }>(
      'select p.publicada_em t from publicacoes p join fontes f on f.id = p.fonte_id where f.usuario_id is null and p.ignorada = 0 and p.data_estimada = 0 and p.publicada_em >= ? and p.publicada_em < ?', de, ate,
    );
  const horas = Array<number>(24).fill(0);
  const fim = new Date(Math.min(inicioDoDia.getTime() + DIA, agora.getTime() + 1));
  const deHoje = contar(inicioDoDia, fim);
  for (const { t } of deHoje) horas[Math.min(23, Math.floor((Date.parse(t) - inicioDoDia.getTime()) / HORA))]!++;
  const DIAS = 7;
  const antes = contar(new Date(inicioDoDia.getTime() - DIAS * DIA), inicioDoDia);
  const media = Array<number>(24).fill(0);
  for (const { t } of antes) media[Math.floor(((Date.parse(t) - inicioDoDia.getTime()) % DIA + DIA) / HORA) % 24]! += 1 / DIAS;
  return { horas, media: antes.length >= 40 ? media : null, total: deHoje.length };
}
