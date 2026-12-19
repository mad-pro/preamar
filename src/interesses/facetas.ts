import type { Banco } from '../banco/conexao.ts';
import { tituloDe, type Historia } from '../edicoes/publicar.ts';
import { assuntosDe, catalogoDeAssuntos } from '../historias/assuntos.ts';
import { categorias, ehCategoria } from '../historias/categoria.ts';
import { raiz, uteis } from '../historias/semelhanca.ts';
import { ehTipo, tipoDe, tipos, type Tipo } from '../historias/tipo.ts';
import { filtroDosTermos } from '../historias/vigias.ts';
import { normalizar } from '../texto.ts';
import { toques, type Termo } from './termos.ts';

/**
 * Faceta é tudo que dá para dizer de uma notícia em uma palavra: o assunto, o tipo, a seção, a fonte, um termo da lista da pessoa
 * ou uma palavra do título. A nota é dada à notícia inteira, e o sistema descobre quais facetas pesaram.
 */
export interface Faceta {
  /** Grupo e nome, como "a:openai", "t:guia" ou "f:12". */
  chave: string;
  /** Quanto ela representa a notícia. */
  x: number;
}
export type Grupo = 'i' | 'a' | 't' | 'c' | 'f' | 'p';
export const grupoDe = (chave: string) => chave[0] as Grupo;

/** Assunto e tipo dizem mais sobre o gosto de alguém do que a seção ou uma palavra solta. */
export const FORCA: Record<Grupo, number> = { i: 1, a: 0.9, t: 0.9, c: 0.35, f: 0.6, p: 0.8 };
const PALAVRAS = 16;

/** As palavras do acervo: quantas notícias usam cada uma e como ela é escrita. */
class Vocabulario {
  readonly ate: number;
  readonly #vezes = new Map<string, number>();
  readonly #formas = new Map<string, string>();
  #total = 0;

