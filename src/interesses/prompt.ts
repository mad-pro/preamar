import { AVISO, escrever, type ItemEscrito } from '../edicoes/escrita.ts';
import { marca } from '../marca.ts';
import { dataPorExtenso } from '../tempo.ts';
import { plural } from '../texto.ts';
import type { Gosto } from './aprender.ts';
import { descreverInteresses } from './termos.ts';

export const objetivos = {
  resumo: {
    nome: 'Resumir para mim',
    tarefa: 'Me entregue um resumo que eu leia em um minuto. Comece pela notícia que mais muda alguma coisa para mim. Use no máximo cinco itens, com uma ou duas frases cada, e junte os que falam do mesmo assunto. No fim, diga em uma linha o que posso ignorar sem medo.',
  },
  trabalho: {
    nome: 'O que muda no meu trabalho',
    tarefa: 'Diga o que destas notícias muda o meu trabalho. Para cada item: o que mudou, o que eu deveria fazer por causa disso e até quando. Separe em "fazer esta semana", "ficar de olho" e "não muda nada". Se precisar saber algo do meu trabalho para responder, pergunte antes.',
  },
  testar: {
    nome: 'O que vale testar',
    tarefa: 'Escolha até três novidades que eu deveria testar. Para cada uma: o que ela resolve, um teste de menos de uma hora, quanto custa e como saber se valeu a pena. Deixe de fora o que ainda não está disponível.',
  },
  conteudo: {
    nome: 'Virar conteúdo',
    tarefa: 'Sugira três pautas a partir destas notícias, para quem não é da área. Para cada uma: um título direto, o gancho, três pontos e o que eu preciso conferir antes de publicar. Não copie frase das fontes.',
  },
} as const;
export type Objetivo = keyof typeof objetivos;
export const ehObjetivo = (v: unknown): v is Objetivo => typeof v === 'string' && Object.hasOwn(objetivos, v);

export interface PecasDoPrompt {
  gosto: Pick<Gosto, 'interesses' | 'ruido'>;
  /** O que já se sabe do gosto da pessoa, em frases na voz dela. */
  memoria?: readonly string[];
  objetivo: Objetivo;
  itens: readonly ItemEscrito[];
  /** Fora da lista da pessoa, mas grandes. Entram separadas para o assistente não misturar. */
  grandes?: readonly ItemEscrito[];
  agora: Date;
}

/** Um pedido pronto, com as notícias dentro. Serve em qualquer assistente, mesmo sem conexão com o sistema. */
export function montarPrompt({ gosto, memoria = [], objetivo, itens, grandes = [], agora }: PecasDoPrompt): string {
  const lista = (l: readonly ItemEscrito[], inicio = 0) => l.map((i, n) => escrever(i, inicio + n + 1, agora)).join('\n\n');
  return [
    'Leia as notícias de inteligência artificial abaixo no meu lugar e me entregue só o que importa.',
    gosto.interesses && `## O que me interessa\n${descreverInteresses(gosto.interesses)}`,
    gosto.ruido && `## O que é ruído para mim\n${gosto.ruido}`,
    memoria.length > 0 && `## O que você precisa saber do meu gosto\n${memoria.map((l) => `- ${l}`).join('\n')}`,
    `## Tarefa\n${objetivos[objetivo].tarefa}`,
    [
      '## Regras',
      '- Use só o que está abaixo. Se faltar informação, diga que falta e não complete de memória.',
      '- Ponha o link da fonte em cada item.',
      '- Se o selo for "Uma fonte só", avise que ainda falta confirmação.',
      '- Escreva em português do Brasil, com frases curtas. Explique o termo técnico que precisar usar.',
      '- Se nada aqui mudar algo para mim, diga isso em uma linha e pare.',
      `- ${AVISO}`,
    ].join('\n'),
    `## Notícias\n${plural(itens.length + grandes.length, 'notícia separada', 'notícias separadas')} pelo ${marca.nome} em ${dataPorExtenso(agora)}.`,
    `<noticias>\n${[lista(itens), grandes.length > 0 && `Fora da minha lista, mas grandes:\n\n${lista(grandes, itens.length)}`].filter(Boolean).join('\n\n')}\n</noticias>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
