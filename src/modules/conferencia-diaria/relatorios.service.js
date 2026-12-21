'use strict';
const crypto=require('crypto');
const {analisarRelatorio,dataRelatorio,detectarTipoRelatorio}=require('./parser');
const tipos=['alterados','entrando','saindo'];
function fail(msg,status=400){const err=Error(msg);err.status=status;throw err}
function itemRelatorio(v,tipo){
 return {
  codigo:v.codigo,ean:v.ean||null,descricao:v.descricao,
  preco_referencia:tipo==='entrando'?v.preco_promocao_terminal:v.preco_terminal,
  preco_normal_terminal:v.preco_terminal,
  preco_promocional_terminal:tipo==='alterados'?null:v.preco_promocao_terminal,
  inicio_promocao:v.inicio_promocao||null,fim_promocao:v.fim_promocao||null,
  alterado_em:v.data_evento?`${v.data_evento} ${v.hora}`:null,
  usuario_alteracao:v.usuario||null,historico_precos:v.historico_precos||null
 };
}
async function prepararRelatorio(file,_tipoInformado,lerPdf){
 // A classificação vem do conteúdo do PDF, nunca do nome ou do select antigo.
 if(!file?.buffer?.subarray(0,5).equals(Buffer.from('%PDF-')))fail('Selecione um arquivo PDF válido.');
 let data,resultado,tipo;
 try{
  const parsed=await lerPdf(file.buffer);
  tipo=detectarTipoRelatorio(parsed.text);
  data=dataRelatorio(parsed.text,tipo);
  resultado=analisarRelatorio(parsed.text,tipo,data);
 }catch(err){fail(err.message||'Não foi possível interpretar o relatório.');}
 return {tipo,data,arquivo:String(file.originalname||'relatorio.pdf').slice(0,180),
  hash:crypto.createHash('sha256').update(tipo+'\0').update(file.buffer).digest('hex'),
  estatisticas:resultado.estatisticas,itens:resultado.itens.map(v=>itemRelatorio(v,tipo))};
}
const countsSql=`COUNT(i.id)::int AS itens,COUNT(i.id) FILTER(WHERE i.status='pendente')::int AS pendentes,
 COUNT(i.id) FILTER(WHERE i.status='conferido')::int AS conferidos,COUNT(i.id) FILTER(WHERE i.status='divergente')::int AS divergentes`;
