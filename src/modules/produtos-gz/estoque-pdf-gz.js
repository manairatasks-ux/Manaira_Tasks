'use strict';
const crypto=require('crypto');
const {pool,query}=require('../../db');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const dataBR=/Data\s+de\s+saldo\s*:?\s*(\d{2})\/(\d{2})\/(\d{4})/i;
const produto=/^\s*(\d{1,40})\s*-\s*(.*?)\s{2,}(\d{6,8})?\s+([A-Z0-9]{1,4})\s+(-?[\d.]+,\d{3})\s+(-?[\d.]+,\d{2})\s+(\d+)\s*-\s*(.*)$/i;
const noNcm=/^\s*(\d{1,40})\s*-\s*(.*?)\s{2,}([A-Z0-9]{1,4})\s+(-?[\d.]+,\d{3})\s+(-?[\d.]+,\d{2})\s+(\d+)\s*-\s*(.*)$/i;
const decimal=x=>Number(String(x).replace(/\./g,'').replace(',','.'));
function interpretarTexto(texto, lojaReconhecida=null){
 if(!/Posi[cç][aã]o do estoque/i.test(texto))throw Error('O documento não é um relatório de Posição do estoque do GZ.');
 const cabecalho=texto.slice(0,18000).replace(/\u00a0/g,' ');
 // pdf.js pode separar 'Loja', ':' e '1' em objetos e posições diferentes.
 // Conferimos explicitamente o número quando presente e não confundimos falha de leitura com outra loja.
 const lojas=[...cabecalho.matchAll(/Loja\s*:?\s*(\d{1,4})\b/gi)].map(m=>Number(m[1]));
 if(lojaReconhecida!==null&&lojaReconhecida!==1)throw Error('A importação aceita apenas a Loja 1. Loja encontrada no PDF: '+lojaReconhecida+'.');
 if(lojas.some(loja=>loja!==1))throw Error('A importação aceita apenas a Loja 1. Loja encontrada: '+lojas.find(loja=>loja!==1)+'.');
 if(!lojas.includes(1)&&lojaReconhecida!==1)throw Error('Não foi possível identificar a Loja 1 no cabeçalho do PDF. Verifique se é a Posição do estoque da Loja 1.');
 const d=dataBR.exec(texto);if(!d)throw Error('Data de saldo não encontrada no relatório.');
 const data=`${d[3]}-${d[2]}-${d[1]}`;
 if(new Date(data+'T12:00:00Z').toISOString().slice(0,10)!==data)throw Error('Data de saldo inválida.');
 const itens=new Map();let suspeitas=0;
 for(const raw of texto.split(/\r?\n/)){
  const linha=raw.trim();if(!/^\d{1,40}\s*-\s*/.test(linha))continue;
  let m=produto.exec(linha),sem=false;
  if(!m){m=noNcm.exec(linha);sem=true;}
  if(!m){suspeitas++;continue;}
  const codigo=m[1],descricao=m[2].trim(),ncm=sem?null:(m[3]||null),unidade=sem?m[3]:m[4],saldo=decimal(sem?m[4]:m[5]),fornecedorCod=sem?m[6]:m[7],fornecedor=sem?m[7]:m[8];
  if(!Number.isFinite(saldo)||!descricao||Math.abs(saldo)>1e12)throw Error('Registro inválido: '+codigo);
  if(itens.has(codigo))throw Error('Código duplicado no PDF: '+codigo);
  itens.set(codigo,{codigo,descricao:descricao.slice(0,220),ncm,unidade,saldo:saldo.toFixed(3),codigoFornecedor:fornecedorCod,fornecedor:fornecedor.trim().slice(0,250)});
 }
 if(itens.size<500)throw Error('Não foi possível ler as linhas de estoque (menos de 500 produtos). Confirme se o PDF é o relatório analítico completo da Loja 1.');
 if(suspeitas>30||suspeitas>itens.size*0.005)throw Error(`Formato do PDF não reconhecido em ${suspeitas} linhas. Importe um relatório íntegro.`);
 return {data,itens,suspeitas};
}
async function extrairPDF(buffer){
 if(!Buffer.isBuffer(buffer)||buffer.subarray(0,5).toString()!=='%PDF-')throw Error('PDF inválido.');
 const pdfParse=require('pdf-parse');
 let lojaConfirmada=null;
 const doc=await pdfParse(buffer,{max:0,pagerender:async page=>{
  const items=(await page.getTextContent({normalizeWhitespace:false,disableCombineTextItems:false})).items.filter(x=>x.str&&x.transform);
  // Leia a loja diretamente dos fragmentos do PDF, independentemente da ordenação das linhas.
  // Nos relatórios MercoFlex, 'Loja:' e o número podem vir como fragmentos separados.
  if(lojaConfirmada===null){
   for(let k=0;k<items.length;k++){
    const atual=items[k], t=String(atual.str).trim();
    const embutida=/\bLoja\s*:\s*(\d+)\b/i.exec(t);
    if(embutida){lojaConfirmada=Number(embutida[1]);break;}
    if(/\bLoja\s*:?\s*$/i.test(t)){
     const vizinhos=items.filter(x=>x!==atual&&Math.abs(x.transform[5]-atual.transform[5])<5&&x.transform[4]>=atual.transform[4]&&x.transform[4]-atual.transform[4]<180)
      .sort((a,b)=>a.transform[4]-b.transform[4]);
     const n=/^(\d{1,4})\b/.exec(String(vizinhos[0]?.str||'').trim());
     if(n){lojaConfirmada=Number(n[1]);break;}
    }
   }
  }
  // Reconstruir pelo eixo real da escrita, NAO pela rotacao da pagina.
  // No PDF MercoFlex as linhas foram desenhadas verticalmente no espaco
  // original do documento (transform[0] ~ 0, transform[1] negativo).
  // O viewport de pdf.js ja considera a rotacao e sua aplicacao novamente
  // desorganiza as colunas: codigo/NCM/unidade/saldo/fornecedor.
  const orientacoes=items.map(i=>{
   const t=i.transform, escala=Math.hypot(t[0],t[1])||1;
   return {i,ux:t[0]/escala,uy:t[1]/escala};
  });
  const bins=new Map();
  for(const item of orientacoes){
   const key=`${Math.round(item.ux*10)}:${Math.round(item.uy*10)}`;
   bins.set(key,(bins.get(key)||0)+1);
  }
  const dominante=[...bins.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0];
  const [bu,bv]=dominante?dominante.split(':').map(Number):[10,0];
  const modulo=Math.hypot(bu,bv)||1,ux=bu/modulo,uy=bv/modulo;
  const normalizados=[];
  for(const {i,ux:iu,uy:iv} of orientacoes){
   if(iu*ux+iv*uy<0.93)continue;
   const t=i.transform;
   normalizados.push({str:i.str,col:t[4]*ux+t[5]*uy,row:-t[4]*uy+t[5]*ux,width:i.width||0});
  }
  normalizados.sort((a,b)=>a.row-b.row||a.col-b.col);
  let txt='',grupo=[],referencia=null;
  const enviar=()=>{
   if(!grupo.length)return;
   grupo.sort((a,b)=>a.col-b.col);
   let fim=null;
   for(const i of grupo){
    if(fim!==null&&i.col-fim>1){
     txt+=' '.repeat(Math.max(2,Math.min(16,Math.round((i.col-fim)/5))));
    }else if(fim!==null&&i.col-fim>0.25){txt+=' ';}
    txt+=i.str;
    fim=Math.max(fim??-Infinity,i.col+i.width);
   }
   txt+='\n';grupo=[];
  };
  for(const item of normalizados){
   if(referencia!==null&&Math.abs(item.row-referencia)>2.2){enviar();referencia=null;}
   if(referencia===null)referencia=item.row;
   grupo.push(item);
  }
  enviar();
  return txt;

 }});
 if(!doc.text||doc.text.length<100)throw Error('PDF sem texto pesquisável. Exporte diretamente do GZ.');
 try{return {...interpretarTexto(doc.text,lojaConfirmada),hash:hash(buffer),paginas:doc.numpages};}
 catch(e){const linhas=doc.text.split(/\r?\n/);const amostra=linhas.filter(l=>/\d+\s*-\s*.+/.test(l)).slice(0,4);console.error('[Estoque PDF GZ] Diagnóstico: caracteres='+doc.text.length+', páginas='+doc.numpages+', linhas='+linhas.length+', amostra=',JSON.stringify(amostra));throw e;}
}
function contagem(doc){const all=[...doc.itens.values()];return {produtos:all.length,positivos:all.filter(x=>Number(x.saldo)>0).length,zerados:all.filter(x=>Number(x.saldo)===0).length,negativos:all.filter(x=>Number(x.saldo)<0).length};}
async function ultima(){const r=await query('SELECT id,data_saldo::text AS data_saldo,arquivo,produtos,positivos,zerados,negativos,importado_em FROM gz_estoque_importacoes WHERE loja=1 ORDER BY id DESC LIMIT 1');return r.rows[0]||null;}
async function previa(doc){return {hash:doc.hash,dataSaldo:doc.data,paginas:doc.paginas,suspeitas:doc.suspeitas,...contagem(doc),ultima:await ultima(),amostra:[...doc.itens.values()].slice(0,7)};}
async function aplicar(doc,nome,userId){
 const c=await pool.connect();let open=false;
 try{
  await c.query('BEGIN');open=true;
  await c.query('SELECT pg_advisory_xact_lock(7475,1)');
  const prev=await c.query('SELECT data_saldo::text AS data,hash,produtos FROM gz_estoque_importacoes WHERE loja=1 ORDER BY id DESC LIMIT 1');
  const anterior=prev.rows[0];
  if(anterior?.data>doc.data)throw Error('Este relatório é anterior ao estoque já importado. Envie uma posição mais recente.');
  if(anterior?.hash===doc.hash)throw Error('Este mesmo arquivo já foi importado. Nenhuma alteração realizada.');
  if(anterior?.produtos&&doc.itens.size<anterior.produtos*.85)throw Error('O relatório tem muito menos produtos que o estoque anterior; verifique se a exportação está completa.');
  const total=contagem(doc);
  const imp=await c.query(`INSERT INTO gz_estoque_importacoes(loja,data_saldo,arquivo,hash,produtos,positivos,zerados,negativos,usuario_id) VALUES(1,$1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,[doc.data,String(nome).slice(0,240),doc.hash,total.produtos,total.positivos,total.zerados,total.negativos,userId]);
  const id=imp.rows[0].id;
  await c.query('DELETE FROM gz_estoque_atual WHERE loja=1');
  const rows=[...doc.itens.values()];
  for(let start=0;start<rows.length;start+=500){let ch=rows.slice(start,start+500);
   await c.query(`INSERT INTO gz_estoque_atual(loja,codigo_produto,descricao,ncm,unidade,saldo,codigo_fornecedor,fornecedor,data_saldo,importacao_id) SELECT 1,x.codigo,x.descricao,x.ncm,x.unidade,x.saldo::numeric,x.fornecedor_cod,x.fornecedor,$1::date,$2 FROM UNNEST($3::text[],$4::text[],$5::text[],$6::text[],$7::text[],$8::text[],$9::text[]) x(codigo,descricao,ncm,unidade,saldo,fornecedor_cod,fornecedor)`,[doc.data,id,ch.map(x=>x.codigo),ch.map(x=>x.descricao),ch.map(x=>x.ncm),ch.map(x=>x.unidade),ch.map(x=>x.saldo),ch.map(x=>x.codigoFornecedor),ch.map(x=>x.fornecedor)]);
  }
  await c.query('COMMIT');open=false;return {status:'importado',importacaoId:id,dataSaldo:doc.data,...total};
 }catch(e){if(open)await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
module.exports={interpretarTexto,extrairPDF,previa,aplicar,ultima,contagem};
