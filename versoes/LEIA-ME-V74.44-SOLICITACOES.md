# Manaíra Board V74.44 — Solicitações de materiais

## Funcionalidade
- Módulo independente **Solicitações**, acessível na central de módulos.
- Aba **Solicitações recebidas** dentro do menu do **Almoxarifado**.
- Solicitante informa colaborador, setor, materiais/variações do catálogo existente, quantidades e observações.
- Almoxarifado pode consultar solicitações pendentes e confirmar entrega.
- Entrega grava as saídas existentes (`almox_movimentacoes`) e reduz saldos em `almox_itens` na mesma transação PostgreSQL.
- Estoque não é alterado no ato da solicitação; ausência de saldo impede a confirmação completa sem baixa parcial.
- Cancelamento com motivo para solicitações pendentes.

## Permissões
- Administrador principal tem acesso.
- Para autorizar a técnica de segurança, marque o módulo **Solicitações** (`solicitacoes_materiais`) na configuração de acessos de usuário.
- Somente usuários com acesso ao **Almoxarifado** (`almoxarifado`) podem confirmar a entrega.
- Solicitantes comuns veem somente suas solicitações; almoxarifado vê toda a fila.

## Migração
As tabelas são criadas por `src/init-db.js` durante a inicialização do Board. Não apague tabelas nem reinicie o banco. Faça backup antes de atualizar.

## Implantação
1. Faça backup da V74.43 e do PostgreSQL.
2. Instale a versão completa e mantenha variáveis de ambiente, banco e arquivos persistentes.
3. Execute `npm install` se necessário, inicie com o mesmo método usado anteriormente.
4. Na administração de acessos, atribua **Solicitações** à técnica e **Almoxarifado** ao encarregado das entregas.
5. Teste solicitação com dois materiais, cancelamento, estoque insuficiente e entrega, conferindo saldos e histórico.

## Limitações da primeira versão
- A entrega é confirmada integralmente; não há retirada parcial nem aprovação extra.
- Tela atualiza sob demanda, via botão Atualizar ou ao entrar na aba; não há notificações push.
- Não é um recibo assinado pelo colaborador; confirmação registra o usuário de almoxarifado que entregou.
- Testes com banco real e execução HTTP no ambiente do supermercado ainda são necessários.
