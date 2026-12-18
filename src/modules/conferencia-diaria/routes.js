'use strict';
const express=require('express'),crypto=require('crypto'),multer=require('multer'),pdf=require('pdf-parse');
const {pool,query}=require('../../db');
const {auth}=require('../../middlewares/auth.middleware');
const {requireModuleAccess}=require('../../middlewares/module-access.middleware');
const {parse}=require('./parser');
const {consultarLote}=require('./preco-atual.service');
const router=express.Router();
// MercoFlex emite estes PDFs em A4 retrato com TODOS os textos girados 90 graus.
// Agrupar apenas pelo Y (como PDFs comuns) une produtos diferentes na mesma linha.
// Aqui detectamos a orientação pelo vetor da fonte, reconstruindo linhas pelo eixo
// correto, mantendo códigos, descrição, preços, datas e usuário na ordem da tabela.
async function renderPage(page){
 const content=await page.getTextContent({normalizeWhitespace:false,disableCombineTextItems:false});
 const items=content.items.filter(i=>typeof i.str==='string'&&i.str.trim());
 const rotated=items.filter(i=>Math.abs(i.transform?.[1]||0)>Math.abs(i.transform?.[0]||0)).length>items.length/2;
 const rows=[];
 for(const item of items){
   const x=item.transform[4],y=item.transform[5];
   // Girado: a linha é identificada por X, o conteúdo percorre Y em ordem inversa.
   const rowPosition=rotated?x:y;
   let row=rows.find(r=>Math.abs(r.pos-rowPosition)<2.2);
   if(!row){row={pos:rowPosition,items:[]};rows.push(row)}
   row.items.push({x,y,width:item.width||0,text:item.str});
 }
 rows.sort((a,b)=>rotated?a.pos-b.pos:b.pos-a.pos);
 return rows.map(row=>{
   const ordered=row.items.sort((a,b)=>rotated?a.y-b.y:a.x-b.x);
   let output='',end=null;
   for(const t of ordered){
     const start=rotated?t.y:t.x;
     const gap=end===null?0:start-end;
     if(end!==null)output+=gap>2?' '.repeat(Math.min(34,Math.max(1,Math.round(gap/2.5)))):' ';
     output+=t.text.trim();end=start+t.width;
   }
   return output.trim();
 }).join('\n');
}

