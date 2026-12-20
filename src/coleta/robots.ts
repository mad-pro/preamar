import type { Banco } from '../banco/conexao.ts';
import type { Buscador } from '../rede.ts';
import { DIA, HORA } from '../tempo.ts';

/**
 * O que o robots.txt de um site permite ao nosso leitor, pelas regras do RFC 9309: vale o grupo com o nosso nome ou,
 * sem ele, o "*"; das regras que casam com o caminho, vence a mais longa; no empate, a que permite.
 * O feed foi publicado para ser lido. Página de notícia e imagem, não: antes delas, o site é consultado.
 */
export interface Regra {
  permite: boolean;
  padrao: string;
}

export function regrasDoRobots(texto: string, agente: string): Regra[] {
  const nome = agente.toLowerCase();
  const grupos: { agentes: string[]; regras: Regra[] }[] = [];
  let atual: (typeof grupos)[number] | undefined;
  // Linhas seguidas de user-agent formam um grupo só. A primeira regra fecha a lista de nomes.
  let juntando = false;
  for (const bruta of texto.split(/\r\n|\r|\n/)) {
    const m = /^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i.exec(bruta.replace(/#.*/, ''));
    if (!m) continue;
    const chave = m[1]!.toLowerCase();
    if (chave === 'user-agent') {
      if (!atual || !juntando) grupos.push((atual = { agentes: [], regras: [] }));
      atual.agentes.push(m[2]!.toLowerCase());
      juntando = true;
    } else if (chave === 'allow' || chave === 'disallow') {
      juntando = false;
      if (atual && m[2]) atual.regras.push({ permite: chave === 'allow', padrao: m[2] });
    }
  }
  const nossos = grupos.filter((g) => g.agentes.includes(nome));
  return (nossos.length ? nossos : grupos.filter((g) => g.agentes.includes('*'))).flatMap((g) => g.regras);
}

const casa = (padrao: string, caminho: string) => {
  const ancorado = padrao.endsWith('$');
  const corpo = (ancorado ? padrao.slice(0, -1) : padrao).split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${corpo}${ancorado ? '$' : ''}`).test(caminho);
};

export function permite(regras: readonly Regra[], caminho: string): boolean {
  let escolhida: Regra | undefined;
  for (const r of regras) {
    if (!casa(r.padrao, caminho)) continue;
    if (!escolhida || r.padrao.length > escolhida.padrao.length || (r.padrao.length === escolhida.padrao.length && r.permite)) escolhida = r;
  }
  return escolhida?.permite ?? true;
}

/** "feed-reader/1.0" se apresenta aos sites como "feed-reader". */
export const nomeDoAgente = (agente: string) => agente.split(/[/\s;()]/).find(Boolean)!.toLowerCase();

export interface ContextoDoRobots {
  db: Banco;
  buscar: Buscador;
  agora: () => Date;
  agente: string;
}

const TUDO_FECHADO: Regra[] = [{ permite: false, padrao: '/' }];

/** Pode abrir este endereço? A resposta de cada site fica guardada por um dia. */
export async function podeLer({ db, buscar, agora, agente }: ContextoDoRobots, endereco: string): Promise<boolean> {
  const u = new URL(endereco);
  if (u.pathname === '/robots.txt') return true;
  const t = agora();
  let guardado = db.um<{ regras: string; valido_ate: string }>('select regras, valido_ate from robots where site = ?', u.origin);
  if (!guardado || guardado.valido_ate <= t.toISOString()) {
    let regras: Regra[];
    let validade: number;
    try {
      const r = await buscar(`${u.origin}/robots.txt`, { limiteBytes: 512 * 1024, prazoMs: 10_000, cabecalhos: { accept: 'text/plain, */*;q=0.5' } });
      // Sem robots.txt (4xx), o site não pôs regra. Com erro do servidor (5xx), não dá para saber: fica fechado por pouco tempo.
      [regras, validade] = r.status < 300 ? [regrasDoRobots(r.texto, nomeDoAgente(agente)), DIA] : r.status < 500 ? [[], DIA] : [TUDO_FECHADO, HORA];
    } catch {
      [regras, validade] = [TUDO_FECHADO, HORA];
    }
    guardado = { regras: JSON.stringify(regras), valido_ate: new Date(t.getTime() + validade).toISOString() };
    db.rodar(
      'insert into robots (site, regras, valido_ate) values (?, ?, ?) on conflict (site) do update set regras = excluded.regras, valido_ate = excluded.valido_ate',
      u.origin, guardado.regras, guardado.valido_ate,
    );
  }
  return permite(JSON.parse(guardado.regras) as Regra[], u.pathname + u.search);
}
