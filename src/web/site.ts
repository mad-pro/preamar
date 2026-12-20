import { Hono } from 'hono';
import { html, raw } from 'hono/html';
import { marked } from 'marked';
import { paginasDeAjuda, type PaginaDeAjuda } from '../ajuda.ts';
import { planos, precoDe } from '../contas/planos.ts';
import { itensDe, nomesDePeriodo, ultimaEdicao } from '../edicoes/publicar.ts';
import { selos, type Evidencia } from '../historias/confianca.ts';
import { marca } from '../marca.ts';
import { recursoDe } from '../oauth/servidor.ts';
import { dataLocal, dataPorExtenso } from '../tempo.ts';
import { apelido, normalizar, plural } from '../texto.ts';
import type { Amb, Sistema } from './base.ts';
import { cartaoDeItem, quadroDaMare } from './portal.ts';
import { cartao, copiavel, pagina, selo, type Html } from './visual.ts';

const VIGENCIA = '19 de dezembro de 2026';

/** A ajuda é escrita em Markdown por nós. Títulos ganham endereço próprio e blocos de código ganham botão de copiar. */
function paraHtml(corpo: string): { html: string; secoes: { id: string; nome: string }[] } {
  const secoes: { id: string; nome: string }[] = [];
  const renderer = new marked.Renderer();
  const escapar = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  renderer.heading = function ({ tokens, depth }) {
    const texto = this.parser.parseInline(tokens);
    const id = apelido(texto.replace(/<[^>]+>/g, ''));
    if (depth === 2) secoes.push({ id, nome: texto.replace(/<[^>]+>/g, '') });
    return `<h${depth} id="${id}">${texto}</h${depth}>`;
  };
  renderer.code = ({ text }) => `<div class="copiavel"><code>${escapar(text)}</code><button type="button" class="botao claro pequeno" data-copiar="${escapar(text)}">Copiar</button></div>`;
  renderer.blockquote = function ({ tokens }) {
    const dentro = this.parser.parse(tokens);
    const texto = dentro.replace(/<[^>]+>/g, '').trim();
    return `<div class="pedido">${dentro}<button type="button" class="botao claro pequeno" data-copiar="${texto}">Copiar</button></div>`;
  };
  const tabela = renderer.table;
  renderer.table = function (t) {
    return `<div class="rolagem" tabindex="0" role="region" aria-label="Tabela">${tabela.call(this, t)}</div>`;
  };
  return { html: marked.parse(corpo.trim(), { renderer, async: false }), secoes };
}

/** As duas cheias do dia, cada uma na hora de uma edição. Desenho fixo: a curva com dados de verdade fica no alto da página. */
const duasCheias = raw(`<svg class="cheias" viewBox="0 0 440 270" role="img" aria-label="Desenho da maré em um dia: sobe até a preamar das 7h, desce até a baixa-mar e sobe de novo até a preamar das 18h.">
  <path class="m-agua-1" d="M0 172C52 172 72 74 128 74S176 186 229 186S272 60 330 60S388 172 440 172V230H0z"/>
  <path class="m-agua-2" d="M0 196C52 196 72 134 128 134S176 204 229 204S272 126 330 126S388 196 440 196V230H0z"/>
  <path class="m-linha" d="M0 172C52 172 72 74 128 74S176 186 229 186S272 60 330 60S388 172 440 172"/>
  <path class="m-edicao" d="M128 46V230M330 32V230"/>
  <circle class="m-facho" cx="128" cy="74" r="6"/><circle class="m-facho" cx="330" cy="60" r="6"/>
  <text class="c-nome" x="128" y="34" text-anchor="middle">preamar</text><text class="c-nome" x="330" y="20" text-anchor="middle">preamar</text>
  <text class="c-baixa" x="227" y="120" text-anchor="middle">baixa-mar</text>
  ${Array.from({ length: 24 }, (_, h) => `<rect class="m-casa${h % 2 ? ' vazia' : ''}" x="${((h * 440) / 24).toFixed(2)}" y="230" width="18.33" height="7"/>`).join('')}
  <text class="c-hora" x="128" y="260" text-anchor="middle">7h</text><text class="c-hora" x="330" y="260" text-anchor="middle">18h</text></svg>`);

