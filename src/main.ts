import { serve } from '@hono/node-server';
import { criarApp } from './app.ts';
import { lerConfig } from './config.ts';
import { conviteDeInstalacao } from './contas/usuarios.ts';
import { marca } from './marca.ts';
import { redatorAnthropic } from './redacao/anthropic.ts';
import { criarBuscador } from './rede.ts';

const config = lerConfig();
const { app, sistema, fechar } = criarApp({
  config,
  buscar: criarBuscador(config.agenteHttp),
  redator: config.redacao.ligada ? redatorAnthropic(config.redacao.modelo) : null,
});

const servidor = serve({ fetch: app.fetch, port: config.porta, hostname: config.host }, () => {
  console.log(`${marca.nome} em ${config.urlBase.origin}`);
  console.log(`Resumos em português: ${config.redacao.ligada ? config.redacao.modelo : 'desligados (sem ANTHROPIC_API_KEY)'}`);
  const convite = config.urlBase.protocol === 'https:' ? conviteDeInstalacao(sistema.db, sistema.agora()) : null;
  if (convite) console.log(`\nCrie a conta que administra por este link:\n${config.urlBase.origin}/convite/${convite}\n`);
  if (config.agenda) sistema.agenda.iniciar();
});

let saindo = false;
for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sinal, () => {
    if (saindo) process.exit(1);
    saindo = true;
    // Para de aceitar pedido, termina o que está em andamento e só então fecha o banco.
    const limite = setTimeout(() => process.exit(1), 20_000);
    limite.unref();
    servidor.close(() => void fechar().then(() => process.exit(0)));
    if ('closeIdleConnections' in servidor) servidor.closeIdleConnections();
  });
}
