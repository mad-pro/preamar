import type { Banco } from '../banco/conexao.ts';
import { lerFontes, limparAntigas, type FiltroDeColeta, type LeituraDeFonte } from '../coleta/coletor.ts';
import { virarCiclos } from '../contas/assinaturas.ts';
import { agrupar } from '../historias/agrupar.ts';
import { rodarVigias } from '../historias/vigias.ts';
import { semTextoNosFiltros } from '../interesses/filtro.ts';
import { limparClientes } from '../oauth/clientes.ts';
import { redigir, type Redator } from '../redacao/redator.ts';
import type { Buscador } from '../rede.ts';
import { atualizarRepositorios } from '../repositorios/repositorios.ts';
import { HORA, MINUTO } from '../tempo.ts';
import { peso, publicar, reunirPorSintese, ultimaEdicao, vezAtual, type Historia } from './publicar.ts';

export interface ContextoDaAgenda {
  db: Banco;
  buscar: Buscador;
  redator: Redator | null;
  agora: () => Date;
  coletaMinutos: number;
}

/** Nota a partir da qual a notícia ganha texto próprio sem esperar a próxima edição. */
const NOTA_URGENTE = 11;
const ATRASO_ACEITO = 9 * HORA;
/** Textos por coleta, somando as urgentes e as que estão no filtro de alguém. */
const TEXTOS_POR_COLETA = 16;

/**
 * Coleta e publica. Cada tarefa roda uma por vez: se o relógio e o painel pedirem juntos, o segundo espera o primeiro.
 * Reiniciar o servidor não perde edição: no primeiro passo ele vê o que deveria ter saído e publica.
 */
export class Agenda {
  readonly #ctx: ContextoDaAgenda;
  #fila: Promise<unknown> = Promise.resolve();
  #relogio: NodeJS.Timeout | undefined;
  #ocupada = false;

  constructor(ctx: ContextoDaAgenda) {
    this.#ctx = ctx;
  }

  get ocupada() {
    return this.#ocupada;
  }

  iniciar() {
    const passo = () => void this.passo().catch((e) => console.error('[agenda]', e));
    this.#relogio = setInterval(passo, MINUTO);
    this.#relogio.unref();
    passo();
  }

  async parar() {
    clearInterval(this.#relogio);
    await this.#fila.catch(() => {});
  }

  /** Um passo do relógio: coleta se está na hora e publica a edição que falta. */
  async passo() {
    if (this.#ocupada) return;
    const { db, agora, coletaMinutos } = this.#ctx;
    const t = agora();
    const vez = vezAtual(t);
    const ultima = db.um<{ fim: string | null }>("select max(fim) fim from execucoes where tarefa = 'coleta' and situacao = 'ok'")?.fim;
    const falta = !db.um('select 1 from edicoes where data = ? and periodo = ?', vez.data, vez.periodo) && t.getTime() - vez.fim.getTime() < ATRASO_ACEITO;
    const velha = !ultima || t.getTime() - Date.parse(ultima) >= coletaMinutos * MINUTO;
    // Antes de fechar a edição, uma leitura fresca: a notícia das 6h50 entra na das 7h.
    if (velha || (falta && t.getTime() - Date.parse(ultima) > 5 * MINUTO)) await this.coletar();
    if (falta) await this.publicar();
  }

  coletar(filtro: FiltroDeColeta = {}) {
    return this.#rodar('coleta', async () => {
      const { db, redator, agora } = this.#ctx;
      const leituras: LeituraDeFonte[] = await lerFontes(this.#ctx, filtro);
      const { criadas, juntadas, mexidas } = agrupar(db, agora());
      const achados = rodarVigias(db, mexidas, agora());
      const redacao = await this.#adiantar(redator);
      await atualizarRepositorios(this.#ctx);
      limparAntigas(db, agora());
      limparClientes(db, agora());
      virarCiclos(db, agora());
      return { fontes: leituras.length, novas: leituras.reduce((n, l) => n + l.novas, 0), erros: leituras.filter((l) => l.erro).map((l) => `${l.fonte}: ${l.erro}`), criadas, juntadas, achados, ...redacao };
    });
  }

  /** Escreve sem esperar a edição: o que é urgente e o que alguém pediu para acompanhar. */
  async #adiantar(redator: Redator | null) {
    const { db, agora } = this.#ctx;
    if (!redator) return {};
    const desde = ultimaEdicao(db)?.fim ?? new Date(agora().getTime() - 12 * HORA).toISOString();
    const urgentes = db
      .todos<Historia>('select * from historias where usuario_id is null and sintese_por is null and primeira_em > ? and nota >= ? order by nota desc limit 8', desde, NOTA_URGENTE)
      .map((h) => h.id);
    const ids = [...new Set([...urgentes, ...semTextoNosFiltros(db, agora())])].slice(0, TEXTOS_POR_COLETA);
    const r = await redigir(db, redator, ids, agora);
    const recentes = db.todos<Historia>('select * from historias where usuario_id is null and sintese_por is not null and ultima_em > ?', new Date(agora().getTime() - 36 * HORA));
    reunirPorSintese(db, recentes.sort((a, b) => peso(b) - peso(a)).map((h) => h.id));
    return { sinteses: r.escritas, falhas: r.falhas, ...(r.motivo ? { motivo: r.motivo } : {}), ...(r.parou ? { parou: r.parou } : {}) };
  }

  publicar(vez = vezAtual(this.#ctx.agora())) {
    return this.#rodar('edicao', async () => {
      const r = await publicar(this.#ctx, vez);
      if (!r) return { data: vez.data, periodo: vez.periodo, aviso: 'Sem notícia suficiente para publicar.' };
      return { data: vez.data, periodo: vez.periodo, nova: r.nova, sinteses: r.redacao?.escritas ?? 0, falhas: r.redacao?.falhas ?? 0, ...(r.redacao?.motivo ? { motivo: r.redacao.motivo } : {}), ...(r.redacao?.parou ? { parou: r.redacao.parou } : {}) };
    });
  }

  #rodar<T extends object>(tarefa: string, f: () => Promise<T>): Promise<T> {
    const { db, agora } = this.#ctx;
    const vez = this.#fila.catch(() => {}).then(async () => {
      this.#ocupada = true;
      const { id } = db.rodar("insert into execucoes (tarefa, inicio, situacao) values (?, ?, 'rodando')", tarefa, agora());
      try {
        const r = await f();
        db.rodar("update execucoes set fim = ?, situacao = 'ok', detalhe = ? where id = ?", agora(), JSON.stringify(r), id);
        return r;
      } catch (e) {
        db.rodar("update execucoes set fim = ?, situacao = 'erro', detalhe = ? where id = ?", agora(), JSON.stringify({ erro: e instanceof Error ? e.message : String(e) }), id);
        throw e;
      } finally {
        this.#ocupada = false;
      }
    });
    this.#fila = vez;
    return vez;
  }
}