  constructor(db: Banco, ate: number) {
    this.ate = ate;
    for (const h of db.todos<{ titulo: string; pt: string | null }>('select titulo, coalesce(sintese_titulo, traducao_titulo) pt from historias order by id desc limit 4000')) {
      this.#total++;
      const vistas = new Set<string>();
      // Título em português por último: é a forma que aparece para a pessoa.
      for (const p of [...uteis(h.titulo), ...uteis(h.pt ?? '')]) {
        if (/^\d/.test(p) || p.length < 3) continue;
        vistas.add(raiz(p));
        this.#formas.set(raiz(p), p);
      }
      for (const p of vistas) this.#vezes.set(p, (this.#vezes.get(p) ?? 0) + 1);
    }
  }
  /** Palavra que só uma notícia usa não ajuda a prever a próxima. */
  raridade(p: string): number {
    const n = this.#vezes.get(p) ?? 0;
    return n < 2 ? 0 : Math.log(1 + this.#total / n);
  }
  forma = (p: string) => this.#formas.get(p) ?? p;
}
const vocabularios = new WeakMap<Banco, Vocabulario>();
function vocabularioDe(db: Banco): Vocabulario {
  const ate = db.um<{ n: number | null }>('select max(id) n from historias')!.n ?? 0;
  let v = vocabularios.get(db);
  // Refeito quando entra bastante notícia nova. Antes disso, quase nada muda.
  if (!v || ate - v.ate > Math.max(20, v.ate * 0.1) || ate < v.ate) vocabularios.set(db, (v = new Vocabulario(db, ate)));
  return v;
}

export const tipoDaHistoria = (h: Historia, soLancamento = false): Tipo =>
  ehTipo(h.sintese_tipo) ? h.sintese_tipo : tipoDe({ titulo: h.titulo, sintese: h.sintese_titulo ?? h.traducao_titulo, categoria: h.categoria, soLancamento });

/** Os termos da lista contam juntos no máximo como um: citar cinco interesses não vale cinco vezes mais. */
function facetasDosTermos(fala: readonly string[], foco: ReadonlySet<string>): Faceta[] {
  const chaves = fala.map((t) => `i:${normalizar(t)}`);
  const fortes = chaves.filter((c) => foco.has(c));
  const lider = fortes.length ? fortes : chaves;
  return chaves.map((chave) => ({ chave, x: lider.includes(chave) ? FORCA.i / lider.length : 0.1 }));
}

/** O que há em cada notícia é igual para todo mundo. Fica guardado para não ser refeito a cada pessoa e a cada página. */
const guardadas = new WeakMap<Banco, Map<number, { marca: string; facetas: Faceta[] }>>();
const GUARDADAS = 12_000;

function facetasGerais(db: Banco, historias: readonly Historia[]): Map<number, Faceta[]> {
  const v = vocabularioDe(db);
  let memoria = guardadas.get(db);
  if (!memoria) guardadas.set(db, (memoria = new Map()));
  const prontas = new Map<number, Faceta[]>();
  const faltam: { h: Historia; marca: string }[] = [];
  for (const h of historias) {
    // Muda quando a notícia ganha fonte, resumo, tradução ou seção nova.
    const marca = `${v.ate}|${h.veiculos}|${h.ultima_em}|${h.sintese_em ?? ''}|${h.categoria}|${h.sintese_tipo ?? ''}|${tituloDe(h)}`;
    const g = memoria.get(h.id);
    if (g?.marca === marca) prontas.set(h.id, g.facetas);
    else faltam.push({ h, marca });
  }
  if (!faltam.length) return prontas;

  const lista = JSON.stringify(faltam.map((f) => f.h.id));
  const juntar = <T extends { h: number }>(linhas: T[]) => Map.groupBy(linhas, (l) => l.h);
  const assuntos = juntar(db.todos<{ h: number; chave: string }>('select x.historia_id h, a.chave from historias_assuntos x join assuntos a on a.id = x.assunto_id where x.historia_id in (select value from json_each(?))', lista));
  const fontes = juntar(db.todos<{ h: number; f: number; tipo: string }>('select distinct p.historia_id h, p.fonte_id f, f.tipo from publicacoes p join fontes f on f.id = p.fonte_id where p.historia_id in (select value from json_each(?))', lista));
  const trechos = new Map(db.todos<{ h: number; t: string }>('select historia_id h, substr(max(trecho), 1, 320) t from publicacoes where historia_id in (select value from json_each(?)) group by historia_id', lista).map((x) => [x.h, x.t]));
  const dividir = (grupo: Grupo, nomes: readonly (string | number)[]): Faceta[] => nomes.map((n) => ({ chave: `${grupo}:${n}`, x: FORCA[grupo] / Math.sqrt(nomes.length) }));

  for (const { h, marca } of faltam) {
    const dela = fontes.get(h.id) ?? [];
    const tipo = tipoDaHistoria(h, dela.length > 0 && dela.every((f) => f.tipo === 'lancamentos'));
    const pesos = new Map<string, number>();
    const somar = (texto: string, lugar: number) => {
      for (const p of uteis(texto)) if (!/^\d/.test(p) && p.length > 2) pesos.set(raiz(p), Math.max(pesos.get(raiz(p)) ?? 0, v.raridade(raiz(p)) * lugar));
    };
    // Em português quando houver: assim a mesma ideia conta igual, venha de que idioma vier.
    somar(tituloDe(h), 1);
    somar(h.sintese_resumo ?? h.traducao_resumo ?? trechos.get(h.id) ?? '', 0.5);
    const palavras = [...pesos].filter(([, r]) => r > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, PALAVRAS);
    const norma = Math.sqrt(palavras.reduce((n, [, r]) => n + r * r, 0)) || 1;
    const facetas = [
      ...dividir('a', (assuntos.get(h.id) ?? []).map((a) => a.chave)),
      ...(tipo === 'outro' ? [] : dividir('t', [tipo])),
      ...dividir('c', [h.categoria]),
      ...dividir('f', dela.map((f) => f.f)),
      ...palavras.map(([p, r]) => ({ chave: `p:${p}`, x: (FORCA.p * r) / norma })),
    ];
    memoria.delete(h.id);
    memoria.set(h.id, { marca, facetas });
    prontas.set(h.id, facetas);
  }
  if (memoria.size > GUARDADAS) for (const id of [...memoria.keys()].slice(0, memoria.size - GUARDADAS * 0.8)) memoria.delete(id);
  return prontas;
}

export function facetasDe(db: Banco, historias: readonly Historia[], termos: readonly Termo[]): Map<number, Faceta[]> {
  if (!historias.length) return new Map();
  const gerais = facetasGerais(db, historias);
  if (!termos.length) return gerais;
  const citados = toques(db, termos, historias.map((h) => h.id));
  const foco = new Set(termos.filter((t) => t.foco).map((t) => `i:${normalizar(t.texto)}`));
  return new Map(historias.map((h) => { const fala = citados.get(h.id)?.fala; return [h.id, fala?.length ? [...facetasDosTermos(fala, foco), ...gerais.get(h.id)!] : gerais.get(h.id)!]; }));
}

const ASSUNTOS = new Map(catalogoDeAssuntos.map((a) => [a.chave, a.nome]));
/** Como a faceta aparece para a pessoa. */
export function nomeDaFaceta(db: Banco, chave: string, termos: readonly Termo[] = []): string {
  const resto = chave.slice(2);
  switch (grupoDe(chave)) {
    case 'a': return ASSUNTOS.get(resto) ?? resto;
    case 't': return ehTipo(resto) ? tipos[resto].nome : resto;
    case 'c': return ehCategoria(resto) ? `seção ${categorias[resto]}` : resto;
    case 'f': return db.um<{ nome: string }>('select nome from fontes where id = ?', Number(resto))?.nome ?? 'fonte removida';
    case 'i': return termos.find((t) => normalizar(t.texto) === resto)?.texto ?? resto;
    case 'p': return `"${vocabularioDe(db).forma(resto)}"`;
  }
}

/* ---------- entender o que a pessoa escreve ---------- */

const APELIDOS: readonly [chave: string, padrao: string][] = [
  ['t:guia', 'tutoria(?:l|is)|guias?(?: praticos?)?|passo a passo|mao na massa|como fazer|boas praticas|praticos?|praticas?'],
  ['t:teste', 'testes?(?: e comparac(?:ao|oes))?|comparativos?|comparac(?:ao|oes)|reviews?'],
  ['t:versao', 'novas? vers(?:ao|oes)|vers(?:ao|oes)|changelogs?|atualizac(?:ao|oes)|release notes'],
  ['t:lancamento', 'lancamentos?|produtos? novos?'],
  ['t:estudo', 'estudos?|papers?|artigos? cientificos?|pesquisas? (?:cientificas?|academicas?)|academic[oa]s?'],
  ['t:dinheiro', 'empresas e dinheiro|dinheiro|investimentos?|captac(?:ao|oes)|rodadas?(?: de investimento)?|aquisic(?:ao|oes)|fus(?:ao|oes)|bolsa de valores|demiss(?:ao|oes)|contratac(?:ao|oes)'],
  ['t:lei', 'justica, leis e politica|processos?(?: na justica| judicia(?:l|is))?|justica|leis?|legislac(?:ao|oes)|politica|eleic(?:ao|oes)|governos?'],
  ['t:seguranca', 'seguranca e golpes|golpes?|vazamentos?|hackers?|fraudes?|deepfakes?|ataques?'],
  ['t:caso', 'casos? de (?:clientes?|sucesso)|propagandas?|publicidade|publi'],
  ['t:opiniao', 'opini(?:ao|oes)(?: e conversa)?|colunas?|entrevistas?|podcasts?|newsletters?|boletins?'],
  ['c:modelos', 'secao modelos|modelos? de (?:ia|linguagem)'],
  ['c:ferramentas', 'secao produtos e ferramentas|ferramentas?|aplicativos?|produtos e ferramentas'],
  ['c:pesquisa', 'secao pesquisa'],
  ['c:mercado', 'secao empresas, dinheiro e leis'],
  ['c:analise', 'secao analise e opiniao'],
];
const CADA = APELIDOS.map(([chave, p]) => ({ chave, todo: new RegExp(`^(?:${p})$`), solto: new RegExp(`(?<![\\p{L}\\p{N}])(?:${p})(?![\\p{L}\\p{N}])`, 'gu') }));
const TERMOS_DE_ASSUNTO = new Map(catalogoDeAssuntos.flatMap((a) => [[normalizar(a.nome), a.chave], [a.chave, a.chave]]));

/** Do nome que a pessoa usa para a faceta. O que não é assunto, tipo, seção nem fonte vira um termo procurado no título e no resumo. */
export function facetaPeloNome(db: Banco, usuarioId: number, nome: string): string {
  const n = normalizar(nome);
  const apelido = CADA.find((c) => c.todo.test(n))?.chave;
  const assunto = TERMOS_DE_ASSUNTO.get(n);
  if (assunto) return `a:${assunto}`;
  if (apelido) return apelido;
  const fonte = db.todos<{ id: number; nome: string }>('select id, nome from fontes where usuario_id is null or usuario_id = ?', usuarioId).find((f) => normalizar(f.nome) === n);
  return fonte ? `f:${fonte.id}` : `i:${n}`;
}

const NEGA = /(?<!\p{L})(?:nao|nunca|nem|sem|menos|evit\w+|chega de|ignor\w+|odei\w+|detest\w+|cans\w+|par[ea]r? de|nada de|tir[ae]r?|escond\w+)(?!\p{L})/gu;
const QUER = /(?<!\p{L})(?:mais|prefir\w+|prefer\w+|gost\w+|quer\w*|ador\w+|interess\w+|foco|priori\w+|importa\w*|sempre)(?!\p{L})/gu;
const GENERICAS = new Set(
  ('noticia noticias coisa coisas conteudo conteudos assunto assuntos tema temas tipo tipos materia materias texto textos artigo artigos ver ler receber saber mostrar mostre mostra aparecer aparece trazer traga falar fala falam ' +
    'relacionado relacionada area dia dias vez vezes favor acho acha bem util uteis legal bom boa bons boas ruim ruins chato chata principalmente especialmente tudo algo alguma algum alguns qualquer gente pessoa pessoas usar uso possa posso ' +
    'puder poder conseguir consiga hoje agora antes depois trabalho projeto projetos cliente clientes site sites link links resumo titulo titulos quando sendo feito feita fazer serve servem coisa pouco pouca demais realmente apenas somente ' +
    'roda rodam rodar funciona funcionam funcionar ajuda ajudam ajudar ensina ensinam ensinar explica explicam explicar').split(' '),
);

/** O que deu para tirar de uma anotação: o que a pessoa quer mais e o que quer menos. A tela mostra isto, para ela corrigir se ficou errado. */
export function entender(db: Banco, usuarioId: number, anotacao: string): { mais: string[]; menos: string[] } {
  const texto = anotacao.normalize('NFC').replace(/\s+/g, ' ').trim();
  const n = normalizar(texto);
  const achados: { de: number; ate: number; nome: string }[] = [];
  const livre = (de: number, ate: number) => achados.every((a) => ate <= a.de || de >= a.ate);
  const marcar = (de: number, ate: number, nome: string) => { if (livre(de, ate)) achados.push({ de, ate, nome }); };

  for (const m of texto.matchAll(/["“']([^"”']{2,60})["”']/g)) marcar(m.index, m.index + m[0].length, m[1]!);
  for (const f of db.todos<{ nome: string }>('select nome from fontes where usuario_id is null or usuario_id = ? order by length(nome) desc', usuarioId)) {
    const nome = normalizar(f.nome);
    const em = nome.length > 3 ? n.indexOf(nome) : -1;
    if (em >= 0 && !/[\p{L}\p{N}]/u.test(n[em - 1] ?? ' ') && !/[\p{L}\p{N}]/u.test(n[em + nome.length] ?? ' ')) marcar(em, em + nome.length, f.nome);
  }
  // Do nome mais comprido para o mais curto: "Claude Code" não vira "Claude".
  for (const a of [...assuntosDe(texto)].sort((x, y) => y.nome.length - x.nome.length)) {
    const m = new RegExp(a.padrao.source, a.padrao.flags).exec(a.exato ? texto : n);
    if (m) marcar(m.index, m.index + m[0].length, a.nome);
  }
  for (const { chave, solto } of CADA) for (const m of n.matchAll(solto)) marcar(m.index, m.index + m[0].length, nomeDaFaceta(db, chave));

  const negam = [...n.matchAll(NEGA)].map((m) => ({ em: m.index, fim: m.index + m[0].length, sinal: -1 }));
  const querem = [...n.matchAll(QUER)]
    .map((m) => ({ em: m.index, fim: m.index + m[0].length, sinal: 1 }))
    // "Não quero mais" é um não só: o que vem logo depois da negação não a desfaz.
    .filter((q) => !negam.some((x) => x.fim <= q.em && !/[.;]/.test(n.slice(x.fim, q.em)) && n.slice(x.fim, q.em).trim().split(' ').filter(Boolean).length <= 2));
  const viradas = [...negam, ...querem, ...[...n.matchAll(/[.;]| mas /g)].map((m) => ({ em: m.index, fim: m.index + 1, sinal: 1 }))].sort((a, b) => a.em - b.em);
  const sinalEm = (em: number) => viradas.filter((v) => v.em < em).at(-1)?.sinal ?? 1;

  // O que sobrou vira termo, se existir de verdade no acervo e não estiver em todo lugar.
  const total = db.um<{ n: number }>('select count(*) n from busca')!.n;
  const nega = new RegExp(NEGA.source, 'u');
  const quer = new RegExp(QUER.source, 'u');
  let corrida: { p: string; em: number; ate: number }[] = [];
  const fechar = () => {
    while (/^(?:de|da|do)$/.test(corrida.at(-1)?.p ?? '')) corrida.pop();
    const [inicio, fim] = [corrida[0], corrida.at(-1)];
    const termo = corrida.map((c) => c.p).join(' ');
    corrida = [];
    if (!inicio || !fim || termo.length < 4) return;
    const vezes = db.um<{ n: number }>('select count(*) n from busca where busca match ?', `{titulo sintese} : (${filtroDosTermos(termo)})`)!.n;
    if (vezes > 0 && vezes < Math.max(20, total * 0.15)) marcar(inicio.em, fim.ate, termo);
  };
  for (const m of n.matchAll(/[\p{L}\p{N}][\p{L}\p{N}.+-]*/gu)) {
    const [p, em, ate] = [m[0].replace(/[.-]+$/, ''), m.index, m.index + m[0].length];
    const antes = corrida.at(-1);
    // Vírgula ou ponto no meio separa uma coisa da outra.
    if (antes && n.slice(antes.ate, em) !== ' ') fechar();
    const liga = corrida.length > 0 && /^(?:de|da|do)$/.test(p);
    // "Que roda no celular", "que gera vídeo": depois de "que" vem um verbo, e verbo não é assunto.
    const verbo = /(?<![\p{L}\p{N}])que (?:se |nao )?$/u.test(n.slice(0, em));
    if (liga || (!verbo && uteis(p).length > 0 && !GENERICAS.has(p) && !nega.test(p) && !quer.test(p) && livre(em, ate))) corrida.push({ p, em, ate });
    else fechar();
  }
  fechar();
  const de = (sinal: number) => [...new Set(achados.sort((a, b) => a.de - b.de).filter((a) => sinalEm(a.de) === sinal).map((a) => a.nome))];
  return { mais: de(1), menos: de(-1) };
}

interface ComentarioLido {
  texto: string;
  raizes: Set<string>;
  assuntos: Set<string>;
  apelidos: Set<string>;
}
/** Um comentário é lido de novo a cada nota que a pessoa dá. O texto não muda, então a leitura também não. */
const lidos = new Map<string, ComentarioLido>();
function lerComentario(comentario: string): ComentarioLido {
  const pronto = lidos.get(comentario);
  if (pronto) return pronto;
  const n = normalizar(comentario);
  const lido = {
    texto: ` ${n.replace(/[^\p{L}\p{N} .-]/gu, ' ')} `,
    raizes: new Set(uteis(comentario).map(raiz)),
    assuntos: new Set(assuntosDe(comentario).map((a) => `a:${a.chave}`)),
    apelidos: new Set(CADA.filter((c) => new RegExp(c.solto.source, 'u').test(n)).map((c) => c.chave)),
  };
  if (lidos.size > 5000) lidos.clear();
  lidos.set(comentario, lido);
  return lido;
}

/** As facetas de uma notícia que o comentário cita. É como a pessoa diz o que pesou, sem precisar marcar nada. */
export function citadasNoComentario(db: Banco, comentario: string, facetas: readonly Faceta[]): Set<string> {
  if (!comentario.trim()) return new Set();
  const c = lerComentario(comentario);
  return new Set(
    facetas.map((f) => f.chave).filter((chave) => {
      const resto = chave.slice(2);
      switch (grupoDe(chave)) {
        case 'a': return c.assuntos.has(chave);
        case 't': case 'c': return c.apelidos.has(chave);
        case 'p': return c.raizes.has(resto);
        case 'i': return c.texto.includes(` ${resto} `);
        case 'f': return c.texto.includes(` ${normalizar(nomeDaFaceta(db, chave))} `);
      }
    }),
  );
}
