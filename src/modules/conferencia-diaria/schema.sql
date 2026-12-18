CREATE TABLE IF NOT EXISTS cd_lotes (
 id BIGSERIAL PRIMARY KEY, data DATE NOT NULL, tipo TEXT NOT NULL CHECK(tipo IN ('alterados','entrando','saindo')),
 arquivo TEXT, importado_por BIGINT, importado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 UNIQUE(data,tipo)
);
CREATE TABLE IF NOT EXISTS cd_itens (
 id BIGSERIAL PRIMARY KEY, lote_id BIGINT NOT NULL REFERENCES cd_lotes(id) ON DELETE CASCADE,
 codigo TEXT NOT NULL, ean TEXT, descricao TEXT NOT NULL, preco_referencia NUMERIC(12,3),
 preco_normal_terminal NUMERIC(12,3), preco_promocional_terminal NUMERIC(12,3),
 inicio_promocao DATE, fim_promocao DATE, alterado_em TIMESTAMPTZ, usuario_alteracao TEXT,
 status TEXT NOT NULL DEFAULT 'pendente' CHECK(status IN ('pendente','conferido','divergente')),
 preco_encontrado NUMERIC(12,3), observacao TEXT, conferido_por BIGINT, conferido_em TIMESTAMPTZ,
 UNIQUE(lote_id,codigo)
);
CREATE INDEX IF NOT EXISTS cd_lotes_data_idx ON cd_lotes(data DESC);
CREATE INDEX IF NOT EXISTS cd_itens_lote_idx ON cd_itens(lote_id,status);
CREATE TABLE IF NOT EXISTS cd_historico (
 id BIGSERIAL PRIMARY KEY, item_id BIGINT REFERENCES cd_itens(id) ON DELETE SET NULL, lote_id BIGINT,
 usuario_id BIGINT, acao TEXT NOT NULL, detalhes JSONB, criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Configuração protegida, gerenciada pela interface (sem variáveis .env).
CREATE TABLE IF NOT EXISTS cd_config (
 id SMALLINT PRIMARY KEY CHECK(id=1),
 senha_hash TEXT NOT NULL,
 alterado_por BIGINT,
 atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- V74.96: sequência das alterações de preço, preservando importações anteriores.
ALTER TABLE cd_itens ADD COLUMN IF NOT EXISTS historico_precos JSONB;
