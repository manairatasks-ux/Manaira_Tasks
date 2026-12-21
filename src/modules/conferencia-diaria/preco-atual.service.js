'use strict';
// Consulta pontual de preços da GZ. Não escreve no banco nem modifica referências importadas.
const gz = require('../produtos-gz/produtos-gz.service');
const TIME_ZONE = 'America/Fortaleza';
const hojeLocal = () => {
  const partes=new Intl.DateTimeFormat('en-CA',{timeZone:TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const campos=Object.fromEntries(partes.map(p=>[p.type,p.value]));
  return `${campos.year}-${campos.month}-${campos.day}`;
};
function numero(v) {
  if(v===null || v===undefined || v==='')return null;
  let raw=String(v).replace(/R\$/gi,'').replace(/\s/g,'');
  if(!raw)return null;
  // PostgreSQL devolve NUMERIC como '4.990' (decimal), não '4990'.
  // Na notação brasileira, vírgula indica os decimais e pontos separam milhares.
  if(raw.includes(','))raw=raw.replace(/\./g,'').replace(',', '.');
  else if(/^\d{1,3}(?:\.\d{3}){2,}$/.test(raw))raw=raw.replace(/\./g,'');
  const n=Number(raw);return Number.isFinite(n)&&n>=0?n:null;
}
function data(v){
  if(!v)return null;
  const str=String(v).trim().slice(0,10);
  if(/^\d{4}-\d{2}-\d{2}$/.test(str))return str;
  if(/^\d{2}\/\d{2}\/\d{4}$/.test(str))return `${str.slice(6)}-${str.slice(3,5)}-${str.slice(0,2)}`;
  return null;
}
const normalizarId=v=>String(v??'').trim().replace(/^0+(?=\d)/,'');
function produtoCorrespondente(lista,codigo,ean){
  const interno=normalizarId(codigo),barras=normalizarId(ean);
  const camposInternos=p=>['codigo','codigoInterno','codigoProduto'].map(k=>normalizarId(p?.[k])).filter(Boolean);
  const camposEan=p=>['codigoBarras','codigoEan','ean','ean13'].map(k=>normalizarId(p?.[k])).filter(Boolean);
  const produtos=Array.isArray(lista)?lista:[];
  // O código interno do relatório é o identificador principal. Não aceitar
  // outro produto por coincidência entre códigos de tipos diferentes.
  if(interno){
    const exato=produtos.find(p=>camposInternos(p).includes(interno));
    if(exato)return exato;
  }
  return (barras&&produtos.find(p=>camposEan(p).includes(barras)&&(!interno||camposInternos(p).length===0)))||null;
}
function precoEfetivo(p,hoje=hojeLocal()){
  // Utilizar preço de terminal explícito, quando fornecido pela Ponte; fallback ao preçoVenda atual.
  const normal=numero(p.precoTerminal)??numero(p.precoVendaTerminal)??numero(p.precoVenda);
  const especial=numero(p.precoEspecial),promocao=numero(p.precoPromocao);
  const oferta=especial!==null&&especial>0?especial:promocao!==null&&promocao>0?promocao:null;
  const inicio=data(p.dataInicioPromocao),fim=data(p.dataTerminoPromocao);
  const ativa=oferta!==null&&inicio!==null&&fim!==null&&hoje>=inicio&&hoje<=fim;
  return {preco:ativa?oferta:normal,normal,oferta,em_promocao:ativa,inicio_promocao:inicio,fim_promocao:fim};
}
async function consultarItem(item,hoje=hojeLocal()){
  const base={id:Number(item.id),codigo:String(item.codigo||''),consultado_em:new Date().toISOString()};
  try{
    const codigo=String(item.codigo||'').trim(),ean=String(item.ean||'').trim();
    let p=null,erroConsulta=null;
    if(ean){
      try{const res=await gz.consultarProduto({codigoBarras:ean});p=produtoCorrespondente(res.produtos,codigo,ean);}
      catch(e){erroConsulta=e;}
    }
    if(!p&&codigo){
      try{const res=await gz.consultarProduto({codigoInterno:codigo});p=produtoCorrespondente(res.produtos,codigo,ean);}
      catch(e){erroConsulta=e;}
    }
    if(!p&&erroConsulta)throw erroConsulta;
    if(!p)return {...base,situacao:'indisponivel',motivo:'Produto não encontrado na consulta atual da GZ.'};
    const info=precoEfetivo(p,hoje);
    if(info.preco===null)return {...base,situacao:'indisponivel',motivo:'A GZ não informou um preço de terminal válido.'};
    const esperado=numero(item.preco_referencia);
    if(esperado===null)return {...base,situacao:'indisponivel',motivo:'O relatório não contém preço de referência válido.'};
    return {...base,...info,preco_atual:info.preco,preco_referencia:esperado,situacao:Math.round(info.preco*1000)===Math.round(esperado*1000)?'atualizado':'desatualizado'};
  }catch(err){return {...base,situacao:'indisponivel',motivo:String(err.message||'Erro ao consultar a GZ.').slice(0,180)};}
}
async function consultarLote(items,{consultar=consultarItem,concorrencia=3}={}){
 const saida=new Array(items.length);let cursor=0;
 async function worker(){while(cursor<items.length){const i=cursor++;saida[i]=await consultar(items[i]);}}
 await Promise.all(Array.from({length:Math.min(concorrencia,items.length)},()=>worker()));
 return saida;
}
module.exports={numero,data,produtoCorrespondente,precoEfetivo,consultarItem,consultarLote};
