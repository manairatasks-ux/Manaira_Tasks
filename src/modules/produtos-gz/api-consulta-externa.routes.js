'use strict';
// V74.84 — API pública de consulta somente leitura, sem token. Atenção: dados acessíveis pela internet.
const express = require('express');
const {query} = require('../../db');
const router = express.Router();

function sendError(res, status, code, message) { return res.status(status).json({erro:code, mensagem:message}); }
const buckets=new Map();
router.use((req,res,next)=>{
  res.set('Cache-Control','no-store');
  res.set('X-Content-Type-Options','nosniff');
  if(req.method!=='GET')return sendError(res,405,'METODO_NAO_PERMITIDO','Esta integração permite somente consultas GET.');
  const now=Date.now();
  const key=String(req.ip||req.socket?.remoteAddress||'desconhecido');
  if(buckets.size>200) for(const [k,v] of buckets)if(v.fim<=now)buckets.delete(k);
  const b=buckets.get(key);
  if(!b||b.fim<=now)buckets.set(key,{fim:now+60000,count:1});
  else if(++b.count>120) {res.set('Retry-After',String(Math.ceil((b.fim-now)/1000)));return sendError(res,429,'LIMITE_EXCEDIDO','Aguarde para realizar novas consultas.');}
  next();
});
function validarData(raw){
  if(typeof raw!=='string'|| !/^\d{4}-\d{2}-\d{2}$/.test(raw))return null;
  const d=new Date(raw+'T12:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===raw?raw:null;
}
function pagina(req){
  const p=Number(req.query.pagina??1), l=Number(req.query.limite??100);
  if(!Number.isInteger(p)||p<1||p>100000||!Number.isInteger(l)||l<1||l>500)return null;
  return {pagina:p,limite:l,offset:(p-1)*l};
}
function erroInterno(req,res,err){console.error('[API_CONSULTA]',req.path,err);return sendError(res,500,'FALHA_CONSULTA','Não foi possível consultar os dados neste momento.');}
function resultado(rows,p){const total=rows.length?Number(rows[0].total_registros):0;return {pagina:p.pagina,limite:p.limite,total,proxima_pagina:p.offset+p.limite<total?p.pagina+1:null,itens:rows.map(({total_registros,...r})=>r)};}
const detalhes=`
  COALESCE(NULLIF(f.descricao,''),NULLIF(e.descricao,''), 'Produto '||b.codigo_produto) AS descricao,
  NULLIF(f.codigo_ean,'') AS codigo_ean,
  COALESCE(NULLIF(f.codigo_fornecedor,''),NULLIF(e.codigo_fornecedor,'')) AS codigo_fornecedor,
  COALESCE(NULLIF(f.fornecedor,''),NULLIF(e.fornecedor,'')) AS fornecedor,
  e.saldo::text AS estoque_saldo,
  e.unidade AS estoque_unidade,
  e.data_saldo::text AS estoque_data,
  e.origem AS estoque_origem,
  e.atualizado_em AS estoque_atualizado_em`;
const detalhesVendas=`
  COALESCE(NULLIF(f.descricao,''),NULLIF(e.descricao,''), 'Produto '||v.codigo_produto) AS descricao,
  NULLIF(f.codigo_ean,'') AS codigo_ean,
  COALESCE(NULLIF(f.codigo_fornecedor,''),NULLIF(e.codigo_fornecedor,'')) AS codigo_fornecedor,
  COALESCE(NULLIF(f.fornecedor,''),NULLIF(e.fornecedor,'')) AS fornecedor,
  e.saldo::text AS estoque_saldo,
  e.unidade AS estoque_unidade,
  e.data_saldo::text AS estoque_data,
  e.origem AS estoque_origem`;

router.get('/status',async(req,res)=>{
  try{
    const [v,e]=await Promise.all([
      query('SELECT MAX(data_movimento)::text AS ultima_data,MAX(importado_em) AS ultima_importacao, COUNT(*)::int AS dias_com_arquivo FROM gz_vendas_diarias_arquivos WHERE loja=1'),
      query('SELECT MAX(data_saldo)::text AS data_mais_recente,MAX(atualizado_em) AS ultima_atualizacao,COUNT(*)::int AS produtos_com_estoque FROM gz_estoque_monitor WHERE loja=1')
    ]);
    res.json({ok:true,loja:1,vendas:v.rows[0],estoque:e.rows[0],observacao:'Estoque é a última posição conhecida por produto; datas podem variar. Dias de vendas devem ser conferidos em /dias-importados.'});
  }catch(err){erroInterno(req,res,err);}
});
router.get('/dias-importados',async(req,res)=>{
  const inicio=validarData(req.query.inicio),fim=validarData(req.query.fim);
  if(!inicio||!fim||inicio>fim||Date.parse(fim)-Date.parse(inicio)>120*86400000)return sendError(res,400,'PERIODO_INVALIDO','Informe inicio e fim válidos, em YYYY-MM-DD, com até 120 dias.');
  try{
    const r=await query(`SELECT data_movimento::text AS data,registros,quantidade_total::text AS quantidade_total,valor_total::text AS valor_total,importado_em FROM gz_vendas_diarias_arquivos WHERE loja=1 AND data_movimento BETWEEN $1::date AND $2::date ORDER BY data_movimento`,[inicio,fim]);
    res.json({loja:1,inicio,fim,dias:r.rows});
  }catch(err){erroInterno(req,res,err);}
});
router.get('/produtos',async(req,res)=>{
  const p=pagina(req);if(!p)return sendError(res,400,'PAGINACAO_INVALIDA','pagina: inteiro positivo; limite: 1 a 500.');
  const codigo=String(req.query.codigo||'').trim(),fornecedor=String(req.query.codigo_fornecedor||'').trim(),busca=String(req.query.busca||'').trim();
  if(codigo.length>40||fornecedor.length>40||busca.length>100)return sendError(res,400,'FILTRO_INVALIDO','Código/fornecedor/busca ultrapassa o tamanho permitido.');
  const [p1,p2,p3,p4,p5]=[codigo||null,fornecedor||null,busca||null,p.limite,p.offset];
  try{
    const r=await query(`WITH base AS (
      SELECT codigo_produto FROM gz_produto_fornecedor_importado WHERE loja=1
      UNION SELECT codigo_produto FROM gz_estoque_monitor WHERE loja=1
      UNION SELECT codigo_produto FROM gz_vendas_diarias WHERE loja=1 AND data_movimento>=(CURRENT_DATE-INTERVAL '35 days')
    ), filtrados AS (
      SELECT b.codigo_produto,${detalhes}
      FROM base b LEFT JOIN gz_produto_fornecedor_importado f ON f.loja=1 AND f.codigo_produto=b.codigo_produto
      LEFT JOIN gz_estoque_monitor e ON e.loja=1 AND e.codigo_produto=b.codigo_produto
      WHERE ($1::text IS NULL OR b.codigo_produto=$1 OR f.codigo_ean=$1)
        AND ($2::text IS NULL OR COALESCE(NULLIF(f.codigo_fornecedor,''),NULLIF(e.codigo_fornecedor,''))=$2)
        AND ($3::text IS NULL OR b.codigo_produto ILIKE '%'||$3||'%' OR f.codigo_ean ILIKE '%'||$3||'%' OR COALESCE(f.descricao,e.descricao,'') ILIKE '%'||$3||'%')
    ) SELECT *,COUNT(*) OVER()::int AS total_registros FROM filtrados ORDER BY codigo_produto LIMIT $4 OFFSET $5`,[p1,p2,p3,p4,p5]);
    res.json({loja:1,...resultado(r.rows,p)});
  }catch(err){erroInterno(req,res,err);}
});
router.get('/vendas',async(req,res)=>{
  const p=pagina(req);if(!p)return sendError(res,400,'PAGINACAO_INVALIDA','pagina: inteiro positivo; limite: 1 a 500.');
  const inicio=validarData(req.query.inicio||req.query.data),fim=validarData(req.query.fim||req.query.data);
  if(!inicio||!fim||inicio>fim||Date.parse(fim)-Date.parse(inicio)>30*86400000)return sendError(res,400,'PERIODO_INVALIDO','Informe data=YYYY-MM-DD ou inicio e fim (máximo 31 dias).');
  const codigo=String(req.query.codigo||'').trim(),fornecedor=String(req.query.codigo_fornecedor||'').trim();
  if(codigo.length>40||fornecedor.length>40)return sendError(res,400,'FILTRO_INVALIDO','Código inválido.');
  try{
    const [dados,dias]=await Promise.all([
      query(`SELECT v.data_movimento::text AS data,v.codigo_produto, v.quantidade_vendida::text AS quantidade_vendida,
        v.valor_venda::text AS valor_vendido,v.origem AS origem_venda,${detalhesVendas},COUNT(*) OVER()::int AS total_registros
        FROM gz_vendas_diarias v
        LEFT JOIN gz_produto_fornecedor_importado f ON f.loja=v.loja AND f.codigo_produto=v.codigo_produto
        LEFT JOIN gz_estoque_monitor e ON e.loja=v.loja AND e.codigo_produto=v.codigo_produto
        WHERE v.loja=1 AND v.data_movimento BETWEEN $1::date AND $2::date
          AND ($3::text IS NULL OR v.codigo_produto=$3 OR f.codigo_ean=$3)
          AND ($4::text IS NULL OR COALESCE(NULLIF(f.codigo_fornecedor,''),NULLIF(e.codigo_fornecedor,''))=$4)
        ORDER BY v.data_movimento,v.codigo_produto LIMIT $5 OFFSET $6`,[inicio,fim,codigo||null,fornecedor||null,p.limite,p.offset]),
      query('SELECT data_movimento::text AS data FROM gz_vendas_diarias_arquivos WHERE loja=1 AND data_movimento BETWEEN $1::date AND $2::date ORDER BY data_movimento',[inicio,fim])
    ]);
    res.json({loja:1,inicio,fim,metadata:{dias_com_arquivo:dias.rows.map(r=>r.data),aviso:'Datas sem arquivo completo não significam venda zero. Estoque é posição atual conhecida, não estoque histórico na data da venda.'},...resultado(dados.rows,p)});
  }catch(err){erroInterno(req,res,err);}
});
router.get('/produtos/:codigo/vendas',async(req,res)=>{
  const codigo=String(req.params.codigo||'').trim();
  if(!/^\d{1,40}$/.test(codigo))return sendError(res,400,'CODIGO_INVALIDO','Use o código interno do GZ, com até 40 dígitos.');
  const inicio=validarData(req.query.inicio),fim=validarData(req.query.fim);
  if(!inicio||!fim||inicio>fim||Date.parse(fim)-Date.parse(inicio)>120*86400000)return sendError(res,400,'PERIODO_INVALIDO','Informe inicio e fim válidos, com até 120 dias.');
  try{
    const [v,d]=await Promise.all([
      query(`SELECT data_movimento::text AS data,quantidade_vendida::text AS quantidade_vendida,valor_venda::text AS valor_vendido,origem FROM gz_vendas_diarias WHERE loja=1 AND codigo_produto=$1 AND data_movimento BETWEEN $2::date AND $3::date ORDER BY data_movimento`,[codigo,inicio,fim]),
      query('SELECT data_movimento::text AS data FROM gz_vendas_diarias_arquivos WHERE loja=1 AND data_movimento BETWEEN $1::date AND $2::date ORDER BY data_movimento',[inicio,fim])
    ]);
    res.json({loja:1,codigo_produto:codigo,inicio,fim,dias_com_arquivo:d.rows.map(r=>r.data),vendas:v.rows,observacao:'Ausência de linha não significa venda zero se o arquivo do dia não foi importado.'});
  }catch(err){erroInterno(req,res,err);}
});
module.exports=router;
