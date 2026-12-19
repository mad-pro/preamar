import { normalizar } from '../texto.ts';

export type TipoAssunto = 'empresa' | 'produto' | 'pessoa' | 'tema';
export interface Assunto {
  chave: string;
  nome: string;
  tipo: TipoAssunto;
  /** Só fala de IA: basta aparecer para a notícia ser do ramo. */
  deIa: boolean;
  padrao: RegExp;
  /** Compara com maiúsculas e minúsculas. Serve para nomes que também são palavras comuns. */
  exato: boolean;
}

// nome | chave | padrões separados por vírgula. "=" no começo exige a grafia exata. "*" no fim do nome marca nome que só existe em IA.
const EMPRESAS = `
OpenAI*|openai|openai,open ai
Anthropic*|anthropic|anthropic
Google|google|google,=Alphabet
Google DeepMind*|deepmind|deepmind
Meta|meta|=Meta(?! (?:de|do|da|para|é)\\b),meta ai,meta platforms
Microsoft|microsoft|microsoft
NVIDIA|nvidia|nvidia
Amazon|amazon|=Amazon,=AWS,=Bedrock,=SageMaker
Apple|apple|=Apple
xAI*|xai|=xAI,x\\.ai
Mistral*|mistral|mistral
Hugging Face*|hugging-face|hugging ?face
DeepSeek*|deepseek|deepseek
Alibaba|alibaba|alibaba
Moonshot AI*|moonshot|moonshot ai
Z.ai*|zai|z\\.ai,zhipu
ByteDance|bytedance|bytedance
Tencent|tencent|tencent
Baidu|baidu|baidu
Cohere*|cohere|=Cohere
Perplexity*|perplexity|=Perplexity
Stability AI*|stability|stability ai
Midjourney*|midjourney|midjourney
Runway|runway|=Runway(?! to)
ElevenLabs*|elevenlabs|elevenlabs,eleven labs
GitHub|github|github
Cloudflare|cloudflare|cloudflare
Databricks|databricks|databricks
IBM|ibm|=IBM
Intel|intel|=Intel
AMD|amd|=AMD
Qualcomm|qualcomm|qualcomm
Samsung|samsung|samsung
Oracle|oracle|=Oracle
CoreWeave|coreweave|coreweave
Adobe|adobe|=Adobe
Salesforce|salesforce|salesforce
Scale AI*|scale-ai|scale ai
Thinking Machines*|thinking-machines|thinking machines
Safe Superintelligence*|ssi|safe superintelligence
Black Forest Labs*|black-forest-labs|black forest labs
SpaceX|spacex|spacex
Tesla|tesla|=Tesla
TSMC|tsmc|=TSMC
Wikipedia|wikipedia|wikipedia,wikimedia
New York Times|nyt|new york times,nytimes`;
const PRODUTOS = `
ChatGPT*|chatgpt|chatgpt
GPT*|gpt|=GPT-?\\d[\\w.]*,=GPTs?
Codex*|codex|=Codex
Sora*|sora|=Sora
Claude*|claude|=Claude
Claude Code*|claude-code|claude code
Gemini*|gemini|=Gemini
NotebookLM*|notebooklm|notebooklm
Gemma*|gemma|=Gemma
Veo*|veo|=Veo
Nano Banana*|nano-banana|nano banana
Lyria*|lyria|=Lyria
Llama*|llama|=Llama,=LLaMA
Muse*|muse|=Muse
Copilot*|copilot|=Copilot
Grok*|grok|=Grok
Qwen*|qwen|qwen[\\d.]*
Kimi*|kimi|=Kimi
GLM*|glm|=GLM-?[\\d.]*
Cursor*|cursor|=Cursor
Stable Diffusion*|stable-diffusion|stable diffusion
Whisper*|whisper|=Whisper
Siri|siri|=Siri
Alexa|alexa|=Alexa
Ollama*|ollama|ollama
llama.cpp*|llama-cpp|llama\\.cpp
vLLM*|vllm|vllm
Transformers*|transformers|=Transformers
PyTorch*|pytorch|pytorch
LangChain*|langchain|langchain,langgraph
n8n|n8n|n8n
MCP*|mcp|=MCP,model context protocol`;
const PESSOAS = `
Sam Altman*|sam-altman|sam altman,=Altman
Dario Amodei*|dario-amodei|amodei
Demis Hassabis*|demis-hassabis|hassabis
Elon Musk|elon-musk|=Musk
Mark Zuckerberg|mark-zuckerberg|zuckerberg
Satya Nadella|satya-nadella|nadella
Jensen Huang|jensen-huang|jensen huang
Sundar Pichai|sundar-pichai|pichai
Yann LeCun*|yann-lecun|lecun
Andrej Karpathy*|andrej-karpathy|karpathy
Ilya Sutskever*|ilya-sutskever|sutskever
Geoffrey Hinton*|geoffrey-hinton|geoffrey hinton
Mira Murati*|mira-murati|murati
Simon Willison|simon-willison|simon willison`;
const TEMAS = `
Agentes|agentes|agentes? (?:de|com) (?:ia|codigo),(?:ai|coding|autonomous) agents?,agentic
Regulação|regulacao|regulat\\w+,regulacao,ai act,marco legal da ia,pl 2338,lawmakers?,legislacao,antitrust,antitruste
Direito autoral|direito-autoral|copyright\\w*,direitos? autora\\w+
Segurança|seguranca|ai safety,safeguards?,jailbreaks?,prompt injection,vulnerabilit\\w+,vulnerabilidades?,ciberseguranca,cyber ?security,alignment,guardrails?
Chips e data centers|chips|chips?,gpus?,data ?centers?,semicondutor\\w*,semiconductors?
Saúde|saude|health ?care,medical,medicina,saude,clinical,hospita\\w+
Educação|educacao|education,educacao,students?,estudantes?,escolas?,schools?
Robótica|robotica|robot\\w*,robos?,humanoid\\w*
Voz e áudio|voz|voice,speech,transcri\\w+,text-to-speech,voz
Visão computacional|visao-computacional|computer vision,visao computacional,object detection,deteccao de objetos,(?:face|facial) recognition,reconhecimento facial,biometri\\w+,video analytics,video understanding
Vídeo e imagem|video-imagem|video generation,image generation,text-to-video,text-to-image,deepfakes?,geracao de (?:video|imagem|imagens)
Programação|programacao|coding,developers?,desenvolvedor\\w*,programador\\w*,codigo aberto
Trabalho|trabalho|layoffs?,demiss\\w+,jobs?,empregos?,workforce
Privacidade|privacidade|privacy,privacidade,lgpd,gdpr
Pesos abertos|pesos-abertos|open[- ]weights?,open[- ]source models?,modelos? abertos?,pesos abertos
Avaliações|avaliacoes|benchmark\\w*,evals?,leaderboard`;

