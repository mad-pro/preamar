import type { Banco } from '../banco/conexao.ts';
import type { Nivel } from '../coleta/catalogo.ts';
import { DIA, HORA } from '../tempo.ts';
import { significativas } from '../texto.ts';
import { assuntosDe, type Assunto } from './assuntos.ts';
import { categoriaDe } from './categoria.ts';
import { dominioOficial, evidenciaDe } from './confianca.ts';
import { notaDe } from './nota.ts';
import { pistasDe, quantias, semQuantias } from './pistas.ts';
import { redacaoConhecida } from './redacoes.ts';
import { contido, emComum, Raridade, semelhanca, tracar, uteis, versoesDiferentes, type Traco } from './semelhanca.ts';

interface Linha {
  id: number;
  fonte_id: number;
  historia_id: number | null;
  usuario_id: number | null;
  url_canonica: string;
  titulo: string;
  trecho: string;
  publicada_em: string;
  ligacoes: string;
  tipo: string;
  nivel: Nivel;
  idioma: string;
  autor: string | null;
}
export interface Candidata {
  /** Redação de onde veio. Num agregado, cada veículo conta como um. */
  fonteId: number | string;
  url: string;
  quando: number;
  lancamento: boolean;
  nivel: Nivel;
  idioma: string;
  ligacoes: Set<string>;
  traco: Traco;
}

const JANELA = 4 * DIA;

/** Diz se duas publicações contam a mesma história. Devolve a força do parentesco, ou 0. */
export function mesmaHistoria(a: Candidata, b: Candidata, r: Raridade): number {
  if (a.url === b.url) return 2;
  if (Math.abs(a.quando - b.quando) > JANELA || a.lancamento || b.lancamento) return 0;
  const s = semelhanca(a.traco, b.traco, r);
  const liga = a.ligacoes.has(b.url) || b.ligacoes.has(a.url);
  // A mesma fonte raramente conta duas vezes a mesma coisa: ali, parecido costuma ser série ou continuação.
  if (a.fonteId === b.fonteId) return s >= 0.62 || (liga && s >= 0.48) ? s : 0;
  if (versoesDiferentes(a.traco, b.traco)) return s >= 0.75 ? s : 0;
  const c = contido(a.traco, b.traco, r);
  const nomes = emComum(a.traco.nomes, b.traco.nomes).length;
  const versao = emComum(a.traco.versoes, b.traco.versoes).length > 0;
  if (s >= 0.5 || (s >= 0.36 && (nomes || versao || c.palavras >= 3))) return s;
  if (liga && s >= (a.nivel === 'comunidade' || b.nivel === 'comunidade' ? 0.24 : 0.17)) return s + 0.2;
  // Título curto que cabe no outro só vale se os dois citam o mesmo nome ou a mesma versão. "Making ... an advantage" não é notícia repetida.
  if (c.palavras >= 2 && c.parte >= 0.62 && (nomes || versao || c.parte >= 0.9)) return Math.max(s, 0.3) + 0.1;
  const perto = Math.abs(a.quando - b.quando) < 36 * HORA;
  if (perto && nomes >= 2 && s >= 0.2) return s + 0.1;
  // Em idiomas diferentes só nomes e números coincidem, então a mesma notícia dá uma semelhança bem menor.
  if (perto && a.idioma !== b.idioma && nomes >= 1 && s >= 0.17 && c.palavras >= 3 && c.parte >= 0.5) return s;
  // Duas empresas falando do mesmo produto costumam ser dois posts diferentes. Duas redações, a mesma notícia.
  const redacoes = a.nivel === 'imprensa' && b.nivel === 'imprensa';
  if (redacoes && perto && nomes >= 1 && s >= 0.25 && c.palavras >= 3 && c.parte >= 0.33) return s;
  return 0;
}

const CAMPOS = `p.id, p.fonte_id, p.historia_id, f.usuario_id, p.url_canonica, p.titulo, p.trecho, p.publicada_em, p.ligacoes, p.autor, f.tipo, f.nivel, f.idioma
  from publicacoes p join fontes f on f.id = p.fonte_id`;

