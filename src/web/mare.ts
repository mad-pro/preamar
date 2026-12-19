import { raw } from 'hono/html';
import { plural } from '../texto.ts';

/**
 * A maré do dia: quantas publicações entraram em cada hora. A água cheia é o que já veio, a linha tracejada é a média
 * dos últimos dias. A régua de baixo é a escala graduada das cartas náuticas, com uma casa por hora.
 */
export interface Marca {
  /** Hora do dia, de 0 a 24, com fração. */
  hora: number;
  titulo: string;
  href: string;
}
export interface DadosDaMare {
  horas: number[];
  media: number[] | null;
  total: number;
  /** Hora atual, ou 24 quando o dia acabou. */
  ate: number;
  marcas?: Marca[];
}

const escapar = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function suave(horas: number[], x: number, limite = 24): number {
  let soma = 0;
  let pesos = 0;
  horas.forEach((v, h) => {
    if (h >= limite) return;
    const d = (x - (h + 0.5)) / 1.25;
    const p = Math.exp(-0.5 * d * d);
    soma += v * p;
    pesos += p;
  });
  return pesos ? soma / pesos : 0;
}

function desenhar(d: DadosDaMare, L: number, A: number, classe: string): string {
  const base = A - 34;
  const topo = 30;
  const x = (h: number) => Math.round((h / 24) * L * 10) / 10;
  const passos = (fim: number) => Array.from({ length: Math.floor(fim * 4) + 1 }, (_, i) => i / 4).concat(fim % 0.25 ? [fim] : []);
  const pico = Math.max(1, ...passos(24).map((h) => Math.max(h <= d.ate ? suave(d.horas, h, Math.ceil(d.ate)) : 0, d.media ? suave(d.media, h) : 0)));
  const y = (v: number, escala = 1) => Math.round((base - 8 - (v / pico) * (base - topo - 8) * escala) * 10) / 10;
  const real = (h: number) => suave(d.horas, h, Math.ceil(d.ate));
  const linha = (f: (h: number) => number, fim: number, escala = 1) => passos(fim).map((h, i) => `${i ? 'L' : 'M'}${x(h)} ${y(f(h), escala)}`).join('');
  const agua = [1, 0.68, 0.36].map((e, i) => `<path class="m-agua-${i + 1}" d="${linha(real, d.ate, e)}L${x(d.ate)} ${base}L0 ${base}z"/>`).join('');
  const casa = L / 24;
  const regua = Array.from({ length: 24 }, (_, h) => `<rect class="${h < d.ate && h + 1 > d.ate ? 'm-casa agora' : h % 2 ? 'm-casa vazia' : 'm-casa'}" x="${x(h)}" y="${base}" width="${casa.toFixed(2)}" height="7"/>`).join('');
  const estreito = L < 600;
  const rotulos = (estreito ? [0, 7, 12, 18, 24] : [0, 3, 7, 10, 12, 15, 18, 21, 24])
    .map((h) => `<text class="m-hora${h === 7 || h === 18 ? ' forte' : ''}" x="${Math.min(Math.max(x(h), 2), L - 2)}" y="${A - 8}" text-anchor="${h === 0 ? 'start' : h === 24 ? 'end' : 'middle'}">${h}h</text>`)
    .join('');
  const edicoes = [7, 18].map((h) => `<path class="m-edicao" d="M${x(h)} ${topo - 12}V${base}"/><text class="m-nome" x="${x(h) + 7}" y="${topo - 4}">${estreito ? (h === 7 ? 'manhã' : 'noite') : h === 7 ? 'edição da manhã' : 'edição da noite'}</text>`).join('');
  const agora = d.ate < 24 ? `<path class="m-agora" d="M${x(d.ate)} ${y(real(d.ate))}V${base + 7}"/><circle class="m-facho" cx="${x(d.ate)}" cy="${y(real(d.ate))}" r="5"/>` : '';
  const marcas = (d.marcas ?? [])
    .filter((m) => m.hora <= d.ate)
    .map((m, i) => `<a href="${escapar(m.href)}" class="m-marca"><title>${escapar(m.titulo)}</title><circle class="m-alvo" cx="${x(m.hora)}" cy="${y(real(m.hora))}" r="16"/><circle class="m-ponto" cx="${x(m.hora)}" cy="${y(real(m.hora))}" r="10"/><text x="${x(m.hora)}" y="${y(real(m.hora)) + 4}" text-anchor="middle">${i + 1}</text></a>`)
    .join('');
  return `<svg class="mare ${classe}" viewBox="0 0 ${L} ${A}" role="group" aria-label="${escapar(descrever(d))}">${agua}<path class="m-linha" d="${linha(real, d.ate)}"/>${d.media ? `<path class="m-prevista" d="${linha((h) => suave(d.media!, h), 24)}"/>` : ''}${edicoes}${regua}${agora}${marcas}${rotulos}</svg>`;
}

export function descrever(d: DadosDaMare): string {
  const cheia = d.horas.indexOf(Math.max(...d.horas));
  return d.total ? `${plural(d.total, 'publicação', 'publicações')} hoje até agora. Hora mais cheia: entre ${cheia}h e ${cheia + 1}h.` : 'Nenhuma publicação hoje até agora.';
}

/** Dois desenhos, um para tela larga e outro para celular, para o texto não encolher. O CSS mostra um só. */
export const mare = (d: DadosDaMare) => raw(`<figure class="mare-quadro">${desenhar(d, 1120, 250, 'larga')}${desenhar(d, 380, 210, 'estreita')}<figcaption><span class="m-legenda cheia">lidas hoje</span>${d.media ? '<span class="m-legenda prevista">média dos últimos 7 dias</span>' : ''}</figcaption></figure>`);
