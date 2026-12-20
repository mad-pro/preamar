import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';

/**
 * Busca endereços na internet. Usuários informam endereços (fonte própria, cliente de assistente),
 * então nenhum pedido pode chegar à rede interna do servidor. A checagem roda na hora de conectar,
 * e por isso um DNS que muda de resposta no meio do caminho também é barrado.
 */
export class ErroDeRede extends Error {
  codigo: 'endereco' | 'proibido' | 'prazo' | 'tamanho' | 'conexao' | 'redirecionamento';
  constructor(codigo: ErroDeRede['codigo'], mensagem: string) {
    super(mensagem);
    this.name = 'ErroDeRede';
    this.codigo = codigo;
  }
}

// Listas separadas: numa lista só, a regra ::ffff:0:0/96 casaria com qualquer IPv4.
const proibidos = { ipv4: new net.BlockList(), ipv6: new net.BlockList() };
for (const [ip, n] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) proibidos.ipv4.addSubnet(ip, n, 'ipv4');
for (const [ip, n] of [
  ['::', 96], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 23], ['2001:db8::', 32], ['2002::', 16],
  ['3fff::', 20], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
] as const) proibidos.ipv6.addSubnet(ip, n, 'ipv6');

export function ipPublico(ip: string): boolean {
  const v = net.isIP(ip);
  if (!v) return false;
  const familia = v === 4 ? 'ipv4' : 'ipv6';
  return !proibidos[familia].check(ip, familia);
}

const procurar: net.LookupFunction = (host, opcoes, pronto) => {
  dns.lookup(host, { ...opcoes, all: true }, (erro, achados) => {
    if (erro) return pronto(erro, '', 4);
    const lista = achados as unknown as dns.LookupAddress[];
    if (!lista.length || lista.some((a) => !ipPublico(a.address))) {
      return pronto(new ErroDeRede('proibido', 'Esse endereço aponta para uma rede interna.'), '', 4);
    }
    if (opcoes.all) return (pronto as unknown as (e: null, l: dns.LookupAddress[]) => void)(null, lista);
    pronto(null, lista[0]!.address, lista[0]!.family);
  });
};

