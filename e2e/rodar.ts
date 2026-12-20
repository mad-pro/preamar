// Passa por todas as telas num navegador de verdade, no computador e no celular, com banco de exemplo.
import assert from 'node:assert/strict';
import { existsSync, globSync, mkdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { chromium, type Browser, type Page } from 'playwright';
import sharp from 'sharp';
import { vezAtual, publicar } from '../src/edicoes/publicar.ts';
import { carregarSharp, encolher } from '../src/imagens/miniaturas.ts';
import { gravarSintese } from '../src/redacao/redator.ts';
import type { Buscador } from '../src/rede.ts';
import { acervo, em, historia, AGORA } from '../test/apoio.ts';
import { SENHA, subir } from '../test/servidor.ts';

const SAIDA = new URL('./saida/', import.meta.url).pathname;
rmSync(SAIDA, { recursive: true, force: true });
mkdirSync(SAIDA, { recursive: true });

const feed = `<rss version="2.0"><channel><title>Blog do Ramo</title><link>https://blogdoramo.com.br/</link><item><title>Nota fiscal com IA na padaria</title><link>https://blogdoramo.com.br/1</link><pubDate>${em(-1).toUTCString()}</pubDate><description>Relato de quem usou.</description></item></channel></rss>`;
const buscar: Buscador = async (url) => {
  const ok = (texto: string) => ({ status: 200, url, cabecalhos: {}, texto });
  if (url === 'https://blogdoramo.com.br' || url === 'https://blogdoramo.com.br/') return ok('<html><head><link rel="alternate" type="application/rss+xml" href="/feed"></head></html>');
  if (url === 'https://blogdoramo.com.br/feed') return ok(feed);
  if (url === 'https://api.github.com/repos/exemplo/olho-vivo') return ok(JSON.stringify({ full_name: 'exemplo/olho-vivo', description: 'Object detection for common cameras', language: 'Python', license: null, stargazers_count: 1234, topics: ['vision'], pushed_at: em(-30).toISOString(), archived: false }));
  return { status: 404, url, cabecalhos: {}, texto: '' };
};
const s = await subir({ CADASTRO: 'convite' }, { buscar, agora: () => AGORA });

acervo(s.db);
const longo = 'OpenAI apresenta assistente com um nome exageradamente comprido para verificar se o título quebra direito em telas pequenas sem empurrar nada para fora';
const ids = [
  historia(s.db, 'Gemini aprende a ler notas fiscais amassadas', { quando: em(-9), nivel: 'oficial', peso: 5, trecho: 'Original text from the source about invoices.' }),
  historia(s.db, longo, { quando: em(-6), peso: 5 }),
  historia(s.db, 'Claude ganha modo de leitura em voz alta', { quando: em(-4), peso: 5 }),
  historia(s.db, 'Mistral abre escritório em Lisboa', { quando: em(-3), peso: 5 }),
];
ids.slice(0, 3).forEach((id, i) => gravarSintese(s.db, id, { titulo: s.db.um<{ titulo: string }>('select titulo from historias where id = ?', id)!.titulo, resumo: 'O recurso chega primeiro para contas de empresa. A fabricante diz que o preço não muda e que o teste vai até março.', importa: i ? '' : 'Quem digita nota à mão pode testar com dez notas antes de decidir.', categoria: 'ferramentas', relevancia: i ? 'media' : 'alta' }, 'teste', AGORA));
await publicar({ db: s.db, redator: null, agora: () => AGORA }, vezAtual(AGORA));
historia(s.db, 'Kimi chega aos hospitais de Recife', { quando: em(-0.2), peso: 5 });
// Imagens em três das quatro notícias, para ver o cartão com e sem foto.
const cena = (a: string, b: string, n: number) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="1200" height="675" fill="url(#g)"/>${Array.from({ length: 7 }, (_, i) => `<circle cx="${(i * 173 + n * 91) % 1200}" cy="${(i * 97 + n * 53) % 675}" r="${60 + ((i * 37 + n) % 90)}" fill="#fff" fill-opacity="0.${2 + (i % 5)}"/>`).join('')}</svg>`)).png().toBuffer();
const reduzir = (await carregarSharp())!;
for (const [n, [id, de, a, b]] of ([[ids[0]!, 'The Verge', '#1c6f8c', '#f4e3ad'], [ids[2]!, 'Olhar Digital', '#a3125c', '#14212b'], [ids[3]!, 'The Decoder', '#7db9ce', '#465a66']] as const).entries()) {
  const m = (await encolher(reduzir, await cena(a, b, n)))!;
  s.sistema.miniaturas!.guardar(m.chave, m.dados, AGORA);
  s.db.rodar('update historias set miniatura = ?, miniatura_de = ? where id = ?', m.chave, de, id);
}

const instalado = existsSync(chromium.executablePath()) ? undefined : globSync(`${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-*/*/{chrome-headless-shell,headless_shell}`)[0];
const navegador: Browser = await chromium.launch(instalado ? { executablePath: instalado } : {});
const problemas: string[] = [];
let passos = 0;
const passo = async (nome: string, f: () => Promise<unknown>) => {
  try {
    await f();
    passos++;
    console.log(`✔ ${nome}`);
  } catch (e) {
    problemas.push(`${nome}: ${e instanceof Error ? e.message.split('\n').slice(0, 4).join(' ') : e}`);
    console.log(`✖ ${problemas.at(-1)}`);
  }
};

async function abrirPagina(p: { celular?: boolean; noite?: boolean; js?: boolean } = {}) {
  const contexto = await navegador.newContext({
    baseURL: s.origem, locale: 'pt-BR', reducedMotion: 'reduce', colorScheme: p.noite ? 'dark' : 'light', javaScriptEnabled: p.js ?? true,
    ...(p.celular ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 860 } }),
  });
  const pg = await contexto.newPage();
  pg.on('console', (m) => { if (m.type() === 'error' && !/status of (4\d\d)/.test(m.text())) problemas.push(`console em ${pg.url()}: ${m.text()}`); });
  pg.on('pageerror', (e) => problemas.push(`erro em ${pg.url()}: ${e.message}`));
  pg.on('response', (r) => { if (r.status() >= 500) problemas.push(`${r.status()} em ${r.url()}`); });
  return pg;
}

/** Regras que valem para toda tela: nada vaza na largura, um título só, tudo com nome e alvo de toque decente. */
async function conferir(pg: Page, nome: string, celular = false) {
  const achados = await pg.evaluate((movel) => {
    const visivel = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== 'hidden'; };
    const ruins: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth + 1) {
      const culpado = [...document.querySelectorAll('main *')].find((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.rolagem, svg, code'));
      ruins.push(`vaza na largura (${document.documentElement.scrollWidth}) ${culpado?.outerHTML.slice(0, 90) ?? ''}`);
    }
    if (document.querySelectorAll('h1').length !== 1) ruins.push(`${document.querySelectorAll('h1').length} títulos h1`);
    for (const e of document.querySelectorAll('input:not([type=hidden]), select, textarea')) if (!(e as HTMLInputElement).labels?.length && !e.getAttribute('aria-label')) ruins.push(`campo sem nome: ${e.outerHTML.slice(0, 80)}`);
    for (const e of document.querySelectorAll('a, button')) if (visivel(e) && !(e.textContent?.trim() || e.getAttribute('aria-label'))) ruins.push(`sem texto: ${e.outerHTML.slice(0, 80)}`);
    const vistos = new Set<string>();
    for (const e of document.querySelectorAll('[id]')) { if (vistos.has(e.id)) ruins.push(`id repetido: ${e.id}`); vistos.add(e.id); }
    if (movel) for (const e of document.querySelectorAll('button, .botao, .abas a, summary')) if (visivel(e) && !e.closest('svg') && e.getBoundingClientRect().height < 26) ruins.push(`alvo pequeno: ${e.textContent?.trim().slice(0, 30)} ${Math.round(e.getBoundingClientRect().height)}px`);
    return ruins;
  }, celular);
  await pg.screenshot({ path: `${SAIDA}${nome}.png`, fullPage: true });
  assert.ok(!achados.length, achados.join(' | '));
}

const pc = await abrirPagina();
const ver = (caminho: string, nome: string, pg = pc, celular = false) => passo(`${nome} (${caminho})`, async () => {
  const r = await pg.goto(caminho);
  assert.ok(r!.status() < 400, `respondeu ${r!.status()}`);
  await conferir(pg, nome, celular);
});

await ver('/', 'site-inicio');
await passo('início explica o site e o nome', async () => {
  await pc.getByRole('link', { name: 'O nome', exact: true }).click();
  await pc.getByRole('heading', { name: 'Por que Preamar' }).waitFor();
  assert.ok(await pc.getByRole('heading', { name: 'Por que Preamar' }).evaluate((e) => e.getBoundingClientRect().top >= 60), 'o topo fixo não cobre o título');
  await pc.getByRole('img', { name: /preamar das 7h/ }).waitFor();
});
await passo('primeira conta administra o sistema', async () => {
  await pc.goto('/entrar');
  await pc.waitForURL('**/cadastro');
  await pc.getByLabel('Como quer ser chamado').fill('Dona Teste');
  await pc.getByLabel('E-mail').fill('dona@teste.com');
  await pc.getByLabel('Senha').fill('1234567890');
  await pc.getByRole('button', { name: 'Criar conta' }).click();
  await pc.getByText('Essa senha é fácil de adivinhar').waitFor();
  assert.equal(await pc.getByLabel('E-mail').inputValue(), 'dona@teste.com', 'não perde o que já foi escrito');
  await conferir(pc, 'conta-erro');
  await pc.getByLabel('Senha').fill(SENHA);
  await pc.getByRole('button', { name: 'Criar conta' }).click();
  await pc.getByRole('heading', { name: 'Edição da noite' }).waitFor();
  await pc.getByText('Conta criada').waitFor();
  assert.ok(!pc.url().includes('ok='));
  await conferir(pc, 'hoje');
});
for (const [c, n] of [['/agora', 'agora'], ['/edicoes', 'edicoes'], ['/edicoes/2026-12-18/noite', 'edicao-antiga'], ['/assuntos', 'assuntos'], ['/assuntos/gemini', 'assunto'], [`/historias/${ids[0]}`, 'historia'], ['/para-mim', 'para-mim-vazio'], ['/para-mim/prompt', 'prompt-vazio'], ['/salvas', 'salvas-vazias'], ['/memoria', 'memoria-vazia'], ['/repositorios', 'repositorios-vazio'], ['/vigias', 'vigias'], ['/fontes', 'fontes'], ['/conexoes', 'conexoes'], ['/conta', 'conta'], ['/suporte', 'suporte'], ['/planos', 'planos'], ['/ajuda', 'ajuda'], ['/ajuda/ferramentas', 'ajuda-ferramentas'], ['/ajuda/claude', 'ajuda-claude'], ['/ajuda/memoria', 'ajuda-memoria'], ['/ajuda/filtro', 'ajuda-filtro'], ['/termos', 'termos'], ['/privacidade', 'privacidade'], ['/reembolso', 'reembolso'], ['/painel', 'painel'], ['/painel/fontes', 'painel-fontes'], ['/painel/pessoas', 'painel-pessoas'], ['/painel/mensagens', 'painel-mensagens'], ['/painel/repositorios', 'painel-repositorios'], ['/painel/lacunas', 'painel-lacunas'], ['/painel/emails', 'painel-emails']] as const) await ver(c, n);

await passo('imagens: carregam no cartão e na página, com crédito', async () => {
  await pc.goto('/hoje');
  const capas = await pc.locator('.capa img').all();
  assert.ok(capas.length >= 3, `mostrou ${capas.length} imagens`);
  for (const img of capas) {
    await img.scrollIntoViewIfNeeded();
    const largura = await img.evaluate((e: HTMLImageElement) => (e.complete ? e.naturalWidth : new Promise<number>((ok) => { e.addEventListener('load', () => ok(e.naturalWidth)); e.addEventListener('error', () => ok(0)); })));
    assert.equal(largura, 640, 'a imagem carregou inteira');
  }
  await pc.goto(`/historias/${ids[0]}`);
  await pc.getByText('Imagem: The Verge').waitFor();
});

await passo('pesquisa: encontra, mostra o saldo e não cobra de novo', async () => {
  await pc.goto('/pesquisa');
  await pc.getByLabel('O que você quer saber?').fill('o que saiu sobre a Mistral?');
  await pc.getByRole('button', { name: 'Pesquisar' }).click();
  await pc.getByRole('link', { name: 'Mistral abre escritório em Lisboa' }).waitFor();
  await pc.getByText('149 de 150 consultas').waitFor();
  await conferir(pc, 'pesquisa');
  await pc.reload();
  await pc.getByText('149 de 150 consultas').waitFor();
  await pc.getByLabel('O que você quer saber?').fill('campeonato de truco');
  await pc.getByRole('button', { name: 'Pesquisar' }).click();
  await pc.getByRole('heading', { name: 'Não encontrei nada sobre isso' }).waitFor();
  await pc.getByRole('link', { name: 'Avisar que faltou' }).click();
  assert.match(await pc.getByLabel('Assunto').inputValue(), /truco/);
  await pc.getByLabel('Mensagem').fill('Esperava achar o resultado do campeonato.');
  await pc.getByRole('button', { name: 'Enviar mensagem' }).click();
  await pc.getByText('Aguardando resposta').waitFor();
  await pc.goto('/painel/mensagens');
  await pc.getByLabel('Resposta').fill('Vamos procurar uma fonte.');
  await pc.getByRole('button', { name: 'Responder' }).click();
  await pc.getByText('Resposta enviada.').waitFor();
});
await passo('vigia nasce com o que já saiu', async () => {
  await pc.goto('/vigias');
  await pc.getByLabel('Nome', { exact: true }).fill('Notas');
  await pc.getByLabel('Termos, separados por vírgula').fill('notas fiscais');
  await pc.getByRole('button', { name: 'Criar vigia' }).click();
  await pc.getByRole('link', { name: 'Gemini aprende a ler notas fiscais amassadas' }).waitFor();
  await conferir(pc, 'vigia');
});
await passo('fonte própria: acha o feed pelo endereço do site', async () => {
  await pc.goto('/fontes');
  await pc.getByLabel('Endereço do site, canal ou projeto').fill('http://localhost/x');
  await pc.getByRole('button', { name: 'Somar fonte' }).click();
  await pc.getByText(/Não achei|rede interna|respondeu/).waitFor();
  await pc.getByLabel('Endereço do site, canal ou projeto').fill('blogdoramo.com.br');
  await pc.getByRole('button', { name: 'Somar fonte' }).click();
  await pc.getByText('Fonte adicionada').waitFor();
  await pc.getByRole('link', { name: 'Blog do Ramo' }).waitFor();
  // A leitura roda em segundo plano: recarrega até a notícia entrar.
  await pc.waitForFunction(async () => (await (await fetch('/hoje')).text()).includes('Nota fiscal com IA na padaria'), undefined, { timeout: 8000 });
  await pc.goto('/hoje');
  await pc.getByRole('heading', { name: 'Das suas fontes' }).waitFor();
  await pc.getByRole('link', { name: 'Nota fiscal com IA na padaria' }).waitFor();
});
await passo('chave aparece uma vez e some ao desligar', async () => {
  await pc.goto('/conexoes');
  await pc.getByLabel('Nome do programa').fill('n8n de casa');
  await pc.getByRole('button', { name: 'Criar chave' }).click();
  const chave = (await pc.locator('.chave-nova code').first().textContent())!;
  assert.match(chave, /^pmk_/);
  const usar = () => fetch(`${s.origem}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${chave}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' }).then((r) => r.status);
  assert.equal(await usar(), 200);
  await pc.goto('/conexoes');
  assert.ok(!(await pc.content()).includes(chave));
  pc.once('dialog', (d) => void d.accept());
  await pc.getByRole('button', { name: 'Desligar' }).click();
  await pc.getByText('Conexão desligada').waitFor();
  assert.equal(await usar(), 401);
});
await passo('interesses marcam a edição', async () => {
  await pc.goto('/conta');
  await pc.getByLabel('O que interessa').fill('Claude, , Claude');
  await pc.getByRole('button', { name: 'Salvar filtro' }).click();
  await pc.getByText('Filtro salvo').waitFor();
  await pc.goto('/hoje');
  await pc.locator('article', { hasText: 'Claude ganha modo de leitura' }).getByText('toca nos seus interesses').waitFor();
});

await passo('para mim: mostra o que interessa, esconde o ruído e diz o motivo', async () => {
  await pc.goto('/para-mim');
  await pc.getByRole('link', { name: 'Claude ganha modo de leitura em voz alta' }).waitFor();
  const meus = pc.getByRole('region', { name: 'Para você' });
  assert.equal(await meus.getByRole('link', { name: 'Mistral abre escritório em Lisboa' }).count(), 0);
  await pc.getByLabel('O que interessa').fill('*Gemini, Claude, Mistral');
  await pc.getByLabel('O que é ruído').fill('escritório, notas fiscais');
  await pc.getByRole('button', { name: 'Salvar filtro' }).click();
  await pc.getByText('Filtro salvo').waitFor();
  assert.match((await pc.locator('.historia h2').first().textContent())!, /Gemini/, 'prioridade vem primeiro e o ruído não esconde');
  await pc.getByText('1 notícia escondida por ser ruído').click();
  await pc.getByText('por causa de "escritório"').waitFor();
  await conferir(pc, 'para-mim');
});
await passo('prompt pronto leva as notícias, e copia', async () => {
  await pc.getByRole('link', { name: 'Gerar prompt' }).click();
  const prompt = await pc.getByLabel('Prompt pronto').inputValue();
  assert.match(prompt, /Prioridade: Gemini\. Também interessa: Claude, Mistral\./);
  assert.match(prompt, /<noticias>[\s\S]*Gemini aprende a ler notas fiscais[\s\S]*<\/noticias>$/);
  assert.ok(!prompt.includes('Lisboa'));
  await conferir(pc, 'prompt');
  await pc.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await pc.getByRole('button', { name: 'Copiar prompt' }).click();
  await pc.getByRole('button', { name: 'Copiado' }).waitFor();
  assert.equal(await pc.evaluate(() => navigator.clipboard.readText()), prompt);
  await pc.getByLabel('O que vale testar').check();
  await pc.getByRole('button', { name: 'Montar de novo' }).click();
  await pc.waitForURL('**para=testar**');
  assert.match(await pc.getByLabel('Prompt pronto').inputValue(), /Escolha até três novidades/);
});
await passo('salvar sem recarregar, ler depois e marcar como lida', async () => {
  await pc.goto('/hoje');
  const cartao = pc.locator('article', { hasText: 'Claude ganha modo de leitura' });
  await cartao.getByRole('button', { name: /^Salvar/ }).click();
  await cartao.getByRole('button', { name: /^Salva ?:/ }).waitFor();
  assert.ok(pc.url().endsWith('/hoje'));
  await pc.goto('/salvas');
  await pc.getByRole('link', { name: 'Para ler (1)' }).waitFor();
  await conferir(pc, 'salvas');
  await pc.getByRole('button', { name: /^Já li/ }).click();
  await pc.getByText('Marcada como lida').waitFor();
  await pc.getByRole('link', { name: 'Lidas (1)' }).click();
  await pc.getByRole('link', { name: 'Claude ganha modo de leitura em voz alta' }).waitFor();
});
await passo('estrelas: a nota vale no toque, conta o que ensinou e aceita o motivo', async () => {
  await pc.goto('/hoje');
  const cartao = pc.locator('article', { hasText: 'Mistral abre escritório em Lisboa' });
  await cartao.getByRole('radio', { name: /^1 de 5/ }).check();
  await cartao.getByText(/^Vou mostrar menos: /).waitFor();
  assert.ok(pc.url().endsWith('/hoje'), 'sem recarregar');
  await conferir(pc, 'nota');
  await cartao.getByLabel('O tipo de notícia').check();
  await cartao.getByLabel(/^Comentário sobre/).fill('Não me interessa escritório novo.');
  await cartao.getByRole('button', { name: 'Guardar motivo' }).click();
  await pc.waitForFunction(() => (document.activeElement as HTMLInputElement | null)?.name === 'comentario');
  await pc.reload();
  assert.ok(await cartao.getByRole('radio', { name: /^1 de 5/ }).isChecked());
  assert.deepEqual(s.db.um<{ estrelas: number; pesou: string; comentario: string }>("select estrelas, pesou, comentario from avaliacoes where comentario <> ''"), Object.assign(Object.create(null), { estrelas: 1, pesou: 'tipo', comentario: 'Não me interessa escritório novo.' }));
});
await passo('estrelas pelo teclado: só vale onde parar', async () => {
  await pc.goto('/hoje');
  const cartao = pc.locator('article', { hasText: 'Gemini aprende a ler notas fiscais' });
  await cartao.getByRole('radio', { name: /^1 de 5/ }).focus();
  for (let i = 0; i < 4; i++) await pc.keyboard.press('ArrowRight');
  await cartao.getByText(/^(?:Vou mostrar mais|Nota guardada)/).waitFor();
  assert.deepEqual(s.db.todos<{ estrelas: number }>('select estrelas from avaliacoes order by criada_em, historia_id').map((x) => x.estrelas).sort(), [1, 5]);
});
await passo('página da notícia: nota com comentário, e tirar', async () => {
  await pc.goto(`/historias/${ids[1]}`);
  await pc.getByRole('heading', { name: 'Sua nota' }).waitFor();
  await pc.getByRole('radio', { name: /^4 de 5/ }).check();
  await pc.getByLabel('Comentário').fill('Bom assunto.');
  await pc.getByRole('button', { name: 'Guardar', exact: true }).click();
  await pc.getByText('Nota guardada. Obrigado').waitFor();
  assert.equal(await pc.getByLabel('Comentário').inputValue(), 'Bom assunto.');
  await conferir(pc, 'historia-nota');
  await pc.getByRole('button', { name: 'Tirar a nota e o comentário' }).click();
  await pc.getByText('Nota tirada').waitFor();
  assert.ok(!(await pc.getByRole('radio', { name: /^4 de 5/ }).isChecked()));
});
await passo('memória: anota do jeito da pessoa, mostra o que entendeu e deixa corrigir', async () => {
  await pc.goto('/memoria');
  await pc.getByLabel('O que devo lembrar?').fill('oi');
  await pc.getByRole('button', { name: 'Anotar' }).click();
  await pc.getByText('Escreva a preferência em uma frase').waitFor();
  await pc.getByLabel('O que devo lembrar?').fill('Quero mais guia prático do Claude e menos notícia de investimento');
  await pc.getByRole('button', { name: 'Anotar' }).click();
  await pc.getByText(/^Anotado\. Entendi que você quer mais: guia prático e Claude\. E menos: empresas e dinheiro/).waitFor();
  await conferir(pc, 'memoria');
  await pc.getByRole('button', { name: /^Apagar ?: Quero mais guia/ }).click();
  await pc.getByText('Anotação apagada').waitFor();
  await pc.locator('.calibrar').getByRole('radio', { name: /^5 de 5/ }).first().check();
  await pc.locator('.calibrar .motivo').first().waitFor();
  pc.once('dialog', (d) => void d.accept());
  await pc.getByRole('button', { name: 'Esquecer tudo' }).click();
  await pc.getByText('Memória apagada').waitFor();
  assert.equal(s.db.um<{ n: number }>('select count(*) n from avaliacoes')!.n, 0);
});
await passo('repositório: endereço errado explica, certo entra com os dados', async () => {
  await pc.goto('/painel/repositorios');
  await pc.getByLabel('Endereço no GitHub').fill('https://gitlab.com/a/b');
  await pc.getByLabel('Por que está aqui (se quiser)').fill('Reconhece objetos em câmera comum, sem mandar vídeo para fora.');
  await pc.getByRole('button', { name: 'Adicionar repositório' }).click();
  await pc.getByText('Use o endereço do GitHub').waitFor();
  assert.match(await pc.getByLabel('Por que está aqui (se quiser)').inputValue(), /câmera comum/);
  await pc.getByLabel('Endereço no GitHub').fill('https://github.com/exemplo/olho-vivo');
  await pc.getByLabel(/Olhar a fundo/).check();
  await pc.getByRole('button', { name: 'Adicionar repositório' }).click();
  await pc.getByText('Repositório na lista').waitFor();
  await conferir(pc, 'painel-repositorios');
  await pc.goto('/repositorios');
  await pc.getByRole('heading', { name: 'Olhar a fundo' }).waitFor();
  await pc.getByText('1.234 estrelas').waitFor();
  await pc.getByText('O GitHub não achou a licença').waitFor();
  await conferir(pc, 'repositorios');
});

let convite = '';
await passo('convite cria a conta de outra pessoa', async () => {
  await pc.goto('/painel/pessoas');
  await pc.getByRole('button', { name: 'Criar convite' }).click();
  convite = (await pc.locator('.chave-nova code').textContent())!;
});
const cel = await abrirPagina({ celular: true });
await passo('sem convite não entra', async () => {
  await cel.goto('/cadastro');
  await cel.getByText('só para quem tem convite').waitFor();
});
await passo('pessoa convidada: plano grátis, troca em teste e cancelamento', async () => {
  await cel.goto(convite);
  await cel.getByLabel('Como quer ser chamado').fill('Ana Celular');
  await cel.getByLabel('E-mail').fill('ana@teste.com');
  await cel.getByLabel('Senha').fill(SENHA);
  await cel.getByRole('button', { name: 'Criar conta' }).click();
  await cel.getByRole('heading', { name: 'Edição da noite' }).waitFor();
  assert.equal((await cel.goto('/painel'))!.status(), 404, 'painel é só de quem administra');
  await cel.goto('/vigias');
  await cel.getByText('Vigias fazem parte dos planos pagos').waitFor();
  await cel.goto('/assinar/costa');
  await cel.getByRole('button', { name: 'Ativar em modo de teste' }).click();
  await cel.getByRole('heading', { name: 'Plano Costa' }).waitFor();
  await cel.getByRole('link', { name: 'Cancelar assinatura' }).click();
  await conferir(cel, 'cel-cancelar', true);
  await cel.getByRole('button', { name: 'Cancelar assinatura' }).click();
  await cel.getByText('A conta passa', { exact: false }).or(cel.getByText('a conta passa', { exact: false })).first().waitFor();
});
for (const [c, n] of [['/hoje', 'cel-hoje'], ['/agora', 'cel-agora'], [`/historias/${ids[1]}`, 'cel-historia'], ['/para-mim', 'cel-para-mim'], ['/para-mim/prompt', 'cel-prompt'], ['/salvas', 'cel-salvas'], ['/memoria', 'cel-memoria'], ['/repositorios', 'cel-repositorios'], ['/pesquisa', 'cel-pesquisa'], ['/assuntos', 'cel-assuntos'], ['/fontes', 'cel-fontes'], ['/conexoes', 'cel-conexoes'], ['/conta', 'cel-conta'], ['/edicoes', 'cel-edicoes'], ['/planos', 'cel-planos'], ['/ajuda/consultas', 'cel-ajuda']] as const) await ver(c, n, cel, true);
await passo('menu abre, fecha com Esc e sai', async () => {
  await cel.goto('/hoje');
  await cel.locator('.menu summary').click();
  await cel.getByRole('link', { name: 'Conexões' }).waitFor();
  await cel.keyboard.press('Escape');
  assert.equal(await cel.locator('.menu[open]').count(), 0);
  await cel.locator('.menu summary').click();
  await cel.getByRole('button', { name: 'Sair' }).click();
  await cel.getByText('Você saiu.').waitFor();
  await cel.goto('/hoje');
  await cel.waitForURL('**/entrar?voltar=**');
});
await passo('senha esquecida: link troca e só vale uma vez', async () => {
  await cel.goto('/esqueci-a-senha');
  await cel.getByLabel('E-mail').fill('ana@teste.com');
  await cel.getByRole('button', { name: 'Enviar o link' }).click();
  await cel.getByRole('heading', { name: 'Confira seu e-mail' }).waitFor();
  const link = /http\S+\/nova-senha\/\S+/.exec(s.db.um<{ texto: string }>("select texto from emails where para = 'ana@teste.com' order by id desc")!.texto)![0];
  await cel.goto(link);
  await cel.getByLabel('Senha nova').fill('outra frase bem comprida');
  await cel.getByRole('button', { name: 'Salvar e entrar' }).click();
  await cel.getByText('Senha trocada').waitFor();
  assert.equal((await cel.goto(link))!.status(), 404);
});
await passo('apagar a conta pede a senha e apaga tudo', async () => {
  await cel.goto('/conta');
  await cel.getByLabel('Para confirmar, escreva sua senha').fill('errada errada');
  await cel.getByRole('button', { name: 'Apagar minha conta' }).click();
  await cel.getByText('A senha não confere.').waitFor();
  await cel.getByLabel('Para confirmar, escreva sua senha').fill('outra frase bem comprida');
  await cel.getByRole('button', { name: 'Apagar minha conta' }).click();
  await cel.getByText('Conta apagada.').waitFor();
  assert.equal(s.db.um("select 1 from usuarios where email = 'ana@teste.com'"), undefined);
});

const noite = await abrirPagina({ celular: true, noite: true });
await ver('/', 'noite-cel-inicio', noite, true);
await passo('modo noturno à mão, guardado entre páginas', async () => {
  await pc.goto('/hoje');
  await pc.locator('.menu summary').click();
  await pc.getByRole('button', { name: 'Modo noturno' }).click();
  await pc.locator('html[data-tema=escuro]').waitFor();
  await conferir(pc, 'noite-hoje');
  await pc.goto('/planos');
  await pc.locator('html[data-tema=escuro]').waitFor();
});
const semJs = await abrirPagina({ js: false });
await passo('funciona sem JavaScript', async () => {
  await semJs.goto('/entrar');
  await semJs.getByLabel('E-mail').fill('dona@teste.com');
  await semJs.getByLabel('Senha').fill(SENHA);
  await semJs.getByRole('button', { name: 'Entrar' }).click();
  await semJs.getByRole('heading', { name: 'Edição da noite' }).waitFor();
  await semJs.locator('article', { hasText: 'Mistral abre escritório' }).getByRole('button', { name: /^Salvar/ }).click();
  await semJs.getByText('Notícia salva para ler depois').waitFor();
  assert.ok(new URL(semJs.url()).pathname === '/hoje', 'volta para a mesma página');
  const semNota = semJs.locator('article', { hasText: 'Mistral abre escritório' });
  await semNota.getByRole('radio', { name: /^4 de 5/ }).check({ force: true });
  await semNota.getByRole('button', { name: 'Dar nota' }).click();
  await semJs.getByText('Nota guardada').waitFor();
});
await passo('teclado: pular para o conteúdo e foco visível', async () => {
  await pc.goto('/hoje');
  await pc.keyboard.press('Tab');
  assert.equal(await pc.evaluate(() => document.activeElement?.textContent), 'Pular para o conteúdo');
  await pc.keyboard.press('Enter');
  assert.equal(await pc.evaluate(() => document.activeElement?.id), 'conteudo');
});

await navegador.close();
await s.fechar();
console.log(`\n${passos} passos certos, ${problemas.length} problemas.`);
for (const p of new Set(problemas)) console.log(`- ${p}`);
process.exit(problemas.length ? 1 : 0);