const candidata = (l: Linha): Candidata => ({
  fonteId: l.tipo === 'agregado' ? `${l.fonte_id}:${l.autor}` : l.fonte_id,
  url: l.url_canonica,
  quando: Date.parse(l.publicada_em),
  lancamento: l.tipo === 'lancamentos',
  nivel: l.nivel,
  idioma: l.idioma,
  ligacoes: new Set(JSON.parse(l.ligacoes) as string[]),
  traco: tracar(l.titulo, l.trecho),
});

export function raridadeRecente(db: Banco, agora: Date): Raridade {
  const r = new Raridade();
  for (const l of db.todos<{ titulo: string; trecho: string }>(
    'select titulo, trecho from publicacoes where publicada_em > ? and ignorada = 0 order by publicada_em desc limit 4000', new Date(agora.getTime() - 14 * DIA),
  )) r.somar(tracar(l.titulo, l.trecho));
  return r;
}

/** Coloca cada publicação nova na história certa, ou abre uma história. Devolve as histórias mexidas. */
export function agrupar(db: Banco, agora: Date): { criadas: number; juntadas: number; mexidas: Set<number> } {
  const novas = db.todos<Linha>(`select ${CAMPOS} where p.historia_id is null and p.ignorada = 0 order by p.publicada_em, p.id`);
  const mexidas = new Set<number>();
  if (!novas.length) return { criadas: 0, juntadas: 0, mexidas };
  const r = raridadeRecente(db, agora);
  const desde = new Date(Date.parse(novas[0]!.publicada_em) - JANELA);

  const historias = new Map<number, { dono: number | null; itens: Candidata[] }>();
  for (const l of db.todos<Linha>(`select ${CAMPOS} join historias h on h.id = p.historia_id where h.ultima_em > ? order by p.publicada_em`, desde)) {
    const h = historias.get(l.historia_id!) ?? { dono: l.usuario_id, itens: [] };
    h.itens.push(candidata(l));
    historias.set(l.historia_id!, h);
  }

  let criadas = 0;
  db.transacao(() => {
    for (const l of novas) {
      const c = candidata(l);
      let melhor: { id: number; forca: number } | null = null;
      for (const [id, h] of historias) {
        // Fonte própria é privada: nunca se mistura com a geral nem com a de outra pessoa.
        if (h.dono !== l.usuario_id) continue;
        const forcas = h.itens.map((i) => mesmaHistoria(c, i, r));
        const forca = Math.max(...forcas);
        if (!forca || (melhor && forca <= melhor.forca)) continue;
        // Evita a corrente em que A parece B, B parece C, e C não tem nada com A.
        const parentes = forcas.filter(Boolean).length;
        if (forca < 0.4 && h.itens.length > 2 && parentes / h.itens.length < 0.34) continue;
        melhor = { id, forca };
      }
      if (melhor) historias.get(melhor.id)!.itens.push(c);
      else {
        const { id } = db.rodar(
          `insert into historias (usuario_id, titulo, categoria, evidencia, veiculos, nota, primeira_em, ultima_em, coletada_em) values (?, ?, 'mercado', 'uma', 1, 0, ?, ?, ?)`,
          l.usuario_id, l.titulo, l.publicada_em, l.publicada_em, agora,
        );
        historias.set(id, { dono: l.usuario_id, itens: [c] });
        melhor = { id, forca: 0 };
        criadas++;
      }
      db.rodar('update publicacoes set historia_id = ? where id = ?', melhor.id, l.id);
      mexidas.add(melhor.id);
    }
    for (const id of mexidas) refazer(db, id);
  });
  const reunidas = reunirPorPistas(db, agora);
  for (const [sai, fica] of reunidas) if (mexidas.delete(sai)) mexidas.add(fica);
  return { criadas, juntadas: novas.length - criadas + reunidas.size, mexidas };
}

/** Tirando a empresa e o valor, os dois títulos ainda dizem alguma coisa em comum? */
const maisAlgoEmComum = (a: string, b: string) => {
  const [x, y] = [a, b].map((t) => new Set(uteis(semQuantias(t)).filter((p) => !assuntosDe(p).length)));
  return emComum(x!, y!).length > 0;
};

