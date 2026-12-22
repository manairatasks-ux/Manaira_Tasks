'use strict';
const express=require('express'),multer=require('multer'),crypto=require('node:crypto');
const {pool,query}=require('../../db');
const {auth}=require('../../middlewares/auth.middleware');
const {requireModuleAccess}=require('../../middlewares/module-access.middleware');
const {preparar,fail}=require('./parser');
const s=require('./service');
const router=express.Router();
router.use(auth,requireModuleAccess('conferencia_abastecimento'));
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
const manager=req=>['administrador_principal','administrador','gerente','encarregado'].includes(String(req.user?.perfil||'').toLowerCase());
const admin=(req,res,next)=>manager(req)?next():res.status(403).json({error:'Somente a gestão pode importar ou excluir relatórios e fechar meses.'});
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:8*1024*1024,files:1,fields:6,fieldSize:2048}});
const prep=req=>preparar(req.file,String(req.body.tipo||''));
function formatoFoto(buffer){
 if(!Buffer.isBuffer(buffer)||buffer.length<12)return null;
 if(buffer[0]===255&&buffer[1]===216&&buffer[2]===255)return 'jpg';
 if(buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'png';
 if(buffer.subarray(0,4).toString()==='RIFF'&&buffer.subarray(8,12).toString()==='WEBP')return 'webp';
 return null;
}
function cloud(){
 if(!process.env.CLOUDINARY_CLOUD_NAME||!process.env.CLOUDINARY_API_KEY||!process.env.CLOUDINARY_API_SECRET)
  fail('Configure o Cloudinary já utilizado pelo Board para armazenar as fotos. A conferência não foi salva.',503);
 const c=require('cloudinary').v2;
 c.config({cloud_name:process.env.CLOUDINARY_CLOUD_NAME,api_key:process.env.CLOUDINARY_API_KEY,api_secret:process.env.CLOUDINARY_API_SECRET,secure:true});
 return c;
}
async function fotoUpload(buffer){
 if(!formatoFoto(buffer))fail('Envie uma foto JPG, PNG ou WEBP válida.');
 const c=cloud();
 const r=await new Promise((resolve,reject)=>{
  const u=c.uploader.upload_stream({folder:'manaira/conferencia-abastecimento',type:'authenticated',resource_type:'image',public_id:crypto.randomUUID(),overwrite:false,transformation:[{width:1600,height:1600,crop:'limit',quality:'auto'}]},(err,result)=>err?reject(err):resolve(result));
  u.end(buffer);
 });
 if(!r?.public_id||!r.format)fail('O armazenamento não confirmou a foto. Tente novamente.',502);
 return {id:r.public_id,formato:r.format};
}
async function removerFoto(f){if(f)await cloud().uploader.destroy(f.id,{resource_type:'image',type:'authenticated'}).catch(e=>console.error('[Abastecimento] Falha de limpeza de foto:',e.message));}
router.use((req,res,next)=>{res.set('Cache-Control','no-store');next();});
router.get('/estado',wrap(async(req,res)=>res.json({gestao:manager(req),mes:s.mesAtual(),foto_configurada:!!(process.env.CLOUDINARY_CLOUD_NAME&&process.env.CLOUDINARY_API_KEY&&process.env.CLOUDINARY_API_SECRET)})));
router.get('/dashboard',wrap(async(req,res)=>res.json(await s.dashboard(query,req.query.mes))));
router.get('/produtos',wrap(async(req,res)=>res.json(await s.buscarProdutos(query,req.query.busca))));
router.post('/manual',wrap(async(req,res)=>res.status(201).json(await s.adicionarManual(pool,req.user.id,req.body||{}))));
router.get('/fila',wrap(async(req,res)=>res.json(await s.fila(query,req.query))));
router.get('/relatorios',wrap(async(req,res)=>res.json(await s.relatorios(query,req.query.pagina,req.query))));
router.get('/relatorios/:id',wrap(async(req,res)=>res.json(await s.verRelatorio(query,req.params.id))));
router.delete('/relatorios/:id',admin,wrap(async(req,res)=>{
 if(req.body?.confirmar!==true)fail('Confirme a exclusão do relatório.');
 res.json(await s.excluirRelatorio(pool,req.params.id,req.user.id,req.body.motivo));
}));
router.post('/desconferir/:id',wrap(async(req,res)=>{
 if(req.body?.confirmar!==true)fail('Confirme a desconferência.');
 res.json(await s.desconferir(pool,req.params.id,req.user.id,req.body.motivo));
}));
router.post('/previa',admin,upload.single('arquivo'),wrap(async(req,res)=>{const r=await prep(req);res.json({...r,existente:await s.existente(query,r)});}));
router.post('/importar',admin,upload.single('arquivo'),wrap(async(req,res)=>{const r=await prep(req);res.status(201).json(await s.importar(pool,r,req.user.id,req.body.previa_hash));}));
router.post('/conferir/:id',upload.single('foto'),wrap(async(req,res)=>{
 const id=s.idValido(req.params.id);s.validarConferencia(req.body.acao,req.body.observacao,req.file);
 const item=(await query('SELECT resolvido_em FROM ca_ocorrencias WHERE id=$1 AND arquivado_em IS NULL',[id])).rows[0];
 if(!item)fail('Produto não encontrado.',404);
 if(item.resolvido_em)fail('Esta ocorrência já foi concluída. Atualize a lista.',409);
 let f=null,result;
 try{
  if(req.file)f=await fotoUpload(req.file.buffer);
  result=await s.conferir(pool,id,req.user.id,req.body.acao,req.body.observacao,f);
 }catch(e){await removerFoto(f).catch(()=>{});throw e;}
 res.json(result);
}));
router.get('/recorrentes',wrap(async(req,res)=>res.json(await s.recorrentes(query,req.query))));
router.get('/historico/:codigo',wrap(async(req,res)=>res.json(await s.historico(query,req.params.codigo))));
router.get('/foto/:evento',wrap(async(req,res)=>{
 const r=(await query('SELECT foto_id,foto_formato FROM ca_eventos WHERE id=$1',[s.idValido(req.params.evento)])).rows[0];
 if(!r?.foto_id)fail('Foto não encontrada.',404);
 const url=cloud().utils.private_download_url(r.foto_id,r.foto_formato||'jpg',{resource_type:'image',type:'authenticated',expires_at:Math.floor(Date.now()/1000)+300,attachment:false});
 res.json({url});
}));
router.post('/vendas/atualizar',wrap(async(req,res)=>res.json(await s.sincronizar(pool))));
router.get('/fechamentos',wrap(async(req,res)=>res.json((await query('SELECT mes::text,fechado_em,resumo FROM ca_fechamentos ORDER BY mes DESC LIMIT 120')).rows)));
router.get('/fechamentos/:mes',wrap(async(req,res)=>{
 const r=(await query('SELECT * FROM ca_fechamentos WHERE mes=$1',[s.mesValido(req.params.mes)])).rows[0];if(!r)fail('Fechamento não encontrado.',404);res.json(r);
}));
router.post('/fechamentos/:mes',admin,wrap(async(req,res)=>{if(req.body?.confirmar!==true)fail('Confirme o fechamento mensal.');res.status(201).json(await s.fechar(pool,req.params.mes,req.user.id));}));
router.use((err,req,res,next)=>{
 if(err.code==='LIMIT_FILE_SIZE')return res.status(413).json({error:'Arquivo excede o limite de 8 MB.'});
 if(err instanceof multer.MulterError)return res.status(400).json({error:'Arquivo ou campos inválidos.'});
 console.error('[Conferência de Abastecimento]',err.message);
 res.status(err.status||500).json({error:err.status?err.message:'Falha no processamento. A operação não foi confirmada.'});
});
module.exports=router;
