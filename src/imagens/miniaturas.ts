import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import type { Banco } from '../banco/conexao.ts';
import { enderecoDeImagem } from '../coleta/endereco.ts';
import { podeLer, type ContextoDoRobots } from '../coleta/robots.ts';
import { DIA, HORA } from '../tempo.ts';
import { decodificar } from '../texto.ts';

/**
 * Cada notícia ganha uma imagem pequena, copiada da que o veículo publicou com ela. A cópia mora no nosso servidor:
 * a página abre rápido e quem lê não se conecta aos sites das fontes. Vem do feed ou, quando o site permite ler,
 * da capa que a própria página oferece para pré-visualização de link.
 */
export const LARGURA = 640;
export const ALTURA = 360;

/** As miniaturas moram num arquivo à parte. Apagá-lo só tira as imagens: o sistema refaz as recentes. */
export class Miniaturas {
  readonly #db: DatabaseSync;
  readonly #guardar: StatementSync;
  readonly #ler: StatementSync;

  constructor(caminho: string) {
    if (caminho !== ':memory:') mkdirSync(dirname(resolve(caminho)), { recursive: true });
    this.#db = new DatabaseSync(caminho);
    this.#db.exec('pragma journal_mode = wal; pragma busy_timeout = 5000; pragma synchronous = normal;');
    this.#db.exec('create table if not exists miniaturas (chave text primary key, dados blob not null, criada_em text not null)');
    this.#guardar = this.#db.prepare('insert or ignore into miniaturas (chave, dados, criada_em) values (?, ?, ?)');
    this.#ler = this.#db.prepare('select dados from miniaturas where chave = ?');
  }

  guardar(chave: string, dados: Uint8Array, agora: Date) {
    this.#guardar.run(chave, dados, agora.toISOString());
  }

