'use strict';
/** Detecção de interrupções e quedas no ritmo de vendas, somente PostgreSQL.
 * Dias com arquivo ausente não são considerados zero: a janela só é calculada
 * quando TODOS os dias do histórico e da comparação foram recebidos.
 */
const { query } = require('../../db');
const { intervaloConfiavel } = require('./monitor-sem-vendas');
const MS = 86400000;
const shift = (iso, dias) => new Date(Date.parse(iso + 'T12:00:00Z') + dias * MS).toISOString().slice(0,10);
const asInt = (v, allowed, fallback) => allowed.includes(Number(v)) ? Number(v) : fallback;
function preparar(datas, {historico=7, recentes=2}={}) {
  const base = asInt(historico,[7,14,30,45,60,90],7), atual = asInt(recentes,[2,3,5,7,14],2);
  const periodo = intervaloConfiavel(datas);
  const suficiente = !!periodo && periodo.dias >= base + atual;
  return {periodo, historico:base, recentes:atual, suficiente,
    inicio: suficiente ? shift(periodo.fim, -(base+atual-1)) : null,
    corte: suficiente ? shift(periodo.fim, -(atual-1)) : null,
    necessario:base+atual};
}
async function contexto(opcoes={}) {
  const estoque=(await query("SELECT MAX(data_saldo)::text AS data_saldo, MAX(atualizado_em) AS importado_em FROM gz_estoque_monitor WHERE loja=1")).rows[0]||null;
  if(!estoque.data_saldo)return {estoque:null,...preparar([],opcoes)};
  const datas=(await query('SELECT data_movimento::text AS data FROM gz_vendas_diarias_arquivos WHERE loja=1 ORDER BY data_movimento DESC LIMIT 120')).rows.map(r=>r.data);
  return {estoque, ...preparar(datas,opcoes)};
}
async function listar(param={}) {
  const ctx=await contexto(param);
  const pg=Math.max(1,Math.min(100000,parseInt(param.pagina,10)||1));
  const busca=String(param.busca||'').trim().slice(0,100);
  const tipo=['todas','interrupcao','queda'].includes(param.tipo)?param.tipo:'todas';
  const saldoMinimo=Math.max(0,Math.min(100000000,Number(param.saldoMinimo)||0));
  const minimoMedia=Math.max(0.01,Math.min(100000,Number(param.minimoMedia)||2));
  const frequencia=Math.max(0.1,Math.min(1,Number(param.frequencia)||0.6));
  const base={estoque:ctx.estoque, periodo:ctx.periodo, janela:{historico:ctx.historico,recentes:ctx.recentes,inicio:ctx.inicio,corte:ctx.corte,fim:ctx.periodo?.fim,necessario:ctx.necessario},pagina:pg,porPagina:25};
  if(!ctx.estoque) return {...base,total:0,paginas:0,itens:[],aviso:'Importe a posição de estoque em Administração → Importar vendas GZ antes de analisar as interrupções.'};
  if(!ctx.suficiente) return {...base,total:0,paginas:0,itens:[],aviso:`Histórico diário insuficiente: são necessários ${ctx.necessario} dias consecutivos importados (${ctx.historico} para comparação + ${ctx.recentes} recentes). Disponíveis: ${ctx.periodo?.dias||0}. Dias sem arquivo não contam como zero.`};
  const sql=`WITH vendas AS (
    SELECT d.codigo_produto,
      SUM(CASE WHEN d.data_movimento<$2::date THEN GREATEST(d.quantidade_vendida,0) ELSE 0 END)::numeric AS qtd_base,
      SUM(CASE WHEN d.data_movimento>=$2::date THEN GREATEST(d.quantidade_vendida,0) ELSE 0 END)::numeric AS qtd_recente,
      COUNT(DISTINCT d.data_movimento) FILTER (WHERE d.data_movimento<$2::date AND d.quantidade_vendida>0)::integer AS dias_ativos,
      MAX(d.data_movimento) FILTER (WHERE d.quantidade_vendida>0) AS ultima_venda
    FROM gz_vendas_diarias d
    WHERE d.loja=1 AND d.data_movimento BETWEEN $1::date AND $3::date
    GROUP BY d.codigo_produto
  ), ultima_confiavel AS (
    SELECT d.codigo_produto, MAX(d.data_movimento) FILTER (WHERE d.quantidade_vendida>0) AS ultima_venda
    FROM gz_vendas_diarias d
    WHERE d.loja=1 AND d.data_movimento BETWEEN $12::date AND $3::date
    GROUP BY d.codigo_produto
  ), medidas AS (
    SELECT e.codigo_produto, COALESCE(NULLIF(f.descricao,''),NULLIF(e.descricao,''),'Produto '||e.codigo_produto) AS descricao,
      COALESCE(NULLIF(f.fornecedor,''),NULLIF(e.fornecedor,''),'') AS fornecedor,
      e.saldo AS saldo_estoque, e.unidade AS unidade_estoque, e.data_saldo::text AS data_estoque, e.origem AS origem_estoque,
      h.ultima_venda,
      COALESCE(v.qtd_base,0) AS qtd_base,COALESCE(v.qtd_recente,0) AS qtd_recente,
      COALESCE(v.dias_ativos,0) AS dias_ativos,
      COALESCE(v.qtd_base,0)/$4::numeric AS media_anterior,
      COALESCE(v.qtd_recente,0)/$5::numeric AS media_recente,
      COALESCE(v.dias_ativos,0)::numeric/$4::numeric AS frequencia_anterior
    FROM gz_estoque_monitor e LEFT JOIN vendas v ON v.codigo_produto=e.codigo_produto
    LEFT JOIN ultima_confiavel h ON h.codigo_produto=e.codigo_produto
    LEFT JOIN gz_produto_fornecedor_importado f ON f.loja=1 AND f.codigo_produto=e.codigo_produto
    WHERE e.loja=1 AND e.saldo>$6::numeric
  ), classificados AS (
    SELECT *, CASE
      WHEN qtd_recente=0 THEN 'interrupcao'
      WHEN (media_recente/NULLIF(media_anterior,0))<=0.35 THEN 'queda'
      ELSE 'normal' END AS situacao,
      ROUND(100*(1-media_recente/NULLIF(media_anterior,0)),1) AS queda_percentual,
      ROUND(GREATEST(0,media_anterior-media_recente)*$5::numeric,3) AS diferenca_estimativa,
      CASE WHEN ultima_venda IS NULL THEN ($3::date-$12::date+1) ELSE $3::date-ultima_venda END AS dias_sem_venda,
      (ultima_venda IS NULL) AS sem_venda_no_periodo
    FROM medidas WHERE media_anterior >= $7::numeric AND frequencia_anterior >= $8::numeric
  )
  SELECT *,COUNT(*) OVER()::integer AS total FROM classificados
  WHERE situacao <> 'normal' AND ($9='todas' OR situacao=$9)
    AND ($10='' OR codigo_produto ILIKE '%'||$10||'%' OR descricao ILIKE '%'||$10||'%' OR fornecedor ILIKE '%'||$10||'%')
  ORDER BY CASE WHEN situacao='interrupcao' THEN 0 ELSE 1 END, diferenca_estimativa DESC, media_anterior DESC, codigo_produto
  LIMIT 25 OFFSET $11`;
  const params=[ctx.inicio,ctx.corte,ctx.periodo.fim,ctx.historico,ctx.recentes,saldoMinimo,minimoMedia,frequencia,tipo,busca,(pg-1)*25,ctx.periodo.inicio];
  const rows=(await query(sql,params)).rows;
  const total=rows.length?Number(rows[0].total):0;
  return {...base,total,paginas:Math.ceil(total/25),itens:rows.map(({total:_total,...r})=>r),
    aviso:`Comparação: ${ctx.historico} dias anteriores contra ${ctx.recentes} dias recentes, todos importados. Estoque misto (PDF + CSV), com saldo mais recente em ${ctx.estoque.data_saldo}; cada produto pode ter data diferente. Uma queda não confirma ruptura nem erro de exposição.`};
}
async function detalhe({codigo, historico=7, recentes=2}={}) {
  const c=String(codigo||'').trim();
  if(!/^\d{1,40}$/.test(c)) throw Error('Código de produto inválido.');
  const ctx=await contexto({historico,recentes});
  if(!ctx.suficiente) throw Error('Histórico diário insuficiente para detalhar este produto.');
  const linhas=(await query(`SELECT dia::date::text AS data,COALESCE(SUM(GREATEST(v.quantidade_vendida,0)),0) AS quantidade,
      CASE WHEN dia::date<$3::date THEN 'historico' ELSE 'recente' END AS fase
    FROM generate_series($1::date,$2::date,INTERVAL '1 day') AS dia
    LEFT JOIN gz_vendas_diarias v ON v.loja=1 AND v.codigo_produto=$4 AND v.data_movimento=dia::date
    GROUP BY dia ORDER BY dia`,[ctx.inicio,ctx.periodo.fim,ctx.corte,c])).rows;
  return {codigo:c,linhas,janela:{inicio:ctx.inicio,corte:ctx.corte,fim:ctx.periodo.fim}};
}
module.exports={listar,detalhe,preparar};
