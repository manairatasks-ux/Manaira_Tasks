# V74.46 — Solicitações: permissões e limpeza de testes

## Acesso
- O cartão **Solicitações** na página inicial aparece somente para usuários com permissão explícita `solicitacoes_materiais` (ou administrador principal).
- O módulo Almoxarifado continua com sua própria tela **Solicitações recebidas**. Ter acesso ao Almoxarifado **não libera** o módulo Solicitações.
- A API de criação e consulta dos materiais exige a permissão de Solicitações; a API de entrega exige Almoxarifado. A lista de pedidos do Almoxarifado exige permissão de Almoxarifado.
- Libere a permissão em Administração > Acessos de módulos para cada usuário autorizado.
- Caso existam concessões antigas de `solicitacoes_materiais` no banco, revise-as pelo painel: esta versão não revoga automaticamente permissões já concedidas.

## Limpeza de testes
Execute **primeiro** `scripts/solicitacoes-preview-testes.sql` no banco correto e revise os pedidos.
O script de execução `scripts/solicitacoes-limpar-testes.sql` **não executa sem ativação manual**, e verifica as movimentações de estoque para evitar remover operações de produção posteriores.
Faça backup do PostgreSQL e não use em produção sem validar IDs, períodos e saldos.
Se houver movimentação posterior de estoque, a limpeza é bloqueada; nesse caso faça estorno auditável individualizado, não exclusão.

A limpeza não é executada ao inicializar o Board.
