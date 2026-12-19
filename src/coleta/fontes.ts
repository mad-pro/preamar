import type { Banco } from '../banco/conexao.ts';
import { saldoDe } from '../contas/assinaturas.ts';
import { Aviso, type Usuario } from '../contas/usuarios.ts';
import { ErroDeRede, type Buscador } from '../rede.ts';
import { cortar, textoPuro } from '../texto.ts';
import type { Nivel } from './catalogo.ts';
import type { Fonte } from './coletor.ts';
import { descobrirFonte } from './descobrir.ts';

/** Como a fonte entra para todo mundo. Só quem administra escolhe. */
export interface FonteGeral {
  nivel: Nivel;
  /** Deixa passar só o que é de IA. Para site que fala de outros assuntos. */
  soIa: boolean;
}
export interface PedidoDeFonte {
  endereco: string;
  usuario: Usuario;
  nome?: string | undefined;
  geral?: FonteGeral | undefined;
}

const PESO_GERAL = 2;

/** Acha o feed e guarda. A mesma regra vale para a página e para o assistente. Erro que a pessoa resolve sai como Aviso. */
export async function somarFonte({ db, buscar, agora }: { db: Banco; buscar: Buscador; agora: () => Date }, { endereco, usuario, nome, geral }: PedidoDeFonte): Promise<Fonte> {
  const bruto = endereco.trim().slice(0, 500);
  if (!bruto) throw new Aviso('Cole o endereço do site.');
  if (geral && usuario.papel !== 'dono') throw new Aviso('Só quem administra soma fonte para todo mundo.');
  const conferirVaga = () => {
    if (geral) return;
    const { fontes } = saldoDe(db, usuario.id, agora()).plano;
    if (!fontes) throw new Aviso('Seu plano não permite somar fontes.');
    if (db.um<{ n: number }>('select count(*) n from fontes where usuario_id = ? and ativa = 1', usuario.id)!.n >= fontes) throw new Aviso('Seu plano não tem mais vagas de fonte.');
  };
  conferirVaga();
  let achada;
  try {
    achada = await descobrirFonte(buscar, bruto);
  } catch (e) {
    if (e instanceof ErroDeRede) throw new Aviso(e.message);
    throw e;
  }
  // O endereço foi buscado na rede no meio do caminho: vaga e repetição são conferidas na hora de gravar.
  return db.transacao(() => {
    conferirVaga();
    const igual = db.um<Fonte>('select * from fontes where url = ? and (usuario_id = ? or usuario_id is null) order by usuario_id is null desc', achada.url, usuario.id);
    if (igual?.usuario_id === null && igual.ativa) throw new Aviso(`${igual.nome} já é lida para todo mundo.`);
    if (igual?.usuario_id === null && geral) throw new Aviso(`${igual.nome} já está na lista geral, mas desligada. Ligue de novo no painel, em Fontes.`);
    if (igual && igual.usuario_id !== null) throw new Aviso(geral ? `${igual.nome} já está nas suas fontes. Remova de lá antes, para a notícia não chegar em dobro.` : 'Essa fonte já está na sua lista.');
    const titulo = cortar(textoPuro(nome ?? ''), 60) || achada.nome;
    const { id } = db.rodar(
      'insert into fontes (usuario_id, nome, url, site, tipo, nivel, peso, idioma, so_ia, prefixo, criada_em) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      geral ? null : usuario.id, titulo, achada.url, achada.site, achada.tipo, geral?.nivel ?? 'imprensa', geral ? PESO_GERAL : 3, achada.idioma, geral?.soIa ?? false, achada.prefixo, agora(),
    );
    return db.um<Fonte>('select * from fontes where id = ?', id)!;
  });
}

/** As fontes da pessoa. Para quem administra, também as gerais que entraram à mão, fora do catálogo. */
export const fontesDe = (db: Banco, usuario: Usuario) =>
  db.todos<Fonte & { n: number }>(
    'select f.*, (select count(*) from publicacoes where fonte_id = f.id and ignorada = 0) n from fontes f where usuario_id = ? or (? and usuario_id is null and chave is null) order by usuario_id is null, nome collate nocase', usuario.id, usuario.papel === 'dono',
  );

/** A fonte própria some com o que trouxe. A geral só é desligada: as notícias dela já estão em edições e linhas do tempo. */
export function removerFonte(db: Banco, usuario: Usuario, id: number): { nome: string; desligada: boolean } | null {
  const f = fontesDe(db, usuario).find((x) => x.id === id);
  if (!f) return null;
  if (f.usuario_id === null) {
    db.rodar('update fontes set ativa = 0 where id = ?', id);
    return { nome: f.nome, desligada: true };
  }
  db.transacao(() => {
    db.rodar('delete from fontes where id = ?', id);
    const orfas = 'select id from historias h where usuario_id = ? and not exists (select 1 from publicacoes p where p.historia_id = h.id)';
    db.rodar(`delete from busca where rowid in (${orfas})`, usuario.id);
    db.rodar(`delete from historias where id in (${orfas})`, usuario.id);
  });
  return { nome: f.nome, desligada: false };
}
