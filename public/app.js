// Melhorias pequenas. Sem este arquivo o site inteiro continua funcionando.
document.addEventListener('click', async (e) => {
  const copiar = e.target.closest('[data-copiar]');
  if (copiar) {
    const antes = copiar.dataset.rotulo ?? (copiar.dataset.rotulo = copiar.textContent);
    try {
      await navigator.clipboard.writeText(copiar.dataset.copiar);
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
