'use strict';
// Importação administrativa de vendas diárias de relatório analítico PDF GZ.
// A Ponte CSV tem precedência: períodos já presentes nunca são substituídos pelo PDF.
const crypto = require('crypto');
// DB carregado somente quando houver prévia ou gravação.
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const ISO=/^(\d{2})\/(\d{2})\/(\d{4})\s+(-?[\d.]+,\d{3})\s+(-?[\d.]+,\d{2})(?:\s|$)/;
const PROD=/^Produto:\s*(\d{1,40})\s*-\s*/;
const LOJA=/Loja:\s*1\s*-/;
const PERIODO=/Per[ií]odo de (\d{2}\/\d{2}\/\d{4}) At[eé] (\d{2}\/\d{2}\/\d{4})/;
function converterData(v){const [d,m,a]=v.split('/');const iso=`${a}-${m}-${d}`;if(!Number.isFinite(new Date(iso+'T12:00:00Z').getTime())||new Date(iso+'T12:00:00Z').toISOString().slice(0,10)!==iso)throw Error('Data inválida no relatório: '+v);return iso;}
function centsBR(s,escala){const s2=s.replace(/\./g,'').replace(',','.');const n=Number(s2);if(!Number.isFinite(n))throw Error('Número inválido: '+s);return Math.round(n*escala);}
function interpretarTexto(texto){
  if(typeof texto!=='string'||!/Relat[oó]rio de vendas di[aá]ria\s*-\s*Anal[ií]tico/i.test(texto))throw Error('Este PDF não é o relatório analítico de vendas diárias GZ.');
  if(!LOJA.test(texto))throw Error('O relatório precisa ser da Loja 1.');
  const periodo=PERIODO.exec(texto);if(!periodo)throw Error('Período do relatório não identificado.');
  const inicio=converterData(periodo[1]),fim=converterData(periodo[2]);
  let codigo=null,registros=0;const dias=new Map();
  for(const linha of texto.split(/\r?\n/)){
    const l=linha.trim();
    const produto=PROD.exec(l);if(produto){codigo=produto[1];continue;}
    const match=ISO.exec(l);if(!codigo||!match)continue;
    const data=converterData(`${match[1]}/${match[2]}/${match[3]}`);if(data<inicio||data>fim)throw Error(`Registro fora do período: ${data}, produto ${codigo}`);
    const qtdMils=centsBR(match[4],1000),valorCents=centsBR(match[5],100);
    if(!Number.isSafeInteger(qtdMils)||!Number.isSafeInteger(valorCents))throw Error('Número acima do limite seguro.');
    if(!dias.has(data))dias.set(data,new Map());
    const mapa=dias.get(data);const atual=mapa.get(codigo)||{codigo,quantidadeMils:0,valorCents:0};
    atual.quantidadeMils+=qtdMils;atual.valorCents+=valorCents;mapa.set(codigo,atual);registros++;
  }
  if(!registros)throw Error('Não foram encontradas vendas por produto e data no PDF.');
  if(dias.size>370)throw Error('Período superior a um ano.');
  return {inicio,fim,dias,registros};
}
async function extrairPDF(buffer){
  if(!Buffer.isBuffer(buffer)||buffer.length<100||buffer.subarray(0,5).toString()!=='%PDF-')throw Error('Arquivo PDF inválido.');
  // PDF pesquisável do MercoFlex. Requer pdf-parse (sem OCR), instalado pelo npm.
  const pdfParse=require('pdf-parse');
  const doc=await pdfParse(buffer,{max:0,pagerender:async page=>{
    const content=await page.getTextContent({normalizeWhitespace:false,disableCombineTextItems:false});
    // Reconstrói linhas e colunas, respeitando posições do PDF MercoFlex.
    const items=content.items.filter(i=>i.str&&i.transform);
    items.sort((a,b)=>{const ay=a.transform[5],by=b.transform[5];return Math.abs(ay-by)>2?by-ay:a.transform[4]-b.transform[4];});
    let lastY=null,lastEnd=null,txt='';
    for(const item of items){
      const y=item.transform[5],x=item.transform[4];
      if(lastY!==null&&Math.abs(lastY-y)>2){txt+='\n';lastEnd=null;}
      else if(lastEnd!==null&&x-lastEnd>1){txt+=' ';}
      txt+=item.str;
      lastY=y;lastEnd=x+(item.width||0);
    }
    return txt+'\n';
  }});
  if(!doc.text||doc.text.length<100)throw Error('PDF sem texto extraível. Exporte em PDF pesquisável no GZ.');
  const parsed=interpretarTexto(doc.text);
  return {...parsed,hash:hash(buffer),paginas:doc.numpages};
}
async function consultarSituacao(datas){
  const {query}=require('../../db');
  const r=await query(`SELECT data_movimento::text AS data,arquivo FROM gz_vendas_diarias_arquivos WHERE loja=1 AND data_movimento=ANY($1::date[])`,[datas]);
  const salvo=new Map(r.rows.map(x=>[x.data,x.arquivo]));
  const legado=await query(`SELECT DISTINCT data_movimento::text AS data FROM gz_vendas_diarias WHERE loja=1 AND data_movimento=ANY($1::date[])`,[datas]);
  for(const row of legado.rows)if(!salvo.has(row.data))salvo.set(row.data,'Registro diário existente');
  return salvo;
}
async function previa(doc){
  const datas=[...doc.dias.keys()].sort();const salvo=await consultarSituacao(datas);
  return {hash:doc.hash,periodoInicio:doc.inicio,periodoFim:doc.fim,paginas:doc.paginas||0,registros:doc.registros,dias:datas.map(data=>{
    const items=[...doc.dias.get(data).values()];return {data,produtos:items.length,quantidade:items.reduce((s,x)=>s+x.quantidadeMils,0)/1000,valor:items.reduce((s,x)=>s+x.valorCents,0)/100,bloqueado:salvo.has(data),origemExistente:salvo.get(data)||null};
  })};
}
async function aplicar(doc,datas,nome,userId){
  const allDates=[...doc.dias.keys()].sort();
  if(!Array.isArray(datas)||!datas.length||datas.length>370||new Set(datas).size!==datas.length||datas.some(d=>!allDates.includes(d)))throw Error('Selecione apenas datas válidas da prévia.');
  const {pool}=require('../../db');
  const c=await pool.connect();let open=false;
  try{
    await c.query('BEGIN');open=true;
    // Mesmo lock usado pela Ponte, para não concorrer no mesmo dia.
    await c.query('SELECT pg_advisory_xact_lock(7468,1)');
    const olds=await c.query(`SELECT data_movimento::text AS data,arquivo FROM gz_vendas_diarias_arquivos WHERE loja=1 AND data_movimento=ANY($1::date[]) FOR UPDATE`,[datas]);
    if(olds.rows.length)throw Error(`Datas já importadas (${olds.rows.map(x=>x.data).join(', ')}). O PDF não substitui as vendas da Ponte.`);
    const legacy=await c.query(`SELECT data_movimento::text AS data FROM gz_vendas_diarias WHERE loja=1 AND data_movimento=ANY($1::date[]) LIMIT 1`,[datas]);
    if(legacy.rowCount)throw Error('Algumas datas já contêm vendas diárias no banco. Operação bloqueada.');
    const yearSet=new Set(datas.map(x=>Number(x.slice(0,4))));if(yearSet.size!==1)throw Error('Importe um ano por vez.');
    const ano=[...yearSet][0],quantidadeRegistros=datas.reduce((s,d)=>s+doc.dias.get(d).size,0);
    const cab=await c.query(`INSERT INTO gz_vendas_importacoes(tipo,arquivo,hash,ano,loja,usuario_id,produtos,registros)
      VALUES('DIARIO_PDF_GZ',$1,$2,$3,1,$4,$5,$6) RETURNING id`,[String(nome).slice(0,240),doc.hash,ano,userId,new Set(datas.flatMap(d=>[...doc.dias.get(d).keys()])).size,quantidadeRegistros]);
    for(const data of datas){
      const rows=[...doc.dias.get(data).values()];
      for(let off=0;off<rows.length;off+=1000){const chunk=rows.slice(off,off+1000);
        await c.query(`INSERT INTO gz_vendas_diarias(loja,codigo_produto,data_movimento,quantidade_vendida,valor_venda,origem,sincronizado_em)
          SELECT 1,x.codigo,$1::date,x.qtd::numeric / 1000,x.valor::numeric / 100,'PDF_GZ',NOW() FROM UNNEST($2::text[],$3::bigint[],$4::bigint[]) x(codigo,qtd,valor)`,[data,chunk.map(x=>x.codigo),chunk.map(x=>x.quantidadeMils),chunk.map(x=>x.valorCents)]);
      }
      await c.query(`INSERT INTO gz_vendas_diarias_arquivos(loja,data_movimento,arquivo,hash,registros,quantidade_total,valor_total,importado_em)
        VALUES(1,$1::date,$2,$3,$4,$5,$6,NOW())`,[data,'PDF: '+String(nome).slice(0,230),hash(doc.hash+':'+data),rows.length,rows.reduce((s,x)=>s+x.quantidadeMils,0)/1000,rows.reduce((s,x)=>s+x.valorCents,0)/100]);
    }
    await c.query('COMMIT');open=false;
    return {status:'importado',importacaoId:cab.rows[0].id,dias:datas.length,registros:quantidadeRegistros,datas};
  }catch(e){if(open)await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
module.exports={interpretarTexto,extrairPDF,consultarSituacao,previa,aplicar};
