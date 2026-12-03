'use strict';
const router = require('express').Router();
const {pool} = require('../../config/database');
const {auth} = require('../../middlewares/auth.middleware');
const {requireModuleAccess} = require('../../middlewares/module-access.middleware');
const gz = require('../produtos-gz/produtos-gz.service');
router.use(auth,requireModuleAccess('almoxarifado'));
const gerenciaSetores = req => ['administrador_principal','administrador','admin'].includes(String(req.user?.perfil||'').toLowerCase());
function exigirGerencia(req){ if(!gerenciaSetores(req))fail('Somente administradores podem gerenciar setores.',403); }
const nomeSetor=v=>txt(v,120).replace(/\s+/g,' ').trim();
const txt=(v,max=300)=>String(v??'').trim().slice(0,max);
function fail(message,status=400){const e=new Error(message);e.status=status;throw e;}
function error(res,e){console.error('Uso Interno:',e);res.status(e.status||500).json({error:e.status?e.message:'Falha no Uso Interno. Consulte o servidor.'});}
const mesValido=s=>/^\d{4}-(0[1-9]|1[0-2])$/.test(String(s||''));
const dataValida=s=>{if(!/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(String(s||'')))return false;const d=new Date(s+'T12:00:00Z');return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===s;};
function itensValidos(itens){
 if(!Array.isArray(itens)||itens.length<1||itens.length>100)fail('Informe de 1 a 100 produtos.');
 const unidos=new Map();
 for(const v of itens){
  const codigo=txt(v.codigo_barras,64).replace(/\s/g,'')||null;
  if(codigo && !/^[a-zA-Z0-9._-]{3,64}$/.test(codigo))fail('Código de barras inválido.');
  const descricao=txt(v.descricao,300),unidade=txt(v.unidade||'UN',16).toUpperCase();
  const qtd=Number(String(v.quantidade??'').replace(',','.'));
  if(!descricao||descricao.length<2||!Number.isFinite(qtd)||qtd<=0||qtd>9999999||Math.round(qtd*1000)/1000!==qtd)fail('Verifique descrição e quantidade (até três casas decimais).');
  if(!/^[A-Z0-9]{1,16}$/.test(unidade))fail('Unidade inválida.');
  const key=codigo?`C:${codigo}:${unidade}`:null;
  if(key&&unidos.has(key)){
   const x=unidos.get(key);if(x.descricao.toLocaleLowerCase('pt-BR')!==descricao.toLocaleLowerCase('pt-BR'))fail('Mesmo código com descrições diferentes.');
   x.quantidade=Math.round((x.quantidade+qtd)*1000)/1000;
  }else unidos.set(key||`N:${unidos.size}`,{codigo_barras:codigo,descricao,quantidade:qtd,unidade});
 }
 return [...unidos.values()];
}
async function verificarSetor(c,nome){
 const r=await c.query('SELECT nome,ativo FROM uso_interno_setores WHERE lower(nome)=lower($1) LIMIT 1',[nome]);
 if(!r.rows.length)fail('Selecione um setor cadastrado na lista.',400);
 if(!r.rows[0].ativo)fail('Este setor está desativado.',409);
 return r.rows[0].nome;
}
function validar(b){
 const setor=nomeSetor(b.setor),colaborador=txt(b.colaborador,160),data=txt(b.data,10),observacao=txt(b.observacao,1000);
 if(!setor||!colaborador||!dataValida(data))fail('Preencha setor, colaborador e data válida.');
 return {setor,colaborador,data,observacao,itens:itensValidos(b.itens)};
}
async function estado(c,competencia){
 await c.query("INSERT INTO uso_interno_competencias(competencia,status) VALUES($1,'ABERTO') ON CONFLICT DO NOTHING",[competencia]);
 const r=await c.query('SELECT status FROM uso_interno_competencias WHERE competencia=$1 FOR UPDATE',[competencia]);
 return r.rows[0]?.status||'ABERTO';
}
async function gravar(c,b,id){for(const i of b.itens)await c.query('INSERT INTO uso_interno_itens(retirada_id,codigo_barras,descricao,quantidade,unidade) VALUES($1,$2,$3,$4,$5)',[id,i.codigo_barras,i.descricao,i.quantidade,i.unidade]);}
async function transacao(fn){const c=await pool.connect();try{await c.query('BEGIN');const r=await fn(c);await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
router.get('/setores',async(req,res)=>{try{
 const r=await pool.query('SELECT id,nome,ativo FROM uso_interno_setores ORDER BY ativo DESC,nome COLLATE "C" ASC');
 res.json({setores:r.rows,pode_gerenciar:gerenciaSetores(req)});
 }catch(e){error(res,e);}});
router.post('/setores',async(req,res)=>{try{exigirGerencia(req);
 const nome=nomeSetor(req.body?.nome);if(nome.length<2)fail('Informe um nome de setor com ao menos 2 caracteres.');
 const r=await transacao(async c=>{
  const found=await c.query('SELECT id,ativo FROM uso_interno_setores WHERE lower(nome)=lower($1) FOR UPDATE',[nome]);
  if(found.rows.length)fail('Setor já cadastrado. Ative-o, se estiver desativado.',409);
  return (await c.query('INSERT INTO uso_interno_setores(nome) VALUES($1) RETURNING *',[nome])).rows[0];
 });res.status(201).json(r);
 }catch(e){if(e.code==='23505')e=Object.assign(new Error('Já existe um setor com esse nome.'),{status:409});error(res,e);}});
router.put('/setores/:id',async(req,res)=>{try{exigirGerencia(req);
 const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)fail('Setor inválido.');
 const nome=nomeSetor(req.body?.nome);if(nome.length<2)fail('Informe um nome válido.');
 const ativo=req.body?.ativo;if(typeof ativo!=='boolean')fail('Informe a situação do setor.');
 const result=await transacao(async c=>{
  const old=(await c.query('SELECT * FROM uso_interno_setores WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!old)fail('Setor não encontrado.',404);
  if(old.nome!==nome){
   const exists=await c.query('SELECT 1 FROM uso_interno_setores WHERE lower(nome)=lower($1) AND id<>$2',[nome,id]);
   if(exists.rows.length)fail('Esse nome já pertence a outro setor.',409);
   // Histórico mantém o nome originalmente digitado na auditoria.
   const changes=await c.query('UPDATE uso_interno_retiradas SET setor=$1,alterada_em=NOW() WHERE lower(setor)=lower($2) RETURNING id,usuario_id',[nome,old.nome]);
   for(const r of changes.rows)await c.query(`INSERT INTO uso_interno_auditoria(retirada_id,operacao,usuario_id,dados) VALUES($1,'SETOR_AJUSTADO',$2,$3::jsonb)`,[r.id,req.user.id,JSON.stringify({de:old.nome,para:nome,por:req.user.id})]);
  }
  return (await c.query('UPDATE uso_interno_setores SET nome=$1,ativo=$2,atualizado_em=NOW() WHERE id=$3 RETURNING *',[nome,ativo,id])).rows[0];
 });res.json(result);
 }catch(e){if(e.code==='23505')e=Object.assign(new Error('Nome de setor duplicado.'),{status:409});error(res,e);}});
router.get('/produto/:codigo',async(req,res)=>{try{
 const codigo=txt(req.params.codigo,64);if(!/^[a-zA-Z0-9._-]{3,64}$/.test(codigo))fail('Código inválido.');
 const consulta=await gz.consultarProduto({codigoBarras:codigo});
 const lista=Array.isArray(consulta?.produtos)?consulta.produtos:[];
 const p=lista.find(x=>String(x.codigoEan??x.codigoBarras??x.ean??'')===codigo)||lista[0];
 if(!p)return res.status(404).json({error:'Produto não encontrado no GZ. Informe a descrição manualmente.'});
 res.json({codigo_barras:codigo,descricao:txt(p.descricao||p.descpdv||p.descricaoProduto),unidade:txt(p.unidade||'UN',16)});
 }catch(e){if(!e.status)return res.status(503).json({error:'Consulta GZ indisponível. Preencha a descrição manualmente.'});error(res,e);}});
router.get('/retiradas',async(req,res)=>{try{
 const mes=String(req.query.mes||new Date().toISOString().slice(0,7));if(!mesValido(mes))fail('Mês inválido.');
 const setor=nomeSetor(req.query.setor||'');
 const r=await pool.query(`SELECT r.*,TO_CHAR(r.data,'YYYY-MM-DD') AS data,u.nome AS lancado_por,
 COALESCE((SELECT json_agg(json_build_object('id',i.id,'codigo_barras',i.codigo_barras,'descricao',i.descricao,'quantidade',i.quantidade,'unidade',i.unidade) ORDER BY i.id) FROM uso_interno_itens i WHERE i.retirada_id=r.id),'[]'::json) AS itens
 FROM uso_interno_retiradas r JOIN usuarios u ON u.id=r.usuario_id
 WHERE r.data >= ($1||'-01')::date AND r.data < (($1||'-01')::date + INTERVAL '1 month')
 AND ($2::text='' OR r.setor=$2)
 ORDER BY r.data DESC,r.id DESC LIMIT 1500`,[mes,setor]);res.json(r.rows);
 }catch(e){error(res,e);}});
router.post('/retiradas',async(req,res)=>{try{
 const b=validar(req.body||{});const out=await transacao(async c=>{
  b.setor=await verificarSetor(c,b.setor);
  if(await estado(c,b.data.slice(0,7))!=='ABERTO')fail('Competência fechada. Reabra antes de registrar.',409);
  const r=await c.query('INSERT INTO uso_interno_retiradas(data,setor,colaborador,observacao,usuario_id) VALUES($1,$2,$3,$4,$5) RETURNING id',[b.data,b.setor,b.colaborador,b.observacao,req.user.id]);
  const id=r.rows[0].id;await gravar(c,b,id);
  await c.query('INSERT INTO uso_interno_auditoria(retirada_id,operacao,usuario_id,dados) VALUES($1,$2,$3,$4::jsonb)',[id,'CRIADA',req.user.id,JSON.stringify(b)]);return {id};
 });res.status(201).json(out);
 }catch(e){error(res,e);}});
router.put('/retiradas/:id',async(req,res)=>{try{
 const b=validar(req.body||{});const out=await transacao(async c=>{
  b.setor=await verificarSetor(c,b.setor);
  const r=await c.query('SELECT * FROM uso_interno_retiradas WHERE id=$1 FOR UPDATE',[req.params.id]);const ant=r.rows[0];if(!ant)fail('Retirada não encontrada.',404);if(ant.cancelada_em)fail('Retirada cancelada.',409);
  if(await estado(c,new Date(ant.data).toISOString().slice(0,7))!=='ABERTO'||await estado(c,b.data.slice(0,7))!=='ABERTO')fail('Competência fechada.',409);
  await c.query('UPDATE uso_interno_retiradas SET data=$1,setor=$2,colaborador=$3,observacao=$4,alterada_em=NOW() WHERE id=$5',[b.data,b.setor,b.colaborador,b.observacao,ant.id]);
  await c.query('DELETE FROM uso_interno_itens WHERE retirada_id=$1',[ant.id]);await gravar(c,b,ant.id);
  await c.query('INSERT INTO uso_interno_auditoria(retirada_id,operacao,usuario_id,dados) VALUES($1,$2,$3,$4::jsonb)',[ant.id,'EDITADA',req.user.id,JSON.stringify(b)]);return {id:ant.id};
 });res.json(out);
 }catch(e){error(res,e);}});
router.post('/retiradas/:id/cancelar',async(req,res)=>{try{
 const motivo=txt(req.body?.motivo,500);if(motivo.length<5)fail('Informe a justificativa do cancelamento.');
 const out=await transacao(async c=>{
  const r=await c.query('SELECT * FROM uso_interno_retiradas WHERE id=$1 FOR UPDATE',[req.params.id]);const ant=r.rows[0];if(!ant)fail('Retirada não encontrada.',404);if(ant.cancelada_em)fail('Retirada já cancelada.',409);
  if(await estado(c,new Date(ant.data).toISOString().slice(0,7))!=='ABERTO')fail('Competência fechada.',409);
  await c.query('UPDATE uso_interno_retiradas SET cancelada_em=NOW(),cancelada_por=$1,motivo_cancelamento=$2 WHERE id=$3',[req.user.id,motivo,ant.id]);
  await c.query('INSERT INTO uso_interno_auditoria(retirada_id,operacao,usuario_id,dados) VALUES($1,$2,$3,$4::jsonb)',[ant.id,'CANCELADA',req.user.id,JSON.stringify({motivo})]);return {id:ant.id};
 });res.json(out);
 }catch(e){error(res,e);}});
router.get('/resumo',async(req,res)=>{try{
 const mes=String(req.query.mes||new Date().toISOString().slice(0,7));if(!mesValido(mes))fail('Mês inválido.');
 const setor=nomeSetor(req.query.setor||'');const params=[mes,setor];const data=await pool.query(`SELECT i.codigo_barras,i.unidade,MAX(i.descricao) AS descricao,SUM(i.quantidade) AS quantidade,COUNT(DISTINCT r.id)::int AS retiradas
 FROM uso_interno_itens i JOIN uso_interno_retiradas r ON r.id=i.retirada_id
 WHERE r.cancelada_em IS NULL AND r.data>=($1||'-01')::date AND r.data<(($1||'-01')::date + INTERVAL '1 month') AND ($2::text='' OR r.setor=$2)
 GROUP BY i.codigo_barras,i.unidade ORDER BY i.codigo_barras NULLS LAST,i.unidade`,params);
 // Sem codigo: nunca agregar por descricao automaticamente.
 const sem=await pool.query(`SELECT r.id AS retirada_id,TO_CHAR(r.data,'YYYY-MM-DD') AS data,r.setor,r.colaborador,i.descricao,i.quantidade,i.unidade
 FROM uso_interno_itens i JOIN uso_interno_retiradas r ON r.id=i.retirada_id
 WHERE r.cancelada_em IS NULL AND (i.codigo_barras IS NULL OR i.codigo_barras='') AND r.data>=($1||'-01')::date AND r.data<(($1||'-01')::date+INTERVAL '1 month') AND ($2::text='' OR r.setor=$2) ORDER BY r.data,r.id,i.id`,params);
 const state=await pool.query('SELECT status,atualizado_em FROM uso_interno_competencias WHERE competencia=$1',[mes]);
 res.json({competencia:mes,status:state.rows[0]?.status||'ABERTO',setor: setor||null,com_codigo:data.rows.filter(x=>x.codigo_barras),sem_codigo:sem.rows});
 }catch(e){error(res,e);}});
// Exportacao detalhada: consulta todos os setores no mesmo mes, independentemente da paginacao da tela.
router.get('/relatorio-setores/:formato',async(req,res)=>{try{
 const formato=String(req.params.formato||'');if(!['pdf','csv'].includes(formato))fail('Formato inválido.',400);
 const mes=String(req.query.mes||'');if(!mesValido(mes))fail('Mês inválido.');
 const setor=nomeSetor(req.query.setor||'');
 const r=await pool.query(`SELECT r.id AS retirada_id,TO_CHAR(r.data,'YYYY-MM-DD') AS data,
 r.setor,r.colaborador,COALESCE(r.observacao,'') AS observacao,
 i.codigo_barras,i.descricao,i.unidade,i.quantidade
 FROM uso_interno_retiradas r JOIN uso_interno_itens i ON i.retirada_id=r.id
 WHERE r.cancelada_em IS NULL AND r.data>=($1||'-01')::date
 AND r.data<(($1||'-01')::date+INTERVAL '1 month') AND ($2::text='' OR r.setor=$2)
 ORDER BY r.setor COLLATE "C",r.data,r.id,i.id`,[mes,setor]);
 // Evita esgotar memoria em exportacoes extremamente grandes.
 if(r.rows.length>50000)fail('Relatório muito grande. Filtre por setor ou mês.',413);
 const {downloadCsv,downloadPdf}=require('./relatorio-setores');
 if(formato==='pdf')downloadPdf(res,r.rows,mes,setor);else downloadCsv(res,r.rows,mes,setor);
 }catch(e){if(res.headersSent){console.error('Erro ao gerar PDF Uso Interno:',e);res.destroy(e);}else error(res,e);}});
router.post('/competencias/:mes/status',async(req,res)=>{try{
 const mes=req.params.mes,status=String(req.body?.status||'');if(!mesValido(mes)||!['ABERTO','CONFERIDO','BAIXADO'].includes(status))fail('Mês ou status inválido.');
 const out=await transacao(async c=>{
  await c.query('INSERT INTO uso_interno_competencias(competencia,status,atualizado_por) VALUES($1,\'ABERTO\',$2) ON CONFLICT DO NOTHING',[mes,req.user.id]);
  const atual=await estado(c,mes);
  const permitido={ABERTO:['CONFERIDO'],CONFERIDO:['ABERTO','BAIXADO'],BAIXADO:[]};
  if(!permitido[atual].includes(status))fail('Transição inválida. Período baixado permanece bloqueado.',409);
  await c.query('UPDATE uso_interno_competencias SET status=$2,atualizado_em=NOW(),atualizado_por=$3 WHERE competencia=$1',[mes,status,req.user.id]);
  await c.query('INSERT INTO uso_interno_auditoria(operacao,usuario_id,dados) VALUES($1,$2,$3::jsonb)',['FECHAMENTO',req.user.id,JSON.stringify({mes,de:atual,para:status})]);return {status};
 });res.json(out);
 }catch(e){error(res,e);}});
module.exports=router;
