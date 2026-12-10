'use strict';
const router=require('express').Router();
const multer=require('multer');
const {auth}=require('../../middlewares/auth.middleware');
const {requireModuleAccess}=require('../../middlewares/module-access.middleware');
const imp=require('./vendas-importacao');
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:15*1024*1024,files:1}}).single('arquivo');
function gerente(req,res,next){
  if(!['gerente','administrador','administrador_principal'].includes(String(req.user?.perfil||'').toLowerCase()))return res.status(403).json({error:'Importação restrita a gerentes e administradores.'});
  next();
}
router.use(auth,requireModuleAccess('administracao'),gerente);

// V74.70 — PDF analítico por produto/dia: prévia e preenchimento de lacunas.
const vendasPdf=require('./vendas-pdf-gz');
const PDF_MAX_BYTES=40*1024*1024;
const uploadPdf=multer({storage:multer.memoryStorage(),limits:{fileSize:PDF_MAX_BYTES,files:1}}).single('arquivo');
// Evita extrair repetidamente PDFs extensos entre prévia e confirmação.
const pdfCache=new Map();
router.post('/pdf/:modo',(req,res)=>uploadPdf(req,res,async(err)=>{
  if(err)return res.status(400).json({error:err.code==='LIMIT_FILE_SIZE'?'PDF excede o limite de 40 MB. Gere um relatório menor ou divida por período.':err.message});
  if(!['previa','aplicar'].includes(req.params.modo))return res.status(404).json({error:'Operação inválida.'});
  if(!req.file||!(/\.pdf$/i.test(req.file.originalname)))return res.status(400).json({error:'Envie o relatório analítico em PDF.'});
  try{
    const hash=require('crypto').createHash('sha256').update(req.file.buffer).digest('hex');
    let cached=pdfCache.get(hash);
    if(!cached||Date.now()-cached.em>15*60*1000){
      const doc=await vendasPdf.extrairPDF(req.file.buffer);
      cached={doc,em:Date.now()};pdfCache.clear();pdfCache.set(hash,cached);
    }
    if(req.params.modo==='previa')return res.json(await vendasPdf.previa(cached.doc));
    if(String(req.body.confirmacao||'')!==hash)return res.status(409).json({error:'O PDF mudou desde a prévia. Analise novamente.'});
    let datas;try{datas=JSON.parse(req.body.datas||'[]');}catch(_){throw Error('Seleção de datas inválida.');}
    return res.json(await vendasPdf.aplicar(cached.doc,datas,req.file.originalname,req.user.id));
  }catch(e){console.error('[Vendas PDF GZ]',e);return res.status(400).json({error:e.message});}
}));

router.get('/diarias',async(req,res)=>{try{res.json({arquivos:await require('./vendas-diarias-ponte').historico()});}catch(e){res.status(500).json({error:e.message});}});
router.get('/historico',async(req,res)=>{try{res.json({importacoes:await imp.listar()});}catch(e){res.status(500).json({error:e.message});}});
router.post('/:modo', (req,res)=>upload(req,res,async(err)=>{
  if(err)return res.status(400).json({error:err.message});
  if(!['previa','aplicar'].includes(req.params.modo))return res.status(404).json({error:'Operação inválida.'});
  if(!req.file || !/\.xlsx$/i.test(req.file.originalname))return res.status(400).json({error:'Envie um arquivo .xlsx do GZ.'});
  try{
    const data=imp.lerArquivo(req.file.buffer);
    if(req.params.modo==='previa')return res.json(imp.resumo(data));
    if(req.body.confirmacao!==data.hash)return res.status(409).json({error:'O arquivo mudou desde a prévia. Confira novamente antes de importar.'});
    res.json(await imp.importar(data,req.user.id,req.file.originalname));
  }catch(e){res.status(400).json({error:e.message});}
}));
module.exports=router;
