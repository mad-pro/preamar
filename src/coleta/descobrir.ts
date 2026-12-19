import { ErroDeRede, type Buscador } from '../rede.ts';
import { cortar, decodificar } from '../texto.ts';
import { lerFeed, type FeedLido } from './leitor.ts';

export interface FonteAchada {
  url: string;
  nome: string;
  site: string;
  tipo: 'feed' | 'lancamentos';
  prefixo?: string;
  idioma: 'pt' | 'en';
}

const PORTUGUES = /(?<!\p{L})(?:de|do|da|dos|das|para|com|não|que|uma|em|no|na|os|é|são)(?!\p{L})/giu;
const INGLES = /(?<!\p{L})(?:the|of|and|to|for|with|is|in|on|how|your|are|from|this)(?!\p{L})/giu;
/** O feed raramente declara o idioma certo. As palavras miúdas dos títulos e trechos não mentem. */
function idiomaDe({ itens }: FeedLido): 'pt' | 'en' {
  const amostra = itens.slice(0, 12).map((i) => `${i.titulo} ${i.trecho.slice(0, 300)}`).join(' ');
  return (amostra.match(PORTUGUES) ?? []).length > (amostra.match(INGLES) ?? []).length ? 'pt' : 'en';
}

const COMUNS = ['/feed', '/rss', '/rss.xml', '/feed.xml', '/atom.xml', '/index.xml'];
const OPCOES = { limiteBytes: 12 * 1024 * 1024, prazoMs: 12_000, cabecalhos: { accept: 'text/html, application/rss+xml, application/atom+xml;q=0.9, */*;q=0.5' } };

/** A pessoa cola o endereço do site. Aqui se procura o feed dele. */
export async function descobrirFonte(buscar: Buscador, bruto: string): Promise<FonteAchada> {
  const endereco = /^https?:\/\//i.test(bruto.trim()) ? bruto.trim() : `https://${bruto.trim()}`;
  const repo = /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/.*)?$/i.exec(endereco);
  if (repo) {
    const url = `https://github.com/${repo[1]}/${repo[2]}/releases.atom`;
    const r = await buscar(url, OPCOES);
    if (r.status !== 200) throw new ErroDeRede('endereco', 'Não achei esse projeto no GitHub, ou ele é privado.');
    return { url, nome: `${repo[2]} no GitHub`, site: `https://github.com/${repo[1]}/${repo[2]}/releases`, tipo: 'lancamentos', prefixo: repo[2]!, idioma: 'en' };
  }
  const tentar = async (url: string): Promise<FonteAchada | null> => {
    const r = await buscar(url, OPCOES);
    if (r.status !== 200) return null;
    try {
      const f = lerFeed(r.texto, r.url);
      const site = f.site ?? new URL(r.url).origin;
      return { url: r.url, nome: cortar(f.titulo || new URL(site).hostname.replace(/^www\./, ''), 60), site, tipo: 'feed', idioma: idiomaDe(f) };
    } catch {
      return null;
    }
  };

  const r = await buscar(endereco, OPCOES);
  if (r.status !== 200) throw new ErroDeRede('endereco', `O site respondeu ${r.status}. Confira o endereço.`);
  const direto = await tentarTexto(r.texto, r.url);
  if (direto) return direto;

  const declarados = [...r.texto.matchAll(/<link\b[^>]*>/gi)]
    .map((m) => m[0])
    .filter((l) => /rel\s*=\s*["']?[^"'>]*alternate/i.test(l) && /application\/(?:rss|atom)\+xml/i.test(l))
    .map((l) => /href\s*=\s*["']([^"']+)["']/i.exec(l)?.[1])
    .filter((h): h is string => Boolean(h) && !/comments/i.test(h!))
    .map((h) => new URL(decodificar(h), r.url).href);
  const pagina = new URL(r.url);
  const candidatos = [...new Set([...declarados, ...COMUNS.map((c) => pagina.origin + c)])].slice(0, 8);
  for (const url of candidatos) {
    const achada = await tentar(url).catch(() => null);
    if (achada) return achada;
  }
  throw new ErroDeRede('endereco', 'Não achei um feed nesse site. Tente o endereço da página de notícias dele.');
}

async function tentarTexto(texto: string, url: string): Promise<FonteAchada | null> {
  try {
    const f = lerFeed(texto, url);
    const site = f.site ?? new URL(url).origin;
    return { url, nome: cortar(f.titulo || new URL(site).hostname.replace(/^www\./, ''), 60), site, tipo: 'feed', idioma: idiomaDe(f) };
  } catch {
    return null;
  }
}
