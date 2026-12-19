import { z } from 'zod';
import type { Banco } from '../banco/conexao.ts';
import { DIA, HORA, MINUTO } from '../tempo.ts';
import { assinaturaDe, mudarPlano } from './assinaturas.ts';
import { conferirSenha, guardarSenha, novoCodigo, resumo } from './segredos.ts';

export interface Usuario {
  id: number;
  email: string;
  nome: string;
  papel: 'dono' | 'membro';
  interesses: string;
  ruido: string;
  criado_em: string;
  ultimas_lidas_em: string | null;
  conexao_conferida_em: string | null;
}
const CAMPOS = 'u.id, u.email, u.nome, u.papel, u.interesses, u.ruido, u.criado_em, u.ultimas_lidas_em, u.conexao_conferida_em';

/** Erro que a pessoa pode resolver. O texto vai para a tela. */
export class Aviso extends Error {
  campo: string | undefined;
  constructor(mensagem: string, campo?: string) {
    super(mensagem);
    this.campo = campo;
  }
}

export const campoEmail = z.string().trim().toLowerCase().max(254, 'E-mail longo demais.').pipe(z.email('Confira o e-mail. Exemplo: voce@exemplo.com.'));
export const campoNome = z.string().trim().min(2, 'Diga como quer ser chamado, com 2 letras ou mais.').max(80, 'Use até 80 letras no nome.');
export const campoSenha = z.string().min(10, 'A senha precisa ter 10 caracteres ou mais.').max(200, 'Use até 200 caracteres na senha.');

export function validar<T extends z.ZodType>(campo: string, esquema: T, valor: unknown): z.output<T> {
  const r = esquema.safeParse(typeof valor === 'string' ? valor : '');
  if (!r.success) throw new Aviso(r.error.issues[0]!.message, campo);
  return r.data;
}

const FACEIS = /^(?:(.)\1+|0?123456789\d*|senha\d*|password\d*|qwerty\w*|preamar\d*)$/i;
function senhaBoa(valor: unknown, email: string): string {
  const senha = validar('senha', campoSenha, valor);
  if (FACEIS.test(senha) || senha.toLowerCase() === email) throw new Aviso('Essa senha é fácil de adivinhar. Tente juntar três ou quatro palavras.', 'senha');
  return senha;
}

export const temUsuarios = (db: Banco) => Boolean(db.um('select 1 from usuarios limit 1'));

export interface Convite {
  id: number;
  email: string | null;
  expira_em: string;
  usado_em: string | null;
}
export const conviteValido = (db: Banco, codigo: string, agora: Date) =>
  db.um<Convite>('select id, email, expira_em, usado_em from convites where codigo_hash = ? and usado_em is null and expira_em > ?', resumo(codigo), agora);

export function criarConvite(db: Banco, donoId: number, email: string | null, agora: Date): string {
  const codigo = novoCodigo('', 24);
  db.rodar('insert into convites (codigo_hash, email, criado_por, criado_em, expira_em) values (?, ?, ?, ?, ?)', resumo(codigo), email, donoId, agora, new Date(agora.getTime() + 14 * DIA));
  return codigo;
}

/** Num endereço público, a conta que administra só nasce pelo link que aparece no log do servidor. */
export function conviteDeInstalacao(db: Banco, agora: Date): string | null {
  if (temUsuarios(db)) return null;
  db.rodar('delete from convites where criado_por is null and usado_em is null');
  const codigo = novoCodigo('', 24);
  db.rodar('insert into convites (codigo_hash, criado_em, expira_em) values (?, ?, ?)', resumo(codigo), agora, new Date(agora.getTime() + 14 * DIA));
  return codigo;
}

export interface NovoUsuario {
  nome: unknown;
  email: unknown;
  senha: unknown;
  convite?: string | undefined;
}

