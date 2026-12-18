'use strict';
// Parsers do layout MercoFlex 26.1100 dos três relatórios recebidos, sem OCR.
const dataIso=s=>{const m=String(s||'').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);return m?`${m[3]}-${m[2]}-${m[1]}`:null};
const dinheiro=s=>{const n=Number(String(s||'').replace(/\./g,'').replace(',','.'));return Number.isFinite(n)?Math.round(n*100)/100:null};
const chave=p=>p.codigo||p.ean;
function parse(text,tipo){
 if(!['alterados','entrando','saindo'].includes(tipo))throw Error('Tipo inválido.');
 const raw=String(text||'').replace(/\r/g,'');
 if(tipo==='alterados'&&!/Tabela de preço alterados/i.test(raw))throw Error('Este PDF não corresponde ao relatório de preços alterados.');
 if(tipo!=='alterados'&&!/Tabela de preço promoção/i.test(raw))throw Error('Este PDF não corresponde ao relatório de promoções.');
 if(tipo==='entrando'&&!/Entrando na promoção/i.test(raw))throw Error('O PDF não é de entrada em promoção.');
 if(tipo==='saindo'&&!/Saindo da promoção/i.test(raw))throw Error('O PDF não é de saída de promoção.');
 const lines=raw.split('\n');const out=[];let current=null;
 for(const line of lines){
  const s=line.trim();if(!s||/^MercoFlex|^Loja\s*=|^Loja:|^Código\s+Código barra|^Tabela de preço|^SUP MANAIRA|^Página\s+\d/i.test(s))continue;
  const head=s.match(/^(\d{2,15})\s+(\d{2,15})\s+(.+)$/);
  if(head){
   if(tipo==='alterados'){
    // Em PDF do MercoFlex, os campos posteriores ao produto são: 001 PREÇO DATA HORA USUÁRIO.
    const m=head[3].match(/^(.+?)\s+0*01\s+(\d[\d.,]*)\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2}:\d{2})\s+(.+)$/);
    if(m){current={codigo:head[1],ean:head[2],descricao:m[1].trim(),preco_terminal:dinheiro(m[2]),data_evento:dataIso(m[3]),hora:m[4],usuario:m[5].trim()};out.push(current);continue;}
   }else{
    const m=head[3].match(/^(.+?)\s+(\d{1,6},\d{3})\s+(\d{1,6},\d{3})\s+(\d{1,6},\d{3})\s+(\d{1,6},\d{3})\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})$/);
    if(m){current={codigo:head[1],ean:head[2],descricao:m[1].trim(),preco_venda:dinheiro(m[2]),preco_terminal:dinheiro(m[3]),preco_promocao_venda:dinheiro(m[4]),preco_promocao_terminal:dinheiro(m[5]),inicio_promocao:dataIso(m[6]),fim_promocao:dataIso(m[7])};out.push(current);continue;}
   }
  }
  // PDF possui descrições e nomes de usuários quebrados na linha seguinte.
  if(current&&s.length<75&&!/^(\d{2}\/\d{2}\/\d{4}|Loja:|\d{2}:\d{2}:\d{2})$/.test(s)&&!/^\d{2,15}\s+\d{2,15}/.test(s)&&!/^Página/.test(s)){
   if(tipo==='alterados'&&/^[A-Z]{1,5}$/.test(s)&&current.usuario)current.usuario+=s;
   else if(!/^(Loja|Código|Referência|Preço|Terminal|Data|Usuário)/i.test(s))current.descricao+=' '+s;
  }
 }
 if(!out.length)throw Error('Nenhum produto foi reconhecido neste PDF. Confira o layout do relatório.');
 if(tipo==='alterados'){
  // Duplicações de linha e alterações sucessivas: vale o último timestamp do dia.
  // A impressão pode repetir a mesma linha. Manter somente eventos distintos,
  // preservando toda a sequência cronológica de preços (e o último preço válido).
  const grupos=new Map();
  for(const v of out){
   const key=chave(v);
   if(!grupos.has(key))grupos.set(key,[]);
   const items=grupos.get(key);
   if(!items.some(e=>e.data_evento===v.data_evento&&e.hora===v.hora&&e.preco_terminal===v.preco_terminal))items.push(v);
  }
  const final=[];
  for(const eventos of grupos.values()){
   eventos.sort((a,b)=>`${a.data_evento}T${a.hora}`.localeCompare(`${b.data_evento}T${b.hora}`));
   const ultimo=eventos[eventos.length-1];
   final.push({...ultimo,historico_precos:eventos.map(e=>({preco:e.preco_terminal,data:e.data_evento,hora:e.hora,usuario:e.usuario||''}))});
  }
  return final.sort((a,b)=>a.descricao.localeCompare(b.descricao,'pt-BR'));
 }
 const map=new Map();out.forEach(v=>map.set(chave(v),v));return [...map.values()].sort((a,b)=>a.descricao.localeCompare(b.descricao,'pt-BR'));
}
module.exports={parse,dataIso,dinheiro};
