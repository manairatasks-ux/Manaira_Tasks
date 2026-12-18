-- V74.90: pontos sazonais independentes; pontos fixos referenciados, nunca copiados.
CREATE TABLE IF NOT EXISTS ps_pontos (
 id BIGSERIAL PRIMARY KEY, codigo VARCHAR(40) NOT NULL UNIQUE, nome TEXT NOT NULL,
 setor TEXT, inicio DATE NOT NULL, fim DATE NOT NULL, observacao TEXT,
 ativo BOOLEAN NOT NULL DEFAULT TRUE, x NUMERIC(8,6), y NUMERIC(8,6),
 criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(), atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 CONSTRAINT ps_periodo CHECK(fim>=inicio),
 CONSTRAINT ps_x CHECK(x IS NULL OR (x>=0 AND x<=1)),
 CONSTRAINT ps_y CHECK(y IS NULL OR (y>=0 AND y<=1))
);
CREATE TABLE IF NOT EXISTS ps_produtos (
 id BIGSERIAL PRIMARY KEY,
 fixo_id BIGINT REFERENCES pe_pontos(id) ON DELETE RESTRICT,
 sazonal_id BIGINT REFERENCES ps_pontos(id) ON DELETE RESTRICT,
 codigo_produto TEXT NOT NULL, descricao TEXT NOT NULL DEFAULT '',
 inicio DATE NOT NULL DEFAULT CURRENT_DATE, fim DATE,
 observacao TEXT, criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 CONSTRAINT ps_produto_unico_tipo CHECK ((fixo_id IS NULL) <> (sazonal_id IS NULL)),
 CONSTRAINT ps_produto_periodo CHECK(fim IS NULL OR fim>=inicio)
);
CREATE INDEX IF NOT EXISTS ps_produtos_codigo ON ps_produtos(codigo_produto);
CREATE INDEX IF NOT EXISTS ps_produtos_fixo ON ps_produtos(fixo_id);
CREATE INDEX IF NOT EXISTS ps_produtos_sazonal ON ps_produtos(sazonal_id);
CREATE UNIQUE INDEX IF NOT EXISTS ps_produtos_unico_fixo ON ps_produtos(fixo_id,codigo_produto) WHERE fixo_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ps_produtos_unico_sazonal ON ps_produtos(sazonal_id,codigo_produto) WHERE sazonal_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS ps_auditoria (
 id BIGSERIAL PRIMARY KEY, usuario_id BIGINT, acao TEXT NOT NULL, entidade TEXT NOT NULL,
 registro_id BIGINT, antes JSONB, depois JSONB, criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ps_auditoria_recente ON ps_auditoria(criado_em DESC);
