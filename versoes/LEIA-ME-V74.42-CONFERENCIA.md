# Manaíra Board V74.42 — Conferência física de mercadorias

Base: Manaíra Board V74.41 (ZIP fornecido pelo usuário). Ponte GZ V5.2 permanece inalterada.

## Fluxo

1. Nota recebida fisicamente no quadro **Recebidas**.
2. Abrir nota e clicar **Iniciar conferência dos produtos** (requer XML integral associado).
3. Conferente salva **cada item** com zero ou mais linhas de lote + validade + quantidade; assinala que verificou fisicamente. Se houver quantidade inferior/superior à NF, deve indicar ocorrência e justificativa.
4. Nota aparece em **Em conferência**. Outras pessoas podem consultar; só o responsável ou administrador podem editar.
5. Quando todos os itens estiverem confirmados, o conferente conclui:
   - sem diferenças: **LIBERADA** para fluxo do CPD;
   - com diferenças ou avaria/validade curta: **AGUARDANDO_SUPERVISOR**, exigindo justificativa de aprovação de administrador.
6. Notas liberadas aparecem em **No CPD**. O próprio CPD segue responsável pela movimentação registrada via PIN.

## Regras críticas

- Conferência **não lança NF no GZ, não movimenta estoque e não substitui a entrada fiscal**.
- A integração dos XMLs e regra de 12h NÃO foram alteradas.
- Conferência começa apenas em nota **NAO_RECEBIDA_CPD** e com XML integral vinculado; notas cadastradas sem XML precisarão de regularização antes dessa conferência.
- Se a conferência foi iniciada e ainda não está liberada, o CPD fica bloqueado para receber ou marcar lançada pelo fluxo tradicional.
- Salva itens individualmente no PostgreSQL. Itens não salvos no formulário não serão retidos após fechar a janela.
- Histórico em `receb_eventos` e snapshots detalhados em `receb_conferencia_alteracoes`.
- Somente usuários com acesso ao módulo conseguem iniciar; a liberação de divergência nesta primeira versão é restrita aos administradores, não a um novo papel de supervisor.
- Produto vencido obriga ocorrência registrada; prazo mínimo para "validade curta" segue análise humana (não há política de dias cadastrada).

## Banco e instalação

Backup do PostgreSQL antes da atualização. Novas tabelas aditivas em `src/modules/recebimento/conferencia.schema.sql`, carregadas automaticamente por `src/init-db.js` no processo normal de inicialização. Nenhuma tabela existente é apagada.

Atualize o Board inteiro e reinicie. Teste primeiro com uma NF autorizada de homologação ou controlada, com duas validades do mesmo produto, e depois com faltas e aprovações. Verifique a persistência após fechar/reabrir a nota, a movimentação do quadro e as autorizações.

## Limitações a validar na operação

- Não há testes conectados ao PostgreSQL do supermercado ou acesso às suas pastas de rede neste ambiente.
- Não foi criada captura de foto individual do item; fotos/PDF seguem anexados à nota pelo módulo existente.
- Conferências não iniciadas em notas antigas permanecem no fluxo anterior até que um processo operacional de obrigatoriedade seja definido.
