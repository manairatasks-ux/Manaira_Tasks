-- V74.113: módulo independente. Não altera estoque, vendas nem Conferência Diária.
CREATE TABLE IF NOT EXISTS ca_relatorios (
 id BIGSERIAL PRIMARY KEY, hash_conteudo TEXT NOT NULL UNIQUE, arquivo TEXT NOT NULL,
 tipo TEXT NOT NULL CHECK(tipo IN ('recebidos','sem_venda')),
 periodo_inicio DATE, periodo_fim DATE, linhas INTEGER NOT NULL, produtos INTEGER NOT NULL,
 importado_por BIGINT NOT NULL, importado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS ca_ocorrencias (
 id BIGSERIAL PRIMARY KEY, codigo TEXT NOT NULL, codigo_original TEXT NOT NULL,
 descricao TEXT NOT NULL, quantidade NUMERIC(18,3) NOT NULL, recebimento DATE, dsv INTEGER NOT NULL CHECK(dsv>=0),
 referencia DATE NOT NULL, ultimo_relatorio_id BIGINT NOT NULL REFERENCES ca_relatorios(id),
 data_inclusao DATE NOT NULL DEFAULT ((NOW() AT TIME ZONE 'America/Fortaleza')::date),
 criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 status TEXT NOT NULL DEFAULT 'pendente' CHECK(status IN ('pendente','divergente','deposito','conferido','abastecido','venda')),
 resolvido_em TIMESTAMPTZ, resolvido_por BIGINT, data_venda DATE, quantidade_venda NUMERIC(18,3),
 CONSTRAINT ca_estado_resolucao CHECK ((status IN ('pendente','divergente','deposito'))=(resolvido_em IS NULL))
);
CREATE INDEX IF NOT EXISTS ca_ocorrencias_abertas ON ca_ocorrencias(status,dsv DESC,id) WHERE resolvido_em IS NULL;
CREATE INDEX IF NOT EXISTS ca_ocorrencias_codigo ON ca_ocorrencias(codigo,criado_em DESC);
CREATE INDEX IF NOT EXISTS ca_ocorrencias_datas ON ca_ocorrencias(data_inclusao,resolvido_em);
CREATE TABLE IF NOT EXISTS ca_relatorio_itens (
 relatorio_id BIGINT NOT NULL REFERENCES ca_relatorios(id),
 ocorrencia_id BIGINT NOT NULL REFERENCES ca_ocorrencias(id),
 codigo_original TEXT NOT NULL, descricao TEXT NOT NULL, quantidade NUMERIC(18,3) NOT NULL,
 recebimento DATE, dsv INT NOT NULL, PRIMARY KEY(relatorio_id,codigo_original)
);
CREATE INDEX IF NOT EXISTS ca_relatorio_itens_ocorrencia ON ca_relatorio_itens(ocorrencia_id);
CREATE TABLE IF NOT EXISTS ca_eventos (
 id BIGSERIAL PRIMARY KEY, ocorrencia_id BIGINT NOT NULL REFERENCES ca_ocorrencias(id),
 usuario_id BIGINT, acao TEXT NOT NULL, status_resultante TEXT NOT NULL,
 observacao TEXT, foto_id TEXT, foto_formato TEXT, detalhes JSONB,
 criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 CHECK(acao NOT IN ('CONFERIDO','ABASTECIDO') OR foto_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS ca_eventos_ocorrencia ON ca_eventos(ocorrencia_id,id DESC);
CREATE TABLE IF NOT EXISTS ca_fechamentos (
 mes DATE PRIMARY KEY CHECK(EXTRACT(DAY FROM mes)=1), fechado_por BIGINT NOT NULL,
 fechado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(), resumo JSONB NOT NULL, itens JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS ca_sync (
 id SMALLINT PRIMARY KEY CHECK(id=1), atualizado_em TIMESTAMPTZ NOT NULL, ultima_data DATE,
 resolvidos INTEGER NOT NULL DEFAULT 0
);
-- Índice auxiliar para conciliação por EAN sem varrer o catálogo para cada ocorrência.
CREATE INDEX IF NOT EXISTS ca_gz_catalogo_ean_idx ON gz_produto_fornecedor_importado(loja,codigo_ean);

-- V74.115: migração aditiva, preserva ocorrências e eventos existentes.
ALTER TABLE ca_ocorrencias ALTER COLUMN ultimo_relatorio_id DROP NOT NULL;
ALTER TABLE ca_ocorrencias ADD COLUMN IF NOT EXISTS inclusao_manual BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ca_ocorrencias DROP CONSTRAINT IF EXISTS ca_ocorrencias_status_check;
ALTER TABLE ca_ocorrencias ADD CONSTRAINT ca_ocorrencias_status_check CHECK(status IN ('pendente','divergente','deposito','conferido','abastecido','venda','avaria','estoque','validade','outros'));
ALTER TABLE ca_ocorrencias DROP CONSTRAINT IF EXISTS ca_estado_resolucao;
ALTER TABLE ca_ocorrencias ADD CONSTRAINT ca_estado_resolucao CHECK ((status IN ('pendente','divergente','deposito','avaria','estoque','validade','outros'))=(resolvido_em IS NULL));

-- V74.117: exclusão lógica auditável e reimportação segura.
ALTER TABLE ca_relatorios ADD COLUMN IF NOT EXISTS excluido_em TIMESTAMPTZ;
ALTER TABLE ca_relatorios ADD COLUMN IF NOT EXISTS excluido_por BIGINT;
ALTER TABLE ca_relatorios ADD COLUMN IF NOT EXISTS motivo_exclusao TEXT;
ALTER TABLE ca_ocorrencias ADD COLUMN IF NOT EXISTS arquivado_em TIMESTAMPTZ;
ALTER TABLE ca_relatorios DROP CONSTRAINT IF EXISTS ca_relatorios_hash_conteudo_key;
CREATE UNIQUE INDEX IF NOT EXISTS ca_relatorios_hash_ativo ON ca_relatorios(hash_conteudo) WHERE excluido_em IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ca_ocorrencias_abertas_ativas_codigo ON ca_ocorrencias(codigo) WHERE resolvido_em IS NULL AND arquivado_em IS NULL;
DROP INDEX IF EXISTS ca_ocorrencias_abertas_codigo;

-- V74.119: retira da fila itens remanescentes das importacoes ja excluidas.
-- Idempotente: so arquiva ocorrencias nao manuais, vinculadas a uma importacao
-- excluida e SEM qualquer vinculacao ativa. Mantem dados, vendas, fotos e eventos.
WITH arquivados AS (
 UPDATE ca_ocorrencias o SET arquivado_em=NOW(),ultimo_relatorio_id=NULL
 WHERE o.arquivado_em IS NULL AND NOT o.inclusao_manual
 AND EXISTS(SELECT 1 FROM ca_relatorio_itens i JOIN ca_relatorios r ON r.id=i.relatorio_id
            WHERE i.ocorrencia_id=o.id AND r.excluido_em IS NOT NULL)
 AND NOT EXISTS(SELECT 1 FROM ca_relatorio_itens i JOIN ca_relatorios r ON r.id=i.relatorio_id
                WHERE i.ocorrencia_id=o.id AND r.excluido_em IS NULL)
 RETURNING o.id,o.status
)
INSERT INTO ca_eventos(ocorrencia_id,acao,status_resultante,observacao,detalhes)
 SELECT id,'ARQUIVADO_IMPORTACAO_EXCLUIDA',status,
 'Retirado da fila na atualizacao: todas as importacoes vinculadas ja estavam excluidas.',
 jsonb_build_object('versao','74.119','arquivado',TRUE)
 FROM arquivados;
