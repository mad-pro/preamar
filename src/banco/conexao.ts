import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { migracoes } from './esquema.ts';

type Valor = SQLInputValue | boolean | Date | undefined;

/** Fina camada sobre o SQLite do Node: consultas reaproveitadas, datas em ISO e transação aninhável. */
export class Banco {
  readonly bruto: DatabaseSync;
  /** Sobe quando o índice de busca muda neste processo. Quem guarda resultado de busca confere por aqui. */
  buscaMudou = 0;
  readonly #prontas = new Map<string, StatementSync>();
  #nivel = 0;

  constructor(caminho: string) {
    if (caminho !== ':memory:') mkdirSync(dirname(resolve(caminho)), { recursive: true });
    this.bruto = new DatabaseSync(caminho);
    this.bruto.exec('pragma journal_mode = wal; pragma foreign_keys = on; pragma busy_timeout = 5000; pragma synchronous = normal;');
    this.#migrar();
  }

  #migrar() {
    const { user_version: versao } = this.bruto.prepare('pragma user_version').get() as { user_version: number };
    if (versao > migracoes.length) throw new Error('O banco é de uma versão mais nova do sistema.');
    for (let i = versao; i < migracoes.length; i++) {
      this.transacao(() => {
        this.bruto.exec(migracoes[i]!);
        this.bruto.exec(`pragma user_version = ${i + 1}`);
      });
    }
  }

  #pronta(sql: string) {
    let s = this.#prontas.get(sql);
    if (!s) this.#prontas.set(sql, (s = this.bruto.prepare(sql)));
    return s;
  }

  todos<T>(sql: string, ...v: Valor[]): T[] {
    return this.#pronta(sql).all(...v.map(preparar)) as T[];
  }

  um<T>(sql: string, ...v: Valor[]): T | undefined {
    return this.#pronta(sql).get(...v.map(preparar)) as T | undefined;
  }

  rodar(sql: string, ...v: Valor[]): { id: number; mudou: number } {
    const r = this.#pronta(sql).run(...v.map(preparar));
    return { id: Number(r.lastInsertRowid), mudou: Number(r.changes) };
  }

  /** O código dentro é síncrono de propósito: nada mais roda no meio, então não há corrida. */
  transacao<T>(f: () => T): T {
    const nivel = this.#nivel++;
    const nome = `n${nivel}`;
    try {
      this.bruto.exec(nivel ? `savepoint ${nome}` : 'begin immediate');
      const r = f();
      if (r instanceof Promise) throw new Error('Transação não aceita função assíncrona.');
      this.bruto.exec(nivel ? `release ${nome}` : 'commit');
      return r;
    } catch (e) {
      if (nivel) this.bruto.exec(`rollback to ${nome}; release ${nome}`);
      else if (this.bruto.isTransaction) this.bruto.exec('rollback');
      throw e;
    } finally {
      this.#nivel = nivel;
    }
  }

  fechar() {
    this.bruto.close();
  }
}

function preparar(v: Valor): SQLInputValue {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v instanceof Date ? v.toISOString() : v;
}
