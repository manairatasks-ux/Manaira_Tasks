# Manaíra Board V74.43 — Conferência lado a lado

Base: V74.42 enviada pelo usuário. Ponte GZ V5.2 inalterada.

## Interface
- Para cada item, dados do XML (código, EAN, quantidade e unidade da NF-e) à esquerda; conferência física (lote, validade, quantidade recebida) à direita.
- Seis produtos por página para reduzir o custo de montagem da interface em notas grandes.
- Formulários compactos para desktop e adaptações de colunas para celular.
- Barra de progresso conforme itens efetivamente salvos e conferidos.

## Desempenho
- Após salvar item, somente o cartão atual e o progresso são atualizados: não há nova consulta/reconstrução de todos os produtos.
- Inclusão/remoção de validades permanece local até o usuário salvar o item.
- Aviso para descartar dados não salvos ao trocar de página ou fechar o detalhe.

## Preservado
- Backend, PostgreSQL, auditoria de alterações, bloqueio de movimentação prematura, múltiplos lotes e validades, aprovação de divergências e integração Ponte GZ.
- Conferência não movimenta estoque ou lança NF no GZ.

## Testes recomendados no ambiente real
1. Abrir nota com 50+ itens, conferir e salvar itens em páginas distintas.
2. Conferir item com duas validades e validar persistência após fechar/reabrir.
3. Simular falha de conexão e conferir alerta de salvamento.
4. Testar em Android e desktop.
5. Testar divergência e aprovação administrativa antes de liberar ao CPD.

Testes locais: sintaxe JS e integridade ZIP; sem acesso ao PostgreSQL ou rede de produção.
