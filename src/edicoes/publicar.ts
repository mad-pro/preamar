import type { Banco } from '../banco/conexao.ts';
import type { Nivel } from '../coleta/catalogo.ts';
import { reuniao } from '../historias/agrupar.ts';
import { categorias, type Categoria } from '../historias/categoria.ts';
import type { Evidencia } from '../historias/confianca.ts';
import { emComum, Raridade, semelhanca, tracar, versoesDiferentes, type Traco } from '../historias/semelhanca.ts';
import { redigir, type Redator, type ResultadoDaRedacao } from '../redacao/redator.ts';
import { DIA, HORA, dataLocal, instante, partes, somarDias } from '../tempo.ts';
import { cortar, idiomaDoTexto } from '../texto.ts';

export type Periodo = 'manha' | 'noite';
export const HORARIOS: Record<Periodo, number> = { manha: 7, noite: 18 };
export const nomesDePeriodo: Record<Periodo, string> = { manha: 'Edição da manhã', noite: 'Edição da noite' };
export const ehPeriodo = (v: unknown): v is Periodo => v === 'manha' || v === 'noite';

export interface Vez {
  data: string;
  periodo: Periodo;
  fim: Date;
}

/** O horário de edição mais recente que já passou. */
export function vezAtual(agora: Date): Vez {
  const hoje = dataLocal(agora);
  const { hora } = partes(agora);
  const [data, periodo]: [string, Periodo] = hora >= HORARIOS.noite ? [hoje, 'noite'] : hora >= HORARIOS.manha ? [hoje, 'manha'] : [somarDias(hoje, -1), 'noite'];
  return { data, periodo, fim: instante(data, HORARIOS[periodo]) };
}

export function proximaVez(agora: Date): Vez {
  const { data, periodo } = vezAtual(agora);
  return periodo === 'manha'
    ? { data, periodo: 'noite', fim: instante(data, HORARIOS.noite) }
    : { data: somarDias(data, 1), periodo: 'manha', fim: instante(somarDias(data, 1), HORARIOS.manha) };
}

export interface Edicao {
  id: number;
  data: string;
  periodo: Periodo;
  inicio: string;
  fim: string;
  publicada_em: string;
  lidas: number;
  historias: number;
}
export interface FonteDoItem {
  nome: string;
  nivel: Nivel;
  titulo: string;
  url: string;
  quando: string;
  estimada: boolean;
  discussao: string | null;
}
export interface ItemDeEdicao {
  edicao_id: number;
  posicao: number;
  historia_id: number | null;
  secao: Categoria;
  destaque: number;
  atualizacao: number;
  titulo: string;
  resumo: string;
  importa: string | null;
  sintese_por: string | null;
  evidencia: Evidencia;
  veiculos: number;
  quando: string;
  fontes: string;
}
export interface Historia {
  id: number;
  usuario_id: number | null;
  titulo: string;
  categoria: Categoria;
  evidencia: Evidencia;
  veiculos: number;
  nota: number;
  primeira_em: string;
  ultima_em: string;
  coletada_em: string;
  sintese_titulo: string | null;
  sintese_resumo: string | null;
  sintese_importa: string | null;
  sintese_relevancia: 'alta' | 'media' | 'baixa' | null;
  sintese_por: string | null;
  sintese_tipo: string | null;
  traducao_titulo: string | null;
  traducao_resumo: string | null;
  traducao_por: string | null;
  sintese_em: string | null;
  miniatura: string | null;
  miniatura_de: string | null;
}

const CANDIDATAS = 40;
const ITENS = 20;
const DESTAQUES = 4;
const NOTA_MINIMA = 6;
const LIMITE_POR_SECAO: Record<Categoria, number> = { modelos: 8, ferramentas: 8, mercado: 8, pesquisa: 4, analise: 3 };

export function fontesDaHistoria(db: Banco, id: number): FonteDoItem[] {
  return db
    .todos<{ nome: string; nivel: Nivel; titulo: string; url: string; quando: string; estimada: number; discussao: string | null }>(
      `select iif(f.tipo = 'agregado' and p.autor is not null, p.autor || ' (via ' || f.nome || ')', f.nome) nome, f.nivel, p.titulo, p.url, p.publicada_em quando, p.data_estimada = 1 estimada, p.discussao from publicacoes p join fontes f on f.id = p.fonte_id
        where p.historia_id = ? order by case f.nivel when 'oficial' then 0 when 'pesquisa' then 1 when 'imprensa' then 2 else 3 end, p.publicada_em, p.id`, id,
    )
    .map((f) => ({ ...f, estimada: Boolean(f.estimada) }));
}

