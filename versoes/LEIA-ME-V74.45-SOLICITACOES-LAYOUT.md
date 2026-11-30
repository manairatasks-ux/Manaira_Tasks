# V74.45 — Solicitações e Almoxarifado com layout integrado

- Almoxarifado → Solicitações recebidas abre `/almoxarifado-solicitacoes.html`, com menu lateral, cores e cabeçalho do Board.
- Módulo Solicitações abre `/solicitacoes-materiais.html`, com menu próprio: Nova solicitação, Minhas solicitações e Histórico.
- Ambas as interfaces utilizam as mesmas rotas e tabelas `almox_solicitacoes`, `almox_solicitacao_itens` e `almox_movimentacoes`.
- Nenhuma baixa de estoque é feita ao solicitar; somente ao confirmar entrega, na transação já existente.
- Retorno ao dashboard do Almoxarifado preservado via hash `#almoxarifado`.
- Permissão para confirmar entregas segue exclusivamente no Almoxarifado.
- `visao=minhas` restringe a consulta às próprias solicitações mesmo se o usuário também tiver acesso ao Almoxarifado.

Recomendado: backup e validação de login, acessos de usuários e uma solicitação com vários materiais em ambiente de homologação antes de uso em produção.
