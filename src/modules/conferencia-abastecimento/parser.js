'use strict';
const crypto=require('node:crypto');
const {lerPdf}=require('../conferencia-diaria/pdf.service');
const {parse: lerXlsx}=require('../produtos-gz/xlsx-relatorio');
const norm=s=>String(s??'').trim().replace(/\s+/g,' ');
const semAcento=s=>norm(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
function fail(msg,status=400){throw Object.assign(Error(msg),{status});}
function data(v,excel=false){
 const s=norm(v);if(!s)return null;
 let iso;
 if(/^\d{2}\/\d{2}\/\d{4}$/.test(s))iso=s.split('/').reverse().join('-');
 else if(/^\d{4}-\d{2}-\d{2}$/.test(s))iso=s;
 else if(excel&&/^\d{1,5}(?:\.0+)?$/.test(s)&&Number(s)>=61&&Number(s)<100000)iso=new Date(Date.UTC(1899,11,30)+Number(s)*86400000).toISOString().slice(0,10);
 else fail('Data inválida: '+s);
 const d=new Date(iso+'T12:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==iso)fail('Data inválida: '+s);
 return iso;
}
function periodo(titulo,tipo){
 const m=semAcento(titulo).match(/(\d{2}\/\d{2}\/\d{4})\s+(?:A|ATE|-)\s+(\d{2}\/\d{2}\/\d{4})/);
 if(!m){if(tipo==='recebidos')fail('O relatório de recebidos precisa indicar o período no título.');return {inicio:null,fim:null};}
 const inicio=data(m[1]),fim=data(m[2]);if(inicio>fim)fail('Período invertido no relatório.');
 return {inicio,fim};
}
function linha(codigo,descricao,quant,recebimento,dsv,excel,period,tipo){
 codigo=norm(codigo);descricao=norm(descricao);
 if(!/^\d{1,40}$/.test(codigo)||!descricao||descricao.length>500)fail('Código ou descrição inválida: '+codigo);
 const raw=norm(quant);
 const num=excel?(/^-?\d+(?:\.\d+)?$/.test(raw)?Number(raw):(/^-?\d+(?:,\d+)?$/.test(raw)?Number(raw.replace(',','.')):NaN)):(/^-?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,3})?$/.test(raw)?Number(raw.replace(/\./g,'').replace(',','.')):NaN);
 const dias=Number(dsv);
 if(!Number.isFinite(num)||Math.abs(num)>1e12||Math.abs(num*1000-Math.round(num*1000))>0.001||!/^\d+$/.test(norm(dsv))||!Number.isSafeInteger(dias)||dias<0||dias>100000)fail('Quantidade ou D.S.V. inválido no produto '+codigo);
 const dt=data(recebimento,excel);
 if(tipo==='recebidos'&&(!dt||dt<period.inicio||dt>period.fim))fail('Recebimento fora do período no produto '+codigo);
 return {codigo,descricao,quantidade:num,recebimento:dt,dsv:dias};
}
function finalizar(itens,p,tipo){
 if(!itens.length)fail('Nenhum produto identificado.');
 if(itens.length>10000)fail('Limite de 10.000 linhas por relatório.');
 const map=new Map();let repetidos=0;
 for(const i of itens){
  if(map.has(i.codigo)){
   if(JSON.stringify(map.get(i.codigo))!==JSON.stringify(i))fail('Produto '+i.codigo+' repetido com valores divergentes. Revise o relatório.');
   repetidos++;
  }else map.set(i.codigo,i);
 }
 const produtos=[...map.values()].sort((a,b)=>a.codigo.localeCompare(b.codigo));
 return {tipo,periodo_inicio:p.inicio,periodo_fim:p.fim,itens:produtos,linhas:itens.length,repetidos,hash_conteudo:sha(JSON.stringify({tipo,p,produtos}))};
}
function tituloValido(s,tipo){return tipo==='recebidos'?/^RECEBIDOS\b/.test(semAcento(s)):/\b(?:SEM VENDA|SEM VENDAS|SEM MOVIMENTACAO)\b/.test(semAcento(s));}
function cabecalho(s){return /^COD(?:IGO)?\s+DESCRICAO\s+(?:QUANT(?:IDADE)?|ESTOQUE)(?:\s+RECEBIMENTO)?\s+(?:D\.?S\.?V\.?|DIAS SEM VENDA)$/.test(semAcento(s));}
function parsePdf(text,tipo){
 const ls=String(text||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 const title=ls.find(s=>tituloValido(s,tipo));
 if(!title)fail('Título incompatível com o tipo selecionado.');
 const p=periodo(title,tipo),header=ls.find(cabecalho);
 if(!header)fail('Cabeçalho esperado: COD, DESCRIÇÃO, QUANT, RECEBIMENTO (quando aplicável), D.S.V.');
 const temData=semAcento(header).includes('RECEBIMENTO');
 if(tipo==='recebidos'&&!temData)fail('Coluna RECEBIMENTO obrigatória.');
 const itens=[];
 for(const s of ls){
  if(tituloValido(s,tipo)){const q=periodo(s,tipo);if(q.inicio!==p.inicio||q.fim!==p.fim)fail('Períodos diferentes no mesmo PDF.');continue;}
  if(cabecalho(s)||/^P[aá]gina\s+\d+(?:\s+de\s+\d+)?$/i.test(s))continue;
  const m=temData?s.match(/^(\d{1,40})\s+(.+?)\s+(-?[\d.,]+)\s+(\d{2}\/\d{2}\/\d{4})\s+(\d+)$/):s.match(/^(\d{1,40})\s+(.+?)\s+(-?[\d.,]+)\s+(\d+)$/);
  if(!m)fail('Linha do PDF não reconhecida: '+s.slice(0,110));
  itens.push(linha(m[1],m[2],m[3],temData?m[4]:null,temData?m[5]:m[4],false,p,tipo));
 }
 return finalizar(itens,p,tipo);
}
function parseXlsx(buffer,tipo){
 const rows=lerXlsx(buffer);
 const title=rows.find(r=>tituloValido(r.A,tipo));
 if(!title)fail('Título incompatível na primeira aba da planilha.');
 const p=periodo(title.A,tipo),header=rows.find(r=>cabecalho([r.A,r.B,r.C,r.D,r.E].filter(Boolean).join(' ')));
 if(!header)fail('Cabeçalho da primeira aba não reconhecido.');
 const temData=semAcento(header.D)==='RECEBIMENTO';
 if(tipo==='recebidos'&&!temData)fail('Coluna RECEBIMENTO obrigatória.');
 const itens=[];
 for(const r of rows.filter(r=>r.linha>header.linha)){
  if(![r.A,r.B,r.C,r.D,r.E].some(v=>norm(v)))continue;
  itens.push(linha(r.A,r.B,r.C,temData?r.D:null,temData?r.E:r.D,true,p,tipo));
 }
 return finalizar(itens,p,tipo);
}
async function preparar(file,tipo){
 if(!['recebidos','sem_venda'].includes(tipo))fail('Selecione o tipo de lista.');
 if(!file?.buffer?.length)fail('Selecione um PDF ou XLSX.');
 const b=file.buffer;let r;
 try{
  if(b.subarray(0,5).toString()==='%PDF-')r=parsePdf((await lerPdf(b)).text,tipo);
  else if(b.subarray(0,2).toString()==='PK')r=parseXlsx(b,tipo);
  else fail('Formato não reconhecido. Envie PDF ou XLSX.');
 }catch(e){if(e.status)throw e;fail('Não foi possível ler o relatório: '+String(e.message||e).slice(0,200));}
 return {...r,arquivo:String(file.originalname||'relatorio').slice(0,220),previa_hash:sha(Buffer.concat([Buffer.from(tipo+'\0'),b]))};
}
module.exports={preparar,parsePdf,parseXlsx,fail,data};