/**
 * Junta histórias que o texto não denuncia, quase sempre por estarem em idiomas diferentes. Duas provas valem:
 * - a mesma empresa e o mesmo valor no título, com até dois dias entre uma e outra ("$1B" e "US$ 1 bilhão");
 * - a mesma empresa no título e a mesma pista no texto, se nenhuma outra história a cita. Pista que aparece em três ou
 *   mais é figura pública ou valor repetido, e não prova nada.
 * Devolve quem entrou em quem.
 */
export function reunirPorPistas(db: Banco, agora: Date): Map<number, number> {
  const ls = db.todos<Linha>(
    `select ${CAMPOS} where f.usuario_id is null and p.ignorada = 0 and p.historia_id is not null and f.nivel <> 'comunidade' and f.tipo not in ('lancamentos', 'artigos') and p.publicada_em > ?
      order by p.publicada_em, p.id`, new Date(agora.getTime() - 14 * DIA),
  );
  const porPista = new Map<string, { l: Linha; nomes: Set<string> }[]>();
  const porValor = new Map<string, Linha[]>();
  for (const l of ls) {
    const citacao = { l, nomes: tracar(l.titulo, '').nomes };
    for (const p of pistasDe(l.titulo, l.trecho, l.idioma)) porPista.set(p, [...(porPista.get(p) ?? []), citacao]);
    for (const v of quantias(l.titulo)) for (const n of citacao.nomes) porValor.set(`${n} ${v}`, [...(porValor.get(`${n} ${v}`) ?? []), l]);
  }
  const { atual, juntar, destinos } = reuniao(db);
  for (const citam of porValor.values()) {
    const pares = citam.flatMap((a, i) =>
      citam.slice(i + 1).filter((b) => a.historia_id !== b.historia_id && a.fonte_id !== b.fonte_id && Math.abs(Date.parse(a.publicada_em) - Date.parse(b.publicada_em)) <= 2 * DIA).map((b) => [a, b] as const));
    // "Recebe US$ 5 bilhões" e "vai gastar US$ 5 bilhões": se no mesmo idioma já há dúvida, entre idiomas não dá para saber de qual se fala.
    const casam = ([a, b]: readonly [Linha, Linha]) => a.idioma !== b.idioma || maisAlgoEmComum(a.titulo, b.titulo);
    const duvida = !pares.every(casam);
    for (const par of pares) {
      if (!casam(par) || (duvida && par[0].idioma !== par[1].idioma)) continue;
      const [a, b] = [atual(par[0].historia_id!), atual(par[1].historia_id!)];
      if (a !== b) juntar(a, b);
    }
  }
  for (const citacoes of porPista.values()) {
    const ids = [...new Set(citacoes.map((c) => atual(c.l.historia_id!)))];
    if (ids.length !== 2) continue;
    const [a, b] = ids.map((id) => citacoes.filter((c) => atual(c.l.historia_id!) === id)) as [typeof citacoes, typeof citacoes];
    const casa = a.some((x) => b.some((y) =>
      x.l.fonte_id !== y.l.fonte_id && Math.abs(Date.parse(x.l.publicada_em) - Date.parse(y.l.publicada_em)) <= 3 * DIA && emComum(x.nomes, y.nomes).length > 0));
    if (casa) juntar(ids[0]!, ids[1]!);
  }
  return destinos();
}

/** Junta histórias e lembra quem entrou em quem, para quem ainda guarda o número antigo achar a que ficou. */
export function reuniao(db: Banco) {
  const foi = new Map<number, number>();
  const atual = (id: number): number => (foi.has(id) ? atual(foi.get(id)!) : id);
  return {
    atual,
    juntar(a: number, b: number) {
      const [fica, sai] = quemFica(db, a, b);
      unir(db, fica, sai);
      foi.set(sai, fica);
    },
    destinos: () => new Map([...foi.keys()].map((id) => [id, atual(id)])),
  };
}