  ler(chave: string): Uint8Array | undefined {
    return (this.#ler.get(chave) as { dados: Uint8Array } | undefined)?.dados;
  }

  /** Apaga as que nenhuma notícia usa mais. */
  manter(usadas: readonly string[]): number {
    return Number(this.#db.prepare('delete from miniaturas where chave not in (select value from json_each(?))').run(JSON.stringify(usadas)).changes);
  }

  fechar() {
    this.#db.close();
  }
}

export const caminhoDasMiniaturas = (banco: string) => (banco === ':memory:' ? ':memory:' : join(dirname(resolve(banco)), 'miniaturas.db'));

type Sharp = (typeof import('sharp'))['default'];
let carregada: Promise<Sharp | null> | undefined;
/** A biblioteca de imagens tem uma parte nativa. Se ela faltar, as notícias continuam saindo, só que sem imagem. */
export const carregarSharp = () =>
  (carregada ??= import('sharp').then(
    ({ default: sharp }) => {
      sharp.cache(false);
      sharp.concurrency(1);
      return sharp;
    },
    (e: unknown) => {
      console.error('[miniaturas] sem a biblioteca de imagens:', e instanceof Error ? e.message : e);
      return null;
    },
  ));

/** Só foto: JPEG, PNG, GIF, WebP ou AVIF, pelos primeiros bytes. SVG pode trazer código e fica de fora. */
export function ehFoto(b: Uint8Array): boolean {
  const ascii = (de: number, ate: number) => String.fromCharCode(...b.subarray(de, ate));
  return (
    (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ||
    ascii(0, 8) === '\x89PNG\r\n\x1a\n' ||
    ascii(0, 4) === 'GIF8' ||
    (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') ||
    (ascii(4, 8) === 'ftyp' && /^avi[fs]$/.test(ascii(8, 12)))
  );
}

/** Reduz para 640 × 360, com o corte no ponto que chama atenção. Ícone, faixa e imagem pequena demais ficam de fora. */
export async function encolher(sharp: Sharp, bytes: Uint8Array): Promise<{ dados: Buffer; chave: string } | null> {
  if (!ehFoto(bytes)) return null;
  try {
    const imagem = sharp(bytes, { limitInputPixels: 50_000_000, failOn: 'error', animated: false });
    const m = await imagem.metadata();
    const { width: w, height: h } = m.autoOrient ?? m;
    if (!w || !h || w < 320 || h < 180 || w / h > 3.2 || h / w > 2) return null;
    const dados = await imagem.autoOrient().resize(LARGURA, ALTURA, { fit: 'cover', position: sharp.strategy.attention }).webp({ quality: 72 }).toBuffer();
    return { dados, chave: createHash('sha256').update(dados).digest('hex').slice(0, 32) };
  } catch {
    return null;
  }
}

/** A imagem que a página oferece para quem compartilha o link. */
export function capaDaPagina(html: string, base: string): string | null {
  const metas = [...html.slice(0, 400_000).matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => ({
    nome: (/\b(?:property|name)\s*=\s*(["'])(.*?)\1/i.exec(tag)?.[2] ?? '').toLowerCase(),
    conteudo: /\bcontent\s*=\s*(["'])(.*?)\1/is.exec(tag)?.[2] ?? '',
  }));
  for (const nome of ['og:image:secure_url', 'og:image:url', 'og:image', 'twitter:image', 'twitter:image:src']) {
    const meta = metas.find((x) => x.nome === nome && x.conteudo);
    const url = meta && enderecoDeImagem(decodificar(meta.conteudo), base);
    if (url) return url;
  }
  return null;
}

export interface ContextoDasMiniaturas extends ContextoDoRobots {
  guarda: Miniaturas | null;
}

const TENTATIVAS = 3;
const PAGINAS_POR_NOTICIA = 2;
/** A mesma imagem em três notícias de uma fonte é logotipo ou arte de seção, e não diz nada da notícia. */
const REPETIDA = 3;

/** Notícias recentes ainda sem imagem, que valem uma tentativa agora. */
const pendentes = (db: Banco, agora: Date, limite: number) =>
  db.todos<{ id: number; titulo: string }>(
    `select id, titulo from historias where miniatura is null and miniatura_tentativas < ? and ultima_em > ? and (miniatura_tentada_em is null or miniatura_tentada_em < ?)
      order by nota desc, ultima_em desc limit ?`,
    TENTATIVAS, new Date(agora.getTime() - 2 * DIA), new Date(agora.getTime() - 2 * HORA), limite,
  );
export const temMiniaturaPendente = (db: Banco, agora: Date) => pendentes(db, agora, 1).length > 0;

/** Prepara as miniaturas que faltam, das notícias mais fortes para as mais fracas, até o prazo. */
export async function prepararMiniaturas(ctx: ContextoDasMiniaturas, { limite = 40, prazoMs = 120_000 } = {}): Promise<{ feitas: number; sem: number } | null> {
  const { db, guarda, agora } = ctx;
  const sharp = guarda ? await carregarSharp() : null;
  if (!guarda || !sharp) return null;
  const fim = Date.now() + prazoMs;
  const fila = pendentes(db, agora(), limite);
  const r = { feitas: 0, sem: 0 };
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let h = fila.shift(); h && Date.now() < fim; h = fila.shift()) {
        const feita = await miniaturaDa(ctx, guarda, sharp, h);
        db.rodar('update historias set miniatura_tentativas = miniatura_tentativas + ?, miniatura_tentada_em = ? where id = ?', feita ? 0 : 1, agora(), h.id);
        r[feita ? 'feitas' : 'sem']++;
      }
    }),
  );
  return r;
}

async function miniaturaDa(ctx: ContextoDasMiniaturas, guarda: Miniaturas, sharp: Sharp, h: { id: number; titulo: string }): Promise<boolean> {
  const { db, agora } = ctx;
  const pubs = db.todos<{ id: number; fonte_id: number; url: string; imagem: string | null; capa_lida: number; tipo: string; veiculo: string }>(
    `select p.id, p.fonte_id, p.url, p.imagem, p.capa_lida, f.tipo, iif(f.tipo = 'agregado' and p.autor is not null, p.autor, f.nome) veiculo
       from publicacoes p join fontes f on f.id = p.fonte_id where p.historia_id = ? and p.ignorada = 0
      order by p.imagem is null, p.titulo <> ?, f.peso desc, p.id`, h.id, h.titulo,
  );
  let paginas = 0;
  for (const p of pubs) {
    let url = p.imagem;
    // O agregador só aponta para outro endereço, e a nota de versão não tem capa.
    if (!url && !p.capa_lida && p.tipo !== 'agregado' && p.tipo !== 'lancamentos' && paginas < PAGINAS_POR_NOTICIA) {
      paginas++;
      url = await capaDe(ctx, p.url);
      db.rodar('update publicacoes set capa_lida = 1, imagem = coalesce(imagem, ?) where id = ?', url, p.id);
    }
    if (!url || db.um<{ n: number }>('select count(distinct historia_id) n from publicacoes where fonte_id = ? and imagem = ?', p.fonte_id, url)!.n >= REPETIDA) continue;
    const feita = await baixar(ctx, sharp, url);
    if (!feita || db.um('select 1 from capas_genericas where chave = ?', feita.chave)) continue;
    // A mesma imagem já em outras notícias: é arte genérica, mesmo vinda de endereços diferentes. Sai de todas.
    if (db.um<{ n: number }>('select count(*) n from historias where miniatura = ? and id <> ?', feita.chave, h.id)!.n >= REPETIDA - 1) {
      db.rodar('insert or ignore into capas_genericas (chave, criada_em) values (?, ?)', feita.chave, agora());
      db.rodar('update historias set miniatura = null, miniatura_de = null, miniatura_tentativas = 0, miniatura_tentada_em = null where miniatura = ?', feita.chave);
      continue;
    }
    guarda.guardar(feita.chave, feita.dados, agora());
    db.rodar('update historias set miniatura = ?, miniatura_de = ? where id = ?', feita.chave, p.veiculo, h.id);
    return true;
  }
  return false;
}

async function capaDe(ctx: ContextoDasMiniaturas, pagina: string): Promise<string | null> {
  try {
    if (!(await podeLer(ctx, pagina))) return null;
    const r = await ctx.buscar(pagina, { limiteBytes: 3 * 1024 * 1024, prazoMs: 12_000, cabecalhos: { accept: 'text/html, application/xhtml+xml;q=0.9, */*;q=0.5' } });
    return r.status === 200 && /html/i.test(r.cabecalhos['content-type'] ?? 'text/html') ? capaDaPagina(r.texto, r.url) : null;
  } catch {
    return null;
  }
}

async function baixar(ctx: ContextoDasMiniaturas, sharp: Sharp, url: string) {
  try {
    if (!(await podeLer(ctx, url))) return null;
    const r = await ctx.buscar(url, { comoBytes: true, limiteBytes: 10 * 1024 * 1024, prazoMs: 15_000, cabecalhos: { accept: 'image/avif, image/webp, image/png, image/jpeg, image/*;q=0.8' } });
    return r.status === 200 && r.bytes ? await encolher(sharp, r.bytes) : null;
  } catch {
    return null;
  }
}

/** Imagem de notícia com mais de 90 dias sai. Notícia antiga fica só com o texto. */
export function limparMiniaturas(db: Banco, guarda: Miniaturas | null, agora: Date): number {
  db.rodar('update historias set miniatura = null where miniatura is not null and ultima_em < ?', new Date(agora.getTime() - 90 * DIA));
  if (!guarda) return 0;
  return guarda.manter(db.todos<{ m: string }>('select distinct miniatura m from historias where miniatura is not null').map((x) => x.m));
}
