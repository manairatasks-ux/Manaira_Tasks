'use strict';
/** Relatorio detalhado de uso interno por setor (somente leitura). */
const PDFDocument = require('pdfkit');

const br = v => Number(v || 0).toLocaleString('pt-BR', {maximumFractionDigits: 3});
const dataBr = d => String(d||'').slice(0,10).split('-').reverse().join('/');
const nomeArquivo = v => String(v||'geral').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,65);
const tipo = v => String(v||'').trim() || 'Sem setor';

function agrupar(rows) {
 const setores = new Map();
 for (const r of rows) {
  const setor = tipo(r.setor);
  if (!setores.has(setor)) setores.set(setor, {nome:setor, retiradas:new Map(), produtos:new Map(), linhas:0});
  const s = setores.get(setor);
  if (!s.retiradas.has(String(r.retirada_id))) s.retiradas.set(String(r.retirada_id), {id:r.retirada_id,data:r.data,colaborador:r.colaborador,observacao:r.observacao||'',itens:[]});
  const item = {codigo:r.codigo_barras||'',descricao:r.descricao||'',quantidade:Number(r.quantidade),unidade:r.unidade||'UN'};
  s.retiradas.get(String(r.retirada_id)).itens.push(item);
  s.linhas++;
  // Nunca somar quantidades de unidades diferentes; sem codigo agrupar pela descricao + unidade.
  const chave = item.codigo ? `C:${item.codigo}:${item.unidade}` : `S:${item.descricao.toLocaleLowerCase('pt-BR')}:${item.unidade}`;
  if (!s.produtos.has(chave)) s.produtos.set(chave, {...item,quantidade:0,ocorrencias:0});
  const p=s.produtos.get(chave);p.quantidade=Math.round((p.quantidade+item.quantidade)*1000)/1000;p.ocorrencias++;
 }
 return [...setores.values()].sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));
}

