-- V74.46 — LIMPEZA CONTROLADA. Requer backup e revisão do PREVIEW.
-- NÃO EXECUTA POR PADRÃO. Configure v_confirmo=true e escolha IDs ou v_todos=true.
-- Apenas limpa dados ligados a almox_solicitacoes. NÃO apaga demais saídas.
-- Se houver movimentações posteriores/intercaladas do mesmo item, ABORTA.
BEGIN;
DO $limpeza$
DECLARE
  v_confirmo boolean := false;           -- TROQUE PARA true após backup e conferência
  v_todos boolean := false;              -- true = TODAS as solicitações, inclusive de produção!
  v_ids bigint[] := ARRAY[]::bigint[];  -- opção mais segura: ARRAY[1,2,3]::bigint[]
  v_contagem integer;
  v_inconsistencias integer;
  x record;
BEGIN
  IF NOT v_confirmo THEN RAISE EXCEPTION 'BLOQUEADO: confirme revisão do backup e marque v_confirmo=true.'; END IF;
  IF NOT v_todos AND cardinality(v_ids)=0 THEN RAISE EXCEPTION 'Informe IDs específicos em v_ids, ou habilite explicitamente v_todos.'; END IF;
  LOCK TABLE almox_solicitacoes,almox_solicitacao_itens,almox_movimentacoes,almox_itens IN SHARE ROW EXCLUSIVE MODE;
  CREATE TEMP TABLE _sol_alvos ON COMMIT DROP AS
    SELECT id FROM almox_solicitacoes WHERE v_todos OR id=ANY(v_ids);
  SELECT COUNT(*) INTO v_contagem FROM _sol_alvos;
  IF v_contagem=0 THEN RAISE EXCEPTION 'Nenhuma solicitação corresponde aos IDs.'; END IF;
  IF NOT v_todos AND v_contagem<>cardinality(v_ids) THEN RAISE EXCEPTION 'Alguns IDs solicitados não existem ou estão repetidos.'; END IF;
  CREATE TEMP TABLE _sol_mov ON COMMIT DROP AS
    SELECT si.movimentacao_id AS id, si.item_id, si.quantidade, si.solicitacao_id
    FROM almox_solicitacao_itens si JOIN _sol_alvos a ON a.id=si.solicitacao_id
    WHERE si.movimentacao_id IS NOT NULL;
  -- Todos os lançamentos de saída vinculados precisam ser exatamente os gerados pela solicitação.
  SELECT COUNT(*) INTO v_inconsistencias FROM _sol_mov t
    LEFT JOIN almox_movimentacoes m ON m.id=t.id
    WHERE m.id IS NULL OR m.item_id<>t.item_id OR m.tipo<>'SAIDA' OR m.quantidade<>t.quantidade
       OR m.observacao IS DISTINCT FROM ('Entrega referente à solicitação #'||t.solicitacao_id);
  IF v_inconsistencias>0 THEN RAISE EXCEPTION 'Movimentações vinculadas não coincidem com o formato original. Operação cancelada.'; END IF;
  -- Uma solicitação entregue deve ter movimentos em todos os seus itens; pendente/cancelada, em nenhum.
  SELECT COUNT(*) INTO v_inconsistencias FROM almox_solicitacao_itens si
    JOIN almox_solicitacoes s ON s.id=si.solicitacao_id JOIN _sol_alvos a ON a.id=s.id
    WHERE (s.status='ENTREGUE' AND si.movimentacao_id IS NULL)
       OR (s.status<>'ENTREGUE' AND si.movimentacao_id IS NOT NULL);
  IF v_inconsistencias>0 THEN RAISE EXCEPTION 'Solicitações possuem registros de entrega inconsistentes. Operação cancelada.'; END IF;
  -- Não remover movimentos históricos se houver qualquer movimento posterior que NÃO pertença aos alvos.
  SELECT COUNT(*) INTO v_inconsistencias FROM _sol_mov t
    JOIN almox_movimentacoes posterior ON posterior.item_id=t.item_id AND posterior.id>t.id
    LEFT JOIN _sol_mov outros ON outros.id=posterior.id
    WHERE outros.id IS NULL;
  IF v_inconsistencias>0 THEN RAISE EXCEPTION 'Há movimentações posteriores de estoque. Use estorno auditável, não exclusão. Operação cancelada.'; END IF;
  -- Verifica o saldo atual contra o último movimento conhecido.
  SELECT COUNT(*) INTO v_inconsistencias FROM (
    SELECT DISTINCT item_id FROM _sol_mov
  ) afetados JOIN almox_itens i ON i.id=afetados.item_id
    LEFT JOIN LATERAL (
      SELECT saldo_posterior FROM almox_movimentacoes WHERE item_id=i.id ORDER BY id DESC LIMIT 1
    ) ult ON true
    WHERE ult.saldo_posterior IS NULL OR i.quantidade_atual<>ult.saldo_posterior;
  IF v_inconsistencias>0 THEN RAISE EXCEPTION 'Saldo atual não coincide com o último lançamento de estoque. Operação cancelada.'; END IF;
  FOR x IN SELECT item_id,SUM(quantidade)::integer AS qtd FROM _sol_mov GROUP BY item_id LOOP
    UPDATE almox_itens SET quantidade_atual=quantidade_atual+x.qtd,atualizado_em=NOW() WHERE id=x.item_id;
  END LOOP;
  UPDATE almox_solicitacao_itens SET movimentacao_id=NULL WHERE movimentacao_id IN (SELECT id FROM _sol_mov);
  DELETE FROM almox_movimentacoes WHERE id IN (SELECT id FROM _sol_mov);
  DELETE FROM almox_solicitacoes WHERE id IN (SELECT id FROM _sol_alvos);
  RAISE NOTICE 'Limpeza concluída: % solicitações removidas. Verifique as contagens e saldos.',v_contagem;
END;
$limpeza$;
COMMIT;
