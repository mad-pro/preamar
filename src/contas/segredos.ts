import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const CUSTO = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const derivar = (senha: string, sal: Buffer, custo: typeof CUSTO) =>
  new Promise<Buffer>((ok, falha) => scrypt(senha.normalize('NFKC'), sal, 32, custo, (e, k) => (e ? falha(e) : ok(k))));

export async function guardarSenha(senha: string): Promise<string> {
  const sal = randomBytes(16);
  return `scrypt$${CUSTO.N}$${CUSTO.r}$${CUSTO.p}$${sal.toString('base64url')}$${(await derivar(senha, sal, CUSTO)).toString('base64url')}`;
}

// Conta que não existe leva o mesmo tempo que senha errada, para ninguém descobrir e-mails pelo relógio.
const isca = guardarSenha(randomBytes(12).toString('hex'));

export async function conferirSenha(senha: string, guardada: string | undefined): Promise<boolean> {
  const [, n, r, p, sal, hash] = (guardada ?? (await isca)).split('$') as [string, string, string, string, string, string];
  const certo = Buffer.from(hash, 'base64url');
  const visto = await derivar(senha, Buffer.from(sal, 'base64url'), { ...CUSTO, N: Number(n), r: Number(r), p: Number(p) });
  return timingSafeEqual(certo, visto) && guardada !== undefined;
}

/** Código que só a pessoa tem. No banco fica o resumo dele. */
export const novoCodigo = (prefixo = '', bytes = 32) => prefixo + randomBytes(bytes).toString('base64url');
export const resumo = (codigo: string) => createHash('sha256').update(codigo).digest('base64url');
export function iguais(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}
