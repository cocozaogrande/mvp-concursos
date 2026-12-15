-- Schema do sistema de apostilas. Compatível com Postgres/Supabase e PGlite.

CREATE TABLE IF NOT EXISTS fontes (
  id            serial PRIMARY KEY,
  nome          text NOT NULL,
  tipo          text NOT NULL DEFAULT 'url',       -- url | rss | banca | diario_oficial
  url           text NOT NULL UNIQUE,
  ativo         boolean NOT NULL DEFAULT true,
  ultima_varredura timestamptz,
  criado_em     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS editais (
  id              serial PRIMARY KEY,
  orgao           text NOT NULL,
  sigla_orgao     text,
  banca           text NOT NULL,
  titulo          text NOT NULL,
  numero_edital   text,
  categoria       text CHECK (categoria IN ('policia','bancario','tribunal','prefeitura','educacao','saude','outros')),
  nivel           text,                              -- fundamental | medio | superior
  uf              text,
  vagas_total     integer,
  salario_min     numeric(12,2),
  salario_max     numeric(12,2),
  taxa_min        numeric(8,2),
  taxa_max        numeric(8,2),
  inscricao_inicio date,
  inscricao_fim   date,
  data_prova      date,
  data_prova_obs  text,
  url_edital      text UNIQUE,
  url_pdf         text,
  pdf_path        text,
  fonte_id        integer REFERENCES fontes(id),
  status          text NOT NULL DEFAULT 'novo'
                  CHECK (status IN ('novo','selecionado','em_producao','publicado','descartado')),
  formato_questao text NOT NULL DEFAULT 'multipla_escolha_5'
                  CHECK (formato_questao IN ('certo_errado','multipla_escolha_4','multipla_escolha_5')),
  dados_extras    jsonb NOT NULL DEFAULT '{}'::jsonb,
  criado_em       timestamptz NOT NULL DEFAULT now(),
  atualizado_em   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cargos (
  id            serial PRIMARY KEY,
  edital_id     integer NOT NULL REFERENCES editais(id) ON DELETE CASCADE,
  nome          text NOT NULL,
  vagas         integer,
  salario       numeric(12,2),
  taxa_inscricao numeric(8,2),
  nivel         text,
  data_prova    date,
  UNIQUE (edital_id, nome)
);

CREATE TABLE IF NOT EXISTS disciplinas (
  id                 serial PRIMARY KEY,
  edital_id          integer NOT NULL REFERENCES editais(id) ON DELETE CASCADE,
  nome               text NOT NULL,
  ordem              integer NOT NULL DEFAULT 0,
  num_questoes_prova integer,                         -- peso na prova real (para plano e distribuição)
  UNIQUE (edital_id, nome)
);

CREATE TABLE IF NOT EXISTS cargo_disciplinas (
  cargo_id      integer NOT NULL REFERENCES cargos(id) ON DELETE CASCADE,
  disciplina_id integer NOT NULL REFERENCES disciplinas(id) ON DELETE CASCADE,
  PRIMARY KEY (cargo_id, disciplina_id)
);

CREATE TABLE IF NOT EXISTS topicos (
  id            serial PRIMARY KEY,
  disciplina_id integer NOT NULL REFERENCES disciplinas(id) ON DELETE CASCADE,
  ordem         integer NOT NULL DEFAULT 0,
  titulo        text NOT NULL
);

-- Uma apostila = um produto = edital + conjunto de cargos que compartilham o conteúdo.
CREATE TABLE IF NOT EXISTS apostilas (
  id                      serial PRIMARY KEY,
  edital_id               integer NOT NULL REFERENCES editais(id) ON DELETE CASCADE,
  titulo                  text NOT NULL,
  cargo_ids               integer[] NOT NULL,
  status                  text NOT NULL DEFAULT 'rascunho'
                          CHECK (status IN ('rascunho','em_revisao','aprovada','pdf_pronto','publicada')),
  questoes_por_disciplina integer NOT NULL DEFAULT 20,
  pdf_path                text,
  pdf_paginas             integer,
  num_questoes            integer,
  criado_em               timestamptz NOT NULL DEFAULT now(),
  atualizado_em           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS resumos (
  id          serial PRIMARY KEY,
  apostila_id integer NOT NULL REFERENCES apostilas(id) ON DELETE CASCADE,
  topico_id   integer NOT NULL REFERENCES topicos(id) ON DELETE CASCADE,
  markdown    text NOT NULL,
  status      text NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','revisado','aprovado')),
  origem      text NOT NULL DEFAULT 'claude' CHECK (origem IN ('claude','mock','manual')),
  geracao_id  integer,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (apostila_id, topico_id)
);

CREATE TABLE IF NOT EXISTS questoes (
  id            serial PRIMARY KEY,
  apostila_id   integer NOT NULL REFERENCES apostilas(id) ON DELETE CASCADE,
  disciplina_id integer NOT NULL REFERENCES disciplinas(id) ON DELETE CASCADE,
  topico_id     integer REFERENCES topicos(id) ON DELETE SET NULL,
  ordem         integer NOT NULL DEFAULT 0,
  tipo          text NOT NULL CHECK (tipo IN ('certo_errado','multipla_escolha')),
  enunciado     text NOT NULL,
  alternativas  jsonb,                                -- [{letra:'A',texto:'...'}]; null em certo/errado
  gabarito      text NOT NULL,                        -- 'A'..'E' ou 'C'/'E'
  comentario    text NOT NULL,
  dificuldade   text,
  status        text NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','revisado','aprovado')),
  origem        text NOT NULL DEFAULT 'claude' CHECK (origem IN ('claude','mock','manual')),
  geracao_id    integer
);

CREATE TABLE IF NOT EXISTS plano_estudos (
  id          serial PRIMARY KEY,
  apostila_id integer NOT NULL UNIQUE REFERENCES apostilas(id) ON DELETE CASCADE,
  semanas     jsonb NOT NULL,                        -- [{semana, inicio, fim, blocos:[{disciplina, topicos[], horas}]}]
  status      text NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','revisado','aprovado')),
  gerado_em   timestamptz NOT NULL DEFAULT now()
);

-- Toda chamada à API da Anthropic é registrada aqui (rastreabilidade + custo).
CREATE TABLE IF NOT EXISTS geracoes_log (
  id             serial PRIMARY KEY,
  edital_id      integer REFERENCES editais(id) ON DELETE SET NULL,
  apostila_id    integer REFERENCES apostilas(id) ON DELETE SET NULL,
  etapa          text NOT NULL,                      -- radar | extracao | resumo | questoes | copy
  alvo           text,
  modelo         text NOT NULL,
  prompt_sistema text,
  prompt_usuario text,
  resposta       text,
  tokens_in      integer NOT NULL DEFAULT 0,
  tokens_out     integer NOT NULL DEFAULT 0,
  tokens_cache_leitura integer NOT NULL DEFAULT 0,
  tokens_cache_escrita integer NOT NULL DEFAULT 0,
  custo_usd      numeric(12,6) NOT NULL DEFAULT 0,
  duracao_ms     integer,
  status         text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','erro','mock')),
  erro           text,
  criado_em      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_geracoes_edital ON geracoes_log(edital_id);
CREATE INDEX IF NOT EXISTS idx_geracoes_apostila ON geracoes_log(apostila_id);

CREATE TABLE IF NOT EXISTS anuncios (
  id          serial PRIMARY KEY,
  apostila_id integer NOT NULL REFERENCES apostilas(id) ON DELETE CASCADE,
  variante    text NOT NULL,                         -- A | B | C
  texto       text NOT NULL,
  ativo       boolean NOT NULL DEFAULT false,
  geracao_id  integer,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (apostila_id, variante)
);

CREATE TABLE IF NOT EXISTS produtos_kiwify (
  id                  serial PRIMARY KEY,
  apostila_id         integer NOT NULL UNIQUE REFERENCES apostilas(id) ON DELETE CASCADE,
  kiwify_product_id   text,
  kiwify_offer_id     text,
  checkout_url        text,
  preco_cheio         numeric(8,2) NOT NULL DEFAULT 79.00,
  preco               numeric(8,2) NOT NULL DEFAULT 19.90,
  status              text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','criado','arquivo_enviado','publicado','erro')),
  payload             jsonb NOT NULL DEFAULT '{}'::jsonb,
  erro                text,
  criado_em           timestamptz NOT NULL DEFAULT now(),
  atualizado_em       timestamptz NOT NULL DEFAULT now()
);