const cartoesDePlano = (logado: boolean): Html => html`<div class="planos">${Object.values(planos).map(
  (p) => html`<section class="plano"><h3>${p.nome}</h3><p class="preco">${precoDe(p)}${p.centavos ? html` <small>por mês</small>` : ''}</p><p>${p.para}</p>
    <ul class="inclui"><li>Duas edições por dia, sem limite</li><li>Notícias entre as edições e linhas do tempo</li><li><strong>${p.consultas}</strong> consultas por mês</li>${p.fontes ? html`<li><strong>${p.fontes}</strong> fontes suas</li>` : ''}${p.vigias ? html`<li><strong>${p.vigias}</strong> vigias de tema</li>` : ''}</ul>
    <a class="botao ${p.chave === 'costa' ? '' : 'claro'}" href="${logado ? `/assinar/${p.chave}` : p.centavos ? `/cadastro?voltar=/assinar/${p.chave}` : '/cadastro'}">${p.centavos ? `Escolher ${p.nome}` : 'Criar conta grátis'}</a></section>`,
)}</div>`;

export function rotasDoSite(s: Sistema) {
  const r = new Hono<Amb>();
  const ajuda = paginasDeAjuda(s.config.urlBase);
  const contato = s.config.email.contato;

  r.get('/', (c) => {
    const agora = s.agora();
    const e = ultimaEdicao(s.db);
    const itens = e ? itensDe(s.db, e.id) : [];
    const mostra = itens.filter((i) => i.destaque).slice(0, 3);
    const fontes = s.db.um<{ n: number }>('select count(*) n from fontes where usuario_id is null and ativa = 1')!.n;
    const explica = (['direta', 'varias', 'uma'] as Evidencia[]).map((x) => html`<li>${selo(x)}<p>${selos[x].explica}</p></li>`);
    return pagina(c, {
      titulo: marca.nome, tipo: 'site', indexar: true,
      corpo: html`
        <section class="abre">
          <h1>O que a maré da IA trouxe hoje</h1>
          <p class="chamada">${marca.nome} é um jornal de inteligência artificial com duas edições por dia, às 7h e às 18h. Ele lê ${fontes} fontes, junta as repetidas e mostra quem está contando cada notícia, com data e link.</p>
          <p class="lado-a-lado"><a class="botao" href="${c.get('usuario') ? '/hoje' : '/cadastro'}">${c.get('usuario') ? 'Ler a edição' : 'Criar conta grátis'}</a><a class="botao claro" href="#como">Como funciona</a></p>
        </section>
        ${quadroDaMare(s, dataLocal(agora))}
        <section class="faixa duas" id="o-que-e"><div><h2>Para saber o que mudou sem virar um segundo trabalho</h2>
            <p>Toda semana sai modelo novo, lei nova e promessa nova, quase sempre em inglês. Dá para passar o dia lendo e ainda não saber o que era anúncio e o que era palpite.</p>
            <p>O ${marca.nome} faz essa triagem. ${s.config.redacao.ligada ? 'Resume em português, separa' : 'Separa'} o que veio de quem fez do que veio de quem comentou e deixa o original a um clique. Você lê em poucos minutos, duas vezes por dia, e segue a vida.</p></div>
          <div><h3>Serve para quem</h3><ul class="serve"><li>trabalha com tecnologia e precisa saber cedo o que muda</li><li>usa IA no escritório, na escola ou na loja e quer saber o que vale testar</li><li>só quer entender o assunto, sem virar especialista</li></ul></div></section>
        ${mostra.length && e ? html`<section class="amostra"><h2>Da ${nomesDePeriodo[e.periodo].toLowerCase()} de ${dataPorExtenso(e.data)}</h2>${mostra.map((i) => cartao({ ...cartaoDeItem(i), id: null }, agora))}<p class="numeros">A edição completa tem ${plural(itens.length, 'notícia', 'notícias')}, tiradas de ${plural(e.lidas, 'publicação', 'publicações')}.</p></section>` : ''}
        <section class="faixa" id="como"><h2>Do mar aberto até você</h2>
          <ol class="etapas">
            <li><h3>Lê na origem</h3><p>Blogs de quem cria os modelos, notas de versão, artigos científicos, redações do Brasil e de fora. A cada meia hora.</p></li>
            <li><h3>Junta e separa</h3><p>O mesmo anúncio contado por vários sites vira uma notícia só, com a lista de quem publicou. Anúncio, reportagem e palpite não se misturam.</p></li>
            <li><h3>Entrega no seu canal</h3><p>Aqui no site, ou no Claude, no ChatGPT, no Gemini e em outros assistentes. Ele usa o que sabe do seu trabalho para explicar o que importa.</p></li>
          </ol></section>
        <section class="faixa duas o-nome" id="nome"><div><h2>Por que Preamar</h2>
            <p class="chamada">Preamar é a maré no ponto mais alto. É a hora em que a água para de subir e deixa na areia o que trouxe do mar. Lê-se <span class="junto">pre-a-mar</span>.</p>
            <p>Em boa parte do litoral brasileiro ela acontece duas vezes por dia. Quem pesca ou navega olha essa hora antes de sair de casa. Aqui são duas também: a edição das 7h e a das 18h. Entre uma e outra a água continua chegando, e você acompanha em Agora.</p>
            <h3>O mar aparece no resto do site</h3>
            <dl class="no-site"><div><dt>A curva no alto</dt><dd>É a maré do dia: quanto as fontes publicaram em cada hora.</dd></div><div><dt>O número ao lado da notícia</dt><dd>Funciona como a profundidade numa carta náutica. Quanto maior, mais fontes sustentam.</dd></div><div><dt>As cores dos selos</dt><dd>Bege é terra firme. Verde é a faixa que a maré cobre e descobre. Azul ainda é água.</dd></div></dl></div>
          <figure>${duasCheias}<figcaption>Um dia de maré, com as duas edições nas duas cheias.</figcaption></figure></section>
        <section class="faixa"><h2>Você sabe quem está contando</h2><p class="chamada">O selo sai do tipo e do número de fontes, por uma regra fixa. O modelo que escreve o resumo não mexe nele.</p><ul class="legenda">${explica}</ul><p><a href="/ajuda/selos">Ver a regra completa</a></p></section>
        <section class="faixa duas"><div><h2>Pergunte no assistente que você já usa</h2><p>Ligue uma vez e peça com suas palavras. Ler a edição não gasta nada. Pesquisar só gasta quando encontra.</p>${copiavel(recursoDe(s.config.urlBase), 'Copiar endereço')}<p class="etiquetas"><a href="/ajuda/claude">Claude</a><a href="/ajuda/chatgpt">ChatGPT</a><a href="/ajuda/gemini">Gemini</a><a href="/ajuda/outros">Cursor, n8n e outros</a></p></div>
          <ul class="pedidos"><li>O que mudou na IA hoje que afeta meu trabalho?</li><li>O que entrou desde a última vez que olhei?</li><li>Monte a linha do tempo do Gemini desde junho.</li><li>Na edição de hoje, o que ainda tem uma fonte só?</li></ul></section>
        <section class="faixa" id="planos"><h2>Planos</h2>${cartoesDePlano(Boolean(c.get('usuario')))}${s.config.pagamento === 'teste' ? html`<p class="miudo">O sistema está em modo de teste. Nada é cobrado.</p>` : ''}</section>
        <section class="faixa"><h2>Antes de começar</h2><div class="perguntas">
          <details><summary>Os resumos são escritos por quem?</summary><p>Por inteligência artificial, a partir do que as fontes publicaram. Podem ter erro, por isso o link do original está sempre junto. O que fica fora da edição ganha um resumo curto, traduzido quando é preciso.</p></details>
          <details><summary>Preciso ser da área de tecnologia?</summary><p>Não. Se você conversa com um assistente, dá conta. Peça para ele explicar com exemplos do seu trabalho.</p></details>
          <details><summary>E se eu perguntar algo que não está no acervo?</summary><p>O ${marca.nome} diz que não encontrou e não gasta consulta. Ele não preenche com palpite.</p></details>
          <details><summary>Preciso ler tudo?</summary><p>Não. Você diz o que interessa, dá estrelas às notícias e o sistema aprende o seu gosto. A aba Para mim mostra só o que combina com você. Dali sai também um prompt pronto, para o assistente ler no seu lugar.</p></details>
          <details><summary>Posso acompanhar o meu ramo?</summary><p>Pode. Nos planos pagos você soma fontes suas, que só você vê, e cria vigias que separam o que cita um tema.</p></details>
        </div></section>`,
    });
  });

  r.get('/planos', (c) =>
    pagina(c, { titulo: 'Planos', tipo: 'site', indexar: true, corpo: html`<header class="cabeca"><h1>Planos</h1><p class="numeros">As edições são livres em todos. Os planos mudam quanto você pesquisa e quanto acompanha do seu ramo.</p></header>${cartoesDePlano(Boolean(c.get('usuario')))}${s.config.pagamento === 'teste' ? html`<p class="miudo">O sistema está em modo de teste. Nada é cobrado.</p>` : html`<p class="miudo">As assinaturas pagas ainda não estão abertas.</p>`}<p><a href="/ajuda/consultas">O que gasta e o que não gasta uma consulta</a></p>` }),
  );

  const indice = (ativa?: string): Html => {
    const grupos = Object.entries(Object.groupBy(ajuda, (p) => p.grupo)) as [string, PaginaDeAjuda[]][];
    return html`<nav class="ajuda-indice" aria-label="Ajuda"><form action="/ajuda" method="get" role="search"><label class="so-leitor" for="busca-ajuda">Buscar na ajuda</label><input id="busca-ajuda" type="search" name="busca" placeholder="Buscar na ajuda" /></form>${grupos.map(([g, ps]) => html`<h2>${g}</h2><ul>${ps.map((p) => html`<li><a href="/ajuda/${p.chave}"${p.chave === ativa ? raw(' aria-current="page"') : ''}>${p.titulo}</a></li>`)}</ul>`)}</nav>`;
  };
  r.get('/ajuda', (c) => {
    const busca = (c.req.query('busca') ?? '').trim().slice(0, 80);
    const termos = normalizar(busca).split(' ').filter((t) => t.length > 1);
    const achadas = termos.length ? ajuda.filter((p) => termos.every((t) => normalizar(`${p.titulo} ${p.resumo} ${p.corpo}`).includes(t))) : ajuda;
    return pagina(c, {
      titulo: 'Ajuda', tipo: 'site', indexar: !busca,
      corpo: html`<div class="ajuda">${indice()}<div class="ajuda-texto"><h1>${busca ? `Ajuda sobre "${busca}"` : 'Ajuda'}</h1>${achadas.length ? html`<ul class="ajuda-lista">${achadas.map((p) => html`<li><a href="/ajuda/${p.chave}"><strong>${p.titulo}</strong><span>${p.resumo}</span></a></li>`)}</ul>` : html`<p class="apoio">Não achei isso na ajuda. Tente uma palavra só, ou escreva em <a href="/suporte">Suporte</a>.</p>`}</div></div>`,
    });
  });
  r.get('/ajuda/:chave', (c) => {
    const i = ajuda.findIndex((p) => p.chave === c.req.param('chave'));
    const p = ajuda[i];
    if (!p) return c.notFound();
    const texto = paraHtml(p.corpo);
    const proxima = ajuda[i + 1];
    return pagina(c, {
      titulo: p.titulo, descricao: p.resumo, tipo: 'site', indexar: true,
      corpo: html`<div class="ajuda">${indice(p.chave)}<article class="ajuda-texto prosa"><h1>${p.titulo}</h1><p class="chamada">${p.resumo}</p>${texto.secoes.length > 3 ? html`<nav class="nesta" aria-label="Nesta página">${texto.secoes.map((x) => html`<a href="#${x.id}">${raw(x.nome)}</a>`)}</nav>` : ''}${raw(texto.html)}${proxima ? html`<p class="passos"><span></span><a href="/ajuda/${proxima.chave}">${proxima.titulo}</a></p>` : ''}</article></div>`,
    });
  });

  const legal = (titulo: string, corpo: string) => html`<article class="prosa legal"><h1>${titulo}</h1><p class="miudo">Vale a partir de ${VIGENCIA}.</p>${raw(paraHtml(corpo).html)}</article>`;
  const comoFalar = contato ? `Escreva para [${contato}](mailto:${contato}) ou use [Suporte](/suporte) dentro da conta.` : 'Use [Suporte](/suporte) dentro da conta.';
  r.get('/termos', (c) => pagina(c, { titulo: 'Termos de uso', tipo: 'leitura', indexar: true, corpo: legal('Termos de uso', `
O ${marca.nome} é um serviço de acompanhamento de notícias sobre inteligência artificial. Está em fase de teste.

## A conta
Use dados verdadeiros e cuide da sua senha. Você responde pelo que acontece na sua conta e pelas conexões e chaves que criar. Se não reconhecer uma conexão, desligue em Conexões. O serviço é para maiores de 18 anos.

## Planos e consultas
Cada plano inclui uma quantidade de consultas por mês de assinatura. Elas renovam na data da assinatura e não acumulam. Ler edições não gasta consulta. Preço e limites aparecem antes de você confirmar.

## Cancelamento
Você cancela quando quiser, pela própria conta. O plano vale até o fim do período em curso.

## O que não pode
- Entrar em conta de outra pessoa ou contornar os limites do serviço.
- Sobrecarregar o sistema ou usá-lo para fraude.
- Cadastrar como fonte um conteúdo que você não tem direito de acessar.
- Revender o acesso.

Quem fizer isso pode ter o acesso suspenso, com aviso sempre que possível.

## As notícias
Títulos, trechos e artigos pertencem a quem publicou. O ${marca.nome} mostra um resumo próprio ou um trecho curto, sempre com o link. Para republicar, peça a quem é dono.

## Erros
Os resumos são feitos por inteligência artificial e podem conter erro ou omitir algo. Nada aqui é conselho jurídico, médico ou de investimento. Confira o original antes de decidir. Seus direitos de consumidor continuam valendo por inteiro.

## Contato
${comoFalar} Vale a lei brasileira.`) }));
  r.get('/reembolso', (c) => pagina(c, { titulo: 'Reembolso', tipo: 'leitura', indexar: true, corpo: legal('Reembolso', `
Hoje o ${marca.nome} não cobra. Esta regra vale para quando as assinaturas pagas abrirem.

## Primeiros 7 dias
Quem compra pela internet pode desistir em até 7 dias corridos, como garante o artigo 49 do Código de Defesa do Consumidor. A devolução é integral.

## Depois disso
Você cancela a renovação quando quiser e usa até o fim do período já pago.

## Como pedir
${comoFalar}`) }));
  r.get('/privacidade', (c) => pagina(c, { titulo: 'Privacidade', tipo: 'leitura', indexar: true, corpo: legal('Privacidade', `
O resumo: guardamos o mínimo para o serviço funcionar, não vendemos dados e você leva ou apaga os seus quando quiser.

## O que guardamos e por quê
| Dado | Para quê | Até quando |
| --- | --- | --- |
| Nome, e-mail e senha embaralhada | Entrar na conta | Enquanto a conta existir |
| Sessões abertas e tipo de navegador | Manter você conectado e encerrar acessos | 30 dias sem uso |
| Texto das suas pesquisas | Responder e melhorar a busca | 30 dias |
| Registro de que houve uma consulta | Contar o saldo | Enquanto a conta existir |
| Notas, comentários, anotações e quais notícias você abriu | Aprender o que mostrar primeiro para você, e para mais ninguém | Até você apagar, na Memória |
| Interesses, ruído, notícias salvas, fontes e vigias | Montar o que é seu | Até você apagar |
| Conexões de assistentes | Liberar e cortar o acesso | Até você desligar ou apagar a conta |
| Mensagens ao suporte | Responder | Enquanto a conta existir |

## O que o seu assistente vê
Ao ligar um assistente, ele lê as notícias e os dados do plano na sua conta. A conversa com ele segue as regras da empresa dele. O ${marca.nome} recebe só o que o assistente escreve no pedido.

## Quem mais participa
- **${s.config.redacao.provedor === 'mimo' ? 'Xiaomi (MiMo)' : 'Anthropic'}**, se a escrita por inteligência artificial estiver ligada: recebe só textos das notícias e dos repositórios. Suas pesquisas, notas, comentários e dados da conta nunca vão para ela.
- **Resend**, se o envio de e-mail estiver ligado: recebe seu e-mail e o texto da mensagem.
- A empresa que hospeda o servidor.

Quando a notícia tem imagem, o nosso servidor guarda uma cópia pequena dela, com o nome do veículo. A página de um site só é aberta para buscar a imagem de capa quando o robots.txt dele permite. Quem lê recebe a imagem do Preamar e não se conecta aos sites das fontes.

Se você cadastra uma fonte, o site dela recebe o pedido de leitura do nosso servidor, sem nada que identifique você. Os textos dela passam pela inteligência artificial, que traduz, resume e dá a seção, sem dizer quem cadastrou.

## Cookies
Um para manter você conectado e um para lembrar o modo claro ou noturno. Não há rastreamento nem anúncio.

## Seus direitos
Em Conta você baixa uma cópia dos dados, corrige o nome e apaga tudo. Para outros pedidos da Lei Geral de Proteção de Dados: ${comoFalar}`) }));

  r.get('/robots.txt', (c) => c.text(`User-agent: *\nDisallow: /hoje\nDisallow: /agora\nDisallow: /painel\nDisallow: /conta\nDisallow: /oauth/\nSitemap: ${s.config.urlBase.origin}/sitemap.xml\n`));
  r.get('/sitemap.xml', (c) => {
    const urls = ['/', '/planos', '/ajuda', ...ajuda.map((p) => `/ajuda/${p.chave}`), '/termos', '/privacidade', '/reembolso'];
    return c.body(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${s.config.urlBase.origin}${u}</loc></url>`).join('')}</urlset>`, 200, { 'content-type': 'application/xml; charset=utf-8' });
  });
  r.get('/manifest.webmanifest', (c) =>
    c.body(JSON.stringify({ name: marca.nome, short_name: marca.nome, description: marca.descricao, start_url: '/hoje', display: 'standalone', background_color: '#eaf3f6', theme_color: '#eaf3f6', lang: 'pt-BR', icons: [{ src: '/publico/icone-192.png', sizes: '192x192', type: 'image/png' }, { src: '/publico/icone-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] }), 200, { 'content-type': 'application/manifest+json' }),
  );
  return r;
}
