import { createServer, type AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import { criarApp } from '../src/app.ts';
import { lerConfig } from '../src/config.ts';
import type { Redator } from '../src/redacao/redator.ts';
import type { Buscador } from '../src/rede.ts';

export const SENHA = 'quatro palavras bem soltas';

const portaLivre = () =>
  new Promise<number>((ok) => {
    const t = createServer().listen(0, '127.0.0.1', () => {
      const { port } = t.address() as AddressInfo;
      t.close(() => ok(port));
    });
  });

/** Sobe o sistema inteiro numa porta livre, com banco em memória. */
export async function subir(env: Record<string, string> = {}, extra: { buscar?: Buscador; redator?: Redator; agora?: () => Date } = {}) {
  const porta = await portaLivre();
  const config = lerConfig({ PORT: String(porta), BANCO: ':memory:', CADASTRO: 'aberto', AGENDA: 'desligada', PAGAMENTO: 'teste', ...env });
  const peca = criarApp({ config, buscar: async () => { throw new Error('sem rede no teste'); }, ...extra });
  const servidor = serve({ fetch: peca.app.fetch, port: porta, hostname: '127.0.0.1' });
  const origem = config.urlBase.origin;
  return {
    origem,
    db: peca.sistema.db,
    sistema: peca.sistema,
    navegador: () => new Navegador(origem),
    async fechar() {
      await new Promise((ok) => { servidor.close(ok); (servidor as { closeAllConnections?: () => void }).closeAllConnections?.(); });
      await peca.fechar();
    },
  };
}

/** Um navegador mínimo: guarda cookie, não segue redirecionamento e manda a origem como um de verdade. */
export class Navegador {
  readonly origem: string;
  cookies = new Map<string, string>();
  constructor(origem: string) {
    this.origem = origem;
  }
  async #ir(url: string, init: RequestInit) {
    const r = await fetch(new URL(url, this.origem), { redirect: 'manual', ...init, headers: { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...(init.headers as Record<string, string>) } });
    for (const c of r.headers.getSetCookie()) {
      const [par, ...resto] = c.split(';');
      const i = par!.indexOf('=');
      const expira = resto.find((x) => /max-age=0/i.test(x));
      if (expira || !par!.slice(i + 1)) this.cookies.delete(par!.slice(0, i));
      else this.cookies.set(par!.slice(0, i), par!.slice(i + 1));
    }
    return { status: r.status, para: r.headers.get('location'), texto: await r.text(), cabecalhos: r.headers };
  }
  abrir(url: string) {
    return this.#ir(url, {});
  }
  enviar(url: string, dados: Record<string, string> = {}, headers: Record<string, string> = { origin: this.origem }) {
    return this.#ir(url, { method: 'POST', body: new URLSearchParams(dados), headers });
  }
  async cadastrar(email: string, nome = 'Pessoa Teste') {
    const r = await this.enviar('/cadastro', { nome, email, senha: SENHA });
    if (r.status !== 303) throw new Error(`cadastro respondeu ${r.status}`);
    return this;
  }
}

/** Lê os campos escondidos do primeiro formulário com aquele destino. */
export function escondidos(pagina: string, destino: string): Record<string, string> {
  const form = pagina.split('<form').find((f) => f.includes(`action="${destino}"`)) ?? '';
  const abrir = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return Object.fromEntries([...form.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1]!, abrir(m[2]!)]));
}
