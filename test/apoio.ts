import { Banco } from '../src/banco/conexao.ts';
import type { Nivel } from '../src/coleta/catalogo.ts';
import { enderecoCanonico } from '../src/coleta/endereco.ts';
import { agrupar } from '../src/historias/agrupar.ts';

export const AGORA = new Date('2026-12-18T21:30:00Z'); // 18h30 em Brasília
export const em = (horas: number) => new Date(AGORA.getTime() + horas * 3_600_000);

export function bancoNovo() {
  return new Banco(':memory:');
}

let serie = 0;
export function fonte(db: Banco, p: { nome?: string; nivel?: Nivel; peso?: number; tipo?: string; dono?: number; url?: string; idioma?: 'pt' | 'en' } = {}) {
  const n = ++serie;
  return db.rodar(
    'insert into fontes (idioma, nome, url, site, tipo, nivel, peso, usuario_id, criada_em) values (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    p.idioma ?? 'en',
    p.nome ?? `Fonte ${n}`, p.url ?? `https://fonte${n}.com/feed`, `https://fonte${n}.com/`, p.tipo ?? 'feed', p.nivel ?? 'imprensa', p.peso ?? 3, p.dono, AGORA,
  ).id;
}

export function publicacao(db: Banco, fonteId: number, titulo: string, p: { trecho?: string; quando?: Date; url?: string; coletada?: Date; pontos?: number } = {}) {
  const n = ++serie;
  const url = p.url ?? `https://fonte${fonteId}.com/${n}`;
  const quando = p.quando ?? em(-2);
  return db.rodar(
    'insert into publicacoes (fonte_id, guid, url, url_canonica, titulo, trecho, publicada_em, coletada_em, pontos) values (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    fonteId, `g${n}`, url, enderecoCanonico(url), titulo, p.trecho ?? '', quando, p.coletada ?? quando, p.pontos,
  ).id;
}

/** Cria a notícia e já devolve a história em que ela caiu. */
export function historia(db: Banco, titulo: string, p: Parameters<typeof publicacao>[3] & Parameters<typeof fonte>[1] = {}) {
  const id = publicacao(db, fonte(db, p), titulo, p.url ? { ...p, url: `${p.url}/${++serie}` } : p);
  agrupar(db, AGORA);
  return db.um<{ historia_id: number }>('select historia_id from publicacoes where id = ?', id)!.historia_id;
}

// Manchetes de fundo: com um acervo mínimo a busca consegue medir o que é raro.
export const ACERVO = [
  'OpenAI opens cheaper voice model to developers', 'Google updates Gemini for spreadsheets', 'Anthropic signs deal with university', 'Meta presents smart glasses with assistant', 'Robot startup raises $20 million',
  'Regulators question chip exports', 'Câmara adia votação do Marco Legal da IA', 'New benchmark tests agents on office tasks', 'Hospital uses AI to read scans', 'NVIDIA shows new data center rack', 'Microsoft adds Copilot to calendar',
  'Researchers find flaw in safety tests', 'Universidade cria curso de IA', 'Apple delays Siri upgrade', 'Artists sue image generator over copyright', 'Cloud costs fall as chips improve', 'Mistral publishes small open model', 'Music label licenses catalog to AI company',
];
export function acervo(db: Banco) {
  for (const t of ACERVO) publicacao(db, fonte(db, { idioma: /^(Câmara|Universidade)/.test(t) ? 'pt' : 'en' }), t, { quando: em(-30) });
  agrupar(db, AGORA);
}
