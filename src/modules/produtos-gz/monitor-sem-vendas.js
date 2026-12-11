'use strict';
/**
 * Monitor de produtos sem vendas — fase 1 (consulta somente leitura).
 * Uma data só conta como observada se o arquivo diário foi recebido integralmente.
 * Não infere estoque ou disponibilidade na gôndola.
 */
const { query } = require('../../db');
const MS_DIA = 86400000;
const iso = d => d.toISOString().slice(0, 10);
function anterior(d) { return iso(new Date(Date.parse(d + 'T12:00:00Z') - MS_DIA)); }
function intervaloConfiavel(datas) {
  const vistos = new Set(datas);
  if (!datas.length) return null;
  const fim = datas[0];
  let inicio = fim;
  // Limite operacional: máximo 120 dias consecutivos.
  for (let i = 1; i < 120; i++) {
    const d = anterior(inicio);
    if (!vistos.has(d)) break;
    inicio = d;
  }
  const dias = Math.round((Date.parse(fim) - Date.parse(inicio)) / MS_DIA) + 1;
  return { inicio, fim, dias };
}
async function listar({ busca = '', minimo = 1, pagina = 1, estoque = 'positivo', saldoMinimo = 0 } = {}) {
  const filtroEstoque=['positivo','todos','zerado','negativo','sem_dados'].includes(estoque)?estoque:'positivo';
  const minSaldo=Math.max(0,Math.min(100000000,Number(saldoMinimo)||0));
  const ult=(await query("SELECT MAX(data_saldo)::text AS data_saldo,MAX(atualizado_em) AS importado_em,COUNT(*)::int AS produtos FROM gz_estoque_monitor WHERE loja=1")).rows[0]||null;
  const datas = (await query(`SELECT data_movimento::text AS data
    FROM gz_vendas_diarias_arquivos WHERE loja=1
    ORDER BY data_movimento DESC LIMIT 120`)).rows.map(x => x.data);
  const periodo = intervaloConfiavel(datas);
  if (!periodo) return { estoque:ult, periodo: null, total: 0, itens: [], pagina: 1, paginas: 0, aviso: 'Nenhum arquivo diário foi recebido. O histórico mensal não permite calcular a última data de venda.' };
  const termo = String(busca).trim().slice(0, 100);
  const min = Math.max(1, Math.min(120, Number.parseInt(minimo, 10) || 1));
  const pg = Math.max(1, Math.min(100000, Number.parseInt(pagina, 10) || 1));
  const limite = 25;
  const sql = `WITH produtos AS (
      SELECT codigo_produto, descricao, codigo_ean, fornecedor, codigo_fornecedor
      FROM gz_produto_fornecedor_importado WHERE loja=1
      UNION ALL
      SELECT DISTINCT d.codigo_produto, NULL::text, NULL::varchar(40), NULL::text, NULL::varchar(40)
      FROM gz_vendas_diarias d
      WHERE d.loja=1 AND d.data_movimento BETWEEN $1::date AND $2::date
        AND NOT EXISTS (SELECT 1 FROM gz_produto_fornecedor_importado f
          WHERE f.loja=1 AND f.codigo_produto=d.codigo_produto)
      UNION ALL
      SELECT e.codigo_produto,e.descricao,NULL::varchar(40),e.fornecedor,e.codigo_fornecedor
      FROM gz_estoque_monitor e WHERE e.loja=1
        AND NOT EXISTS (SELECT 1 FROM gz_produto_fornecedor_importado f WHERE f.loja=1 AND f.codigo_produto=e.codigo_produto)
        AND NOT EXISTS (SELECT 1 FROM gz_vendas_diarias d WHERE d.loja=1 AND d.codigo_produto=e.codigo_produto AND d.data_movimento BETWEEN $1::date AND $2::date)
    ), vendidas AS (
      SELECT codigo_produto,
        MAX(data_movimento) FILTER (WHERE quantidade_vendida > 0) AS ultima_venda,
        SUM(quantidade_vendida) AS quantidade_periodo
      FROM gz_vendas_diarias
      WHERE loja=1 AND data_movimento BETWEEN $1::date AND $2::date
      GROUP BY codigo_produto
    ), base AS (
      SELECT p.codigo_produto, COALESCE(NULLIF(p.descricao,''), 'Produto ' || p.codigo_produto) AS descricao,
        p.codigo_ean, COALESCE(NULLIF(p.fornecedor,''), e.fornecedor) AS fornecedor, p.codigo_fornecedor, e.saldo AS saldo_estoque, e.unidade AS unidade_estoque, e.data_saldo::text AS data_estoque, e.origem AS origem_estoque, v.ultima_venda,
        COALESCE(v.quantidade_periodo,0) AS quantidade_periodo,
        CASE WHEN v.ultima_venda IS NULL THEN $3::integer
          ELSE ($2::date - v.ultima_venda) END AS dias_sem_venda,
        (v.ultima_venda IS NULL) AS sem_venda_no_periodo
      FROM produtos p LEFT JOIN vendidas v ON v.codigo_produto=p.codigo_produto
      LEFT JOIN gz_estoque_monitor e ON e.loja=1 AND e.codigo_produto=p.codigo_produto
    )
    SELECT *, COUNT(*) OVER()::integer AS total
    FROM base
    WHERE dias_sem_venda >= $4
      AND ($8='todos' OR ($8='positivo' AND saldo_estoque>$9) OR ($8='zerado' AND saldo_estoque=0) OR ($8='negativo' AND saldo_estoque<0) OR ($8='sem_dados' AND saldo_estoque IS NULL))
      AND ($5='' OR codigo_produto ILIKE '%' || $5 || '%' OR descricao ILIKE '%' || $5 || '%'
        OR COALESCE(fornecedor,'') ILIKE '%' || $5 || '%' OR COALESCE(codigo_ean,'') ILIKE '%' || $5 || '%')
    ORDER BY dias_sem_venda DESC, descricao ASC, codigo_produto ASC
    LIMIT $6 OFFSET $7`;
  const r = await query(sql, [periodo.inicio, periodo.fim, periodo.dias, min, termo, limite, (pg-1)*limite, filtroEstoque, minSaldo]);
  const total = r.rows.length ? Number(r.rows[0].total) : 0;
  return {
    estoque:ult, periodo, pagina: pg, porPagina: limite, paginas: Math.ceil(total/limite), total,
    itens: r.rows.map(({total: _total, ...x}) => x),
    aviso: !ult?.data_saldo ? 'Não existe posição de estoque importada. Solicite a importação em Administração → Importar vendas GZ.' : 'O saldo é uma fotografia da data informada, não estoque em tempo real. Sem venda considera apenas dias consecutivos importados; não comprova exposição na prateleira.'
  };
}
module.exports = { listar, intervaloConfiavel };
