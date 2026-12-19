import assert from 'node:assert/strict';
import { test } from 'node:test';
import { criarApp } from '../src/app.ts';
import { lerConfig } from '../src/config.ts';
import { conviteDeInstalacao } from '../src/contas/usuarios.ts';
import { SENHA } from './servidor.ts';

test('em endereço público, só o link do log cria a conta que administra', async () => {
  const base = 'https://preamar.exemplo.com';
  const { app, sistema, fechar } = criarApp({ config: lerConfig({ URL_BASE: base, BANCO: ':memory:', AGENDA: 'desligada', CADASTRO: 'aberto' }), buscar: async () => { throw new Error('sem rede'); } });
  const cabecalho = { host: 'preamar.exemplo.com', origin: base };
  const criar = (email: string, convite = '') => app.request(`${base}/cadastro`, { method: 'POST', headers: cabecalho, body: new URLSearchParams({ nome: 'Pessoa', email, senha: SENHA, convite }) });

  const velho = conviteDeInstalacao(sistema.db, new Date())!;
  const link = conviteDeInstalacao(sistema.db, new Date())!;
  assert.match(await (await app.request(`${base}/cadastro`, { headers: cabecalho })).text(), /link que está no log/);
  assert.equal((await criar('intruso@x.com')).status, 422);
  assert.equal((await criar('intruso@x.com', velho)).status, 422, 'reiniciar troca o link');
  const r = await criar('dona@x.com', link);
  assert.equal(r.status, 303);
  assert.match(r.headers.get('set-cookie')!, /^__Host-sessao=.*HttpOnly; Secure; SameSite=Lax/i);
  assert.equal(sistema.db.um<{ papel: string }>('select papel from usuarios')!.papel, 'dono');
  assert.equal(conviteDeInstalacao(sistema.db, new Date()), null);
  assert.equal((await criar('outra@x.com')).status, 303, 'depois vale a regra de cadastro');
  await fechar();
});
