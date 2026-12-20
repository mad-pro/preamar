import { XMLParser } from 'fast-xml-parser';
import { cortar, decodificar, textoPuro } from '../texto.ts';
import { enderecoCanonico, enderecoDeImagem, enderecoLimpo } from './endereco.ts';

export interface ItemLido {
  guid: string;
  url: string;
  titulo: string;
  trecho: string;
  autor: string | null;
  publicadaEm: Date | null;
  ligacoes: string[];
  pontos?: number;
  discussao?: string;
  /** A imagem que o feed manda com a notícia. */
  imagem?: string | null;
}
export interface FeedLido {
  titulo: string;
  site: string | null;
  itens: ItemLido[];
}

export const TAMANHO_TRECHO = 1_800;

type No = string | { [k: string]: No | No[] } | undefined;

// As entidades são decodificadas aqui, uma camada por vez. O leitor de XML nunca expande entidade declarada no arquivo.
const leitor = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#texto',
  cdataPropName: '#cdata',
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: false,
  trimValues: true,
});

const lista = (v: No | No[]): No[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const primeiro = (v: No | No[]): No => lista(v)[0];

function html(v: No | No[]): string {
  const n = primeiro(v);
  if (n === undefined) return '';
  if (typeof n === 'string') return decodificar(n);
  const cdata = lista(n['#cdata']).map((c) => (typeof c === 'string' ? c : '')).join('');
  const solto = typeof n['#texto'] === 'string' ? decodificar(n['#texto']) : '';
  return cdata + solto;
}
const atributo = (v: No, nome: string) => {
  const a = v && typeof v === 'object' ? v[`@${nome}`] : undefined;
  return typeof a === 'string' ? decodificar(a) : undefined;
};
const campo = (n: No, ...nomes: string[]): No | No[] => {
  if (!n || typeof n !== 'object') return undefined;
  for (const k of nomes) if (n[k] !== undefined && n[k] !== '') return n[k];
  return undefined;
};

export function lerData(s: string): Date | null {
  const limpo = s.trim();
  if (!limpo) return null;
  const d = new Date(limpo);
  return Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1995 ? null : d;
}

function ligacoes(conteudo: string, base: string, propria: string): string[] {
  const achadas = new Set<string>();
  for (const [, , h] of conteudo.matchAll(/<a\b[^>]*?\bhref\s*=\s*(["'])(.*?)\1/gi)) {
    const c = enderecoCanonico(decodificar(h!), base);
    if (c && c !== propria && c.includes('/')) achadas.add(c);
    if (achadas.size >= 30) break;
  }
  return [...achadas];
}

const NAO_E_FOTO = /pixel|spacer|1x1|emoji|smilies|gravatar|avatar|feedburner|doubleclick|shields\.io|badge|\.svg(?:[?#]|$)/i;
const ehImagem = (tipo?: string, url?: string) => /^image\//i.test(tipo ?? '') || /\.(?:jpe?g|png|webp|gif|avif)(?:[?#]|$)/i.test(url ?? '');

/** A foto que o próprio feed manda com a notícia. Ícone, contador de acesso e figurinha ficam de fora. */
function imagemDoItem(e: No, texto: string, base: string): string | null {
  const grupos = lista(campo(e, 'media:group'));
  const midias = [...lista(campo(e, 'media:content')), ...grupos.flatMap((g) => lista(campo(g, 'media:content')))];
  const miniaturas = [...lista(campo(e, 'media:thumbnail')), ...[...grupos, ...midias].flatMap((g) => lista(campo(g, 'media:thumbnail')))];
  const anexos = [...lista(campo(e, 'enclosure')), ...lista(campo(e, 'link')).filter((l) => atributo(l, 'rel') === 'enclosure')];
  const candidatas = [
    // O mesmo feed pode mandar a foto em vários tamanhos: a maior primeiro.
    ...midias.filter((m) => atributo(m, 'medium') === 'image' || ehImagem(atributo(m, 'type'), atributo(m, 'url'))).sort((a, b) => Number(atributo(b, 'width') ?? 0) - Number(atributo(a, 'width') ?? 0)).map((m) => atributo(m, 'url')),
    ...miniaturas.map((m) => atributo(m, 'url')),
    ...anexos.filter((m) => ehImagem(atributo(m, 'type'), atributo(m, 'url') ?? atributo(m, 'href'))).map((m) => atributo(m, 'url') ?? atributo(m, 'href')),
    ...lista(campo(e, 'itunes:image')).map((m) => atributo(m, 'href')),
    // No texto, imagem com largura ou altura de dois dígitos é ícone ou contador.
    ...[...texto.matchAll(/<img\b[^>]*>/gi)].filter(([tag]) => !/\b(?:width|height)\s*=\s*["']?\d{1,2}(?!\d)/i.test(tag)).map(([tag]) => /\bsrc\s*=\s*(["'])(.*?)\1/i.exec(tag)?.[2]),
  ];
  for (const c of candidatas) {
    const url = c && !NAO_E_FOTO.test(c) ? enderecoDeImagem(decodificar(c), base) : null;
    if (url) return url;
  }
  return null;
}

function montar(p: { guid: string; link: string; base: string; titulo: string; corpo: string; resumo: string; autor: string; data: string; imagem?: string | null }): ItemLido | null {
  const url = enderecoLimpo(p.link, p.base);
  const titulo = cortar(textoPuro(p.titulo), 300);
  if (!url || !titulo) return null;
  const propria = enderecoCanonico(url)!;
  const corpo = p.corpo || p.resumo;
  const texto = textoPuro(p.corpo.length > p.resumo.length ? p.corpo : corpo).replace(/\s*The post .{1,300} appeared first on .{1,80}$/i, '');
  return {
    guid: (p.guid || url).slice(0, 500),
    url,
    titulo,
    trecho: cortar(texto, TAMANHO_TRECHO),
    autor: cortar(textoPuro(p.autor), 120) || null,
    publicadaEm: lerData(p.data),
    ligacoes: ligacoes(corpo, url, propria),
    imagem: p.imagem ?? null,
  };
}

export function lerFeed(xml: string, endereco: string): FeedLido {
  let raiz: { [k: string]: No | No[] };
  try {
    raiz = leitor.parse(xml.replace(/^\uFEFF/, '').trimStart()) as typeof raiz;
  } catch {
    throw new Error('O conteúdo não é um feed válido.');
  }
  const atom = primeiro(raiz['feed']);
  const rss = primeiro(raiz['rss']);
  const rdf = primeiro(raiz['rdf:RDF']);

  if (atom && typeof atom === 'object') {
    const alternativo = (n: No) => {
      const todos = lista(campo(n, 'link')).filter((l) => atributo(l, 'href'));
      return atributo(todos.find((l) => (atributo(l, 'rel') ?? 'alternate') === 'alternate') ?? todos[0], 'href') ?? '';
    };
    const site = enderecoLimpo(alternativo(atom), endereco);
    return {
      titulo: textoPuro(html(atom['title'])),
      site,
      itens: lista(atom['entry']).flatMap((e) => {
        const item = montar({
          guid: html(campo(e, 'id')),
          link: alternativo(e) || html(campo(e, 'id')),
          base: site ?? endereco,
          titulo: html(campo(e, 'title')),
          corpo: html(campo(e, 'content')),
          resumo: html(campo(e, 'summary', 'media:description')),
          autor: html(campo(primeiro(campo(e, 'author')), 'name')),
          data: html(campo(e, 'published', 'updated')),
          imagem: imagemDoItem(e, html(campo(e, 'content')) + html(campo(e, 'summary')), site ?? endereco),
        });
        return item ? [item] : [];
      }),
    };
  }

  const canal = primeiro(campo(rss, 'channel') ?? campo(rdf, 'channel'));
  if (!canal || typeof canal !== 'object') throw new Error('O conteúdo não é um feed RSS ou Atom.');
  const site = enderecoLimpo(html(lista(canal['link']).find((l) => typeof l === 'string') ?? canal['link']), endereco);
  return {
    titulo: textoPuro(html(canal['title'])),
    site,
    itens: lista(canal['item'] ?? campo(rdf, 'item')).flatMap((e) => {
      const guid = primeiro(campo(e, 'guid'));
      const link = html(lista(campo(e, 'link')).find((l) => html(l)) ?? undefined);
      const item = montar({
        guid: html(guid),
        link: link || (atributo(guid, 'isPermaLink') !== 'false' ? html(guid) : ''),
        base: site ?? endereco,
        titulo: html(campo(e, 'title')),
        corpo: html(campo(e, 'content:encoded')),
        resumo: html(campo(e, 'description')),
        autor: html(campo(e, 'dc:creator')) || html(campo(e, 'author')) || html(campo(e, 'source')),
        data: html(campo(e, 'pubDate', 'dc:date', 'published')),
        imagem: imagemDoItem(e, html(campo(e, 'content:encoded')) + html(campo(e, 'description')), site ?? endereco),
      });
      return item ? [item] : [];
    }),
  };
}

/** No Google Notícias o título termina com o veículo e o corpo só repete o título. O veículo vai para o autor. */
export function lerAgregado(xml: string, endereco: string): ItemLido[] {
  return lerFeed(xml, endereco).itens.map((i) => {
    const fim = i.autor ? ` - ${i.autor}` : '';
    return { ...i, titulo: fim && i.titulo.endsWith(fim) ? i.titulo.slice(0, -fim.length) : i.titulo, trecho: '', ligacoes: [] };
  });
}

/** Hacker News pela API pública da Algolia. O item aponta para a página original; a conversa fica à parte. */
export function lerHackerNews(json: string): ItemLido[] {
  const { hits } = JSON.parse(json) as { hits?: { objectID: string; title?: string; url?: string; points?: number; author?: string; created_at: string }[] };
  return (hits ?? []).flatMap((h) => {
    const discussao = `https://news.ycombinator.com/item?id=${encodeURIComponent(h.objectID)}`;
    const item = montar({
      guid: `hn:${h.objectID}`, link: h.url || discussao, base: discussao, titulo: h.title ?? '', corpo: '', resumo: '', autor: h.author ?? '', data: h.created_at,
    });
    return item ? [{ ...item, pontos: h.points ?? 0, discussao }] : [];
  });
}

/** Artigos do dia no Hugging Face. O link vai para o arXiv, que é onde os autores publicaram. */
export function lerArtigos(json: string): ItemLido[] {
  const dados = JSON.parse(json) as { title?: string; publishedAt?: string; paper?: { id?: string; title?: string; summary?: string; upvotes?: number; submittedOnDailyAt?: string; publishedAt?: string; authors?: { name?: string }[] } }[];
  return dados.flatMap(({ title, publishedAt, paper }) => {
    if (!paper?.id) return [];
    const autores = (paper.authors ?? []).map((a) => a.name ?? '').filter(Boolean);
    const item = montar({
      guid: `hf:${paper.id}`,
      link: `https://arxiv.org/abs/${encodeURIComponent(paper.id)}`,
      base: 'https://arxiv.org',
      titulo: paper.title ?? title ?? '',
      corpo: '',
      resumo: paper.summary ?? '',
      autor: autores.length > 2 ? `${autores[0]} e mais ${autores.length - 1}` : autores.join(' e '),
      data: paper.submittedOnDailyAt ?? publishedAt ?? paper.publishedAt ?? '',
    });
    return item ? [{ ...item, pontos: paper.upvotes ?? 0, discussao: `https://huggingface.co/papers/${encodeURIComponent(paper.id)}` }] : [];
  });
}
