import type { Banco } from '../banco/conexao.ts';
import type { Historia } from '../edicoes/publicar.ts';
import { DIA } from '../tempo.ts';
import { normalizar } from '../texto.ts';
import { citadasNoComentario, facetaPeloNome, facetasDe, FORCA, grupoDe, type Faceta, type Grupo } from './facetas.ts';
import { lerTermos, type Termo } from './termos.ts';

/** De quem é o gosto: as duas listas que a pessoa escreveu. As notas e anotações são buscadas pelo id. */
export interface Gosto {
  id: number;
  interesses: string;
  ruido: string;
}

/** Nota de quem não disse nada ainda. Tudo parte daqui. */
const NEUTRA = 3;
/** Quanto cada coisa que a pessoa declarou muda a nota esperada, em estrelas. As notas dela ajustam depois. */
const PARTIDA = { interesse: 0.9, foco: 1.6, mais: 1.2, menos: -1.4 };
/** Quantas provas são precisas para mudar de ideia. Fonte e seção mudam devagar, porque estão em muita notícia diferente. */
const RESISTENCIA: Record<Grupo, number> = { i: 1.2, a: 1.2, t: 1.2, c: 2, f: 1.6, p: 1.6 };
/** Salvar e abrir também dizem algo, mas bem menos do que uma nota. */
const GESTOS = { salva: { estrelas: 4.3, peso: 0.4 }, aberta: { estrelas: 3.6, peso: 0.12 } };
/** Gosto muda. Uma nota de seis meses atrás vale metade. */
const MEIA_VIDA = 180 * DIA;
const NOTAS_USADAS = 1500;
const GESTOS_USADOS = 400;

export const pesos = { assunto: 'o assunto', tipo: 'o tipo de notícia', fonte: 'a fonte', ja_sabia: 'já sabia' } as const;
export type Peso = keyof typeof pesos;
export const ehPeso = (v: unknown): v is Peso => typeof v === 'string' && Object.hasOwn(pesos, v);
const GRUPOS_DO_PESO: Record<Exclude<Peso, 'ja_sabia'>, readonly Grupo[]> = { assunto: ['i', 'a'], tipo: ['t'], fonte: ['f'] };

export interface Modelo {
  termos: Termo[];
  /** De onde cada faceta parte: o que a pessoa escreveu nas listas e nas anotações. */
  partida: Map<string, number>;
  /** O que veio das anotações. Conta como aprendido, porque não está na lista de interesses. */
  anotadas: Set<string>;
  /** Quanto as notas tiraram cada faceta do lugar de partida. */
  desvio: Map<string, number>;
  /** Só as notas de verdade, para poder dizer "média 4,6 em 7 notícias". */
  provas: Map<string, { n: number; soma: number }>;
  notas: number;
  /** Há algo além das listas. Sem isso, não há o que mostrar nem por que fazer conta. */
  ensinou: boolean;
}

interface Linha {
  x: Faceta[];
  y: number;
  peso: number;
}

/** Quanto vale a pessoa dizer o que pesou, perto de uma nota sem explicação. */
const PESO_DO_MOTIVO = 0.8;

/**
 * Dizer o que pesou é uma prova a mais, só sobre aquilo: "dei 1 por causa do tipo" fala do tipo, e não do resto da notícia.
 * Pode vir marcado ("pesou: tipo") ou escrito no comentário, quando ele cita algo que a notícia tem.
 */
function motivo(facetas: readonly Faceta[], pesou: readonly Peso[], citadas: ReadonlySet<string>): Faceta[] {
  const grupos = new Set(pesou.flatMap((p) => (p === 'ja_sabia' ? [] : GRUPOS_DO_PESO[p])));
  const marcadas = facetas.filter((f) => grupos.has(grupoDe(f.chave)));
  // Notícia sem assunto conhecido: valem as palavras mais fortes do título.
  const ditas = marcadas.length || !pesou.includes('assunto') ? marcadas : facetas.filter((f) => grupoDe(f.chave) === 'p').slice(0, 3);
  const todas = [...new Map([...ditas, ...facetas.filter((f) => citadas.has(f.chave))].map((f) => [f.chave, f])).values()];
  const energia = Math.sqrt(todas.reduce((n, f) => n + f.x * f.x, 0));
  return todas.map((f) => ({ chave: f.chave, x: f.x / energia }));
}

/**
 * Acha o peso de cada faceta que melhor explica as notas, sem se afastar do ponto de partida mais do que as provas pedem.
 * Vai corrigindo uma faceta por vez, com as outras paradas, até nada mais mudar. Assim, o que uma explica não é contado de novo na outra.
 */
