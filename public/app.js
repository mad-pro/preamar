// Melhorias pequenas. Sem este arquivo o site inteiro continua funcionando.
document.addEventListener('click', async (e) => {
  const copiar = e.target.closest('[data-copiar], [data-copiar-de]');
  if (copiar) {
    const antes = copiar.dataset.rotulo ?? (copiar.dataset.rotulo = copiar.textContent);
    try {
      await navigator.clipboard.writeText(copiar.dataset.copiar ?? document.getElementById(copiar.dataset.copiarDe).value);
      copiar.textContent = 'Copiado';
    } catch {
      copiar.textContent = 'Selecione e copie';
    }
    copiar.setAttribute('aria-live', 'polite');
    setTimeout(() => (copiar.textContent = antes), 1800);
  }
  const confirma = e.target.closest('[data-confirma]');
  if (confirma && !window.confirm(confirma.dataset.confirma)) e.preventDefault();
  for (const menu of document.querySelectorAll('.menu[open]')) if (!menu.contains(e.target)) menu.open = false;
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  for (const menu of document.querySelectorAll('.menu[open]')) {
    menu.open = false;
    menu.querySelector('summary').focus();
  }
});
const enviar = async (form, botao) => {
  const r = await fetch(form.action, { method: 'POST', body: new URLSearchParams(new FormData(form, botao)), headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
};
// A nota vale no toque. Logo abaixo aparece o que ela ensinou, e onde corrigir se não for isso.
const mostrarNota = (lugar, { estrelas, html }) => {
  lugar.querySelector('.depois-da-nota').innerHTML = html;
  lugar.querySelector('.para-voce')?.remove();
  if (!estrelas) for (const e of lugar.querySelectorAll('.estrelas input')) e.checked = false;
};
const esperas = new WeakMap();
document.addEventListener('change', (e) => {
  const form = e.target.closest('[data-nota]');
  if (!form) return;
  clearTimeout(esperas.get(form));
  // No teclado, as setas passam de estrela em estrela: só envia quando para numa delas.
  esperas.set(form, setTimeout(async () => {
    try {
      mostrarNota(form.closest('[data-historia]'), await enviar(form));
    } catch {
      form.submit();
    }
  }, 450));
});
document.addEventListener('submit', async (e) => {
  const form = e.target;
  if (!form.matches('[data-motivo]')) return;
  e.preventDefault();
  const lugar = form.closest('[data-historia]');
  try {
    const r = await enviar(form, e.submitter);
    mostrarNota(lugar, r);
    if (r.estrelas) lugar.querySelector('.motivo input[name=comentario]').focus();
  } catch {
    form.submit();
  }
});
// A imagem do cartão não é um segundo link para o leitor de tela. Com o mouse, clicar nela abre a notícia, como o título.
document.addEventListener('click', (e) => {
  const capa = e.target instanceof Element ? e.target.closest('.capa') : null;
  const titulo = capa?.closest('.historia')?.querySelector('h2 a, h3 a');
  if (titulo) titulo.click();
});

// Abrir a matéria original conta como um interesse leve. Só vai qual notícia foi.
for (const tipo of ['click', 'auxclick']) document.addEventListener(tipo, (e) => {
  const id = e.target.closest('.de-onde a[target], .fio a[target]') && e.target.closest('[data-historia]')?.dataset.historia;
  if (id) navigator.sendBeacon(`/historias/${id}/abriu`);
});
// Salvar não recarrega a página. Se a rede falhar, o formulário segue o caminho comum.
document.addEventListener('submit', async (e) => {
  const botao = e.submitter;
  if (!botao?.matches('[data-salvar]')) return;
  e.preventDefault();
  if (botao.ariaBusy === 'true') return;
  botao.ariaBusy = 'true';
  try {
    const { salva } = await enviar(e.target, botao);
    botao.value = salva ? 'tirar' : 'salvar';
    botao.querySelector('span').textContent = salva ? 'Salva' : 'Salvar';
  } catch {
    botao.removeAttribute('data-salvar');
    e.target.requestSubmit(botao);
  } finally {
    botao.ariaBusy = null;
  }
});
// Dois cliques no mesmo botão não enviam duas vezes.
document.addEventListener('submit', (e) => {
  if (e.defaultPrevented) return;
  if (e.target.dataset.enviado) return e.preventDefault();
  e.target.dataset.enviado = '1';
  if (e.submitter?.classList.contains('botao')) e.submitter.setAttribute('aria-busy', 'true');
});
window.addEventListener('pageshow', () => {
  for (const f of document.forms) delete f.dataset.enviado;
});
// O recado aparece uma vez: recarregar a página não mostra de novo.
const url = new URL(location.href);
if (url.searchParams.has('ok')) {
  url.searchParams.delete('ok');
  history.replaceState(null, '', url);
}