function downloadCsv(res, rows, mes, setor) {
 const header=['Setor','Retirada','Data','Colaborador','Codigo de barras','Descricao','Unidade','Quantidade','Observacao'];
 const line = cells => cells.map(value=>{
  let t=String(value??'');if(/^[\s]*[=+@\-]/.test(t)) t="'"+t;
  return '"'+t.replace(/"/g,'""')+'"';
 }).join(';');
 const csv='\uFEFF'+[line(header),...rows.map(r=>line([r.setor,r.retirada_id,dataBr(r.data),r.colaborador,r.codigo_barras,r.descricao,r.unidade,r.quantidade,r.observacao]))].join('\r\n')+'\r\n';
 res.set('Content-Type','text/csv; charset=utf-8');
 res.set('Content-Disposition',`attachment; filename="uso_interno_por_setor_${mes}_${nomeArquivo(setor)}.csv"`);
 res.set('Cache-Control','no-store');res.send(csv);
}
function downloadPdf(res, rows, mes, setor) {
 const secoes=agrupar(rows);
 const doc=new PDFDocument({size:'A4',margin:38,bufferPages:true,info:{Title:`Uso Interno por setor - ${mes}`,Author:'Manaira Board'}});
 const L=38, W=519, LIM=775;
 const azul='#153D64',cinza='#516578',claro='#EAF1F8';
 res.set('Content-Type','application/pdf');
 res.set('Content-Disposition',`attachment; filename="uso_interno_por_setor_${mes}_${nomeArquivo(setor)}.pdf"`);
 res.set('Cache-Control','no-store');doc.pipe(res);
 function espaço(h=20){if(doc.y+h>LIM)doc.addPage();}
 function faixa(t){espaço(35);const y=doc.y;doc.rect(L,y,W,28).fill(azul);doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(11).text(t,L+9,y+8,{width:W-18});doc.y=y+37;}
 function titulo(t){espaço(35);doc.fillColor(azul).font('Helvetica-Bold').fontSize(10).text(t,L,doc.y);doc.moveDown(.4);}
 function linha(cells,widths){const y=doc.y;const heights=cells.map((v,i)=>doc.heightOfString(String(v??''),{width:widths[i]-10,fontSize:8}));const h=Math.max(19,...heights.map(v=>v+8));espaço(h+3);const yy=doc.y;doc.rect(L,yy,W,h).fill(doc._linhaAlternada? '#F7FAFD':'#FFFFFF');doc._linhaAlternada=!doc._linhaAlternada;let x=L;cells.forEach((v,i)=>{doc.fillColor('#263B50').font('Helvetica').fontSize(8).text(String(v??''),x+5,yy+4,{width:widths[i]-10});x+=widths[i]});doc.y=yy+h;doc.moveTo(L,doc.y).lineTo(L+W,doc.y).strokeColor('#DEE6EF').lineWidth(.4).stroke();doc.y+=2;}
 function cab(cols,widths){espaço(24);const y=doc.y;doc.rect(L,y,W,21).fill(claro);let x=L;cols.forEach((v,i)=>{doc.fillColor(azul).font('Helvetica-Bold').fontSize(8).text(v,x+5,y+6,{width:widths[i]-10});x+=widths[i]});doc.y=y+24;}
 doc.rect(0,0,595,112).fill(azul);
 doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(18).text('MANAÍRA  |  USO INTERNO',L,35);
 doc.font('Helvetica').fontSize(12).text('Relatório detalhado por setor',L,66);
 doc.y=130;
 doc.fillColor(cinza).font('Helvetica').fontSize(10).text(`Competência: ${mes.slice(5,7)}/${mes.slice(0,4)}    Filtro: ${setor||'Todos os setores'}`);
 const totalRetiradas=secoes.reduce((n,s)=>n+s.retiradas.size,0);
 doc.moveDown(.5).fillColor(azul).font('Helvetica-Bold').fontSize(10).text(`Setores: ${secoes.length}    Retiradas: ${totalRetiradas}    Linhas de produtos: ${rows.length}`);
 doc.moveDown(1).fillColor(cinza).font('Helvetica').fontSize(9).text('Somente retiradas ativas. Quantidades por produto/unidade; não representam valores financeiros ou baixas automáticas no GZ.');doc.moveDown(.8);
 if (!secoes.length){doc.fontSize(11).text('Nenhuma retirada ativa encontrada para o período selecionado.');}
 for(const s of secoes){
  faixa(`${s.nome}  |  ${s.retiradas.size} retirada(s)  |  ${s.linhas} linha(s) de produto`);
  titulo('CONSUMO CONSOLIDADO DO SETOR');
  const w=[112,246,65,96];cab(['Código','Produto','Unid.','Qtd. total'],w);
  const produtos=[...s.produtos.values()].sort((a,b)=>a.descricao.localeCompare(b.descricao,'pt-BR'));
  for(const p of produtos)linha([p.codigo||'SEM CÓDIGO',p.descricao,p.unidade,br(p.quantidade)],w);
  doc.moveDown(.8);titulo('DETALHAMENTO DAS RETIRADAS');
  for(const r of s.retiradas.values()){
   espaço(44);
   const y=doc.y;doc.rect(L,y,W,23).fill(claro);
   doc.fillColor(azul).font('Helvetica-Bold').fontSize(9).text(`#${r.id}  •  ${dataBr(r.data)}  •  ${r.colaborador}`,L+7,y+7,{width:W-14});doc.y=y+29;
   for(const i of r.itens){espaço(28);doc.fillColor('#2B4054').font('Helvetica').fontSize(8.5).text(`${i.codigo||'Sem código'}  |  ${i.descricao}  |  ${br(i.quantidade)} ${i.unidade}`,L+10,doc.y,{width:W-18});doc.moveDown(.5);}
   if(r.observacao){espaço(22);doc.fillColor(cinza).font('Helvetica-Oblique').fontSize(8).text(`Obs.: ${r.observacao}`,L+10,doc.y,{width:W-18});doc.moveDown(.5);}
   doc.moveDown(.4);
  }
  doc.moveDown(1.1);
 }
 const pages=doc.bufferedPageRange();
 for(let n=0;n<pages.count;n++){
  doc.switchToPage(n);
  doc.font('Helvetica').fontSize(8).fillColor(cinza).text(`Manaíra Board • ${mes} • Gerado em ${new Date().toLocaleString('pt-BR',{timeZone:'America/Fortaleza'})}`,L,804,{width:400,lineBreak:false});
  doc.text(`Página ${n+1}/${pages.count}`,475,804,{width:82,align:'right',lineBreak:false});
 }
 doc.end();
}
module.exports={agrupar,downloadCsv,downloadPdf};