function ajustar(linhas: readonly Linha[], partida: ReadonlyMap<string, number>, paradas: ReadonlySet<string>): Map<string, number> {
  const onde = new Map<string, { k: number; x: number }[]>();
  const falta = linhas.map((l, k) => {
    let r = l.y;
    for (const { chave, x } of l.x) {
      r -= (partida.get(chave) ?? 0) * x;
      if (paradas.has(chave)) continue;
      const lista = onde.get(chave);
      if (lista) lista.push({ k, x });
      else onde.set(chave, [{ k, x }]);
    }
    return r;
  });
  const desvio = new Map<string, number>();
  for (let volta = 0; volta < 40; volta++) {
    let maior = 0;
    for (const [chave, usos] of onde) {
      const antes = desvio.get(chave) ?? 0;
      let cima = 0;
      let baixo = RESISTENCIA[grupoDe(chave)];
      for (const { k, x } of usos) {
        const p = linhas[k]!.peso * x;
        cima += p * (falta[k]! + antes * x);
        baixo += p * x;
      }
      const mudou = cima / baixo - antes;
      if (Math.abs(mudou) < 1e-4) continue;
      for (const { k, x } of usos) falta[k]! -= mudou * x;
      desvio.set(chave, antes + mudou);
      maior = Math.max(maior, Math.abs(mudou));
    }
    if (maior < 0.005) break;
  }
  return desvio;
}

function montar(db: Banco, gosto: Gosto, agora: Date): Modelo {
  const termos = lerTermos(gosto.interesses);
  const partida = new Map(termos.map((t) => [`i:${normalizar(t.texto)}`, t.foco ? PARTIDA.foco : PARTIDA.interesse]));
  const anotadas = new Set<string>();
  // A anotação mais nova vence a antiga e vence a lista.
  for (const p of db.todos<{ mais: string; menos: string }>('select mais, menos from preferencias where usuario_id = ? order by id', gosto.id)) {
    for (const [lista, efeito] of [[p.mais, PARTIDA.mais], [p.menos, PARTIDA.menos]] as const) {
      for (const nome of JSON.parse(lista) as string[]) {
        const chave = facetaPeloNome(db, gosto.id, nome);
        if (grupoDe(chave) === 'i' && !partida.has(chave)) termos.push({ texto: nome, foco: false });
        // O mesmo nome na lista de interesses deixa de puxar para cima: "chega de X" vale mais do que X na lista.
        if (efeito < 0 && partida.has(`i:${normalizar(nome)}`)) partida.set(`i:${normalizar(nome)}`, 0);
        partida.set(chave, efeito / FORCA[grupoDe(chave)]);
        anotadas.add(chave);
      }
    }
  }
  const paradas = new Set(db.todos<{ faceta: string }>('select faceta from esquecidas where usuario_id = ?', gosto.id).map((x) => x.faceta));
  for (const chave of paradas) if (!anotadas.has(chave) && grupoDe(chave) !== 'i') partida.delete(chave);

  const avaliadas = db.todos<Historia & { estrelas: number; pesou: string; comentario: string; quando: string }>(
    `select h.*, a.estrelas, a.pesou, a.comentario, a.mudada_em quando from avaliacoes a join historias h on h.id = a.historia_id
      where a.usuario_id = ? and a.estrelas is not null order by a.mudada_em desc limit ?`, gosto.id, NOTAS_USADAS,
  );
  const semNota = 'not exists (select 1 from avaliacoes a where a.usuario_id = g.usuario_id and a.historia_id = g.historia_id and a.estrelas is not null)';
  const salvas = db.todos<Historia & { quando: string }>(`select h.*, g.criada_em quando from salvas g join historias h on h.id = g.historia_id where g.usuario_id = ? and ${semNota} order by g.criada_em desc limit ?`, gosto.id, GESTOS_USADOS);
  const abertas = db.todos<Historia & { quando: string }>(
    `select h.*, g.aberta_em quando from aberturas g join historias h on h.id = g.historia_id
      where g.usuario_id = ? and ${semNota} and not exists (select 1 from salvas s where s.usuario_id = g.usuario_id and s.historia_id = g.historia_id) order by g.aberta_em desc limit ?`, gosto.id, GESTOS_USADOS,
  );

  const facetas = facetasDe(db, [...avaliadas, ...salvas, ...abertas], termos);
  const idade = (quando: string) => 0.5 ** (Math.max(0, agora.getTime() - Date.parse(quando)) / MEIA_VIDA);
  const provas = new Map<string, { n: number; soma: number }>();
  const linhas: Linha[] = avaliadas.flatMap((h) => {
    const x = facetas.get(h.id)!;
    for (const { chave } of x) {
      const p = provas.get(chave) ?? { n: 0, soma: 0 };
      provas.set(chave, { n: p.n + 1, soma: p.soma + h.estrelas });
    }
    const pesou = h.pesou.split(',').filter(ehPeso);
    const y = h.estrelas - NEUTRA;
    // Nota baixa porque já sabia fala da repetição, e não do gosto.
    const peso = idade(h.quando) * (pesou.includes('ja_sabia') ? 0.2 : 1);
    const disse = motivo(x, pesou, citadasNoComentario(db, h.comentario, x));
    return [{ x, y, peso }, ...(disse.length ? [{ x: disse, y, peso: peso * PESO_DO_MOTIVO }] : [])];
  });
  for (const [lista, { estrelas, peso }] of [[salvas, GESTOS.salva], [abertas, GESTOS.aberta]] as const) {
    for (const h of lista) linhas.push({ x: facetas.get(h.id)!, y: estrelas - NEUTRA, peso: peso * idade(h.quando) });
  }
  return { termos, partida, anotadas, desvio: ajustar(linhas, partida, paradas), provas, notas: avaliadas.length, ensinou: linhas.length > 0 || anotadas.size > 0 };
}

