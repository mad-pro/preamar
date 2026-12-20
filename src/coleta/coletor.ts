import type { Banco } from '../banco/conexao.ts';
import { ehSobreIa } from '../historias/assuntos.ts';
import { ErroDeRede, type Buscador } from '../rede.ts';
import { DIA, HORA, MINUTO } from '../tempo.ts';
import { catalogo } from './catalogo.ts';
import { enderecoCanonico } from './endereco.ts';
import { lerAgregado, lerArtigos, lerFeed, lerHackerNews, type ItemLido } from './leitor.ts';

export interface Fonte {
  id: number;
  chave: string | null;
  usuario_id: number | null;
  nome: string;
  url: string;
  site: string;
  tipo: 'feed' | 'lancamentos' | 'hn' | 'artigos' | 'agregado';
  nivel: 'oficial' | 'pesquisa' | 'imprensa' | 'comunidade';
  peso: number;
  idioma: string;
  so_ia: number;
  prefixo: string | null;
  categoria: string | null;
  ativa: number;
  motivo: string | null;
  cada_horas: number;
  etag: string | null;
  modificado: string | null;
  tentada_em: string | null;
  lida_em: string | null;
  erro: string | null;
  falhas: number;
  proxima_em: string | null;
}
export interface ContextoColeta {
  db: Banco;
  buscar: Buscador;
  agora: () => Date;
}

const MAXIMO_POR_LEITURA = 60;
/** Podcast antigo traz centenas de episódios no mesmo arquivo. */
const LIMITE_DE_BYTES = 12 * 1024 * 1024;
const IDADE_MAXIMA = 21 * DIA;
const ACEITA = 'application/atom+xml, application/rss+xml, application/feed+json, application/xml;q=0.9, application/json;q=0.9, text/xml;q=0.8, */*;q=0.1';

/** Deixa as fontes gerais iguais ao catálogo. Quem foi desligada no painel continua desligada. */
export function semearFontes(db: Banco, agora: Date) {
  db.transacao(() => {
    for (const f of catalogo) {
      db.rodar(
        `insert into fontes (chave, nome, url, site, tipo, nivel, peso, idioma, so_ia, prefixo, categoria, cada_horas, ativa, motivo, criada_em)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         on conflict (chave) do update set nome = excluded.nome, site = excluded.site, tipo = excluded.tipo, nivel = excluded.nivel,
           peso = excluded.peso, idioma = excluded.idioma, so_ia = excluded.so_ia, prefixo = excluded.prefixo, categoria = excluded.categoria, cada_horas = excluded.cada_horas, motivo = excluded.motivo,
           etag = iif(fontes.url = excluded.url, fontes.etag, null), modificado = iif(fontes.url = excluded.url, fontes.modificado, null), url = excluded.url`,
        f.chave, f.nome, f.url, f.site, f.tipo, f.nivel, f.peso, f.idioma ?? 'en', f.soIa ?? false, f.prefixo, f.categoria, f.cadaHoras ?? 0, !f.desligada, f.desligada, agora,
      );
    }
    const chaves = JSON.stringify(catalogo.map((f) => f.chave));
    db.rodar('update fontes set ativa = 0 where chave is not null and chave not in (select value from json_each(?))', chaves);
  });
}

export interface LeituraDeFonte {
  fonte: string;
  situacao: 'ok' | 'sem-novidade' | 'erro';
  novas: number;
  erro?: string;
}

const PREVIA = /(?:^|[\s.\-_\d])(?:alpha|beta|rc|nightly|preview|canary|dev|exp(?:erimental)?|pre)(?:[\s.\-_\d]|$)/i;

/** "v2.1.353" sozinho não diz nada. Lançamento leva o nome do projeto e versão de teste fica de fora. */
export function tituloDeLancamento(bruto: string, prefixo: string): string | null {
  if (PREVIA.test(bruto)) return null;
  const limpo = bruto.replace(/^(?:release\s+)?(?:[\w-]+@|rust-)?v?(?=\d)/i, '').trim();
  if (!/\d/.test(limpo)) return null;
  return limpo.toLowerCase().startsWith(prefixo.toLowerCase()) ? limpo : `${prefixo} ${limpo}`;
}

