import type { Context, MiddlewareHandler } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Banco } from '../banco/conexao.ts';
import type { Miniaturas } from '../imagens/miniaturas.ts';
import type { Config } from '../config.ts';
import type { Correio } from '../contas/correio.ts';
import { Limite } from '../contas/limite.ts';
import { abrirSessao, usuarioDaSessao, type Usuario } from '../contas/usuarios.ts';
import type { Agenda } from '../edicoes/agenda.ts';
import type { Redator } from '../redacao/redator.ts';
import type { Buscador } from '../rede.ts';
import { DIA, HORA, MINUTO } from '../tempo.ts';

export interface Sistema {
  db: Banco;
  config: Config;
  buscar: Buscador;
  agora: () => Date;
  correio: Correio;
  agenda: Agenda;
  redator: Redator | null;
  limites: ReturnType<typeof criarLimites>;
  miniaturas: Miniaturas | null;
}
export type Amb = { Variables: { usuario: Usuario | null; sessao: string | null; ip: string; tema: 'claro' | 'escuro' | null; envia: string } };
export type C = Context<Amb>;

export const criarLimites = () => ({
  entrar: new Limite(8, 15 * MINUTO),
  entrarPorIp: new Limite(40, 15 * MINUTO),
  cadastro: new Limite(10, HORA),
  senha: new Limite(5, HORA),
  registro: new Limite(30, HORA),
  mensagem: new Limite(5, DIA),
  fonte: new Limite(20, HORA),
});

const seguro = (s: Sistema) => s.config.urlBase.protocol === 'https:';
const nomeDoCookie = (s: Sistema) => (seguro(s) ? '__Host-sessao' : 'sessao');

export function entrarComo(c: C, s: Sistema, usuarioId: number) {
  const { codigo, expira } = abrirSessao(s.db, usuarioId, c.req.header('user-agent') ?? '', s.agora());
  setCookie(c, nomeDoCookie(s), codigo, { path: '/', httpOnly: true, sameSite: 'Lax', secure: seguro(s), expires: expira });
}
export const esquecerCookie = (c: C, s: Sistema) => deleteCookie(c, nomeDoCookie(s), { path: '/', secure: seguro(s) });

/** Só aceita caminho deste site. "//outro.com" e "/\outro.com" virariam outro endereço no navegador. */
export const caminhoSeguro = (v: unknown, padrao = '/hoje') => (typeof v === 'string' && /^\/(?![/\\])[^\u0000-\u001f\\]*$/.test(v) ? v : padrao);

/** Rotas de máquina: usam ficha no cabeçalho, nunca o cookie. */
const DE_MAQUINA = new Set(['/mcp', '/oauth/token', '/oauth/registrar', '/oauth/revogar']);
export const ehDeMaquina = (caminho: string) => DE_MAQUINA.has(caminho) || caminho.startsWith('/.well-known/');

export function contextoDaPagina(s: Sistema): MiddlewareHandler<Amb> {
  return async (c, next) => {
    const repassado = s.config.proxy ? c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim() : undefined;
    let ip = repassado;
    if (!ip) try { ip = getConnInfo(c).remote.address; } catch { /* em teste não há conexão */ }
    c.set('ip', ip ?? 'local');
    c.set('envia', "'self'");
    const tema = getCookie(c, 'tema');
    c.set('tema', tema === 'claro' || tema === 'escuro' ? tema : null);
    const codigo = ehDeMaquina(c.req.path) ? undefined : getCookie(c, nomeDoCookie(s));
    const aberta = codigo ? usuarioDaSessao(s.db, codigo, s.agora()) : null;
    c.set('usuario', aberta?.usuario ?? null);
    c.set('sessao', aberta?.sessao ?? null);
    await next();
  };
}

/** Formulário só vale se saiu deste site. O navegador informa a origem em todo envio, e página de fora não consegue falsificar. */
export function soDaqui(s: Sistema): MiddlewareHandler<Amb> {
  return async (c, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) || ehDeMaquina(c.req.path)) return next();
    const origem = c.req.header('origin');
    const lugar = c.req.header('sec-fetch-site');
    const daqui = origem ? origem === s.config.urlBase.origin : lugar === 'same-origin';
    if (!daqui) return c.text('Este envio veio de outro endereço e foi recusado. Volte ao site e tente de novo.', 403);
    return next();
  };
}

export function cabecalhos(s: Sistema): MiddlewareHandler<Amb> {
  return async (c, next) => {
    await next();
    const h = c.res.headers;
    h.set('x-content-type-options', 'nosniff');
    h.set('referrer-policy', 'strict-origin-when-cross-origin');
    h.set('x-frame-options', 'DENY');
    h.set('cross-origin-opener-policy', 'same-origin');
    h.set('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    if (seguro(s)) h.set('strict-transport-security', 'max-age=31536000');
    if (h.get('content-type')?.startsWith('text/html')) {
      h.set(
        'content-security-policy',
        `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; form-action ${c.get('envia')}; base-uri 'none'; frame-ancestors 'none'`,
      );
      // Página de quem está dentro não fica em cache de terceiros nem volta pelo botão do navegador depois de sair.
      if (!h.has('cache-control')) h.set('cache-control', c.get('usuario') ? 'private, no-store' : 'no-cache');
    }
  };
}

export const campo = (corpo: Record<string, unknown>, nome: string) => (typeof corpo[nome] === 'string' ? (corpo[nome] as string) : '');
export const formulario = (c: C) => c.req.parseBody() as Promise<Record<string, unknown>>;

/** Depois de um envio que deu certo: volta para a página com um recado fixo. */
export const depois = (c: C, caminho: string, recado?: string) => c.redirect(recado ? `${caminho}${caminho.includes('?') ? '&' : '?'}ok=${recado}` : caminho, 303);

export const dentro: MiddlewareHandler<Amb> = async (c, next) => {
  if (c.get('usuario')) return next();
  const volta = c.req.method === 'GET' ? c.req.path + (new URL(c.req.url).search || '') : '/hoje';
  return c.redirect(`/entrar?voltar=${encodeURIComponent(volta)}`, 303);
};
export const soDono: MiddlewareHandler<Amb> = async (c, next) => (c.get('usuario')?.papel === 'dono' ? next() : c.notFound());
