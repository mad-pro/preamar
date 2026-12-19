import { normalizar } from '../texto.ts';
import type { Categoria } from './categoria.ts';
import { PUBLICIDADE } from './nota.ts';

/**
 * A categoria diz de que a notícia fala. O tipo diz que jeito de notícia ela é.
 * É o que separa quem quer o passo a passo de quem quer saber quem comprou quem, dentro do mesmo assunto.
 */
export const tipos = {
  lancamento: { nome: 'lançamento', explica: 'produto, modelo ou recurso novo' },
  versao: { nome: 'nova versão', explica: 'atualização pequena de um programa, com número de versão' },
  guia: { nome: 'guia prático', explica: 'passo a passo, boas práticas ou explicação de como fazer' },
  teste: { nome: 'teste e comparação', explica: 'alguém testou, comparou ou avaliou' },
  estudo: { nome: 'estudo', explica: 'pesquisa com método e resultado' },
  dinheiro: { nome: 'empresas e dinheiro', explica: 'investimento, compra de empresa, bolsa, preço, receita, contratação ou demissão' },
  lei: { nome: 'justiça, leis e política', explica: 'processo, regra, governo ou eleição' },
  seguranca: { nome: 'segurança e golpes', explica: 'falha, ataque, vazamento, golpe ou vídeo falso' },
  caso: { nome: 'caso de cliente', explica: 'empresa contando como usou o produto de outra' },
  opiniao: { nome: 'opinião e conversa', explica: 'coluna, entrevista, podcast ou boletim' },
  outro: { nome: 'outro', explica: 'nenhum dos anteriores' },
} as const;
export type Tipo = keyof typeof tipos;
export const ehTipo = (v: unknown): v is Tipo => typeof v === 'string' && Object.hasOwn(tipos, v);

// A ordem importa: o primeiro que casa vence. Título em texto normalizado, sem acento e em minúsculas.
const REGRAS: readonly [Tipo, RegExp][] = [
  ['seguranca', /\b(?:golpes?|golpistas?|scam\w*|fraudes?|fraud|hack(?:ers?|ed|ing)|vulnerabilit\w+|vulnerabilidades?|vaza(?:m|mento\w*)?|leak\w*|breach\w*|malware|ransomware|jailbreak\w*|prompt injection|deepfakes?|ciberseguranca|cyber ?(?:security|attacks?|defen[sc]e)|security (?:flaw|bug|hole|alerts?)|ataques? (?:de|a|com)|attacked|exploit\w*|e #?fake|criptografia|cryptography)\b/],
  ['lei', /\b(?:lawsuits?|sues?|sued|suing|processa(?:d[oa]s?|m)?|acao judicial|court|judge|justica|tribunal|congress\w*|congresso|camara|senat\w+|senado|deputad\w+|governo|government|ministr[oa]s?|regulat\w+|regulacao|marco legal|ai act|antitrust\w*|bans?|banned|proib\w+|lei|laws?|elections?|voters?|eleic\w+|trump|xi|lutnick|ftc|doj|copyright|direitos? autora\w+|sancao|sanctions?|export controls?|smuggl\w+|police|policias?)\b/],
  ['dinheiro', /\b(?:raises?|raised|funding|valuation|ipo|stocks?|shares|acoes|bolsa|ibovespa|bitcoin|investi\w+|investors?|venture|acqui(?:res?|red|sition)\w*|compra (?:a|o)|revenue|receita|lucro|profits?|precos?|prices?|pricing|layoffs?|demiss\w+|demite\w*|resign\w*|renuncia|steps? down|quits?|appoints?|contrata\w*|debt|bonds?|billion|bilh(?:ao|oes)|avaliac(?:ao|oes) de us|wall street|nasdaq|earnings)\b|\$ ?\d[\d.,]* ?(?:m|b|mi|bi|million|billion)\b/],
  ['teste', /\b(?:vs\.?(?! code)|versus|compar(?:ed?|ing|ison|ativo|amos|a)|tested|tests? (?:of|on)|i tried|we tried|hands-on|(?<!year in )(?<!code )reviews?|verdict|testei|testamos|(?:the )?best \w+(?: \w+)? (?:for|to|of)|melhores|benchmarks?|leaderboard|beats?|which (?:one|is|has|should)|qual (?:e|escolher|o melhor)|independent test)\b/],
  ['guia', /^(?:how (?:to|we|i)|[1-9]\d? (?:easy )?(?:steps|ways|tips|maneiras|dicas)|como|guia|guide|tutorial|building|build (?:a|an|your|the)|creating|deploying?|getting started|understanding|entenda|veja como|saiba|o que e|what (?:is|are)|aprenda)\b|\b(?:tutorial|passo a passo|step[- ]by[- ]step|tips|dicas|best practices|boas praticas|explained|explicad[oa]|cookbook|hands-on guide|playbook|lessons (?:from|learned)|par(?:t|te) \d+|with python|em python)\b/],
  ['lancamento', /^(?:meet|bringing|expanding|advancing)\b|[’']s new\b|\b(?:introducing|introduces?|launch\w*|lanca\w*|releases?d?|unveils?|debuts?|announc\w+|anuncia|apresenta\w*|now (?:generally )?available|is here|chega(?:m)?|ganha|estreia|adds?|opens?|abre|libera|open-sourc\w+|rolls? out|brings?|comes? to|new in)\b/],
  ['opiniao', /\b(?:podcast|newsletter|interview|entrevista|ama|q&a|op-ed|opinion|opiniao|essay|what it means|thoughts on|letter)\b|^(?:why|por que)\b|\?$/],
];

export interface ParaTipar {
  titulo: string;
  /** Título em português, quando o redator já escreveu. */
  sintese?: string | null | undefined;
  categoria: Categoria;
  /** Só notas de versão de um projeto. */
  soLancamento?: boolean | undefined;
}

/** Palpite por regra. Quem escreve o resumo pode corrigir. "outro" quer dizer que não dá para saber, e por isso não ensina nada. */
export function tipoDe({ titulo, sintese, categoria, soLancamento }: ParaTipar): Tipo {
  const t = normalizar(titulo);
  if (soLancamento || /^[\w .-]{2,40} v?\d+\.\d+(?:\.\d+)*$/.test(t)) return 'versao';
  if (PUBLICIDADE.test(titulo)) return 'caso';
  if (categoria === 'pesquisa') return 'estudo';
  const dois = sintese ? `${t} . ${normalizar(sintese)}` : t;
  const achado = REGRAS.find(([, r]) => r.test(t)) ?? REGRAS.find(([, r]) => r.test(dois));
  if (categoria === 'analise' && (!achado || achado[0] === 'lancamento')) return 'opiniao';
  return achado?.[0] ?? (categoria === 'modelos' ? 'lancamento' : categoria === 'mercado' ? 'dinheiro' : 'outro');
}
