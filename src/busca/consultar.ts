import { randomBytes } from 'node:crypto';
import type { Banco } from '../banco/conexao.ts';
import { saldoDe, type Saldo } from '../contas/assinaturas.ts';
import { fontesDaHistoria, trechoDe, type FonteDoItem, type Historia } from '../edicoes/publicar.ts';
import type { Categoria } from '../historias/categoria.ts';
import type { Evidencia } from '../historias/confianca.ts';
import { DIA } from '../tempo.ts';
import { lerPergunta, type Grupo, type Periodo } from './pergunta.ts';

export const POR_PAGINA = 8;
const MAXIMO = 40;

export interface HistoriaPronta {
  id: number;
  titulo: string;
  resumo: string;
  importa: string | null;
  sintese: boolean;
  evidencia: Evidencia;
  veiculos: number;
  categoria: Categoria;
  quando: string;
  propria: boolean;
  fontes: FonteDoItem[];
}

export function aprontar(db: Banco, h: Historia): HistoriaPronta {
  return {
    id: h.id,
    titulo: h.sintese_titulo ?? h.titulo,
    resumo: h.sintese_resumo ?? trechoDe(db, h.id),
    importa: h.sintese_importa,
    sintese: h.sintese_por !== null,
    evidencia: h.evidencia,
    veiculos: h.veiculos,
    categoria: h.categoria,
    quando: h.primeira_em,
    propria: h.usuario_id !== null,
    fontes: fontesDaHistoria(db, h.id),
  };
}

/** Busca sem cobrar nem registrar. Devolve os números das histórias, da mais para a menos relevante. */
export function procurar(db: Banco, usuarioId: number, grupos: readonly Grupo[], periodo: Periodo, agora: Date): number[] {
  if (!grupos.length) return [];
  const visiveis = new Map(
    db
      .todos<{ id: number; nota: number; ultima_em: string }>(
        'select id, nota, ultima_em from historias where (usuario_id is null or usuario_id = ?) and (? is null or ultima_em >= ?) and (? is null or primeira_em <= ?)',
        usuarioId, periodo.de, periodo.de, periodo.ate, periodo.ate,
      )
      .map((h) => [h.id, h]),
  );
  if (!visiveis.size) return [];
  const { n: total } = db.um<{ n: number }>('select count(*) n from busca')!;

  const achar = (filtro: string) => new Set(db.todos<{ id: number }>('select rowid id from busca where busca match ?', filtro).map((x) => x.id));
  const achados = grupos.map((g) => {
    const formas = g.formas.join(' OR ');
    // Estar no título, na síntese ou entre os assuntos é falar daquilo. Estar só no corpo é citar.
    const fala = formas ? achar(`{titulo sintese} : (${formas})`) : new Set<number>();
    const cita = formas ? achar(formas) : new Set<number>();
    if (g.assunto) {
      const marcadas = db.todos<{ id: number }>('select historia_id id from historias_assuntos x join assuntos a on a.id = x.assunto_id where a.chave = ?', g.assunto);
      for (const { id } of marcadas) (g.nome ? cita : fala).add(id);
    }
    // Quem pergunta "no Brasil" quer o que saiu na imprensa daqui, mesmo quando o título não escreve o nome do país.
    if (g.termo.startsWith('brasil')) for (const { id } of db.todos<{ id: number }>("select distinct p.historia_id id from publicacoes p join fontes f on f.id = p.fonte_id where f.idioma = 'pt' and p.historia_id is not null")) cita.add(id);
    for (const id of fala) cita.add(id);
    // Termo raro pesa mais. Nome de empresa, produto ou pessoa pesa dobrado: quem cita quer falar dele.
    return { g, fala, cita, peso: Math.log(1 + (total + 1) / (cita.size + 0.5)) * (g.nome ? 2 : 1) };
  });
  const soma = achados.reduce((n, a) => n + a.peso, 0);
  const nomes = achados.filter((a) => a.g.nome);
  const notas: { id: number; parte: number; fala: boolean; valor: number }[] = [];
  for (const h of visiveis.values()) {
    if (nomes.length && !nomes.some((a) => a.cita.has(h.id))) continue;
    const parte = achados.reduce((n, a) => n + (a.fala.has(h.id) ? a.peso : a.cita.has(h.id) ? a.peso * 0.45 : 0), 0) / soma;
    if (parte < 0.3) continue;
    const idade = Math.max(0, agora.getTime() - Date.parse(h.ultima_em)) / DIA;
    notas.push({ id: h.id, parte, fala: achados.some((a) => a.fala.has(h.id)), valor: parte * 12 + h.nota / 8 + 2 / (1 + idade / 7) });
  }
  // Só há cobertura se alguma história fala do assunto e atende metade do que foi perguntado. Citação solta não vale um crédito.
  const melhor = Math.max(0, ...notas.filter((x) => x.fala).map((x) => x.parte));
  if (melhor < 0.5) return [];
  return notas.filter((x) => x.parte >= melhor * 0.55).sort((a, b) => b.valor - a.valor).slice(0, MAXIMO).map((x) => x.id);
}