/** Confere o formato antes de qualquer conexão. */
export function conferirEndereco(bruto: string): URL {
  let url: URL;
  try {
    url = new URL(bruto);
  } catch {
    throw new ErroDeRede('endereco', 'Endereço inválido.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new ErroDeRede('endereco', 'Use um endereço http ou https.');
  if (url.username || url.password) throw new ErroDeRede('endereco', 'O endereço não pode ter usuário e senha.');
  if (url.port && !['80', '443'].includes(url.port)) throw new ErroDeRede('proibido', 'Porta não permitida.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) ? !ipPublico(host) : !host.includes('.') || /\.(local|internal|localhost|home|lan|arpa)\.?$/i.test(host)) {
    throw new ErroDeRede('proibido', 'Esse endereço aponta para uma rede interna.');
  }
  return url;
}

export interface RespostaRede {
  status: number;
  url: string;
  cabecalhos: Record<string, string>;
  texto: string;
  /** Só com comoBytes: o corpo como veio, para imagem. */
  bytes?: Buffer;
}
export interface OpcoesRede {
  comoBytes?: boolean;
  cabecalhos?: Record<string, string>;
  limiteBytes?: number;
  prazoMs?: number;
  redirecionamentos?: number;
}
export type Buscador = (url: string, opcoes?: OpcoesRede) => Promise<RespostaRede>;

const agentes = {
  'http:': new http.Agent({ keepAlive: true, maxSockets: 4, timeout: 30_000 }),
  'https:': new https.Agent({ keepAlive: true, maxSockets: 4, timeout: 30_000 }),
};

export function criarBuscador(agenteHttp: string): Buscador {
  return async (endereco, opcoes = {}) => {
    const { cabecalhos = {}, limiteBytes = 6 * 1024 * 1024, prazoMs = 20_000, redirecionamentos = 5, comoBytes = false } = opcoes;
    const sinal = AbortSignal.timeout(prazoMs);
    let url = conferirEndereco(endereco);
    for (let salto = 0; ; salto++) {
      const r = await apresentar(agenteHttp, (agente) => pedir(url, { 'user-agent': agente, 'accept-encoding': 'gzip, br, deflate', ...cabecalhos }, limiteBytes, sinal, comoBytes));
      const destino = r.cabecalhos['location'];
      if (![301, 302, 303, 307, 308].includes(r.status) || !destino) return r;
      if (salto >= redirecionamentos) throw new ErroDeRede('redirecionamento', 'O endereço redireciona demais.');
      url = conferirEndereco(new URL(destino, url).href);
    }
  };
}

/** Alguns sites dizem "não existe" a quem não se apresenta no formato comum de leitor automático. Recusa (403) é respeitada. */
export async function apresentar(agente: string, pedirComo: (agente: string) => Promise<RespostaRede>): Promise<RespostaRede> {
  const r = await pedirComo(agente);
  return r.status === 404 && !agente.startsWith('Mozilla/') ? pedirComo(`Mozilla/5.0 (compatible; ${agente})`) : r;
}

/** Um pedido só, sem conferir o endereço. Fora daqui, use criarBuscador. */
export function pedir(url: URL, headers: Record<string, string>, limite: number, signal: AbortSignal, comoBytes = false): Promise<RespostaRede> {
  return new Promise((resolver, falhar) => {
    const recusar = (e: unknown) => {
      if (e instanceof ErroDeRede) return falhar(e);
      if (signal.aborted) return falhar(new ErroDeRede('prazo', 'O site demorou demais para responder.'));
      const causa = e as NodeJS.ErrnoException;
      falhar(new ErroDeRede('conexao', causa.code === 'ENOTFOUND' ? 'Esse site não existe ou está fora do ar.' : `Falha de conexão (${causa.code ?? causa.message}).`));
    };
    const modulo = url.protocol === 'https:' ? https : http;
    const pedido = modulo.request(url, { headers, signal, lookup: procurar, agent: agentes[url.protocol as 'http:' | 'https:'] }, (res) => {
      const cabecalhos: Record<string, string> = {};
      for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) cabecalhos[k] = Array.isArray(v) ? v.join(', ') : v;
      // "Nada mudou" vem sem corpo, mas há servidor que ainda o anuncia compactado. Abrir o vazio daria erro.
      const tipo = res.statusCode === 304 || res.statusCode === 204 ? undefined : cabecalhos['content-encoding']?.trim().toLowerCase();
      const abrir = tipo === 'gzip' ? zlib.createGunzip() : tipo === 'br' ? zlib.createBrotliDecompress() : tipo === 'deflate' ? zlib.createInflate() : null;
      const corpo = abrir ? res.pipe(abrir) : res;
      const blocos: Buffer[] = [];
      let total = 0;
      res.on('error', recusar);
      corpo.on('error', recusar);
      corpo.on('data', (b: Buffer) => {
        total += b.length;
        if (total > limite) {
          pedido.destroy();
          recusar(new ErroDeRede('tamanho', 'O arquivo é grande demais.'));
        } else blocos.push(b);
      });
      corpo.on('end', () => {
        const tudo = Buffer.concat(blocos);
        resolver({ status: res.statusCode ?? 0, url: url.href, cabecalhos, ...(comoBytes ? { texto: '', bytes: tudo } : { texto: paraTexto(tudo, cabecalhos['content-type']) }) });
      });
    });
    pedido.on('error', recusar);
    pedido.end();
  });
}

function paraTexto(b: Buffer, tipo = ''): string {
  const nome = /charset=["']?([\w-]+)/i.exec(tipo)?.[1] ?? /^[\s\S]{0,80}encoding=["']([\w-]+)["']/.exec(b.subarray(0, 120).toString('latin1'))?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(nome).decode(b);
  } catch {
    return new TextDecoder().decode(b);
  }
}
