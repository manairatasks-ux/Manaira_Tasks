-- V74.46: consulta SOMENTE LEITURA. Execute antes de limpar testes.
SELECT s.id, s.criada_em, s.status, s.colaborador, s.setor,
       u.nome AS solicitante, e.nome AS entregador,
       COUNT(si.id) AS materiais, COALESCE(SUM(si.quantidade),0) AS quantidade_total,
       COUNT(si.movimentacao_id) AS baixas_vinculadas
FROM almox_solicitacoes s
LEFT JOIN usuarios u ON u.id=s.solicitante_id
LEFT JOIN usuarios e ON e.id=s.entregador_id
LEFT JOIN almox_solicitacao_itens si ON si.solicitacao_id=s.id
GROUP BY s.id,u.nome,e.nome
ORDER BY s.id DESC;

SELECT s.id AS solicitacao_id, s.status, i.descricao AS material,
       si.quantidade, si.movimentacao_id, m.criado_em AS data_movimento,
       i.quantidade_atual AS saldo_atual,
       EXISTS(SELECT 1 FROM almox_movimentacoes posterior
              WHERE posterior.item_id=si.item_id AND posterior.id>si.movimentacao_id) AS houve_movimento_posterior
FROM almox_solicitacao_itens si
JOIN almox_solicitacoes s ON s.id=si.solicitacao_id
JOIN almox_itens i ON i.id=si.item_id
LEFT JOIN almox_movimentacoes m ON m.id=si.movimentacao_id
ORDER BY s.id DESC, i.descricao;