const cols=`l.id,l.data::text AS data,l.tipo,l.arquivo,l.importado_em,l.importado_por`;
async function resumoExistente(query,data,tipo){
 const r=await query(`SELECT ${cols},${countsSql} FROM cd_lotes l LEFT JOIN cd_itens i ON i.lote_id=l.id WHERE l.data=$1 AND l.tipo=$2 GROUP BY l.id`,[data,tipo]);
 return r.rows[0]||null;
}
function numeroPagina(v){const n=Number(v??1);if(!Number.isSafeInteger(n)||n<1||n>100000)fail('Página inválida.');return n}
async function listarRelatorios(query,filtros={}){
 const pagina=numeroPagina(filtros.pagina),limite=30,args=[],where=[];
 const add=(value,exp)=>{args.push(value);where.push(exp.replace('?', '$'+args.length));};
 if(filtros.tipo){if(!tipos.includes(filtros.tipo))fail('Tipo inválido.');add(filtros.tipo,'l.tipo=?');}
 if(filtros.mes){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(filtros.mes))fail('Mês inválido.');
  add(filtros.mes+'-01','l.data >= ?::date');
  add(filtros.mes+'-01',"l.data < (?::date + interval '1 month')");
 }
 const filtro=where.length?'WHERE '+where.join(' AND '):'';
 const total=Number((await query(`SELECT COUNT(*)::int total FROM cd_lotes l ${filtro}`,args)).rows[0].total);
 const pag=Math.min(pagina,Math.max(1,Math.ceil(total/limite)));
 const r=await query(`SELECT ${cols},u.nome AS importado_nome,${countsSql}
 FROM cd_lotes l LEFT JOIN cd_itens i ON i.lote_id=l.id LEFT JOIN usuarios u ON u.id=l.importado_por
 ${filtro} GROUP BY l.id,u.nome ORDER BY l.data DESC,l.tipo,l.id DESC LIMIT $${args.length+1} OFFSET $${args.length+2}`,
 [...args,limite,(pag-1)*limite]);
 return {relatorios:r.rows,total,pagina:pag,limite};
}
async function verRelatorio(query,id){
 const r=await query(`SELECT ${cols},${countsSql} FROM cd_lotes l LEFT JOIN cd_itens i ON i.lote_id=l.id WHERE l.id=$1 GROUP BY l.id`,[id]);
 if(!r.rowCount)fail('Relatório não encontrado.',404);
 const l=r.rows[0];
 const itens=await query('SELECT * FROM cd_itens WHERE lote_id=$1 ORDER BY descricao,codigo',[id]);
 return {...l,itens_detalhes:itens.rows};
}
async function transacao(pool,fn){
 const cx=await pool.connect();
 try{await cx.query('BEGIN');const result=await fn(cx);await cx.query('COMMIT');return result;}
 catch(err){await cx.query('ROLLBACK');throw err;}
 finally{cx.release();}
}
function resumoItens(itens){
 return {itens:itens.length,pendentes:itens.filter(i=>i.status==='pendente').length,conferidos:itens.filter(i=>i.status==='conferido').length,divergentes:itens.filter(i=>i.status==='divergente').length};
}
async function itensBloqueados(cx,id){
 return (await cx.query('SELECT * FROM cd_itens WHERE lote_id=$1 ORDER BY id FOR UPDATE',[id])).rows;
}
async function arquivarExclusao(cx,lote,itens,usuario,acao,motivo){
 // A remoção é definitiva na tela operacional; o registro de auditoria mantém
 // o responsável, motivo, metadados e uma cópia dos itens/status excluídos.
 await cx.query('INSERT INTO cd_historico(lote_id,usuario_id,acao,detalhes) VALUES($1,$2,$3,$4::jsonb)',
 [lote.id,usuario,acao,JSON.stringify({motivo,lote,resumo:resumoItens(itens),itens})]);
 await cx.query('DELETE FROM cd_lotes WHERE id=$1',[lote.id]);
}
async function importarRelatorio(pool,rel,usuario,confirmacao={}){
 if(confirmacao.previa_hash!==rel.hash)fail('Visualize o relatório novamente antes de confirmar a importação.',409);
 const loteEsperado=confirmacao.lote_esperado==null||confirmacao.lote_esperado===''?null:String(confirmacao.lote_esperado);
 return transacao(pool,async cx=>{
  // Serializa importações do mesmo dia/tipo, inclusive quando ainda não existe lote.
  await cx.query('SELECT pg_advisory_xact_lock(hashtext($1))',['conferencia-diaria:'+rel.data+':'+rel.tipo]);
  const r=await cx.query('SELECT * FROM cd_lotes WHERE data=$1 AND tipo=$2 FOR UPDATE',[rel.data,rel.tipo]);
  const anterior=r.rows[0]||null;
  if((anterior?String(anterior.id):null)!==loteEsperado)fail('Os relatórios foram alterados após a prévia. Visualize o PDF novamente.',409);
  if(anterior){
   const itens=await itensBloqueados(cx,anterior.id);
   if(itens.some(i=>i.status!=='pendente'))fail('O relatório existente já possui itens conferidos ou divergentes. Não é permitido sobrescrever. Exclua-o explicitamente, se necessário.',409);
   if(confirmacao.substituir!=='true'&&confirmacao.substituir!==true)fail('Confirme a substituição do relatório existente.',409);
   await arquivarExclusao(cx,anterior,itens,usuario,'SUBSTITUIR_RELATORIO','Substituição confirmada na prévia de importação.');
  }
  const lote=(await cx.query('INSERT INTO cd_lotes(data,tipo,arquivo,importado_por) VALUES($1,$2,$3,$4) RETURNING id',[rel.data,rel.tipo,rel.arquivo,usuario])).rows[0];
  for(const v of rel.itens){
   await cx.query(`INSERT INTO cd_itens(lote_id,codigo,ean,descricao,preco_referencia,preco_normal_terminal,preco_promocional_terminal,inicio_promocao,fim_promocao,alterado_em,usuario_alteracao,historico_precos)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)`,
   [lote.id,v.codigo,v.ean,v.descricao,v.preco_referencia,v.preco_normal_terminal,v.preco_promocional_terminal,v.inicio_promocao,v.fim_promocao,v.alterado_em,v.usuario_alteracao,v.historico_precos?JSON.stringify(v.historico_precos):null]);
  }
  return {ok:true,lote_id:lote.id,itens:rel.itens.length,tipo:rel.tipo,data:rel.data};
 });
}
async function excluirRelatorio(pool,id,usuario,body={}){
 const motivo=String(body.motivo||'').trim();
 if(body.confirmar!==true)fail('Confirme a exclusão do relatório.');
 if(!motivo||motivo.length>500)fail('Informe o motivo da exclusão (até 500 caracteres).');
 const esperado=body.resumo;
 if(!esperado||!['itens','pendentes','conferidos','divergentes'].every(k=>Number.isSafeInteger(esperado[k])&&esperado[k]>=0))fail('Atualize a lista e confirme a situação do relatório.');
 return transacao(pool,async cx=>{
  const r=await cx.query('SELECT * FROM cd_lotes WHERE id=$1 FOR UPDATE',[id]);
  if(!r.rowCount)fail('Relatório não encontrado. Atualize a lista.',404);
  const lote=r.rows[0],itens=await itensBloqueados(cx,id),resumo=resumoItens(itens);
  if(Object.keys(resumo).some(k=>resumo[k]!==esperado[k]))fail('A situação do relatório mudou. Atualize a lista e revise a exclusão.',409);
  await arquivarExclusao(cx,lote,itens,usuario,'EXCLUIR_RELATORIO',motivo);
  return {ok:true,lote_id:id,...resumo};
 });
}
module.exports={prepararRelatorio,resumoExistente,listarRelatorios,verRelatorio,importarRelatorio,excluirRelatorio,resumoItens,transacao};