const guardados = new WeakMap<Banco, Map<number, { chave: string; modelo: Modelo }>>();

/** O que se sabe do gosto de alguém. Refeito só quando a pessoa ensina algo novo. */
export function modeloDe(db: Banco, gosto: Gosto, agora: Date): Modelo {
  const chave = `${db.um<{ n: number }>('select aprendizado n from usuarios where id = ?', gosto.id)?.n ?? 0}|${gosto.interesses}`;
  let deles = guardados.get(db);
  if (!deles) guardados.set(db, (deles = new Map()));
  const guardado = deles.get(gosto.id);
  if (guardado?.chave === chave) return guardado.modelo;
  const modelo = montar(db, gosto, agora);
  deles.delete(gosto.id);
  deles.set(gosto.id, { chave, modelo });
  if (deles.size > 300) deles.delete(deles.keys().next().value!);
  return modelo;
}

/** Avisa que a pessoa ensinou algo: a próxima conta começa do zero. */
export const ensinar = (db: Banco, usuarioId: number) => db.rodar('update usuarios set aprendizado = aprendizado + 1 where id = ?', usuarioId);

export interface Relevancia {
  /** Nota que a pessoa deve dar, de 1 a 5. */
  estrelas: number;
  /** Quanto disso veio de notas, gestos e anotações, e não da lista de interesses. */
  aprendido: number;
  /** O que mais puxou a nota, do maior para o menor. */
  razoes: { chave: string; efeito: number }[];
}

export function prever(m: Modelo, facetas: readonly Faceta[]): Relevancia {
  let total = NEUTRA;
  let aprendido = 0;
  const razoes: Relevancia['razoes'] = [];
  for (const { chave, x } of facetas) {
    const partida = (m.partida.get(chave) ?? 0) * x;
    const desvio = (m.desvio.get(chave) ?? 0) * x;
    total += partida + desvio;
    const novo = desvio + (m.anotadas.has(chave) ? partida : 0);
    aprendido += novo;
    if (Math.abs(novo) >= 0.03) razoes.push({ chave, efeito: novo });
  }
  return { estrelas: Math.min(5, Math.max(1, total)), aprendido, razoes: razoes.sort((a, b) => Math.abs(b.efeito) - Math.abs(a.efeito)) };
}

/** A nota esperada de cada notícia. Vazio quando a pessoa ainda não ensinou nada. */
export function relevancias(db: Banco, gosto: Gosto, historias: readonly Historia[], agora: Date): Map<number, Relevancia> {
  const m = modeloDe(db, gosto, agora);
  if (!m.ensinou) return new Map();
  return new Map([...facetasDe(db, historias, m.termos)].map(([id, f]) => [id, prever(m, f)]));
}

/**
 * As notícias que mais ensinam: falam de coisas comuns no acervo sobre as quais a pessoa ainda não deu nota.
 * Sem isto, ela só avaliaria o que já aparece na frente, e o resto do gosto dela nunca seria descoberto.
 */
export function paraCalibrar(db: Banco, gosto: Gosto, historias: readonly Historia[], agora: Date, quantas: number): Historia[] {
  const m = modeloDe(db, gosto, agora);
  const facetas = facetasDe(db, historias, m.termos);
  const vezes = new Map<string, number>();
  for (const l of facetas.values()) for (const { chave } of l) if (grupoDe(chave) !== 'p') vezes.set(chave, (vezes.get(chave) ?? 0) + 1);
  const escolhidas: Historia[] = [];
  const mostradas = new Map<string, number>();
  const ensina = (h: Historia) =>
    facetas.get(h.id)!.reduce((n, { chave, x }) => {
      const comum = vezes.get(chave) ?? 0;
      return comum < 2 ? n : n + (x * x * Math.sqrt(comum / historias.length)) / (1 + 2 * ((m.provas.get(chave)?.n ?? 0) + (mostradas.get(chave) ?? 0)));
    }, Math.min(20, h.nota) / 200);
  const restam = new Set(historias);
  while (escolhidas.length < quantas && restam.size) {
    let melhor: Historia | undefined;
    let valor = -1;
    for (const h of restam) {
      const v = ensina(h);
      if (v > valor) [melhor, valor] = [h, v];
    }
    restam.delete(melhor!);
    escolhidas.push(melhor!);
    for (const { chave } of facetas.get(melhor!.id)!) mostradas.set(chave, (mostradas.get(chave) ?? 0) + 1);
  }
  return escolhidas;
}
