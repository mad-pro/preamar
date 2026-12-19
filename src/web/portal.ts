import { Hono } from 'hono';
import { html, raw } from 'hono/html';
import { aprontar, consultar, historiaVisivel, reabrir, type HistoriaPronta } from '../busca/consultar.ts';
import { descobrirFonte } from '../coleta/descobrir.ts';
import type { Fonte } from '../coleta/coletor.ts';
import { cancelarNoFim, mudarPlano, saldoDe } from '../contas/assinaturas.ts';
import { ehPlano, planos, precoDe } from '../contas/planos.ts';
import { Aviso, campoNome, excluirConta, exportarConta, senhaConfere, trocarSenha, validar } from '../contas/usuarios.ts';
import { PEDIDO_DO_FILTRO } from '../ajuda.ts';
import { pronta } from '../edicoes/escrita.ts';
import { agoraDe, assuntosDoAcervo, daEdicao, historiasDoAssunto, mareDoDia, minhasNovidades, type AssuntoNoAcervo } from '../edicoes/leitura.ts';
import { ehPeriodo, nomesDePeriodo, proximaVez, ultimaEdicao, type Edicao, type FonteDoItem, type Historia, type ItemDeEdicao } from '../edicoes/publicar.ts';
import { categorias, type Categoria } from '../historias/categoria.ts';
import { selos } from '../historias/confianca.ts';
import { estrearVigia, filtroDosTermos, type Vigia } from '../historias/vigias.ts';
import { arrumarTermos, ehPeriodoDoFiltro, LETRAS_DO_FILTRO, paraMim, periodos, tocaNosInteresses, type PeriodoDoFiltro } from '../interesses/filtro.ts';
import { ehObjetivo, montarPrompt, objetivos } from '../interesses/prompt.ts';
import { contarSalvas, ehAcaoDeSalvar, idsSalvos, listarSalvas, mudarSalva } from '../interesses/salvas.ts';
import { marca } from '../marca.ts';
import { conexoesDe, criarChave, recursoDe, revogar } from '../oauth/servidor.ts';
import { ErroDeRede } from '../rede.ts';
import { alertasDe, licencaDe, listarRepositorios, niveis, type Repositorio } from '../repositorios/repositorios.ts';
import { dataHora, dataLocal, dataPorExtenso, dataValida, diaDaSemana, HORA, horaTexto, haQuanto, instante, partes, somarDias } from '../tempo.ts';
import { cortar, plural } from '../texto.ts';
import { caminhoSeguro, campo, dentro, depois, esquecerCookie, formulario, type Amb, type C, type Sistema } from './base.ts';
import { mare, type Marca } from './mare.ts';
import { aviso, botaoDeSalvar, campoDe, cartao as desenhar, copiavel, pagina, pedidoParaCopiar, selo, vazio, type Cartao, type Html } from './visual.ts';

export const cartaoDeItem = (i: ItemDeEdicao, marcas: string[] = []): Cartao => ({
  id: i.historia_id, titulo: i.titulo, resumo: i.resumo, importa: i.importa, sintese: i.sintese_por !== null, evidencia: i.evidencia, veiculos: i.veiculos,
  categoria: i.secao, quando: i.quando, fontes: JSON.parse(i.fontes) as FonteDoItem[], marcas,
});
const cartaoPronto = (h: HistoriaPronta, marcas: string[] = []): Cartao => ({ ...h, marcas: [...(h.propria ? ['sua fonte'] : []), ...marcas], mostrarCategoria: true });

/** A curva do dia, com as notícias mais fortes marcadas no horário em que saíram. */
export function quadroDaMare(s: Sistema, data: string, destaques: { id: number | null; titulo: string; quando: string }[] = []) {
  const agora = s.agora();
  const inicio = instante(data);
  const ate = Math.min(24, Math.max(0, (agora.getTime() - inicio.getTime()) / HORA));
  const marcas: Marca[] = destaques
    .filter((d) => d.id && dataLocal(new Date(d.quando)) === data)
    .slice(0, 4)
    .map((d) => { const p = partes(new Date(d.quando)); return { hora: p.hora + p.minuto / 60, titulo: d.titulo, href: `/historias/${d.id}` }; });
  return mare({ ...mareDoDia(s.db, inicio, agora), ate, marcas });
}

