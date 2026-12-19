import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { esquemaSintese, INSTRUCOES, RedacaoParada, type Redator } from './redator.ts';

// Modelos que aceitam reserva automática quando o filtro de segurança recusa um texto inofensivo.
const COM_RESERVA = /^claude-(?:fable-5-[12]|opus-5(?:-5)?|sonnet-5-5)$/;

export function redatorAnthropic(modelo: string, cliente = new Anthropic({ timeout: 90_000 })): Redator {
  return {
    nome: modelo,
    async escrever({ selo, fontes }) {
      try {
        const r = await cliente.beta.messages.parse({
          model: modelo,
          max_tokens: 8000,
          system: INSTRUCOES,
          output_config: { effort: 'low', format: betaZodOutputFormat(esquemaSintese) },
          messages: [{ role: 'user', content: JSON.stringify({ selo, fontes }) }],
          ...(COM_RESERVA.test(modelo) ? { betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const } : {}),
        });
        if (r.stop_reason === 'refusal') throw new Error('O modelo recusou o texto.');
        if (r.stop_reason === 'max_tokens' || !r.parsed_output) throw new Error('A resposta veio incompleta.');
        return r.parsed_output;
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new RedacaoParada('A chave da API foi recusada.');
        if (e instanceof Anthropic.NotFoundError) throw new RedacaoParada(`O modelo ${modelo} não existe para esta chave.`);
        if (e instanceof Anthropic.RateLimitError) throw new RedacaoParada('O limite da API foi atingido.');
        if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message)) throw new RedacaoParada('A conta da API está sem saldo.');
        throw e;
      }
    },
  };
}