/** Fica a que já saiu em edição. Se as duas saíram, ou nenhuma, fica a primeira. */
function quemFica(db: Banco, a: number, b: number): [fica: number, sai: number] {
  const saiu = (id: number) => Boolean(db.um('select 1 from edicao_itens where historia_id = ? limit 1', id));
  return saiu(b) && !saiu(a) ? [b, a] : [a, b];
}

interface PublicacaoDaHistoria {
  fonte_id: number;
  nome: string;
  autor: string | null;
  nivel: Nivel;
  tipo: string;
  peso: number;
  categoria: string | null;
  url_canonica: string;
  titulo: string;
  trecho: string;
  publicada_em: string;
  pontos: number | null;
}

/** Escolhe o título que melhor apresenta a história: quem anunciou primeiro, mas sem cair num título de duas palavras. */
function principalDe(ps: PublicacaoDaHistoria[]): PublicacaoDaHistoria {
  const base: Record<Nivel, number> = { oficial: 4, pesquisa: 3.4, imprensa: 3, comunidade: 1 };
  const valor = (p: PublicacaoDaHistoria) => {
    const oficial = p.tipo === 'hn' && dominioOficial(p.url_canonica);
    const curto = significativas(p.titulo).length < 4 ? 2 : 0;
    // Canal oficial de peso baixo costuma contar a própria integração, e não a notícia.
    const lateral = p.nivel === 'oficial' && p.peso <= 2 ? 1 : 0;
    return (oficial ? 4 + 2 : base[p.nivel] + p.peso / 2) - curto - lateral;
  };
  return ps.reduce((m, p) => (valor(p) > valor(m) ? p : m));
}

/** Recalcula tudo que deriva das publicações: título, selo, nota, categoria, assuntos e índice de busca. */
export function refazer(db: Banco, id: number) {
  const ps = db.todos<PublicacaoDaHistoria>(
    `select p.fonte_id, f.nome, p.autor, f.nivel, f.tipo, f.peso, f.categoria, p.url_canonica, p.titulo, p.trecho, p.publicada_em, p.pontos
       from publicacoes p join fontes f on f.id = p.fonte_id where p.historia_id = ? order by p.publicada_em, p.id`, id,
  );
  if (!ps.length) return void db.rodar('delete from historias where id = ?', id);
  const agregador = (p: PublicacaoDaHistoria) => p.tipo === 'hn' || p.tipo === 'agregado';
  const { evidencia, veiculos } = evidenciaDe(
    ps.map((p) => {
      const redacao = redacaoConhecida(p.tipo === 'agregado' ? (p.autor ?? '') : p.nome);
      const voz = { fonteId: redacao ?? p.fonte_id, nivel: p.nivel, agregador: agregador(p), urlCanonica: p.url_canonica };
      // O agregador só entrega o link. Quem deu a notícia foi a redação.
      return p.tipo === 'agregado' && redacao ? { ...voz, nivel: 'imprensa' as const, agregador: false } : voz;
    }),
  );
  const principal = principalDe(ps);
  const achados = new Map<string, Assunto>();
  for (const p of ps) for (const a of assuntosDe(p.titulo, p.trecho)) achados.set(a.chave, a);
  const soLancamento = ps.every((p) => p.tipo === 'lancamentos');
  const categoria = categoriaDe(principal.titulo, principal.trecho, principal.categoria, achados.values());
  const maior = (tipo: string) => Math.max(0, ...ps.filter((p) => p.tipo === tipo).map((p) => p.pontos ?? 0));
  const peso = Math.max(...ps.map((p) => (agregador(p) && dominioOficial(p.url_canonica) ? 4 : p.peso)));
  const nota = notaDe({
    titulo: principal.titulo, categoria, pesoDaFonte: peso, veiculos, pontosHn: maior('hn'), votosDeArtigo: maior('artigos'), assuntos: [...achados.values()], soLancamento,
    direta: evidencia === 'direta',
  });
  // A tradução é do título que estava aqui. Se outra fonte passou a ser a principal, ela não vale mais.
  db.rodar('update historias set traducao_titulo = null, traducao_resumo = null, traducao_por = null, traducao_tentativas = 0, sintese_tipo = iif(sintese_por is null, null, sintese_tipo) where id = ? and titulo <> ?', id, principal.titulo);
  db.rodar(
    `update historias set titulo = ?, categoria = iif(sintese_por is null and traducao_por is null, ?, categoria), evidencia = ?, veiculos = ?, nota = ?, primeira_em = ?, ultima_em = ? where id = ?`,
    principal.titulo, categoria, evidencia, veiculos, nota, ps[0]!.publicada_em, ps.at(-1)!.publicada_em, id,
  );
  db.rodar('delete from historias_assuntos where historia_id = ?', id);
  for (const a of achados.values()) {
    db.rodar('insert into assuntos (chave, nome, tipo) values (?, ?, ?) on conflict (chave) do update set nome = excluded.nome, tipo = excluded.tipo', a.chave, a.nome, a.tipo);
    db.rodar('insert into historias_assuntos select ?, id from assuntos where chave = ?', id, a.chave);
  }
  indexar(db, id);
}