/** A primeira conta do sistema é a de quem instalou: vira dona e ganha o plano maior. */
export async function criarUsuario(db: Banco, dados: NovoUsuario, cadastro: 'aberto' | 'convite' | 'fechado', agora: Date, publico = false): Promise<Usuario> {
  const nome = validar('nome', campoNome, dados.nome);
  const email = validar('email', campoEmail, dados.email);
  const senha = senhaBoa(dados.senha, email);
  const hash = await guardarSenha(senha);
  return db.transacao(() => {
    const primeira = !temUsuarios(db);
    const convite = dados.convite ? conviteValido(db, dados.convite, agora) : undefined;
    if (primeira && publico && !convite) throw new Aviso('A primeira conta é criada pelo link que está no log do servidor.');
    if (!primeira && cadastro !== 'aberto' && !convite) throw new Aviso(dados.convite ? 'Esse convite já foi usado ou venceu. Peça outro.' : 'O cadastro está aberto só para quem tem convite.');
    if (convite?.email && convite.email.toLowerCase() !== email) throw new Aviso('Este convite é para outro e-mail.', 'email');
    if (db.um('select 1 from usuarios where email = ?', email)) throw new Aviso('Já existe conta com esse e-mail. Entre ou recupere a senha.', 'email');
    const { id } = db.rodar('insert into usuarios (email, nome, senha_hash, papel, criado_em) values (?, ?, ?, ?, ?)', email, nome, hash, primeira ? 'dono' : 'membro', agora);
    if (convite) db.rodar('update convites set usado_em = ?, usado_por = ? where id = ?', agora, id, convite.id);
    if (primeira) mudarPlano(db, id, 'altomar', 'cortesia', agora);
    else assinaturaDe(db, id, agora);
    return usuarioPorId(db, id)!;
  });
}

export const usuarioPorId = (db: Banco, id: number) => db.um<Usuario>(`select ${CAMPOS} from usuarios u where u.id = ?`, id);

export async function autenticar(db: Banco, email: unknown, senha: unknown): Promise<Usuario | null> {
  const limpo = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const u = db.um<{ id: number; senha_hash: string }>('select id, senha_hash from usuarios where email = ?', limpo);
  const ok = await conferirSenha(typeof senha === 'string' ? senha.slice(0, 200) : '', u?.senha_hash);
  return ok && u ? usuarioPorId(db, u.id)! : null;
}

const DURACAO_DA_SESSAO = 30 * DIA;

export function abrirSessao(db: Banco, usuarioId: number, agente: string, agora: Date): { codigo: string; expira: Date } {
  const codigo = novoCodigo();
  const expira = new Date(agora.getTime() + DURACAO_DA_SESSAO);
  db.rodar('insert into sessoes (codigo_hash, usuario_id, agente, criada_em, vista_em, expira_em) values (?, ?, ?, ?, ?, ?)', resumo(codigo), usuarioId, agente.slice(0, 300), agora, agora, expira);
  return { codigo, expira };
}

export function usuarioDaSessao(db: Banco, codigo: string, agora: Date): { usuario: Usuario; sessao: string } | null {
  const hash = resumo(codigo);
  const u = db.um<Usuario & { vista_em: string }>(`select ${CAMPOS}, s.vista_em from sessoes s join usuarios u on u.id = s.usuario_id where s.codigo_hash = ? and s.expira_em > ?`, hash, agora);
  if (!u) return null;
  const { vista_em, ...usuario } = u;
  // Grava no máximo uma vez por hora: cada página aberta não vira escrita no banco.
  if (agora.getTime() - Date.parse(vista_em) > HORA) db.rodar('update sessoes set vista_em = ?, expira_em = ? where codigo_hash = ?', agora, new Date(agora.getTime() + DURACAO_DA_SESSAO), hash);
  return { usuario, sessao: hash };
}

export const fecharSessao = (db: Banco, hash: string) => db.rodar('delete from sessoes where codigo_hash = ?', hash);

export function pedirRedefinicao(db: Banco, email: string, agora: Date): { usuario: Usuario; codigo: string } | null {
  const u = db.um<Usuario>(`select ${CAMPOS} from usuarios u where u.email = ?`, email);
  if (!u) return null;
  const codigo = novoCodigo();
  db.rodar('delete from redefinicoes where usuario_id = ?', u.id);
  db.rodar('insert into redefinicoes (codigo_hash, usuario_id, criada_em, expira_em) values (?, ?, ?, ?)', resumo(codigo), u.id, agora, new Date(agora.getTime() + 60 * MINUTO));
  return { usuario: u, codigo };
}

