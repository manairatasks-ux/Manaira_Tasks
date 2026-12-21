'use strict';
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const VERSAO='5.6.205';
let leitorPromise;
// Usar a mesma versão de PDF.js validada com PDFs reais, independentemente
// da biblioteca pdf-parse antiga utilizada por outros módulos.
async function carregarLeitor(){
 if(!leitorPromise){
  leitorPromise=(async()=>{
   let pdfjs;
   try{
    pdfjs=await import(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href);
   }catch(err){
    console.error('[Conferência Diária] Falha ao carregar PDF.js:',err.message);
    throw Error('Leitor de PDF indisponível. Execute npm install e utilize Node.js 22.13 ou superior (recomendado: Node.js 24).');
   }
   if(pdfjs.version!==VERSAO)throw Error('Versão do leitor de PDF diferente da homologada. Execute npm install novamente.');
   return pdfjs;
  })().catch(err=>{leitorPromise=null;throw err;});
 }
 return leitorPromise;
}
// MercoFlex emite estes PDFs em A4 retrato com TODOS os textos girados 90 graus.
// Agrupar apenas pelo Y (como PDFs comuns) une produtos diferentes na mesma linha.
// Aqui detectamos a orientação pelo vetor da fonte, reconstruindo linhas pelo eixo
// correto, mantendo códigos, descrição, preços, datas e usuário na ordem da tabela.
async function renderPage(page){
 const content=await page.getTextContent({normalizeWhitespace:false,disableCombineTextItems:false});
 const items=content.items.filter(i=>typeof i.str==='string'&&i.str.trim());
 const rotated=items.filter(i=>Math.abs(i.transform?.[1]||0)>Math.abs(i.transform?.[0]||0)).length>items.length/2;
 const rows=[];
 for(const item of items){
   const x=item.transform[4],y=item.transform[5];
   // Girado: a linha é identificada por X, o conteúdo percorre Y em ordem inversa.
   const rowPosition=rotated?x:y;
   let row=rows.find(r=>Math.abs(r.pos-rowPosition)<2.2);
   if(!row){row={pos:rowPosition,items:[]};rows.push(row)}
   row.items.push({x,y,width:item.width||0,text:item.str});
 }
 rows.sort((a,b)=>rotated?a.pos-b.pos:b.pos-a.pos);
 return rows.map(row=>{
   const ordered=row.items.sort((a,b)=>rotated?a.y-b.y:a.x-b.x);
   let output='',end=null;
   for(const t of ordered){
     const start=rotated?t.y:t.x;
     const gap=end===null?0:start-end;
     if(end!==null)output+=gap>2?' '.repeat(Math.min(34,Math.max(1,Math.round(gap/2.5)))):' ';
     output+=t.text.trim();end=start+t.width;
   }
   return output.trim();
 }).join('\n');
}


// PDF.js exige a barra "/" no final, inclusive no Windows. O caminho
// continuará sendo um caminho de arquivo local (não file://), pois o
// carregador de fontes/CMaps do Node utiliza fs.readFile.
function diretorioPdf(base,pasta,caminhos=path){
 const dir=caminhos.join(base,pasta);
 return dir.split(caminhos.sep).join('/')+'/';
}
function opcoesPdf(buffer,base=path.dirname(require.resolve('pdfjs-dist/package.json')),caminhos=path){
 return {
  data:Uint8Array.from(buffer),verbosity:0,isEvalSupported:false,
  disableFontFace:true,useSystemFonts:false,useWorkerFetch:false,
  cMapUrl:diretorioPdf(base,'cmaps',caminhos),cMapPacked:true,
  standardFontDataUrl:diretorioPdf(base,'standard_fonts',caminhos),
  wasmUrl:diretorioPdf(base,'wasm',caminhos)
 };
}
async function lerPdf(buffer,recursos={}){
 const pdfjs=await carregarLeitor();
 const opcoes=opcoesPdf(buffer,recursos.base,recursos.caminhos);
 const task=pdfjs.getDocument(opcoes);
 try{
  const doc=await task.promise;
  const paginas=[];
  for(let i=1;i<=doc.numPages;i++)paginas.push(await renderPage(await doc.getPage(i)));
  return {text:paginas.join('\n'),paginas:doc.numPages,versao:pdfjs.version};
 }finally{
  await task.destroy();
 }
}
module.exports={lerPdf,renderPage,opcoesPdf,diretorioPdf};
