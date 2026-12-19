import { assuntosDe, type Assunto } from '../historias/assuntos.ts';
import { DIA, dataLocal, instante, somarDias } from '../tempo.ts';
import { normalizar, palavras, significativas } from '../texto.ts';

export interface Periodo {
  de?: Date;
  ate?: Date;
}
export interface Grupo {
  /** Como a pessoa escreveu. */
  termo: string;
  /** Formas que valem como o mesmo termo na busca textual. */
  formas: string[];
  assunto?: string;
  /** Empresa, produto ou pessoa: a resposta precisa falar de pelo menos um dos nomes citados. */
  nome?: boolean;
}
export interface PerguntaLida {
  grupos: Grupo[];
  periodo: Periodo;
  /** Duas perguntas com a mesma chave são a mesma pergunta para efeito de crédito. */
  chave: string;
}

const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MES = `(${MESES.join('|')})`;

const primeiroDia = (ano: number, mes: number) => `${ano + Math.floor(mes / 12)}-${String((((mes % 12) + 12) % 12) + 1).padStart(2, '0')}-01`;
/** Mês citado sem ano é o mais recente que já começou. */
function anoDoMes(mes: number, ano: string | undefined, hoje: string): number {
  if (ano) return Number(ano);
  const [a, m] = hoje.split('-').map(Number) as [number, number];
  return mes + 1 > m ? a - 1 : a;
}

/** Entende "esta semana", "desde junho", "entre 1 e 5 de dezembro" e devolve o período e o resto da pergunta. */
export function periodoDaPergunta(texto: string, agora: Date): { periodo: Periodo; resto: string } {
  const hoje = dataLocal(agora);
  const dia = (d: string) => instante(d);
  const fimDe = (d: string) => new Date(instante(somarDias(d, 1)).getTime() - 1);
  const semana = somarDias(hoje, -((new Date(`${hoje}T00:00:00Z`).getUTCDay() + 6) % 7));
  const [ano, mes] = hoje.split('-').map(Number) as [number, number];
  const regras: [RegExp, (m: RegExpExecArray) => Periodo][] = [
    [new RegExp(`\\bentre (\\d{1,2}) (?:e|a) (\\d{1,2}) de ${MES}(?: de (\\d{4}))?\\b`), (m) => {
      const i = MESES.indexOf(m[3]!);
      const a = anoDoMes(i, m[4], hoje);
      const d = (n: string) => `${a}-${String(i + 1).padStart(2, '0')}-${n.padStart(2, '0')}`;
      return { de: dia(d(m[1]!)), ate: fimDe(d(m[2]!)) };
    }],
    [new RegExp(`\\bdesde ${MES}(?: de (\\d{4}))?\\b`), (m) => ({ de: dia(primeiroDia(anoDoMes(MESES.indexOf(m[1]!), m[2], hoje), MESES.indexOf(m[1]!))) })],
    [new RegExp(`\\b(?:em|de|no mes de) ${MES}(?: de (\\d{4}))?\\b`), (m) => {
      const i = MESES.indexOf(m[1]!);
      const a = anoDoMes(i, m[2], hoje);
      return { de: dia(primeiroDia(a, i)), ate: fimDe(somarDias(primeiroDia(a, i + 1), -1)) };
    }],
    [/\b(?:n?os |n?as )?ultim[oa]s (\d{1,3}) (dias?|semanas?|mes(?:es)?)\b/, (m) => ({ de: new Date(agora.getTime() - Number(m[1]) * (m[2]!.startsWith('d') ? 1 : m[2]!.startsWith('s') ? 7 : 30) * DIA) })],
    [/\b(?:n[ao] |d[ao] )?ultim[oa] (semana|mes)\b/, (m) => ({ de: new Date(agora.getTime() - (m[1] === 'semana' ? 7 : 30) * DIA) })],
    [/\b(?:n?os |n?as )?ultim[oa]s (dias|semanas|meses)\b/, (m) => ({ de: new Date(agora.getTime() - (m[1] === 'dias' ? 7 : m[1] === 'semanas' ? 21 : 90) * DIA) })],
    [/\b(?:n|d)?[ae]ssa? semana\b|\b(?:n|d)?esta semana\b/, () => ({ de: dia(semana) })],
    [/\bsemana passada\b/, () => ({ de: dia(somarDias(semana, -7)), ate: fimDe(somarDias(semana, -1)) })],
    [/\b(?:n|d)?es[st]e mes\b/, () => ({ de: dia(primeiroDia(ano, mes - 1)) })],
    [/\bmes passado\b/, () => ({ de: dia(primeiroDia(mes === 1 ? ano - 1 : ano, (mes + 10) % 12)), ate: fimDe(somarDias(primeiroDia(ano, mes - 1), -1)) })],
    [/\b(?:de |d)?hoje\b/, () => ({ de: dia(hoje) })],
    [/\b(?:de )?ontem\b/, () => ({ de: dia(somarDias(hoje, -1)), ate: fimDe(somarDias(hoje, -1)) })],
  ];
  const t = normalizar(texto);
  for (const [re, f] of regras) {
    const m = re.exec(t);
    if (m) return { periodo: f(m), resto: `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}` };
  }
  return { periodo: {}, resto: t };
}

