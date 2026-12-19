import { z } from 'zod';
import type { Banco } from '../banco/conexao.ts';
import { novoCodigo, resumo } from '../contas/segredos.ts';
import type { Buscador } from '../rede.ts';
import { DIA, MINUTO } from '../tempo.ts';
import { cortar, textoPuro } from '../texto.ts';

export type Metodo = 'none' | 'client_secret_post' | 'client_secret_basic';
export interface Cliente {
  id: string;
  nome: string;
  site: string | null;
  enderecos: string[];
  metodo: Metodo;
  segredoHash: string | null;
  origem: 'documento' | 'registro';
}

export class ErroOauth extends Error {
  codigo: string;
  status: number;
  constructor(codigo: string, descricao: string, status = 400) {
    super(descricao);
    this.codigo = codigo;
    this.status = status;
  }
}

const LOCAIS = new Set(['localhost', '127.0.0.1', '[::1]']);
// Programas de computador que voltam por um endereço próprio. Só os conhecidos: um esquema qualquer poderia ser de outro programa.
const ESQUEMAS_DE_APP = new Set(['cursor:', 'vscode:', 'vscode-insiders:', 'windsurf:']);

export function enderecoDeVoltaValido(bruto: string): boolean {
  let u: URL;
  try {
    u = new URL(bruto);
  } catch {
    return false;
  }
  if (u.hash || u.username || u.password || bruto.length > 2000) return false;
  return u.protocol === 'https:' || (u.protocol === 'http:' && LOCAIS.has(u.hostname)) || ESQUEMAS_DE_APP.has(u.protocol);
}

/** Comparação exata. A exceção é a volta para o próprio computador, em que a porta muda a cada vez (RFC 8252). */
export function enderecoConfere(registrados: readonly string[], pedido: string): boolean {
  if (!enderecoDeVoltaValido(pedido)) return false;
  if (registrados.includes(pedido)) return true;
  const p = new URL(pedido);
  if (p.protocol !== 'http:') return false;
  return registrados.some((r) => {
    if (!URL.canParse(r)) return false;
    const u = new URL(r);
    return u.protocol === 'http:' && LOCAIS.has(u.hostname) && u.hostname === p.hostname && u.pathname === p.pathname && u.search === p.search;
  });
}

const nomeLimpo = (nome: unknown, reserva: string) => cortar(textoPuro(typeof nome === 'string' ? nome : ''), 80) || reserva;
const enderecos = z.array(z.string()).min(1).max(20);

interface Linha {
  id: string;
  nome: string;
  site: string | null;
  enderecos: string;
  metodo: Metodo;
  segredo_hash: string | null;
  origem: 'documento' | 'registro';
  valido_ate: string | null;
}
const montar = (l: Linha): Cliente => ({ id: l.id, nome: l.nome, site: l.site, enderecos: JSON.parse(l.enderecos) as string[], metodo: l.metodo, segredoHash: l.segredo_hash, origem: l.origem });

export interface ContextoDeClientes {
  db: Banco;
  buscar: Buscador;
  agora: () => Date;
}

export async function clienteDe(ctx: ContextoDeClientes, id: string): Promise<Cliente> {
  const linha = ctx.db.um<Linha>('select * from oauth_clientes where id = ?', id);
  if (linha && (linha.origem === 'registro' || (linha.valido_ate ?? '') > ctx.agora().toISOString())) return montar(linha);
  if (!id.startsWith('https://')) throw new ErroOauth('invalid_client', 'Este aplicativo não está registrado.', 401);
  return lerDocumento(ctx, id);
}

