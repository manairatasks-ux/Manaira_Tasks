const router = require('express').Router();
const { pool } = require('../../config/database');
const { auth } = require('../../middlewares/auth.middleware');
const modulos = require('../modulos/modulo.model');
router.use(auth);
function erro(res,e) { return res.status(e.status || 500).json({error:e.status ? e.message : 'Erro na solicitação.',...(e.status ? {} : {details:e.message})}); }
function falha(msg,status=400) {const e=new Error(msg);e.status=status;throw e;}
const principal=req=>String(req.user?.perfil||'').toLowerCase()==='administrador_principal';
async function acesso(req,codigo) { return principal(req)||await modulos.hasAccess(req.user.id,codigo); }
async function exigeSolicitante(req,res,next){try{if(await acesso(req,'solicitacoes_materiais'))return next();return res.status(403).json({error:'Sem acesso ao módulo Solicitações.'});}catch(e){erro(res,e)}}
async function exigeConsulta(req,res,next){try{if(await acesso(req,'solicitacoes_materiais')||await acesso(req,'almoxarifado'))return next();return res.status(403).json({error:'Sem permissão para consultar solicitações.'});}catch(e){erro(res,e)}}
async function exigeAlmox(req,res,next){try{if(await acesso(req,'almoxarifado'))return next();return res.status(403).json({error:'Somente usuários do Almoxarifado podem confirmar entregas.'});}catch(e){erro(res,e)}}
router.get('/permissoes',exigeConsulta,async(req,res)=>{try{res.json({pode_entregar:await acesso(req,'almoxarifado'),pode_solicitar:await acesso(req,'solicitacoes_materiais')})}catch(e){erro(res,e)}});
router.get('/materiais',exigeSolicitante,async(req,res)=>{try{
 const {rows}=await pool.query('SELECT id,descricao,unidade,quantidade_atual,categoria FROM almox_itens WHERE ativo=TRUE ORDER BY descricao LIMIT 2000');res.json(rows);
}catch(e){erro(res,e)}});
router.get('/',exigeConsulta,async(req,res)=>{try{
 const podeAlmox=await acesso(req,'almoxarifado');const minhaVisao=String(req.query.visao||'')==='minhas';
 if(minhaVisao && !(await acesso(req,'solicitacoes_materiais')))return res.status(403).json({error:'Sem acesso às suas solicitações.'});
 const almox=podeAlmox && !minhaVisao;const status=String(req.query.status||'').toUpperCase();
 const filtro=status&&['PENDENTE','ENTREGUE','CANCELADA','FINALIZADAS'].includes(status)?status:null;
 const {rows}=await pool.query(`SELECT s.*,us.nome AS solicitante_nome,ue.nome AS entregador_nome,
 COALESCE((SELECT json_agg(json_build_object('id',i.id,'item_id',i.item_id,'descricao',a.descricao,'unidade',a.unidade,'quantidade',i.quantidade) ORDER BY i.id) FROM almox_solicitacao_itens i JOIN almox_itens a ON a.id=i.item_id WHERE i.solicitacao_id=s.id),'[]'::json) AS itens
 FROM almox_solicitacoes s LEFT JOIN usuarios us ON us.id=s.solicitante_id LEFT JOIN usuarios ue ON ue.id=s.entregador_id
 WHERE ($1::varchar IS NULL OR s.status=$1 OR ($1='FINALIZADAS' AND s.status IN ('ENTREGUE','CANCELADA'))) AND ($2::boolean OR s.solicitante_id=$3)
 ORDER BY CASE WHEN s.status='PENDENTE' THEN 0 ELSE 1 END, s.criada_em DESC LIMIT 200`,[filtro,almox,req.user.id]);res.json(rows);
}catch(e){erro(res,e)}});
router.post('/',exigeSolicitante,async(req,res)=>{
 const b=req.body||{},colaborador=String(b.colaborador||'').trim(),setor=String(b.setor||'').trim(),observacao=String(b.observacao||'').trim();
 const itens=b.itens;
 try{
 if(!colaborador||colaborador.length>160||!setor||setor.length>120||observacao.length>2000)falha('Informe colaborador, setor e observação válida.');
 if(!Array.isArray(itens)||!itens.length||itens.length>60)falha('Informe de 1 a 60 materiais.');
 const ids=new Set();for(const i of itens){const id=Number(i.item_id),q=Number(i.quantidade);if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(q)||q<1||q>100000||ids.has(id))falha('Material repetido ou quantidade inválida.');ids.add(id)}
 const c=await pool.connect();try{await c.query('BEGIN');
 const check=await c.query('SELECT id FROM almox_itens WHERE ativo=TRUE AND id=ANY($1::int[])',[Array.from(ids)]);
 if(check.rows.length!==ids.size)falha('Há materiais inexistentes ou desativados.');
 const {rows}=await c.query('INSERT INTO almox_solicitacoes(colaborador,setor,observacao,solicitante_id) VALUES($1,$2,$3,$4) RETURNING *',[colaborador,setor,observacao||null,req.user.id]);
 for(const i of itens)await c.query('INSERT INTO almox_solicitacao_itens(solicitacao_id,item_id,quantidade) VALUES($1,$2,$3)',[rows[0].id,i.item_id,i.quantidade]);
 await c.query('COMMIT');res.status(201).json(rows[0]);
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
 }catch(e){erro(res,e)}
});
router.post('/:id/entregar',exigeAlmox,async(req,res)=>{
 let c;try{c=await pool.connect();await c.query('BEGIN');
 const {rows}=await c.query('SELECT * FROM almox_solicitacoes WHERE id=$1 FOR UPDATE',[req.params.id]);const s=rows[0];if(!s)falha('Solicitação não encontrada.',404);if(s.status!=='PENDENTE')falha('Esta solicitação já foi finalizada.',409);
 const itens=(await c.query('SELECT * FROM almox_solicitacao_itens WHERE solicitacao_id=$1 ORDER BY item_id',[s.id])).rows;
 if(!itens.length)falha('Solicitação sem materiais.');
 for(const i of itens){
 const r=(await c.query('SELECT * FROM almox_itens WHERE id=$1 AND ativo=TRUE FOR UPDATE',[i.item_id])).rows[0];if(!r)falha('Material desativado: '+i.item_id,409);
 if(r.quantidade_atual<i.quantidade)falha(`Saldo insuficiente para ${r.descricao}: disponível ${r.quantidade_atual}, solicitado ${i.quantidade}.`,409);
 const saldo=r.quantidade_atual-i.quantidade;
 await c.query('UPDATE almox_itens SET quantidade_atual=$1, atualizado_em=NOW() WHERE id=$2',[saldo,r.id]);
 const mov=(await c.query(`INSERT INTO almox_movimentacoes(item_id,tipo,quantidade,destino,responsavel,observacao,usuario_id,saldo_anterior,saldo_posterior) VALUES($1,'SAIDA',$2,$3,$4,$5,$6,$7,$8) RETURNING id`,[r.id,i.quantidade,s.setor,s.colaborador,'Entrega referente à solicitação #'+s.id,req.user.id,r.quantidade_atual,saldo])).rows[0];
 await c.query('UPDATE almox_solicitacao_itens SET movimentacao_id=$1 WHERE id=$2',[mov.id,i.id]);
 }
 await c.query("UPDATE almox_solicitacoes SET status='ENTREGUE',entregador_id=$1,entregue_em=NOW() WHERE id=$2",[req.user.id,s.id]);
 await c.query('COMMIT');res.json({ok:true,id:s.id,status:'ENTREGUE'});
 }catch(e){if(c)await c.query('ROLLBACK');erro(res,e)}finally{if(c)c.release()}
});
router.post('/:id/cancelar',exigeConsulta,async(req,res)=>{
 let c;try{c=await pool.connect();await c.query('BEGIN');
 const s=(await c.query('SELECT * FROM almox_solicitacoes WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];if(!s)falha('Solicitação não encontrada.',404);
 if(s.status!=='PENDENTE')falha('Não é possível cancelar uma solicitação finalizada.',409);
 if(s.solicitante_id!==req.user.id && !(await acesso(req,'almoxarifado')))falha('Você não pode cancelar esta solicitação.',403);
 const motivo=String(req.body?.motivo||'').trim();if(motivo.length<3||motivo.length>500)falha('Informe um motivo de cancelamento (3 a 500 caracteres).');
 await c.query("UPDATE almox_solicitacoes SET status='CANCELADA',cancelada_em=NOW(),motivo_cancelamento=$1 WHERE id=$2",[motivo,s.id]);await c.query('COMMIT');res.json({ok:true});
 }catch(e){if(c)await c.query('ROLLBACK');erro(res,e)}finally{if(c)c.release()}
});
module.exports=router;
