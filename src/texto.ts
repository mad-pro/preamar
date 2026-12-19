export const semAcento = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '');
export const normalizar = (s: string) => semAcento(s).toLowerCase().replace(/\s+/g, ' ').trim();

/** Palavras e versões inteiras: "gpt-5.5" e "v2.1.353" não são quebradas. */
export function palavras(s: string): string[] {
  return normalizar(s).match(/[\p{L}\p{N}]+(?:[.\-+][\p{L}\p{N}]+)*/gu) ?? [];
}

const VAZIAS = new Set(
  (
    'a o as os um uma uns umas de da do das dos em no na nos nas ao aos por pelo pela pelos pelas para pra pro com sem sob sobre entre ate apos ' +
    'e ou mas que se como quando onde qual quais quem quanto quantos quantas porque ja nao sim mais menos muito muita muitos muitas tambem so ' +
    'eu tu ele ela eles elas nos voce voces me te lhe meu minha meus minhas seu sua seus suas nosso nossa isso isto aquilo este esta estes estas ' +
    'esse essa esses essas aquele aquela ser foi era sao esta estao estava tem ter teve ha vai vao pode podem fazer faz diz disse novo nova novos novas ' +
    'the a an of in on at to for from by with without and or but if then than that this these those is are was were be been being it its as into over ' +
    'under about after before how what when where which who why can could will would should may might must do does did has have had not no yes new now ' +
    'you your we our us they their he she his her i my me more most less just also very all any some out up off via'
  ).split(' '),
);

const PORTUGUES = /(?<!\p{L})(?:de|do|da|dos|das|para|com|não|que|uma|em|no|na|os|é|são|ao|pela|pelo)(?!\p{L})/giu;
const INGLES = /(?<!\p{L})(?:the|of|and|to|for|with|is|in|on|how|your|are|from|this|that|its|can|an)(?!\p{L})/giu;
/** As palavras miúdas não mentem. Sem nenhuma delas, como em "Claude Code 2.1", não dá para dizer. */
export function idiomaDoTexto(s: string): 'pt' | 'en' | null {
  const [pt, en] = [s.match(PORTUGUES)?.length ?? 0, s.match(INGLES)?.length ?? 0];
  return pt === en ? null : pt > en ? 'pt' : 'en';
}

export const significativas = (s: string) => palavras(s).filter((p) => !VAZIAS.has(p) && (p.length > 1 || /\d/.test(p)));

const ENTIDADES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  laquo: '«', raquo: '»', middot: '·', bull: '•', copy: '©', reg: '®', trade: '™', deg: '°', times: '×', rarr: '→', larr: '←', euro: '€', pound: '£',
  aacute: 'á', agrave: 'à', acirc: 'â', atilde: 'ã', eacute: 'é', ecirc: 'ê', iacute: 'í', oacute: 'ó', ocirc: 'ô', otilde: 'õ', uacute: 'ú', uuml: 'ü',
  ccedil: 'ç', Aacute: 'Á', Agrave: 'À', Acirc: 'Â', Atilde: 'Ã', Eacute: 'É', Ecirc: 'Ê', Iacute: 'Í', Oacute: 'Ó', Ocirc: 'Ô', Otilde: 'Õ', Uacute: 'Ú', Ccedil: 'Ç',
  ntilde: 'ñ', ouml: 'ö', auml: 'ä',
};

export function decodificar(s: string): string {
  return s.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (tudo, e: string) => {
    if (e[0] !== '#') return ENTIDADES[e] ?? tudo;
    const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
  });
}

/** HTML de terceiros vira texto simples. Nada de marcação passa adiante. */
export function textoPuro(html: string): string {
  return decodificar(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|svg|iframe|noscript)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<\/(p|div|li|h[1-6]|tr|blockquote|figcaption)\s*>|<br\s*\/?>/gi, ' · ')
      .replace(/<[a-z!/][^>]*>/gi, ''),
  )
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/([.!?:;,])?\s*(?:·\s*)+/g, (_t, p?: string) => (p ? `${p} ` : ' · '))
    .replace(/^[\s·]+|[\s·]+$/g, '');
}

export function cortar(s: string, max: number): string {
  if (s.length <= max) return s;
  const pedaco = s.slice(0, max - 1);
  const fim = pedaco.lastIndexOf(' ');
  return `${pedaco.slice(0, fim > max * 0.6 ? fim : max - 1).replace(/[\s,;:·.\-–—]+$/, '')}…`;
}

export const apelido = (s: string) =>
  normalizar(s).replace(/[^a-z0-9.]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80) || 'item';

export const plural = (n: number, um: string, varios: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
