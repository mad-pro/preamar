import { z } from 'zod';
import type { Banco } from '../banco/conexao.ts';
import { Aviso } from '../contas/usuarios.ts';
import type { Buscador } from '../rede.ts';
import { DIA } from '../tempo.ts';
import { cortar, textoPuro } from '../texto.ts';

/** Repositórios de IA de código aberto escolhidos por quem administra. Não saem de robô nem de número de estrelas. */
export const niveis = {
  a_fundo: { nome: 'Olhar a fundo', explica: 'Merece separar um tempo, ler o código ou testar.' },
  conhecer: { nome: 'Vale conhecer', explica: 'Bom saber que existe e para que serve.' },
} as const;
export type Nivel = keyof typeof niveis;
export const ehNivel = (v: unknown): v is Nivel => typeof v === 'string' && Object.hasOwn(niveis, v);

export interface Repositorio {
  id: number;
  nome: string;
  nivel: Nivel;
  por_que: string;
  descricao: string;
  linguagem: string | null;
  licenca: string | null;
  estrelas: number | null;
  topicos: string;
  enviado_em: string | null;
  arquivado: number;
  criado_em: string;
  conferido_em: string | null;
  problema: string | null;
  /** A ficha em português, escrita a partir do README. Vazia até ele ser lido. */
  o_que_e: string;
  para_quem: string;
  precisa: string;
  cuidado: string;
  apresentado_em: string | null;
}

const NOME = /^([a-z\d](?:[a-z\d-]{0,38}))\/([\w.-]{1,100})$/i;

