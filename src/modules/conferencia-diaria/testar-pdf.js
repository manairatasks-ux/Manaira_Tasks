'use strict';
// Executa a mesma leitura de PDF da rota de prévia/importação, sem tocar no banco.
// npm run testar-conferencia-pdf -- "caminho do relatório.pdf" ...
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {lerPdf}=require('./pdf.service');
const {prepararRelatorio}=require('./relatorios.service');
const modelos={
 '660814212f2e88438b1dbd3d15ce93996bbfe3d8b909b45498efe348df5ef4fe':['alterados','2026-12-15',54,92],
 'abecf685189a990723e15356fe935862104c7c939273e8b67177ee2854385d9d':['entrando','2026-12-15',14,14],
 '8206c1d43caf01acb86990fc03618b71113fafe98be7acacd42d4f9b4784ab73':['saindo','2026-12-15',23,23],
 'efc5b0d4cba7027fd689c7a8ee8480080dbd8c52e5ada0a91f8271d6cb9f6404':['saindo','2026-12-19',6,6],
 '8217c0e00de6bbfa7c6a437876fa9fb70b74a3dcef6851933328cab71c8895e9':['saindo','2026-12-20',4,4]
};
(async()=>{
 const arquivos=process.argv.slice(2);
 if(!arquivos.length)throw Error('Informe pelo menos um arquivo PDF após --.');
 console.log('Node.js',process.version,'| PDF.js homologado: 5.6.205');
 for(const arquivo of arquivos){
  const nome=path.basename(arquivo),buffer=fs.readFileSync(arquivo);
  const resultado=await prepararRelatorio({originalname:nome,buffer},'',lerPdf);
  const esperado=modelos[crypto.createHash('sha256').update(buffer).digest('hex')];
  if(esperado){
   assert.deepEqual([resultado.tipo,resultado.data,resultado.itens.length,resultado.estatisticas.linhas_pdf],esperado);
   if(resultado.tipo==='alterados'){
    assert.equal(resultado.estatisticas.duplicatas,33);
    assert.equal(resultado.estatisticas.registros_unicos,59);
    assert.equal(resultado.estatisticas.produtos_multiplas_alteracoes,5);
   }
  }
  for(const p of resultado.itens){
   assert.equal(p.preco_referencia,resultado.tipo==='entrando'?p.preco_promocional_terminal:p.preco_normal_terminal);
  }
  console.log('OK',nome,resultado.tipo,resultado.data,resultado.itens.length,'produtos');
 }
})().catch(err=>{console.error(err.message);process.exitCode=1});
