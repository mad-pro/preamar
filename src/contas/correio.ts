import type { Banco } from '../banco/conexao.ts';
import type { Config } from '../config.ts';

export interface Carta {
  para: string;
  assunto: string;
  texto: string;
}
export type Correio = (carta: Carta) => Promise<'enviado' | 'guardado' | 'erro'>;

/** Toda mensagem fica na caixa de saída. Com chave do Resend ela também é enviada; sem chave, quem administra lê no painel. */
export function criarCorreio(db: Banco, { email }: Pick<Config, 'email'>, agora: () => Date): Correio {
  return async ({ para, assunto, texto }) => {
    const { id } = db.rodar("insert into emails (para, assunto, texto, situacao, criado_em) values (?, ?, ?, 'guardado', ?)", para, assunto, texto, agora());
    if (!email.chave || !email.de) return 'guardado';
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${email.chave}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: email.de, to: [para], subject: assunto, text: texto }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) throw new Error(`O Resend respondeu ${r.status}.`);
      db.rodar("update emails set situacao = 'enviado', texto = '' where id = ?", id);
      return 'enviado';
    } catch (e) {
      db.rodar("update emails set situacao = 'erro', erro = ? where id = ?", e instanceof Error ? e.message.slice(0, 200) : 'falha', id);
      return 'erro';
    }
  };
}
