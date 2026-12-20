import { Hono } from 'hono';
import { html, raw } from 'hono/html';
import type { Fonte } from '../coleta/coletor.ts';
import { mudarPlano, saldoDe } from '../contas/assinaturas.ts';
import { ehPlano, planos } from '../contas/planos.ts';
import { ferramentasDeQuemAdministra } from '../ajuda.ts';
import { Aviso, campoEmail, criarConvite, type Usuario } from '../contas/usuarios.ts';
import { proximaVez, ultimaEdicao } from '../edicoes/publicar.ts';
import { marca } from '../marca.ts';
import { apresentarRepositorio } from '../repositorios/apresentar.ts';
import { alertasDe, ehNivel, guardarRepositorio, listarRepositorios, niveis, removerRepositorio } from '../repositorios/repositorios.ts';
import { dataHora, dataPorExtenso, DIA, haQuanto, horaTexto } from '../tempo.ts';
import { plural } from '../texto.ts';
import { campo, depois, formulario, soDono, type Amb, type C, type Sistema } from './base.ts';
import { aviso, campoDe, copiavel, pagina, vazio, type Html } from './visual.ts';

export function rotasDoPainel(s: Sistema) {
  const r = new Hono<Amb>();
  const { db } = s;
  r.use('/painel', soDono);
  r.use('/painel/*', soDono);

  const abas = [['', 'Situação'], ['/fontes', 'Fontes'], ['/pessoas', 'Pessoas'], ['/mensagens', 'Mensagens'], ['/repositorios', 'Repositórios'], ['/lacunas', 'Lacunas'], ['/emails', 'E-mails']] as const;
  const tela = (c: C, aba: string, titulo: string, corpo: Html, status: 200 | 422 = 200) => {
    const abertas = db.um<{ n: number }>('select count(*) n from mensagens where respondida_em is null')!.n;
    return pagina(c, { titulo: `Painel: ${titulo}`, status, corpo: html`<header class="cabeca"><h1>Painel</h1></header><nav class="abas-do-painel" aria-label="Painel">${abas.map(([h, n]) => html`<a href="/painel${h}"${aba === h ? raw(' aria-current="page"') : ''}>${n}${h === '/mensagens' && abertas ? html` <span class="marca">${abertas}</span>` : ''}</a>`)}</nav>${corpo}` });
  };

  const escrita = (d: Record<string, unknown>) => `${d['sinteses'] ? `, ${d['sinteses']} resumos` : ''}${d['falhas'] ? `, ${d['falhas']} resumos falharam${d['motivo'] ? ` (${d['motivo']})` : ''}` : ''}${d['parou'] ? `. Redação parou: ${d['parou']}` : ''}`;
  const resumir = (d: Record<string, unknown>): string =>
    'erro' in d ? String(d['erro'])
      : 'aviso' in d ? String(d['aviso'])
        : 'fontes' in d ? `${d['fontes']} fontes lidas, ${d['novas']} publicações novas, ${d['criadas']} histórias criadas e ${d['juntadas']} juntadas${Array.isArray(d['erros']) && d['erros'].length ? `, ${d['erros'].length} fontes falharam` : ''}${escrita(d)}`
          : 'traduzidas' in d ? `${d['traduzidas']} notícias traduzidas${d['falhas'] ? `, ${d['falhas']} não deram certo${d['motivo'] ? ` (${d['motivo']})` : ''}` : ''}${d['parou'] ? `. Parou: ${d['parou']}` : ''}`
          : 'periodo' in d ? `${d['nova'] ? 'Publicada' : 'Já estava publicada'}: ${d['periodo'] === 'manha' ? 'manhã' : 'noite'} de ${dataPorExtenso(String(d['data']))}${escrita(d)}`
            : '';

  r.get('/painel', (c) => {
    const agora = s.agora();
    const n = (sql: string, ...v: (Date | string)[]) => db.um<{ n: number }>(sql, ...v)!.n;
    const ontem = new Date(agora.getTime() - DIA);
    const e = ultimaEdicao(db);
    const execucoes = db.todos<{ tarefa: string; inicio: string; fim: string | null; situacao: string; detalhe: string }>('select * from execucoes order by id desc limit 15');
    const semResumo = n('select count(*) n from edicao_itens where edicao_id = ? and sintese_por is null', String(e?.id ?? 0));
    const cartoes: [string, number | string, string][] = [
      ['Publicações em 24 horas', n('select count(*) n from publicacoes where ignorada = 0 and publicada_em > ?', ontem), `${n('select count(*) n from historias where primeira_em > ?', ontem)} histórias`],
      ['Fontes com falha', n('select count(*) n from fontes where ativa = 1 and falhas > 0'), `de ${n('select count(*) n from fontes where ativa = 1')} ligadas`],
      ['Pessoas', n('select count(*) n from usuarios'), `${n('select count(*) n from consultas where criada_em > ?', ontem)} pesquisas em 24 horas`],
      ['Última edição', e ? (e.periodo === 'manha' ? '7h' : '18h') : 'Nenhuma', e ? dataPorExtenso(e.data) : `próxima às ${horaTexto(proximaVez(agora).fim)}`],
    ];
    return tela(c, '', 'Situação', html`
      <dl class="cartoes">${cartoes.map(([t, v, d]) => html`<div><dt>${t}</dt><dd>${v}<small>${d}</small></dd></div>`)}</dl>
      ${s.agenda.ocupada ? aviso('Há uma tarefa rodando agora.', 'nota') : ''}
      ${s.config.agenda ? '' : aviso('A agenda está desligada (AGENDA=desligada). Nada roda sozinho.', 'nota')}
      <div class="lado-a-lado"><form method="post" action="/painel/coletar"><button class="botao">Ler as fontes agora</button></form><form method="post" action="/painel/publicar"><button class="botao claro">Publicar a edição da vez</button></form></div>
      <section><h2>Resumos em português</h2>${aviso(s.config.redacao.problema)}<p>${s.config.redacao.ligada ? `Ligados, com o modelo ${s.config.redacao.modelo}.` : html`Sem chave da API, as notícias saem com o trecho original. Para ligar, preencha <code>MIMO_API_KEY</code> ou <code>ANTHROPIC_API_KEY</code> no ambiente do servidor e reinicie. Sem chave, dá para escrever com o comando <code>npm run cli -- redacao</code>.`} ${e ? (semResumo ? `A última edição tem ${plural(semResumo, 'notícia', 'notícias')} sem resumo.` : 'A última edição está completa.') : ''}</p></section>
      <section><h2>Últimas tarefas</h2>${execucoes.length ? html`<div class="rolagem" tabindex="0" role="region" aria-label="Últimas tarefas"><table class="tabela"><thead><tr><th>Tarefa</th><th>Quando</th><th>Duração</th><th>Resultado</th></tr></thead><tbody>${execucoes.map((x) => html`<tr><td>${({ coleta: 'Leitura', edicao: 'Edição', traducao: 'Tradução', miniaturas: 'Imagens' } as Record<string, string>)[x.tarefa] ?? x.tarefa}</td><td>${dataHora(x.inicio, agora)}</td><td>${x.fim ? `${Math.max(0.1, (Date.parse(x.fim) - Date.parse(x.inicio)) / 1000).toFixed(1).replace('.', ',')} s` : 'rodando'}</td><td class="${x.situacao}">${resumir(JSON.parse(x.detalhe) as Record<string, unknown>)}</td></tr>`)}</tbody></table></div>` : html`<p class="apoio">Nenhuma ainda.</p>`}</section>`);
  });
  r.post('/painel/coletar', (c) => {
    if (!s.agenda.ocupada) void s.agenda.coletar({ forcar: true }).catch((e) => console.error('[painel]', e));
    return depois(c, '/painel', 'coleta');
  });
  r.post('/painel/publicar', async (c) => {
    await s.agenda.publicar();
    return depois(c, '/painel', ultimaEdicao(db) ? 'edicao' : undefined);
  });

  r.get('/painel/fontes', (c) => {
    const agora = s.agora();
    const fontes = db.todos<Fonte & { n: number; media: number | null; notas: number }>('select f.*, (select count(*) from publicacoes where fonte_id = f.id and publicada_em > ?) n, (select avg(a.estrelas) from avaliacoes a where a.estrelas is not null and a.historia_id in (select historia_id from publicacoes where fonte_id = f.id)) media, (select count(a.estrelas) from avaliacoes a where a.historia_id in (select historia_id from publicacoes where fonte_id = f.id)) notas from fontes f where usuario_id is null order by ativa desc, falhas > 0 desc, nome collate nocase', new Date(agora.getTime() - 7 * DIA));
    return tela(c, '/fontes', 'Fontes', html`<p class="numeros">${fontes.filter((f) => f.ativa).length} ligadas e ${fontes.filter((f) => !f.ativa).length} desligadas. Para somar uma fonte para todo mundo, peça ao seu assistente: ele usa <code>adicionar_fonte</code>.</p>
      <div class="rolagem" tabindex="0" role="region" aria-label="Fontes"><table class="tabela"><thead><tr><th>Fonte</th><th>Tipo</th><th>7 dias</th><th>Nota</th><th>Situação</th><th><span class="so-leitor">Ação</span></th></tr></thead><tbody>${fontes.map((f) => html`<tr><td><a href="${f.site}" rel="noopener nofollow" target="_blank">${f.nome}</a></td><td>${f.nivel}</td><td>${f.n}</td><td>${f.media !== null && f.notas >= 3 ? `${f.media.toFixed(1).replace('.', ',')} (${f.notas})` : ''}</td><td class="${f.ativa && f.falhas ? 'erro' : ''}">${!f.ativa ? `Desligada. ${f.motivo ?? ''}` : f.falhas ? `Falhou ${plural(f.falhas, 'vez', 'vezes')}: ${f.erro}` : f.lida_em ? `Lida ${haQuanto(f.lida_em, agora)}` : 'Ainda não lida'}</td><td><form method="post" action="/painel/fontes/${f.id}"><button class="botao claro pequeno" name="ativa" value="${f.ativa ? 0 : 1}">${f.ativa ? 'Desligar' : 'Ligar'}</button></form></td></tr>`)}</tbody></table></div>`);
  });
  r.post('/painel/fontes/:id', async (c) => {
    const ativa = campo(await formulario(c), 'ativa') === '1';
    if (!db.rodar('update fontes set ativa = ?, falhas = 0, erro = null, proxima_em = null where id = ? and usuario_id is null', ativa, Number(c.req.param('id')) || 0).mudou) return c.notFound();
    return depois(c, '/painel/fontes', 'fonte-mudou');
  });

  const telaDePessoas = (c: C, p: { convite?: string; erro?: string } = {}) => {
    const agora = s.agora();
    const lista = db.todos<Usuario>('select * from usuarios order by id');
    const convites = db.todos<{ email: string | null; expira_em: string }>('select * from convites where usado_em is null and expira_em > ? order by id desc', agora);
    return tela(c, '/pessoas', 'Pessoas', html`<p class="numeros">Cadastro ${{ aberto: 'aberto a qualquer pessoa', convite: 'só com convite', fechado: 'fechado' }[s.config.cadastro]}. Muda em <code>CADASTRO</code>, no arquivo <code>.env</code>.</p>
      ${p.convite ? html`<section class="chave-nova"><h2>Link do convite</h2><p>Vale por 14 dias e para uma pessoa. Copie agora, ele não aparece de novo.</p>${copiavel(p.convite)}</section>` : ''}
      <div class="rolagem" tabindex="0" role="region" aria-label="Pessoas"><table class="tabela"><thead><tr><th>Pessoa</th><th>Desde</th><th>Consultas</th><th>Plano</th></tr></thead><tbody>${lista.map((u) => { const x = saldoDe(db, u.id, agora); return html`<tr><td>${u.nome}${u.papel === 'dono' ? html` <span class="marca">administra</span>` : ''}<br /><small>${u.email}</small></td><td>${dataHora(u.criado_em, agora)}</td><td>${x.usadas} de ${x.plano.consultas}</td><td><form method="post" action="/painel/pessoas/${u.id}" class="na-linha"><label class="so-leitor" for="plano-${u.id}">Plano de ${u.nome}</label><select id="plano-${u.id}" name="plano">${Object.values(planos).map((y) => html`<option value="${y.chave}"${raw(y.chave === x.plano.chave ? ' selected' : '')}>${y.nome}</option>`)}</select><button class="botao claro pequeno">Trocar</button></form></td></tr>`; })}</tbody></table></div>
      <section class="novo"><h2>Convidar</h2><form method="post" action="/painel/convites" class="formulario">${campoDe({ nome: 'email', rotulo: 'E-mail (se quiser prender o convite a uma pessoa)', tipo: 'email', obrigatorio: false, erro: p.erro })}<button class="botao">Criar convite</button></form>${convites.length ? html`<p class="miudo">${plural(convites.length, 'convite em aberto', 'convites em aberto')}${convites.some((x) => x.email) ? `: ${convites.map((x) => x.email ?? 'sem e-mail').join(', ')}` : ''}.</p>` : ''}</section>`, p.erro ? 422 : 200);
  };
  r.get('/painel/pessoas', (c) => telaDePessoas(c));
  r.post('/painel/convites', async (c) => {
    const bruto = campo(await formulario(c), 'email').trim();
    const email = bruto ? campoEmail.safeParse(bruto) : null;
    if (email && !email.success) return telaDePessoas(c, { erro: email.error.issues[0]!.message });
    const link = `${s.config.urlBase.origin}/convite/${criarConvite(db, c.get('usuario')!.id, email?.data ?? null, s.agora())}`;
    if (email?.data) void s.correio({ para: email.data, assunto: `Seu convite para o ${marca.nome}`, texto: `Você foi convidado para o ${marca.nome}.\n\n${marca.descricao}\n\nCrie sua conta por este link. Ele vale por 14 dias:\n${link}` });
    return telaDePessoas(c, { convite: link });
  });
  r.post('/painel/pessoas/:id', async (c) => {
    const id = Number(c.req.param('id')) || 0;
    const plano = campo(await formulario(c), 'plano');
    if (!ehPlano(plano) || !db.um('select 1 from usuarios where id = ?', id)) return c.notFound();
    mudarPlano(db, id, plano, 'cortesia', s.agora());
    return depois(c, '/painel/pessoas', 'pessoa');
  });

  r.get('/painel/mensagens', (c) => {
    const agora = s.agora();
    const ms = db.todos<{ id: number; nome: string; email: string; canal: string; assunto: string; texto: string; criada_em: string; resposta: string | null; respondida_em: string | null; pergunta: string | null }>(
      'select m.*, u.nome, u.email, c.pergunta from mensagens m join usuarios u on u.id = m.usuario_id left join consultas c on c.codigo = m.consulta and c.usuario_id = m.usuario_id order by m.respondida_em is not null, m.id desc limit 60',
    );
    return tela(c, '/mensagens', 'Mensagens', ms.length ? html`${ms.map((m) => html`<article class="mensagem"><h2>${m.assunto}</h2><small>${m.nome} (${m.email}), ${dataHora(m.criada_em, agora)}${m.canal === 'mcp' ? ', pelo assistente' : ''}</small>${m.pergunta ? html`<p class="miudo">Pesquisa: ${m.pergunta}</p>` : ''}<p>${m.texto}</p>${m.resposta ? html`<div class="resposta"><small>Respondida em ${dataHora(m.respondida_em!, agora)}</small><p>${m.resposta}</p></div>` : html`<form method="post" action="/painel/mensagens/${m.id}" class="formulario"><div class="campo"><label for="r${m.id}">Resposta</label><textarea id="r${m.id}" name="resposta" rows="3" maxlength="3000" required></textarea></div><button class="botao">Responder</button></form>`}</article>`)}` : vazio('Nenhuma mensagem', 'Quando alguém escrever, aparece aqui.'));
  });
  r.post('/painel/mensagens/:id', async (c) => {
    const resposta = campo(await formulario(c), 'resposta').trim().slice(0, 3000);
    const m = db.um<{ email: string; nome: string; assunto: string }>('select u.email, u.nome, m.assunto from mensagens m join usuarios u on u.id = m.usuario_id where m.id = ? and m.respondida_em is null', Number(c.req.param('id')) || 0);
    if (!m || !resposta) return c.redirect('/painel/mensagens', 303);
    db.rodar('update mensagens set resposta = ?, respondida_em = ? where id = ?', resposta, s.agora(), Number(c.req.param('id')));
    void s.correio({ para: m.email, assunto: `Re: ${m.assunto}`, texto: `Oi, ${m.nome}.\n\n${resposta}\n\n${s.config.urlBase.origin}/suporte` });
    return depois(c, '/painel/mensagens', 'respondida');
  });

  const telaDeRepositorios = (c: C, erro?: Aviso, v: Record<string, unknown> = {}) => {
    const agora = s.agora();
    const rs = listarRepositorios(db);
    const e = (nome: string) => (erro?.campo === nome ? erro.message : undefined);
    return tela(c, '/repositorios', 'Repositórios', html`<p class="numeros">O que aparece em <a href="/repositorios">Repositórios</a>. Pelo seu assistente: ${ferramentasDeQuemAdministra.map((f, n) => html`${n ? ' e ' : ''}<code>${f.nome}</code>`)}. Essas ferramentas só existem para quem administra.</p>
      ${rs.length ? html`<ul class="itens">${rs.map((x) => html`<li><div><a href="https://github.com/${x.nome}" rel="noopener nofollow" target="_blank"><strong>${x.nome}</strong></a><span class="marca">${niveis[x.nivel].nome}</span><p>${x.o_que_e || x.por_que || x.descricao}</p><small>${x.conferido_em ? `Conferido ${haQuanto(x.conferido_em, agora)}.` : 'Esperando os dados do GitHub.'} ${x.apresentado_em ? '' : 'A ficha em português ainda não foi escrita. '}${alertasDe(x, agora).join(' ')}</small></div><form method="post" action="/painel/repositorios/remover" class="acoes"><input type="hidden" name="endereco" value="${x.nome}" /><button class="botao claro pequeno perigo" data-confirma="Tirar ${x.nome} da lista?">Tirar<span class="so-leitor">: ${x.nome}</span></button></form></li>`)}</ul>` : ''}
      <section class="novo"><h2>Adicionar</h2><form method="post" action="/painel/repositorios" class="formulario">
        ${campoDe({ nome: 'endereco', rotulo: 'Endereço no GitHub', valor: campo(v, 'endereco'), exemplo: 'https://github.com/dono/projeto', max: 300, erro: e('endereco') })}
        ${campoDe({ nome: 'por_que', rotulo: 'Por que está aqui (se quiser)', valor: campo(v, 'por_que'), linhas: 2, max: 600, obrigatorio: false, dica: 'A ficha do projeto é escrita sozinha, a partir do README. Aqui vai só o seu motivo.', erro: e('por_que') })}
        <fieldset class="escolhas"><legend>Nível</legend>${Object.entries(niveis).map(([k, n]) => html`<label><input type="radio" name="nivel" value="${k}"${raw((campo(v, 'nivel') || 'conhecer') === k ? ' checked' : '')} /><span><strong>${n.nome}</strong> ${n.explica}</span></label>`)}</fieldset>
        <button class="botao">Adicionar repositório</button></form></section>`, erro ? 422 : 200);
  };
  r.get('/painel/repositorios', (c) => telaDeRepositorios(c));
  r.post('/painel/repositorios', async (c) => {
    const f = await formulario(c);
    const nivel = campo(f, 'nivel');
    try {
      const { repositorio } = await guardarRepositorio(s, { endereco: campo(f, 'endereco'), porQue: campo(f, 'por_que'), nivel: ehNivel(nivel) ? nivel : 'conhecer', usuarioId: c.get('usuario')!.id });
      void apresentarRepositorio(s, repositorio.id).catch((e) => console.error('[repositorio]', e));
    } catch (e) {
      if (e instanceof Aviso) return telaDeRepositorios(c, e, f);
      throw e;
    }
    return depois(c, '/painel/repositorios', 'repositorio');
  });
  r.post('/painel/repositorios/remover', async (c) => (removerRepositorio(db, campo(await formulario(c), 'endereco')) ? depois(c, '/painel/repositorios', 'repositorio-fora') : c.notFound()));

  r.get('/painel/lacunas', (c) => {
    const agora = s.agora();
    const qs = db.todos<{ pergunta: string; vezes: number; ultima: string }>("select pergunta, count(*) vezes, max(criada_em) ultima from consultas where cobertura = 0 and pergunta <> '' and chave not like '[[],%' group by chave order by vezes desc, ultima desc limit 100");
    return tela(c, '/lacunas', 'Lacunas', html`<p class="numeros">O que as pessoas procuraram e o acervo não tinha. Mostra qual fonte está faltando. O texto some depois de 30 dias.</p>${qs.length ? html`<table class="tabela"><thead><tr><th>Pergunta</th><th>Vezes</th><th>Última</th></tr></thead><tbody>${qs.map((q) => html`<tr><td>${q.pergunta}</td><td>${q.vezes}</td><td>${haQuanto(q.ultima, agora)}</td></tr>`)}</tbody></table>` : vazio('Nenhuma lacuna', 'Toda pesquisa até agora encontrou alguma coisa.')}`);
  });
  r.get('/painel/emails', (c) => {
    const agora = s.agora();
    const es = db.todos<{ para: string; assunto: string; texto: string; situacao: string; erro: string | null; criado_em: string }>('select * from emails order by id desc limit 60');
    return tela(c, '/emails', 'E-mails', html`<p class="numeros">${s.config.email.chave ? 'O envio está ligado.' : html`O envio está desligado. As mensagens ficam guardadas aqui. Para enviar, preencha <code>RESEND_API_KEY</code> e <code>EMAIL_DE</code> no arquivo <code>.env</code>.`}</p>${es.length ? es.map((e) => html`<details class="email"><summary><strong>${e.assunto}</strong> <span>para ${e.para}, ${dataHora(e.criado_em, agora)}, ${e.situacao}</span></summary>${e.texto ? html`<pre>${e.texto}</pre>` : html`<p class="miudo">O texto é apagado depois do envio.</p>`}${e.erro ? aviso(e.erro) : ''}</details>`) : vazio('Nenhum e-mail', 'Convites, troca de senha e respostas aparecem aqui.')}`);
  });
  return r;
}