// Palavras que aparecem em qualquer pedido e não dizem sobre o quê.
const DE_PEDIDO = new Set(
  (
    'novidade novidades noticia noticias lancamento lancamentos lancou lancaram anuncio anuncios anunciou saiu sairam mudou mudaram mudanca mudancas mude recente recentes ultimo ultima ultimos ultimas principal principais ' +
    'importante importantes assunto assuntos tema temas fale falar conte contar liste listar lista mostre mostrar compare comparar comparacao resumo resuma resumir linha tempo explique explicar explica traga trazer ' +
    'data datas fonte fontes semana mes meses dia dias ano anos quero saber preciso gostaria favor preamar ia inteligencia artificial ai coisa coisas tudo algo existe existem aconteceu acontecendo atual atuais historia historico ' +
    'ajuda ajudam ajudar serve servem trabalho causa motivo forma jeito uso usar feito fazer foram funciona funcionam sobre news latest update updates show tell about'
  ).split(' '),
);

// A maior parte das fontes é em inglês. Cada termo em português também procura a forma em inglês.
const EM_INGLES: Record<string, string> = {
  advog: 'lawyer attorney', agenci: 'agency', agricult: 'agriculture farming', aluno: 'student', anunci: 'ads advertising', apagar: 'delete', aprend: 'learning', aprova: 'approve', aquisic: 'acquisition', arquivo: 'file', atendiment: 'support', atualiza: 'update',
  avalia: 'evaluation benchmark', banco: 'bank', barat: 'cheap cheaper', brasil: 'brazil', busca: 'search', cadeia: 'chain', carr: 'car', celular: 'phone', chines: 'chinese china', cientist: 'scientist', codigo: 'code coding', compra: 'buy acquire', computador: 'computer',
  concorr: 'competition rival', consciencia: 'consciousness', contab: 'accounting', contrat: 'contract', conversa: 'conversation', crianca: 'children kids', criptograf: 'cryptography encryption', cura: 'cure', custo: 'cost', dados: 'data', demiss: 'layoffs', desemprego: 'unemployment',
  desenho: 'drawing', direit: 'legal law', documento: 'document', doenca: 'disease', economi: 'economy', edicao: 'editing', eleic: 'election', empresa: 'company enterprise', emprego: 'jobs', energia: 'energy power', escola: 'school', escrit: 'writing', escritorio: 'office',
  estudant: 'student', estudo: 'study', exercito: 'military army', falha: 'flaw bug vulnerability', ferramenta: 'tool', financ: 'finance', fotos: 'photo', fraude: 'fraud scam', golpe: 'scam', governo: 'government', gerar: 'generate', geracao: 'generation', gratis: 'free', gratuit: 'free', guerra: 'war', habilidade: 'skill',
  imagem: 'image', imagens: 'images', imovel: 'real estate', imposto: 'tax', investiment: 'investment funding', jogo: 'game', jornal: 'news newspaper', judici: 'court', justica: 'court justice', juridic: 'legal law', lei: 'law', leitura: 'reading', limite: 'limit', logistic: 'logistics',
  loja: 'store retail', maquina: 'machine', marketing: 'marketing', matematic: 'math mathematics', medic: 'medical doctor', memoria: 'memory', mercado: 'market', militar: 'military', musica: 'music', navegador: 'browser', negocio: 'business', nuvem: 'cloud', pagament: 'payment',
  palavra: 'word', patente: 'patent', perda: 'loss', pesquisa: 'research', planilha: 'spreadsheet', polici: 'police', politic: 'policy politics', preco: 'price pricing', privacidade: 'privacy', process: 'lawsuit sues sued', professor: 'teacher', programa: 'programming program', programador: 'developer programmer',
  proibi: 'ban', propaganda: 'ads', publicidade: 'advertising ads', quimic: 'chemistry', raciocin: 'reasoning', rapid: 'fast', receita: 'revenue', reconheciment: 'recognition', rede: 'network', regra: 'rules', regula: 'regulation', relogio: 'watch', resposta: 'answer', reuniao: 'meeting', risco: 'risk',
  robo: 'robot', roda: 'run runs running', saude: 'health healthcare', seguranca: 'security safety', servidor: 'server', sistema: 'system', site: 'website', sono: 'sleep', tarefa: 'task', tela: 'screen', telefone: 'phone', tempo: 'time', texto: 'text', trabalhador: 'workers', tradu: 'translation', transcric: 'transcription speech',
  transport: 'transportation', treina: 'training', vazament: 'leak breach', velocidade: 'speed', vend: 'sales sell', viagem: 'travel', video: 'video', vigilancia: 'surveillance', voz: 'voice speech', venda: 'sales',
};
const CHAVES_EM_INGLES = Object.keys(EM_INGLES).sort((a, b) => b.length - a.length);

