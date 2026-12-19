import type { Banco } from '../banco/conexao.ts';
import type { Historia } from '../edicoes/publicar.ts';
import { ensinar } from './aprender.ts';

export const acoesDeSalvar = ['salvar', 'tirar', 'lida', 'nao_lida'] as const;
export type AcaoDeSalvar = (typeof acoesDeSalvar)[number];
export const ehAcaoDeSalvar = (v: unknown): v is AcaoDeSalvar => acoesDeSalvar.includes(v as AcaoDeSalvar);

/** Quem chama já conferiu se a pessoa pode ver a notícia. */
export function mudarSalva(db: Banco, usuarioId: number, historiaId: number, acao: AcaoDeSalvar, agora: Date) {
  ensinar(db, usuarioId);
  if (acao === 'tirar') return void db.rodar('delete from salvas where usuario_id = ? and historia_id = ?', usuarioId, historiaId);
  db.rodar('insert or ignore into salvas (usuario_id, historia_id, criada_em) values (?, ?, ?)', usuarioId, historiaId, agora);
  if (acao === 'lida') db.rodar('update salvas set lida_em = coalesce(lida_em, ?) where usuario_id = ? and historia_id = ?', agora, usuarioId, historiaId);
  if (acao === 'nao_lida') db.rodar('update salvas set lida_em = null where usuario_id = ? and historia_id = ?', usuarioId, historiaId);
}

export const idsSalvos = (db: Banco, usuarioId: number) => new Set(db.todos<{ id: number }>('select historia_id id from salvas where usuario_id = ?', usuarioId).map((x) => x.id));

export function contarSalvas(db: Banco, usuarioId: number): { paraLer: number; lidas: number } {
  const n = db.um<{ total: number; lidas: number }>('select count(*) total, count(lida_em) lidas from salvas where usuario_id = ?', usuarioId)!;
  return { paraLer: n.total - n.lidas, lidas: n.lidas };
}
/** Para ler vem da que espera há menos tempo para a que espera há mais. Lidas, da última lida para trás. */
export const listarSalvas = (db: Banco, usuarioId: number, lidas: boolean, limite = 60) =>
  db.todos<Historia>(`select h.* from salvas s join historias h on h.id = s.historia_id where s.usuario_id = ? and (s.lida_em is not null) = ? order by coalesce(s.lida_em, s.criada_em) desc, h.id desc limit ?`, usuarioId, lidas, limite);