const veiculoDe = (nome: string) => nome.replace(/ \(via [^)]+\)$/, '');
/** Um link por veículo, de preferência o direto: "G1 (via Google Notícias)" é o mesmo G1. A página da notícia mostra todos. */
export const umaPorVeiculo = (fontes: readonly FonteDoItem[]): FonteDoItem[] =>
  fontes.filter((f) => {
    const dele = fontes.filter((g) => veiculoDe(g.nome) === veiculoDe(f.nome));
    return f === (dele.find((g) => g.nome === veiculoDe(g.nome)) ?? dele[0]);
  });

/** O título que a pessoa lê: o do redator, a tradução ou, na falta dos dois, o original. */
export const tituloDe = (h: Pick<Historia, 'titulo' | 'sintese_titulo' | 'traducao_titulo'>) => h.sintese_titulo ?? h.traducao_titulo ?? h.titulo;
/** O resumo, na mesma ordem. Sem nenhum, o começo do texto da fonte, curto e sempre com o link. */
export const resumoDe = (db: Banco, h: Historia) => h.sintese_resumo ?? (h.traducao_por ? h.traducao_resumo ?? '' : trechoDe(db, h.id));

/** O começo do texto da fonte, no idioma dela. */
export function trechoDe(db: Banco, id: number): string {
  const p = db.um<{ trecho: string }>(
    `select p.trecho from publicacoes p join fontes f on f.id = p.fonte_id join historias h on h.id = p.historia_id
      where p.historia_id = ? and p.trecho <> '' order by p.titulo <> h.titulo, f.peso desc limit 1`, id,
  );
  return cortar(p?.trecho ?? '', 260);
}

export const peso = (h: Historia) => h.nota + (h.sintese_relevancia === 'alta' ? 4 : h.sintese_relevancia === 'baixa' ? -6 : 0);

function candidatas(db: Banco, inicio: Date, fim: Date, anterior: Edicao | undefined): (Historia & { atualizacao: boolean })[] {
  // Fontes que só informam o dia chegam com hora zero. A folga evita perder a notícia que entrou depois do horário dela.
  const folga = new Date(inicio.getTime() - 18 * HORA);
  return db
    .todos<Historia & { vistos: number | null; confirmada: number | null }>(
      `select h.*, u.veiculos vistos, u.confirmada from historias h
         left join (select historia_id, max(veiculos) veiculos, max(evidencia <> 'uma') confirmada from edicao_itens where historia_id is not null group by historia_id) u on u.historia_id = h.id
        where h.usuario_id is null and h.ultima_em > ? and h.primeira_em <= ? and (h.ultima_em > ? or h.coletada_em > ?)`,
      folga, fim, inicio, anterior?.publicada_em ?? fim,
    )
    .flatMap(({ vistos, confirmada, ...h }) => {
      // Comentário de hoje sobre notícia de três dias atrás não faz dela uma novidade.
      if (vistos === null) return h.primeira_em > folga.toISOString() ? [{ ...h, atualizacao: false }] : [];
      // Já saiu antes. Só volta se a confirmação mudou ou se a cobertura cresceu de verdade.
      const confirmou = !confirmada && h.evidencia !== 'uma';
      return confirmou || h.veiculos >= vistos + 2 ? [{ ...h, atualizacao: true }] : [];
    })
    .sort((a, b) => peso(b) - peso(a) || b.ultima_em.localeCompare(a.ultima_em));
}

interface Comparavel {
  id: number;
  quando: number;
  /** Já tem o resumo feito com calma. */
  escrita: boolean;
  texto: string;
  t: Traco;
}
interface Par {
  a: Comparavel;
  b: Comparavel;
  nomes: number;
  palavras: number;
  s: number;
}

