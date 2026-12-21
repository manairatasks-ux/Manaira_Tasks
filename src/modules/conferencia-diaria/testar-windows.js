'use strict';
// Valida a regressão do separador do Windows usando a mesma versão do PDF.js,
// serviço de produção e preparação de relatório, sem banco de dados.
// Em Linux simula o caminho C:/... com uma pasta temporária e os recursos reais.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {lerPdf,opcoesPdf}=require('./pdf.service');
const {prepararRelatorio,importarRelatorio}=require('./relatorios.service');
async function testarGravacao(rel){
 // Transação com banco simulado: confirma os mesmos dados da prévia,
 // incluindo preços, código/EAN, data válida e quantidade.
 const comandos=[];
 const pool={async connect(){return {async query(sql,params=[]){
  comandos.push({sql,params});
  if(sql.startsWith('SELECT * FROM cd_lotes'))return {rows:[],rowCount:0};
  if(sql.startsWith('INSERT INTO cd_lotes'))return {rows:[{id:123}],rowCount:1};
  return {rows:[],rowCount:1};
 },release(){}}}};
 const r=await importarRelatorio(pool,rel,1,{previa_hash:rel.hash});
 assert.equal(r.itens,rel.itens.length);
 assert.deepEqual(comandos.find(x=>x.sql.startsWith('INSERT INTO cd_lotes')).params.slice(0,2),[rel.data,rel.tipo]);
 const inserts=comandos.filter(x=>x.sql.startsWith('INSERT INTO cd_itens'));
 assert.equal(inserts.length,rel.itens.length);
 for(const [i,cmd] of inserts.entries()){
  const item=rel.itens[i];
  assert.deepEqual(cmd.params.slice(0,7),[123,item.codigo,item.ean,item.descricao,item.preco_referencia,item.preco_normal_terminal,item.preco_promocional_terminal]);
 }
 assert.equal(comandos.at(-1).sql,'COMMIT');
}
(async()=>{
 const arquivos=process.argv.slice(2).map(a=>({originalname:path.basename(a),buffer:fs.readFileSync(a)}));
 if(!arquivos.length)throw Error('Informe pelo menos um PDF após --.');
 const base=path.dirname(require.resolve('pdfjs-dist/package.json'));
 const baseWin=String.raw`C:\Users\super\Desktop\Manaira Board\ada\Manaira_Board_V74_110_Correcao_Windows\node_modules\pdfjs-dist`;
 const pdfjs=await import(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href);
 const errado=path.win32.join(baseWin,'cmaps')+path.win32.sep;
 assert.throws(()=>pdfjs.getDocument({data:Uint8Array.from(arquivos[0].buffer),cMapUrl:errado}),/Invalid factory url.*must include trailing slash/);
 console.log('OK: reproduzido erro da V74.109 com caminho Windows.');
 const op=opcoesPdf(arquivos[0].buffer,baseWin,path.win32);
 for(const [key,pasta] of [['cMapUrl','cmaps'],['standardFontDataUrl','standard_fonts'],['wasmUrl','wasm']]){
  assert.equal(op[key],baseWin.replace(/\\/g,'/')+'/'+pasta+'/');
  assert.ok(op[key].endsWith('/')&&!op[key].includes('\\'));
 }
 // Também verifica compartilhamentos UNC, espaços e caracteres acentuados.
 const unc=String.raw`\\servidor\Pasta de preços\node_modules\pdfjs-dist`;
 assert.equal(opcoesPdf(arquivos[0].buffer,unc,path.win32).cMapUrl,'//servidor/Pasta de preços/node_modules/pdfjs-dist/cmaps/');
 console.log('OK: normalização de Windows, Linux, espaços, acentos e UNC.');
 const normais=await Promise.all(arquivos.map(f=>prepararRelatorio(f,'',lerPdf)));
 if(process.platform==='win32'){
  for(const [i,r] of normais.entries()){await testarGravacao(r);console.log('OK Windows nativo:',arquivos[i].originalname,r.data,r.itens.length,'produtos; gravação simulada OK');}
  return;
 }
 const cwd=process.cwd(),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'cd-win-'));
 try{
  process.chdir(tmp);
  const baseSimulado=baseWin.replace(/\\/g,'/');
  fs.mkdirSync(path.posix.dirname(baseSimulado),{recursive:true});
  fs.symlinkSync(base,baseSimulado,'dir');
  for(const dir of [op.cMapUrl,op.standardFontDataUrl,op.wasmUrl])assert.ok(fs.statSync(dir).isDirectory());
  // Releitura pelo serviço real, utilizando os caminhos Windows normalizados.
  for(const [i,f] of arquivos.entries()){
   const sim=await prepararRelatorio(f,'',buffer=>lerPdf(buffer,{base:baseWin,caminhos:path.win32}));
   assert.deepEqual(sim,normais[i]);
   await testarGravacao(sim);
   console.log('OK Windows simulado:',f.originalname,sim.tipo,sim.data,sim.itens.length,'produtos; gravação simulada OK');
  }
 }finally{
  process.chdir(cwd);fs.rmSync(tmp,{recursive:true,force:true});
 }
})().catch(e=>{console.error(e);process.exitCode=1});
