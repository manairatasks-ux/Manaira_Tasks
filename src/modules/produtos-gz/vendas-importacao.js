'use strict';
const {pool,query}=require('../../db');
const {parse}=require('./xlsx-relatorio');
const crypto=require('crypto');
const XLSX_COLS=['J','K','L','M','N','O','P','Q','R','S','T'];
const EXPECT=['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov'];
const safe=s=>String(s??'').trim();
function num(v,row,mes){
  const s=safe(v).replace(',','.');
  if(!s)return 0;
  const n=Number(s);if(!Number.isFinite(n)||n<0||n>1000000000)throw Error(`Quantidade inválida na linha ${row}, mês ${mes}.`);
  return n;
}
function lerArquivo(buffer){
  const rows=parse(buffer);const header=rows.find(r=>r.A==='Cód. fornecedor' && r.C==='Código');
  if(!header || header.linha!==9 || header.D!=='Cód. barras' || header.F!=='Descrição' || !XLSX_COLS.every((c,i)=>header[c]===EXPECT[i])) throw Error('Layout não reconhecido. Utilize o Relatório Acompanhamento de Desempenho GZ (Jan–Dez/2026).');
  const periodo=rows.find(r=>/Período:/i.test(safe(r.A)))?.A || '';
  if(!/Jan\/2026 a Dez\/2026/i.test(periodo))throw Error('Este importador aceita somente o relatório de 2026, janeiro a novembro.');
  const loja=safe(rows.find(r=>/^Loja:/i.test(safe(r.A)))?.A||'');
  if(!/^Loja:\s*1\b/i.test(loja))throw Error('Este importador aceita somente a loja 1.');
  const produtos=[], vistos=new Set();let total=0;
  for(const r of rows){if(r.linha<=9)continue;
    const codigo=safe(r.C);
    if(!codigo)continue;
    if(!/^\d{1,40}$/.test(codigo))throw Error(`Código interno inválido na linha ${r.linha}: ${codigo}`);
    if(vistos.has(codigo))throw Error(`Código interno duplicado na planilha: ${codigo}`);
    vistos.add(codigo);
    const quantidades=XLSX_COLS.map((col,i)=>num(r[col],r.linha,EXPECT[i]));
    total+=quantidades.reduce((a,b)=>a+b,0);
    produtos.push({codigo,ean:safe(r.D).slice(0,40),descricao:safe(r.F).slice(0,240),fornecedorCodigo:safe(r.A).slice(0,40),fornecedor:safe(r.B).slice(0,200),quantidades});
  }
  if(!produtos.length)throw Error('Nenhum produto identificado.');
  return {produtos,total,hash:crypto.createHash('sha256').update(buffer).digest('hex')};
}
function resumo(data){const totaisMes=Array.from({length:11},(_,i)=>data.produtos.reduce((s,p)=>s+p.quantidades[i],0));return {totaisMes,produtos:data.produtos.length,meses:11,registros:data.produtos.length*11,total:data.total,ano:2026,periodo:'Janeiro a novembro de 2026',dezembroIgnorado:true,fornecedores:data.produtos.filter(p=>p.fornecedorCodigo).length,hash:data.hash,amostra:data.produtos.slice(0,5)};}
async function importar(data,userId,nome){
  const c=await pool.connect();let iniciou=false;
  try{
    await c.query('BEGIN');iniciou=true;
    // Um importador por vez, inclusive em instâncias Render paralelas.
    await c.query('SELECT pg_advisory_xact_lock(7467,2026)');
    const cab=await c.query(`INSERT INTO gz_vendas_importacoes(tipo,arquivo,hash,ano,loja,usuario_id,produtos,registros) VALUES('MENSAL_GZ',$1,$2,2026,1,$3,$4,$5) RETURNING id`,[safe(nome).slice(0,240),data.hash,userId,data.produtos.length,data.produtos.length*11]);
    const importId=cab.rows[0].id;
    // Lotes limitados de parâmetros; reimportação substitui dados, nunca soma.
    for(let offset=0;offset<data.produtos.length;offset+=1000){
      const slice=data.produtos.slice(offset,offset+1000);
      await c.query(`INSERT INTO gz_produto_fornecedor_importado(loja,codigo_produto,codigo_ean,descricao,codigo_fornecedor,fornecedor,atualizado_em,importacao_id)
        SELECT 1,x.codigo,x.ean,x.descricao,x.fornecedor_codigo,x.fornecedor,NOW(),$1 FROM UNNEST($2::text[],$3::text[],$4::text[],$5::text[],$6::text[]) AS x(codigo,ean,descricao,fornecedor_codigo,fornecedor)
        ON CONFLICT(loja,codigo_produto) DO UPDATE SET codigo_ean=EXCLUDED.codigo_ean,descricao=EXCLUDED.descricao,codigo_fornecedor=EXCLUDED.codigo_fornecedor,fornecedor=EXCLUDED.fornecedor,atualizado_em=NOW(),importacao_id=EXCLUDED.importacao_id`,[
        importId,slice.map(x=>x.codigo),slice.map(x=>x.ean),slice.map(x=>x.descricao),slice.map(x=>x.fornecedorCodigo),slice.map(x=>x.fornecedor)]);
      const cod=[],periodos=[],qtd=[];
      for(const p of slice)for(let m=0;m<11;m++){cod.push(p.codigo);periodos.push(`2026-${String(m+1).padStart(2,'0')}-01`);qtd.push(p.quantidades[m]);}
      await c.query(`INSERT INTO gz_vendas_mensais(loja,codigo_produto,competencia,quantidade_vendida,origem,importacao_id,atualizado_em)
        SELECT 1,x.codigo,x.mes::date,x.quantidade,'RELATORIO_GZ', $1,NOW() FROM UNNEST($2::text[],$3::text[],$4::numeric[]) AS x(codigo,mes,quantidade)
        ON CONFLICT(loja,codigo_produto,competencia) DO UPDATE SET quantidade_vendida=EXCLUDED.quantidade_vendida,origem='RELATORIO_GZ',importacao_id=EXCLUDED.importacao_id,atualizado_em=NOW()`,[importId,cod,periodos,qtd]);
    }
    await c.query('COMMIT');iniciou=false;
    return {importacaoId:importId,...resumo(data)};
  }catch(e){if(iniciou)await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
async function listar(){return (await query(`SELECT i.id,i.criado_em,i.tipo,i.arquivo,i.ano,i.produtos,i.registros,u.nome AS usuario FROM gz_vendas_importacoes i LEFT JOIN usuarios u ON u.id=i.usuario_id ORDER BY i.id DESC LIMIT 25`)).rows;}
async function mensaisProduto(codigo){return (await query(`SELECT competencia,quantidade_vendida,origem FROM gz_vendas_mensais WHERE loja=1 AND codigo_produto=$1 ORDER BY competencia`,[safe(codigo)])).rows;}
async function fornecedorProduto(codigo){return (await query(`SELECT codigo_fornecedor,fornecedor,codigo_ean,descricao FROM gz_produto_fornecedor_importado WHERE loja=1 AND codigo_produto=$1`,[safe(codigo)])).rows[0]||null;}
module.exports={lerArquivo,resumo,importar,listar,mensaisProduto,fornecedorProduto};