/** As que têm texto em português: o resumo, a tradução ou o original. Aí a que veio em inglês e a que veio em português usam as mesmas palavras. */
function comparaveis(db: Banco, ids: readonly number[]) {
  const r = new Raridade();
  const com = ids.flatMap((id): Comparavel[] => {
    const h = db.um<Historia>('select * from historias where id = ?', id);
    if (!h) return [];
    const [titulo, resumo] = [tituloDe(h), resumoDe(db, h)];
    if (!h.sintese_por && !h.traducao_por && idiomaDoTexto(`${titulo} . ${resumo}`) !== 'pt') return [];
    const t = tracar(titulo, resumo);
    r.somar(t);
    return [{ id, quando: Date.parse(h.primeira_em), escrita: h.sintese_por !== null, texto: cortar(resumo ? `${titulo}. ${resumo}` : titulo, 320), t }];
  });
  const medir = (a: Comparavel, b: Comparavel): Par => ({ a, b, nomes: emComum(a.t.nomes, b.t.nomes).length, palavras: emComum(a.t.titulo, b.t.titulo).length, s: semelhanca(a.t, b.t, r) });
  return { com, medir };
}

/** Os pares que podem ser a mesma notícia. Pelo menos uma das duas é nova. */
function paresPossiveis({ com, medir }: ReturnType<typeof comparaveis>, novas: ReadonlySet<number>): Par[] {
  return com.flatMap((a, i) =>
    com.slice(i + 1).flatMap((b): Par[] => {
      if ((!novas.has(a.id) && !novas.has(b.id)) || Math.abs(a.quando - b.quando) > 3 * DIA) return [];
      // O barato vem antes: quase todo par cai aqui.
      return emComum(a.t.nomes, b.t.nomes).length || emComum(a.t.titulo, b.t.titulo).length >= 2 ? [medir(a, b)] : [];
    }),
  );
}

/** Junta o par. Entre as duas, fica de preferência a que já tem resumo feito com calma. */
function juntarPar({ atual, juntar }: ReturnType<typeof reuniao>, { a, b }: Par) {
  if (b.escrita && !a.escrita) juntar(atual(b.id), atual(a.id));
  else juntar(atual(a.id), atual(b.id));
}

/** Junta o que a regra garante sozinha. Devolve quem entrou em quem. */
export function reunirEmPortugues(db: Banco, ids: readonly number[], novas: ReadonlySet<number> = new Set(ids)): Map<number, number> {
  const r = reuniao(db);
  for (const p of paresPossiveis(comparaveis(db, ids), novas)) {
    if (p.palavras < 2 || r.atual(p.a.id) !== p.a.id || r.atual(p.b.id) !== p.b.id) continue;
    if (p.s >= (versoesDiferentes(p.a.t, p.b.t) ? 0.75 : p.nomes ? 0.42 : 0.6)) juntarPar(r, p);
  }
  return r.destinos();
}

/** Abaixo disto, duas notícias da mesma empresa são outra coisa. Nas repetidas reais, todas ficaram acima. */
const SUSPEITA = 0.08;
const PARES_POR_PERGUNTA = 40;

/**
 * Junta o que a regra garante e pergunta ao redator sobre o que ela só suspeita. Sem redator, ou se ele falhar, vale o que
 * a regra juntou.
 */
