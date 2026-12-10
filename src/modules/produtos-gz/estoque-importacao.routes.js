'use strict';
const router=require('express').Router(),multer=require('multer'),crypto=require('crypto');
const {auth}=require('../../middlewares/auth.middleware');const {requireModuleAccess}=require('../../middlewares/module-access.middleware');
const estoque=require('./estoque-pdf-gz');
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:40*1024*1024,files:1}}).single('arquivo');
const cache=new Map();
router.use(auth,requireModuleAccess('administracao'),(req,res,next)=>['gerente','administrador','administrador_principal'].includes(String(req.user?.perfil||'').toLowerCase())?next():res.status(403).json({error:'Importação restrita a gerentes e administradores.'}));
router.get('/ultima',async(req,res)=>{try{res.json({ultima:await estoque.ultima()});}catch(e){res.status(500).json({error:e.message});}});
router.post('/:modo',(req,res)=>upload(req,res,async err=>{
 if(err)return res.status(400).json({error:err.code==='LIMIT_FILE_SIZE'?'O PDF de estoque excede 40 MB.':err.message});
 if(!['previa','aplicar'].includes(req.params.modo))return res.status(404).json({error:'Operação inválida.'});
 if(!req.file||!/\.pdf$/i.test(req.file.originalname))return res.status(400).json({error:'Envie o PDF de Posição do estoque do GZ.'});
 try{
  const hash=crypto.createHash('sha256').update(req.file.buffer).digest('hex');
  let doc=cache.get(hash);
  if(!doc||Date.now()-doc.em>10*60*1000){doc={resultado:await estoque.extrairPDF(req.file.buffer),em:Date.now()};cache.clear();cache.set(hash,doc);}
  if(req.params.modo==='previa')return res.json(await estoque.previa(doc.resultado));
  if(req.body.confirmacao!==hash)return res.status(409).json({error:'O PDF mudou desde a prévia. Analise novamente.'});
  return res.json(await estoque.aplicar(doc.resultado,req.file.originalname,req.user.id));
 }catch(e){console.error('[Estoque PDF GZ]',e);res.status(400).json({error:e.message});}
}));
module.exports=router;
