import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conferirEndereco, criarBuscador, ErroDeRede, ipPublico } from '../src/rede.ts';

test('endereço público passa e rede interna não', () => {
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.15.0.1', '172.32.0.1', '2606:4700:4700::1111', '2a00:1450:4001:80b::200e']) assert.equal(ipPublico(ip), true, ip);
  for (const ip of [
    '127.0.0.1', '127.9.9.9', '0.0.0.0', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::7f00:1', 'fc00::1', 'fd12::1', 'fe80::1', 'ff02::1', '2002:7f00:1::', 'não é ip', '',
  ]) assert.equal(ipPublico(ip), false, ip);
});

test('formato do endereço é conferido antes de conectar', () => {
  assert.equal(conferirEndereco('https://exemplo.com/feed').hostname, 'exemplo.com');
  for (const ruim of [
    'ftp://exemplo.com', 'file:///etc/passwd', 'javascript:alert(1)', 'nada', 'http://localhost/feed', 'http://localhost:4070', 'https://exemplo.com:22', 'https://u:s@exemplo.com',
    'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://017700000001/', 'http://[::1]/', 'http://[::ffff:10.0.0.1]/', 'http://169.254.169.254/latest/meta-data', 'http://banco.internal/', 'http://servidor/',
  ]) assert.throws(() => conferirEndereco(ruim), ErroDeRede, ruim);
});

test('nome público que aponta para dentro é barrado na conexão', async () => {
  // localtest.me é um nome público cujo DNS responde 127.0.0.1. Sem internet, a falha vira erro de conexão, e o pedido também não sai.
  await assert.rejects(criarBuscador('teste')('http://localtest.me/', { prazoMs: 8000 }), (e) => e instanceof ErroDeRede && ['proibido', 'conexao', 'prazo'].includes(e.codigo));
});