export async function reunirRepetidas(db: Banco, redator: Redator | null, ids: readonly number[], novas: ReadonlySet<number> = new Set(ids)): Promise<{ foi: Map<number, number>; motivo?: string }> {
  const foi = reunirEmPortugues(db, ids, novas);
  if (!redator?.comparar) return { foi };
  const tudo = comparaveis(db, ids);
  const suspeitos = paresPossiveis(tudo, new Set([...novas].map((id) => foi.get(id) ?? id)))
    .filter((p) => p.s >= SUSPEITA && !versoesDiferentes(p.a.t, p.b.t))
    .sort((x, y) => y.s - x.s)
    .slice(0, PARES_POR_PERGUNTA);
  if (!suspeitos.length) return { foi };

  const chave = (a: number, b: number) => (a < b ? `${a} ${b}` : `${b} ${a}`);
  const respostas = new Map<string, boolean>();
  const perguntar = async (pares: Par[]) => {
    const iguais = new Set(await redator.comparar!(pares.map(({ a, b }, n) => ({ n: n + 1, a: a.texto, b: b.texto }))));
    pares.forEach((p, n) => respostas.set(chave(p.a.id, p.b.id), iguais.has(n + 1)));
    return pares.filter((_, n) => iguais.has(n + 1));
  };
  let iguais: Par[];
  let motivo: string | undefined;
  try {
    iguais = await perguntar(suspeitos);
    // Quem responde que todos são iguais não leu.
    if (iguais.length === suspeitos.length && suspeitos.length > 10) return { foi, motivo: 'A comparação disse que todos os pares são iguais.' };
  } catch (e) {
    return { foi, motivo: (e instanceof Error ? e.message : String(e)).slice(0, 200) };
  }

  // A é igual a B e B é igual a C. Antes de juntar as três, falta perguntar de A e C.
  const grupos: Set<number>[] = [];
  for (const { a, b } of iguais) {
    const dele = grupos.filter((g) => g.has(a.id) || g.has(b.id));
    const junto = new Set([a.id, b.id, ...dele.flatMap((g) => [...g])]);
    grupos.splice(0, grupos.length, ...grupos.filter((g) => !dele.includes(g)), junto);
  }
  const porId = new Map(tudo.com.map((c) => [c.id, c]));
  const faltam = grupos.flatMap((g) => { const l = [...g]; return l.flatMap((a, i) => l.slice(i + 1).filter((b) => !respostas.has(chave(a, b))).map((b) => tudo.medir(porId.get(a)!, porId.get(b)!))); });
  if (faltam.length) {
    try {
      iguais = [...iguais, ...(await perguntar(faltam.slice(0, PARES_POR_PERGUNTA)))];
    } catch (e) {
      motivo = (e instanceof Error ? e.message : String(e)).slice(0, 200);
    }
  }

  const r = reuniao(db);
  const membros = new Map<number, number[]>();
  const deQuem = (id: number) => membros.get(id) ?? [id];
  const existe = (id: number) => Boolean(db.um('select 1 from historias where id = ?', id));
  for (const p of iguais.sort((x, y) => y.s - x.s)) {
    const [x, y] = [r.atual(p.a.id), r.atual(p.b.id)];
    // Enquanto o redator lia, a notícia pode ter sumido.
    if (x === y || !existe(x) || !existe(y)) continue;
    // Para juntar dois lados, mais da metade dos pares entre eles precisa ser igual. O que não foi respondido conta como não.
    const entre = deQuem(x).flatMap((m) => deQuem(y).map((n) => respostas.get(chave(m, n)) ?? false));
    if (entre.filter(Boolean).length * 2 <= entre.length) continue;
    juntarPar(r, p);
    membros.set(r.atual(x), [...deQuem(x), ...deQuem(y)]);
  }
  const depois = r.destinos();
  return { foi: new Map([...[...foi].map(([sai, fica]) => [sai, depois.get(fica) ?? fica] as const), ...depois]), ...(motivo ? { motivo } : {}) };
}

function escolher<T extends Historia>(lista: T[], assuntosPor: (id: number) => string[]): T[] {
  const secoes = new Map<Categoria, number>();
  const nomes = new Map<string, number>();
  const escolhidas: T[] = [];
  for (const h of lista) {
    if (escolhidas.length >= ITENS) break;
    if (peso(h) < NOTA_MINIMA) continue;
    const meus = assuntosPor(h.id);
    // Um assunto não toma a edição inteira, mesmo em dia de lançamento grande.
    if ((secoes.get(h.categoria) ?? 0) >= LIMITE_POR_SECAO[h.categoria] || meus.some((n) => (nomes.get(n) ?? 0) >= 6)) continue;
    secoes.set(h.categoria, (secoes.get(h.categoria) ?? 0) + 1);
    for (const n of meus) nomes.set(n, (nomes.get(n) ?? 0) + 1);
    escolhidas.push(h);
  }
  return escolhidas;
}

export interface ContextoDeEdicao {
  db: Banco;
  redator: Redator | null;
  agora: () => Date;
}

export const edicaoDe = (db: Banco, data: string, periodo: Periodo) => db.um<Edicao>('select * from edicoes where data = ? and periodo = ?', data, periodo);
export const ultimaEdicao = (db: Banco) => db.um<Edicao>('select * from edicoes order by fim desc limit 1');
export const itensDe = (db: Banco, edicaoId: number) => db.todos<ItemDeEdicao>('select * from edicao_itens where edicao_id = ? order by posicao', edicaoId);

