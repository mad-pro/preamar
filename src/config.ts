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
  MODELO_REDACAO: z.preprocess(vazioVira, z.string().default('claude-opus-5-5')),
  ANTHROPIC_API_KEY: texto(),
  ANTHROPIC_AUTH_TOKEN: texto(),
  PAGAMENTO: z.preprocess(vazioVira, z.enum(['desligado', 'teste']).default('desligado')),
  RESEND_API_KEY: texto(),
  EMAIL_DE: texto(),
  EMAIL_CONTATO: texto(),
  PROXY: z.preprocess(vazioVira, z.enum(['nao', 'sim']).default('nao')),
  AGENTE_HTTP: z.preprocess(vazioVira, z.string().default('feed-reader/1.0')),
});

export interface Config {
  porta: number;
  host: string;
  urlBase: URL;
  banco: string;
  cadastro: 'aberto' | 'convite' | 'fechado';
  agenda: boolean;
  coletaMinutos: number;
  redacao: { ligada: boolean; modelo: string };
  pagamento: 'desligado' | 'teste';
  email: { chave?: string; de?: string; contato?: string };
  proxy: boolean;
  agenteHttp: string;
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
    redacao: {
      ligada: e.REDACAO === 'auto' && Boolean(e.ANTHROPIC_API_KEY ?? e.ANTHROPIC_AUTH_TOKEN),
      modelo: e.MODELO_REDACAO,
    },
    pagamento: e.PAGAMENTO,
    email: {
      ...(e.RESEND_API_KEY ? { chave: e.RESEND_API_KEY } : {}),
      ...(e.EMAIL_DE ? { de: e.EMAIL_DE } : {}),
      ...(e.EMAIL_CONTATO ? { contato: e.EMAIL_CONTATO } : {}),
    },
    proxy: e.PROXY === 'sim',
    agenteHttp: e.AGENTE_HTTP,
  };
}
