const sync=require('./vendas-sync.service');
const catalogo=require('./catalogo.service');
const importacao=require('./vendas-importacao');
const { query } = require('../../db');
function admin(req,res,next){ if(!['administrador','administrador_principal'].includes(req.user?.perfil)) return res.status(403).json({error:'Acesso restrito a administradores.'}); next(); }
async function status(req,res){try{res.json(await sync.status());}catch(e){res.status(500).json({error:e.message});}}
async function executar(req,res){try{const r=await sync.iniciar({manual:true,usuarioId:req.user.id});res.status(r.iniciado?202:409).json(r.iniciado?r:{error:r.mensagem,...r});}catch(e){res.status(500).json({error:e.message});}}
async function parar(req,res){try{const r=await sync.parar();res.json(r);}catch(e){res.status(500).json({error:e.message});}}
async function historico(req,res){try{const datas=(await query("SELECT data_movimento::text AS data FROM gz_vendas_diarias_arquivos WHERE loja=1 AND data_movimento >= (CURRENT_DATE - INTERVAL '13 months') ORDER BY data_movimento")).rows;res.json({codigoProduto:req.query.codigoProduto,vendas:await sync.historico(req.query.codigoProduto),mensais:await importacao.mensaisProduto(req.query.codigoProduto),fornecedor:await importacao.fornecedorProduto(req.query.codigoProduto),diasImportados:datas});}catch(e){res.status(500).json({error:e.message});}}
async function cadastrados(req,res){try{res.json({itens:await catalogo.cadastrados({dataInicio:req.query.dataInicio,dataFim:req.query.dataFim,limite:req.query.limite})});}catch(e){res.status(500).json({error:e.message});}}
module.exports={admin,status,executar,parar,historico,cadastrados};
