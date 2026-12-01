-- V74.42: conferência física por item, lote e validade. Migração aditiva.
CREATE TABLE IF NOT EXISTS receb_conferencias (
 nota_id BIGINT PRIMARY KEY REFERENCES receb_notas(id) ON DELETE RESTRICT,
 status VARCHAR(30) NOT NULL DEFAULT 'EM_ANDAMENTO' CHECK(status IN ('EM_ANDAMENTO','AGUARDANDO_SUPERVISOR','LIBERADA')),
 responsavel_id INTEGER NOT NULL REFERENCES usuarios(id),
 iniciada_em TIMESTAMPTZ NOT NULL DEFAULT now(),
 concluida_em TIMESTAMPTZ,
 liberada_em TIMESTAMPTZ,
 liberada_por INTEGER REFERENCES usuarios(id),
 observacao TEXT NOT NULL DEFAULT '',
 atualizada_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS receb_conferencia_itens (
 id BIGSERIAL PRIMARY KEY,
 nota_id BIGINT NOT NULL REFERENCES receb_conferencias(nota_id) ON DELETE RESTRICT,
 numero_item INTEGER NOT NULL,
 codigo VARCHAR(70) NOT NULL DEFAULT '',
 ean VARCHAR(32) NOT NULL DEFAULT '',
 descricao VARCHAR(300) NOT NULL,
 unidade VARCHAR(12) NOT NULL DEFAULT 'UN',
 quantidade_nf NUMERIC(16,4) NOT NULL CHECK(quantidade_nf>=0),
 conferido BOOLEAN NOT NULL DEFAULT FALSE,
 ocorrencia VARCHAR(20) NOT NULL DEFAULT 'NENHUMA' CHECK(ocorrencia IN ('NENHUMA','FALTA','EXCESSO','AVARIA','VALIDADE_CURTA','OUTRA')),
 observacao TEXT NOT NULL DEFAULT '',
 atualizado_por INTEGER REFERENCES usuarios(id),
 atualizado_em TIMESTAMPTZ,
 UNIQUE(nota_id,numero_item)
);
CREATE TABLE IF NOT EXISTS receb_conferencia_lotes (
 id BIGSERIAL PRIMARY KEY,
 item_id BIGINT NOT NULL REFERENCES receb_conferencia_itens(id) ON DELETE CASCADE,
 lote VARCHAR(90) NOT NULL DEFAULT '',
 validade DATE NOT NULL,
 quantidade NUMERIC(16,4) NOT NULL CHECK(quantidade>0),
 registrado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS receb_conferencia_lotes_item_idx ON receb_conferencia_lotes(item_id);

-- Histórico imutável das alterações dos itens, inclusive lotes e validades anteriores.
CREATE TABLE IF NOT EXISTS receb_conferencia_alteracoes (
 id BIGSERIAL PRIMARY KEY,
 nota_id BIGINT NOT NULL REFERENCES receb_notas(id) ON DELETE RESTRICT,
 item_id BIGINT NOT NULL REFERENCES receb_conferencia_itens(id) ON DELETE RESTRICT,
 usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
 anterior JSONB NOT NULL,
 atual JSONB NOT NULL,
 criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS receb_conferencia_alteracoes_nota_idx ON receb_conferencia_alteracoes(nota_id,criado_em DESC);

-- V74.47: composição opcional das embalagens na conferência.
ALTER TABLE receb_conferencia_lotes ADD COLUMN IF NOT EXISTS caixas INTEGER NOT NULL DEFAULT 0;
ALTER TABLE receb_conferencia_lotes ADD COLUMN IF NOT EXISTS unidades_por_caixa NUMERIC(16,4) NOT NULL DEFAULT 0;
ALTER TABLE receb_conferencia_lotes ADD COLUMN IF NOT EXISTS avulsas NUMERIC(16,4);
