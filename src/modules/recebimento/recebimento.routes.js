const router = require('express').Router();
const multer = require('multer');
const crypto = require('crypto');
const { pool, query } = require('../../db');
const { auth } = require('../../middlewares/auth.middleware');
const { requireModuleAccess } = require('../../middlewares/module-access.middleware');
const cloudinary = require('cloudinary').v2;

// Permissões separadas no servidor; leitura compartilhada, escrita por setor.
const moduloModel = require('../modulos/modulo.model');
const principal = req => String(req.user?.perfil || '').toLowerCase() === 'administrador_principal';
const acesso = async (req,codigo) => principal(req) || await moduloModel.hasAccess(req.user.id,codigo);
router.use(auth, async (req,res,next) => {
 try {
  const rec=await acesso(req,'recebimento'),cpd=await acesso(req,'cpd');
  if(!rec&&!cpd) return res.status(403).json({error:'Sem acesso a CPD ou Recebimento.'});
  req.setoresNota={rec,cpd}; next();
 } catch(err){next(err)}
});
// Apenas leitura é compartilhada; ações específicas têm verificação no servidor.
const exigirSetor = (setor) => (req,res,next) => req.setoresNota?.[setor] ? next() : res.status(403).json({error:`A operação exige acesso ao módulo ${setor.toUpperCase()}.`});
const admin = req => ['administrador_principal','administrador'].includes(String(req.user?.perfil).toLowerCase());
const bad = (res, message, status=400) => res.status(status).json({ error: message });
const text = (v,n=200) => String(v??'').trim().slice(0,n);
const num = v => Number(v);
const configured = () => !!(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
function cloudConfig(){
  if (!configured()) throw new Error('Cloudinary não configurado no servidor.');
  cloudinary.config({cloud_name:process.env.CLOUDINARY_CLOUD_NAME,api_key:process.env.CLOUDINARY_API_KEY,api_secret:process.env.CLOUDINARY_API_SECRET,secure:true});
}
function asyncRoute(fn){return (req,res,next)=>Promise.resolve(fn(req,res)).catch(next)}
function validDate(x){return /^\d{4}-\d{2}-\d{2}$/.test(String(x||'')) && !Number.isNaN(Date.parse(x+'T12:00:00Z'))}
// V74.42 — Conferência de mercadorias. Não movimenta estoque nem lança NF no GZ.
const {parse:parseXmlConferencia}=require('./danfe.service');
const lista=(v)=>Array.isArray(v)?v:v?[v]:[];
const numeroPositivo=(v)=>Number.isFinite(Number(v))&&Number(v)>0;
async function dadosConferencia(c,id){
 const r=await c.query(`SELECT cf.*,u.nome AS responsavel_nome,a.nome AS liberada_por_nome
  FROM receb_conferencias cf JOIN usuarios u ON u.id=cf.responsavel_id
  LEFT JOIN usuarios a ON a.id=cf.liberada_por WHERE cf.nota_id=$1`,[id]);
 if(!r.rowCount)return null;
 const itens=await c.query(`SELECT i.*,COALESCE((SELECT json_agg(json_build_object('id',l.id,'lote',l.lote,'validade',to_char(l.validade,'YYYY-MM-DD'),'quantidade',l.quantidade,'caixas',l.caixas,'unidades_por_caixa',l.unidades_por_caixa,'avulsas',l.avulsas) ORDER BY l.id) FROM receb_conferencia_lotes l WHERE l.item_id=i.id),'[]'::json) AS lotes
  FROM receb_conferencia_itens i WHERE i.nota_id=$1 ORDER BY i.numero_item`,[id]);
 return {...r.rows[0],itens:itens.rows};
}
router.get('/notas/:id/conferencia',asyncRoute(async(req,res)=>{
 const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return bad(res,'Nota inválida.');
 const n=await query(`SELECT n.id,n.status,(SELECT xml_original FROM receb_xml_pendentes x WHERE x.recebido_nota_id=n.id AND x.xml_original IS NOT NULL LIMIT 1) AS xml_original,(SELECT chave FROM receb_xml_pendentes x WHERE x.recebido_nota_id=n.id AND x.xml_original IS NOT NULL LIMIT 1) AS chave_xml FROM receb_notas n WHERE n.id=$1`,[id]);
 if(!n.rowCount)return bad(res,'Nota não encontrada.',404);
 const conferencia=await dadosConferencia({query},id);
 res.set('Cache-Control','private, no-store');
 res.json({conferencia,possui_xml:!!n.rows[0].xml_original,chave_xml:n.rows[0].chave_xml,nota_status:n.rows[0].status,administrador:admin(req),usuario_id:req.user.id});
}));
router.post('/notas/:id/conferencia/iniciar',exigirSetor('rec'),asyncRoute(async(req,res)=>{
 const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return bad(res,'Nota inválida.');
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  const n=await c.query('SELECT id,status FROM receb_notas WHERE id=$1 FOR UPDATE',[id]);
  if(!n.rowCount){await c.query('ROLLBACK');return bad(res,'Nota não encontrada.',404)}
  if(n.rows[0].status!=='NAO_RECEBIDA_CPD'){await c.query('ROLLBACK');return bad(res,'A conferência deve começar na etapa Recebidas, antes do CPD.');}
  const existe=await c.query('SELECT nota_id FROM receb_conferencias WHERE nota_id=$1',[id]);
  if(existe.rowCount){await c.query('ROLLBACK');return bad(res,'Conferência já iniciada. Abra o registro existente.',409)}
  const xml=await c.query('SELECT xml_original FROM receb_xml_pendentes WHERE recebido_nota_id=$1 AND xml_original IS NOT NULL ORDER BY ultimo_sync DESC LIMIT 1',[id]);
  if(!xml.rowCount){await c.query('ROLLBACK');return bad(res,'Esta nota não possui XML integral vinculado. Não é seguro inventar itens ou quantidades. Anexe/regularize o XML antes de conferir.',409)}
  let inf;try{inf=parseXmlConferencia(xml.rows[0].xml_original).inf;}catch(e){await c.query('ROLLBACK');return bad(res,'XML integral inválido para conferência: '+e.message,422)}
  const itens=lista(inf.det);
  if(!itens.length||itens.length>1000){await c.query('ROLLBACK');return bad(res,'XML sem itens de produtos válidos ou acima do limite de 1.000 itens.',422)}
  await c.query('INSERT INTO receb_conferencias(nota_id,responsavel_id) VALUES($1,$2)',[id,req.user.id]);
  const linhas=[];
  for(let i=0;i<itens.length;i++){
   const prod=itens[i]?.prod||{};const qtd=Number(prod.qCom);
   if(!Number.isFinite(qtd)||qtd<0||!String(prod.xProd||'').trim())throw new Error('Item inválido no XML na posição '+(i+1));
   linhas.push({numero_item:Number(itens[i]['@_nItem'])||i+1,codigo:text(prod.cProd,70),ean:text(prod.cEAN,32),descricao:text(prod.xProd,300),unidade:text(prod.uCom,12)||'UN',quantidade_nf:qtd});
  }
  // Um único INSERT substitui centenas de consultas sequenciais na abertura.
  await c.query(`INSERT INTO receb_conferencia_itens(nota_id,numero_item,codigo,ean,descricao,unidade,quantidade_nf)
    SELECT $1,x.numero_item,x.codigo,x.ean,x.descricao,x.unidade,x.quantidade_nf
    FROM jsonb_to_recordset($2::jsonb) AS x(numero_item integer,codigo text,ean text,descricao text,unidade text,quantidade_nf numeric)`,[id,JSON.stringify(linhas)]);
  await c.query(`INSERT INTO receb_eventos(nota_id,usuario_id,acao,detalhes) VALUES($1,$2,'CONFERENCIA_INICIO',$3)`,[id,req.user.id,`Iniciada conferência com ${itens.length} item(ns) do XML`]);
  await c.query('COMMIT');res.status(201).json({ok:true,itens:itens.length});
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}));
router.put('/notas/:id/conferencia/itens/:itemId',exigirSetor('rec'),asyncRoute(async(req,res)=>{
 const id=Number(req.params.id),itemId=Number(req.params.itemId);
 if(!Number.isSafeInteger(id)||!Number.isSafeInteger(itemId))return bad(res,'Identificadores inválidos.');
 const body=req.body||{},lotes=body.lotes;
 if(typeof body.conferido!=='boolean'||!Array.isArray(lotes)||lotes.length>100)return bad(res,'Informe a confirmação do item e até 100 lotes/validades.');
 const ocorrencias=['NENHUMA','FALTA','EXCESSO','AVARIA','VALIDADE_CURTA','OUTRA'];
 if(!ocorrencias.includes(body.ocorrencia))return bad(res,'Tipo de ocorrência inválido.');
 let total=0;
 for(const l of lotes){
  if(!l||!numeroPositivo(l.quantidade)||!validDate(l.validade)||!/^\d{4}-\d{2}-\d{2}$/.test(String(l.validade))||new Date(l.validade+'T00:00:00Z').toISOString().slice(0,10)!==l.validade)return bad(res,'Cada lote exige quantidade positiva e validade válida.');
  if(l.caixas!==undefined||l.unidades_por_caixa!==undefined||l.avulsas!==undefined){
   const caixas=Number(l.caixas||0),porCaixa=Number(l.unidades_por_caixa||0),avulsas=Number(l.avulsas||0);
   if(!Number.isSafeInteger(caixas)||caixas<0||![porCaixa,avulsas].every(n=>Number.isFinite(n)&&n>=0)||(caixas>0&&porCaixa<=0)||Math.abs(Number(l.quantidade)-(caixas*porCaixa+avulsas))>0.00011)return bad(res,'Composição de caixas inválida.');
  }
  total+=Number(l.quantidade);
 }
 if(!Number.isFinite(total)||total>100000000)return bad(res,'Quantidade conferida inválida.');
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  const conf=await c.query('SELECT * FROM receb_conferencias WHERE nota_id=$1 FOR UPDATE',[id]);
  if(!conf.rowCount){await c.query('ROLLBACK');return bad(res,'Inicie a conferência primeiro.',404)}
  if(conf.rows[0].status!=='EM_ANDAMENTO'){await c.query('ROLLBACK');return bad(res,'Conferência aguardando aprovação ou já liberada.');}
  if(conf.rows[0].responsavel_id!==req.user.id&&!admin(req)){await c.query('ROLLBACK');return bad(res,'Somente o conferente responsável pode editar seus itens.',403)}
  const item=await c.query('SELECT * FROM receb_conferencia_itens WHERE id=$1 AND nota_id=$2 FOR UPDATE',[itemId,id]);
  if(!item.rowCount){await c.query('ROLLBACK');return bad(res,'Item não encontrado.',404)}
  const esperado=Number(item.rows[0].quantidade_nf);
  if(body.conferido&&Math.abs(esperado-total)>0.0001&&body.ocorrencia==='NENHUMA'){await c.query('ROLLBACK');return bad(res,'Há diferença de quantidade: selecione FALTA ou EXCESSO e descreva a ocorrência.');}
  if(body.conferido&&lotes.some(l=>l.validade < new Date().toISOString().slice(0,10))&&body.ocorrencia==='NENHUMA'){await c.query('ROLLBACK');return bad(res,'Existe produto vencido: registre ocorrência e justificativa.');}
  if(body.conferido&&body.ocorrencia!=='NENHUMA'&&text(body.observacao,1000).length<5){await c.query('ROLLBACK');return bad(res,'Descreva a ocorrência (mínimo de 5 caracteres).');}
  if(body.conferido&&total>esperado+0.0001&&body.ocorrencia==='FALTA'){await c.query('ROLLBACK');return bad(res,'Quantidade acima da nota não pode ser classificada como falta.');}
  if(body.conferido&&total<esperado-0.0001&&body.ocorrencia==='EXCESSO'){await c.query('ROLLBACK');return bad(res,'Quantidade abaixo da nota não pode ser classificada como excesso.');}
  const anteriores=await c.query(`SELECT lote,to_char(validade,'YYYY-MM-DD') AS validade,quantidade,caixas,unidades_por_caixa,avulsas FROM receb_conferencia_lotes WHERE item_id=$1 ORDER BY id`,[itemId]);
  await c.query('DELETE FROM receb_conferencia_lotes WHERE item_id=$1',[itemId]);
  for(const l of lotes)await c.query('INSERT INTO receb_conferencia_lotes(item_id,lote,validade,quantidade,caixas,unidades_por_caixa,avulsas) VALUES($1,$2,$3,$4,$5,$6,$7)',[itemId,text(l.lote,90),l.validade,Number(l.quantidade),Number(l.caixas||0),Number(l.unidades_por_caixa||0),l.avulsas===undefined?Number(l.quantidade):Number(l.avulsas)]);
  await c.query('UPDATE receb_conferencia_itens SET conferido=$2,ocorrencia=$3,observacao=$4,atualizado_por=$5,atualizado_em=now() WHERE id=$1',[itemId,body.conferido,body.ocorrencia,text(body.observacao,1000),req.user.id]);
  await c.query('INSERT INTO receb_conferencia_alteracoes(nota_id,item_id,usuario_id,anterior,atual) VALUES($1,$2,$3,$4::jsonb,$5::jsonb)',[
    id,itemId,req.user.id,
    JSON.stringify({conferido:item.rows[0].conferido,ocorrencia:item.rows[0].ocorrencia,observacao:item.rows[0].observacao,lotes:anteriores.rows}),
    JSON.stringify({conferido:body.conferido,ocorrencia:body.ocorrencia,observacao:text(body.observacao,1000),lotes})]);
  await c.query('UPDATE receb_conferencias SET atualizada_em=now() WHERE nota_id=$1',[id]);
  await c.query(`INSERT INTO receb_eventos(nota_id,usuario_id,acao,detalhes) VALUES($1,$2,'CONFERENCIA_ITEM',$3)`,[id,req.user.id,`Item ${item.rows[0].numero_item}: ${total} ${item.rows[0].unidade}; ${lotes.length} lote(s); ${body.ocorrencia}; confirmado=${body.conferido}`]);
  await c.query('COMMIT');res.json({ok:true});
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}));
router.post('/notas/:id/conferencia/concluir',exigirSetor('rec'),asyncRoute(async(req,res)=>{
 const id=Number(req.params.id),c=await pool.connect();
 try{
  await c.query('BEGIN');
  const conf=await c.query('SELECT * FROM receb_conferencias WHERE nota_id=$1 FOR UPDATE',[id]);
  if(!conf.rowCount){await c.query('ROLLBACK');return bad(res,'Conferência não encontrada.',404)}
  if(conf.rows[0].status!=='EM_ANDAMENTO'){await c.query('ROLLBACK');return bad(res,'Conferência já concluída.');}
  if(conf.rows[0].responsavel_id!==req.user.id&&!admin(req)){await c.query('ROLLBACK');return bad(res,'Somente o responsável pode concluir.',403)}
  const itens=await c.query(`SELECT i.*,COALESCE((SELECT SUM(l.quantidade) FROM receb_conferencia_lotes l WHERE l.item_id=i.id),0) AS recebido FROM receb_conferencia_itens i WHERE i.nota_id=$1`,[id]);
  if(!itens.rowCount||itens.rows.some(i=>!i.conferido)){await c.query('ROLLBACK');return bad(res,'Todos os itens devem ser conferidos e salvos antes da conclusão.');}
  const problemas=itens.rows.filter(i=>i.ocorrencia!=='NENHUMA'||Math.abs(Number(i.recebido)-Number(i.quantidade_nf))>0.0001);
  const status=problemas.length?'AGUARDANDO_SUPERVISOR':'LIBERADA';
  // Conversões explícitas: status é VARCHAR(30), liberada_por é INTEGER.
  // Os casts no CASE evitam erros 42P08 e 42804 do PostgreSQL.
  await c.query(`UPDATE receb_conferencias
    SET status=$2::varchar(30),
        concluida_em=now(),
        liberada_em=CASE WHEN $2::varchar(30)='LIBERADA' THEN now() ELSE NULL::timestamptz END,
        liberada_por=CASE WHEN $2::varchar(30)='LIBERADA' THEN $3::integer ELSE NULL::integer END,
        atualizada_em=now()
    WHERE nota_id=$1::bigint`,[id,status,req.user.id]);
  await c.query(`INSERT INTO receb_eventos(nota_id,usuario_id,acao,detalhes) VALUES($1,$2,$3,$4)`,[id,req.user.id,problemas.length?'CONFERENCIA_DIVERGENCIA':'CONFERENCIA_LIBERADA',problemas.length?`${problemas.length} item(ns) com divergência; aguardando supervisor`:'Itens conferidos sem divergência; liberada para fluxo do CPD (não é lançamento no GZ)']);
  await c.query('COMMIT');res.json({ok:true,status,divergencias:problemas.length});
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}));
router.post('/notas/:id/conferencia/aprovar',exigirSetor('cpd'),asyncRoute(async(req,res)=>{
 if(!admin(req))return bad(res,'Somente administradores podem aprovar divergências nesta versão.',403);
 const id=Number(req.params.id),justificativa=text(req.body.justificativa,1000);
 if(justificativa.length<10)return bad(res,'Informe justificativa de pelo menos 10 caracteres.');
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  const cf=await c.query('SELECT * FROM receb_conferencias WHERE nota_id=$1 FOR UPDATE',[id]);
  if(!cf.rowCount||cf.rows[0].status!=='AGUARDANDO_SUPERVISOR'){await c.query('ROLLBACK');return bad(res,'Não existe conferência aguardando aprovação.');}
  await c.query(`UPDATE receb_conferencias SET status='LIBERADA',liberada_por=$2::integer,liberada_em=now(),observacao=$3::text,atualizada_em=now() WHERE nota_id=$1::bigint`,[id,req.user.id,justificativa]);
  await c.query(`INSERT INTO receb_eventos(nota_id,usuario_id,acao,detalhes) VALUES($1,$2,'CONFERENCIA_APROVADA',$3)`,[id,req.user.id,justificativa]);
  await c.query('COMMIT');res.json({ok:true,status:'LIBERADA'});
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}));

router.get('/resumo',asyncRoute(async(req,res)=>{
 const [n,c] = await Promise.all([
  query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE cpd_recebido_em IS NULL)::int AS aguardando, COUNT(*) FILTER (WHERE status='PRODUTOS_CADASTRAR')::int AS cadastro, COUNT(*) FILTER (WHERE status='LANCADA')::int AS lancadas FROM receb_notas WHERE recebido_em::date=(now() AT TIME ZONE 'America/Fortaleza')::date`),
  query(`SELECT categoria, COALESCE(SUM(quantidade),0)::int AS total FROM receb_caminhoes WHERE dia=(now() AT TIME ZONE 'America/Fortaleza')::date GROUP BY categoria`)
 ]);
 res.json({notas:n.rows[0],caminhoes:c.rows});
}));
// V67.5: quadro por etapas com filtros de data e paginação independentes.
router.get('/notas/painel',asyncRoute(async(req,res)=>{
 const inicio=text(req.query.inicio,10),fim=text(req.query.fim,10),busca=text(req.query.busca,100);
 if(!validDate(inicio)||!validDate(fim)||inicio>fim)return bad(res,'Informe um período válido (data inicial e final).');
 const grupos={
  recebidas:"n.status='NAO_RECEBIDA_CPD' AND cf.status IS NULL",
  conferencia:"n.status='NAO_RECEBIDA_CPD' AND cf.status IN ('EM_ANDAMENTO','AGUARDANDO_SUPERVISOR')",
  cpd:"(n.status='RECEBIDA_CPD' OR (n.status='NAO_RECEBIDA_CPD' AND n.enviado_cpd_em IS NOT NULL AND cf.status='LIBERADA'))",
  pendencias:"(n.status IN ('PRODUTOS_CADASTRAR','DIVERGENCIA') OR (n.status='NAO_RECEBIDA_CPD' AND cf.status='AGUARDANDO_SUPERVISOR'))",
  lancadas:"n.status='LANCADA'",
  fila:"n.status='NAO_RECEBIDA_CPD' AND n.enviado_cpd_em IS NULL AND (cf.status IS NULL OR cf.status='EM_ANDAMENTO')",
  pronta:"n.status='NAO_RECEBIDA_CPD' AND n.enviado_cpd_em IS NULL AND cf.status='LIBERADA'"
 };
 const limite=8;
 // Datas em intervalo, sem converter a coluna: permite aproveitar índice recebido_em.
 const params=[inicio,fim,'%'+busca+'%'];
 const filtro=`n.recebido_em >= ($1::date::timestamp AT TIME ZONE 'America/Fortaleza')
  AND n.recebido_em < (($2::date + 1)::timestamp AT TIME ZONE 'America/Fortaleza')
  AND (n.fornecedor ILIKE $3 OR n.numero ILIKE $3 OR n.codigo_fornecedor ILIKE $3)`;
 // Uma consulta de contadores para as quatro colunas, evitando quatro COUNTs independentes.
 const contagens=await query(`SELECT
  COUNT(*) FILTER (WHERE ${grupos.recebidas})::int AS recebidas,
  COUNT(*) FILTER (WHERE ${grupos.conferencia})::int AS conferencia,
  COUNT(*) FILTER (WHERE ${grupos.cpd})::int AS cpd,
  COUNT(*) FILTER (WHERE ${grupos.pendencias})::int AS pendencias,
  COUNT(*) FILTER (WHERE n.status='LANCADA')::int AS lancadas,
  COUNT(*) FILTER (WHERE ${grupos.fila})::int AS fila,
  COUNT(*) FILTER (WHERE ${grupos.pronta})::int AS pronta
  FROM receb_notas n LEFT JOIN receb_conferencias cf ON cf.nota_id=n.id WHERE ${filtro}`,params);
 const counts=contagens.rows[0];
 const resultado={inicio,fim,limite,grupos:{}};
 // Máximo de 8 notas por coluna. Duplicatas, anexos e histórico somente ao abrir nota.
 await Promise.all(Object.entries(grupos).map(async([chave,condicao])=>{
  const quantidade=Number(counts[chave]||0);
  const paginas=Math.max(1,Math.ceil(quantidade/limite));
  const solicitada=Math.min(100000,Math.max(1,parseInt(req.query['pagina_'+chave],10)||1));
  const pagina=Math.min(solicitada,paginas);
  if(!quantidade){resultado.grupos[chave]={total:0,pagina:1,paginas:1,itens:[]};return;}
  const itens=await query(`SELECT n.id,n.codigo_fornecedor,n.fornecedor,n.numero,n.serie,n.valor,
    n.origem,n.recebido_em,n.recebido_por,n.status,n.enviado_cpd_em,n.enviado_cpd_por,n.devolucao_cpd_motivo,n.cpd_recebido_em,n.cpd_recebido_por,
    n.pendencia,n.observacao,n.lancamento_origem,cf.status AS conferencia_status,cu.nome AS conferente_nome,u.nome AS recebido_por_nome,c.nome AS cpd_por_nome
    FROM receb_notas n
    JOIN usuarios u ON u.id=n.recebido_por
    LEFT JOIN usuarios c ON c.id=n.cpd_recebido_por
    LEFT JOIN receb_conferencias cf ON cf.nota_id=n.id
    LEFT JOIN usuarios cu ON cu.id=cf.responsavel_id
    WHERE ${filtro} AND (${condicao})
    ORDER BY n.recebido_em DESC,n.id DESC LIMIT $4 OFFSET $5`,
    [...params,limite,(pagina-1)*limite]);
  resultado.grupos[chave]={total:quantidade,pagina,paginas,itens:itens.rows};
 }));
 res.set('Cache-Control','private, no-store');
 res.json(resultado);
}));
// Carregamento sob demanda: dados completos somente após abrir uma nota.
router.get('/notas/:id/detalhe',asyncRoute(async(req,res)=>{
 const id=Number(req.params.id);
 if(!Number.isSafeInteger(id)||id<1)return bad(res,'Nota inválida.');
 const r=await query(`SELECT n.*,u.nome AS recebido_por_nome,c.nome AS cpd_por_nome,
  (SELECT COALESCE(json_agg(json_build_object('id',d.id,'numero',d.numero,
     'vencimento',d.vencimento,'valor',d.valor) ORDER BY d.vencimento),'[]'::json)
   FROM receb_duplicatas d WHERE d.nota_id=n.id) AS duplicatas
  FROM receb_notas n JOIN usuarios u ON u.id=n.recebido_por
  LEFT JOIN usuarios c ON c.id=n.cpd_recebido_por WHERE n.id=$1`,[id]);
 if(!r.rowCount)return bad(res,'Nota não encontrada.',404);
 res.set('Cache-Control','private, no-store');
 res.json(r.rows[0]);
}));
router.get('/notas',asyncRoute(async(req,res)=>{
 const filtros=[]; const params=[];
 if(req.query.status){params.push(text(req.query.status,40)); filtros.push(`n.status=$${params.length}`)}
 if(req.query.busca){params.push('%'+text(req.query.busca,100)+'%'); filtros.push(`(n.fornecedor ILIKE $${params.length} OR n.numero ILIKE $${params.length} OR n.codigo_fornecedor ILIKE $${params.length})`)}
 if(req.query.dia && validDate(req.query.dia)){params.push(req.query.dia); filtros.push(`(n.recebido_em AT TIME ZONE 'America/Fortaleza')::date=$${params.length}::date`)}
 const r=await query(`SELECT n.*, u.nome AS recebido_por_nome, c.nome AS cpd_por_nome, l.nome AS lancado_por_nome,
 (SELECT COALESCE(json_agg(json_build_object('id',d.id,'numero',d.numero,'vencimento',d.vencimento,'valor',d.valor) ORDER BY d.vencimento), '[]'::json) FROM receb_duplicatas d WHERE d.nota_id=n.id) AS duplicatas,
 (SELECT COUNT(*)::int FROM receb_anexos a WHERE a.nota_id=n.id) AS anexos
 FROM receb_notas n JOIN usuarios u ON u.id=n.recebido_por LEFT JOIN usuarios c ON c.id=n.cpd_recebido_por LEFT JOIN usuarios l ON l.id=n.lancado_por
 ${filtros.length?'WHERE '+filtros.join(' AND '):''} ORDER BY n.recebido_em DESC LIMIT 300`,params);
 res.json(r.rows);
}));
router.post('/notas',exigirSetor('rec'),asyncRoute(async(req,res)=>{
 const b=req.body||{};
 const codigo=text(b.codigo_fornecedor,40), fornecedor=text(b.fornecedor,160), numero=text(b.numero,40), serie=text(b.serie,15);
 const valor=num(b.valor);
 if(!fornecedor||!numero||!Number.isFinite(valor)||valor<=0)return bad(res,'Informe nome do fornecedor, número e valor positivo da nota. O código do fornecedor é opcional.');
 if(!['PAPEL','MENSAGEM'].includes(b.origem))return bad(res,'Selecione papel ou mensagem.');
 const duplicatas=Array.isArray(b.duplicatas)?b.duplicatas:[];
 if(!duplicatas.length || duplicatas.length>24)return bad(res,'Informe de 1 a 24 duplicatas/vencimentos.');
 if(duplicatas.some(d=>!validDate(d.vencimento)||!Number.isFinite(num(d.valor))||num(d.valor)<=0))return bad(res,'Existem duplicatas com vencimento ou valor inválido.');
 const soma=duplicatas.reduce((s,d)=>s+Math.round(num(d.valor)*100),0);
 if(Math.abs(soma-Math.round(valor*100))>1)return bad(res,'A soma das duplicatas deve corresponder ao valor da nota.');
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const r=await client.query(`INSERT INTO receb_notas(codigo_fornecedor,fornecedor,numero,serie,valor,origem,recebido_por,observacao) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[codigo,fornecedor,numero,serie,valor,b.origem,req.user.id,text(b.observacao,1500)]);
  for(let i=0;i<duplicatas.length;i++){const d=duplicatas[i];await client.query(`INSERT INTO receb_duplicatas(nota_id,numero,vencimento,valor) VALUES($1,$2,$3,$4)`,[r.rows[0].id,text(d.numero||String(i+1),30),d.vencimento,num(d.valor)])}
  await client.query(`INSERT INTO receb_eventos(nota_id,usuario_id,acao,detalhes) VALUES($1,$2,'CADASTRO',$3)`,[r.rows[0].id,req.user.id,'Nota registrada no recebimento']);
  await client.query('COMMIT'); res.status(201).json(r.rows[0]);
 }catch(e){await client.query('ROLLBACK');if(e.code==='23505')return bad(res,'Já existe uma nota com este fornecedor, número e série.',409);throw e}finally{client.release()}
}));
router.get('/cpd/perfil',asyncRoute(async(req,res)=>{
 res.json({autorizado:!!req.setoresNota.cpd,administrador:admin(req),rec:!!req.setoresNota.rec});
}));
router.post('/cpd/configurar',exigirSetor('cpd'),asyncRoute(async(req,res)=>{
 return res.status(410).json({error:'PIN desativado. Gerencie acessos em Administração → Módulos.'});
}));
router.get('/usuarios',exigirSetor('cpd'),asyncRoute(async(req,res)=>{
 if(!admin(req))return bad(res,'Acesso restrito.',403);
 const r=await query('SELECT id,nome,email FROM usuarios WHERE ativo=TRUE ORDER BY nome');res.json(r.rows);
}));
// V74.53 — handoff explícito entre setores. A conferência não confirma entrega ao CPD.
router.post('/notas/:id/enviar-cpd',exigirSetor('rec'),asyncRoute(async(req,res)=>{
 const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return bad(res,'Nota inválida.');
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  const n=await c.query('SELECT id,status,enviado_cpd_em,cpd_recebido_em FROM receb_notas WHERE id=$1 FOR UPDATE',[id]);
  if(!n.rowCount){await c.query('ROLLBACK');return bad(res,'Nota não encontrada.',404)}
  if(n.rows[0].status!=='NAO_RECEBIDA_CPD'||n.rows[0].enviado_cpd_em||n.rows[0].cpd_recebido_em){await c.query('ROLLBACK');return bad(res,'Esta nota já foi enviada ou não está no Recebimento.',409)}
  const cf=await c.query('SELECT status FROM receb_conferencias WHERE nota_id=$1',[id]);
  if(!cf.rowCount||cf.rows[0].status!=='LIBERADA'){await c.query('ROLLBACK');return bad(res,'Conclua e libere a conferência antes de enviar ao CPD.',409)}
  await c.query('UPDATE receb_notas SET enviado_cpd_em=now(),enviado_cpd_por=$2::integer,devolucao_cpd_motivo=NULL,atualizado_em=now() WHERE id=$1',[id,req.user.id]);
  await c.query("INSERT INTO receb_eventos(nota_id,usuario_id,acao,detalhes) VALUES($1,$2,'ENVIADA_CPD','Conferência concluída; documentação encaminhada. Aguardando confirmação do CPD.')",[id,req.user.id]);
  await c.query('COMMIT');res.json({ok:true,estado:'AGUARDANDO_CPD'});
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}));
router.post('/notas/:id/devolver-recebimento',exigirSetor('cpd'),asyncRoute(async(req,res)=>{
 const id=Number(req.params.id),motivo=text(req.body?.motivo,1500);
 if(!Number.isSafeInteger(id)||id<1)return bad(res,'Nota inválida.');
 if(motivo.length<10)return bad(res,'Informe o motivo da devolução com pelo menos 10 caracteres.');
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  const n=await c.query('SELECT * FROM receb_notas WHERE id=$1 FOR UPDATE',[id]);
  if(!n.rowCount){await c.query('ROLLBACK');return bad(res,'Nota não encontrada.',404)}
  if(n.rows[0].status!=='NAO_RECEBIDA_CPD'||!n.rows[0].enviado_cpd_em||n.rows[0].cpd_recebido_em){await c.query('ROLLBACK');return bad(res,'A devolução só é permitida antes da confirmação do CPD.',409)}
  // Reabre o mesmo registro de conferência preservando itens, lotes e auditoria.
  const cf=await c.query('SELECT status FROM receb_conferencias WHERE nota_id=$1 FOR UPDATE',[id]);
  if(!cf.rowCount||cf.rows[0].status!=='LIBERADA'){await c.query('ROLLBACK');return bad(res,'Conferência sem liberação válida.',409)}
  await c.query("UPDATE receb_conferencias SET status='EM_ANDAMENTO',concluida_em=NULL,liberada_em=NULL,liberada_por=NULL,atualizada_em=now() WHERE nota_id=$1",[id]);
  await c.query('UPDATE receb_notas SET enviado_cpd_em=NULL,enviado_cpd_por=NULL,devolucao_cpd_motivo=$2::text,atualizado_em=now() WHERE id=$1',[id,motivo]);
  await c.query("INSERT INTO receb_eventos(nota_id,usuario_id,acao,detalhes) VALUES($1,$2,'DEVOLVIDA_RECEBIMENTO',$3)",[id,req.user.id,motivo]);
  await c.query('COMMIT');res.json({ok:true,estado:'DEVOLVIDA_RECEBIMENTO'});
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}));
router.post('/notas/:id/acao',exigirSetor('cpd'),asyncRoute(async(req,res)=>{
 const id=Number(req.params.id),acao=text(req.body.acao,32);
 if(!Number.isInteger(id)||!['RECEBER_CPD','PENDENCIA','LANCAR','DIVERGENCIA','RESOLVER'].includes(acao))return bad(res,'Ação inválida.');
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  const n=await c.query('SELECT * FROM receb_notas WHERE id=$1 FOR UPDATE',[id]);
  if(!n.rowCount){await c.query('ROLLBACK');return bad(res,'Nota não encontrada.',404)}
  const nota=n.rows[0],obs=text(req.body.observacao,1500);
  // V74.42: notas XML com conferência aberta não seguem ao CPD antes da liberação.
  if(['RECEBER_CPD','LANCAR'].includes(acao)){
   const conf=await c.query('SELECT status FROM receb_conferencias WHERE nota_id=$1',[id]);
   if(conf.rowCount&&conf.rows[0].status!=='LIBERADA'){
    await c.query('ROLLBACK');return bad(res,'Conclua a conferência e obtenha aprovação das divergências antes de avançar ao CPD.',409);
   }
  }

  if(acao==='RECEBER_CPD' && (!nota.enviado_cpd_em || nota.status!=='NAO_RECEBIDA_CPD')){await c.query('ROLLBACK');return bad(res,'Aguarde o Recebimento enviar a nota antes de confirmar a entrega.',409);}
  if(acao==='RECEBER_CPD' && nota.cpd_recebido_em){await c.query('ROLLBACK');return bad(res,'CPD já confirmou o recebimento.');}
  if(acao!=='RECEBER_CPD' && !nota.cpd_recebido_em){await c.query('ROLLBACK');return bad(res,'Confirme primeiro o recebimento pelo CPD.');}
  if(nota.status==='LANCADA' && acao!=='RECEBER_CPD'){await c.query('ROLLBACK');return bad(res,'Nota já lançada.');}
  if(['PENDENCIA','DIVERGENCIA'].includes(acao) && obs.length<5){await c.query('ROLLBACK');return bad(res,'Informe a descrição da pendência.');}
  const status={RECEBER_CPD:'RECEBIDA_CPD',PENDENCIA:'PRODUTOS_CADASTRAR',LANCAR:'LANCADA',DIVERGENCIA:'DIVERGENCIA',RESOLVER:'RECEBIDA_CPD'}[acao];
  await c.query(`UPDATE receb_notas SET status=$2::varchar, cpd_recebido_em=CASE WHEN $3::text='RECEBER_CPD' THEN now() ELSE cpd_recebido_em END,cpd_recebido_por=CASE WHEN $3::text='RECEBER_CPD' THEN $4::integer ELSE cpd_recebido_por END,lancado_em=CASE WHEN $3::text='LANCAR' THEN now() ELSE lancado_em END,lancamento_origem=CASE WHEN $3::text='LANCAR' THEN 'MANUAL' ELSE lancamento_origem END,lancado_por=CASE WHEN $3::text='LANCAR' THEN $4::integer ELSE lancado_por END,pendencia=CASE WHEN $3::text IN ('PENDENCIA','DIVERGENCIA') THEN $5::text WHEN $3::text='RESOLVER' THEN '' ELSE pendencia END,atualizado_em=now() WHERE id=$1`,[id,status,acao,req.user.id,obs]);
  await c.query('INSERT INTO receb_eventos(nota_id,usuario_id,acao,detalhes) VALUES($1,$2,$3,$4)',[id,req.user.id,acao,obs]);
  await c.query('COMMIT');res.json({ok:true,status});
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}));
router.get('/notas/:id/eventos',asyncRoute(async(req,res)=>{
 const r=await query("SELECT e.*,COALESCE(u.nome,'Sistema automático') AS usuario FROM receb_eventos e LEFT JOIN usuarios u ON u.id=e.usuario_id WHERE e.nota_id=$1 ORDER BY e.criado_em DESC",[req.params.id]);res.json(r.rows);
}));
router.get('/caminhoes',asyncRoute(async(req,res)=>{
 const dia=validDate(req.query.dia)?req.query.dia:null;
 const r=await query(`SELECT c.*,u.nome AS registrado_por_nome FROM receb_caminhoes c JOIN usuarios u ON u.id=c.registrado_por WHERE c.dia=COALESCE($1::date,(now() AT TIME ZONE 'America/Fortaleza')::date) ORDER BY c.criado_em DESC`,[dia]);res.json(r.rows);
}));
router.post('/caminhoes',exigirSetor('rec'),asyncRoute(async(req,res)=>{
 const cat=req.body.categoria,quant=Number(req.body.quantidade),dia=req.body.dia;
 if(!['MERCEARIA','HORTIFRUTI','FRIOS'].includes(cat)||!Number.isInteger(quant)||quant<1||quant>100||!validDate(dia))return bad(res,'Informe data, setor e quantidade de caminhões válida.');
 const r=await query('INSERT INTO receb_caminhoes(dia,categoria,quantidade,registrado_por,observacao) VALUES($1,$2,$3,$4,$5) RETURNING *',[dia,cat,quant,req.user.id,text(req.body.observacao,350)]);res.status(201).json(r.rows[0]);
}));
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:8*1024*1024,files:1},fileFilter:(req,file,cb)=>cb(null,['image/jpeg','image/png','image/webp','application/pdf'].includes(file.mimetype))});
router.post('/notas/:id/anexos',exigirSetor('rec'),upload.single('arquivo'),asyncRoute(async(req,res)=>{
 if(!req.file)return bad(res,'Envie uma imagem JPG, PNG, WebP ou PDF de até 8 MB.');
 const id=Number(req.params.id);if(!Number.isInteger(id))return bad(res,'Nota inválida.');
 const existe=await query('SELECT id FROM receb_notas WHERE id=$1',[id]);if(!existe.rowCount)return bad(res,'Nota não encontrada.',404);
 if(!configured())return bad(res,'Configure as credenciais Cloudinary no servidor antes de anexar.',503);
 cloudConfig();const tipo=req.file.mimetype==='application/pdf'?'raw':'image';
 const publicId='recebimento/nota_'+id+'/'+crypto.randomUUID();
 const response=await new Promise((resolve,reject)=>{
  const stream=cloudinary.uploader.upload_stream({public_id:publicId,resource_type:tipo,type:'authenticated',overwrite:false},(err,result)=>err?reject(err):resolve(result));
  stream.end(req.file.buffer);
 });
 try{
 const r=await query('INSERT INTO receb_anexos(nota_id,usuario_id,public_id,resource_type,formato,nome_original,bytes) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,nome_original,bytes,criado_em',[id,req.user.id,response.public_id,tipo,response.format||'pdf',text(req.file.originalname,200),req.file.size]);
 await query('INSERT INTO receb_eventos(nota_id,usuario_id,acao,detalhes) VALUES($1,$2,$3,$4)',[id,req.user.id,'ANEXO',text(req.file.originalname,200)]);
 res.status(201).json(r.rows[0]);
 }catch(e){await cloudinary.uploader.destroy(response.public_id,{resource_type:tipo,type:'authenticated'}).catch(()=>{});throw e}
}));
router.get('/notas/:id/anexos',asyncRoute(async(req,res)=>{
 const r=await query('SELECT id,nome_original,bytes,criado_em FROM receb_anexos WHERE nota_id=$1 ORDER BY id DESC',[req.params.id]);res.json(r.rows);
}));
router.get('/anexos/:id/abrir',asyncRoute(async(req,res)=>{
 const r=await query('SELECT * FROM receb_anexos WHERE id=$1',[req.params.id]);if(!r.rowCount)return bad(res,'Arquivo inexistente.',404);
 if(!configured())return bad(res,'Cloudinary não configurado.',503);
 cloudConfig();const a=r.rows[0];
 // URL assinada temporária: não expomos arquivos por links públicos.
 const url=cloudinary.utils.private_download_url(a.public_id,a.formato,{resource_type:a.resource_type,type:'authenticated',expires_at:Math.floor(Date.now()/1000)+300,attachment:false});
 res.json({url,expira_em_segundos:300});
}));
router.use((err,req,res,next)=>{
 if(err instanceof multer.MulterError)return bad(res,'Falha no upload: '+err.message);
 console.error('Recebimento V67:',err);
 return bad(res,'Falha ao processar a operação. Verifique o servidor.',500);
});
module.exports=router;
