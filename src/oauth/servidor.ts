import { createHash } from 'node:crypto';
import { OAuthError, OAuthErrorCode, type AuthInfo } from '@modelcontextprotocol/server';
import type { Banco } from '../banco/conexao.ts';
import { iguais, novoCodigo, resumo } from '../contas/segredos.ts';
import { marca } from '../marca.ts';
import { DIA, HORA, MINUTO } from '../tempo.ts';
import { clienteDe, enderecoConfere, ErroOauth, type Cliente, type ContextoDeClientes } from './clientes.ts';

export const ESCOPO = marca.chave;
const VIDA = { codigo: 5 * MINUTO, acesso: HORA, renovacao: 60 * DIA };
/** Se a resposta da renovação se perde na rede, o assistente tenta de novo com a ficha antiga. Um minuto cobre isso. */
const TOLERANCIA = MINUTO;

export const recursoDe = (base: URL) => `${base.origin}/mcp`;

export function metadadosDoServidor(base: URL) {
  const o = base.origin;
  return {
    issuer: o,
    authorization_endpoint: `${o}/oauth/autorizar`,
    token_endpoint: `${o}/oauth/token`,
    registration_endpoint: `${o}/oauth/registrar`,
    revocation_endpoint: `${o}/oauth/revogar`,
    service_documentation: `${o}/ajuda`,
    scopes_supported: [ESCOPO, 'offline_access'],
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    code_challenge_methods_supported: ['S256'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}

export function metadadosDoRecurso(base: URL) {
  return {
    resource: recursoDe(base),
    authorization_servers: [base.origin],
    scopes_supported: [ESCOPO],
    bearer_methods_supported: ['header'],
    resource_name: marca.nome,
    resource_documentation: `${base.origin}/ajuda`,
  };
}

export interface PedidoDeAcesso {
  cliente: Cliente;
  volta: string;
  desafio: string;
  estado: string | undefined;
}
export type Analise =
  | { tipo: 'ok'; pedido: PedidoDeAcesso }
  /** Endereço de volta confirmado: o erro volta para o assistente. */
  | { tipo: 'voltar'; url: string }
  /** Não dá para confiar no endereço de volta: o erro fica na tela. */
  | { tipo: 'mostrar'; mensagem: string };

const mesmoRecurso = (base: URL, pedido: string) => {
  const limpo = pedido.replace(/\/+$/, '').toLowerCase();
  return limpo === recursoDe(base).toLowerCase() || limpo === base.origin.toLowerCase();
};

export function voltarCom(base: URL, volta: string, dados: Record<string, string | undefined>): string {
  const u = new URL(volta);
  for (const [k, v] of Object.entries({ ...dados, iss: base.origin })) if (v !== undefined) u.searchParams.set(k, v);
  return u.href;
}

export async function analisar(ctx: ContextoDeClientes, base: URL, q: URLSearchParams): Promise<Analise> {
  const id = q.get('client_id');
  const volta = q.get('redirect_uri');
  if (!id) return { tipo: 'mostrar', mensagem: 'O pedido veio sem a identificação do aplicativo. Comece de novo pelo seu assistente.' };
  let cliente: Cliente;
  try {
    cliente = await clienteDe(ctx, id);
  } catch (e) {
    if (e instanceof ErroOauth) return { tipo: 'mostrar', mensagem: e.message };
    throw e;
  }
  const destino = volta ?? (cliente.enderecos.length === 1 ? cliente.enderecos[0]! : '');
  if (!enderecoConfere(cliente.enderecos, destino)) return { tipo: 'mostrar', mensagem: 'O endereço de volta não confere com o cadastro do aplicativo. Por segurança, parei aqui.' };
  const estado = q.get('state') ?? undefined;
  const erro = (error: string, error_description: string): Analise => ({ tipo: 'voltar', url: voltarCom(base, destino, { error, error_description, state: estado }) });
  if (q.get('response_type') !== 'code') return erro('unsupported_response_type', 'Use response_type=code.');
  const desafio = q.get('code_challenge') ?? '';
  if (!/^[\w-]{43}$/.test(desafio) || q.get('code_challenge_method') !== 'S256') return erro('invalid_request', 'PKCE com S256 é obrigatório.');
  if (q.getAll('resource').some((r) => !mesmoRecurso(base, r))) return erro('invalid_target', 'O recurso pedido não é deste servidor.');
  const desconhecidos = (q.get('scope') ?? '').split(' ').filter((s) => s && s !== ESCOPO && s !== 'offline_access');
  if (desconhecidos.length) return erro('invalid_scope', `Permissão desconhecida: ${desconhecidos.join(' ')}`);
  return { tipo: 'ok', pedido: { cliente, volta: destino, desafio, estado } };
}

/** A pessoa disse sim: guarda a concessão e devolve o endereço com o código. */
export function conceder(db: Banco, base: URL, usuarioId: number, p: PedidoDeAcesso, agora: Date): string {
  const codigo = novoCodigo('cod_');
  db.transacao(() => {
    const { id } = db.rodar(
      "insert into concessoes (usuario_id, tipo, cliente_id, nome, escopo, recurso, criada_em) values (?, 'oauth', ?, ?, ?, ?, ?)",
      usuarioId, p.cliente.id, p.cliente.nome, ESCOPO, recursoDe(base), agora,
    );
    db.rodar(
      'insert into oauth_codigos (codigo_hash, concessao_id, cliente_id, endereco, desafio, expira_em) values (?, ?, ?, ?, ?, ?)',
      resumo(codigo), id, p.cliente.id, p.volta, p.desafio, new Date(agora.getTime() + VIDA.codigo),
    );
  });
  return voltarCom(base, p.volta, { code: codigo, state: p.estado });
}

function emitir(db: Banco, concessaoId: number, agora: Date) {
  const acesso = novoCodigo('pma_');
  const renovacao = novoCodigo('pmr_');
  const guardar = (codigo: string, tipo: string, vida: number) =>
    db.rodar('insert into fichas (codigo_hash, concessao_id, tipo, criada_em, expira_em) values (?, ?, ?, ?, ?)', resumo(codigo), concessaoId, tipo, agora, new Date(agora.getTime() + vida));
  guardar(acesso, 'acesso', VIDA.acesso);
  guardar(renovacao, 'renovacao', VIDA.renovacao);
  return { access_token: acesso, token_type: 'Bearer', expires_in: VIDA.acesso / 1000, refresh_token: renovacao, scope: ESCOPO };
}

export const revogar = (db: Banco, concessaoId: number, agora: Date) =>
  db.transacao(() => {
    db.rodar('update concessoes set revogada_em = coalesce(revogada_em, ?) where id = ?', agora, concessaoId);
    db.rodar('delete from fichas where concessao_id = ?', concessaoId);
  });

async function autenticarCliente(ctx: ContextoDeClientes, dados: URLSearchParams, autorizacao: string | undefined): Promise<Cliente> {
  let id = dados.get('client_id') ?? '';
  let segredo = dados.get('client_secret');
  const basico = /^basic ([\w+/=]+)$/i.exec(autorizacao ?? '')?.[1];
  if (basico) {
    const [u = '', ...s] = Buffer.from(basico, 'base64').toString('utf8').split(':');
    const abrir = (v: string) => { try { return decodeURIComponent(v.replaceAll('+', ' ')); } catch { return v; } };
    id = abrir(u);
    segredo = abrir(s.join(':'));
  }
  if (!id) throw new ErroOauth('invalid_client', 'Falta client_id.', 401);
  const cliente = await clienteDe(ctx, id);
  if (cliente.metodo !== 'none' && !(segredo && cliente.segredoHash && iguais(resumo(segredo), cliente.segredoHash))) {
    throw new ErroOauth('invalid_client', 'O segredo do aplicativo não confere.', 401);
  }
  return cliente;
}

/** Troca código por ficha, ou ficha de renovação por ficha nova. */
export async function trocar(ctx: ContextoDeClientes, base: URL, dados: URLSearchParams, autorizacao?: string) {
  const { db } = ctx;
  const cliente = await autenticarCliente(ctx, dados, autorizacao);
  const agora = ctx.agora();
  if (dados.getAll('resource').some((r) => !mesmoRecurso(base, r))) throw new ErroOauth('invalid_target', 'O recurso pedido não é deste servidor.');
  const negar = (porque: string) => new ErroOauth('invalid_grant', porque);

  if (dados.get('grant_type') === 'authorization_code') {
    const hash = resumo(dados.get('code') ?? '');
    const c = db.um<{ concessao_id: number; cliente_id: string; endereco: string; desafio: string; expira_em: string; usado_em: string | null }>('select * from oauth_codigos where codigo_hash = ?', hash);
    if (!c || c.cliente_id !== cliente.id) throw negar('Código inválido.');
    if (c.usado_em) {
      // Código usado duas vezes é sinal de que alguém o copiou. Tudo que saiu dele é cancelado.
      revogar(db, c.concessao_id, agora);
      throw negar('Código já usado.');
    }
    if (c.expira_em <= agora.toISOString()) throw negar('Código vencido. Conecte de novo.');
    const volta = dados.get('redirect_uri');
    if (volta !== null && volta !== c.endereco) throw negar('O endereço de volta mudou no meio do caminho.');
    const prova = dados.get('code_verifier') ?? '';
    if (!/^[\w.~-]{43,128}$/.test(prova) || !iguais(createHash('sha256').update(prova).digest('base64url'), c.desafio)) throw negar('A prova PKCE não confere.');
    return db.transacao(() => {
      db.rodar('update oauth_codigos set usado_em = ? where codigo_hash = ?', agora, hash);
      return emitir(db, c.concessao_id, agora);
    });
  }

  if (dados.get('grant_type') === 'refresh_token') {
    const hash = resumo(dados.get('refresh_token') ?? '');
    const f = db.um<{ concessao_id: number; cliente_id: string; expira_em: string; trocada_em: string | null; revogada_em: string | null }>(
      "select f.*, c.cliente_id, c.revogada_em from fichas f join concessoes c on c.id = f.concessao_id where f.codigo_hash = ? and f.tipo = 'renovacao'", hash,
    );
    if (!f || f.cliente_id !== cliente.id || f.revogada_em) throw negar('Ficha de renovação inválida.');
    if (f.expira_em <= agora.toISOString()) throw negar('Ficha de renovação vencida. Conecte de novo.');
    if (f.trocada_em && agora.getTime() - Date.parse(f.trocada_em) > TOLERANCIA) {
      revogar(db, f.concessao_id, agora);
      throw negar('Ficha de renovação já usada.');
    }
    return db.transacao(() => {
      db.rodar('update fichas set trocada_em = coalesce(trocada_em, ?) where codigo_hash = ?', agora, hash);
      return emitir(db, f.concessao_id, agora);
    });
  }
  throw new ErroOauth('unsupported_grant_type', 'Use authorization_code ou refresh_token.');
}

export async function revogarFicha(ctx: ContextoDeClientes, dados: URLSearchParams, autorizacao?: string) {
  const cliente = await autenticarCliente(ctx, dados, autorizacao);
  const f = ctx.db.um<{ concessao_id: number; cliente_id: string | null }>(
    'select f.concessao_id, c.cliente_id from fichas f join concessoes c on c.id = f.concessao_id where f.codigo_hash = ?', resumo(dados.get('token') ?? ''),
  );
  if (f && f.cliente_id === cliente.id) revogar(ctx.db, f.concessao_id, ctx.agora());
}

/** Chave para programa que não faz login, como n8n ou script. Aparece uma vez só. */
export function criarChave(db: Banco, base: URL, usuarioId: number, nome: string, agora: Date): string {
  const chave = novoCodigo('pmk_');
  db.transacao(() => {
    const { id } = db.rodar("insert into concessoes (usuario_id, tipo, nome, escopo, recurso, criada_em) values (?, 'chave', ?, ?, ?, ?)", usuarioId, nome, ESCOPO, recursoDe(base), agora);
    db.rodar("insert into fichas (codigo_hash, concessao_id, tipo, criada_em) values (?, ?, 'chave', ?)", resumo(chave), id, agora);
  });
  return chave;
}

export interface Conexao {
  id: number;
  tipo: 'oauth' | 'chave';
  nome: string;
  site: string | null;
  criada_em: string;
  usada_em: string | null;
}
export const conexoesDe = (db: Banco, usuarioId: number) =>
  db.todos<Conexao>(
    `select c.id, c.tipo, c.nome, o.site, c.criada_em, c.usada_em from concessoes c left join oauth_clientes o on o.id = c.cliente_id
      where c.usuario_id = ? and c.revogada_em is null and exists (select 1 from fichas f where f.concessao_id = c.id) order by coalesce(c.usada_em, c.criada_em) desc`, usuarioId,
  );

/** Confere a ficha que veio no cabeçalho. Serve de verificador para o SDK do MCP. */
export function verificador(db: Banco, agora: () => Date) {
  return {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      const t = agora();
      const f = db.um<{ concessao_id: number; usuario_id: number; cliente_id: string | null; nome: string; escopo: string; recurso: string; expira_em: string | null; usada_em: string | null }>(
        `select f.concessao_id, f.expira_em, c.usuario_id, c.cliente_id, c.nome, c.escopo, c.recurso, c.usada_em from fichas f join concessoes c on c.id = f.concessao_id
          where f.codigo_hash = ? and f.tipo in ('acesso', 'chave') and c.revogada_em is null`, resumo(token),
      );
      if (!f || (f.expira_em && f.expira_em <= t.toISOString())) throw new OAuthError(OAuthErrorCode.InvalidToken, 'Ficha inválida ou vencida.');
      if (!f.usada_em || t.getTime() - Date.parse(f.usada_em) > MINUTO) db.rodar('update concessoes set usada_em = ? where id = ?', t, f.concessao_id);
      return {
        token,
        clientId: f.cliente_id ?? f.nome,
        scopes: f.escopo.split(' '),
        // O vencimento já foi conferido acima. O SDK compara com o relógio do computador, então vai o tempo que falta.
        expiresAt: Math.floor((Date.now() + (f.expira_em ? Date.parse(f.expira_em) - t.getTime() : HORA)) / 1000),
        resource: new URL(f.recurso),
        extra: { usuarioId: f.usuario_id, concessaoId: f.concessao_id },
      };
    },
  };
}
