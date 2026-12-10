'use strict';
const router=require('express').Router();
const crypto=require('crypto');
const service=require('./vendas-diarias-ponte');
router.post('/',async(req,res)=>{
  const secret=process.env.XML_SYNC_SECRET||'';
  if(secret.length<24)return res.status(503).json({error:'XML_SYNC_SECRET não configurado no Render (mínimo 24 caracteres).'});
  const sig=String(req.headers['x-vendas-signature']||'');
  const expected=crypto.createHmac('sha256',secret).update(req.body).digest('hex');
  if(!/^[a-f0-9]{64}$/.test(sig)||!crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))return res.status(401).json({error:'Assinatura inválida.'});
  let data;
  try{data=JSON.parse(req.body.toString('utf8'));}catch(_){return res.status(400).json({error:'JSON inválido.'});}
  try{return res.json(await service.importar(data));}
  catch(e){console.error('[Ponte vendas]',e);return res.status(400).json({error:e.message});}
});
module.exports=router;
