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