export function indexar(db: Banco, id: number) {
  db.buscaMudou++;
  const h = db.um<{ titulo: string; sintese: string }>(
    `select titulo, coalesce(sintese_titulo || ' ' || sintese_resumo || ' ' || coalesce(sintese_importa, ''), traducao_titulo || ' ' || coalesce(traducao_resumo, ''), '') sintese from historias where id = ?`, id,
  );
  db.rodar('delete from busca where rowid = ?', id);
  if (!h) return;
  const ps = db.todos<{ titulo: string; trecho: string }>('select titulo, trecho from publicacoes where historia_id = ?', id);
  const assuntos = db.todos<{ nome: string }>('select a.nome from assuntos a join historias_assuntos x on x.assunto_id = a.id where x.historia_id = ?', id);
  db.rodar(
    'insert into busca (rowid, titulo, sintese, trechos, assuntos) values (?, ?, ?, ?, ?)',
    id, h.titulo, h.sintese, ps.map((p) => `${p.titulo}. ${p.trecho}`).join('\n').slice(0, 12_000), assuntos.map((a) => a.nome).join(', '),
  );
}

/** Junta duas histórias que se descobriu serem a mesma. A primeira fica. */
export function unir(db: Banco, fica: number, sai: number) {
  db.transacao(() => {
    db.rodar('update publicacoes set historia_id = ? where historia_id = ?', fica, sai);
    db.rodar('insert or ignore into achados (vigia_id, historia_id, criado_em, visto_em) select vigia_id, ?, criado_em, visto_em from achados where historia_id = ?', fica, sai);
    db.rodar('insert or ignore into salvas (usuario_id, historia_id, criada_em, lida_em) select usuario_id, ?, criada_em, lida_em from salvas where historia_id = ?', fica, sai);
    db.rodar('insert or ignore into aberturas (usuario_id, historia_id, aberta_em) select usuario_id, ?, aberta_em from aberturas where historia_id = ?', fica, sai);
    // Quem deu nota às duas fica com a mais recente.
    db.rodar(
      `insert into avaliacoes (usuario_id, historia_id, estrelas, pesou, comentario, prevista, canal, criada_em, mudada_em)
         select usuario_id, ?, estrelas, pesou, comentario, prevista, canal, criada_em, mudada_em from avaliacoes where historia_id = ?
         on conflict (usuario_id, historia_id) do update set estrelas = excluded.estrelas, pesou = excluded.pesou, comentario = excluded.comentario, mudada_em = excluded.mudada_em where excluded.mudada_em > avaliacoes.mudada_em`,
      fica, sai,
    );
    // A edição publicada guarda o texto dela, mas o link passa a abrir a história que ficou.
    // A que fica sem imagem herda a da outra.
    db.rodar('update historias set (miniatura, miniatura_de) = (select miniatura, miniatura_de from historias where id = ?) where id = ? and miniatura is null', sai, fica);
    db.rodar('update edicao_itens set historia_id = ? where historia_id = ?', fica, sai);
    db.rodar('delete from busca where rowid = ?', sai);
    db.rodar('delete from historias where id = ?', sai);
    refazer(db, fica);
  });
}