function ler(bloco: string, tipo: TipoAssunto): Assunto[] {
  return bloco.trim().split('\n').flatMap((linha) => {
    const [bruto, chave, ...resto] = linha.split('|') as [string, string, ...string[]];
    const nome = bruto.replace(/\*$/, '');
    const partes = resto.join('|').split(/,(?![^(]*\))/);
    const grupo = (l: string[], exato: boolean): Assunto[] =>
      l.length ? [{ chave, nome, tipo, deIa: bruto.endsWith('*'), exato, padrao: new RegExp(`(?<![\\p{L}\\p{N}.])(?:${l.join('|')})(?![\\p{L}\\p{N}])`, exato ? 'u' : 'iu') }] : [];
    return [...grupo(partes.filter((p) => p.startsWith('=')).map((p) => p.slice(1)), true), ...grupo(partes.filter((p) => !p.startsWith('=')), false)];
  });
}

const REGRAS: readonly Assunto[] = [...ler(EMPRESAS, 'empresa'), ...ler(PRODUTOS, 'produto'), ...ler(PESSOAS, 'pessoa'), ...ler(TEMAS, 'tema')];
export const catalogoDeAssuntos: readonly Assunto[] = [...new Map(REGRAS.map((a) => [a.chave, a])).values()];

/** Nomes citados no título contam sempre. No corpo, só o começo, para não marcar citação de passagem. */
export function assuntosDe(titulo: string, trecho = ''): Assunto[] {
  const inicio = trecho.slice(0, 350);
  const limpos = { titulo: normalizar(titulo), inicio: normalizar(inicio) };
  const achados = new Map<string, Assunto>();
  for (const a of REGRAS) {
    if (achados.has(a.chave)) continue;
    const noTitulo = a.padrao.test(a.exato ? titulo : limpos.titulo);
    if (noTitulo || (a.tipo !== 'tema' && a.padrao.test(a.exato ? inicio : limpos.inicio))) achados.set(a.chave, a);
  }
  return [...achados.values()];
}

const SIGLAS = /(?<![\p{L}\p{N}])(?:IAs?|AIs?|A\.I\.|LLMs?|AGI|RAG|MCP)(?![\p{L}\p{N}])/u;
const EXPRESSOES = /inteligencia artificial|artificial intelligence|machine learning|aprendizado de maquina|deep learning|modelos? de linguagem|language models?|foundation models?|chatbots?|generativ[ao]s?|redes? neura(?:l|is)|neural net|(?:face|facial) recognition|reconhecimento facial|computer vision|visao computacional|object detection|deteccao de objetos/;

/** Filtro para veículos que falam de tecnologia em geral. Citar IA de passagem no texto não basta. */
export function ehSobreIa(titulo: string, trecho = ''): boolean {
  if (SIGLAS.test(titulo) || EXPRESSOES.test(normalizar(titulo)) || assuntosDe(titulo).some((a) => a.deIa)) return true;
  const inicio = trecho.slice(0, 500);
  const citacoes = (inicio.match(new RegExp(SIGLAS, 'gu')) ?? []).length + (normalizar(inicio).match(new RegExp(EXPRESSOES, 'g')) ?? []).length;
  return citacoes >= 2;
}
