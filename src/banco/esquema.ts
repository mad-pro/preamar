/** Cada item é uma migração. Nunca edite uma que já rodou: acrescente outra no fim. */
export const migracoes: readonly string[] = [
  `
  create table usuarios (
    id integer primary key,
    email text not null unique collate nocase,
    nome text not null,
    senha_hash text not null,
    papel text not null default 'membro' check (papel in ('dono', 'membro')),
    interesses text not null default '',
    criado_em text not null,
    ultimas_lidas_em text,
    conexao_conferida_em text
  );
  create table sessoes (
    codigo_hash text primary key,
    usuario_id integer not null references usuarios(id) on delete cascade,
    agente text not null default '',
    criada_em text not null,
    vista_em text not null,
    expira_em text not null
  );
  create index sessoes_usuario on sessoes(usuario_id);
  create table convites (
    id integer primary key,
    codigo_hash text not null unique,
    email text collate nocase,
    criado_por integer references usuarios(id) on delete set null,
    criado_em text not null,
    expira_em text not null,
    usado_em text,
    usado_por integer references usuarios(id) on delete set null
  );
  create table redefinicoes (
    codigo_hash text primary key,
    usuario_id integer not null references usuarios(id) on delete cascade,
    criada_em text not null,
    expira_em text not null,
    usada_em text
  );

  create table fontes (
    id integer primary key,
    chave text unique,
    usuario_id integer references usuarios(id) on delete cascade,
    nome text not null,
    url text not null,
    site text not null,
    tipo text not null check (tipo in ('feed', 'lancamentos', 'hn', 'artigos', 'agregado')),
    nivel text not null check (nivel in ('oficial', 'pesquisa', 'imprensa', 'comunidade')),
    peso integer not null check (peso between 1 and 5),
    idioma text not null default 'en',
    so_ia integer not null default 0,
    prefixo text,
    categoria text,
    ativa integer not null default 1,
    motivo text,
    cada_horas integer not null default 0,
    etag text,
    modificado text,
    tentada_em text,
    lida_em text,
    erro text,
    falhas integer not null default 0,
    proxima_em text,
    criada_em text not null
  );
  create unique index fontes_endereco on fontes(coalesce(usuario_id, 0), url);

  create table historias (
    id integer primary key,
    usuario_id integer references usuarios(id) on delete cascade,
    titulo text not null,
    categoria text not null,
    evidencia text not null check (evidencia in ('direta', 'varias', 'uma')),
    veiculos integer not null,
    nota real not null,
    primeira_em text not null,
    ultima_em text not null,
    coletada_em text not null,
    sintese_titulo text,
    sintese_resumo text,
    sintese_importa text,
    sintese_relevancia text check (sintese_relevancia in ('alta', 'media', 'baixa')),
    sintese_por text,
    sintese_em text
  );
  create index historias_dono on historias(usuario_id, ultima_em);
  create table publicacoes (
    id integer primary key,
    fonte_id integer not null references fontes(id) on delete cascade,
    historia_id integer references historias(id) on delete set null,
    guid text not null,
    url text not null,
    url_canonica text not null,
    titulo text not null,
    trecho text not null default '',
    autor text,
    publicada_em text not null,
    coletada_em text not null,
    pontos integer,
    discussao text,
    ligacoes text not null default '[]',
    -- 0: data e hora da fonte. 1: a fonte não informa, vale quando foi vista. 2: a fonte só informa o dia.
    data_estimada integer not null default 0,
    ignorada integer not null default 0,
    unique (fonte_id, guid)
  );
  create index publicacoes_historia on publicacoes(historia_id);
  create index publicacoes_canonica on publicacoes(url_canonica);
  create index publicacoes_data on publicacoes(publicada_em);

  create table assuntos (
    id integer primary key,
    chave text not null unique,
    nome text not null,
    tipo text not null
  );
  create table historias_assuntos (
    historia_id integer not null references historias(id) on delete cascade,
    assunto_id integer not null references assuntos(id) on delete cascade,
    primary key (historia_id, assunto_id)
  ) without rowid;
  create index historias_por_assunto on historias_assuntos(assunto_id, historia_id);
  create virtual table busca using fts5(titulo, sintese, trechos, assuntos, tokenize = "unicode61 remove_diacritics 2");

  create table edicoes (
    id integer primary key,
    data text not null,
    periodo text not null check (periodo in ('manha', 'noite')),
    inicio text not null,
    fim text not null,
    publicada_em text not null,
    lidas integer not null,
    historias integer not null,
    unique (data, periodo)
  );
  create table edicao_itens (
    edicao_id integer not null references edicoes(id) on delete cascade,
    posicao integer not null,
    historia_id integer references historias(id) on delete set null,
    secao text not null,
    destaque integer not null default 0,
    atualizacao integer not null default 0,
    titulo text not null,
    resumo text not null,
    importa text,
    sintese_por text,
    evidencia text not null,
    veiculos integer not null,
    quando text not null,
    fontes text not null,
    primary key (edicao_id, posicao)
  ) without rowid;
  create index edicao_itens_historia on edicao_itens(historia_id);

  create table assinaturas (
    usuario_id integer primary key references usuarios(id) on delete cascade,
    plano text not null,
    ciclo_inicio text not null,
    ciclo_fim text not null,
    dia_ancora integer not null,
    cancela_no_fim integer not null default 0,
    provedor text not null,
    atualizada_em text not null
  );
  create table consultas (
    id integer primary key,
    codigo text not null unique,
    usuario_id integer not null references usuarios(id) on delete cascade,
    canal text not null check (canal in ('portal', 'mcp')),
    pergunta text not null,
    chave text not null,
    de text,
    ate text,
    cobertura integer not null,
    creditos integer not null check (creditos in (0, 1)),
    ciclo_inicio text not null,
    resultados text not null,
    criada_em text not null
  );
  create index consultas_saldo on consultas(usuario_id, ciclo_inicio);
  create unique index consultas_sem_dupla on consultas(usuario_id, ciclo_inicio, chave) where creditos = 1;

  create table vigias (
    id integer primary key,
    usuario_id integer not null references usuarios(id) on delete cascade,
    nome text not null collate nocase,
    termos text not null,
    ativa integer not null default 1,
    criada_em text not null,
    unique (usuario_id, nome)
  );
  create table achados (
    vigia_id integer not null references vigias(id) on delete cascade,
    historia_id integer not null references historias(id) on delete cascade,
    criado_em text not null,
    visto_em text,
    primary key (vigia_id, historia_id)
  ) without rowid;

  create table oauth_clientes (
    id text primary key,
    origem text not null check (origem in ('documento', 'registro')),
    nome text not null,
    site text,
    enderecos text not null,
    metodo text not null check (metodo in ('none', 'client_secret_post', 'client_secret_basic')),
    segredo_hash text,
    criado_em text not null,
    valido_ate text
  );
  create table concessoes (
    id integer primary key,
    usuario_id integer not null references usuarios(id) on delete cascade,
    tipo text not null check (tipo in ('oauth', 'chave')),
    cliente_id text references oauth_clientes(id) on delete cascade,
    nome text not null,
    escopo text not null,
    recurso text not null,
    criada_em text not null,
    usada_em text,
    revogada_em text
  );
  create index concessoes_usuario on concessoes(usuario_id);
  create table oauth_codigos (
    codigo_hash text primary key,
    concessao_id integer not null references concessoes(id) on delete cascade,
    cliente_id text not null,
    endereco text not null,
    desafio text not null,
    expira_em text not null,
    usado_em text
  );
  create table fichas (
    codigo_hash text primary key,
    concessao_id integer not null references concessoes(id) on delete cascade,
    tipo text not null check (tipo in ('acesso', 'renovacao', 'chave')),
    criada_em text not null,
    expira_em text,
    trocada_em text
  );
  create index fichas_concessao on fichas(concessao_id);

  create table mensagens (
    id integer primary key,
    usuario_id integer not null references usuarios(id) on delete cascade,
    canal text not null check (canal in ('portal', 'mcp')),
    assunto text not null,
    texto text not null,
    consulta text,
    criada_em text not null,
    resposta text,
    respondida_em text
  );
  create table emails (
    id integer primary key,
    para text not null,
    assunto text not null,
    texto text not null,
    situacao text not null check (situacao in ('guardado', 'enviado', 'erro')),
    erro text,
    criado_em text not null
  );
  create table execucoes (
    id integer primary key,
    tarefa text not null,
    inicio text not null,
    fim text,
    situacao text not null check (situacao in ('rodando', 'ok', 'erro')),
    detalhe text not null default '{}'
  );
  create index execucoes_tarefa on execucoes(tarefa, inicio);
  `,
  // Quantas fontes existiam quando o resumo foi escrito. Chegando mais, ele é refeito.
  'alter table historias add column sintese_fontes integer;',
  `
  alter table usuarios add column ruido text not null default '';
  create table salvas (
    usuario_id integer not null references usuarios(id) on delete cascade,
    historia_id integer not null references historias(id) on delete cascade,
    criada_em text not null,
    lida_em text,
    primary key (usuario_id, historia_id)
  ) without rowid;
  create index salvas_historia on salvas(historia_id);
  create table repositorios (
    id integer primary key,
    nome text not null unique collate nocase,
    nivel text not null check (nivel in ('a_fundo', 'conhecer')),
    por_que text not null,
    descricao text not null default '',
    linguagem text,
    licenca text,
    estrelas integer,
    topicos text not null default '',
    enviado_em text,
    arquivado integer not null default 0,
    criado_por integer references usuarios(id) on delete set null,
    criado_em text not null,
    conferido_em text,
    problema text
  );
  `,
  `
  -- O redator pode corrigir o tipo que a regra deu.
  alter table historias add column sintese_tipo text;
  -- Tradução curta, para o que não ganhou resumo não aparecer em outro idioma.
  alter table historias add column traducao_titulo text;
  alter table historias add column traducao_resumo text;
  alter table historias add column traducao_por text;
  alter table historias add column traducao_tentativas integer not null default 0;
  -- A ficha de cada repositório, sempre com as mesmas quatro respostas.
  alter table repositorios add column o_que_e text not null default '';
  alter table repositorios add column para_quem text not null default '';
  alter table repositorios add column precisa text not null default '';
  alter table repositorios add column cuidado text not null default '';
  alter table repositorios add column apresentado_em text;
  alter table repositorios add column apresentado_tentativas integer not null default 0;
  -- Sobe a cada coisa que ensina algo sobre a pessoa. Diz quando refazer o que foi aprendido.
  alter table usuarios add column aprendizado integer not null default 0;
  create table avaliacoes (
    usuario_id integer not null references usuarios(id) on delete cascade,
    historia_id integer not null references historias(id) on delete cascade,
    estrelas integer check (estrelas between 1 and 5),
    -- O que pesou na nota, separado por vírgula: assunto, tipo, fonte, ja_sabia.
    pesou text not null default '',
    comentario text not null default '',
    -- A nota que o sistema esperava antes desta. Mostra se ele está acertando mais.
    prevista real,
    canal text not null check (canal in ('portal', 'mcp')),
    criada_em text not null,
    mudada_em text not null,
    primary key (usuario_id, historia_id)
  ) without rowid;
  create index avaliacoes_historia on avaliacoes(historia_id);
  create table aberturas (
    usuario_id integer not null references usuarios(id) on delete cascade,
    historia_id integer not null references historias(id) on delete cascade,
    aberta_em text not null,
    primary key (usuario_id, historia_id)
  ) without rowid;
  create index aberturas_historia on aberturas(historia_id);
  create table preferencias (
    id integer primary key,
    usuario_id integer not null references usuarios(id) on delete cascade,
    texto text not null,
    -- Listas em JSON: há nome com vírgula, como "justiça, leis e política".
    mais text not null default '[]',
    menos text not null default '[]',
    origem text not null check (origem in ('pessoa', 'assistente')),
    criada_em text not null
  );
  create index preferencias_usuario on preferencias(usuario_id);
  create index historias_entrada on historias(primeira_em);
  -- O que a pessoa mandou não levar em conta.
  create table esquecidas (
    usuario_id integer not null references usuarios(id) on delete cascade,
    faceta text not null,
    criada_em text not null,
    primary key (usuario_id, faceta)
  ) without rowid;
  `,
  `
  -- Com qual versão das instruções a tradução foi feita. Quando elas mudam, as notícias recentes são refeitas.
  alter table historias add column traducao_versao integer not null default 0;
  update historias set traducao_tentativas = 0 where traducao_por is null;
  -- As fichas também mudaram de instruções. A antiga fica na tela até a nova chegar.
  update repositorios set apresentado_em = null;
  `,
  `
  -- A imagem que o feed manda com a notícia, ou a capa da página quando o site permite ler.
  alter table publicacoes add column imagem text;
  alter table publicacoes add column capa_lida integer not null default 0;
  -- A miniatura da história: a chave no arquivo de miniaturas e o veículo que publicou a imagem.
  alter table historias add column miniatura text;
  alter table historias add column miniatura_de text;
  alter table historias add column miniatura_tentativas integer not null default 0;
  alter table historias add column miniatura_tentada_em text;
  create index historias_miniatura on historias(miniatura) where miniatura is not null;
  -- Imagem que aparece em várias notícias é logotipo ou arte de seção, e não diz nada de nenhuma.
  create table capas_genericas (chave text primary key, criada_em text not null);
  -- O robots.txt de cada site, para abrir só o que ele permite.
  create table robots (site text primary key, regras text not null, valido_ate text not null);
  `,
];