/** Aceita o endereço copiado do navegador, o de clonar ou só "dono/projeto". */
export function lerEndereco(bruto: string): string | null {
  const limpo = bruto.trim().replace(/^git@github\.com:/i, '').replace(/^(?:git\+)?(?:https?:\/\/)?(?:www\.)?github\.com\//i, '');
  if (/^[a-z]+:|^\//i.test(limpo)) return null;
  const [dono, projeto] = limpo.split(/[/?#]/);
  const nome = `${dono}/${(projeto ?? '').replace(/\.git$/i, '')}`;
  return NOME.test(nome) && !/\/\.{1,2}$/.test(nome) ? nome : null;
}

const resposta = z.object({
  full_name: z.string().regex(NOME),
  description: z.string().nullish(),
  language: z.string().nullish(),
  license: z.object({ spdx_id: z.string().nullish() }).nullish(),
  stargazers_count: z.number().int().nonnegative(),
  topics: z.array(z.string()).default([]),
  pushed_at: z.iso.datetime().nullish(),
  archived: z.boolean().default(false),
});
type Dados = Pick<Repositorio, 'nome' | 'descricao' | 'linguagem' | 'licenca' | 'estrelas' | 'topicos' | 'enviado_em'> & { arquivado: boolean };

class ForaDoGithub extends Error {}

async function buscarDados(buscar: Buscador, nome: string): Promise<Dados> {
  const r = await buscar(`https://api.github.com/repos/${nome}`, { cabecalhos: { accept: 'application/vnd.github+json' }, limiteBytes: 1024 * 1024, prazoMs: 12_000 });
  if (r.status === 404 || r.status === 451) throw new ForaDoGithub();
  if (r.status !== 200) throw new Error(`O GitHub respondeu ${r.status}.`);
  const d = resposta.parse(JSON.parse(r.texto));
  return {
    nome: d.full_name, descricao: cortar(textoPuro(d.description ?? ''), 400), linguagem: d.language ?? null, licenca: d.license?.spdx_id ?? null, estrelas: d.stargazers_count,
    topicos: d.topics.slice(0, 8).join(', '), enviado_em: d.pushed_at ? new Date(d.pushed_at).toISOString() : null, arquivado: d.archived,
  };
}

export const listarRepositorios = (db: Banco) => db.todos<Repositorio>("select * from repositorios order by nivel <> 'a_fundo', criado_em desc, id desc");
const porNome = (db: Banco, nome: string) => db.um<Repositorio>('select * from repositorios where nome = ?', nome);

/** Inclui ou atualiza. Sem resposta do GitHub entra assim mesmo, e os dados chegam na próxima leitura. */
export async function guardarRepositorio({ db, buscar, agora }: { db: Banco; buscar: Buscador; agora: () => Date }, p: { endereco: string; porQue: string; nivel: Nivel; usuarioId: number }): Promise<{ repositorio: Repositorio; novo: boolean; semDados: boolean }> {
  const pedido = lerEndereco(p.endereco);
  if (!pedido) throw new Aviso('Use o endereço do GitHub, como https://github.com/dono/projeto.', 'endereco');
  const porQue = cortar(textoPuro(p.porQue), 600);
  if (porQue && porQue.length < 10) throw new Aviso('Conte em uma frase por que ele merece atenção, ou deixe vazio.', 'por_que');
  let dados: Dados | null = null;
  try {
    dados = await buscarDados(buscar, pedido);
  } catch (e) {
    if (e instanceof ForaDoGithub) throw new Aviso(`Não achei ${pedido} no GitHub. Confira o endereço, ou ele pode ser privado.`, 'endereco');
  }
  const nome = dados?.nome ?? pedido;
  const t = agora();
  return db.transacao(() => {
    const novo = !porNome(db, nome);
    db.rodar(
      `insert into repositorios (nome, nivel, por_que, criado_por, criado_em) values (?, ?, ?, ?, ?)
         on conflict (nome) do update set nivel = excluded.nivel, por_que = iif(excluded.por_que = '', por_que, excluded.por_que)`, nome, p.nivel, porQue, p.usuarioId, t,
    );
    const { id } = porNome(db, nome)!;
    if (dados) gravarDados(db, id, dados, t);
    return { repositorio: porNome(db, nome)!, novo, semDados: !dados };
  });
}

const gravarDados = (db: Banco, id: number, d: Dados, agora: Date) =>
  db.rodar('update repositorios set descricao = ?, linguagem = ?, licenca = ?, estrelas = ?, topicos = ?, enviado_em = ?, arquivado = ?, conferido_em = ?, problema = null where id = ?', d.descricao, d.linguagem, d.licenca, d.estrelas, d.topicos, d.enviado_em, d.arquivado, agora, id);

export function removerRepositorio(db: Banco, endereco: string): string | null {
  const nome = lerEndereco(endereco);
  const r = nome ? porNome(db, nome) : undefined;
  if (r) db.rodar('delete from repositorios where id = ?', r.id);
  return r?.nome ?? null;
}

/** Renova estrelas, licença e último envio uma vez por dia, aos poucos: sem chave, o GitHub aceita 60 pedidos por hora. */
export async function atualizarRepositorios({ db, buscar, agora }: { db: Banco; buscar: Buscador; agora: () => Date }, limite = 8): Promise<number> {
  const vencidos = db.todos<Repositorio>('select * from repositorios where conferido_em is null or conferido_em < ? order by conferido_em limit ?', new Date(agora().getTime() - DIA), limite);
  let certos = 0;
  for (const r of vencidos) {
    try {
      gravarDados(db, r.id, await buscarDados(buscar, r.nome), agora());
      certos++;
    } catch (e) {
      // Os dados antigos ficam. Só o que saiu do ar ganha aviso.
      db.rodar('update repositorios set conferido_em = ?, problema = ? where id = ?', agora(), e instanceof ForaDoGithub ? 'Não está mais no GitHub.' : r.problema, r.id);
    }
  }
  return certos;
}

const PARADO = 180 * DIA;
/** O que a pessoa precisa saber antes de usar. O GitHub só reconhece licença em arquivo próprio, e há projeto que a declara no texto. */
export function alertasDe(r: Repositorio, agora: Date): string[] {
  return [
    r.problema,
    r.conferido_em && !r.problema && !r.licenca ? 'O GitHub não achou a licença: confira no projeto antes de usar.' : null,
    r.licenca === 'NOASSERTION' ? 'Licença própria: leia antes de usar.' : null,
    r.arquivado ? 'Arquivado: não recebe mais mudança.' : null,
    !r.arquivado && r.enviado_em && agora.getTime() - Date.parse(r.enviado_em) > PARADO ? 'Parado há mais de seis meses.' : null,
  ].filter((x): x is string => Boolean(x));
}
export const licencaDe = (r: Repositorio) => (!r.licenca ? null : r.licenca === 'NOASSERTION' ? 'licença própria' : `licença ${r.licenca}`);