export function rotasDoPortal(s: Sistema) {
  const r = new Hono<Amb>();
  const { db } = s;
  const eu = (c: C) => c.get('usuario')!;
  for (const p of ['/hoje', '/agora', '/edicoes/*', '/edicoes', '/pesquisa', '/assuntos', '/assuntos/*', '/historias/*', '/para-mim', '/para-mim/*', '/salvas', '/repositorios', '/vigias', '/vigias/*', '/fontes', '/fontes/*', '/conexoes', '/conexoes/*', '/conta', '/conta/*', '/assinar/*', '/suporte']) r.use(p, dentro);

  /** Os cartões de uma página, cada um sabendo se já está salvo e para onde voltar. */
  const cartoes = (c: C, lista: Cartao[], nivel?: 'h2' | 'h3') => {
    const salvas = idsSalvos(db, eu(c).id);
    const voltar = daqui(c);
    return lista.map((i) => desenhar({ ...i, salvar: { salva: salvas.has(i.id ?? 0), voltar, ...i.salvar } }, s.agora(), nivel));
  };
  const daqui = (c: C) => { const u = new URL(c.req.url); u.searchParams.delete('ok'); return u.pathname + u.search; };

  /* ---------- edições ---------- */

  const corpoDaEdicao = (c: C, e: Edicao, itens: ItemDeEdicao[]): Html => {
    const u = eu(c);
    const toca = tocaNosInteresses(db, u.interesses, itens.flatMap((i) => i.historia_id ?? []));
    const marcasDe = (i: ItemDeEdicao) => [...(i.atualizacao ? ['atualização'] : []), ...(toca.has(i.historia_id ?? -1) ? ['toca nos seus interesses'] : [])];
    const destaques = itens.filter((i) => i.destaque);
    const secoes = Object.entries(Object.groupBy(itens.filter((i) => !i.destaque), (i) => i.secao)) as [Categoria, ItemDeEdicao[]][];
    const novidades = minhasNovidades(db, u.id, e);
    const semSintese = itens.filter((i) => !i.sintese_por).length;
    return html`
      ${semSintese > itens.length / 2 ? aviso('Estas notícias ainda estão sem resumo em português. Você vê o começo do texto original, com o link.', 'nota') : ''}
      <section class="secao destaques" aria-labelledby="t-destaques"><h2 id="t-destaques">Destaques</h2>${cartoes(c, destaques.map((i) => cartaoDeItem(i, marcasDe(i))))}</section>
      ${secoes.map(([nome, lista]) => html`<section class="secao" aria-labelledby="t-${nome}"><h2 id="t-${nome}">${categorias[nome]}</h2>${cartoes(c, lista.map((i) => cartaoDeItem(i, marcasDe(i))))}</section>`)}
      ${novidades.length ? html`<section class="secao" aria-labelledby="t-suas"><h2 id="t-suas">Das suas fontes</h2>${cartoes(c, novidades.map((h) => cartaoPronto(aprontar(db, h))))}</section>` : ''}`;
  };
  const numeros = (e: Edicao, itens: number) =>
    html`<p class="numeros">${plural(itens, 'notícia', 'notícias')} de ${plural(e.lidas, 'publicação lida', 'publicações lidas')} desde ${horaTexto(e.inicio)}${dataLocal(new Date(e.inicio)) === e.data ? '' : ` de ${diaDaSemana(e.inicio)}`}.</p>`;

  /** Uma linha no alto da edição que leva ao filtro. */
  const convite = (c: C) => {
    if (!eu(c).interesses) return html`<p class="depois">Quer ler menos? <a href="/para-mim">Diga o que interessa a você</a> e o resto sai da frente.</p>`;
    const { total } = paraMim(db, eu(c), s.agora());
    return html`<p class="depois"><a href="/para-mim">${total ? `${plural(total, 'notícia toca', 'notícias tocam')} no que interessa a você` : 'Nada toca nos seus interesses'}</a> nas últimas 24 horas.</p>`;
  };

  r.get('/hoje', (c) => {
    const agora = s.agora();
    const hoje = dataLocal(agora);
    const e = ultimaEdicao(db);
    const proxima = proximaVez(agora);
    if (!e) {
      return pagina(c, {
        titulo: 'Hoje', ativa: 'hoje',
        corpo: html`<header class="cabeca"><h1>Ainda sem edição</h1><p class="numeros">A próxima sai às ${horaTexto(proxima.fim)}.</p></header>${quadroDaMare(s, hoje)}
          ${vazio('A primeira edição está a caminho', eu(c).papel === 'dono' ? 'Se o servidor acabou de ligar, a coleta leva alguns segundos. Você também pode pedir agora pelo painel.' : 'Enquanto isso, veja o que já entrou.', html`<a class="botao" href="${eu(c).papel === 'dono' ? '/painel' : '/agora'}">${eu(c).papel === 'dono' ? 'Abrir o painel' : 'Ver o que entrou'}</a>`)}`,
      });
    }
    const { itens, anterior } = daEdicao(db, e.data, e.periodo)!;
    const depoisDela = agoraDe(db, eu(c).id, agora, { limite: 1 }).total;
    return pagina(c, {
      titulo: nomesDePeriodo[e.periodo], ativa: 'hoje',
      corpo: html`<header class="cabeca">
          <p class="dia">${diaDaSemana(e.data)}, ${dataPorExtenso(e.data)}</p>
          <h1>${nomesDePeriodo[e.periodo]}</h1>
          ${numeros(e, itens.length)}
        </header>
        ${quadroDaMare(s, hoje, itens.filter((i) => i.destaque).map((i) => ({ id: i.historia_id, titulo: i.titulo, quando: i.quando })))}
        ${depoisDela ? html`<p class="depois"><a href="/agora">${plural(depoisDela, 'notícia entrou', 'notícias entraram')} depois desta edição</a>. A próxima sai às ${horaTexto(proxima.fim)}.</p>` : html`<p class="depois">A próxima edição sai às ${horaTexto(proxima.fim)}.</p>`}
        ${convite(c)}
        ${corpoDaEdicao(c, e, itens)}
        <nav class="passos" aria-label="Edições">${anterior ? html`<a href="/edicoes/${anterior.data}/${anterior.periodo}">Edição anterior</a>` : html`<span></span>`}<a href="/edicoes">Todas as edições</a></nav>`,
    });
  });

  r.get('/edicoes', (c) => {
    const por = 30;
    const pag = Math.max(1, Number(c.req.query('pagina')) || 1);
    const lista = db.todos<Edicao & { manchete: string | null; itens: number }>(
      `select e.*, (select titulo from edicao_itens where edicao_id = e.id and posicao = 1) manchete, (select count(*) from edicao_itens where edicao_id = e.id) itens from edicoes e order by fim desc limit ? offset ?`, por + 1, (pag - 1) * por,
    );
    const dias = Object.entries(Object.groupBy(lista.slice(0, por), (e) => e.data)) as [string, typeof lista][];
    return pagina(c, {
      titulo: 'Edições anteriores', tipo: 'leitura',
      corpo: html`<header class="cabeca"><h1>Edições</h1><p class="numeros">Cada edição fica como saiu, mesmo que a notícia mude depois.</p></header>
        ${dias.length ? dias.map(([dia, es]) => html`<section class="dia-do-arquivo"><h2>${diaDaSemana(dia)}, ${dataPorExtenso(dia)}</h2><ul>${es.map((e) => html`<li><a href="/edicoes/${e.data}/${e.periodo}"><strong>${e.periodo === 'manha' ? 'Manhã, 7h' : 'Noite, 18h'}</strong><span>${e.manchete}</span><small>${plural(e.itens, 'notícia', 'notícias')}</small></a></li>`)}</ul></section>`) : vazio('Nenhuma edição ainda', 'As edições saem às 7h e às 18h de Brasília.')}
        ${paginacao('/edicoes', pag, lista.length > por)}`,
    });
  });

  r.get('/edicoes/:data/:periodo', (c) => {
    const { data, periodo } = c.req.param();
    const achada = dataValida(data) && ehPeriodo(periodo) ? daEdicao(db, data, periodo) : null;
    if (!achada) return c.notFound();
    const { edicao: e, itens, anterior, seguinte } = achada;
    return pagina(c, {
      titulo: `${nomesDePeriodo[e.periodo]}, ${dataPorExtenso(e.data)}`,
      corpo: html`<header class="cabeca"><p class="dia">${diaDaSemana(e.data)}, ${dataPorExtenso(e.data)}</p><h1>${nomesDePeriodo[e.periodo]}</h1>${numeros(e, itens.length)}</header>
        ${corpoDaEdicao(c, e, itens)}
        <nav class="passos" aria-label="Edições">${anterior ? html`<a href="/edicoes/${anterior.data}/${anterior.periodo}">Edição anterior</a>` : html`<span></span>`}${seguinte ? html`<a href="/edicoes/${seguinte.data}/${seguinte.periodo}">Edição seguinte</a>` : html`<a href="/hoje">Hoje</a>`}</nav>`,
    });
  });

  r.get('/agora', (c) => {
    const agora = s.agora();
    const { desde, historias, total } = agoraDe(db, eu(c).id, agora, { limite: 30 });
    const proxima = proximaVez(agora);
    const toca = tocaNosInteresses(db, eu(c).interesses, historias.map((h) => h.id));
    const lida = db.um<{ fim: string | null }>("select max(fim) fim from execucoes where tarefa = 'coleta' and situacao = 'ok'")?.fim;
    return pagina(c, {
      titulo: 'Agora', ativa: 'agora',
      corpo: html`<header class="cabeca"><h1>Agora</h1><p class="numeros">O que entrou desde ${dataHora(desde, agora)}, do mais importante para o menos. ${lida ? `Última leitura das fontes: ${haQuanto(lida, agora)}.` : ''} A próxima edição sai às ${horaTexto(proxima.fim)}.</p></header>
        ${historias.length ? html`<section class="secao">${cartoes(c, historias.map((h) => cartaoPronto(aprontar(db, h), toca.has(h.id) ? ['toca nos seus interesses'] : [])), 'h2')}</section>${total > historias.length ? html`<p class="numeros">Mostrando ${historias.length} de ${total}.</p>` : ''}` : vazio('Maré baixa', 'Nada de novo desde a última edição.', html`<a class="botao" href="/hoje">Ler a edição</a>`)}`,
    });
  });

  r.get('/historias/:id', (c) => {
    const h = /^\d+$/.test(c.req.param('id')) ? historiaVisivel(db, eu(c).id, Number(c.req.param('id'))) : undefined;
    if (!h) return c.notFound();
    const agora = s.agora();
    const p = aprontar(db, h);
    const assuntos = db.todos<{ chave: string; nome: string }>('select a.chave, a.nome from assuntos a join historias_assuntos x on x.assunto_id = a.id where x.historia_id = ? order by a.nome', h.id);
    const edicoes = db.todos<Edicao>('select distinct e.* from edicoes e join edicao_itens i on i.edicao_id = e.id where i.historia_id = ? order by e.fim', h.id);
    const emOrdem = [...p.fontes].sort((a, b) => a.quando.localeCompare(b.quando));
    return pagina(c, {
      titulo: cortar(p.titulo, 70), tipo: 'leitura',
      corpo: html`<article class="uma-historia">
        <p class="dia">${categorias[p.categoria]}</p>
        <h1>${p.titulo}</h1>
        <p class="linha-do-selo">${selo(p.evidencia)}<time datetime="${p.quando}">${dataHora(p.quando, agora)}</time></p>
        ${p.resumo ? html`<p class="${p.sintese ? 'resumo' : 'resumo original'}">${p.resumo}</p>` : ''}
        ${p.sintese ? '' : html`<p class="miudo">Trecho do texto original. O resumo em português ainda não foi escrito.</p>`}
        ${p.importa ? html`<p class="importa"><strong>Por que importa</strong> ${p.importa}</p>` : ''}
        ${botaoDeSalvar(p.id, p.titulo, { salva: idsSalvos(db, eu(c).id).has(p.id), voltar: daqui(c) })}
        <section class="porque"><h2>${selos[p.evidencia].nome}</h2><p>${selos[p.evidencia].explica} <a href="/ajuda/selos">Como o selo é calculado</a></p></section>
        <section><h2>Quem publicou, em ordem</h2><ol class="fio">${emOrdem.map((f) => html`<li><time datetime="${f.quando}">${f.estimada ? 'visto em ' : ''}${dataHora(f.quando, agora)}</time><a href="${f.url}" rel="noopener nofollow" target="_blank"><strong>${f.nome}</strong><span>${f.titulo}</span></a>${f.discussao ? html`<a class="conversa" href="${f.discussao}" rel="noopener nofollow" target="_blank">Ver a conversa</a>` : ''}</li>`)}</ol></section>
        ${assuntos.length ? html`<section><h2>Assuntos</h2><p class="etiquetas">${assuntos.map((a) => html`<a href="/assuntos/${a.chave}">${a.nome}</a>`)}</p></section>` : ''}
        ${edicoes.length ? html`<p class="miudo">Saiu em: ${edicoes.map((e, i) => html`${i ? ', ' : ''}<a href="/edicoes/${e.data}/${e.periodo}">${nomesDePeriodo[e.periodo].toLowerCase()} de ${dataPorExtenso(e.data)}</a>`)}.</p>` : ''}
      </article>`,
    });
  });

  r.post('/historias/:id/salvar', async (c) => {
    const id = /^\d+$/.test(c.req.param('id')) ? Number(c.req.param('id')) : 0;
    const f = await formulario(c);
    const acao = campo(f, 'acao');
    if (!ehAcaoDeSalvar(acao) || !historiaVisivel(db, eu(c).id, id)) return c.notFound();
    mudarSalva(db, eu(c).id, id, acao, s.agora());
    if (c.req.header('accept') === 'application/json') return c.json({ salva: acao !== 'tirar' });
    return depois(c, caminhoSeguro(campo(f, 'voltar'), '/salvas'), { salvar: 'salva', tirar: 'salva-fora', lida: 'salva-lida', nao_lida: 'salva-volta' }[acao]);
  });

  r.get('/salvas', (c) => {
    const lidas = c.req.query('ver') === 'lidas';
    const n = contarSalvas(db, eu(c).id);
    const hs = listarSalvas(db, eu(c).id, lidas);
    return pagina(c, {
      titulo: lidas ? 'Salvas já lidas' : 'Salvas', ativa: 'salvas',
      corpo: html`<header class="cabeca"><h1>Salvas</h1><p class="numeros">O que você guardou para ler com calma.</p></header>
        ${trocas('Salvas', [['/salvas', `Para ler (${n.paraLer})`, !lidas], ['/salvas?ver=lidas', `Lidas (${n.lidas})`, lidas]])}
        ${!lidas && hs.length ? html`<p class="lado-a-lado"><a class="botao claro" href="/para-mim/prompt?de=salvas">Gerar prompt com estas</a></p>` : ''}
        ${hs.length
          ? html`<section class="secao">${cartoes(c, hs.map((h) => ({ ...cartaoPronto(aprontar(db, h)), salvar: { salva: true, voltar: daqui(c), lida: lidas } })), 'h2')}</section>`
          : lidas ? vazio('Nenhuma lida ainda', 'Quando você marcar uma notícia salva como lida, ela vem para cá.') : vazio('Nada para ler', 'Use o botão Salvar em qualquer notícia. Ela espera aqui até você ler.', html`<a class="botao" href="/hoje">Abrir a edição</a>`)}`,
    });
  });

  /* ---------- para mim ---------- */

  const trocas = (nome: string, itens: [href: string, texto: string, aqui: boolean][]) =>
    html`<nav class="trocas" aria-label="${nome}">${itens.map(([href, texto, aqui]) => html`<a href="${href}"${raw(aqui ? ' aria-current="page"' : '')}>${texto}</a>`)}</nav>`;
  const formularioDoFiltro = (c: C, voltar: string) => html`<form method="post" action="/conta/interesses" class="formulario"><input type="hidden" name="voltar" value="${voltar}" />
    ${campoDe({ nome: 'interesses', rotulo: 'O que interessa', valor: eu(c).interesses, linhas: 8, max: LETRAS_DO_FILTRO, obrigatorio: false, dica: 'Temas, ferramentas e empresas, separados por vírgula. Cada termo vale como expressão exata. Um asterisco na frente marca prioridade.', exemplo: '*Claude Code, notas fiscais, automação' })}
    ${campoDe({ nome: 'ruido', rotulo: 'O que é ruído', valor: eu(c).ruido, linhas: 5, max: LETRAS_DO_FILTRO, obrigatorio: false, dica: 'A notícia com um destes termos no título ou no resumo fica escondida, a não ser que toque numa prioridade.', exemplo: 'ações, processo, celebridade' })}
    <button class="botao">Salvar filtro</button></form>`;
  const periodoPedido = (c: C): PeriodoDoFiltro => { const p = c.req.query('de'); return ehPeriodoDoFiltro(p) ? p : 'dia'; };

  r.get('/para-mim', (c) => {
    const u = eu(c);
    if (!u.interesses) {
      return pagina(c, {
        titulo: 'Para mim', ativa: 'para-mim',
        corpo: html`<header class="cabeca"><h1>Para mim</h1><p class="numeros">Diga o que interessa e o que é ruído. O ${marca.nome} separa as notícias e monta um prompt para o seu assistente ler no seu lugar.</p></header>
          <section class="novo"><h2>Monte seu filtro</h2>${formularioDoFiltro(c, '/para-mim')}</section>
          <section><h2>Ou peça ao seu assistente</h2><p class="apoio">Com o ${marca.nome} <a href="/conexoes">conectado</a>, ele monta a lista a partir do que já sabe do seu trabalho.</p>${pedidoParaCopiar(PEDIDO_DO_FILTRO)}</section>`,
      });
    }
    const agora = s.agora();
    const periodo = periodoPedido(c);
    const f = paraMim(db, u, agora, periodo);
    const marcasDe = (i: (typeof f.itens)[number]) => [...i.motivos.slice(0, 3), ...(i.anteriores ? [`e mais ${plural(i.anteriores, 'versão', 'versões')}`] : [])];
    return pagina(c, {
      titulo: 'Para mim', ativa: 'para-mim',
      corpo: html`<header class="cabeca"><h1>Para mim</h1><p class="numeros">${plural(f.total, 'notícia toca', 'notícias tocam')} no que interessa a você, de ${f.lidas} nas últimas ${periodos[periodo].nome}.${f.total > f.itens.length ? ` Estas são as ${f.itens.length} mais importantes.` : ''}</p></header>
        ${trocas('Período', Object.entries(periodos).map(([k, p]) => [`/para-mim?de=${k}`, p.nome, k === periodo]))}
        <p class="lado-a-lado"><a class="botao" href="/para-mim/prompt?de=${periodo}">Gerar prompt</a><a class="botao claro" href="#ajustar">Ajustar filtro</a></p>
        ${f.itens.length ? html`<section class="secao" aria-label="Do seu filtro">${cartoes(c, f.itens.map((i) => cartaoPronto(aprontar(db, i.historia), marcasDe(i))), 'h2')}</section>` : vazio('Nada do seu filtro agora', 'Olhe um período maior ou some termos à lista.')}
        ${f.grandes.length ? html`<section class="secao" aria-labelledby="t-grandes"><h2 id="t-grandes">Fora da sua lista, mas grandes</h2>${cartoes(c, f.grandes.map((h) => cartaoPronto(aprontar(db, h))))}</section>` : ''}
        <section class="perguntas"><h2>O que ficou de fora</h2>
          ${f.ruido.length ? html`<details><summary>${plural(f.ruido.length, 'notícia escondida', 'notícias escondidas')} por ser ruído</summary><ul class="escondidas">${f.ruido.slice(0, 40).map(({ historia: h, termo }) => html`<li><a href="/historias/${h.id}">${h.sintese_titulo ?? h.titulo}</a> <small>por causa de "${termo}"</small></li>`)}</ul></details>` : html`<p class="apoio">Nenhuma notícia foi escondida como ruído.</p>`}
          <p class="apoio">O que não toca na sua lista continua em <a href="/hoje">Hoje</a> e em <a href="/agora">Agora</a>.</p></section>
        <section class="novo" id="ajustar"><h2>Ajustar filtro</h2>${formularioDoFiltro(c, `/para-mim?de=${periodo}`)}</section>`,
    });
  });

  r.get('/para-mim/prompt', (c) => {
    const u = eu(c);
    const agora = s.agora();
    const salvas = c.req.query('de') === 'salvas';
    const periodo = periodoPedido(c);
    const pedido = c.req.query('para');
    const objetivo = ehObjetivo(pedido) ? pedido : 'resumo';
    const f = salvas || !u.interesses ? null : paraMim(db, u, agora, periodo);
    const itens = f ? f.itens.map((i) => pronta(aprontar(db, i.historia), [`toca em ${i.motivos.join(', ')}`])) : salvas ? listarSalvas(db, u.id, false, 40).map((h) => pronta(aprontar(db, h))) : [];
    const grandes = f ? f.grandes.map((h) => pronta(aprontar(db, h))) : [];
    const prompt = itens.length || grandes.length ? montarPrompt({ gosto: u, objetivo, itens, grandes, agora }) : null;
    const opcao = (nome: string, valor: string, texto: string, certa: boolean) => html`<label><input type="radio" name="${nome}" value="${valor}"${raw(certa ? ' checked' : '')} /><span>${texto}</span></label>`;
    return pagina(c, {
      titulo: 'Gerar prompt', ativa: salvas ? 'salvas' : 'para-mim',
      corpo: html`<header class="cabeca"><p class="dia"><a href="${salvas ? '/salvas' : '/para-mim'}">${salvas ? 'Salvas' : 'Para mim'}</a></p><h1>Gerar prompt</h1><p class="numeros">Um pedido pronto, com as notícias dentro. Copie e cole no assistente que você usa, e ele lê no seu lugar.</p></header>
        <form method="get" action="/para-mim/prompt" class="formulario de-prompt">
          <fieldset class="escolhas"><legend>O que você quer</legend>${Object.entries(objetivos).map(([k, o]) => opcao('para', k, o.nome, k === objetivo))}</fieldset>
          <fieldset class="escolhas"><legend>Com quais notícias</legend>${Object.entries(periodos).map(([k, p]) => opcao('de', k, `Do meu filtro, últimas ${p.nome}`, !salvas && k === periodo))}${opcao('de', 'salvas', 'As que salvei para ler', salvas)}</fieldset>
          <button class="botao claro">Montar de novo</button></form>
        ${prompt
          ? html`<section class="prompt-pronto"><div class="lado-a-lado"><h2><label for="prompt">Prompt pronto</label></h2><button type="button" class="botao" data-copiar-de="prompt">Copiar prompt</button></div><p class="apoio">${plural(itens.length + grandes.length, 'notícia', 'notícias')}, cerca de ${(Math.ceil(prompt.split(/\s+/).length / 100) * 100).toLocaleString('pt-BR')} palavras.</p><textarea id="prompt" rows="18" readonly>${prompt}</textarea></section>`
          : salvas ? vazio('Você não tem notícia para ler', 'Salve algumas e volte aqui.', html`<a class="botao" href="/hoje">Abrir a edição</a>`)
            : !u.interesses ? vazio('Falta o seu filtro', 'O prompt usa as notícias que tocam no que interessa a você.', html`<a class="botao" href="/para-mim">Montar meu filtro</a>`)
              : vazio('Nada do seu filtro neste período', 'Escolha um período maior ou some termos à lista.')}`,
    });
  });

  /* ---------- repositórios ---------- */

  const fichaDoRepositorio = (x: Repositorio, agora: Date) => html`<article class="repositorio">
    <h3><a href="https://github.com/${x.nome}" rel="noopener nofollow" target="_blank">${x.nome}</a></h3>
    <p class="linha-do-selo">${[x.linguagem, licencaDe(x), x.estrelas !== null && plural(x.estrelas, 'estrela', 'estrelas'), x.enviado_em && `mexido ${haQuanto(x.enviado_em, agora)}`].filter(Boolean).map((t) => html`<span>${t}</span>`)}</p>
    <p class="resumo">${x.por_que}</p>
    ${x.descricao ? html`<p class="miudo">O projeto se descreve assim: ${x.descricao}</p>` : ''}
    ${alertasDe(x, agora).map((a) => html`<p class="alerta">${a}</p>`)}</article>`;

  r.get('/repositorios', (c) => {
    const agora = s.agora();
    const por = Object.groupBy(listarRepositorios(db), (x) => x.nivel);
    const dono = eu(c).papel === 'dono';
    return pagina(c, {
      titulo: 'Repositórios', ativa: 'repositorios',
      corpo: html`<header class="cabeca"><h1>Repositórios</h1><p class="numeros">Projetos de IA de código aberto escolhidos à mão, com o motivo de cada um. Estrelas, licença e data vêm do GitHub uma vez por dia.</p></header>
        ${dono ? html`<p class="lado-a-lado"><a class="botao claro" href="/painel/repositorios">Adicionar ou tirar</a></p>` : ''}
        ${por.a_fundo || por.conhecer
          ? Object.entries(niveis).map(([k, n]) => { const xs = por[k as keyof typeof niveis]; return xs ? html`<section class="secao" aria-labelledby="t-${k}"><h2 id="t-${k}">${n.nome}</h2><p class="apoio">${n.explica}</p>${xs.map((x) => fichaDoRepositorio(x, agora))}</section>` : ''; })
          : vazio('Nenhum repositório ainda', dono ? 'Peça ao seu assistente para adicionar um, ou use o painel.' : 'Quando a equipe escolher o primeiro, ele aparece aqui.')}`,
    });
  });

  /* ---------- pesquisa e assuntos ---------- */

  const linhaDoSaldo = (c: C) => {
    const x = saldoDe(db, eu(c).id, s.agora());
    return html`<p class="saldo"><strong>${x.restam}</strong> de ${x.plano.consultas} consultas livres até ${dataPorExtenso(x.renovaEm)}. Só gasta quando encontra.</p>`;
  };
  const formularioDePesquisa = (valor = '', de = '', ate = '') => html`<form method="post" action="/pesquisa" class="pesquisa" role="search">
      <label for="pergunta">O que você quer saber?</label>
      <div class="pesquisa-linha"><input id="pergunta" name="pergunta" type="search" value="${valor}" maxlength="500" required placeholder="Ex.: regulação de IA no Brasil desde novembro" autocomplete="off" /><button class="botao">Pesquisar</button></div>
      <details${de || ate ? html` open` : ''}><summary>Escolher período</summary><div class="datas"><label>De <input type="date" name="de" value="${de}" /></label><label>Até <input type="date" name="ate" value="${ate}" /></label></div></details>
    </form>`;

  r.get('/pesquisa', (c) => {
    const agora = s.agora();
    const codigo = c.req.query('c');
    const feita = codigo ? reabrir(db, eu(c).id, codigo, Number(c.req.query('pagina')) || 1, agora) : null;
    if (codigo && !feita) return c.notFound();
    const original = codigo ? db.um<{ creditos: number; cobertura: number; chave: string; de: string | null; ate: string | null }>('select creditos, cobertura, chave, de, ate from consultas where codigo = ?', codigo) : undefined;
    const recentes = db.todos<{ codigo: string; pergunta: string; criada_em: string }>(
      "select codigo, pergunta, max(criada_em) criada_em from consultas where usuario_id = ? and cobertura = 1 and resultados <> '[]' group by chave order by criada_em desc limit 8", eu(c).id,
    );
    const semSaldo = feita && original!.cobertura && !feita.itens.length;
    const semAssunto = feita && original!.chave.startsWith('[[],');
    return pagina(c, {
      titulo: 'Pesquisa', ativa: 'pesquisa',
      corpo: html`<header class="cabeca"><h1>Pesquisa</h1></header>${formularioDePesquisa(feita?.pergunta)}${linhaDoSaldo(c)}
        ${!feita
          ? recentes.length ? html`<section class="lista-simples"><h2>Suas pesquisas</h2><ul>${recentes.map((q) => html`<li><a href="/pesquisa?c=${q.codigo}">${q.pergunta}</a> <small>${haQuanto(q.criada_em, agora)}</small></li>`)}</ul></section>` : html`<p class="apoio">Pergunte do seu jeito, com o nome da empresa, do produto ou do tema. Para o geral do dia, a <a href="/hoje">edição</a> não gasta consulta.</p>`
          : semAssunto ? vazio('Faltou o assunto', 'Cite um tema, empresa, produto ou pessoa. Nenhuma consulta foi gasta.')
          : semSaldo ? vazio('Suas consultas acabaram', html`Encontrei notícias sobre isso, mas o plano ${feita.saldo.plano.nome} já usou as ${feita.saldo.plano.consultas} do mês. Elas renovam em ${dataPorExtenso(feita.saldo.renovaEm)}.`, html`<a class="botao" href="/planos">Ver planos</a>`)
          : !feita.itens.length ? vazio('Não encontrei nada sobre isso', html`Nenhuma consulta foi gasta. Tente o nome exato do produto, um período maior ou uma pergunta de cada vez.`, html`<a class="botao claro" href="/suporte?consulta=${codigo}">Avisar que faltou</a>`)
          : html`<section class="secao"><h2>${plural(feita.total, 'notícia', 'notícias')}${feita.periodo.de ? ` desde ${dataPorExtenso(dataLocal(feita.periodo.de))}` : ''}${feita.periodo.ate ? ` até ${dataPorExtenso(dataLocal(feita.periodo.ate))}` : ''}</h2>${cartoes(c, feita.itens.map((h) => cartaoPronto(h)))}</section>${paginacao(`/pesquisa?c=${codigo}`, feita.pagina, feita.pagina < feita.paginas)}`}`,
    });
  });

  r.post('/pesquisa', async (c) => {
    const f = await formulario(c);
    const [pergunta, de, ate] = [campo(f, 'pergunta').trim(), campo(f, 'de'), campo(f, 'ate')];
    if (!pergunta) return c.redirect('/pesquisa', 303);
    const periodo = { de: dataValida(de) ? instante(de) : undefined, ate: dataValida(ate) ? new Date(instante(somarDias(ate, 1)).getTime() - 1) : undefined };
    const x = consultar(db, eu(c).id, { pergunta, canal: 'portal', ...periodo }, s.agora());
    return c.redirect(`/pesquisa?c=${x.codigo}`, 303);
  });

  const tipos: Record<string, string> = { empresa: 'Empresas', produto: 'Produtos', pessoa: 'Pessoas', tema: 'Temas' };
  r.get('/assuntos', (c) => {
    const grupos = Object.groupBy(assuntosDoAcervo(db, eu(c).id), (a) => a.tipo) as Record<string, AssuntoNoAcervo[]>;
    return pagina(c, {
      titulo: 'Assuntos', ativa: 'assuntos',
      corpo: html`<header class="cabeca"><h1>Assuntos</h1><p class="numeros">A história de cada um, em ordem de data. Não gasta consulta.</p></header>
        ${Object.keys(grupos).length ? Object.entries(tipos).filter(([t]) => grupos[t]?.length).map(([t, nome]) => html`<section class="bloco-assuntos"><h2>${nome}</h2><ul class="assuntos">${grupos[t]!.map((a) => html`<li><a href="/assuntos/${a.chave}"><span>${a.nome}</span><i>${a.total}</i></a></li>`)}</ul></section>`) : vazio('Nenhum assunto ainda', 'Eles aparecem depois da primeira coleta.')}`,
    });
  });

  r.get('/assuntos/:chave', (c) => {
    const a = db.um<AssuntoNoAcervo>('select * from assuntos where chave = ?', c.req.param('chave'));
    if (!a) return c.notFound();
    const por = 30;
    const pag = Math.max(1, Number(c.req.query('pagina')) || 1);
    const { historias, total } = historiasDoAssunto(db, eu(c).id, a.id, { limite: por, pular: (pag - 1) * por });
    const dias = Object.entries(Object.groupBy(historias, (h) => dataLocal(new Date(h.primeira_em)))) as [string, Historia[]][];
    return pagina(c, {
      titulo: a.nome, ativa: 'assuntos',
      corpo: html`<header class="cabeca"><p class="dia"><a href="/assuntos">Assuntos</a></p><h1>${a.nome}</h1><p class="numeros">${plural(total, 'notícia', 'notícias')}, da mais nova para a mais antiga.</p></header>
        ${dias.map(([dia, hs]) => html`<section class="secao dia-do-fio"><h2>${dataPorExtenso(dia)}</h2>${cartoes(c, hs.map((h) => cartaoPronto(aprontar(db, h))))}</section>`)}
        ${dias.length ? '' : vazio('Nada por aqui', 'Este assunto ainda não tem notícia visível para você.')}
        ${paginacao(`/assuntos/${a.chave}`, pag, pag * por < total)}`,
    });
  });

  /* ---------- vigias ---------- */

  const telaDeVigias = (c: C, erro?: Aviso, valores: Record<string, unknown> = {}) => {
    const { plano } = saldoDe(db, eu(c).id, s.agora());
    const lista = db.todos<Vigia & { novos: number; total: number }>(
      'select v.*, (select count(*) from achados where vigia_id = v.id and visto_em is null) novos, (select count(*) from achados where vigia_id = v.id) total from vigias v where usuario_id = ? order by nome', eu(c).id,
    );
    const ativos = lista.filter((v) => v.ativa).length;
    return pagina(c, {
      titulo: 'Vigias', ativa: 'vigias', status: erro ? 422 : 200,
      corpo: html`<header class="cabeca"><h1>Vigias</h1><p class="numeros">Escolha um tema e o vigia separa o que citar ele, a cada coleta.${plano.vigias ? ` Você usa ${ativos} de ${plano.vigias}.` : ''}</p></header>
        ${lista.length ? html`<ul class="itens">${lista.map((v) => html`<li><div><a href="/vigias/${v.id}"><strong>${v.nome}</strong></a>${v.novos ? html`<span class="marca">${plural(v.novos, 'novo', 'novos')}</span>` : ''}<p>${v.termos}</p><small>${plural(v.total, 'achado', 'achados')}${v.ativa ? '' : ', pausado'}</small></div>
          <form method="post" action="/vigias/${v.id}" class="acoes"><button class="botao claro pequeno" name="acao" value="${v.ativa ? 'pausar' : 'ligar'}">${v.ativa ? 'Pausar' : 'Ligar'}</button><button class="botao claro pequeno perigo" name="acao" value="apagar" data-confirma="Apagar o vigia ${v.nome}? A lista de achados dele some junto.">Apagar</button></form></li>`)}</ul>` : ''}
        ${plano.vigias === 0
          ? vazio('Vigias fazem parte dos planos pagos', html`O plano ${plano.nome} não tem vigias. No ${planos.costa.nome} cabem ${planos.costa.vigias}.`, html`<a class="botao" href="/planos">Ver planos</a>`)
          : ativos >= plano.vigias
            ? aviso(`Você já usa os ${plano.vigias} vigias do plano ${plano.nome}. Pause ou apague um para criar outro.`, 'nota')
            : html`<section class="novo"><h2>Novo vigia</h2>${aviso(erro && !erro.campo ? erro.message : undefined)}<form method="post" action="/vigias" class="formulario">
              ${campoDe({ nome: 'nome', rotulo: 'Nome', valor: campo(valores, 'nome'), exemplo: 'Nota fiscal', max: 60, erro: erro?.campo === 'nome' ? erro.message : undefined })}
              ${campoDe({ nome: 'termos', rotulo: 'Termos, separados por vírgula', valor: campo(valores, 'termos'), exemplo: 'nota fiscal, NF-e, Receita Federal', dica: 'Cada termo vale como expressão inteira. Basta um aparecer.', max: 400, erro: erro?.campo === 'termos' ? erro.message : undefined })}
              <button class="botao">Criar vigia</button></form></section>`}`,
    });
  };
  r.get('/vigias', (c) => telaDeVigias(c));
  r.post('/vigias', async (c) => {
    const f = await formulario(c);
    const nome = campo(f, 'nome').trim().slice(0, 60);
    const termos = campo(f, 'termos').replace(/\s+/g, ' ').trim().slice(0, 400);
    const { plano } = saldoDe(db, eu(c).id, s.agora());
    const falha = (t: string, onde?: string) => telaDeVigias(c, new Aviso(t, onde), f);
    if (nome.length < 2) return falha('Dê um nome com 2 letras ou mais.', 'nome');
    if (!filtroDosTermos(termos)) return falha('Escreva pelo menos um termo.', 'termos');
    if (db.um('select 1 from vigias where usuario_id = ? and nome = ?', eu(c).id, nome)) return falha('Você já tem um vigia com esse nome.', 'nome');
    const id = db.transacao(() => {
      if (db.um<{ n: number }>('select count(*) n from vigias where usuario_id = ? and ativa = 1', eu(c).id)!.n >= plano.vigias) return 0;
      const novo = db.rodar('insert into vigias (usuario_id, nome, termos, criada_em) values (?, ?, ?, ?)', eu(c).id, nome, termos, s.agora()).id;
      estrearVigia(db, novo, s.agora());
      return novo;
    });
    return id ? depois(c, `/vigias/${id}`, 'vigia') : falha(`O plano ${plano.nome} não tem mais vagas de vigia.`);
  });
  r.get('/vigias/:id', (c) => {
    const v = db.um<Vigia>('select * from vigias where id = ? and usuario_id = ?', Number(c.req.param('id')) || 0, eu(c).id);
    if (!v) return c.notFound();
    const agora = s.agora();
    const hs = db.todos<Historia & { novo: number }>('select h.*, a.visto_em is null novo from achados a join historias h on h.id = a.historia_id where a.vigia_id = ? order by h.ultima_em desc limit 60', v.id);
    db.rodar('update achados set visto_em = ? where vigia_id = ? and visto_em is null', agora, v.id);
    return pagina(c, {
      titulo: v.nome, ativa: 'vigias',
      corpo: html`<header class="cabeca"><p class="dia"><a href="/vigias">Vigias</a></p><h1>${v.nome}</h1><p class="numeros">Termos: ${v.termos}${v.ativa ? '' : '. Pausado.'}</p></header>
        ${hs.length ? html`<section class="secao">${cartoes(c, hs.map((h) => cartaoPronto(aprontar(db, h), h.novo ? ['novo'] : [])), 'h2')}</section>` : vazio('Nada ainda', 'Quando uma notícia citar um dos termos, ela aparece aqui.')}`,
    });
  });
  r.post('/vigias/:id', async (c) => {
    const id = Number(c.req.param('id')) || 0;
    const v = db.um<Vigia>('select * from vigias where id = ? and usuario_id = ?', id, eu(c).id);
    if (!v) return c.notFound();
    const acao = campo(await formulario(c), 'acao');
    if (acao === 'apagar') {
      db.rodar('delete from vigias where id = ?', id);
      return depois(c, '/vigias', 'vigia-fora');
    }
    if (acao === 'ligar') {
      const { plano } = saldoDe(db, eu(c).id, s.agora());
      if (!v.ativa && db.um<{ n: number }>('select count(*) n from vigias where usuario_id = ? and ativa = 1', eu(c).id)!.n >= plano.vigias) return telaDeVigias(c, new Aviso(`O plano ${plano.nome} não tem mais vagas de vigia.`));
    }
    db.rodar('update vigias set ativa = ? where id = ?', acao === 'ligar', id);
    return depois(c, '/vigias', 'vigia-mudou');
  });

  /* ---------- fontes próprias ---------- */

  const telaDeFontes = (c: C, erro?: string, valor = '') => {
    const agora = s.agora();
    const { plano } = saldoDe(db, eu(c).id, agora);
    const minhas = db.todos<Fonte & { n: number }>('select f.*, (select count(*) from publicacoes where fonte_id = f.id and ignorada = 0) n from fontes f where usuario_id = ? order by nome', eu(c).id);
    const gerais = db.todos<Fonte>('select * from fontes where usuario_id is null and ativa = 1 order by nome collate nocase');
    const niveis = { oficial: 'Quem faz', pesquisa: 'Quem pesquisa', imprensa: 'Quem noticia', comunidade: 'Quem comenta' } as const;
    const ativas = minhas.filter((f) => f.ativa).length;
    return pagina(c, {
      titulo: 'Fontes', status: erro ? 422 : 200,
      corpo: html`<header class="cabeca"><h1>Fontes</h1><p class="numeros">O ${marca.nome} lê ${gerais.length} fontes para todo mundo.${plano.fontes ? ` Você pode somar até ${plano.fontes} suas, e só você vê o que vem delas.` : ''}</p></header>
        ${minhas.length ? html`<section><h2>Suas fontes</h2><ul class="itens">${minhas.map((f) => html`<li><div><a href="${f.site}" rel="noopener nofollow" target="_blank"><strong>${f.nome}</strong></a><p>${f.url}</p><small>${plural(f.n, 'publicação', 'publicações')}. ${!f.ativa ? 'Pausada.' : f.erro ? `Última leitura falhou: ${f.erro}` : f.lida_em ? `Lida ${haQuanto(f.lida_em, agora)}.` : 'Ainda não lida.'}</small></div>
          <form method="post" action="/fontes/${f.id}" class="acoes"><button class="botao claro pequeno" name="acao" value="${f.ativa ? 'pausar' : 'ligar'}">${f.ativa ? 'Pausar' : 'Ligar'}</button><button class="botao claro pequeno perigo" name="acao" value="remover" data-confirma="Remover ${f.nome}? O que ela trouxe sai do seu acervo.">Remover</button></form></li>`)}</ul></section>` : ''}
        ${plano.fontes === 0
          ? vazio('Quer acompanhar seu ramo?', html`O plano ${planos.costa.nome} deixa somar ${planos.costa.fontes} fontes suas.`, html`<a class="botao" href="/planos">Ver planos</a>`)
          : ativas >= plano.fontes ? aviso(`Você já usa as ${plano.fontes} fontes do plano ${plano.nome}.`, 'nota')
          : html`<section class="novo"><h2>Somar uma fonte</h2><form method="post" action="/fontes" class="formulario">${campoDe({ nome: 'endereco', rotulo: 'Endereço do site, canal ou projeto', tipo: 'text', valor, exemplo: 'https://blogdoramo.com.br', dica: 'Pode ser a página inicial. O feed é procurado sozinho.', erro, max: 500, completa: 'url' })}<button class="botao">Somar fonte</button></form></section>`}
        <section class="gerais"><h2>Lidas para todo mundo</h2>${(Object.keys(niveis) as (keyof typeof niveis)[]).map((n) => html`<h3>${niveis[n]}</h3><p class="etiquetas">${gerais.filter((f) => f.nivel === n).map((f) => html`<a href="${f.site}" rel="noopener nofollow" target="_blank">${f.nome}</a>`)}</p>`)}</section>`,
    });
  };
  r.get('/fontes', (c) => telaDeFontes(c));
  r.post('/fontes', async (c) => {
    const bruto = campo(await formulario(c), 'endereco').trim().slice(0, 500);
    const u = eu(c);
    const vaga = () => db.um<{ n: number }>('select count(*) n from fontes where usuario_id = ? and ativa = 1', u.id)!.n < saldoDe(db, u.id, s.agora()).plano.fontes;
    if (!bruto) return telaDeFontes(c, 'Cole o endereço do site.');
    if (!vaga()) return telaDeFontes(c, 'Seu plano não tem mais vagas de fonte.', bruto);
    if (s.limites.fonte.tentar(String(u.id))) return telaDeFontes(c, 'Muitas tentativas em pouco tempo. Espere um pouco.', bruto);
    let achada;
    try {
      achada = await descobrirFonte(s.buscar, bruto);
    } catch (e) {
      if (e instanceof ErroDeRede) return telaDeFontes(c, e.message, bruto);
      throw e;
    }
    if (db.um('select 1 from fontes where url = ? and (usuario_id = ? or (usuario_id is null and ativa = 1))', achada.url, u.id)) return telaDeFontes(c, 'Essa fonte já está na lista.', bruto);
    // O endereço foi buscado na rede no meio do caminho: a vaga é conferida de novo na hora de gravar.
    const id = db.transacao(() => (vaga() ? db.rodar("insert into fontes (usuario_id, nome, url, site, tipo, nivel, peso, prefixo, criada_em) values (?, ?, ?, ?, ?, 'imprensa', 3, ?, ?)", u.id, achada.nome, achada.url, achada.site, achada.tipo, achada.prefixo, s.agora()).id : 0));
    if (!id) return telaDeFontes(c, 'Seu plano não tem mais vagas de fonte.', bruto);
    void s.agenda.coletar({ fonteId: id }).catch((e) => console.error('[fonte]', e));
    return depois(c, '/fontes', 'fonte');
  });
  r.post('/fontes/:id', async (c) => {
    const id = Number(c.req.param('id')) || 0;
    const f = db.um<Fonte>('select * from fontes where id = ? and usuario_id = ?', id, eu(c).id);
    if (!f) return c.notFound();
    const acao = campo(await formulario(c), 'acao');
    if (acao === 'remover') {
      db.transacao(() => {
        db.rodar('delete from fontes where id = ?', id);
        const orfas = 'select id from historias h where usuario_id = ? and not exists (select 1 from publicacoes p where p.historia_id = h.id)';
        db.rodar(`delete from busca where rowid in (${orfas})`, eu(c).id);
        db.rodar(`delete from historias where id in (${orfas})`, eu(c).id);
      });
      return depois(c, '/fontes', 'fonte-fora');
    }
    if (acao === 'ligar' && !f.ativa && db.um<{ n: number }>('select count(*) n from fontes where usuario_id = ? and ativa = 1', eu(c).id)!.n >= saldoDe(db, eu(c).id, s.agora()).plano.fontes) return telaDeFontes(c, 'Seu plano não tem mais vagas de fonte.');
    db.rodar('update fontes set ativa = ?, proxima_em = null where id = ?', acao === 'ligar', id);
    return depois(c, '/fontes', 'fonte-mudou');
  });

  /* ---------- conexões ---------- */

  const telaDeConexoes = (c: C, p: { chave?: string; erro?: string } = {}) => {
    const agora = s.agora();
    const lista = conexoesDe(db, eu(c).id);
    const conferida = eu(c).conexao_conferida_em;
    return pagina(c, {
      titulo: 'Conexões', status: p.erro ? 422 : 200,
      corpo: html`<header class="cabeca"><h1>Conexões</h1><p class="numeros">Os assistentes e programas que leem o ${marca.nome} na sua conta.</p></header>
        ${p.chave ? html`<section class="chave-nova"><h2>Sua chave</h2><p>Copie agora. Ela não aparece de novo.</p>${copiavel(p.chave)}<p class="dica">No programa, use o endereço <code>${recursoDe(s.config.urlBase)}</code> e o cabeçalho <code>Authorization: Bearer</code> seguido da chave.</p></section>` : ''}
        <section><h2>Endereço para ligar</h2>${copiavel(recursoDe(s.config.urlBase))}<p class="etiquetas"><a href="/ajuda/claude">Claude</a><a href="/ajuda/chatgpt">ChatGPT</a><a href="/ajuda/gemini">Gemini</a><a href="/ajuda/outros">Cursor, n8n e outros</a></p>
        ${s.config.urlBase.protocol === 'https:' ? '' : aviso('Este endereço só funciona neste computador. Programas daqui, como o Claude Code e o Cursor, conseguem usar. Claude, ChatGPT e Gemini na web precisam do site publicado com https.', 'nota')}</section>
        <section><h2>Ligadas</h2>${conferida ? html`<p class="numeros">Última conferência pelo assistente: ${dataHora(conferida, agora)}.</p>` : ''}
        ${lista.length ? html`<ul class="itens">${lista.map((x) => html`<li><div><strong>${x.nome}</strong><p>${x.tipo === 'chave' ? 'Chave de acesso' : (x.site ?? 'Aplicativo')}</p><small>Desde ${dataHora(x.criada_em, agora)}. ${x.usada_em ? `Usada ${haQuanto(x.usada_em, agora)}.` : 'Ainda não usada.'}</small></div><form method="post" action="/conexoes/${x.id}" class="acoes"><button class="botao claro pequeno perigo" data-confirma="Desligar ${x.nome}? O acesso acaba na hora.">Desligar</button></form></li>`)}</ul>` : html`<p class="apoio">Nenhuma por enquanto. Escolha um guia acima para ligar a primeira.</p>`}</section>
        <section class="novo"><h2>Criar chave</h2><p class="apoio">Só para programas que não abrem tela de login, como n8n e scripts.</p><form method="post" action="/conexoes" class="formulario">${campoDe({ nome: 'nome', rotulo: 'Nome do programa', exemplo: 'n8n de casa', max: 60, erro: p.erro })}<button class="botao">Criar chave</button></form></section>`,
    });
  };
  r.get('/conexoes', (c) => telaDeConexoes(c));
  r.post('/conexoes', async (c) => {
    const nome = campo(await formulario(c), 'nome').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (nome.length < 2) return telaDeConexoes(c, { erro: 'Dê um nome, para você saber qual desligar depois.' });
    if (conexoesDe(db, eu(c).id).filter((x) => x.tipo === 'chave').length >= 10) return telaDeConexoes(c, { erro: 'Você já tem 10 chaves. Desligue uma que não usa.' });
    return telaDeConexoes(c, { chave: criarChave(db, s.config.urlBase, eu(c).id, nome, s.agora()) });
  });
  r.post('/conexoes/:id', (c) => {
    const id = Number(c.req.param('id')) || 0;
    if (!db.um('select 1 from concessoes where id = ? and usuario_id = ?', id, eu(c).id)) return c.notFound();
    revogar(db, id, s.agora());
    return depois(c, '/conexoes', 'desligada');
  });

  /* ---------- conta ---------- */

  const telaDeConta = (c: C, erro?: Aviso) => {
    const agora = s.agora();
    const u = eu(c);
    const x = saldoDe(db, u.id, agora);
    const sessoes = db.um<{ n: number }>('select count(*) n from sessoes where usuario_id = ? and expira_em > ?', u.id, agora)!.n;
    const usos = db.todos<{ pergunta: string; criada_em: string; canal: string; creditos: number; cobertura: number }>('select * from consultas where usuario_id = ? order by id desc limit 10', u.id);
    const e = (nome: string) => (erro?.campo === nome ? erro.message : undefined);
    return pagina(c, {
      titulo: 'Conta', tipo: 'leitura', status: erro ? 422 : 200,
      corpo: html`<header class="cabeca"><h1>Conta</h1><p class="numeros">${u.email}</p></header>${aviso(erro && !erro.campo ? erro.message : undefined)}
        <section class="plano-atual"><h2>Plano ${x.plano.nome}</h2>
          <p class="medidor"><progress max="${x.plano.consultas}" value="${x.usadas}" aria-label="Consultas usadas"></progress><span>${x.usadas} de ${x.plano.consultas} consultas usadas. Renovam em ${dataPorExtenso(x.renovaEm)}.</span></p>
          ${x.cancelaNoFim ? html`${aviso(`Cancelamento marcado. Em ${dataPorExtenso(x.renovaEm)} a conta passa para o plano ${planos.praia.nome}.`, 'nota')}<form method="post" action="/conta/retomar"><button class="botao claro">Manter a assinatura</button></form>` : html`<p class="lado-a-lado"><a class="botao claro" href="/planos">Trocar de plano</a>${x.plano.centavos ? html`<a class="como-link" href="/conta/cancelar">Cancelar assinatura</a>` : ''}</p>`}
        </section>
        <section><h2>Seu filtro</h2>${formularioDoFiltro(c, '/conta')}</section>
        <section><h2>Últimas pesquisas</h2>${usos.length ? html`<table class="tabela"><thead><tr><th>Pergunta</th><th>Quando</th><th>Consulta</th></tr></thead><tbody>${usos.map((q) => html`<tr><td>${q.pergunta || 'Texto já apagado'}</td><td>${dataHora(q.criada_em, agora)}${q.canal === 'mcp' ? ', assistente' : ''}</td><td>${q.creditos ? 'gastou 1' : q.cobertura ? 'não gastou' : 'não achou'}</td></tr>`)}</tbody></table>` : html`<p class="apoio">Nenhuma ainda.</p>`}</section>
        <section><h2>Seus dados</h2>
          <form method="post" action="/conta/nome" class="formulario">${campoDe({ nome: 'nome', rotulo: 'Nome', valor: u.nome, completa: 'name', max: 80, erro: e('nome') })}<button class="botao claro">Salvar nome</button></form>
          <form method="post" action="/conta/senha" class="formulario">${campoDe({ nome: 'atual', rotulo: 'Senha atual', tipo: 'password', completa: 'current-password', erro: e('atual') })}${campoDe({ nome: 'senha', rotulo: 'Senha nova', tipo: 'password', completa: 'new-password', dica: '10 caracteres ou mais.', erro: e('senha') })}<button class="botao claro">Trocar senha</button></form>
          ${sessoes > 1 ? html`<form method="post" action="/conta/sessoes"><p>Sua conta está aberta em ${sessoes} lugares. <button class="como-link">Sair dos outros</button></p></form>` : ''}
          <p><a href="/conta/dados.json" download="${marca.chave}-meus-dados.json">Baixar uma cópia dos meus dados</a></p></section>
        <section class="zona-perigo"><h2>Apagar a conta</h2><p>Apaga tudo na hora: pesquisas, salvas, filtro, fontes, vigias e conexões. Não tem volta.</p><form method="post" action="/conta/excluir" class="formulario">${campoDe({ nome: 'confirma', rotulo: 'Para confirmar, escreva sua senha', tipo: 'password', completa: 'current-password', erro: e('confirma') })}<button class="botao perigo">Apagar minha conta</button></form></section>`,
    });
  };
  const comAviso = async (c: C, f: () => Promise<Response> | Response) => {
    try {
      return await f();
    } catch (e) {
      if (e instanceof Aviso) return telaDeConta(c, e);
      throw e;
    }
  };
  r.get('/conta', (c) => telaDeConta(c));
  r.post('/conta/nome', (c) => comAviso(c, async () => {
    db.rodar('update usuarios set nome = ? where id = ?', validar('nome', campoNome, (await formulario(c))['nome']), eu(c).id);
    return depois(c, '/conta', 'nome');
  }));
  r.post('/conta/interesses', async (c) => {
    const f = await formulario(c);
    db.rodar('update usuarios set interesses = ?, ruido = ? where id = ?', arrumarTermos(campo(f, 'interesses')), arrumarTermos(campo(f, 'ruido')), eu(c).id);
    return depois(c, caminhoSeguro(campo(f, 'voltar'), '/para-mim'), 'interesses');
  });
  r.post('/conta/senha', (c) => comAviso(c, async () => {
    const f = await formulario(c);
    if (s.limites.entrar.tentar(`conta ${eu(c).id}`)) throw new Aviso('Muitas tentativas. Espere 15 minutos.', 'atual');
    if (!(await senhaConfere(db, eu(c).id, f['atual']))) throw new Aviso('A senha atual não confere.', 'atual');
    await trocarSenha(db, eu(c).id, f['senha'], s.agora(), c.get('sessao')!);
    return depois(c, '/conta', 'senha');
  }));
  r.post('/conta/sessoes', (c) => {
    db.rodar('delete from sessoes where usuario_id = ? and codigo_hash <> ?', eu(c).id, c.get('sessao'));
    return depois(c, '/conta', 'sessoes');
  });
  r.get('/conta/dados.json', (c) => c.json(exportarConta(db, eu(c).id), 200, { 'content-disposition': `attachment; filename="${marca.chave}-meus-dados.json"`, 'cache-control': 'private, no-store' }));
  r.post('/conta/excluir', (c) => comAviso(c, async () => {
    if (s.limites.entrar.tentar(`conta ${eu(c).id}`)) throw new Aviso('Muitas tentativas. Espere 15 minutos.', 'confirma');
    if (!(await senhaConfere(db, eu(c).id, (await formulario(c))['confirma']))) throw new Aviso('A senha não confere.', 'confirma');
    excluirConta(db, eu(c).id);
    esquecerCookie(c, s);
    return depois(c, '/', 'excluida');
  }));

  r.get('/conta/cancelar', (c) => {
    const x = saldoDe(db, eu(c).id, s.agora());
    if (!x.plano.centavos || x.cancelaNoFim) return c.redirect('/conta', 303);
    return pagina(c, {
      titulo: 'Cancelar assinatura', tipo: 'conta',
      corpo: html`<h1>Cancelar o plano ${x.plano.nome}?</h1><p class="apoio">Você usa tudo até ${dataPorExtenso(x.renovaEm)}. Depois a conta passa para o plano ${planos.praia.nome}, que é grátis. Suas fontes e seus vigias ficam pausados, não apagados.</p>
        <form method="post" action="/conta/cancelar" class="lado-a-lado"><button class="botao">Cancelar assinatura</button><a class="botao claro" href="/conta">Manter o plano</a></form>`,
    });
  });
  r.post('/conta/cancelar', (c) => { cancelarNoFim(db, eu(c).id, true, s.agora()); return depois(c, '/conta', 'cancelado'); });
  r.post('/conta/retomar', (c) => { cancelarNoFim(db, eu(c).id, false, s.agora()); return depois(c, '/conta', 'retomado'); });

  r.get('/assinar/:plano', (c) => {
    const chave = c.req.param('plano');
    if (!ehPlano(chave)) return c.notFound();
    const p = planos[chave];
    const atual = saldoDe(db, eu(c).id, s.agora()).plano;
    const mesmo = atual.chave === chave;
    return pagina(c, {
      titulo: `Plano ${p.nome}`, tipo: 'conta',
      corpo: html`<h1>Plano ${p.nome}</h1><p class="preco">${precoDe(p)}${p.centavos ? html` <small>por mês</small>` : ''}</p>
        <ul class="inclui"><li>${p.consultas} consultas por mês</li><li>${p.fontes ? `${p.fontes} fontes suas` : 'Fontes gerais'}</li><li>${p.vigias ? `${p.vigias} vigias` : 'Sem vigias'}</li></ul>
        ${mesmo ? aviso('Este já é o seu plano.', 'nota')
          : !p.centavos ? html`<p class="apoio">Para passar ao plano gratuito, cancele a assinatura em Conta.</p><a class="botao" href="/conta">Abrir a conta</a>`
          : s.config.pagamento === 'teste' ? html`${aviso('Modo de teste: nenhum dinheiro é cobrado e nenhum cartão é pedido.', 'nota')}<form method="post" action="/assinar/${chave}"><button class="botao">Ativar em modo de teste</button></form>`
          : aviso('As assinaturas ainda não estão abertas. Quem administra pode trocar seu plano pelo painel.', 'nota')}
        <p class="abaixo"><a href="/planos">Ver todos os planos</a></p>`,
    });
  });
  r.post('/assinar/:plano', (c) => {
    const chave = c.req.param('plano');
    if (!ehPlano(chave) || !planos[chave].centavos || s.config.pagamento !== 'teste') return c.notFound();
    mudarPlano(db, eu(c).id, chave, 'teste', s.agora());
    return depois(c, '/conta', 'plano');
  });

  /* ---------- suporte ---------- */

  const telaDeSuporte = (c: C, p: { erro?: string; valores?: Record<string, unknown> } = {}) => {
    const agora = s.agora();
    const codigo = c.req.query('consulta') ?? campo(p.valores ?? {}, 'consulta');
    const pergunta = codigo ? db.um<{ pergunta: string }>('select pergunta from consultas where codigo = ? and usuario_id = ?', codigo, eu(c).id)?.pergunta : undefined;
    const antigas = db.todos<{ assunto: string; texto: string; criada_em: string; resposta: string | null; respondida_em: string | null }>('select * from mensagens where usuario_id = ? order by id desc limit 20', eu(c).id);
    return pagina(c, {
      titulo: 'Suporte', tipo: 'leitura', status: p.erro ? 422 : 200,
      corpo: html`<header class="cabeca"><h1>Suporte</h1><p class="numeros">Antes de escrever, talvez a <a href="/ajuda">ajuda</a> já responda.</p></header>${aviso(p.erro)}
        <form method="post" action="/suporte" class="formulario"><input type="hidden" name="consulta" value="${codigo ?? ''}" />
          ${campoDe({ nome: 'assunto', rotulo: 'Assunto', valor: campo(p.valores ?? {}, 'assunto') || (pergunta ? `Não encontrei: ${cortar(pergunta, 90)}` : ''), max: 120 })}
          ${campoDe({ nome: 'texto', rotulo: 'Mensagem', valor: campo(p.valores ?? {}, 'texto'), linhas: 6, max: 3000, ...(pergunta ? { dica: 'Conte o que você esperava encontrar e, se souber, onde saiu.' } : {}) })}
          <button class="botao">Enviar mensagem</button></form>
        ${antigas.length ? html`<section><h2>Suas mensagens</h2>${antigas.map((m) => html`<article class="mensagem"><h3>${m.assunto}</h3><small>${dataHora(m.criada_em, agora)}</small><p>${m.texto}</p>${m.resposta ? html`<div class="resposta"><small>Resposta em ${dataHora(m.respondida_em!, agora)}</small><p>${m.resposta}</p></div>` : html`<p class="miudo">Aguardando resposta.</p>`}</article>`)}</section>` : ''}`,
    });
  };
  r.get('/suporte', (c) => telaDeSuporte(c));
  r.post('/suporte', async (c) => {
    const f = await formulario(c);
    const [assunto, texto, consulta] = [campo(f, 'assunto').trim().slice(0, 120), campo(f, 'texto').trim().slice(0, 3000), campo(f, 'consulta').slice(0, 40)];
    if (assunto.length < 3 || texto.length < 10) return telaDeSuporte(c, { erro: 'Escreva o assunto e uma mensagem com 10 letras ou mais.', valores: f });
    if (s.limites.mensagem.tentar(String(eu(c).id))) return telaDeSuporte(c, { erro: 'Você já mandou 5 mensagens hoje. Tente amanhã.', valores: f });
    db.rodar("insert into mensagens (usuario_id, canal, assunto, texto, consulta, criada_em) values (?, 'portal', ?, ?, ?, ?)", eu(c).id, assunto, texto, consulta || null, s.agora());
    for (const { email } of db.todos<{ email: string }>("select email from usuarios where papel = 'dono'")) void s.correio({ para: email, assunto: `[${marca.nome}] ${assunto}`, texto: `${eu(c).nome} (${eu(c).email}) escreveu:\n\n${texto}\n\nResponder: ${s.config.urlBase.origin}/painel/mensagens` });
    return depois(c, '/suporte', 'mensagem');
  });
  return r;
}

export function paginacao(base: string, atual: number, temMais: boolean): Html {
  if (atual === 1 && !temMais) return html``;
  const link = (n: number) => `${base}${base.includes('?') ? '&' : '?'}pagina=${n}`;
  return html`<nav class="passos" aria-label="Páginas">${atual > 1 ? html`<a href="${link(atual - 1)}">Página anterior</a>` : html`<span></span>`}<span>Página ${atual}</span>${temMais ? html`<a href="${link(atual + 1)}">Próxima página</a>` : html`<span></span>`}</nav>`;
}
