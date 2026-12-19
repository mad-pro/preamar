import type { Banco } from '../banco/conexao.ts';
import { Aviso } from '../contas/usuarios.ts';
import { tituloDe, type Historia } from '../edicoes/publicar.ts';
import { DIA } from '../tempo.ts';
import { cortar, normalizar, textoPuro } from '../texto.ts';
import { ensinar, modeloDe, paraCalibrar, prever, relevancias, type Gosto, type Modelo, type Peso, type Relevancia } from './aprender.ts';
import { entender, facetasDe, FORCA, grupoDe, nomeDaFaceta, type Faceta } from './facetas.ts';
import { lerTermos } from './termos.ts';

/** A memória do gosto de uma pessoa: as notas, o que ela comentou, o que anotou e o que o sistema concluiu disso. */

export interface Avaliacao {
  historia_id: number;
  estrelas: number | null;
  pesou: string;
  comentario: string;
  prevista: number | null;
  mudada_em: string;
}
export const avaliacoesDe = (db: Banco, usuarioId: number, ids: readonly number[]) =>
  new Map(db.todos<Avaliacao>('select * from avaliacoes where usuario_id = ? and historia_id in (select value from json_each(?))', usuarioId, JSON.stringify(ids)).map((a) => [a.historia_id, a]));

export interface PedidoDeAvaliacao {
  /** null tira a nota. Ausente deixa a que estava. */
  estrelas?: number | null;
  pesou?: readonly Peso[];
  comentario?: string;
  canal: 'portal' | 'mcp';
}
export interface Aprendizado {
  avaliacao: { estrelas: number | null; pesou: string; comentario: string } | null;
  /** A nota que o sistema esperava. */
  prevista: number;
  mais: string[];
  menos: string[];
}
const COMENTARIO = 600;