export function interpretar(fonte: Pick<Fonte, 'tipo' | 'url' | 'prefixo' | 'so_ia'>, corpo: string): ItemLido[] {
  const itens = fonte.tipo === 'hn' ? lerHackerNews(corpo) : fonte.tipo === 'artigos' ? lerArtigos(corpo) : fonte.tipo === 'agregado' ? lerAgregado(corpo, fonte.url) : lerFeed(corpo, fonte.url).itens;
  if (fonte.tipo === 'lancamentos') {
    return itens.flatMap((i) => {
      const titulo = tituloDeLancamento(i.titulo, fonte.prefixo ?? '');
      return titulo ? [{ ...i, titulo }] : [];
    });
  }
  return fonte.so_ia ? itens.filter((i) => ehSobreIa(i.titulo, i.trecho)) : itens;
}

export async function lerFonte({ db, buscar, agora }: ContextoColeta, fonte: Fonte): Promise<LeituraDeFonte> {
  const inicio = agora();
  // Um minuto de folga para o relógio da coleta não pular uma volta inteira.
  const proxima = fonte.cada_horas ? new Date(inicio.getTime() + fonte.cada_horas * HORA - MINUTO) : null;
  try {
    const pedir = () =>
      buscar(fonte.url, {
        limiteBytes: LIMITE_DE_BYTES,
        cabecalhos: {
          accept: ACEITA,
          ...(fonte.etag ? { 'if-none-match': fonte.etag } : {}),
          ...(fonte.modificado ? { 'if-modified-since': fonte.modificado } : {}),
        },
      });
    // Falha de conexão costuma ser passageira: vale uma segunda tentativa na hora.
    const r = await pedir().catch((e) => {
      if (e instanceof ErroDeRede && e.codigo === 'conexao') return pedir();
      throw e;
    });
    if (r.status === 304) {
      db.rodar('update fontes set tentada_em = ?, lida_em = ?, erro = null, falhas = 0, proxima_em = ? where id = ?', inicio, inicio, proxima, fonte.id);
      return { fonte: fonte.nome, situacao: 'sem-novidade', novas: 0 };
    }
    if (r.status !== 200) {
      const espera = Number(r.cabecalhos['retry-after']);
      throw new ErroDaFonte(`O site respondeu ${r.status}.`, Number.isFinite(espera) ? espera * 1000 : undefined);
    }
    const novas = guardar(db, fonte, interpretar(fonte, r.texto), inicio);
    db.rodar(
      'update fontes set tentada_em = ?, lida_em = ?, erro = null, falhas = 0, proxima_em = ?, etag = ?, modificado = ? where id = ?',
      inicio, inicio, proxima, r.cabecalhos['etag'], r.cabecalhos['last-modified'], fonte.id,
    );
    return { fonte: fonte.nome, situacao: novas ? 'ok' : 'sem-novidade', novas };
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    const pausa = Math.max(e instanceof ErroDaFonte ? (e.espera ?? 0) : 0, Math.min(30 * MINUTO * 2 ** fonte.falhas, DIA));
    db.rodar(
      'update fontes set tentada_em = ?, erro = ?, falhas = falhas + 1, proxima_em = ? where id = ?',
      inicio, erro.slice(0, 300), new Date(inicio.getTime() + Math.min(pausa, 2 * DIA)), fonte.id,
    );
    return { fonte: fonte.nome, situacao: 'erro', novas: 0, erro };
  }
}

class ErroDaFonte extends Error {
  espera: number | undefined;
  constructor(mensagem: string, espera?: number) {
    super(mensagem);
    this.espera = espera;
  }
}

