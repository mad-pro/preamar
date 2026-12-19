import type { Categoria } from '../historias/categoria.ts';

export type Nivel = 'oficial' | 'pesquisa' | 'imprensa' | 'comunidade';
export interface FonteDeCatalogo {
  chave: string;
  nome: string;
  url: string;
  site: string;
  /** agregado: um feed que reúne matérias de muitos veículos, como o Google Notícias. */
  tipo: 'feed' | 'lancamentos' | 'hn' | 'artigos' | 'agregado';
  nivel: Nivel;
  /** De 1 a 5: quanto a fonte costuma trazer de novo e relevante. */
  peso: number;
  idioma?: 'pt' | 'en';
  soIa?: boolean;
  prefixo?: string;
  categoria?: Categoria;
  /** Arquivo grande ou que muda pouco: lê de tantas em tantas horas. */
  cadaHoras?: number;
  /** Cadastrada, mas desligada. Guarda o porquê. */
  desligada?: string;
}

const f = (chave: string, nome: string, url: string, site: string, nivel: Nivel, peso: number, extra: Partial<FonteDeCatalogo> = {}): FonteDeCatalogo => ({
  chave, nome, url, site, nivel, peso, tipo: 'feed', ...extra,
});
const lancamento = (repo: string, prefixo: string, peso: number) =>
  f(`gh-${repo.split('/')[1]}`, `${prefixo} no GitHub`, `https://github.com/${repo}/releases.atom`, `https://github.com/${repo}/releases`, 'oficial', peso, {
    tipo: 'lancamentos', prefixo, categoria: 'ferramentas',
  });

const TURING = 'https://raw.githubusercontent.com/alan-turing-institute/ai-rss-feeds/refs/heads/main/feeds';
const pt = { idioma: 'pt', soIa: true } as const;
const resumoSemanal = { categoria: 'analise', cadaHoras: 3 } as const;

