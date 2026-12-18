'use strict';
const router = require('express').Router();
const {query} = require('../../db');
const {auth} = require('../../middlewares/auth.middleware');
const {requireModuleAccess} = require('../../middlewares/module-access.middleware');
router.use(auth,requireModuleAccess('pontos_sazonais'));
const wrap = fn => (req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
function fail(msg,code=400){const e=new Error(msg);e.status=code;throw e}
function id(s){if(!/^\d+$/.test(String(s))||Number(s)<1)fail('Identificador inválido.');return Number(s)}
function date(v,required=false){if(!v){if(required)fail('Informe a data.');return null;}if(!/^\d{4}-\d\d-\d\d$/.test(String(v))||Number.isNaN(Date.parse(v+'T12:00:00Z'))||new Date(v+'T12:00:00Z').toISOString().slice(0,10)!==v)fail('Data inválida.');return v}
function text(v,max=200){return String(v??'').trim().slice(0,max)}
function pontoKey(t){if(!['fixo','sazonal'].includes(t))fail('Tipo de ponto inválido.');return t==='fixo'?'fixo_id':'sazonal_id'}
async function audit(req,acao,entidade,reg,antes,depois){await query('INSERT INTO ps_auditoria(usuario_id,acao,entidade,registro_id,antes,depois) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb)',[req.user?.id||null,acao,entidade,reg,antes?JSON.stringify(antes):null,depois?JSON.stringify(depois):null])}
async function exists(t,n){const table=t==='fixo'?'pe_pontos':'ps_pontos';const r=await query(`SELECT * FROM ${table} WHERE id=$1`,[n]);if(!r.rowCount)fail('Ponto não encontrado.',404);return r.rows[0]}
router.get('/pontos',wrap(async(req,res)=>{
 const [f,s]=await Promise.all([query('SELECT id,codigo,tipo,localizacao,observacao,x,y FROM pe_pontos ORDER BY codigo'),query('SELECT * FROM ps_pontos ORDER BY codigo')]);
 res.json({fixos:f.rows.map(p=>({...p,origem:'fixo',nome:p.localizacao})),sazonais:s.rows.map(p=>({...p,origem:'sazonal'}))});
}));
router.post('/pontos',wrap(async(req,res)=>{
 const b=req.body||{},codigo=text(b.codigo,40),nome=text(b.nome,160),inicio=date(b.inicio,true),fim=date(b.fim,true);
 if(!codigo||!nome||fim<inicio)fail('Informe código, nome e período válido.');
 const r=await query('INSERT INTO ps_pontos(codigo,nome,setor,inicio,fim,observacao,ativo,x,y) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',[codigo,nome,text(b.setor,120),inicio,fim,text(b.observacao,1000),b.ativo!==false,coordinate(b.x),coordinate(b.y)]);
 await audit(req,'CADASTRAR','ponto',r.rows[0].id,null,r.rows[0]);res.status(201).json(r.rows[0]);
}));
function coordinate(v){if(v==null||v==='')return null;const n=Number(v);if(!Number.isFinite(n)||n<0||n>1)fail('Posição fora do mapa.');return n}
router.put('/pontos/:id',wrap(async(req,res)=>{
 const n=id(req.params.id),old=await exists('sazonal',n),b=req.body||{},codigo=text(b.codigo,40),nome=text(b.nome,160),inicio=date(b.inicio,true),fim=date(b.fim,true);
 if(!codigo||!nome||fim<inicio)fail('Informe código, nome e período válido.');
 const r=await query('UPDATE ps_pontos SET codigo=$1,nome=$2,setor=$3,inicio=$4,fim=$5,observacao=$6,ativo=$7,x=$8,y=$9,atualizado_em=NOW() WHERE id=$10 RETURNING *',[codigo,nome,text(b.setor,120),inicio,fim,text(b.observacao,1000),b.ativo!==false,coordinate(b.x),coordinate(b.y),n]);
 await audit(req,'EDITAR','ponto',n,old,r.rows[0]);res.json(r.rows[0]);
}));
router.delete('/pontos/:id',wrap(async(req,res)=>{
 const n=id(req.params.id),old=await exists('sazonal',n);const assoc=await query('SELECT COUNT(*)::int total FROM ps_produtos WHERE sazonal_id=$1',[n]);if(assoc.rows[0].total)fail('Remova os produtos vinculados antes de excluir o ponto.',409);
 await query('DELETE FROM ps_pontos WHERE id=$1',[n]);await audit(req,'EXCLUIR','ponto',n,old,null);res.json({ok:true});
}));
router.get('/catalogo',wrap(async(req,res)=>{
 const busca=text(req.query.busca,90);if(!busca)return res.json([]);
 const r=await query(`SELECT codigo_produto,codigo_ean,descricao FROM gz_catalogo_produtos WHERE codigo_produto=$1 OR codigo_ean=$1 OR descricao ILIKE $2 ORDER BY CASE WHEN codigo_produto=$1 OR codigo_ean=$1 THEN 0 ELSE 1 END,descricao LIMIT 20`,[busca,'%'+busca.replace(/[%_]/g,'\\$&')+'%']);res.json(r.rows);
}));
router.get('/produtos',wrap(async(req,res)=>{
 const tipo=req.query.tipo?text(req.query.tipo,10):null,point=req.query.ponto_id?id(req.query.ponto_id):null,code=text(req.query.codigo,90),buscar=text(req.query.busca,90),data=date(req.query.data);
 if(tipo)pontoKey(tipo);
 const r=await query(`SELECT a.*,CASE WHEN a.fixo_id IS NOT NULL THEN 'fixo' ELSE 'sazonal' END AS origem,
 COALESCE(f.codigo,s.codigo) AS ponto_codigo,COALESCE(f.localizacao,s.nome) AS ponto_nome,
 COALESCE(NULLIF(c.descricao,''),a.descricao) AS descricao_catalogo,c.codigo_ean
 FROM ps_produtos a LEFT JOIN pe_pontos f ON f.id=a.fixo_id LEFT JOIN ps_pontos s ON s.id=a.sazonal_id
 LEFT JOIN gz_catalogo_produtos c ON c.codigo_produto=a.codigo_produto
 WHERE ($1::text IS NULL OR ($1='fixo' AND a.fixo_id IS NOT NULL) OR ($1='sazonal' AND a.sazonal_id IS NOT NULL))
 AND ($2::bigint IS NULL OR (($1='fixo' AND a.fixo_id=$2) OR ($1='sazonal' AND a.sazonal_id=$2)))
 AND ($3='' OR a.codigo_produto=$3 OR c.codigo_ean=$3)
 AND ($4='' OR a.codigo_produto ILIKE '%'||$4||'%' OR a.descricao ILIKE '%'||$4||'%' OR c.descricao ILIKE '%'||$4||'%' OR c.codigo_ean ILIKE '%'||$4||'%')
 AND ($5::date IS NULL OR (a.inicio<=$5 AND (a.fim IS NULL OR a.fim>=$5) AND (s.id IS NULL OR (s.ativo AND s.inicio<=$5 AND s.fim>=$5))))
 ORDER BY a.criado_em DESC LIMIT 1000`,[tipo,point,code,buscar,data]);res.json(r.rows);
}));
router.post('/produtos',wrap(async(req,res)=>{
 const b=req.body||{},tipo=text(b.tipo,10),ponto=id(b.ponto_id),campo=pontoKey(tipo),codigo=text(b.codigo_produto,70);if(!codigo)fail('Informe o código do produto.');await exists(tipo,ponto);
 const catalogo=await query('SELECT codigo_produto,descricao FROM gz_catalogo_produtos WHERE codigo_produto=$1 OR codigo_ean=$1 ORDER BY (codigo_produto=$1) DESC LIMIT 1',[codigo]);
 const real=catalogo.rows[0]?.codigo_produto||codigo,descricao=catalogo.rows[0]?.descricao||text(b.descricao,300);
 if(!descricao)fail('Produto não encontrado no catálogo: informe a descrição para cadastrá-lo.');
 const inicio=date(b.inicio,true),fim=date(b.fim);if(fim&&fim<inicio)fail('Período do produto inválido.');
 const r=await query(`INSERT INTO ps_produtos(${campo},codigo_produto,descricao,inicio,fim,observacao) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[ponto,real,descricao,inicio,fim,text(b.observacao,500)]);
 await audit(req,'VINCULAR','produto',r.rows[0].id,null,r.rows[0]);res.status(201).json(r.rows[0]);
}));
router.put('/produtos/:id',wrap(async(req,res)=>{
 const n=id(req.params.id),old=(await query('SELECT * FROM ps_produtos WHERE id=$1',[n])).rows[0];if(!old)fail('Vínculo não encontrado.',404);
 const b=req.body||{},inicio=date(b.inicio,true),fim=date(b.fim);if(fim&&fim<inicio)fail('Período do produto inválido.');
 const codigo=text(b.codigo_produto||old.codigo_produto,70);if(!codigo)fail('Informe o código do produto.');
 const cat=await query('SELECT codigo_produto,descricao FROM gz_catalogo_produtos WHERE codigo_produto=$1 OR codigo_ean=$1 ORDER BY (codigo_produto=$1) DESC LIMIT 1',[codigo]);
 const real=cat.rows[0]?.codigo_produto||codigo,descricao=cat.rows[0]?.descricao||text(b.descricao,300)||old.descricao;
 if(!descricao)fail('Informe a descrição do produto.');
 const r=await query('UPDATE ps_produtos SET codigo_produto=$1,descricao=$2,inicio=$3,fim=$4,observacao=$5,atualizado_em=NOW() WHERE id=$6 RETURNING *',[real,descricao,inicio,fim,text(b.observacao,500),n]);await audit(req,'EDITAR','produto',n,old,r.rows[0]);res.json(r.rows[0]);
}));
router.delete('/produtos/:id',wrap(async(req,res)=>{
 const n=id(req.params.id),r=await query('DELETE FROM ps_produtos WHERE id=$1 RETURNING *',[n]);if(!r.rowCount)fail('Vínculo não encontrado.',404);await audit(req,'DESVINCULAR','produto',n,r.rows[0],null);res.json({ok:true});
}));
router.get('/auditoria',wrap(async(req,res)=>{const r=await query('SELECT a.*,u.nome AS usuario FROM ps_auditoria a LEFT JOIN usuarios u ON u.id=a.usuario_id ORDER BY a.id DESC LIMIT 100');res.json(r.rows)}));
router.use((err,req,res,next)=>{if(err.code==='23505')return res.status(409).json({error:'Este código ou produto já está cadastrado neste ponto.'});if(err.code==='23503')return res.status(409).json({error:'O registro possui vínculos e não pode ser excluído.'});res.status(err.status||500).json({error:err.status?err.message:'Erro ao processar a solicitação.'});if(!err.status)console.error('[Pontos Sazonais]',err)});
module.exports=router;