export type Motivo = 'cobrada' | 'repetida' | 'sem-cobertura' | 'sem-assunto' | 'sem-saldo';
export interface Resposta {
  codigo: string;
  pergunta: string;
  motivo: Motivo;
  creditos: 0 | 1;
  saldo: Saldo;
  periodo: Periodo;
  total: number;
  pagina: number;
  paginas: number;
  itens: HistoriaPronta[];
}
export interface Pedido {
  pergunta: string;
  canal: 'portal' | 'mcp';
  de?: Date | undefined;
  ate?: Date | undefined;
}

/**
 * Faz a consulta e acerta o crédito na mesma transação.
 * Só cobra quando encontra. Repetir no mesmo ciclo, virar a página ou não achar nada custa zero.
 */
export function consultar(db: Banco, usuarioId: number, pedido: Pedido, agora: Date): Resposta {
  const pergunta = pedido.pergunta.trim().slice(0, 500);
  return db.transacao(() => {
    const antes = saldoDe(db, usuarioId, agora);
    const { grupos, periodo, chave } = lerPergunta(pergunta, agora, { ...(pedido.de ? { de: pedido.de } : {}), ...(pedido.ate ? { ate: pedido.ate } : {}) });
    const ids = procurar(db, usuarioId, grupos, periodo, agora);
    const repetida = Boolean(db.um('select 1 from consultas where usuario_id = ? and ciclo_inicio = ? and chave = ? and creditos = 1', usuarioId, antes.cicloInicio, chave));
    const motivo: Motivo = !grupos.length ? 'sem-assunto' : !ids.length ? 'sem-cobertura' : repetida ? 'repetida' : antes.restam < 1 ? 'sem-saldo' : 'cobrada';
    const creditos = motivo === 'cobrada' ? 1 : 0;
    const codigo = `c_${randomBytes(9).toString('base64url')}`;
    const mostrar = motivo === 'cobrada' || motivo === 'repetida' ? ids : [];
    db.rodar(
      `insert into consultas (codigo, usuario_id, canal, pergunta, chave, de, ate, cobertura, creditos, ciclo_inicio, resultados, criada_em) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      codigo, usuarioId, pedido.canal, pergunta, chave, periodo.de, periodo.ate, ids.length > 0, creditos, antes.cicloInicio, JSON.stringify(mostrar), agora,
    );
    const saldo = creditos ? { ...antes, usadas: antes.usadas + 1, restam: antes.restam - 1 } : antes;
    return { codigo, pergunta, motivo, creditos, saldo, periodo, total: ids.length, ...paginar(db, mostrar, 1) };
  });
}

function paginar(db: Banco, ids: number[], pagina: number): Pick<Resposta, 'pagina' | 'paginas' | 'itens'> {
  const paginas = Math.max(1, Math.ceil(ids.length / POR_PAGINA));
  const p = Math.min(Math.max(1, pagina), paginas);
  const itens = ids.slice((p - 1) * POR_PAGINA, p * POR_PAGINA).flatMap((id) => {
    const h = db.um<Historia>('select * from historias where id = ?', id);
    return h ? [aprontar(db, h)] : [];
  });
  return { pagina: p, paginas, itens };
}

/** Abre de novo uma consulta já feita, na página pedida. Nunca cobra. */
export function reabrir(db: Banco, usuarioId: number, codigo: string, pagina: number, agora: Date): Resposta | null {
  const c = db.um<{ pergunta: string; creditos: 0 | 1; cobertura: number; resultados: string; de: string | null; ate: string | null }>('select * from consultas where codigo = ? and usuario_id = ?', codigo, usuarioId);
  if (!c) return null;
  const ids = JSON.parse(c.resultados) as number[];
  return {
    codigo, pergunta: c.pergunta, motivo: ids.length ? 'repetida' : 'sem-cobertura', creditos: 0, saldo: saldoDe(db, usuarioId, agora),
    periodo: { ...(c.de ? { de: new Date(c.de) } : {}), ...(c.ate ? { ate: new Date(c.ate) } : {}) }, total: ids.length, ...paginar(db, ids, pagina),
  };
}

export function historiaVisivel(db: Banco, usuarioId: number, id: number): Historia | undefined {
  return db.um<Historia>('select * from historias where id = ? and (usuario_id is null or usuario_id = ?)', id, usuarioId);
}
