import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { html } from 'hono/html';
import { Banco } from './banco/conexao.ts';
import { semearFontes } from './coleta/coletor.ts';
import type { Config } from './config.ts';
import { criarCorreio } from './contas/correio.ts';
import { Agenda } from './edicoes/agenda.ts';
import { caminhoDasMiniaturas, Miniaturas } from './imagens/miniaturas.ts';
import type { Redator } from './redacao/redator.ts';
import type { Buscador } from './rede.ts';
import { rotasDeAssistente } from './web/assistentes.ts';
import { cabecalhos, contextoDaPagina, criarLimites, ehDeMaquina, soDaqui, type Amb, type Sistema } from './web/base.ts';
import { rotasDeConta } from './web/contas.ts';
import { rotasDoPainel } from './web/painel.ts';
import { rotasDoPortal } from './web/portal.ts';
import { rotasDoSite } from './web/site.ts';
import { pagina } from './web/visual.ts';

export interface Pecas {
  config: Config;
  buscar: Buscador;
  redator?: Redator | null;
  agora?: () => Date;
  db?: Banco;
}

export function criarApp({ config, buscar, redator = null, agora = () => new Date(), db = new Banco(config.banco) }: Pecas) {
  semearFontes(db, agora());
  // Se o processo caiu no meio de uma tarefa, ela não está mais rodando.
  db.rodar("update execucoes set situacao = 'erro', fim = ?, detalhe = '{\"erro\":\"O servidor foi reiniciado.\"}' where situacao = 'rodando'", agora());
  const miniaturas = config.miniaturas ? new Miniaturas(caminhoDasMiniaturas(config.banco)) : null;
  const agenda = new Agenda({ db, buscar, redator, agora, coletaMinutos: config.coletaMinutos, miniaturas, agente: config.agenteHttp });
  const s: Sistema = { db, config, buscar, agora, correio: criarCorreio(db, config, agora), agenda, redator, limites: criarLimites(), miniaturas };
  const assistentes = rotasDeAssistente(s);

  const app = new Hono<Amb>();
  app.get('/saude', (c) => {
    db.um('select 1');
    return c.json({ ok: true });
  });
  app.use('/publico/*', async (c, next) => {
    await next();
    if (c.res.ok) c.header('cache-control', c.req.query('v') || c.req.path.includes('/fontes/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
  });
  app.use('/publico/*', serveStatic({ root: './public', rewriteRequestPath: (p) => p.replace(/^\/publico/, '') }));
  app.use(cabecalhos(s));
  app.use(bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.text('O envio é grande demais.', 413) }));
  // Um endereço só: abrir por 127.0.0.1 ou www leva para o oficial, senão o cookie e os formulários não casam.
  app.use(async (c, next) => {
    const host = c.req.header('host');
    if (c.req.method === 'GET' && host && host !== config.urlBase.host && !ehDeMaquina(c.req.path)) {
      const u = new URL(c.req.url);
      return c.redirect(config.urlBase.origin + u.pathname + u.search, 302);
    }
    return next();
  });
  app.use(contextoDaPagina(s));
  app.use(soDaqui(s));

  app.route('/', assistentes.rotas);
  app.route('/', rotasDeConta(s));
  app.route('/', rotasDoSite(s));
  app.route('/', rotasDoPortal(s));
  app.route('/', rotasDoPainel(s));

  app.notFound((c) =>
    ehDeMaquina(c.req.path)
      ? c.json({ error: 'not_found' }, 404)
      : pagina(c, { titulo: 'Página não encontrada', tipo: 'conta', status: 404, corpo: html`<h1>Não achei esta página</h1><p class="apoio">O endereço pode ter mudado ou estar com um erro de digitação.</p><p><a class="botao" href="${c.get('usuario') ? '/hoje' : '/'}">Ir para o início</a></p>` }),
  );
  app.onError((e, c) => {
    console.error('[erro]', c.req.method, c.req.path, e);
    if (ehDeMaquina(c.req.path)) return c.json({ error: 'server_error' }, 500);
    return pagina(c, { titulo: 'Algo falhou aqui', tipo: 'conta', status: 500, corpo: html`<h1>Algo falhou do nosso lado</h1><p class="apoio">O erro ficou registrado. Tente de novo em um minuto.</p><p><a class="botao" href="/">Ir para o início</a></p>` });
  });

  return {
    app,
    sistema: s,
    async fechar() {
      await agenda.parar();
      await assistentes.fechar();
      db.fechar();
      miniaturas?.fechar();
    },
  };
}
