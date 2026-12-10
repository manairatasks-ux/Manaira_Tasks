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
async function listar({ busca = '', minimo = 1, pagina = 1 } = {}) {
  const datas = (await query(`SELECT data_movimento::text AS data
    FROM gz_vendas_diarias_arquivos WHERE loja=1
    ORDER BY data_movimento DESC LIMIT 120`)).rows.map(x => x.data);
  const periodo = intervaloConfiavel(datas);
  if (!periodo) return { periodo: null, total: 0, itens: [], pagina: 1, paginas: 0, aviso: 'Nenhum arquivo diário foi recebido. O histórico mensal não permite calcular a última data de venda.' };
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
    ), vendidas AS (
      SELECT codigo_produto,
        MAX(data_movimento) FILTER (WHERE quantidade_vendida > 0) AS ultima_venda,
        SUM(quantidade_vendida) AS quantidade_periodo
      FROM gz_vendas_diarias
      WHERE loja=1 AND data_movimento BETWEEN $1::date AND $2::date
      GROUP BY codigo_produto
    ), base AS (
      SELECT p.codigo_produto, COALESCE(NULLIF(p.descricao,''), 'Produto ' || p.codigo_produto) AS descricao,
        p.codigo_ean, p.fornecedor, p.codigo_fornecedor, v.ultima_venda,
        COALESCE(v.quantidade_periodo,0) AS quantidade_periodo,
        CASE WHEN v.ultima_venda IS NULL THEN $3::integer
          ELSE ($2::date - v.ultima_venda) END AS dias_sem_venda,
        (v.ultima_venda IS NULL) AS sem_venda_no_periodo
      FROM produtos p LEFT JOIN vendidas v ON v.codigo_produto=p.codigo_produto
    )
    SELECT *, COUNT(*) OVER()::integer AS total
    FROM base
    WHERE dias_sem_venda >= $4
      AND ($5='' OR codigo_produto ILIKE '%' || $5 || '%' OR descricao ILIKE '%' || $5 || '%'
        OR COALESCE(fornecedor,'') ILIKE '%' || $5 || '%' OR COALESCE(codigo_ean,'') ILIKE '%' || $5 || '%')
    ORDER BY dias_sem_venda DESC, descricao ASC, codigo_produto ASC
    LIMIT $6 OFFSET $7`;
  const r = await query(sql, [periodo.inicio, periodo.fim, periodo.dias, min, termo, limite, (pg-1)*limite]);
  const total = r.rows.length ? Number(r.rows[0].total) : 0;
  return {
    periodo, pagina: pg, porPagina: limite, paginas: Math.ceil(total/limite), total,
    itens: r.rows.map(({total: _total, ...x}) => x),
    aviso: 'Sem venda significa ausência de venda nos dias consecutivos importados. Não comprova estoque disponível nem produto exposto. O histórico mensal não determina a data exata da última venda.'
  };
}
module.exports = { listar, intervaloConfiavel };
