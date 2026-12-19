import { Hono } from 'hono';
import { setCookie } from 'hono/cookie';
import { html } from 'hono/html';
import { Aviso, autenticar, campoEmail, conviteValido, criarUsuario, fecharSessao, pedirRedefinicao, redefinicaoValida, temUsuarios, trocarSenha } from '../contas/usuarios.ts';
import { marca } from '../marca.ts';
import { caminhoSeguro, campo, depois, entrarComo, esquecerCookie, formulario, type Amb, type C, type Sistema } from './base.ts';
import { aviso, campoDe, pagina } from './visual.ts';

const espera = (s: number) => `Muitas tentativas. Espere ${s < 90 ? `${s} segundos` : `${Math.ceil(s / 60)} minutos`} e tente de novo.`;

export function rotasDeConta(s: Sistema) {
  const r = new Hono<Amb>();

  const telaDeEntrar = (c: C, p: { erro?: string; email?: string; voltar: string; status?: 200 | 401 | 429 }) =>
    pagina(c, {
      titulo: 'Entrar',
      tipo: 'conta',
      status: p.status ?? 200,
      corpo: html`<h1>Entrar</h1>
        ${p.voltar.startsWith('/oauth/autorizar') ? aviso('Entre para ligar o assistente à sua conta.', 'nota') : ''}
        ${aviso(p.erro)}
        <form method="post" action="/entrar" class="formulario">
          <input type="hidden" name="voltar" value="${p.voltar}" />
          ${campoDe({ nome: 'email', rotulo: 'E-mail', tipo: 'email', valor: p.email, completa: 'username' })}
          ${campoDe({ nome: 'senha', rotulo: 'Senha', tipo: 'password', completa: 'current-password' })}
          <button class="botao">Entrar</button>
        </form>
        <p class="abaixo"><a href="/esqueci-a-senha">Esqueci a senha</a> <a href="/cadastro?voltar=${encodeURIComponent(p.voltar)}">Criar conta</a></p>`,
    });

  r.get('/entrar', (c) => {
    const voltar = caminhoSeguro(c.req.query('voltar'));
    return c.get('usuario') ? c.redirect(voltar, 303) : !temUsuarios(s.db) ? c.redirect('/cadastro', 303) : telaDeEntrar(c, { voltar });
  });

  r.post('/entrar', async (c) => {
    const f = await formulario(c);
    const voltar = caminhoSeguro(f['voltar']);
    const email = campo(f, 'email').trim().toLowerCase();
    const chave = `${c.get('ip')} ${email}`;
    const segundos = s.limites.entrarPorIp.tentar(c.get('ip')) || s.limites.entrar.tentar(chave);
    if (segundos) return telaDeEntrar(c, { voltar, email, erro: espera(segundos), status: 429 });
    const u = await autenticar(s.db, email, f['senha']);
    if (!u) return telaDeEntrar(c, { voltar, email, erro: 'E-mail ou senha não conferem.', status: 401 });
    s.limites.entrar.esquecer(chave);
    entrarComo(c, s, u.id);
    return c.redirect(voltar, 303);
  });

  r.post('/sair', (c) => {
    const hash = c.get('sessao');
    if (hash) fecharSessao(s.db, hash);
    esquecerCookie(c, s);
    return depois(c, '/', 'saiu');
  });

  const telaDeCadastro = (c: C, p: { erro?: Aviso | undefined; valores?: Record<string, unknown>; convite: string; voltar: string; status?: 200 | 422 | 429 }) => {
    const primeira = !temUsuarios(s.db);
    const convite = p.convite ? conviteValido(s.db, p.convite, s.agora()) : undefined;
    const publico = s.config.urlBase.protocol === 'https:';
    const fechado = !convite && (primeira ? publico : s.config.cadastro !== 'aberto');
    const v = p.valores ?? {};
    const erro = (nome: string) => (p.erro?.campo === nome ? p.erro.message : undefined);
    return pagina(c, {
      titulo: 'Criar conta',
      tipo: 'conta',
      status: p.status ?? 200,
      corpo: fechado
        ? html`<h1>Criar conta</h1>${aviso(primeira ? 'O sistema acabou de ser instalado. Quem instalou cria a primeira conta pelo link que está no log do servidor.' : p.convite ? 'Esse convite já foi usado ou venceu. Peça outro a quem enviou.' : 'Por enquanto o cadastro é só para quem tem convite. Se você recebeu um, abra o link dele.', 'nota')}${primeira ? '' : html`<p class="abaixo"><a href="/entrar">Já tenho conta</a></p>`}`
        : html`<h1>${primeira ? 'Vamos começar' : 'Criar conta'}</h1>
            ${primeira ? html`<p class="apoio">Esta é a primeira conta do ${marca.nome}. Ela administra o sistema: fontes, pessoas e edições.</p>` : ''}
            ${aviso(p.erro && !p.erro.campo ? p.erro.message : undefined)}
            <form method="post" action="/cadastro" class="formulario">
              <input type="hidden" name="convite" value="${p.convite}" /><input type="hidden" name="voltar" value="${p.voltar}" />
              ${campoDe({ nome: 'nome', rotulo: 'Como quer ser chamado', valor: campo(v, 'nome'), completa: 'name', erro: erro('nome'), max: 80 })}
              ${campoDe({ nome: 'email', rotulo: 'E-mail', tipo: 'email', valor: campo(v, 'email') || (convite?.email ?? ''), completa: 'username', erro: erro('email') })}
              ${campoDe({ nome: 'senha', rotulo: 'Senha', tipo: 'password', completa: 'new-password', dica: '10 caracteres ou mais. Três ou quatro palavras soltas funcionam bem.', erro: erro('senha') })}
              <button class="botao">Criar conta</button>
            </form>
            <p class="abaixo">${primeira ? '' : html`<a href="/entrar">Já tenho conta</a>`}</p>
            <p class="miudo">Ao criar a conta você aceita os <a href="/termos">termos</a> e a <a href="/privacidade">política de privacidade</a>.</p>`,
    });
  };

  r.get('/convite/:codigo', (c) => c.redirect(`/cadastro?convite=${encodeURIComponent(c.req.param('codigo'))}`, 303));
  r.get('/cadastro', (c) => (c.get('usuario') ? c.redirect('/hoje', 303) : telaDeCadastro(c, { convite: c.req.query('convite') ?? '', voltar: caminhoSeguro(c.req.query('voltar')) })));

  r.post('/cadastro', async (c) => {
    const f = await formulario(c);
    const p = { convite: campo(f, 'convite'), voltar: caminhoSeguro(f['voltar']), valores: f };
    const segundos = s.limites.cadastro.tentar(c.get('ip'));
    if (segundos) return telaDeCadastro(c, { ...p, erro: new Aviso(espera(segundos)), status: 429 });
    try {
      const u = await criarUsuario(s.db, { nome: f['nome'], email: f['email'], senha: f['senha'], convite: p.convite || undefined }, s.config.cadastro, s.agora(), s.config.urlBase.protocol === 'https:');
      entrarComo(c, s, u.id);
      return p.voltar === '/hoje' ? depois(c, '/hoje', 'entrou') : c.redirect(p.voltar, 303);
    } catch (e) {
      if (e instanceof Aviso) return telaDeCadastro(c, { ...p, erro: e, status: 422 });
      throw e;
    }
  });

  const telaDeEsqueci = (c: C, p: { enviado?: boolean; erro?: string; status?: 200 | 422 | 429 } = {}) =>
    pagina(c, {
      titulo: 'Recuperar a senha',
      tipo: 'conta',
      status: p.status ?? 200,
      corpo: p.enviado
        ? html`<h1>Confira seu e-mail</h1><p class="apoio">Se existe conta com esse endereço, o link para criar outra senha chega em instantes. Ele vale por 1 hora.</p>${s.config.email.chave ? '' : aviso('O envio de e-mail ainda não está ligado neste servidor. Quem administra encontra o link no painel, em E-mails.', 'nota')}<p class="abaixo"><a href="/entrar">Voltar para entrar</a></p>`
        : html`<h1>Recuperar a senha</h1><p class="apoio">Escreva o e-mail da conta. Você recebe um link para criar outra senha.</p>${aviso(p.erro)}
            <form method="post" action="/esqueci-a-senha" class="formulario">${campoDe({ nome: 'email', rotulo: 'E-mail', tipo: 'email', completa: 'username' })}<button class="botao">Enviar o link</button></form>
            <p class="abaixo"><a href="/entrar">Voltar para entrar</a></p>`,
    });
  r.get('/esqueci-a-senha', (c) => telaDeEsqueci(c));
  r.post('/esqueci-a-senha', async (c) => {
    const segundos = s.limites.senha.tentar(c.get('ip'));
    if (segundos) return telaDeEsqueci(c, { erro: espera(segundos), status: 429 });
    const email = campoEmail.safeParse(campo(await formulario(c), 'email'));
    if (!email.success) return telaDeEsqueci(c, { erro: email.error.issues[0]!.message, status: 422 });
    const pedido = pedirRedefinicao(s.db, email.data, s.agora());
    // A resposta é igual com ou sem conta, e não espera o envio: o tempo também contaria quem tem cadastro.
    if (pedido) void s.correio({ para: pedido.usuario.email, assunto: `Nova senha do ${marca.nome}`, texto: `Oi, ${pedido.usuario.nome}.\n\nAbra este link para criar outra senha. Ele vale por 1 hora:\n${s.config.urlBase.origin}/nova-senha/${pedido.codigo}\n\nSe não foi você que pediu, ignore esta mensagem. Sua senha continua a mesma.` });
    return telaDeEsqueci(c, { enviado: true });
  });

  const telaDeNovaSenha = (c: C, codigo: string, erro?: Aviso) =>
    pagina(c, {
      titulo: 'Criar outra senha',
      tipo: 'conta',
      status: erro ? 422 : 200,
      corpo: html`<h1>Criar outra senha</h1>${aviso(erro && !erro.campo ? erro.message : undefined)}
        <form method="post" action="/nova-senha/${codigo}" class="formulario">${campoDe({ nome: 'senha', rotulo: 'Senha nova', tipo: 'password', completa: 'new-password', dica: '10 caracteres ou mais.', erro: erro?.campo === 'senha' ? erro.message : undefined })}<button class="botao">Salvar e entrar</button></form>`,
    });
  const linkVencido = (c: C) =>
    pagina(c, { titulo: 'Link vencido', tipo: 'conta', status: 404, corpo: html`<h1>Este link não vale mais</h1><p class="apoio">Ele já foi usado ou passou de 1 hora.</p><p><a class="botao" href="/esqueci-a-senha">Pedir outro link</a></p>` });
  r.get('/nova-senha/:codigo', (c) => (redefinicaoValida(s.db, c.req.param('codigo'), s.agora()) ? telaDeNovaSenha(c, c.req.param('codigo')) : linkVencido(c)));
  r.post('/nova-senha/:codigo', async (c) => {
    const pedido = redefinicaoValida(s.db, c.req.param('codigo'), s.agora());
    if (!pedido) return linkVencido(c);
    try {
      await trocarSenha(s.db, pedido.usuario_id, (await formulario(c))['senha'], s.agora());
    } catch (e) {
      if (e instanceof Aviso) return telaDeNovaSenha(c, c.req.param('codigo'), e);
      throw e;
    }
    entrarComo(c, s, pedido.usuario_id);
    return depois(c, '/hoje', 'senha');
  });

  r.post('/tema', async (c) => {
    const f = await formulario(c);
    setCookie(c, 'tema', f['tema'] === 'escuro' ? 'escuro' : 'claro', { path: '/', sameSite: 'Lax', secure: s.config.urlBase.protocol === 'https:', maxAge: 31_536_000 });
    return c.redirect(caminhoSeguro(f['voltar'], '/'), 303);
  });
  return r;
}
