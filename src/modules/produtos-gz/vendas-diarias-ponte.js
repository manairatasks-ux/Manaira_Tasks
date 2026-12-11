'use strict';
const crypto=require('crypto');
const {pool,query}=require('../../db');
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
function safe(v){return String(v??'').trim();}
function validar(data){
  if(!data||data.loja!==1||!/^\d{4}-\d{2}-\d{2}$/.test(data.data)||new Date(data.data+'T12:00:00Z').toISOString().slice(0,10)!==data.data)throw Error('Loja ou competência inválida.');
  if(!/^estconsumo_\d{4}-\d{2}-\d{2}\.csv$/i.test(data.arquivo||'')||!data.arquivo.includes(data.data))throw Error('Nome do arquivo não corresponde à data.');
  if(!Array.isArray(data.produtos)||data.produtos.length<1||data.produtos.length>100000)throw Error('Quantidade de produtos inválida.');
  if(!/^[a-f0-9]{64}$/.test(data.hash||''))throw Error('Hash inválido.');
  const seen=new Set(),rows=[];
  for(const p of data.produtos){
    const codigo=safe(p.codigo),q=Number(p.quantidade),v=Number(p.valor);
    if(!/^\d{1,40}$/.test(codigo)||seen.has(codigo)||!Number.isFinite(q)||q<0||q>1e12||!Number.isFinite(v)||v<0||v>1e12)throw Error('Registro inválido ou repetido: '+codigo);
    if(Math.round(q*1000)!==q*1000 && Math.abs(Math.round(q*1000)-q*1000)>0.00001)throw Error('Precisão superior a 3 casas: '+codigo);
    if(Math.abs(Math.round(v*100)-v*100)>0.00001)throw Error('Precisão de valor superior a 2 casas: '+codigo);
    let estoque;
    if(Object.hasOwn(p,'estoque')){
      estoque=Number(p.estoque);
      if(!Number.isFinite(estoque)||Math.abs(estoque)>1e12||Math.abs(Math.round(estoque*1000)-estoque*1000)>0.00001)throw Error('Saldo de estoque inválido: '+codigo);
    }
    seen.add(codigo);rows.push({codigo,quantidade:q,valor:v,...(estoque===undefined?{}:{estoque})});
  }
  return rows;
}
async function aplicarEstoqueCsv(c,payload,rows){
  if(!rows.length || !rows.every(r=>Object.hasOwn(r,'estoque')))return {atualizados:0,ignorado:'CSV antigo sem coluna de estoque'};
  const realizado=await c.query('SELECT hash FROM gz_estoque_csv_processados WHERE loja=1 AND data_movimento=$1::date FOR UPDATE',[payload.data]);
  if(realizado.rows[0]?.hash===payload.hash)return {atualizados:0,ignorado:'Estoque deste arquivo já processado'};
  let atualizados=0;
  for(let off=0;off<rows.length;off+=1000){
    const ch=rows.slice(off,off+1000);
    const result=await c.query(`INSERT INTO gz_estoque_csv_atual(loja,codigo_produto,saldo,data_saldo,arquivo,atualizado_em)
      SELECT 1,t.codigo,t.saldo,$1::date,$2,NOW() FROM UNNEST($3::text[],$4::numeric[]) t(codigo,saldo)
      ON CONFLICT(loja,codigo_produto) DO UPDATE SET saldo=EXCLUDED.saldo,data_saldo=EXCLUDED.data_saldo,
      arquivo=EXCLUDED.arquivo,atualizado_em=NOW()
      WHERE gz_estoque_csv_atual.data_saldo <= EXCLUDED.data_saldo`,
      [payload.data,payload.arquivo,ch.map(r=>r.codigo),ch.map(r=>r.estoque)]);
    atualizados+=result.rowCount;
  }
  await c.query(`INSERT INTO gz_estoque_csv_processados(loja,data_movimento,hash,registros)
    VALUES(1,$1::date,$2,$3) ON CONFLICT(loja,data_movimento) DO UPDATE
    SET hash=EXCLUDED.hash,registros=EXCLUDED.registros,processado_em=NOW()`,[payload.data,payload.hash,rows.length]);
  return {atualizados};
}
async function importar(payload){
  const rows=validar(payload),c=await pool.connect();let open=false;
  try{
    await c.query('BEGIN');open=true;
    await c.query('SELECT pg_advisory_xact_lock(7468,1)');
    const old=await c.query('SELECT hash,registros,id FROM gz_vendas_diarias_arquivos WHERE loja=1 AND data_movimento=$1::date FOR UPDATE',[payload.data]);
    if(old.rows[0]?.hash===payload.hash){
      const estoque=await aplicarEstoqueCsv(c,payload,rows);
      await c.query('COMMIT');open=false;return {status:'ja_importado',importacaoId:old.rows[0].id,registros:old.rows[0].registros,data:payload.data,estoque};
    }
    // Substituição ATÔMICA de um dia inteiro. Não soma ou mistura origens.
    await c.query('DELETE FROM gz_vendas_diarias WHERE loja=1 AND data_movimento=$1::date',[payload.data]);
    for(let off=0;off<rows.length;off+=1000){
      const chunk=rows.slice(off,off+1000);
      await c.query(`INSERT INTO gz_vendas_diarias(loja,codigo_produto,data_movimento,quantidade_vendida,valor_venda,origem,sincronizado_em)
        SELECT 1,t.codigo,$1::date,t.quantidade,t.valor,'PONTE_CSV',NOW()
        FROM UNNEST($2::text[],$3::numeric[],$4::numeric[]) t(codigo,quantidade,valor)`,
        [payload.data,chunk.map(r=>r.codigo),chunk.map(r=>r.quantidade),chunk.map(r=>r.valor)]);
    }
    const saved=await c.query(`INSERT INTO gz_vendas_diarias_arquivos(loja,data_movimento,arquivo,hash,registros,quantidade_total,valor_total,importado_em)
      VALUES(1,$1::date,$2,$3,$4,$5,$6,NOW()) ON CONFLICT(loja,data_movimento) DO UPDATE
      SET arquivo=EXCLUDED.arquivo,hash=EXCLUDED.hash,registros=EXCLUDED.registros,quantidade_total=EXCLUDED.quantidade_total,valor_total=EXCLUDED.valor_total,importado_em=NOW()
      RETURNING id`,[payload.data,payload.arquivo,payload.hash,rows.length,rows.reduce((s,r)=>s+r.quantidade,0),rows.reduce((s,r)=>s+r.valor,0)]);
    const estoque=await aplicarEstoqueCsv(c,payload,rows);
    await c.query('COMMIT');open=false;
    return {status:old.rowCount?'substituido':'importado',importacaoId:saved.rows[0].id,data:payload.data,registros:rows.length,estoque};
  }catch(e){if(open)await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
async function historico(){return (await query(`SELECT id,data_movimento::text AS data,arquivo,registros,quantidade_total,valor_total,hash,importado_em
 FROM gz_vendas_diarias_arquivos WHERE loja=1 ORDER BY data_movimento DESC LIMIT 45`)).rows;}
module.exports={validar,importar,historico};