function guardar(db: Banco, fonte: Fonte, itens: ItemLido[], agora: Date): number {
  const limite = agora.getTime() - IDADE_MAXIMA;
  // Feed sem data: na primeira leitura não há como saber o que é novo, então tudo conta como já visto.
  const primeiraLeitura = !fonte.lida_em;
  const recentes = itens
    // Data de amanhã em diante é erro de quem publicou: vale como se não houvesse data.
    .map((i) => (i.publicadaEm && i.publicadaEm.getTime() > agora.getTime() + DIA ? { ...i, publicadaEm: null } : i))
    // Meia-noite em ponto de Londres é data sem hora, e aqui ainda seria o dia anterior. O meio do dia mantém a data certa.
    .map((i) => {
      const soDia = i.publicadaEm !== null && i.publicadaEm.getTime() % DIA === 0;
      return { ...i, soDia, publicadaEm: soDia ? new Date(i.publicadaEm!.getTime() + 15 * HORA) : i.publicadaEm };
    })
    .map((i) => ({ ...i, semData: !i.publicadaEm, quando: new Date(Math.min(i.publicadaEm?.getTime() ?? agora.getTime(), agora.getTime())) }))
    .filter((i) => i.quando.getTime() >= limite)
    .sort((a, b) => b.quando.getTime() - a.quando.getTime())
    .slice(0, MAXIMO_POR_LEITURA);
  let novas = 0;
  db.transacao(() => {
    for (const i of recentes) {
      const canonica = enderecoCanonico(i.url)!;
      const antiga = db.um<{ id: number }>('select id from publicacoes where fonte_id = ? and (guid = ? or url_canonica = ?)', fonte.id, i.guid, canonica);
      if (antiga) {
        if (i.pontos !== undefined) db.rodar('update publicacoes set pontos = ? where id = ?', i.pontos, antiga.id);
        if (i.imagem) db.rodar('update publicacoes set imagem = ? where id = ? and imagem is null', i.imagem, antiga.id);
        continue;
      }
      const ignorada = i.semData && primeiraLeitura;
      db.rodar(
        `insert into publicacoes (fonte_id, guid, url, url_canonica, titulo, trecho, autor, publicada_em, coletada_em, pontos, discussao, ligacoes, data_estimada, ignorada, imagem)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        fonte.id, i.guid, i.url, canonica, i.titulo, i.trecho, i.autor, i.quando, agora, i.pontos, i.discussao, JSON.stringify(i.ligacoes), i.semData ? 1 : i.soDia ? 2 : 0, ignorada, i.imagem ?? null,
      );
      if (!ignorada) novas++;
    }
  });
  return novas;
}

export interface FiltroDeColeta {
  /** Ignora a espera das fontes que falharam. */
  forcar?: boolean;
  /** Só estas. Vazio lê todas as que estão na hora. */
  fontes?: readonly number[];
}

export async function lerFontes(ctx: ContextoColeta, { forcar = false, fontes }: FiltroDeColeta = {}): Promise<LeituraDeFonte[]> {
  const fila = ctx.db
    .todos<Fonte>('select * from fontes where ativa = 1 order by coalesce(tentada_em, \'\'), id')
    .filter((f) => (fontes ? fontes.includes(f.id) : forcar || !f.proxima_em || f.proxima_em <= ctx.agora().toISOString()));
  const feitas: LeituraDeFonte[] = [];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let f = fila.shift(); f; f = fila.shift()) feitas.push(await lerFonte(ctx, f));
    }),
  );
  return feitas;
}

/** Publicação antiga sem história viva não serve mais para nada. */
export function limparAntigas(db: Banco, agora: Date) {
  db.rodar('delete from execucoes where inicio < ?', new Date(agora.getTime() - 60 * DIA));
  db.rodar('delete from sessoes where expira_em < ?', agora);
  db.rodar('delete from redefinicoes where expira_em < ?', new Date(agora.getTime() - DIA));
  db.rodar('delete from oauth_codigos where expira_em < ?', new Date(agora.getTime() - HORA));
  db.rodar("delete from fichas where tipo <> 'chave' and expira_em < ?", new Date(agora.getTime() - DIA));
  // Pergunta sem cobertura fica 30 dias para melhorar a busca e depois some o texto. O registro de saldo continua.
  db.rodar("update consultas set pergunta = '', resultados = '[]' where pergunta <> '' and criada_em < ?", new Date(agora.getTime() - 30 * DIA));
}

