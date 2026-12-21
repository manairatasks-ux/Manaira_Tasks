'use strict';
// Parsers do layout MercoFlex 26.1100 dos três relatórios recebidos, sem OCR.
const dataIso=s=>{const m=String(s||'').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);return m?`${m[3]}-${m[2]}-${m[1]}`:null};
const dinheiro=s=>{const raw=String(s??'').trim();if(!raw)return null;const n=Number(raw.replace(/\./g,'').replace(',','.'));return Number.isFinite(n)&&n>=0?Math.round(n*1000)/1000:null};
const chave=p=>p.codigo||p.ean;
// Normaliza somente para identificar cabeçalhos e filtros, sem modificar os produtos.
const normalizarCabecalho=text=>String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\u00a0/g,' ').replace(/([<>])\s*=/g,'$1=');
const filtros={alterados:'periodo',entrando:'entrando\\s+(?:na|em)\\s+promocao',saindo:'saindo\\s+(?:da|de)\\s+promocao'};
function detectarTipoRelatorio(text){
 const normalizado=normalizarCabecalho(text);
 const tituloAlterados=/\btabela\s+de\s+preco\s+alterados\b/.test(normalizado);
 const tituloPromocao=/\btabela\s+de\s+preco\s+promocao\b/.test(normalizado);
 const temFiltro=tipo=>new RegExp('\\b'+filtros[tipo]+'\\s*(?:>=|<=|≥|≤|=)\\s*\\d{2}\\s*/','i').test(normalizado);
 const entrando=temFiltro('entrando'),saindo=temFiltro('saindo');
 if(tituloAlterados&&tituloPromocao||entrando&&saindo||tituloAlterados&&(entrando||saindo))
  throw Error('O PDF contém tipos de relatório diferentes. Envie um relatório MercoFlex por vez.');
 if(tituloAlterados)return 'alterados';
 if(tituloPromocao){
  if(entrando)return 'entrando';
  if(saindo)return 'saindo';
  throw Error('Não foi possível identificar se o relatório é de entrada ou saída de promoção. Confira o filtro no PDF.');
 }
 throw Error('Tipo de relatório não reconhecido. Envie um PDF MercoFlex de preços alterados, entrada ou saída de promoção.');
}
// A data válida da conferência é a dos filtros da emissão, nunca a data
// impressa no canto superior do PDF (que registra somente quando foi gerado).
function dataRelatorio(text,tipo){
 const filtro=filtros[tipo];
 if(!filtro)throw Error('Tipo de relatório inválido.');
 const normalizado=normalizarCabecalho(text);
 const regex=new RegExp('\\b'+filtro+'\\s*(>=|<=|≥|≤|=)\\s*(\\d{2}\\s*\\/\\s*\\d{2}\\s*\\/\\s*\\d{4})(?!\\d)','g');
 const limites={inicio:new Set(),fim:new Set(),exatos:new Set()};
 for(const m of normalizado.matchAll(regex)){
  const d=dataIso(m[2].replace(/\s/g,''));
  const dt=d?new Date(d+'T12:00:00Z'):null;
  if(!dt||!Number.isFinite(dt.getTime())||dt.toISOString().slice(0,10)!==d)
   throw Error('O filtro do relatório contém uma data inválida.');
  if(m[1]==='>='||m[1]==='≥')limites.inicio.add(d);
  else if(m[1]==='<='||m[1]==='≤')limites.fim.add(d);
  else limites.exatos.add(d);
 }
 // A conferência é diária; não misturar vários dias no mesmo lote.
 if(limites.inicio.size||limites.fim.size){
  if(!limites.inicio.size||!limites.fim.size)
   throw Error('Não foi possível identificar as duas datas do filtro do relatório. Gere o PDF com início e término no mesmo dia.');
  const datas=new Set([...limites.inicio,...limites.fim,...limites.exatos]);
  if(datas.size!==1)
   throw Error('O filtro do relatório abrange datas diferentes. Gere um PDF para cada dia de conferência.');
  return [...datas][0];
 }
 if(limites.exatos.size===1)return [...limites.exatos][0];
 if(limites.exatos.size>1)throw Error('O filtro do relatório contém datas diferentes. Gere um PDF para cada dia de conferência.');
 throw Error('Não foi possível identificar a data válida no filtro do relatório. Confira se o PDF contém o período selecionado.');
}

