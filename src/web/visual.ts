import { html, raw } from 'hono/html';
import type { Usuario } from '../contas/usuarios.ts';
import { umaPorVeiculo, type FonteDoItem } from '../edicoes/publicar.ts';
import { categorias, type Categoria } from '../historias/categoria.ts';
import { selos, type Evidencia } from '../historias/confianca.ts';
import { marca } from '../marca.ts';
import { dataHora, haQuanto } from '../tempo.ts';
import { plural } from '../texto.ts';
import type { C } from './base.ts';

export type Html = ReturnType<typeof html>;
export const VERSAO_DOS_ARQUIVOS = marca.versao;
const arquivo = (nome: string) => `/publico/${nome}?v=${VERSAO_DOS_ARQUIVOS}`;

const traco = (d: string) => raw(`<svg class="icone" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">${d}</svg>`);
export const icones = {
  hoje: traco('<path d="M2 15c3 0 3-8 6-8s3 8 6 8 3-6 5-6 2 3 3 4"/><path d="M2 20h20"/>'),
  agora: traco('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  pesquisa: traco('<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>'),
  assuntos: traco('<path d="M5 4v16M5 6h6M5 12h12M5 18h9"/><circle cx="5" cy="6" r="1.6"/><circle cx="5" cy="12" r="1.6"/><circle cx="5" cy="18" r="1.6"/>'),
  vigias: traco('<path d="M9.5 20 11 9h2l1.500 11M8 20h8M10.500 9V6h3v3"/><path d="M8 7 3 5M16 7l5-2"/>'),
  'para-mim': traco('<path d="M4 5h16l-6.500 7.500V19l-3 1.500v-8z"/>'),
  salvas: traco('<path d="M7 4h10v16l-5-4-5 4z"/>'),
  repositorios: traco('<circle cx="7" cy="5.500" r="2"/><circle cx="7" cy="18.500" r="2"/><circle cx="17" cy="8.500" r="2"/><path d="M7 7.500v9M17 10.500c0 4-10 2-10 6"/>'),
  menu: traco('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  fora: traco('<path d="M9 5H5v14h14v-4M13 5h6v6M19 5l-9 9"/>'),
};

/** Duas cheias sobre a linha do nível médio, com o facho no alto da segunda. */
export const simbolo = raw(
  '<svg class="simbolo" viewBox="0 0 40 28" width="40" height="28" aria-hidden="true"><path class="s-agua" d="M1 21C6 21 6 9 11 9s5 12 9 12S24 5 29 5s5 16 10 16v6H1z"/><path class="s-linha" d="M1 21C6 21 6 9 11 9s5 12 9 12S24 5 29 5s5 16 10 16"/><circle class="s-facho" cx="29" cy="5" r="3.600"/></svg>',
);

const RECADOS: Record<string, string> = {
  entrou: 'Conta criada. Esta é a edição mais recente.',
  saiu: 'Você saiu.',
  senha: 'Senha trocada. As outras sessões foram encerradas.',
  nome: 'Nome salvo.',
  interesses: 'Filtro salvo. As edições também marcam o que toca nele.',
  salva: 'Notícia salva para ler depois.',
  'salva-fora': 'Notícia fora das salvas.',
  'salva-lida': 'Marcada como lida.',
  'salva-volta': 'De volta para a lista de leitura.',
  repositorio: 'Repositório na lista.',
  'repositorio-fora': 'Repositório fora da lista.',
  desligada: 'Conexão desligada. O acesso dela acabou agora.',
  sessoes: 'As outras sessões foram encerradas.',
  plano: 'Plano trocado. As consultas do mês já valem.',
  cancelado: 'Cancelamento marcado para o fim do período.',
  retomado: 'A assinatura continua.',
  excluida: 'Conta apagada.',
  fonte: 'Fonte adicionada. O que ela publicou já está sendo lido.',
  'fonte-fora': 'Fonte removida.',
  'fonte-mudou': 'Fonte atualizada.',
  vigia: 'Vigia criado.',
  'vigia-fora': 'Vigia apagado.',
  'vigia-mudou': 'Vigia atualizado.',
  mensagem: 'Mensagem enviada. A resposta aparece nesta página.',
  respondida: 'Resposta enviada.',
  coleta: 'Coleta começou. Os números mudam em alguns segundos.',
  edicao: 'A edição da vez está publicada.',
  pessoa: 'Conta atualizada.',
};

export interface Pagina {
  titulo: string;
  descricao?: string;
  corpo: Html | Html[];
  /** Largura do miolo. */
  tipo?: 'site' | 'portal' | 'conta' | 'leitura';
  ativa?: string;
  status?: 200 | 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500;
  indexar?: boolean;
}

const abas = [
  ['hoje', '/hoje', 'Hoje'],
  ['para-mim', '/para-mim', 'Para mim'],
  ['agora', '/agora', 'Agora'],
  ['salvas', '/salvas', 'Salvas'],
  ['pesquisa', '/pesquisa', 'Pesquisa'],
] as const;
/** Cabem na barra só em tela larga. Nas outras ficam no menu. */
const abasDaTelaLarga = [
  ['repositorios', '/repositorios', 'Repositórios'],
  ['assuntos', '/assuntos', 'Assuntos'],
  ['vigias', '/vigias', 'Vigias'],
] as const;

function menuDaConta(u: Usuario, aqui: string): Html {
  return html`<details class="menu">
    <summary>${icones.menu}<span>${u.nome.split(' ')[0]}</span></summary>
    <div class="menu-lista">
      ${abasDaTelaLarga.map(([, href, nome]) => html`<a class="so-sem-espaco" href="${href}">${nome}</a>`)}
      <a href="/edicoes">Edições anteriores</a>
      <a href="/fontes">Fontes</a>
      <a href="/conexoes">Conexões</a>
      <a href="/conta">Conta</a>
      <a href="/suporte">Suporte</a>
      <a href="/ajuda">Ajuda</a>
      ${u.papel === 'dono' ? html`<a href="/painel">Painel</a>` : ''}
      ${botaoDeTema(aqui)}
      <form method="post" action="/sair"><button class="como-link">Sair</button></form>
    </div>
  </details>`;
}

const botaoDeTema = (aqui: string) =>
  html`<form method="post" action="/tema"><input type="hidden" name="voltar" value="${aqui}" /><button class="como-link so-claro" name="tema" value="escuro">Modo noturno</button><button class="como-link so-escuro" name="tema" value="claro">Modo claro</button></form>`;

export function pagina(c: C, p: Pagina) {
  const u = c.get('usuario');
  const tema = c.get('tema');
  const url = new URL(c.req.url);
  const aqui = url.pathname + url.search;
  const recado = RECADOS[c.req.query('ok') ?? ''];
  const portal = u && p.tipo !== 'conta';
  const titulo = p.titulo === marca.nome ? `${marca.nome}. ${marca.frase}` : `${p.titulo} · ${marca.nome}`;
  return c.html(
    html`<!doctype html>
<html lang="pt-BR"${tema ? raw(` data-tema="${tema}"`) : ''}>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${titulo}</title>
<meta name="description" content="${p.descricao ?? marca.descricao}" />
${p.indexar ? '' : html`<meta name="robots" content="noindex" />`}
<meta name="theme-color" content="#eaf3f6" media="(prefers-color-scheme: light)" />
<meta name="theme-color" content="#0e1a21" media="(prefers-color-scheme: dark)" />
<meta property="og:title" content="${titulo}" />
<meta property="og:description" content="${p.descricao ?? marca.descricao}" />
<meta property="og:image" content="${url.origin}/publico/cartao.png" />
<meta property="og:locale" content="pt_BR" />
<link rel="icon" href="${arquivo('icone.svg')}" type="image/svg+xml" />
<link rel="apple-touch-icon" href="${arquivo('icone-180.png')}" />
<link rel="manifest" href="/manifest.webmanifest" />
<link rel="preload" href="/publico/fontes/schibsted.woff2" as="font" type="font/woff2" crossorigin />
<link rel="stylesheet" href="${arquivo('estilo.css')}" />
<script src="${arquivo('app.js')}" defer></script>
</head>
<body class="${portal ? 'com-abas' : ''}">
<a class="pular" href="#conteudo">Pular para o conteúdo</a>
<header class="topo">
  <div class="topo-dentro">
    <a class="nome" href="${u ? '/hoje' : '/'}">${simbolo}<span>${marca.nome}</span></a>
    ${portal
      ? html`<nav class="abas" aria-label="Principal">${abas.map(([id, href, nome]) => html`<a href="${href}"${p.ativa === id ? raw(' aria-current="page"') : ''}>${icones[id]}<span>${nome}</span></a>`)}${abasDaTelaLarga.map(([id, href, nome]) => html`<a class="so-com-espaco" href="${href}"${p.ativa === id ? raw(' aria-current="page"') : ''}>${icones[id]}<span>${nome}</span></a>`)}</nav>${menuDaConta(u, aqui)}`
      : u
        ? html`<nav class="topo-site" aria-label="Principal"><a href="/hoje">Voltar ao portal</a></nav>`
        : html`<nav class="topo-site" aria-label="Principal"><a class="some-no-celular" href="/#o-que-e">O que é</a><a class="some-no-celular" href="/#nome">O nome</a><a class="some-no-celular" href="/planos">Planos</a><a href="/ajuda">Ajuda</a><a class="botao claro" href="/entrar">Entrar</a></nav>`}
  </div>
</header>
<main id="conteudo" class="miolo ${p.tipo ?? 'portal'}" tabindex="-1">
${recado ? html`<p class="recado" role="status">${recado}</p>` : ''}
${p.corpo}
</main>
<footer class="pe">
  <div class="pe-dentro">
    <p><strong>${marca.nome}</strong> Os resumos são escritos por inteligência artificial e podem errar. As notícias pertencem a quem publicou, e cada uma leva ao original.</p>
    <nav aria-label="Rodapé"><a href="/ajuda">Ajuda</a><a href="/planos">Planos</a><a href="/termos">Termos</a><a href="/privacidade">Privacidade</a><a href="/reembolso">Reembolso</a>${u ? '' : botaoDeTema(aqui)}</nav>
  </div>
</footer>
</body>
</html>`,
    p.status ?? 200,
  );
}

export const aviso = (texto: string | undefined, tipo: 'erro' | 'nota' = 'erro') => (texto ? html`<p class="aviso ${tipo}"${raw(tipo === 'erro' ? ' role="alert"' : '')}>${texto}</p>` : html``);

export interface CampoDeFormulario {
  nome: string;
  rotulo: string;
  tipo?: string;
  valor?: string | undefined;
  dica?: string;
  erro?: string | undefined;
  completa?: string;
  obrigatorio?: boolean;
  max?: number;
  linhas?: number;
  exemplo?: string;
}
export function campoDe(f: CampoDeFormulario): Html {
  const descreve = [f.dica && `${f.nome}-dica`, f.erro && `${f.nome}-erro`].filter(Boolean).join(' ');
  const atributos = raw(`${descreve ? ` aria-describedby="${descreve}"` : ''}${f.erro ? ' aria-invalid="true"' : ''}${f.obrigatorio === false ? '' : ' required'}${f.max ? ` maxlength="${f.max}"` : ''}`);
  return html`<div class="campo">
    <label for="${f.nome}">${f.rotulo}</label>
    ${f.dica ? html`<p class="dica" id="${f.nome}-dica">${f.dica}</p>` : ''}
    ${f.linhas
      ? html`<textarea id="${f.nome}" name="${f.nome}" rows="${f.linhas}" placeholder="${f.exemplo ?? ''}"${atributos}>${f.valor ?? ''}</textarea>`
      : html`<input id="${f.nome}" name="${f.nome}" type="${f.tipo ?? 'text'}" value="${f.valor ?? ''}" placeholder="${f.exemplo ?? ''}" autocomplete="${f.completa ?? 'off'}"${atributos} />`}
    ${f.erro ? html`<p class="erro-do-campo" id="${f.nome}-erro">${f.erro}</p>` : ''}
  </div>`;
}

export const selo = (e: Evidencia) => html`<span class="selo ${e}" title="${selos[e].explica}">${selos[e].nome}</span>`;

export interface Cartao {
  id: number | null;
  titulo: string;
  resumo: string;
  importa: string | null;
  sintese: boolean;
  evidencia: Evidencia;
  veiculos: number;
  categoria: Categoria;
  quando: string;
  fontes: FonteDoItem[];
  marcas?: string[];
  mostrarCategoria?: boolean;
  /** Sem isto o cartão sai sem o botão de salvar, como na página pública. */
  salvar?: { salva: boolean; voltar: string; lida?: boolean };
}

/** Salvar para ler depois. Funciona como formulário comum, e com JavaScript não recarrega a página. */
export const botaoDeSalvar = (id: number, titulo: string, { salva, voltar, lida }: NonNullable<Cartao['salvar']>): Html =>
  html`<form method="post" action="/historias/${id}/salvar" class="salvar"><input type="hidden" name="voltar" value="${voltar}" />${lida === undefined ? '' : html`<button class="botao claro pequeno" name="acao" value="${lida ? 'nao_lida' : 'lida'}">${lida ? 'Ler de novo' : 'Já li'}<span class="so-leitor">: ${titulo}</span></button>`}<button class="de-salvar" name="acao" value="${salva ? 'tirar' : 'salvar'}" data-salvar>${icones.salvas}<span>${salva ? 'Salva' : 'Salvar'}</span><span class="so-leitor">: ${titulo}</span></button></form>`;

const maisFontes = 3;
export function cartao(i: Cartao, agora: Date, nivel: 'h2' | 'h3' = 'h3'): Html {
  const estimada = i.fontes.length > 0 && i.fontes.every((f) => f.estimada);
  const titulo = i.id ? html`<a href="/historias/${i.id}">${i.titulo}</a>` : html`${i.titulo}`;
  const veiculos = umaPorVeiculo(i.fontes);
  const visiveis = veiculos.slice(0, maisFontes);
  const resto = veiculos.length - visiveis.length;
  return html`<article class="historia">
    <p class="sonda" title="${plural(i.veiculos, 'fonte fala disso', 'fontes falam disso')}"><span>${i.veiculos}</span><small>${i.veiculos === 1 ? 'fonte' : 'fontes'}</small></p>
    <div class="historia-texto">
      ${nivel === 'h2' ? html`<h2>${titulo}</h2>` : html`<h3>${titulo}</h3>`}
      <p class="linha-do-selo">${selo(i.evidencia)}${(i.marcas ?? []).map((m) => html`<span class="marca">${m}</span>`)}<time datetime="${i.quando}" title="${dataHora(i.quando, agora)}">${estimada ? 'visto ' : ''}${haQuanto(i.quando, agora)}</time>${i.mostrarCategoria ? html`<span>${categorias[i.categoria]}</span>` : ''}</p>
      ${i.resumo ? html`<p class="${i.sintese ? 'resumo' : 'resumo original'}">${i.resumo}</p>` : ''}
      ${i.importa ? html`<p class="importa"><strong>Por que importa</strong> ${i.importa}</p>` : ''}
      <div class="fim-da-noticia"><p class="de-onde">${visiveis.map((f) => html`<a href="${f.url}" rel="noopener nofollow" target="_blank">${f.nome}${icones.fora}</a>`)}${resto > 0 && i.id ? html`<a class="mais" href="/historias/${i.id}">e mais ${resto}</a>` : ''}</p>${i.salvar && i.id ? botaoDeSalvar(i.id, i.titulo, i.salvar) : ''}</div>
    </div>
  </article>`;
}

export const vazio = (titulo: string, texto: Html | string, acao?: Html) => html`<div class="vazio"><h2>${titulo}</h2><p>${texto}</p>${acao ?? ''}</div>`;

/** Um pedido para colar no assistente. */
export const pedidoParaCopiar = (texto: string) => html`<div class="pedido"><p>${texto}</p><button type="button" class="botao claro pequeno" data-copiar="${texto}">Copiar</button></div>`;

export const copiavel = (texto: string, rotulo = 'Copiar') => html`<div class="copiavel"><code>${texto}</code><button type="button" class="botao claro pequeno" data-copiar="${texto}">${rotulo}</button></div>`;
