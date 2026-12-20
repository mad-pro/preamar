import { z } from 'zod';

const vazioVira = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const texto = () => z.preprocess(vazioVira, z.string().trim().optional());

const esquema = z.object({
  PORT: z.preprocess(vazioVira, z.coerce.number().int().min(0).max(65535).default(4070)),
  HOST: z.preprocess(vazioVira, z.string().default('127.0.0.1')),
  URL_BASE: texto(),
  BANCO: z.preprocess(vazioVira, z.string().default('./dados/preamar.db')),
  CADASTRO: z.preprocess(vazioVira, z.enum(['aberto', 'convite', 'fechado']).default('convite')),
  AGENDA: z.preprocess(vazioVira, z.enum(['ligada', 'desligada']).default('ligada')),
  COLETA_MINUTOS: z.preprocess(vazioVira, z.coerce.number().int().min(5).max(720).default(30)),
  REDACAO: z.preprocess(vazioVira, z.enum(['auto', 'desligada']).default('auto')),
  MODELO_REDACAO: texto(),
  MIMO_API_KEY: texto(),
  MIMO_URL: texto(),
  ANTHROPIC_API_KEY: texto(),
  ANTHROPIC_AUTH_TOKEN: texto(),
  PAGAMENTO: z.preprocess(vazioVira, z.enum(['desligado', 'teste']).default('desligado')),
  RESEND_API_KEY: texto(),
  EMAIL_DE: texto(),
  EMAIL_CONTATO: texto(),
  PROXY: z.preprocess(vazioVira, z.enum(['nao', 'sim']).default('nao')),
  AGENTE_HTTP: z.preprocess(vazioVira, z.string().default('feed-reader/1.0')),
  MINIATURAS: z.preprocess(vazioVira, z.enum(['ligadas', 'desligadas']).default('ligadas')),
});

export type Provedor = 'anthropic' | 'mimo';
export interface ConfigDaRedacao {
  ligada: boolean;
  provedor: Provedor;
  modelo: string;
  /** Endereço do MiMo, quando não é o de uso avulso. */
  endereco?: string;
  /** Há chave, mas ela não serve. O site continua no ar e o painel mostra o porquê. */
  problema?: string;
}
const PADRAO: Record<Provedor, string> = { anthropic: 'claude-opus-5-5', mimo: 'mimo-v2.6-pro' };

/** Uma chave basta: a que estiver preenchida escolhe o provedor. Com as duas, vale a do MiMo. */
function lerRedacao(e: { REDACAO: string; MODELO_REDACAO?: string | undefined; MIMO_API_KEY?: string | undefined; MIMO_URL?: string | undefined; ANTHROPIC_API_KEY?: string | undefined; ANTHROPIC_AUTH_TOKEN?: string | undefined }): ConfigDaRedacao {
  const provedor: Provedor = e.MIMO_API_KEY ? 'mimo' : 'anthropic';
  // Trocar de provedor e esquecer o modelo antigo não pode derrubar os resumos.
  const doOutro = e.MODELO_REDACAO?.startsWith(provedor === 'mimo' ? 'claude' : 'mimo');
  const modelo = e.MODELO_REDACAO && !doOutro ? e.MODELO_REDACAO : PADRAO[provedor];
  const endereco = provedor === 'mimo' && e.MIMO_URL ? e.MIMO_URL.replace(/\/+$/, '') : undefined;
  // A chave só viaja para o domínio da Xiaomi, mesmo que alguém erre o endereço.
  const deFora = endereco && !(URL.canParse(endereco) && new URL(endereco).protocol === 'https:' && /(^|\.)xiaomimimo\.com$/.test(new URL(endereco).hostname));
  const problema = deFora
    ? 'MIMO_URL precisa ser um endereço https de xiaomimimo.com.'
    : e.MIMO_API_KEY?.startsWith('tp-') && !endereco
      ? 'A chave é do Token Plan do MiMo. As regras dele proíbem o uso em servidor, e a Xiaomi pode bloquear a chave. Use a de uso avulso, que começa com sk-, ou assuma o risco preenchendo MIMO_URL com o endereço do plano.'
      : undefined;
  return { ligada: e.REDACAO === 'auto' && !problema && Boolean(e.MIMO_API_KEY ?? e.ANTHROPIC_API_KEY ?? e.ANTHROPIC_AUTH_TOKEN), provedor, modelo, ...(endereco ? { endereco } : {}), ...(problema ? { problema } : {}) };
}

export interface Config {
  porta: number;
  host: string;
  urlBase: URL;
  banco: string;
  cadastro: 'aberto' | 'convite' | 'fechado';
  agenda: boolean;
  coletaMinutos: number;
  redacao: ConfigDaRedacao;
  pagamento: 'desligado' | 'teste';
  email: { chave?: string; de?: string; contato?: string };
  proxy: boolean;
  agenteHttp: string;
  miniaturas: boolean;
}

export function lerConfig(env: Record<string, string | undefined> = process.env): Config {
  const r = esquema.safeParse(env);
  if (!r.success) {
    const linhas = r.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Configuração inválida:\n${linhas.join('\n')}`);
  }
  const e = r.data;
  const urlBase = new URL(e.URL_BASE ?? `http://localhost:${e.PORT}`);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(urlBase.hostname);
  if (urlBase.protocol !== 'https:' && !local) {
    throw new Error('URL_BASE precisa ser https fora do computador local.');
  }
  if (urlBase.pathname !== '/' || urlBase.search || urlBase.hash) {
    throw new Error('URL_BASE deve ter só o endereço, sem caminho. Exemplo: https://preamar.exemplo.com');
  }
  return {
    porta: e.PORT,
    host: e.HOST,
    urlBase,
    banco: e.BANCO,
    cadastro: e.CADASTRO,
    agenda: e.AGENDA === 'ligada',
    coletaMinutos: e.COLETA_MINUTOS,
    redacao: lerRedacao(e),
    pagamento: e.PAGAMENTO,
    email: {
      ...(e.RESEND_API_KEY ? { chave: e.RESEND_API_KEY } : {}),
      ...(e.EMAIL_DE ? { de: e.EMAIL_DE } : {}),
      ...(e.EMAIL_CONTATO ? { contato: e.EMAIL_CONTATO } : {}),
    },
    proxy: e.PROXY === 'sim',
    agenteHttp: e.AGENTE_HTTP,
    miniaturas: e.MINIATURAS === 'ligadas',
  };
}
