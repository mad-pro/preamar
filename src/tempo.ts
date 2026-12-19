/** Datas são gravadas em UTC e mostradas no horário de Brasília. */
export const FUSO = 'America/Sao_Paulo';
export const MINUTO = 60_000;
export const HORA = 60 * MINUTO;
export const DIA = 24 * HORA;

const emPartes = new Intl.DateTimeFormat('en-CA', {
  timeZone: FUSO,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export interface Partes {
  ano: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
  segundo: number;
}

export function partes(d: Date): Partes {
  const p: Record<string, number> = {};
  for (const { type, value } of emPartes.formatToParts(d)) if (type !== 'literal') p[type] = Number(value);
  return { ano: p['year']!, mes: p['month']!, dia: p['day']!, hora: p['hour']!, minuto: p['minute']!, segundo: p['second']! };
}

const dois = (n: number) => String(n).padStart(2, '0');

/** Dia do calendário em Brasília, no formato AAAA-MM-DD. */
export function dataLocal(d: Date): string {
  const p = partes(d);
  return `${p.ano}-${dois(p.mes)}-${dois(p.dia)}`;
}

/** O instante em que o relógio de Brasília marca aquela data e hora. */
export function instante(data: string, hora = 0, minuto = 0): Date {
  const [a, m, d] = data.split('-').map(Number) as [number, number, number];
  const alvo = Date.UTC(a, m - 1, d, hora, minuto);
  let t = alvo;
  for (let i = 0; i < 3; i++) {
    const p = partes(new Date(t));
    const visto = Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo);
    if (visto === alvo) break;
    t += alvo - visto;
  }
  return new Date(t);
}

export function dataValida(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function somarDias(data: string, n: number): string {
  return new Date(Date.parse(`${data}T00:00:00Z`) + n * DIA).toISOString().slice(0, 10);
}

/** Mesmo dia do mês seguinte. O dia 31 cai no último dia dos meses curtos. */
export function somarMes(d: Date, diaAncora: number): Date {
  const ano = d.getUTCFullYear();
  const mes = d.getUTCMonth() + 1;
  const ultimo = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(ano, mes, Math.min(diaAncora, ultimo), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()),
  );
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

const comoData = (d: Date | string) => (typeof d === 'string' ? (d.length === 10 ? d : dataLocal(new Date(d))) : dataLocal(d));

export function diaDaSemana(d: Date | string): string {
  return SEMANA[new Date(`${comoData(d)}T00:00:00Z`).getUTCDay()]!;
}

export function dataPorExtenso(d: Date | string): string {
  const [a, m, dd] = comoData(d).split('-').map(Number) as [number, number, number];
  return `${dd === 1 ? '1º' : dd} de ${MESES[m - 1]} de ${a}`;
}

export function dataCurta(d: Date | string, agora = new Date()): string {
  const [a, m, dd] = comoData(d).split('-') as [string, string, string];
  return a === dataLocal(agora).slice(0, 4) ? `${dd}/${m}` : `${dd}/${m}/${a}`;
}

export function horaTexto(d: Date | string): string {
  const p = partes(new Date(d));
  return p.minuto ? `${p.hora}h${dois(p.minuto)}` : `${p.hora}h`;
}

export function dataHora(d: Date | string, agora = new Date()): string {
  return `${dataCurta(d, agora)} às ${horaTexto(d)}`;
}

export function haQuanto(d: Date | string, agora = new Date()): string {
  const dif = agora.getTime() - new Date(d).getTime();
  if (dif < 2 * MINUTO) return 'agora há pouco';
  if (dif < HORA) return `há ${Math.floor(dif / MINUTO)} min`;
  if (dif < DIA) return `há ${Math.floor(dif / HORA)} h`;
  const dias = Math.round((Date.parse(dataLocal(agora)) - Date.parse(dataLocal(new Date(d)))) / DIA);
  if (dias <= 1) return 'ontem';
  return dias < 8 ? `há ${dias} dias` : dataCurta(d, agora);
}