const aspas = (p: string) => `"${p.split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ')}"`;
/** Corta o fim da palavra para alcançar plural, gênero e a prima em inglês: modelos vira model*, regulação vira regula*. */
function comeco(p: string): string {
  if (/\d/.test(p) || p.length < 5) return aspas(p);
  const n = p.length;
  return `${aspas(n < 7 ? p.replace(/s$/, '') : p.slice(0, n < 9 ? 5 : n < 11 ? 6 : 8))}*`;
}

function grupoDe(p: string): Grupo {
  const ingles = CHAVES_EM_INGLES.find((k) => p.startsWith(k));
  const emIngles = ingles ? EM_INGLES[ingles]!.split(' ').map((e) => `${aspas(e)}${e.length > 4 ? '*' : ''}`) : [];
  return { termo: p, formas: [...new Set([comeco(p), ...emIngles])] };
}

/** Palavras da pergunta que já foram entendidas como um assunto conhecido. Versões ("gpt-5.5") continuam valendo como termo. */
function consumidas(texto: string, assuntos: readonly Assunto[]): Set<string> {
  const fora = new Set<string>();
  const limpo = normalizar(texto);
  for (const a of assuntos) {
    const onde = a.exato ? texto : limpo;
    for (const m of onde.matchAll(new RegExp(a.padrao, `g${a.padrao.flags}`))) for (const p of palavras(m[0])) if (!/\d/.test(p)) fora.add(p);
    for (const p of palavras(a.nome)) fora.add(p);
  }
  return fora;
}

export function lerPergunta(texto: string, agora: Date, explicito: Periodo = {}): PerguntaLida {
  const { periodo, resto } = periodoDaPergunta(texto, agora);
  // Os nomes são lidos no texto original, porque "Meta" e "meta" são coisas diferentes.
  const citados = assuntosDe(texto);
  const prontas = consumidas(texto, citados);
  const grupos: Grupo[] = citados.map((a) =>
    a.tipo === 'tema'
      ? { termo: a.nome, assunto: a.chave, formas: [...new Set(significativas(resto).filter((p) => a.padrao.test(p)).flatMap((p) => grupoDe(p).formas))] }
      : { termo: a.nome, assunto: a.chave, nome: true, formas: [aspas(normalizar(a.nome))] },
  );
  for (const p of significativas(resto)) {
    if (DE_PEDIDO.has(p) || prontas.has(p) || /^(?:19|20)\d\d$/.test(p) || /^\d{1,2}$/.test(p)) continue;
    if (!grupos.some((g) => g.termo === p)) grupos.push(grupoDe(p));
  }
  const final: Periodo = { ...periodo, ...(explicito.de ? { de: explicito.de } : {}), ...(explicito.ate ? { ate: explicito.ate } : {}) };
  const partes = grupos.map((g) => g.assunto ?? g.termo).sort();
  return { grupos, periodo: final, chave: JSON.stringify([partes, final.de ? dataLocal(final.de) : null, final.ate ? dataLocal(final.ate) : null]) };
}