router.use(auth,requireModuleAccess('conferencia_diaria'));
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
function fail(msg,code=400){const e=Error(msg);e.status=code;throw e}
function day(v){if(!/^\d{4}-\d{2}-\d{2}$/.test(String(v))||new Date(`${v}T12:00:00Z`).toISOString().slice(0,10)!==v)fail('Data inválida.');return v}
function ident(v){if(!/^\d+$/.test(String(v))||Number(v)<1)fail('Identificador inválido.');return Number(v)}
const types=['alterados','entrando','saindo'];
// Senha local do módulo, configurada em primeiro acesso pelo administrador principal.
// Hash com salt aleatório; nenhuma senha é armazenada em texto puro.
const isPrincipal=req=>String(req.user?.perfil||'').toLowerCase()==='administrador_principal';
const attempts=new Map();
const hashPassword=senha=>{const salt=crypto.randomBytes(16).toString('hex');return `scrypt:${salt}:${crypto.scryptSync(senha,salt,64).toString('hex')}`};
const matches=(senha,stored)=>{try{const [algo,salt,hex]=String(stored||'').split(':');if(algo!=='scrypt'||!salt||!hex)return false;const expected=Buffer.from(hex,'hex');const actual=crypto.scryptSync(senha,salt,expected.length);return crypto.timingSafeEqual(actual,expected)}catch{return false}};
const authKey=req=>`${req.user.id}:${req.ip}`;
function throttle(req){const v=attempts.get(authKey(req));if(v&&v.until>Date.now())fail('Muitas tentativas. Tente novamente em alguns minutos.',429)}
function markFailure(req){const key=authKey(req),prev=attempts.get(key)||{count:0,until:0};const count=prev.until>Date.now()?prev.count+1:prev.count+1;attempts.set(key,{count,until:count>=5?Date.now()+5*60*1000:0});if(attempts.size>2000)attempts.clear()}
function clearFailure(req){attempts.delete(authKey(req))}
const config=async()=>{const r=await query('SELECT senha_hash, atualizado_em FROM cd_config WHERE id=1');return r.rows[0]||null};
function principalOnly(req,res,next){if(!isPrincipal(req))return res.status(403).json({error:'Esta ação é exclusiva do administrador principal do Manaíra Board.'});next()}
function validPassword(p){if(typeof p!=='string'||p.length===0||p.length>128)fail('Informe uma senha com até 128 caracteres.');return p}
async function checkAdmin(req){throttle(req);const c=await config();if(!c)fail('A senha administrativa ainda não foi configurada.',409);const received=String(req.get('X-Conferencia-Senha')||'');if(!matches(received,c.senha_hash)){markFailure(req);fail('Senha administrativa incorreta.',403)}clearFailure(req)}
const admin=(req,res,next)=>{checkAdmin(req).then(()=>next()).catch(next)};
router.get('/admin/estado',wrap(async(req,res)=>{const c=await config();res.set('Cache-Control','no-store');res.json({configurada:!!c,administrador_principal:isPrincipal(req),atualizada_em:c?.atualizado_em||null})}));
router.post('/admin/configurar',principalOnly,wrap(async(req,res)=>{
 const senha=validPassword(req.body?.senha);
 const r=await query('INSERT INTO cd_config(id,senha_hash,alterado_por) VALUES(1,$1,$2) ON CONFLICT (id) DO NOTHING RETURNING id',[hashPassword(senha),req.user.id]);
 if(!r.rowCount)fail('Senha já cadastrada. Utilize Alterar senha ou Redefinir senha.',409);
 res.status(201).json({ok:true,mensagem:'Senha da Conferência Diária cadastrada.'});
}));
router.post('/admin/verificar',admin,(req,res)=>res.json({ok:true}));
router.post('/admin/alterar-senha',admin,wrap(async(req,res)=>{
 const nova=validPassword(req.body?.nova_senha);
 const antiga=String(req.get('X-Conferencia-Senha')||'');
 if(nova===antiga)fail('Escolha uma senha diferente da atual.');
 await query('UPDATE cd_config SET senha_hash=$1,alterado_por=$2,atualizado_em=NOW() WHERE id=1',[hashPassword(nova),req.user.id]);
 res.json({ok:true,mensagem:'Senha administrativa alterada.'});
}));
router.post('/admin/redefinir-senha',principalOnly,wrap(async(req,res)=>{
 const senha=validPassword(req.body?.nova_senha);
 const c=await config();if(!c)fail('Ainda não existe uma senha. Use o primeiro cadastro.',409);
 await query('UPDATE cd_config SET senha_hash=$1,alterado_por=$2,atualizado_em=NOW() WHERE id=1',[hashPassword(senha),req.user.id]);
 res.json({ok:true,mensagem:'Senha redefinida pelo administrador principal.'});
}));
router.get('/anos',wrap(async(req,res)=>{const r=await query(`SELECT EXTRACT(YEAR FROM data)::int AS ano,COUNT(*)::int AS lotes,COUNT(i.id)::int AS itens,COUNT(i.id) FILTER(WHERE i.status='conferido')::int AS conferidos,COUNT(i.id) FILTER(WHERE i.status='divergente')::int AS divergentes FROM cd_lotes l LEFT JOIN cd_itens i ON i.lote_id=l.id GROUP BY 1 ORDER BY 1 DESC`);res.json(r.rows)}));
router.get('/meses/:ano',wrap(async(req,res)=>{const y=Number(req.params.ano);if(!Number.isInteger(y)||y<2020||y>2100)fail('Ano inválido.');const r=await query(`SELECT EXTRACT(MONTH FROM l.data)::int AS mes,COUNT(DISTINCT l.id)::int AS lotes,COUNT(i.id)::int AS itens,COUNT(i.id) FILTER(WHERE i.status='conferido')::int AS conferidos FROM cd_lotes l LEFT JOIN cd_itens i ON i.lote_id=l.id WHERE EXTRACT(YEAR FROM l.data)=$1 GROUP BY 1 ORDER BY 1 DESC`,[y]);res.json(r.rows)}));
router.get('/dias/:ano/:mes',wrap(async(req,res)=>{const y=Number(req.params.ano),m=Number(req.params.mes);if(!Number.isInteger(y)||y<2020||y>2100||!Number.isInteger(m)||m<1||m>12)fail('Ano ou mês inválido.');const r=await query(`SELECT l.data::text AS dia,COUNT(DISTINCT l.id)::int AS lotes,COUNT(i.id)::int AS itens,COUNT(i.id) FILTER(WHERE i.status='conferido')::int AS conferidos,COUNT(i.id) FILTER(WHERE i.status='divergente')::int AS divergentes FROM cd_lotes l LEFT JOIN cd_itens i ON i.lote_id=l.id WHERE EXTRACT(YEAR FROM l.data)=$1 AND EXTRACT(MONTH FROM l.data)=$2 GROUP BY l.data ORDER BY l.data DESC`,[y,m]);res.json(r.rows)}));
router.get('/dia/:data',wrap(async(req,res)=>{const d=day(req.params.data);const r=await query(`SELECT l.id AS lote_id,l.tipo,l.arquivo,l.importado_em,i.id,i.codigo,i.ean,i.descricao,i.preco_referencia,i.preco_normal_terminal,i.preco_promocional_terminal,i.inicio_promocao,i.fim_promocao,i.alterado_em,i.usuario_alteracao,i.historico_precos,i.status,i.preco_encontrado,i.observacao,i.conferido_em,u.nome AS conferido_nome
FROM cd_lotes l JOIN cd_itens i ON i.lote_id=l.id LEFT JOIN usuarios u ON u.id=i.conferido_por WHERE l.data=$1 ORDER BY CASE l.tipo WHEN 'alterados' THEN 1 WHEN 'entrando' THEN 2 ELSE 3 END,i.descricao`,[d]);
const codes=[...new Set(r.rows.flatMap(x=>[x.codigo,x.ean]).filter(Boolean))];let points=[];
if(codes.length){const p=await query(`SELECT p.codigo_produto,c.codigo_ean,CASE WHEN p.fixo_id IS NOT NULL THEN 'fixo' ELSE 'sazonal' END tipo,COALESCE(f.codigo,s.codigo) ponto_codigo,COALESCE(f.localizacao,s.nome) ponto_nome FROM ps_produtos p LEFT JOIN pe_pontos f ON f.id=p.fixo_id LEFT JOIN ps_pontos s ON s.id=p.sazonal_id LEFT JOIN gz_catalogo_produtos c ON c.codigo_produto=p.codigo_produto WHERE (p.codigo_produto=ANY($1::text[]) OR c.codigo_ean=ANY($1::text[])) AND p.inicio<=$2 AND (p.fim IS NULL OR p.fim>=$2) AND (s.id IS NULL OR (s.ativo AND s.inicio<=$2 AND s.fim>=$2)) ORDER BY ponto_codigo`,[codes,d]);points=p.rows;}
const lookup=new Map();for(const p of points){for(const k of [p.codigo_produto,p.codigo_ean].filter(Boolean)){if(!lookup.has(k))lookup.set(k,[]);const found=lookup.get(k);if(!found.some(x=>x.tipo===p.tipo&&x.ponto_codigo===p.ponto_codigo))found.push(p)}}
res.json(r.rows.map(x=>({...x,pontos:lookup.get(x.codigo)||lookup.get(x.ean)||[]})))}));
// Verificação sob demanda dos produtos ainda não conferidos. Usa o serviço existente
// da Ponte GZ e não altera o preço de referência nem o status de conferência.
router.post('/precos-atuais',wrap(async(req,res)=>{
 const d=day(req.body?.data);
 const ids=req.body?.ids;
 if(!Array.isArray(ids)||ids.length<1||ids.length>15||!ids.every(v=>Number.isSafeInteger(Number(v))&&Number(v)>0))fail('Informe de 1 a 15 itens válidos.');
 const unicos=[...new Set(ids.map(Number))];
 const result=await query(`SELECT i.id,i.codigo,i.ean,i.preco_referencia FROM cd_itens i JOIN cd_lotes l ON l.id=i.lote_id WHERE l.data=$1 AND i.id=ANY($2::bigint[]) AND i.status='pendente'`,[d,unicos]);
 const encontrados=new Set(result.rows.map(x=>Number(x.id)));
 const precos=await consultarLote(result.rows);
 res.set('Cache-Control','no-store');
 res.json({resultados:precos,ignorados:unicos.filter(x=>!encontrados.has(x))});
}));
router.put('/item/:id',wrap(async(req,res)=>{const id=ident(req.params.id),b=req.body||{},status=String(b.status||'');if(!['pendente','conferido','divergente'].includes(status))fail('Situação inválida.');const obs=String(b.observacao||'').trim().slice(0,1200);let encontrado=null;if(b.preco_encontrado!==''&&b.preco_encontrado!=null){encontrado=Number(b.preco_encontrado);if(!Number.isFinite(encontrado)||encontrado<0||encontrado>999999)fail('Preço encontrado inválido.')}const antigo=await query('SELECT * FROM cd_itens WHERE id=$1',[id]);if(!antigo.rowCount)fail('Item não encontrado.',404);const updated=await query(`UPDATE cd_itens SET status=$1,preco_encontrado=$2,observacao=$3,conferido_por=$4,conferido_em=CASE WHEN $1='pendente' THEN NULL ELSE NOW() END WHERE id=$5 RETURNING *`,[status,encontrado,obs,status==='pendente'?null:req.user.id,id]);await query('INSERT INTO cd_historico(item_id,lote_id,usuario_id,acao,detalhes) VALUES($1,$2,$3,$4,$5::jsonb)',[id,antigo.rows[0].lote_id,req.user.id,status==='pendente'?'DESCONFERIR':'CONFERIR',JSON.stringify({responsavel_anterior:antigo.rows[0].conferido_por,conferido_em_anterior:antigo.rows[0].conferido_em,antes:antigo.rows[0].status,depois:status,preco_encontrado:encontrado,observacao:obs})]);res.json(updated.rows[0])}));
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:8*1024*1024,files:1},fileFilter:(req,file,cb)=>cb(null,file.mimetype==='application/pdf'||/\.pdf$/i.test(file.originalname))});
router.post('/admin/importar',admin,upload.single('arquivo'),wrap(async(req,res)=>{const d=day(req.body.data),tipo=String(req.body.tipo||'');if(!types.includes(tipo))fail('Tipo de relatório inválido.');if(!req.file?.buffer?.subarray(0,5).equals(Buffer.from('%PDF-')))fail('Selecione um arquivo PDF válido.');const parsed=await pdf(req.file.buffer,{pagerender:renderPage});const lines=parse(parsed.text,tipo);const reportDate=String(parsed.text).match(/(?:Tabela de preço (?:alterados|promoção))[\s\S]{0,140}?(\d\d\/\d\d\/\d{4})/i);if(reportDate){const p=reportDate[1].split('/').reverse().join('-');if(p!==d)fail(`A data informada (${d}) é diferente da data impressa no relatório (${p}).`)}
const cx=await pool.connect();try{await cx.query('BEGIN');const exists=await cx.query('SELECT id FROM cd_lotes WHERE data=$1 AND tipo=$2 FOR UPDATE',[d,tipo]);if(exists.rowCount){const n=(await cx.query('SELECT COUNT(*)::int total FROM cd_itens WHERE lote_id=$1 AND status<>\'pendente\'',[exists.rows[0].id])).rows[0].total;if(n>0)fail('Há produtos já conferidos neste relatório. Não é permitido sobrescrever.');await cx.query('DELETE FROM cd_lotes WHERE id=$1',[exists.rows[0].id]);}const lote=(await cx.query('INSERT INTO cd_lotes(data,tipo,arquivo,importado_por) VALUES($1,$2,$3,$4) RETURNING id',[d,tipo,req.file.originalname.slice(0,180),req.user.id])).rows[0];for(const v of lines){const referencia=tipo==='entrando'?v.preco_promocao_terminal:v.preco_terminal;const eventTime=v.data_evento?`${v.data_evento} ${v.hora}`:null;await cx.query(`INSERT INTO cd_itens(lote_id,codigo,ean,descricao,preco_referencia,preco_normal_terminal,preco_promocional_terminal,inicio_promocao,fim_promocao,alterado_em,usuario_alteracao,historico_precos) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)`,[lote.id,v.codigo,v.ean,v.descricao,referencia,v.preco_terminal,tipo==='alterados'?null:v.preco_promocao_terminal,v.inicio_promocao||null,v.fim_promocao||null,eventTime,v.usuario||null,v.historico_precos?JSON.stringify(v.historico_precos):null]);}await cx.query('COMMIT');res.status(201).json({ok:true,lote_id:lote.id,itens:lines.length,tipo,data:d})}catch(e){await cx.query('ROLLBACK');throw e}finally{cx.release()}}));
router.use((err,req,res,next)=>{if(err.code==='LIMIT_FILE_SIZE')return res.status(413).json({error:'PDF muito grande (máximo 8 MB).'});console.error('[Conferência Diária]',err);res.status(err.status||500).json({error:err.status?err.message:'Falha ao processar conferência ou relatório PDF.'})});
module.exports=router;
