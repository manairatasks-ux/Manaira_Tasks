
CREATE TABLE IF NOT EXISTS almox_solicitacoes (
 id BIGSERIAL PRIMARY KEY,
 colaborador VARCHAR(160) NOT NULL,
 setor VARCHAR(120) NOT NULL,
 observacao TEXT,
 status VARCHAR(24) NOT NULL DEFAULT 'PENDENTE' CHECK (status IN ('PENDENTE','ENTREGUE','CANCELADA')),
 solicitante_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
 entregador_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
 criada_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 entregue_em TIMESTAMP,
 cancelada_em TIMESTAMP,
 motivo_cancelamento TEXT
);
CREATE TABLE IF NOT EXISTS almox_solicitacao_itens (
 id BIGSERIAL PRIMARY KEY,
 solicitacao_id BIGINT NOT NULL REFERENCES almox_solicitacoes(id) ON DELETE CASCADE,
 item_id INTEGER NOT NULL REFERENCES almox_itens(id) ON DELETE RESTRICT,
 quantidade INTEGER NOT NULL CHECK (quantidade > 0),
 movimentacao_id INTEGER REFERENCES almox_movimentacoes(id) ON DELETE SET NULL,
 UNIQUE (solicitacao_id,item_id)
);
CREATE INDEX IF NOT EXISTS idx_almox_sol_status_data ON almox_solicitacoes(status,criada_em DESC);
CREATE INDEX IF NOT EXISTS idx_almox_sol_usuario ON almox_solicitacoes(solicitante_id,criada_em DESC);