/** Publica a edição daquele horário. Se já existe, devolve a que existe. Sem notícia nenhuma, não publica. */
export async function publicar(ctx: ContextoDeEdicao, vez: Vez): Promise<{ edicao: Edicao; nova: boolean; redacao?: ResultadoDaRedacao } | null> {
  const { db, redator, agora } = ctx;
  const existente = edicaoDe(db, vez.data, vez.periodo);
  if (existente) return { edicao: existente, nova: false };

  const anterior = db.um<Edicao>('select * from edicoes where fim < ? order by fim desc limit 1', vez.fim);
  const inicio = anterior && vez.fim.getTime() - Date.parse(anterior.fim) <= 36 * HORA ? new Date(anterior.fim) : new Date(vez.fim.getTime() - DIA);

  const primeiras = candidatas(db, inicio, vez.fim, anterior).slice(0, CANDIDATAS);
  const ids = primeiras.map((h) => h.id);
  const redacao = await redigir(db, redator, ids, agora);
  // Quem recebeu a repetida passou a ter mais fontes: o texto é refeito com todas.
  if ((await reunirRepetidas(db, redator, ids)).foi.size && !redacao.parou) {
    const outra = await redigir(db, redator, ids.filter((id) => db.um('select 1 from historias where id = ? and sintese_por is not null', id)), agora);
    redacao.escritas += outra.escritas;
    redacao.falhas += outra.falhas;
  }

  const assuntosPor = (id: number) =>
    db.todos<{ chave: string }>("select a.chave from assuntos a join historias_assuntos x on x.assunto_id = a.id where x.historia_id = ? and a.tipo = 'empresa'", id).map((a) => a.chave);
  const escolhidas = escolher(candidatas(db, inicio, vez.fim, anterior), assuntosPor);
  if (!escolhidas.length) return null;

  // Destaque pede lastro: entre duas de mesma nota, a que veio de quem fez ou de mais de um veículo vai na frente.
  const destaques = new Set([...escolhidas].sort((a, b) => peso(b) - (b.evidencia === 'uma' ? 2 : 0) - (peso(a) - (a.evidencia === 'uma' ? 2 : 0))).slice(0, DESTAQUES).map((h) => h.id));
  const ordem = Object.keys(categorias) as Categoria[];
  const emOrdem = [
    ...escolhidas.filter((h) => destaques.has(h.id)),
    ...escolhidas.filter((h) => !destaques.has(h.id)).sort((a, b) => ordem.indexOf(a.categoria) - ordem.indexOf(b.categoria)),
  ];

  const edicao = db.transacao(() => {
    const total = db.um<{ lidas: number; historias: number }>(
      `select count(*) lidas, count(distinct historia_id) historias from publicacoes p join fontes f on f.id = p.fonte_id
        where f.usuario_id is null and p.ignorada = 0 and p.publicada_em > ? and p.publicada_em <= ?`, inicio, vez.fim,
    )!;
    const { id, mudou } = db.rodar(
      'insert into edicoes (data, periodo, inicio, fim, publicada_em, lidas, historias) values (?, ?, ?, ?, ?, ?, ?) on conflict do nothing',
      vez.data, vez.periodo, inicio, vez.fim, agora(), Math.max(total.lidas, emOrdem.length), Math.max(total.historias, emOrdem.length),
    );
    if (!mudou) return edicaoDe(db, vez.data, vez.periodo)!;
    emOrdem.forEach((h, i) => {
      db.rodar(
        `insert into edicao_itens (edicao_id, posicao, historia_id, secao, destaque, atualizacao, titulo, resumo, importa, sintese_por, evidencia, veiculos, quando, fontes)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, i + 1, h.id, h.categoria, destaques.has(h.id), h.atualizacao, tituloDe(h), resumoDe(db, h), h.sintese_importa,
        h.sintese_por ?? h.traducao_por, h.evidencia, h.veiculos, h.primeira_em, JSON.stringify(fontesDaHistoria(db, h.id)),
      );
    });
    return db.um<Edicao>('select * from edicoes where id = ?', id)!;
  });
  return { edicao, nova: true, redacao };
}
