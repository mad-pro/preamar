import type { Banco } from '../banco/conexao.ts';
import { DIA } from '../tempo.ts';
import { palavras } from '../texto.ts';

export interface Vigia {
  id: number;
  usuario_id: number;
  nome: string;
  termos: string;
  ativa: number;
  criada_em: string;
}

/** "Gemini, agentes de código" vira: a expressão inteira de cada termo, um ou outro. */
export function filtroDosTermos(termos: string): string | null {
  const partes = termos
    .split(/[,;\n]/)
    .map((t) => palavras(t).join(' '))
    .filter((t) => t.length > 1)
    .map((t) => `"${t.replaceAll('"', '')}"`);
  return partes.length ? partes.join(' OR ') : null;
}

/** Procura os temas de cada pessoa nas histórias que acabaram de entrar ou mudar. */
export function rodarVigias(db: Banco, historias: Iterable<number>, agora: Date, somente?: number): number {
  const ids = JSON.stringify([...historias]);
  if (ids === '[]') return 0;
  let achados = 0;
  db.transacao(() => {
    for (const v of db.todos<Vigia>('select * from vigias where ativa = 1 and (? is null or id = ?)', somente, somente)) {
      const filtro = filtroDosTermos(v.termos);
      if (!filtro) continue;
      achados += db.rodar(
        `insert or ignore into achados (vigia_id, historia_id, criado_em)
         select ?, h.id, ? from busca b join historias h on h.id = b.rowid
          where busca match ? and h.id in (select value from json_each(?)) and (h.usuario_id is null or h.usuario_id = ?)`,
        v.id, agora, filtro, ids, v.usuario_id,
      ).mudou;
    }
  });
  return achados;
}

/** Ao criar um vigia, ele já nasce com o que saiu na última semana. */
export function estrearVigia(db: Banco, vigiaId: number, agora: Date): number {
  const recentes = db.todos<{ id: number }>('select id from historias where ultima_em > ?', new Date(agora.getTime() - 7 * DIA)).map((h) => h.id);
  return rodarVigias(db, recentes, agora, vigiaId);
}