/** O que esta nota fez subir e descer, em nomes que a pessoa reconhece. Palavra solta só aparece quando não há nada melhor para dizer. */
function oQueMudou(db: Banco, antes: Modelo, depois: Modelo, facetas: readonly Faceta[]): Pick<Aprendizado, 'mais' | 'menos'> {
  const valor = (m: Modelo, c: string) => (m.partida.get(c) ?? 0) + (m.desvio.get(c) ?? 0);
  const mudancas = facetas.filter((f) => grupoDe(f.chave) !== 'c').map((f) => ({ chave: f.chave, d: (valor(depois, f.chave) - valor(antes, f.chave)) * f.x })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
  const listar = (sinal: 1 | -1) => {
    const deste = mudancas.filter((m) => m.d * sinal >= 0.04);
    const ditas = deste.filter((m) => grupoDe(m.chave) !== 'p');
    const nomes = new Map((ditas.length ? ditas : deste).map((m) => { const n = nomeDaFaceta(db, m.chave, depois.termos); return [normalizar(n), n]; }));
    return [...nomes.values()].slice(0, 2);
  };
  return { mais: listar(1), menos: listar(-1) };
}

export function avaliar(db: Banco, gosto: Gosto, historia: Historia, p: PedidoDeAvaliacao, agora: Date): Aprendizado {
  return db.transacao(() => {
    const antes = modeloDe(db, gosto, agora);
    const facetas = facetasDe(db, [historia], antes.termos).get(historia.id)!;
    const prevista = prever(antes, facetas).estrelas;
    const velha = db.um<Avaliacao>('select * from avaliacoes where usuario_id = ? and historia_id = ?', gosto.id, historia.id);
    const nova = {
      estrelas: p.estrelas === undefined ? (velha?.estrelas ?? null) : p.estrelas,
      pesou: p.pesou ? [...new Set(p.pesou)].join(',') : (velha?.pesou ?? ''),
      comentario: p.comentario === undefined ? (velha?.comentario ?? '') : cortar(textoPuro(p.comentario), COMENTARIO),
    };
    const vazia = nova.estrelas === null && !nova.comentario;
    if (vazia) db.rodar('delete from avaliacoes where usuario_id = ? and historia_id = ?', gosto.id, historia.id);
    else {
      db.rodar(
        `insert into avaliacoes (usuario_id, historia_id, estrelas, pesou, comentario, prevista, canal, criada_em, mudada_em) values (?, ?, ?, ?, ?, ?, ?, ?, ?)
           on conflict (usuario_id, historia_id) do update set estrelas = excluded.estrelas, pesou = excluded.pesou, comentario = excluded.comentario, mudada_em = excluded.mudada_em,
             prevista = iif(avaliacoes.estrelas is null, excluded.prevista, avaliacoes.prevista)`,
        gosto.id, historia.id, nova.estrelas, nova.pesou, nova.comentario, prevista, p.canal, agora, agora,
      );
    }
    ensinar(db, gosto.id);
    return { avaliacao: vazia ? null : nova, prevista, ...oQueMudou(db, antes, modeloDe(db, gosto, agora), facetas) };
  });
}

const juntar = (nomes: readonly string[]) => (nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}` : (nomes[0] ?? ''));
/** Conta para a pessoa o que a nota dela ensinou, para ela corrigir na hora se não for isso. */
export function contarAprendizado({ avaliacao, mais, menos }: Aprendizado): string {
  if (!avaliacao) return 'Nota tirada.';
  if (avaliacao.estrelas === null) return 'Comentário guardado.';
  const partes = [mais.length && `Vou mostrar mais: ${juntar(mais)}.`, menos.length && `Vou mostrar menos: ${juntar(menos)}.`].filter(Boolean);
  return partes.length ? partes.join(' ') : 'Nota guardada.';
}

/** Abrir a notícia ou a matéria também diz algo, bem menos do que uma nota. Conta uma vez por notícia. */
export function registrarAbertura(db: Banco, usuarioId: number, historiaId: number, agora: Date) {
  if (db.rodar('insert or ignore into aberturas (usuario_id, historia_id, aberta_em) values (?, ?, ?)', usuarioId, historiaId, agora).mudou) ensinar(db, usuarioId);
}

/* ---------- anotações ---------- */

export interface Preferencia {
  id: number;
  texto: string;
  mais: string[];
  menos: string[];
  origem: 'pessoa' | 'assistente';
  criada_em: string;
}
const MAXIMO_DE_ANOTACOES = 60;

export const preferenciasDe = (db: Banco, usuarioId: number): Preferencia[] =>
  db.todos<Omit<Preferencia, 'mais' | 'menos'> & { mais: string; menos: string }>('select * from preferencias where usuario_id = ? order by id desc', usuarioId)
    .map((p) => ({ ...p, mais: JSON.parse(p.mais) as string[], menos: JSON.parse(p.menos) as string[] }));

const nomesLimpos = (l: readonly string[]) => [...new Map(l.map((x) => cortar(textoPuro(x), 60)).filter((x) => /[\p{L}\p{N}]{2}/u.test(x)).map((x) => [normalizar(x), x])).values()].slice(0, 12);

/** Guarda o que a pessoa disse e o que foi entendido disso. Sem "mais" e "menos" prontos, o sistema lê o texto. */
export function guardarPreferencia(db: Banco, usuarioId: number, p: { texto: string; mais?: readonly string[] | undefined; menos?: readonly string[] | undefined; origem: Preferencia['origem'] }, agora: Date): Preferencia {
  const texto = cortar(textoPuro(p.texto), 300);
  if (texto.length < 5) throw new Aviso('Escreva a preferência em uma frase.', 'anotacao');
  if (db.um<{ n: number }>('select count(*) n from preferencias where usuario_id = ?', usuarioId)!.n >= MAXIMO_DE_ANOTACOES) throw new Aviso(`Já são ${MAXIMO_DE_ANOTACOES} anotações. Apague uma que não vale mais.`, 'anotacao');
  const lido = p.mais || p.menos ? { mais: nomesLimpos(p.mais ?? []), menos: nomesLimpos(p.menos ?? []) } : entender(db, usuarioId, texto);
  const { id } = db.rodar('insert into preferencias (usuario_id, texto, mais, menos, origem, criada_em) values (?, ?, ?, ?, ?, ?)', usuarioId, texto, JSON.stringify(lido.mais), JSON.stringify(lido.menos), p.origem, agora);
  ensinar(db, usuarioId);
  return { id, texto, ...lido, origem: p.origem, criada_em: agora.toISOString() };
}
export function esquecerPreferencia(db: Banco, usuarioId: number, id: number): boolean {
  const { mudou } = db.rodar('delete from preferencias where id = ? and usuario_id = ?', id, usuarioId);
  if (mudou) ensinar(db, usuarioId);
  return mudou > 0;
}
/** Em uma linha, o que o sistema fez com a anotação. */
export function contarPreferencia({ mais, menos }: Pick<Preferencia, 'mais' | 'menos'>): string {
  if (!mais.length && !menos.length) return 'Não reconheci assunto, tipo nem fonte nela. Vale para o seu assistente e para o prompt, mas não muda a ordem das notícias.';
  return [mais.length && `Entendi que você quer mais: ${juntar(mais)}.`, menos.length && `${mais.length ? 'E menos' : 'Entendi que você quer menos'}: ${juntar(menos)}.`].filter(Boolean).join(' ');
}

/* ---------- o que foi concluído ---------- */

/** Faceta que não deve contar, porque a pessoa disse que a conclusão estava errada. */
export function ignorarFaceta(db: Banco, usuarioId: number, chave: string, ignorar: boolean, agora: Date): boolean {
  if (!/^[iatcfp]:.{1,80}$/u.test(chave)) return false;
  if (ignorar) db.rodar('insert or ignore into esquecidas (usuario_id, faceta, criada_em) values (?, ?, ?)', usuarioId, chave, agora);
  else db.rodar('delete from esquecidas where usuario_id = ? and faceta = ?', usuarioId, chave);
  ensinar(db, usuarioId);
  return true;
}

export function esquecerTudo(db: Banco, usuarioId: number) {
  db.transacao(() => {
    for (const t of ['avaliacoes', 'aberturas', 'preferencias', 'esquecidas']) db.rodar(`delete from ${t} where usuario_id = ?`, usuarioId);
    ensinar(db, usuarioId);
  });
}

export interface Conclusao {
  chave: string;
  nome: string;
  /** Média das notas de verdade nas notícias com isso, e em quantas. */
  media: number | null;
  n: number;
  /** Quanto puxa a nota esperada, em estrelas. */
  efeito: number;
  anotada: boolean;
}
export interface Sugestao {
  acao: 'somar' | 'tirar' | 'ruido';
  termo: string;
  motivo: string;
}
export interface Memoria {
  notas: number;
  comentarios: number;
  salvas: number;
  abertas: number;
  /** Erro médio, em estrelas, no começo e agora. Só com notas suficientes para comparar. */
  acerto: { antes: number; agora: number; quantas: number } | null;
  mais: Conclusao[];
  menos: Conclusao[];
  ignoradas: { chave: string; nome: string }[];
  sugestoes: Sugestao[];
}

const media1 = (n: number) => n.toFixed(1).replace('.', ',');

export function lembrar(db: Banco, gosto: Gosto, agora: Date): Memoria {
  const m = modeloDe(db, gosto, agora);
  const conta = (sql: string) => db.um<{ n: number }>(sql, gosto.id)!.n;
  const ignoradas = db.todos<{ faceta: string }>('select faceta from esquecidas where usuario_id = ? order by criada_em desc', gosto.id).map(({ faceta }) => ({ chave: faceta, nome: nomeDaFaceta(db, faceta, m.termos) }));
  const fora = new Set(ignoradas.map((x) => x.chave));

  const conclusoes = new Map<string, Conclusao>();
  const ver = (chave: string) => {
    const grupo = grupoDe(chave);
    const anotada = m.anotadas.has(chave);
    const efeito = ((m.desvio.get(chave) ?? 0) + (anotada ? (m.partida.get(chave) ?? 0) : 0)) * FORCA[grupo];
    const p = m.provas.get(chave);
    const pouco = grupo === 'p' || grupo === 'c' ? Math.abs(efeito) < 0.2 || (p?.n ?? 0) < 3 : Math.abs(efeito) < 0.12 || (p?.n ?? 0) < 2;
    if (fora.has(chave) || (pouco && !anotada)) return;
    const nome = nomeDaFaceta(db, chave, m.termos);
    const c: Conclusao = { chave, nome, media: p ? p.soma / p.n : null, n: p?.n ?? 0, efeito, anotada };
    // "Claude Code" pode ser assunto do catálogo e termo da lista. Para a pessoa é uma coisa só.
    const igual = conclusoes.get(normalizar(nome));
    if (!igual || Math.abs(igual.efeito) < Math.abs(efeito)) conclusoes.set(normalizar(nome), c);
  };
  for (const chave of new Set([...m.desvio.keys(), ...m.anotadas])) ver(chave);
  const todas = [...conclusoes.values()].sort((a, b) => Math.abs(b.efeito) - Math.abs(a.efeito));
  const nomes = normalizar(todas.filter((c) => grupoDe(c.chave) !== 'p').map((c) => c.nome).join(' '));
  let palavras = 0;
  const limpas = todas.filter((c) => grupoDe(c.chave) !== 'p' || (!nomes.includes(normalizar(c.nome).replaceAll('"', '')) && ++palavras <= 6));

  const erros = db.todos<{ e: number }>('select abs(prevista - estrelas) e from avaliacoes where usuario_id = ? and prevista is not null and estrelas is not null order by criada_em, historia_id', gosto.id).map((x) => x.e);
  const quantas = Math.min(20, Math.floor(erros.length / 2));
  const medio = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;

  return {
    notas: m.notas, comentarios: conta("select count(*) n from avaliacoes where usuario_id = ? and comentario <> ''"), salvas: conta('select count(*) n from salvas where usuario_id = ?'), abertas: conta('select count(*) n from aberturas where usuario_id = ?'),
    acerto: quantas >= 5 ? { antes: medio(erros.slice(0, quantas)), agora: medio(erros.slice(-quantas)), quantas } : null,
    mais: limpas.filter((c) => c.efeito > 0).slice(0, 10), menos: limpas.filter((c) => c.efeito < 0).slice(0, 10), ignoradas,
    sugestoes: sugerir(gosto, m, limpas),
  };
}

/** O que as notas dizem e as listas ainda não. A pessoa decide: nada muda sozinho na lista dela. */
function sugerir(gosto: Gosto, m: Modelo, conclusoes: readonly Conclusao[]): Sugestao[] {
  const lista = new Map(lerTermos(gosto.interesses).map((t) => [normalizar(t.texto), t.texto]));
  const ruido = new Set(lerTermos(gosto.ruido).map((t) => normalizar(t.texto)));
  const provas = (c: Conclusao) => `nota média ${media1(c.media!)} em ${c.n} notícias`;
  const s: Sugestao[] = [];
  for (const c of conclusoes) {
    const termo = c.nome.replaceAll('"', '');
    const n = normalizar(termo);
    if (!['a', 'p', 'i'].includes(grupoDe(c.chave)) || c.media === null || c.n < 3) continue;
    if (c.media >= 4 && c.efeito > 0 && !lista.has(n)) s.push({ acao: 'somar', termo, motivo: provas(c) });
    if (c.media <= 2 && c.efeito < 0 && !lista.has(n) && !ruido.has(n)) s.push({ acao: 'ruido', termo, motivo: provas(c) });
  }
  for (const [n, termo] of lista) {
    const p = m.provas.get(`i:${n}`);
    if (p && p.n >= 4 && p.soma / p.n <= 2.5) s.push({ acao: 'tirar', termo, motivo: `nota média ${media1(p.soma / p.n)} em ${p.n} notícias` });
  }
  return s.slice(0, 6);
}

const comProva = (c: Conclusao) => (c.n && c.media !== null ? `${c.nome} (média ${media1(c.media)} em ${c.n})` : c.nome);

/** A memória em frases, na voz da pessoa. Vai no prompt pronto e para o assistente dela. */
export function memoriaEmFrases(db: Banco, gosto: Gosto, agora: Date, comentarios = 6): string[] {
  const m = lembrar(db, gosto, agora);
  const ditos = db.todos<Historia & { estrelas: number | null; comentario: string }>(
    `select h.*, a.estrelas, a.comentario from avaliacoes a join historias h on h.id = a.historia_id where a.usuario_id = ? and a.comentario <> '' order by a.mudada_em desc limit ?`, gosto.id, comentarios,
  );
  return [
    m.mais.length && `Costumo dar nota alta a: ${m.mais.slice(0, 6).map(comProva).join('; ')}.`,
    m.menos.length && `Costumo dar nota baixa a: ${m.menos.slice(0, 6).map(comProva).join('; ')}.`,
    ...preferenciasDe(db, gosto.id).slice(0, 12).map((p) => p.texto),
    ...ditos.map((d) => `Sobre "${cortar(tituloDe(d), 90)}"${d.estrelas ? ` (dei ${d.estrelas} de 5)` : ''}: ${d.comentario}`),
  ].filter((x): x is string => Boolean(x));
}

/** "porque você costuma dar nota alta a n8n e guia prático" */
export function explicarRelevancia(db: Banco, gosto: Gosto, r: Relevancia, agora: Date): string | null {
  const m = modeloDe(db, gosto, agora);
  const sinal = Math.sign(r.aprendido);
  const dessas = r.razoes.filter((x) => Math.sign(x.efeito) === sinal && grupoDe(x.chave) !== 'c');
  const ditas = dessas.filter((x) => grupoDe(x.chave) !== 'p');
  const nomes = [...new Map((ditas.length ? ditas : dessas).map((x) => { const n = nomeDaFaceta(db, x.chave, m.termos); return [normalizar(n), n]; })).values()].slice(0, 2);
  return nomes.length ? juntar(nomes) : null;
}

/** A nota esperada só aparece quando há o que dizer: o sistema aprendeu algo sobre a notícia, e a pessoa ainda não deu a dela. */
export function esperadasPara(db: Banco, gosto: Gosto, ids: readonly number[], agora: Date): Map<number, { estrelas: number; porque: string | null }> {
  if (!ids.length || !modeloDe(db, gosto, agora).ensinou) return new Map();
  const historias = db.todos<Historia>(
    'select * from historias h where id in (select value from json_each(?)) and not exists (select 1 from avaliacoes a where a.usuario_id = ? and a.historia_id = h.id and a.estrelas is not null)', JSON.stringify(ids), gosto.id,
  );
  return new Map([...relevancias(db, gosto, historias, agora)].filter(([, r]) => Math.abs(r.aprendido) >= 0.25).map(([id, r]) => [id, { estrelas: r.estrelas, porque: explicarRelevancia(db, gosto, r, agora) }]));
}

/** Notícias variadas dos últimos dias para a pessoa dar nota. É o jeito mais rápido de o sistema acertar. */
export function historiasParaCalibrar(db: Banco, gosto: Gosto, agora: Date, quantas = 6, menos: ReadonlySet<number> = new Set()): Historia[] {
  const conjunto = db.todos<Historia>(
    `select h.* from historias h where h.usuario_id is null and h.primeira_em > ? and h.primeira_em <= ? and h.nota >= 5
        and not exists (select 1 from avaliacoes a where a.usuario_id = ? and a.historia_id = h.id and a.estrelas is not null) order by h.nota desc limit 400`, new Date(agora.getTime() - 5 * DIA), agora, gosto.id,
  ).filter((h) => !menos.has(h.id));
  return paraCalibrar(db, gosto, conjunto, agora, quantas);
}