/** O cliente se identifica por um endereço público com os dados dele (Client ID Metadata Document). */
async function lerDocumento({ db, buscar, agora }: ContextoDeClientes, id: string): Promise<Cliente> {
  const recusar = (porque: string) => new ErroOauth('invalid_client', `Não consegui confirmar quem é este aplicativo. ${porque}`, 401);
  const u = URL.canParse(id) ? new URL(id) : null;
  if (!u || u.href !== id || u.pathname === '/' || u.hash || id.length > 500) throw recusar('O endereço de identificação é inválido.');
  let r;
  try {
    r = await buscar(id, { cabecalhos: { accept: 'application/json' }, limiteBytes: 64 * 1024, prazoMs: 6_000, redirecionamentos: 0 });
  } catch {
    throw recusar('O site dele não respondeu.');
  }
  if (r.status !== 200) throw recusar(`O site dele respondeu ${r.status}.`);
  let doc: Record<string, unknown>;
  try {
    doc = z.record(z.string(), z.unknown()).parse(JSON.parse(r.texto));
  } catch {
    throw recusar('O documento dele não é válido.');
  }
  const voltas = enderecos.safeParse(doc['redirect_uris']);
  if (doc['client_id'] !== id) throw recusar('O documento é de outro aplicativo.');
  if (!voltas.success || !voltas.data.some(enderecoDeVoltaValido)) throw recusar('Faltam os endereços de volta.');
  const maxAge = Number(/max-age=(\d+)/.exec(r.cabecalhos['cache-control'] ?? '')?.[1] ?? 3600) * 1000;
  const validade = new Date(agora().getTime() + Math.min(Math.max(maxAge, 5 * MINUTO), DIA));
  db.rodar(
    `insert into oauth_clientes (id, origem, nome, site, enderecos, metodo, criado_em, valido_ate) values (?, 'documento', ?, ?, ?, 'none', ?, ?)
     on conflict (id) do update set nome = excluded.nome, site = excluded.site, enderecos = excluded.enderecos, valido_ate = excluded.valido_ate`,
    id, nomeLimpo(doc['client_name'], u.hostname), u.hostname, JSON.stringify(voltas.data.filter(enderecoDeVoltaValido)), agora(), validade,
  );
  return montar(db.um<Linha>('select * from oauth_clientes where id = ?', id)!);
}

const pedidoDeRegistro = z.object({
  redirect_uris: enderecos,
  client_name: z.string().optional(),
  client_uri: z.string().optional(),
  token_endpoint_auth_method: z.string().optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
});

/** Registro dinâmico (RFC 7591), para clientes que ainda não usam documento público. */
export function registrar({ db, agora }: Pick<ContextoDeClientes, 'db' | 'agora'>, corpo: unknown) {
  const r = pedidoDeRegistro.safeParse(corpo);
  if (!r.success) throw new ErroOauth('invalid_client_metadata', 'Envie redirect_uris com pelo menos um endereço.');
  const p = r.data;
  if (!p.redirect_uris.every(enderecoDeVoltaValido)) throw new ErroOauth('invalid_redirect_uri', 'Use endereços https, ou http no próprio computador.');
  if (p.grant_types && !p.grant_types.includes('authorization_code')) throw new ErroOauth('invalid_client_metadata', 'Só o fluxo authorization_code é aceito.');
  const pedido = p.token_endpoint_auth_method ?? 'client_secret_basic';
  if (!['none', 'client_secret_post', 'client_secret_basic'].includes(pedido)) throw new ErroOauth('invalid_client_metadata', 'Método de autenticação não aceito.');
  const metodo = pedido as Metodo;
  const id = novoCodigo('cli_', 16);
  const segredo = metodo === 'none' ? null : novoCodigo('seg_');
  const site = p.client_uri && URL.canParse(p.client_uri) ? new URL(p.client_uri).hostname || null : null;
  const nome = nomeLimpo(p.client_name, 'Aplicativo sem nome');
  db.rodar(
    "insert into oauth_clientes (id, origem, nome, site, enderecos, metodo, segredo_hash, criado_em) values (?, 'registro', ?, ?, ?, ?, ?, ?)",
    id, nome, site, JSON.stringify(p.redirect_uris), metodo, segredo && resumo(segredo), agora(),
  );
  return {
    client_id: id,
    client_id_issued_at: Math.floor(agora().getTime() / 1000),
    client_name: nome,
    redirect_uris: p.redirect_uris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: metodo,
    ...(segredo ? { client_secret: segredo, client_secret_expires_at: 0 } : {}),
  };
}

/** Registro que ninguém usou em um dia é lixo: alguns assistentes registram de novo a cada tentativa. */
export function limparClientes(db: Banco, agora: Date) {
  db.rodar('delete from oauth_clientes where criado_em < ? and id not in (select cliente_id from concessoes where cliente_id is not null)', new Date(agora.getTime() - DIA));
}
