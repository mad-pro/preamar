import assert from 'node:assert/strict';
import { test } from 'node:test';
import { proximaVez, vezAtual } from '../src/edicoes/publicar.ts';
import { dataHora, dataPorExtenso, dataValida, haQuanto, horaTexto, instante, somarDias, somarMes } from '../src/tempo.ts';

test('Brasília para UTC, inclusive nos anos com horário de verão', () => {
  assert.equal(instante('2026-12-19', 7).toISOString(), '2026-12-19T10:00:00.000Z');
  assert.equal(instante('2018-12-19', 7).toISOString(), '2018-12-19T09:00:00.000Z');
  assert.equal(instante('2026-01-01').toISOString(), '2026-01-01T03:00:00.000Z');
});

test('a edição da vez muda às 7h e às 18h de Brasília', () => {
  const vez = (iso: string) => { const v = vezAtual(new Date(iso)); return `${v.data} ${v.periodo}`; };
  assert.equal(vez('2026-12-19T09:59:59Z'), '2026-12-18 noite');
  assert.equal(vez('2026-12-19T10:00:00Z'), '2026-12-19 manha');
  assert.equal(vez('2026-12-19T20:59:59Z'), '2026-12-19 manha');
  assert.equal(vez('2026-12-19T21:00:00Z'), '2026-12-19 noite');
  assert.equal(vez('2027-01-01T02:30:00Z'), '2026-12-31 noite', 'ainda é dia 31 em Brasília');
  assert.equal(proximaVez(new Date('2026-12-31T22:00:00Z')).fim.toISOString(), '2027-01-01T10:00:00.000Z');
});

test('ciclo mensal respeita mês curto e volta ao dia original', () => {
  const jan = new Date('2027-01-31T12:00:00Z');
  const fev = somarMes(jan, 31);
  assert.equal(fev.toISOString(), '2027-02-28T12:00:00.000Z');
  assert.equal(somarMes(fev, 31).toISOString(), '2027-03-31T12:00:00.000Z');
  assert.equal(somarMes(new Date('2026-12-15T00:00:00Z'), 15).toISOString(), '2027-01-15T00:00:00.000Z');
});

test('datas escritas do jeito brasileiro', () => {
  const agora = new Date('2026-12-19T15:00:00Z');
  assert.equal(horaTexto('2026-12-19T10:00:00Z'), '7h');
  assert.equal(horaTexto('2026-12-19T17:05:00Z'), '14h05');
  assert.equal(dataPorExtenso('2026-12-01'), '1º de dezembro de 2026');
  assert.equal(dataHora('2025-12-19T10:00:00Z', agora), '19/12/2025 às 7h');
  assert.equal(haQuanto(new Date('2026-12-19T14:59:30Z'), agora), 'agora há pouco');
  assert.equal(haQuanto(new Date('2026-12-19T12:00:00Z'), agora), 'há 3 h');
  assert.equal(haQuanto(new Date('2026-12-18T12:00:00Z'), agora), 'ontem');
  assert.equal(somarDias('2026-12-31', 1), '2027-01-01');
  assert.ok(dataValida('2028-02-29') && !dataValida('2027-02-29') && !dataValida('19/12/2026'));
});