export const redefinicaoValida = (db: Banco, codigo: string, agora: Date) =>
  db.um<{ usuario_id: number }>('select usuario_id from redefinicoes where codigo_hash = ? and usada_em is null and expira_em > ?', resumo(codigo), agora);

/** Trocar a senha derruba as outras sessões. As conexões de assistente continuam, e dá para revogar em Conexões. */
export async function trocarSenha(db: Banco, usuarioId: number, nova: unknown, agora: Date, manter?: string) {
  const u = usuarioPorId(db, usuarioId);
  if (!u) throw new Aviso('Conta não encontrada.');
  const hash = await guardarSenha(senhaBoa(nova, u.email));
  db.transacao(() => {
    db.rodar('update usuarios set senha_hash = ? where id = ?', hash, usuarioId);
    db.rodar('delete from sessoes where usuario_id = ? and codigo_hash is not ?', usuarioId, manter ?? null);
    db.rodar('update redefinicoes set usada_em = ? where usuario_id = ? and usada_em is null', agora, usuarioId);
  });
}

export async function senhaConfere(db: Banco, usuarioId: number, senha: unknown): Promise<boolean> {
  const u = db.um<{ senha_hash: string }>('select senha_hash from usuarios where id = ?', usuarioId);
  return conferirSenha(typeof senha === 'string' ? senha.slice(0, 200) : '', u?.senha_hash);
}

/** Apaga a conta e tudo que é dela: sessões, consultas, notas, anotações, salvas, fontes, vigias, conexões e mensagens. */
export function excluirConta(db: Banco, usuarioId: number) {
  db.transacao(() => {
    const u = usuarioPorId(db, usuarioId);
    if (u?.papel === 'dono' && db.um<{ n: number }>("select count(*) n from usuarios where papel = 'dono'")!.n === 1 && db.um<{ n: number }>('select count(*) n from usuarios')!.n > 1) {
      throw new Aviso('Você é a única pessoa que administra o sistema. Passe a administração para alguém antes de excluir a conta.');
    }
    db.rodar('delete from busca where rowid in (select id from historias where usuario_id = ?)', usuarioId);
    db.rodar('delete from emails where para = ?', u?.email);
    db.rodar('delete from usuarios where id = ?', usuarioId);
  });
}

/** Cópia dos dados da pessoa, para ela levar. */
export function exportarConta(db: Banco, usuarioId: number) {
  const t = <T = Record<string, unknown>>(sql: string) => db.todos<T>(sql, usuarioId);
  return {
    conta: usuarioPorId(db, usuarioId),
    assinatura: t('select plano, ciclo_inicio, ciclo_fim, cancela_no_fim, provedor from assinaturas where usuario_id = ?')[0] ?? null,
    consultas: t('select codigo, canal, pergunta, de, ate, cobertura, creditos, criada_em from consultas where usuario_id = ? order by id'),
    avaliacoes: t('select coalesce(h.sintese_titulo, h.traducao_titulo, h.titulo) titulo, a.estrelas, a.pesou, a.comentario, a.canal, a.criada_em, a.mudada_em from avaliacoes a join historias h on h.id = a.historia_id where a.usuario_id = ? order by a.criada_em'),
    preferencias: t('select texto, mais, menos, origem, criada_em from preferencias where usuario_id = ? order by id'),
    abertas: t('select coalesce(h.sintese_titulo, h.traducao_titulo, h.titulo) titulo, a.aberta_em from aberturas a join historias h on h.id = a.historia_id where a.usuario_id = ? order by a.aberta_em'),
    salvas: t('select coalesce(h.sintese_titulo, h.traducao_titulo, h.titulo) titulo, s.criada_em, s.lida_em from salvas s join historias h on h.id = s.historia_id where s.usuario_id = ? order by s.criada_em'),
    fontes: t('select nome, url, ativa, criada_em from fontes where usuario_id = ? order by id'),
    vigias: t('select nome, termos, ativa, criada_em from vigias where usuario_id = ? order by id'),
    conexoes: t('select tipo, nome, criada_em, usada_em, revogada_em from concessoes where usuario_id = ? order by id'),
    mensagens: t('select canal, assunto, texto, criada_em, resposta, respondida_em from mensagens where usuario_id = ? order by id'),
  };
}
