import { hostHeaderValidationResponse } from '@modelcontextprotocol/server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { html } from 'hono/html';
import { criarMcp } from '../mcp/servidor.ts';
import { marca } from '../marca.ts';
import { ErroOauth, registrar } from '../oauth/clientes.ts';
import { analisar, conceder, metadadosDoRecurso, metadadosDoServidor, revogarFicha, trocar, voltarCom, type PedidoDeAcesso } from '../oauth/servidor.ts';
import type { Amb, C, Sistema } from './base.ts';
import { formulario } from './base.ts';
import { aviso, pagina } from './visual.ts';

const PARAMETROS = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'scope', 'state', 'resource'] as const;

/** Tudo que os assistentes usam: descoberta, login OAuth e o próprio MCP. */
export function rotasDeAssistente(s: Sistema) {
  const r = new Hono<Amb>();
  const base = s.config.urlBase;
  const mcp = criarMcp({ db: s.db, base, agora: s.agora, correio: s.correio, buscar: s.buscar, redator: s.redator, limiteDeFontes: s.limites.fonte, lerFontes: (ids) => void s.agenda.coletar({ fontes: ids }).catch((e) => console.error('[fonte]', e)) });
  const aberto = cors({ origin: '*', allowMethods: ['GET', 'POST', 'OPTIONS'], allowHeaders: ['authorization', 'content-type', 'accept', 'mcp-protocol-version', 'mcp-method', 'mcp-name', 'mcp-session-id', 'last-event-id'], exposeHeaders: ['www-authenticate', 'mcp-session-id', 'mcp-protocol-version'], maxAge: 86_400 });
  for (const rota of ['/.well-known/*', '/mcp', '/oauth/token', '/oauth/registrar', '/oauth/revogar']) r.use(rota, aberto);

  const publico = { 'cache-control': 'public, max-age=3600' };
  r.get('/.well-known/oauth-protected-resource', (c) => c.json(metadadosDoRecurso(base), 200, publico));
  r.get('/.well-known/oauth-protected-resource/mcp', (c) => c.json(metadadosDoRecurso(base), 200, publico));
  r.get('/.well-known/oauth-authorization-server', (c) => c.json(metadadosDoServidor(base), 200, publico));

  r.all('/mcp', async (c) => {
    // Sem isto, uma página maliciosa poderia apontar um nome dela para este computador e falar com o servidor local.
    const estranho = hostHeaderValidationResponse(c.req.raw, [base.hostname]);
    if (estranho) return estranho;
    const origem = c.req.header('origin');
    if (origem && !(origem.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origem))) return c.json({ error: 'forbidden', error_description: 'Origem não aceita.' }, 403);
    return mcp.atender(c.req.raw);
  });

  const semGuardar = { 'cache-control': 'no-store', pragma: 'no-cache' };
  const falha = (c: C, e: unknown) => {
    if (!(e instanceof ErroOauth)) throw e;
    const extra: Record<string, string> = e.status === 401 && c.req.header('authorization') ? { 'www-authenticate': `Basic realm="${marca.chave}"` } : {};
    return c.json({ error: e.codigo, error_description: e.message }, e.status as 400 | 401, { ...semGuardar, ...extra });
  };
  r.post('/oauth/registrar', async (c) => {
    if (s.limites.registro.tentar(c.get('ip'))) return c.json({ error: 'temporarily_unavailable', error_description: 'Muitos registros. Tente mais tarde.' }, 429, semGuardar);
    try {
      return c.json(registrar(s, await c.req.json().catch(() => null)), 201, semGuardar);
    } catch (e) {
      return falha(c, e);
    }
  });
  r.post('/oauth/token', async (c) => {
    try {
      return c.json(await trocar(s, base, new URLSearchParams(await c.req.text()), c.req.header('authorization')), 200, semGuardar);
    } catch (e) {
      return falha(c, e);
    }
  });
  r.post('/oauth/revogar', async (c) => {
    try {
      await revogarFicha(s, new URLSearchParams(await c.req.text()), c.req.header('authorization'));
      return c.body(null, 200, semGuardar);
    } catch (e) {
      return falha(c, e);
    }
  });

  const recusa = (c: C, mensagem: string) =>
    pagina(c, { titulo: 'Não deu para conectar', tipo: 'conta', status: 400, corpo: html`<h1>Não deu para conectar</h1>${aviso(mensagem)}<p class="apoio">Nada foi liberado. Volte ao assistente e tente ligar de novo. Se repetir, veja a <a href="/ajuda/outros">ajuda de conexão</a>.</p>` });

  const telaDeConsentimento = (c: C, p: PedidoDeAcesso, q: URLSearchParams) => {
    const volta = new URL(p.volta);
    const local = volta.protocol === 'http:';
    const destino = volta.protocol === 'https:' ? volta.hostname : local ? `este computador (${volta.hostname})` : `o programa ${volta.protocol.slice(0, -1)}`;
    // O navegador só deixa o formulário terminar no endereço do assistente se ele estiver liberado aqui.
    c.set('envia', `'self' ${volta.protocol === 'https:' || local ? volta.origin : volta.protocol}`);
    return pagina(c, {
      titulo: `Ligar ${p.cliente.nome}`,
      tipo: 'conta',
      corpo: html`<h1>Ligar ${p.cliente.nome} ao ${marca.nome}?</h1>
        <p class="apoio">Você está na conta <strong>${c.get('usuario')!.email}</strong>.</p>
        <div class="permissoes">
          <h2>Ele vai poder</h2>
          <ul><li>Ler edições, últimas, linhas do tempo e seus vigias</li><li>Pesquisar no acervo, usando as consultas do seu plano</li><li>Ler a memória do seu gosto, dar nota e anotar preferências por você</li><li>Mudar seu filtro e suas fontes, salvar notícias e mandar mensagem à equipe, quando você pedir</li>${c.get('usuario')!.papel === 'dono' ? html`<li>Adicionar e remover repositórios e fontes de todo mundo, porque você administra o sistema</li>` : ''}</ul>
          <h2>Ele não vai poder</h2>
          <ul><li>Ver sua senha ou trocar seu plano</li><li>Cancelar a assinatura ou apagar a conta</li></ul>
        </div>
        <dl class="ficha"><div><dt>Depois de permitir, você volta para</dt><dd>${destino}</dd></div><div><dt>Identificação</dt><dd>${p.cliente.origem === 'documento' ? `Confirmada em ${p.cliente.site}` : 'O nome foi informado pelo próprio aplicativo'}</dd></div></dl>
        ${local ? aviso('A volta é para um programa deste computador. Permita só se foi você que começou a conexão agora.', 'nota') : ''}
        <form method="post" action="/oauth/autorizar" class="lado-a-lado">
          ${PARAMETROS.flatMap((n) => q.getAll(n).map((v) => html`<input type="hidden" name="${n}" value="${v}" />`))}
          <button class="botao" name="decisao" value="permitir">Permitir</button>
          <button class="botao claro" name="decisao" value="negar">Agora não</button>
        </form>`,
    });
  };

  r.get('/oauth/autorizar', async (c) => {
    const q = new URL(c.req.url).searchParams;
    const a = await analisar(s, base, q);
    if (a.tipo === 'mostrar') return recusa(c, a.mensagem);
    if (a.tipo === 'voltar') return c.redirect(a.url, 302);
    if (!c.get('usuario')) return c.redirect(`/entrar?voltar=${encodeURIComponent(`/oauth/autorizar?${q}`)}`, 303);
    return telaDeConsentimento(c, a.pedido, q);
  });

  r.post('/oauth/autorizar', async (c) => {
    const f = await formulario(c);
    const q = new URLSearchParams(PARAMETROS.flatMap((n) => (typeof f[n] === 'string' ? [[n, f[n] as string]] : [])));
    const usuario = c.get('usuario');
    if (!usuario) return c.redirect(`/entrar?voltar=${encodeURIComponent(`/oauth/autorizar?${q}`)}`, 303);
    // Tudo é conferido de novo: o que veio no formulário pode ter sido mexido.
    const a = await analisar(s, base, q);
    if (a.tipo === 'mostrar') return recusa(c, a.mensagem);
    if (a.tipo === 'voltar') return c.redirect(a.url, 302);
    if (f['decisao'] !== 'permitir') return c.redirect(voltarCom(base, a.pedido.volta, { error: 'access_denied', error_description: 'A pessoa não permitiu.', state: a.pedido.estado }), 302);
    return c.redirect(conceder(s.db, base, usuario.id, a.pedido, s.agora()), 302);
  });
  return { rotas: r, fechar: mcp.fechar };
}
