import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { Banco } from './banco/conexao.ts';
import { semearFontes } from './coleta/coletor.ts';
import { lerConfig } from './config.ts';
import { novoCodigo } from './contas/segredos.ts';
import { trocarSenha } from './contas/usuarios.ts';
import { Agenda } from './edicoes/agenda.ts';
import { agoraDe } from './edicoes/leitura.ts';
import { itensDe, reunirPorSintese, ultimaEdicao, vezAtual } from './edicoes/publicar.ts';
import { redatorAnthropic } from './redacao/anthropic.ts';
import { gravarSintese, INSTRUCOES, materialDe } from './redacao/redator.ts';
import { criarBuscador } from './rede.ts';

const AJUDA = `Uso: npm run cli -- <comando>

  coletar                      lê todas as fontes agora
  publicar                     publica a edição da vez
  redacao [quantas]            mostra, em JSON, as notícias sem resumo e as instruções de escrita
  redacao gravar <arquivo>     grava resumos prontos: [{ "id": 1, "titulo": "...", "resumo": "...", "importa": "...", "categoria": "...", "relevancia": "..." }]
  republicar                   refaz a última edição com os resumos gravados
  senha <email>                cria uma senha nova e mostra na tela`;

const config = lerConfig();
const db = new Banco(config.banco);
const agora = () => new Date();
const [comando, ...args] = process.argv.slice(2);
const agenda = () => new Agenda({ db, buscar: criarBuscador(config.agenteHttp), redator: config.redacao.ligada ? redatorAnthropic(config.redacao.modelo) : null, agora, coletaMinutos: config.coletaMinutos });

/** As que estão na última edição, depois as que entraram desde então. */
function semResumo(quantas: number): number[] {
  const e = ultimaEdicao(db);
  const daEdicao = e ? itensDe(db, e.id).flatMap((i) => i.historia_id ?? []) : [];
  const novas = agoraDe(db, 0, agora(), { limite: 60 }).historias.map((h) => h.id);
  return [...new Set([...daEdicao, ...novas])].filter((id) => db.um('select 1 from historias where id = ? and sintese_por is null and usuario_id is null', id)).slice(0, quantas);
}

try {
  if (comando === 'coletar') {
    semearFontes(db, agora());
    console.log(JSON.stringify(await agenda().coletar({ forcar: true }), null, 2));
  } else if (comando === 'publicar') {
    console.log(JSON.stringify(await agenda().publicar(vezAtual(agora())), null, 2));
  } else if (comando === 'redacao' && args[0] === 'gravar') {
    if (!args[1]) throw new Error('Diga o arquivo.');
    const lista = z.array(z.looseObject({ id: z.number().int() })).parse(JSON.parse(readFileSync(args[1], 'utf8')));
    const ids: number[] = [];
    for (const { id, ...s } of lista) {
      try {
        gravarSintese(db, id, s, 'assistente', agora());
        ids.push(id);
      } catch (e) {
        console.error(`História ${id}: ${e instanceof Error ? e.message : e}`);
        process.exitCode = 1;
      }
    }
    console.log(`${ids.length} resumos gravados. ${reunirPorSintese(db, ids)} histórias repetidas foram juntadas.`);
  } else if (comando === 'redacao') {
    const ids = semResumo(Number(args[0]) || 30);
    console.log(JSON.stringify({ instrucoes: INSTRUCOES, historias: ids.map((id) => materialDe(db, id)) }, null, 1));
  } else if (comando === 'republicar') {
    const e = ultimaEdicao(db);
    if (!e) throw new Error('Não há edição publicada.');
    const vez = { data: e.data, periodo: e.periodo, fim: new Date(e.fim) };
    db.rodar('delete from edicoes where id = ?', e.id);
    console.log(JSON.stringify(await agenda().publicar(vez), null, 2));
  } else if (comando === 'senha') {
    const u = db.um<{ id: number }>('select id from usuarios where email = ?', args[0] ?? '');
    if (!u) throw new Error('Não achei conta com esse e-mail.');
    const senha = novoCodigo('', 12);
    await trocarSenha(db, u.id, senha, agora());
    console.log(`Senha nova: ${senha}`);
  } else console.log(AJUDA);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  db.fechar();
}
