import type { Banco } from '../banco/conexao.ts';
import { somarMes } from '../tempo.ts';
import { ehPlano, planos, type ChaveDePlano, type Plano } from './planos.ts';

export interface Assinatura {
  usuario_id: number;
  plano: ChaveDePlano;
  ciclo_inicio: string;
  ciclo_fim: string;
  dia_ancora: number;
  cancela_no_fim: number;
  provedor: string;
}
export interface Saldo {
  plano: Plano;
  usadas: number;
  restam: number;
  cicloInicio: string;
  renovaEm: string;
  cancelaNoFim: boolean;
}

function gravar(db: Banco, usuarioId: number, plano: ChaveDePlano, provedor: string, inicio: Date, ancora: number, agora: Date): Assinatura {
  db.rodar(
    `insert into assinaturas (usuario_id, plano, ciclo_inicio, ciclo_fim, dia_ancora, cancela_no_fim, provedor, atualizada_em) values (?, ?, ?, ?, ?, 0, ?, ?)
     on conflict (usuario_id) do update set plano = excluded.plano, ciclo_inicio = excluded.ciclo_inicio, ciclo_fim = excluded.ciclo_fim, dia_ancora = excluded.dia_ancora,
       cancela_no_fim = 0, provedor = excluded.provedor, atualizada_em = excluded.atualizada_em`,
    usuarioId, plano, inicio, somarMes(inicio, ancora), ancora, provedor, agora,
  );
  ajustarLimites(db, usuarioId, planos[plano]);
  return db.um<Assinatura>('select * from assinaturas where usuario_id = ?', usuarioId)!;
}

/** O que passa do limite do plano fica desligado, não apagado. Quem volta para o plano maior religa. */
function ajustarLimites(db: Banco, usuarioId: number, plano: Plano) {
  for (const [tabela, limite] of [['fontes', plano.fontes], ['vigias', plano.vigias]] as const) {
    db.rodar(`update ${tabela} set ativa = 0 where usuario_id = ? and ativa = 1 and id not in (select id from ${tabela} where usuario_id = ? and ativa = 1 order by id limit ?)`, usuarioId, usuarioId, limite);
  }
}

/** Assinatura em dia: se o ciclo virou, renova ou encerra na hora de ler. */
export function assinaturaDe(db: Banco, usuarioId: number, agora: Date): Assinatura {
  let a = db.um<Assinatura>('select * from assinaturas where usuario_id = ?', usuarioId);
  if (!a || !ehPlano(a.plano)) return gravar(db, usuarioId, 'praia', 'nenhum', agora, agora.getUTCDate(), agora);
  while (new Date(a.ciclo_fim) <= agora) {
    const inicio: Date = new Date(a.ciclo_fim);
    a = a.cancela_no_fim ? gravar(db, usuarioId, 'praia', 'nenhum', inicio, a.dia_ancora, agora) : gravar(db, usuarioId, a.plano, a.provedor, inicio, a.dia_ancora, agora);
  }
  return a;
}

export function saldoDe(db: Banco, usuarioId: number, agora: Date): Saldo {
  const a = assinaturaDe(db, usuarioId, agora);
  const plano = planos[a.plano];
  const { usadas } = db.um<{ usadas: number }>('select coalesce(sum(creditos), 0) usadas from consultas where usuario_id = ? and ciclo_inicio = ?', usuarioId, a.ciclo_inicio)!;
  return { plano, usadas, restam: Math.max(0, plano.consultas - usadas), cicloInicio: a.ciclo_inicio, renovaEm: a.ciclo_fim, cancelaNoFim: Boolean(a.cancela_no_fim) };
}

/** Plano novo vale na hora e começa um ciclo novo. */
export const mudarPlano = (db: Banco, usuarioId: number, plano: ChaveDePlano, provedor: string, agora: Date) =>
  db.transacao(() => gravar(db, usuarioId, plano, provedor, agora, agora.getUTCDate(), agora));

export function cancelarNoFim(db: Banco, usuarioId: number, cancelar: boolean, agora: Date): Assinatura {
  const a = assinaturaDe(db, usuarioId, agora);
  if (a.plano !== 'praia') db.rodar('update assinaturas set cancela_no_fim = ?, atualizada_em = ? where usuario_id = ?', cancelar, agora, usuarioId);
  return assinaturaDe(db, usuarioId, agora);
}

export function virarCiclos(db: Banco, agora: Date) {
  for (const { usuario_id } of db.todos<{ usuario_id: number }>('select usuario_id from assinaturas where ciclo_fim <= ?', agora)) assinaturaDe(db, usuario_id, agora);
}