/** Todas foram abertas e conferidas em 2026-12-19. A saúde de cada uma aparece no painel. */
export const catalogo: readonly FonteDeCatalogo[] = [
  // Quem faz
  f('openai', 'OpenAI', 'https://openai.com/news/rss.xml', 'https://openai.com/news/', 'oficial', 5),
  f('claude', 'Claude', 'https://claude.com/resources/articles/rss.xml', 'https://claude.com/resources/articles', 'oficial', 3),
  f('deepmind', 'Google DeepMind', 'https://deepmind.google/blog/rss.xml', 'https://deepmind.google/blog/', 'oficial', 5),
  f('google-ia', 'Google', 'https://blog.google/innovation-and-ai/technology/ai/rss/', 'https://blog.google/innovation-and-ai/technology/ai/', 'oficial', 4),
  f('google-dev', 'Google Developers', 'https://developers.googleblog.com/feeds/posts/default/', 'https://developers.googleblog.com/', 'oficial', 3, { soIa: true, categoria: 'ferramentas' }),
  f('mistral', 'Mistral AI', 'https://mistral.ai/news/rss', 'https://mistral.ai/news', 'oficial', 4),
  f('hugging-face', 'Hugging Face', 'https://huggingface.co/blog/feed.xml', 'https://huggingface.co/blog', 'oficial', 3),
  f('microsoft-ia', 'Microsoft', 'https://news.microsoft.com/source/topics/ai/feed/', 'https://news.microsoft.com/source/topics/ai/', 'oficial', 4),
  f('aws-ml', 'AWS', 'https://aws.amazon.com/blogs/machine-learning/feed/', 'https://aws.amazon.com/blogs/machine-learning/', 'oficial', 1, { categoria: 'ferramentas' }),
  f('nvidia', 'NVIDIA', 'https://blogs.nvidia.com/feed/', 'https://blogs.nvidia.com/', 'oficial', 2, { soIa: true }),
  f('nvidia-dev', 'NVIDIA Developer', 'https://developer.nvidia.com/blog/feed', 'https://developer.nvidia.com/blog', 'oficial', 1, { soIa: true, categoria: 'ferramentas' }),
  f('meta-eng', 'Engenharia da Meta', 'https://engineering.fb.com/feed/', 'https://engineering.fb.com/', 'oficial', 2, { soIa: true }),
  f('cloudflare-ia', 'Cloudflare', 'https://blog.cloudflare.com/tag/ai/rss/', 'https://blog.cloudflare.com/tag/ai/', 'oficial', 2, { categoria: 'ferramentas' }),
  f('github', 'GitHub', 'https://github.blog/feed/', 'https://github.blog/', 'oficial', 2, { soIa: true, categoria: 'ferramentas' }),
  f('github-novidades', 'Novidades do GitHub', 'https://github.blog/changelog/feed/', 'https://github.blog/changelog/', 'oficial', 2, { soIa: true, categoria: 'ferramentas' }),
  f('cursor', 'Cursor', 'https://cursor.com/changelog/rss.xml', 'https://cursor.com/changelog', 'oficial', 3, { categoria: 'ferramentas' }),
  lancamento('anthropics/claude-code', 'Claude Code', 3),
  lancamento('openai/codex', 'Codex', 3),
  lancamento('google-gemini/gemini-cli', 'Gemini CLI', 2),
  lancamento('modelcontextprotocol/modelcontextprotocol', 'Especificação MCP', 4),
  lancamento('ollama/ollama', 'Ollama', 2),
  lancamento('vllm-project/vllm', 'vLLM', 2),
  lancamento('huggingface/transformers', 'Transformers', 2),
  lancamento('langchain-ai/langchain', 'LangChain', 1),
  lancamento('n8n-io/n8n', 'n8n', 1),
  // Visão computacional: reconhecer rosto, objeto e movimento em imagem e vídeo.
  f('roboflow', 'Roboflow', 'https://blog.roboflow.com/rss/', 'https://blog.roboflow.com/', 'oficial', 1, { categoria: 'ferramentas' }),
  f('opencv', 'OpenCV', 'https://opencv.org/feed/', 'https://opencv.org/', 'oficial', 2, { categoria: 'ferramentas' }),
  lancamento('roboflow/rf-detr', 'RF-DETR', 1),
  lancamento('roboflow/supervision', 'Supervision', 1),
  lancamento('blakeblackshear/frigate', 'Frigate', 1),
  lancamento('serengil/deepface', 'DeepFace', 1),
  // Sem feed próprio: o Alan Turing Institute monta um a partir da página oficial, e os links vão direto para ela.
  f('anthropic', 'Anthropic', `${TURING}/anthropic-news.xml`, 'https://www.anthropic.com/news', 'oficial', 5),
  f('cohere', 'Cohere', `${TURING}/cohere-blog.xml`, 'https://cohere.com/blog', 'oficial', 3),
  f('google-brasil', 'Blog do Google Brasil', 'https://blog.google/intl/pt-br/rss/', 'https://blog.google/intl/pt-br/', 'oficial', 3, pt),
  f('langchain', 'LangChain', 'https://www.langchain.com/blog/rss.xml', 'https://www.langchain.com/blog', 'oficial', 2, { categoria: 'ferramentas' }),
  f('databricks', 'Databricks', 'https://www.databricks.com/feed', 'https://www.databricks.com/blog', 'oficial', 1, { soIa: true, categoria: 'ferramentas' }),
  // Quem pesquisa
  f('ai2', 'Ai2', `${TURING}/allenai-news.xml`, 'https://allenai.org/news', 'pesquisa', 3, { categoria: 'pesquisa' }),
  f('mit', 'MIT News', 'https://news.mit.edu/rss/topic/artificial-intelligence2', 'https://news.mit.edu/topic/artificial-intelligence2', 'pesquisa', 3, { soIa: true, categoria: 'pesquisa' }),
  f('nature-ml', 'Nature', 'https://www.nature.com/subjects/machine-learning.rss', 'https://www.nature.com/subjects/machine-learning', 'pesquisa', 2, { soIa: true, categoria: 'pesquisa', cadaHoras: 3 }),
  f('crfm', 'Stanford CRFM', 'https://crfm.stanford.edu/feed', 'https://crfm.stanford.edu/', 'pesquisa', 3, { categoria: 'pesquisa', cadaHoras: 12 }),
  f('arxiv-ia', 'arXiv cs.AI', 'https://rss.arxiv.org/rss/cs.AI', 'https://arxiv.org/list/cs.AI/recent', 'pesquisa', 1, { categoria: 'pesquisa', cadaHoras: 6 }),
  f('google-pesquisa', 'Google Research', 'https://research.google/blog/rss/', 'https://research.google/blog/', 'pesquisa', 3, { soIa: true, categoria: 'pesquisa' }),
  f('microsoft-pesquisa', 'Microsoft Research', 'https://www.microsoft.com/en-us/research/feed/', 'https://www.microsoft.com/en-us/research/blog/', 'pesquisa', 3, { soIa: true, categoria: 'pesquisa' }),
  f('apple-ml', 'Apple Machine Learning', 'https://machinelearning.apple.com/rss.xml', 'https://machinelearning.apple.com/', 'pesquisa', 2, { categoria: 'pesquisa' }),
  f('bair', 'Berkeley AI Research', 'https://bair.berkeley.edu/blog/feed.xml', 'https://bair.berkeley.edu/blog/', 'pesquisa', 3, { categoria: 'pesquisa' }),
  f('artigos-do-dia', 'Artigos do dia no Hugging Face', 'https://huggingface.co/api/daily_papers?limit=30', 'https://huggingface.co/papers', 'pesquisa', 2, { tipo: 'artigos', categoria: 'pesquisa' }),
  // Quem noticia
  f('techcrunch', 'TechCrunch', 'https://techcrunch.com/category/artificial-intelligence/feed/', 'https://techcrunch.com/category/artificial-intelligence/', 'imprensa', 3),
  f('verge', 'The Verge', 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', 'https://www.theverge.com/ai-artificial-intelligence', 'imprensa', 3),
  f('ars', 'Ars Technica', 'https://arstechnica.com/ai/feed/', 'https://arstechnica.com/ai/', 'imprensa', 3),
  f('wired', 'WIRED', 'https://www.wired.com/feed/tag/ai/latest/rss', 'https://www.wired.com/tag/artificial-intelligence/', 'imprensa', 3),
  f('guardian', 'The Guardian', 'https://www.theguardian.com/technology/artificialintelligenceai/rss', 'https://www.theguardian.com/technology/artificialintelligenceai', 'imprensa', 3),
  f('mittr', 'MIT Technology Review', 'https://www.technologyreview.com/topic/artificial-intelligence/feed', 'https://www.technologyreview.com/topic/artificial-intelligence/', 'imprensa', 4),
  f('decoder', 'The Decoder', 'https://the-decoder.com/feed/', 'https://the-decoder.com/', 'imprensa', 3),
  f('nyt-ia', 'The New York Times', 'https://www.nytimes.com/svc/collections/v1/publish/https://www.nytimes.com/spotlight/artificial-intelligence/rss.xml', 'https://www.nytimes.com/spotlight/artificial-intelligence', 'imprensa', 4, { soIa: true }),
  f('ft-ia', 'Financial Times', 'https://www.ft.com/artificial-intelligence?format=rss', 'https://www.ft.com/artificial-intelligence', 'imprensa', 4, { soIa: true }),
  f('ieee', 'IEEE Spectrum', 'https://spectrum.ieee.org/feeds/topic/artificial-intelligence.rss', 'https://spectrum.ieee.org/topic/artificial-intelligence/', 'imprensa', 3),
  f('zdnet', 'ZDNET', 'https://www.zdnet.com/topic/artificial-intelligence/rss.xml', 'https://www.zdnet.com/topic/artificial-intelligence/', 'imprensa', 2, { soIa: true }),
  f('register', 'The Register', 'https://www.theregister.com/software/ai_ml/headlines.atom', 'https://www.theregister.com/software/ai_ml/', 'imprensa', 3),
  f('techrepublic', 'TechRepublic', 'https://www.techrepublic.com/rssfeeds/topic/artificial-intelligence/', 'https://www.techrepublic.com/topic/artificial-intelligence/', 'imprensa', 2, { soIa: true }),
  f('fast-company', 'Fast Company', 'https://www.fastcompany.com/section/artificial-intelligence/rss', 'https://www.fastcompany.com/section/artificial-intelligence', 'imprensa', 2),
  f('siliconangle', 'SiliconANGLE', 'https://siliconangle.com/category/ai/feed', 'https://siliconangle.com/category/ai/', 'imprensa', 2),
  f('404-media', '404 Media', 'https://www.404media.co/rss', 'https://www.404media.co/', 'imprensa', 3, { soIa: true }),
  f('futurism', 'Futurism', 'https://futurism.com/categories/ai-artificial-intelligence/feed', 'https://futurism.com/categories/ai-artificial-intelligence', 'imprensa', 2),
  f('marktechpost', 'MarkTechPost', 'https://www.marktechpost.com/feed/', 'https://www.marktechpost.com/', 'imprensa', 2),
  f('dailyai', 'DailyAI', 'https://dailyai.com/feed/', 'https://dailyai.com/', 'imprensa', 2),
  f('ai-business', 'AI Business', 'https://aibusiness.com/rss.xml', 'https://aibusiness.com/', 'imprensa', 2),
  f('ai-insider', 'The AI Insider', 'https://theaiinsider.tech/feed/', 'https://theaiinsider.tech/', 'imprensa', 2),
  f('sciencedaily', 'ScienceDaily', 'https://www.sciencedaily.com/rss/computers_math/artificial_intelligence.xml', 'https://www.sciencedaily.com/news/computers_math/artificial_intelligence/', 'imprensa', 2, { soIa: true, categoria: 'pesquisa' }),
  f('techxplore', 'TechXplore', 'https://techxplore.com/rss-feed/machine-learning-ai-news/', 'https://techxplore.com/machine-learning-ai-news/', 'imprensa', 2, { categoria: 'pesquisa' }),
  f('exame', 'Exame', 'https://exame.com/feed/', 'https://exame.com/inteligencia-artificial/', 'imprensa', 2, pt),
  f('mittr-br', 'MIT Technology Review Brasil', 'https://mittechreview.com.br/feed/', 'https://mittechreview.com.br/', 'imprensa', 3, { idioma: 'pt', soIa: true }),
  f('tecnoblog', 'Tecnoblog', 'https://tecnoblog.net/feed/', 'https://tecnoblog.net/', 'imprensa', 3, { idioma: 'pt', soIa: true }),
  f('folha-tec', 'Folha de S.Paulo', 'https://feeds.folha.uol.com.br/tec/rss091.xml', 'https://www1.folha.uol.com.br/tec/', 'imprensa', 3, { idioma: 'pt', soIa: true }),
  f('g1-tec', 'G1', 'https://g1.globo.com/rss/g1/tecnologia/', 'https://g1.globo.com/tecnologia/', 'imprensa', 3, { idioma: 'pt', soIa: true }),
  f('nucleo', 'Núcleo', 'https://nucleo.jor.br/rss/', 'https://nucleo.jor.br/', 'imprensa', 3, { idioma: 'pt', soIa: true }),
  f('mobile-time', 'Mobile Time', 'https://www.mobiletime.com.br/feed/', 'https://www.mobiletime.com.br/', 'imprensa', 2, { idioma: 'pt', soIa: true }),
  f('canaltech', 'Canaltech', 'https://canaltech.com.br/rss/', 'https://canaltech.com.br/', 'imprensa', 2, { idioma: 'pt', soIa: true }),
  f('olhar-digital', 'Olhar Digital', 'https://olhardigital.com.br/feed/', 'https://olhardigital.com.br/', 'imprensa', 2, { idioma: 'pt', soIa: true }),
  f('biometric-update', 'Biometric Update', 'https://www.biometricupdate.com/feed', 'https://www.biometricupdate.com/', 'imprensa', 1, { soIa: true }),
  // Quem comenta
  f('hacker-news', 'Hacker News', 'https://hn.algolia.com/api/v1/search_by_date?query=AI&tags=story&numericFilters=points%3E80&hitsPerPage=40', 'https://news.ycombinator.com/', 'comunidade', 2, { tipo: 'hn' }),
  f('simon-willison', 'Simon Willison', 'https://simonwillison.net/atom/everything/', 'https://simonwillison.net/', 'comunidade', 3, { soIa: true, categoria: 'analise' }),
  f('interconnects', 'Interconnects', 'https://www.interconnects.ai/feed', 'https://www.interconnects.ai/', 'comunidade', 3, { categoria: 'analise' }),
  f('import-ai', 'Import AI', 'https://importai.substack.com/feed', 'https://importai.substack.com/', 'comunidade', 3, { categoria: 'analise' }),
  f('latent-space', 'Latent Space', 'https://www.latent.space/feed', 'https://www.latent.space/', 'comunidade', 2, { categoria: 'analise' }),
  f('one-useful-thing', 'One Useful Thing', 'https://www.oneusefulthing.org/feed', 'https://www.oneusefulthing.org/', 'comunidade', 3, { categoria: 'analise' }),
  f('hacker-news-llm', 'Hacker News (LLM)', 'https://hn.algolia.com/api/v1/search_by_date?query=LLM&tags=story&numericFilters=points%3E100&hitsPerPage=40', 'https://news.ycombinator.com/', 'comunidade', 2, { tipo: 'hn' }),
  f('google-noticias', 'Google Notícias', 'https://news.google.com/rss/search?q=intelig%C3%AAncia+artificial&hl=pt-BR&gl=BR&ceid=BR:pt-419', 'https://news.google.com/search?q=intelig%C3%AAncia+artificial&hl=pt-BR&gl=BR&ceid=BR:pt-419', 'comunidade', 1, { tipo: 'agregado', idioma: 'pt', cadaHoras: 1 }),
  f('aihub', 'AIhub', 'https://aihub.org/feed?cat=-473', 'https://aihub.org/', 'comunidade', 2, { categoria: 'pesquisa' }),
  f('techtalks', 'TechTalks', 'https://bdtechtalks.com/feed/', 'https://bdtechtalks.com/', 'comunidade', 2, { categoria: 'analise' }),
  f('learnopencv', 'LearnOpenCV', 'https://learnopencv.com/feed/', 'https://learnopencv.com/', 'comunidade', 2, { categoria: 'analise' }),
  f('pyimagesearch', 'PyImageSearch', 'https://pyimagesearch.com/feed/', 'https://pyimagesearch.com/', 'comunidade', 2, { categoria: 'analise' }),
  f('kdnuggets', 'KDnuggets', 'https://www.kdnuggets.com/feed', 'https://www.kdnuggets.com/', 'comunidade', 1, { soIa: true, categoria: 'analise' }),
  f('towards-ds', 'Towards Data Science', 'https://towardsdatascience.com/feed', 'https://towardsdatascience.com/', 'comunidade', 1, { soIa: true, categoria: 'analise' }),
  f('raschka', 'Ahead of AI', 'https://magazine.sebastianraschka.com/feed', 'https://magazine.sebastianraschka.com/', 'comunidade', 3, resumoSemanal),
  f('snake-oil', 'AI Snake Oil', 'https://aisnakeoil.substack.com/feed', 'https://www.normaltech.ai/', 'comunidade', 3, resumoSemanal),
  f('semianalysis', 'SemiAnalysis', 'https://newsletter.semianalysis.com/feed', 'https://newsletter.semianalysis.com/', 'comunidade', 3, resumoSemanal),
  f('eugene-yan', 'Eugene Yan', 'https://eugeneyan.com/rss/', 'https://eugeneyan.com/', 'comunidade', 2, { categoria: 'analise', cadaHoras: 12 }),
  f('chip-huyen', 'Chip Huyen', 'https://huyenchip.com/feed', 'https://huyenchip.com/', 'comunidade', 2, { categoria: 'analise', cadaHoras: 24 }),
  // Boletins: cada item já é um resumo de várias notícias. Servem para a busca e raramente entram na edição.
  f('rundown', 'The Rundown AI', 'https://rss.beehiiv.com/feeds/2R3C6Bt5wj.xml', 'https://www.therundown.ai/', 'comunidade', 1, resumoSemanal),
  f('tldr-ia', 'TLDR AI', `${TURING}/tldr-ai.xml`, 'https://tldr.tech/ai', 'comunidade', 1, resumoSemanal),
  f('bens-bites', "Ben's Bites", 'https://www.bensbites.com/feed', 'https://www.bensbites.com/', 'comunidade', 1, resumoSemanal),
  f('the-batch', 'The Batch', `${TURING}/the-batch.xml`, 'https://www.deeplearning.ai/the-batch/', 'comunidade', 2, resumoSemanal),
  f('last-week', 'Last Week in AI', 'https://lastweekin.ai/feed', 'https://lastweekin.ai/', 'comunidade', 1, resumoSemanal),
  f('the-sequence', 'TheSequence', 'https://thesequence.substack.com/feed', 'https://thesequence.substack.com/', 'comunidade', 1, resumoSemanal),
  f('ai-weekly', 'AI Weekly', 'https://aiweekly.co/issues.rss', 'https://aiweekly.co/', 'comunidade', 1, resumoSemanal),
  f('data-hackers', 'Data Hackers', 'https://www.datahackers.news/feed', 'https://www.datahackers.news/', 'comunidade', 2, { ...resumoSemanal, idioma: 'pt' }),
  f('ai-breakdown', 'The AI Breakdown (podcast)', 'https://feeds.libsyn.com/468519/rss', 'https://aidailybrief.ai/', 'comunidade', 1, { categoria: 'analise', cadaHoras: 8 }),
  f('twiml', 'TWIML AI (podcast)', 'https://twimlai.com/feed', 'https://twimlai.com/', 'comunidade', 1, { categoria: 'analise', cadaHoras: 12 }),
  // Pedidas, mas sem leitura possível hoje. Ficam desligadas no painel.
  f('venturebeat', 'VentureBeat', 'https://venturebeat.com/category/ai/feed/', 'https://venturebeat.com/category/ai', 'imprensa', 3, { desligada: 'Feed parado desde 27/08/2026, e o site limitou a leitura (429) em 19/12/2026.' }),
  f('ai-news', 'AI News', 'https://www.artificialintelligence-news.com/feed/', 'https://www.artificialintelligence-news.com/', 'imprensa', 2, { desligada: 'O endereço do feed leva para a página inicial.' }),
  f('aiwire', 'AIwire', 'https://www.aiwire.net/feed/', 'https://www.aiwire.net/', 'imprensa', 2, { desligada: 'O site recusa leitor automático (403).' }),
  f('smol', 'AINews (smol.ai)', 'https://news.smol.ai/rss.xml', 'https://news.smol.ai/', 'comunidade', 1, { ...resumoSemanal, desligada: 'Feed parado desde 09/09/2026.' }),
  f('reddit-llama', 'Reddit r/LocalLLaMA', 'https://www.reddit.com/r/LocalLLaMA/.rss', 'https://www.reddit.com/r/LocalLLaMA/', 'comunidade', 1, { cadaHoras: 2, desligada: 'O Reddit limita leitor sem cadastro (429).' }),
  f('reddit-ml', 'Reddit r/MachineLearning', 'https://www.reddit.com/r/MachineLearning/.rss', 'https://www.reddit.com/r/MachineLearning/', 'comunidade', 1, { cadaHoras: 2, desligada: 'O Reddit respondeu 404 para leitor sem cadastro.' }),
];
