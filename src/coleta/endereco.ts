const RASTREIO = /^(utm_\w+|fbclid|gclid|msclkid|mc_[ce]id|igshid|ref|ref_src|ref_url|cmpid|ncid|guccounter|guce_\w+|s_cid|sr_share|_hsenc|_hsmi|mkt_tok|at_medium|at_campaign|partner|syn-\w+)$/i;

/** Mesma página, mesmo endereço: serve para comparar, não para abrir. */
export function enderecoCanonico(bruto: string, base?: string): string | null {
  let u: URL;
  try {
    u = new URL(bruto.trim(), base);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const busca = [...u.searchParams].filter(([k]) => !RASTREIO.test(k)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const q = busca.length ? `?${new URLSearchParams(busca)}` : '';
  return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${q}`;
}

/** Endereço de imagem: absoluto e http(s). A busca fica como veio, porque nela vão o tamanho e a assinatura do arquivo. */
export function enderecoDeImagem(bruto: string, base?: string): string | null {
  const limpo = bruto.trim();
  if (!limpo || limpo.length > 2000 || /^data:/i.test(limpo)) return null;
  try {
    const u = new URL(limpo, base);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/** Endereço para abrir: absoluto, http(s) e sem marcas de rastreio. */
export function enderecoLimpo(bruto: string, base?: string): string | null {
  let u: URL;
  try {
    u = new URL(bruto.trim(), base);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  for (const k of [...u.searchParams.keys()]) if (RASTREIO.test(k)) u.searchParams.delete(k);
  u.username = u.password = '';
  return u.href;
}
