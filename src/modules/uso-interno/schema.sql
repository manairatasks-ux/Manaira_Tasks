-- V74.50: Uso Interno - registros independentes das movimentacoes do almoxarifado.
CREATE TABLE IF NOT EXISTS uso_interno_retiradas (
 id BIGSERIAL PRIMARY KEY,
 data DATE NOT NULL DEFAULT CURRENT_DATE,
 setor VARCHAR(120) NOT NULL,
 colaborador VARCHAR(160) NOT NULL,
 observacao TEXT,
 usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
 criada_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 alterada_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 cancelada_em TIMESTAMPTZ,
 cancelada_por INTEGER REFERENCES usuarios(id),
 motivo_cancelamento TEXT
);
CREATE INDEX IF NOT EXISTS idx_uso_interno_retiradas_data ON uso_interno_retiradas(data);
CREATE TABLE IF NOT EXISTS uso_interno_itens (
 id BIGSERIAL PRIMARY KEY,
 retirada_id BIGINT NOT NULL REFERENCES uso_interno_retiradas(id) ON DELETE CASCADE,
 codigo_barras VARCHAR(64),
 descricao VARCHAR(300) NOT NULL,
 quantidade NUMERIC(14,3) NOT NULL CHECK(quantidade > 0),
 unidade VARCHAR(16) NOT NULL DEFAULT 'UN',
 CHECK(codigo_barras IS NULL OR length(trim(codigo_barras))>0)
);
CREATE INDEX IF NOT EXISTS idx_uso_interno_itens_retirada ON uso_interno_itens(retirada_id);
CREATE TABLE IF NOT EXISTS uso_interno_competencias (
 competencia CHAR(7) PRIMARY KEY,
 status VARCHAR(20) NOT NULL DEFAULT 'ABERTO' CHECK(status IN ('ABERTO','CONFERIDO','BAIXADO')),
 atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 atualizado_por INTEGER REFERENCES usuarios(id),
 CHECK (competencia ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
CREATE TABLE IF NOT EXISTS uso_interno_auditoria (
 id BIGSERIAL PRIMARY KEY,
 retirada_id BIGINT,
 operacao VARCHAR(30) NOT NULL,
 usuario_id INTEGER REFERENCES usuarios(id),
 instante TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 dados JSONB NOT NULL DEFAULT '{}'::jsonb
);


-- V74.61: catálogo de setores exclusivos do Uso Interno.
CREATE TABLE IF NOT EXISTS uso_interno_setores (
 id BIGSERIAL PRIMARY KEY,
 nome VARCHAR(120) NOT NULL,
 ativo BOOLEAN NOT NULL DEFAULT TRUE,
 criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_uso_interno_setores_nome_ci ON uso_interno_setores(lower(nome));

-- Normaliza apenas a grafia comprovadamente duplicada nas retiradas existentes.
-- Audita as alterações, preservando os nomes originais para consulta.
WITH antigos AS (
 SELECT id,usuario_id,setor AS anterior FROM uso_interno_retiradas
 WHERE lower(trim(setor))='hortifruti' AND setor<>'Hortifruti'
), auditados AS (
 INSERT INTO uso_interno_auditoria(retirada_id,operacao,usuario_id,dados)
 SELECT id,'SETOR_AJUSTADO',usuario_id,jsonb_build_object('de',anterior,'para','Hortifruti','motivo','Padronização V74.61')
 FROM antigos RETURNING retirada_id
)
UPDATE uso_interno_retiradas SET setor='Hortifruti',alterada_em=NOW()
WHERE id IN (SELECT retirada_id FROM auditados);

-- Somente setores de retiradas ativas entram automaticamente na lista.
-- Exemplos/testes cancelados ficam no histórico sem criar opções indevidas.
INSERT INTO uso_interno_setores(nome)
SELECT DISTINCT trim(r.setor)
FROM uso_interno_retiradas r
WHERE r.cancelada_em IS NULL AND trim(r.setor)<>''
AND NOT EXISTS (SELECT 1 FROM uso_interno_setores s WHERE lower(s.nome)=lower(trim(r.setor)))
ON CONFLICT DO NOTHING;
