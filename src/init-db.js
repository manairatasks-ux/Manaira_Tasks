require('dotenv').config();

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const { query, get, pool } = require('./db');

async function initDb() {
  // Cria/atualiza as tabelas do banco de dados
  const schema = fs.readFileSync(
    path.join(__dirname, '..', 'schema.sql'),
    'utf8'
  );

  await query(schema);

  // Permite definir explicitamente o Administrador Principal sem editar o banco.
  // Use ADMIN_PRINCIPAL_EMAIL no .env/Render ou execute o script npm run definir-admin-principal.
  const principalEmail = String(process.env.ADMIN_PRINCIPAL_EMAIL || '').trim().toLowerCase();
  if (principalEmail) {
    const principal = await get('SELECT id FROM usuarios WHERE LOWER(email) = $1 AND ativo = TRUE', [principalEmail]);
    if (!principal) {
      throw new Error(`ADMIN_PRINCIPAL_EMAIL não corresponde a um usuário ativo: ${principalEmail}`);
    }
    await query('UPDATE usuarios SET administrador_principal = FALSE WHERE id <> $1', [principal.id]);
    await query(`UPDATE usuarios SET administrador_principal = TRUE, perfil = 'administrador_principal' WHERE id = $1`, [principal.id]);
    await query(`UPDATE usuarios SET perfil = 'administrador' WHERE id <> $1 AND perfil = 'administrador_principal'`, [principal.id]);
    await query('UPDATE setores SET proprietario_id = $1 WHERE proprietario_id IS NULL', [principal.id]);
    console.log(`Administrador Principal confirmado: ${principalEmail}`);
  }

  // Verifica se já existe algum usuário administrativo
  const userCount = await get(
    'SELECT COUNT(*)::int AS total FROM usuarios'
  );

  // Cria o administrador padrão somente se não existir nenhum usuário
  if (!userCount || userCount.total === 0) {
    const senhaHash = await bcrypt.hash('admin123', 10);

    await query(
      `
        INSERT INTO usuarios (
          nome,
          email,
          senha_hash,
          perfil
        )
        VALUES ($1, $2, $3, $4)
      `,
      [
        'Administrador',
        'admin@manaira.com',
        senhaHash,
        'administrador_principal'
      ]
    );

    await query(`UPDATE usuarios SET administrador_principal = TRUE WHERE email = $1`, ['admin@manaira.com']);

    console.log('Usuário administrador principal inicial criado.');
  }

  const principalAtual = await get(`SELECT id FROM usuarios WHERE administrador_principal = TRUE AND ativo = TRUE ORDER BY id LIMIT 1`);
  if (!principalAtual) {
    const candidato = await get(`
      SELECT id FROM usuarios
      WHERE ativo = TRUE
      ORDER BY CASE WHEN perfil IN ('administrador_principal','administrador','admin') THEN 0 ELSE 1 END,
               criado_em ASC, id ASC
      LIMIT 1
    `);
    if (candidato) {
      await query('UPDATE usuarios SET administrador_principal = FALSE');
      await query(`UPDATE usuarios SET administrador_principal = TRUE, perfil = 'administrador_principal' WHERE id = $1`, [candidato.id]);
      await query('UPDATE setores SET proprietario_id = $1 WHERE proprietario_id IS NULL', [candidato.id]);
    }
  }



  // V74.50: Uso Interno independente do estoque do Almoxarifado.
  await query(fs.readFileSync(path.join(__dirname, 'modules', 'uso-interno', 'schema.sql'), 'utf8'));

  // V74.44: solicitações digitais integradas ao estoque do Almoxarifado.
  await query(fs.readFileSync(path.join(__dirname, 'modules', 'solicitacoes-materiais', 'schema.sql'), 'utf8'));

  // V73.4: fila XML integrada ao Recebimento (sem apagar tabelas atuais).
  await query(fs.readFileSync(path.join(__dirname, 'modules', 'recebimento', 'xml-sync.schema.sql'), 'utf8'));

  // V74.42: conferência física por item, lotes e validades.
  await query(fs.readFileSync(path.join(__dirname, 'modules', 'recebimento', 'conferencia.schema.sql'), 'utf8'));

  // V71: Pontos Extras (tabelas independentes).
  await query(fs.readFileSync(path.join(__dirname, 'modules', 'pontos-extras', 'schema.sql'), 'utf8'));
  await query(fs.readFileSync(path.join(__dirname, 'modules', 'pontos-sazonais', 'schema.sql'), 'utf8'));
  await query(fs.readFileSync(path.join(__dirname, 'modules', 'conferencia-diaria', 'schema.sql'), 'utf8'));
  await query(fs.readFileSync(path.join(__dirname, 'modules', 'conferencia-abastecimento', 'schema.sql'), 'utf8'));

  // V72: tabelas de roteirização do e-commerce.
  await query(fs.readFileSync(path.join(__dirname, 'modules', 'manaira-rotas', 'schema.sql'), 'utf8'));

  // V73: Produtividade do E-commerce (relatórios VIP).
  await query(fs.readFileSync(path.join(__dirname, 'modules', 'ecommerce-produtividade', 'schema.sql'), 'utf8'));

  // V74: Gestão Scanntech.
  await query(fs.readFileSync(path.join(__dirname, 'modules', 'scanntech', 'schema.sql'), 'utf8'));

  // V74.29: central de solicitações Online e Financeiro.
  await query(fs.readFileSync(path.join(__dirname, 'modules', 'solicitacoes-boletos', 'schema.sql'), 'utf8'));

  // V74.15: transferência rastreada entre Prevenção e Avaria.
  await query(fs.readFileSync(path.join(__dirname,'modules','transferencias-avaria','schema.sql'),'utf8'));
  // Cadastro inicial V74.26: não sobrescrever associações editadas pelos usuários.
  // Em bancos já preenchidos, importações futuras devem ser feitas pela interface administrativa.
  const qtdTA = await query('SELECT COUNT(*)::int AS n FROM ta_fornecedor_produtos');
  if (qtdTA.rows[0].n === 0) {
    const rawTA = fs.readFileSync(path.join(__dirname,'modules','transferencias-avaria','fornecedores-iniciais.tsv'),'utf8');
    const linesTA = rawTA.split(/\r?\n/).filter(Boolean).map(l => l.split('\t'));
    const supplierTA = new Map(linesTA.map(([codigo,nome]) => [codigo,nome]));
    for (const part of Array.from(supplierTA.entries()).reduce((acc,entry,i) => {
      if(i%300===0)acc.push([]);acc[acc.length-1].push(entry);return acc;
    },[])) {
      await query(`INSERT INTO ta_fornecedores(codigo,nome) SELECT * FROM UNNEST($1::text[],$2::text[])
        ON CONFLICT(codigo) DO NOTHING`,[part.map(x=>x[0]),part.map(x=>x[1])]);
    }
    for(let start=0;start<linesTA.length;start+=800) {
      const part=linesTA.slice(start,start+800);
      await query(`INSERT INTO ta_fornecedor_produtos(codigo_produto,codigo_fornecedor)
        SELECT * FROM UNNEST($1::text[],$2::text[])
        ON CONFLICT(codigo_produto) DO NOTHING`,[part.map(x=>x[2]),part.map(x=>x[0])]);
    }
    console.log(`[TA] Fornecedores iniciais: ${supplierTA.size} fornecedores; ${linesTA.length} códigos de produto.`);
  }


  // V15: catálogo de módulos e migração segura dos acessos existentes.
  await query(`
    INSERT INTO modulos (codigo, nome, descricao, ordem, ativo) VALUES
      ('atividades', 'Atividades', 'Dashboard, setores, grupos e tarefas.', 10, TRUE),
      ('os', 'Ordem de Serviço', 'Gestão operacional das ordens de serviço.', 20, TRUE),
      ('administracao', 'Administração', 'Usuários, hierarquia, setores e acessos.', 30, TRUE),
      ('almoxarifado', 'Almoxarifado', 'Estoque, entradas, saídas e histórico de materiais.', 40, TRUE),
      ('solicitacoes_materiais', 'Solicitações', 'Requisições digitais de materiais ao almoxarifado.', 45, TRUE),
      ('galpao', 'Galpão', 'Produtos, estoque por validade, entradas, saídas e histórico.', 50, TRUE),
      ('pedidos_galpao', 'Pedidos ao Galpão', 'Sugestões de reposição e guia PDF sem movimentação de estoque.', 55, TRUE),
      ('rh', 'RH', 'Chamados, pedidos e futuras rotinas de Recursos Humanos.', 60, TRUE),
      ('consulta_produtos', 'Consulta de Produtos', 'Consulta mobile de preço, custo, margem e estoque pela API GZ.', 70, TRUE),
      ('monitor_vendas', 'Monitor de Vendas', 'Produtos sem vendas, interrupções inesperadas e quedas de vendas; consulta local ao PostgreSQL.', 75, TRUE),
      ('cartazes', 'Cartazes', 'Criação rápida e edição de cartazes integrada à API GZ.', 80, TRUE),
      ('recebimento_cpd', 'Recebimento e CPD (legado)', 'Permissão histórica; substituída por módulos separados.', 90, FALSE),
      ('recebimento', 'Recebimento', 'Chegada, conferência de mercadorias e caminhões em tablet.', 91, TRUE),
      ('cpd', 'CPD', 'Controle documental e status das notas fiscais.', 92, TRUE),
      ('orcamentos', 'Orçamentos', 'Cotações comerciais, descontos autorizados e documentos.', 100, TRUE),
      ('pitstop', 'Pit Stop', 'Registro fotográfico dos abastecimentos, histórico e relatórios PDF.', 110, TRUE),
      ('marketing', 'Marketing · Protótipo', 'Gestão de planos anuais e contrapartidas; dados locais demonstrativos.', 115, TRUE),
      ('pontos_extras', 'Pontos Extras', 'Mapa, fornecedores, contratos, pacotes e financeiro.', 120, TRUE),
      ('pontos_sazonais', 'Pontos Sazonais', 'Mapa operacional, exposição de produtos e pontos temporários.', 125, TRUE),
      ('conferencia_diaria', 'Conferência Diária', 'Conferência operacional de preços e promoções, com importação administrativa.', 126, TRUE),
      ('conferencia_abastecimento', 'Conferência de Abastecimento', 'Pendências de abastecimento, vendas, conferência fotográfica e histórico mensal.', 127, TRUE),
      ('manaira_rotas', 'Manaíra Rotas', 'Roteirização do e-commerce, GPS e entregas.', 130, TRUE),
      ('ecommerce_produtividade', 'Produtividade E-commerce', 'Indicadores dos separadores por relatórios VIP.', 140, TRUE),
      ('scanntech', 'Scanntech', 'Análise de promoções, margem e controle de placas.', 150, TRUE),
      ('transferencias_avaria', 'Transferências Prevenção e Avaria', 'Envio, conferência com PIN e divergências.', 160, TRUE),
      ('online_boletos', 'Online', 'Envio de cupons e acompanhamento de boletos.', 170, TRUE),
      ('financeiro_boletos', 'Financeiro', 'Recebimento de cupons e emissão de boletos.', 180, TRUE)
    ON CONFLICT (codigo) DO UPDATE SET
      nome = EXCLUDED.nome,
      descricao = EXCLUDED.descricao,
      ordem = EXCLUDED.ordem,
      ativo = CASE WHEN EXCLUDED.codigo = 'recebimento_cpd' THEN FALSE ELSE TRUE END
  `);

  // Só aplica padrão a usuários que ainda não possuem nenhuma configuração de módulo.
  // Assim, uma permissão removida manualmente não volta após reiniciar o servidor.
  await query(`
    INSERT INTO usuario_modulos (usuario_id, modulo_id)
    SELECT u.id, m.id
    FROM usuarios u
    JOIN modulos m ON (
      m.codigo = 'atividades'
      OR (m.codigo IN ('os','administracao') AND u.perfil IN ('administrador_principal','administrador','gerente','encarregado'))
    )
    WHERE NOT EXISTS (SELECT 1 FROM usuario_modulos x WHERE x.usuario_id = u.id)
    ON CONFLICT DO NOTHING
  `);


  // V17: tipos iniciais de solicitações do RH. O RH pode editar/inativar depois.
  await query(`
    INSERT INTO rh_tipos_solicitacao (nome, descricao, ordem, ativo) VALUES
      ('2ª via de contracheque', 'Solicitação de segunda via de contracheque.', 10, TRUE),
      ('Informe de rendimentos', 'Solicitação relacionada ao informe de rendimentos.', 20, TRUE),
      ('Declaração de vínculo', 'Declaração ou comprovante de vínculo empregatício.', 30, TRUE),
      ('Atualização de dados cadastrais', 'Alteração de dados pessoais ou cadastrais.', 40, TRUE),
      ('Alteração de conta bancária', 'Atualização dos dados bancários para pagamento.', 50, TRUE),
      ('Férias', 'Dúvidas e solicitações relacionadas a férias.', 60, TRUE),
      ('Benefícios', 'Solicitações relacionadas a benefícios.', 70, TRUE),
      ('Vale-transporte', 'Solicitações relacionadas ao vale-transporte.', 80, TRUE),
      ('Plano de saúde', 'Solicitações relacionadas ao plano de saúde.', 90, TRUE),
      ('Dúvidas sobre pagamento', 'Dúvidas sobre folha ou pagamento.', 100, TRUE),
      ('Correção de ponto', 'Solicitação relacionada a divergências de ponto.', 110, TRUE),
      ('Atestado / documento', 'Entrega, registro ou dúvida sobre atestado/documento.', 120, TRUE),
      ('Outros', 'Outras solicitações ao RH.', 999, TRUE)
    ON CONFLICT (nome) DO NOTHING
  `);

  console.log('Banco de dados inicializado com sucesso.');
}

if (require.main === module) {
  initDb()
    .then(async () => {
      console.log('Inicialização concluída.');
      await pool.end();
    })
    .catch(async (err) => {
      console.error('Erro ao inicializar banco:', err);
      await pool.end();
      process.exit(1);
    });
}

module.exports = { initDb };