// MercoFlex pode usar duas ou três casas decimais e separador brasileiro de milhar.
const valorBR='(?:\\d{1,3}(?:\\.\\d{3})+|\\d{1,9}),\\d{2,3}';
const dataBR='\\d{2}/\\d{2}/\\d{4}';
const linhaAlterada=new RegExp('^(.+?)\\s+0*01\\s+('+valorBR+')\\s+('+dataBR+')\\s+(\\d{2}:\\d{2}:\\d{2})\\s+(.+)$');
const linhaPromocao=new RegExp('^(.+?)\\s+('+valorBR+')\\s+('+valorBR+')\\s+('+valorBR+')\\s+('+valorBR+')\\s+('+dataBR+')\\s+('+dataBR+')$');
const normalizeDesc=str=>String(str||'').trim().replace(/\s+/g,' ');
// A coluna Embalagem é separada da descrição por um vão do próprio PDF.
// Limitar a remoção a abreviações explícitas observadas no layout, sem retirar
// sufixos da descrição quando eles não ocupam uma coluna separada.
const embalagens=new Set(['PL','P','PLO','VD','LT','EB','PLAST','PLASTICO','POTE','GARRAFA','CX','CAIXA','UN','UND','KG','PC','PCT','SC','FD','PET']);
function descricaoPromocao(texto){
 const m=String(texto).trim().match(/^(.+?)\s{2,}([A-Z0-9]{1,12})$/);
 return normalizeDesc(m&&embalagens.has(m[2])?m[1]:texto);
}
function dataValida(s){
 const d=dataIso(s);
 if(!d)return null;
 const dt=new Date(d+'T12:00:00Z');
 return Number.isFinite(dt.getTime())&&dt.toISOString().slice(0,10)===d?d:null;
}
function erroLinha(codigo,mensagem){
 throw Error(`Produto ${codigo}: ${mensagem}. Nenhum item foi importado; confira o PDF.`);
}
function analisarRelatorio(text,tipo,dia=dataRelatorio(text,tipo)){
 if(!['alterados','entrando','saindo'].includes(tipo))throw Error('Tipo inválido.');
 const raw=String(text||'').replace(/\r/g,'');
 if(detectarTipoRelatorio(raw)!==tipo)throw Error('O tipo do relatório não corresponde ao conteúdo do PDF.');
 const lines=raw.split('\n'),out=[];
 let current=null;
 for(const line of lines){
  const s=line.trim();
  if(!s||/^MercoFlex|^Loja\s*=|^Loja:|^Código\s+Código barra|^Tabela de preço|^SUP MANAIRA|^Página\s+\d/i.test(s))continue;
  // Códigos internos de balança podem ter somente um algarismo.
  const head=s.match(/^(\d{1,15})\s+(\d{1,15})\s+(.+)$/);
  if(head){
   const codigo=head[1],ean=head[2];
   if(tipo==='alterados'){
    const m=head[3].match(linhaAlterada);
    if(!m)erroLinha(codigo,'não foi possível ler o preço de terminal, a data ou a hora da alteração');
    const preco=dinheiro(m[2]),dataEvento=dataValida(m[3]);
    if(preco===null||dataEvento!==dia||!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(m[4]))erroLinha(codigo,'valor ou data/hora de alteração incompatível com o filtro');
    current={codigo,ean,descricao:normalizeDesc(m[1]),preco_terminal:preco,data_evento:dataEvento,hora:m[4],usuario:m[5].trim()};
   }else{
    const m=head[3].match(linhaPromocao);
    if(!m)erroLinha(codigo,'não foi possível ler os quatro preços e as datas da promoção');
    const valores=m.slice(2,6).map(dinheiro),inicio=dataValida(m[6]),fim=dataValida(m[7]);
    if(valores.some(v=>v===null)||!inicio||!fim||inicio>fim||(tipo==='entrando'?inicio:fim)!==dia)
     erroLinha(codigo,'valores ou vigência da promoção incompatíveis com o filtro');
    current={codigo,ean,descricao:descricaoPromocao(m[1]),preco_venda:valores[0],preco_terminal:valores[1],preco_promocao_venda:valores[2],preco_promocao_terminal:valores[3],inicio_promocao:inicio,fim_promocao:fim};
   }
   if(!current.descricao)erroLinha(codigo,'descrição do produto vazia');
   out.push(current);
   continue;
  }
  // Uma linha que inicia com os dois códigos não pode ser ignorada silenciosamente.
  if(/^\d{1,15}\s+\d{1,15}\s*$/.test(s))erroLinha(s.split(/\s+/)[0],'linha de produto incompleta');
  // PDF possui descrições e nomes de usuários quebrados na linha seguinte.
  if(current&&s.length<75&&!/^(\d{2}\/\d{2}\/\d{4}|Loja:|\d{2}:\d{2}:\d{2})$/.test(s)&&!/^Página/.test(s)){
   if(tipo==='alterados'&&/^[A-Z]{1,5}$/.test(s)&&current.usuario)current.usuario+=s;
   else if(!/^(Loja|Código|Referência|Preço|Terminal|Data|Usuário)/i.test(s))current.descricao=normalizeDesc(current.descricao+' '+s);
  }
 }
 if(!out.length)throw Error('Nenhum produto foi reconhecido neste PDF. Confira o layout do relatório.');
 let itens,registrosUnicos;
 if(tipo==='alterados'){
  // Duplicatas de impressão não contam como alterações distintas. Se há mais
  // de um horário, o último preço é a referência e todos os eventos ficam no histórico.
  const grupos=new Map();
  for(const v of out){
   const key=chave(v);
   if(!grupos.has(key))grupos.set(key,[]);
   const eventos=grupos.get(key),mesmoHorario=eventos.find(e=>e.data_evento===v.data_evento&&e.hora===v.hora);
   if(mesmoHorario&&mesmoHorario.preco_terminal!==v.preco_terminal)erroLinha(v.codigo,'preços diferentes na mesma data e hora de alteração');
   if(!mesmoHorario)eventos.push(v);
  }
  registrosUnicos=0;
  itens=[];
  for(const eventos of grupos.values()){
   eventos.sort((a,b)=>`${a.data_evento}T${a.hora}`.localeCompare(`${b.data_evento}T${b.hora}`));
   registrosUnicos+=eventos.length;
   const ultimo=eventos[eventos.length-1];
   itens.push({...ultimo,historico_precos:eventos.map(e=>({preco:e.preco_terminal,data:e.data_evento,hora:e.hora,usuario:e.usuario||''}))});
  }
 }else{
  const map=new Map(),campos=['preco_venda','preco_terminal','preco_promocao_venda','preco_promocao_terminal','inicio_promocao','fim_promocao'];
  for(const v of out){
   const key=chave(v),anterior=map.get(key);
   if(anterior&&campos.some(k=>anterior[k]!==v[k]))erroLinha(v.codigo,'produto repetido com preços ou vigências diferentes');
   if(!anterior)map.set(key,v);
  }
  itens=[...map.values()];
  registrosUnicos=itens.length;
 }
 itens.sort((a,b)=>a.descricao.localeCompare(b.descricao,'pt-BR'));
 return {itens,estatisticas:{linhas_pdf:out.length,produtos:itens.length,registros_unicos:registrosUnicos,duplicatas:out.length-registrosUnicos,produtos_multiplas_alteracoes:tipo==='alterados'?itens.filter(v=>v.historico_precos.length>1).length:0}};
}
function parse(text,tipo){return analisarRelatorio(text,tipo).itens;}
module.exports={parse,dataIso,dinheiro,dataRelatorio,detectarTipoRelatorio,analisarRelatorio};
