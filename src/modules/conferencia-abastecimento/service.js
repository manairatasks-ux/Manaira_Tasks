'use strict';
const {fail}=require('./parser');
const LOCK=74112;
const HOJE="(NOW() AT TIME ZONE 'America/Fortaleza')::date";
const ABERTOS=['pendente','divergente','deposito','avaria','estoque','validade','outros'];
const FINAIS=['conferido','abastecido','venda'];
const estados=[...ABERTOS,...FINAIS];
const qtd=v=>Number(v||0);
const mesAtual=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month;};
function mesValido(m){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(m||''))fail('Mês inválido.');return m+'-01';}
function pagina(v){const n=Number(v||1);if(!Number.isSafeInteger(n)||n<1||n>100000)fail('Página inválida.');return n;}
function idValido(v){if(!/^\d+$/.test(String(v))||Number(v)<1||!Number.isSafeInteger(Number(v)))fail('Identificador inválido.');return Number(v);}
async function tx(pool,fn){
 const c=await pool.connect();
 try{await c.query('BEGIN');const r=await fn(c);await c.query('COMMIT');return r;}
 catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
const lock=c=>c.query('SELECT pg_advisory_xact_lock($1)',[LOCK]);
const ACOES_FISICAS="'CONFERIDO','ABASTECIDO','DIVERGENTE','DEPOSITO','AVARIA','ESTOQUE','VALIDADE','OUTROS','DESCONFERIDO'";
const ultimaAcaoFisica=alias=>`(SELECT e.acao FROM ca_eventos e WHERE e.ocorrencia_id=${alias}.id AND e.acao IN (${ACOES_FISICAS}) ORDER BY e.id DESC LIMIT 1)`;
const INPUT="jsonb_to_recordset($1::jsonb) AS x(codigo text,codigo_original text,descricao text,quantidade numeric,recebimento date,dsv int)";
async function existente(query,r){return (await query('SELECT id,arquivo,importado_em FROM ca_relatorios WHERE hash_conteudo=$1 AND excluido_em IS NULL',[r.hash_conteudo])).rows[0]||null;}
async function importar(pool,r,user,hash){
 if(hash!==r.previa_hash)fail('Visualize o arquivo novamente antes de confirmar.',409);
 return tx(pool,async c=>{
  await lock(c);
  if(await existente(c.query.bind(c),r))fail('Este relatório já foi importado (mesmo conteúdo).',409);
  // Resolve aliases EAN somente com vínculo inequívoco no catálogo local.
  const raw=JSON.stringify(r.itens.map(i=>({...i,codigo_original:i.codigo})));
  const mapa=await c.query(`SELECT x.*,COALESCE(CASE WHEN m.n=1 THEN m.canon END,x.codigo) AS canon
    FROM ${INPUT} LEFT JOIN LATERAL (
      SELECT COUNT(DISTINCT f.codigo_produto) AS n, MIN(f.codigo_produto) AS canon
      FROM gz_produto_fornecedor_importado f WHERE f.loja=1 AND (f.codigo_produto=x.codigo OR f.codigo_ean=x.codigo)
    ) m ON TRUE`,[raw]);
  const lista=mapa.rows.map(x=>({codigo:x.canon,codigo_original:x.codigo_original,descricao:x.descricao,quantidade:x.quantidade,recebimento:x.recebimento,dsv:x.dsv}));
  if(new Set(lista.map(x=>x.codigo)).size!==lista.length)fail('Dois códigos representam o mesmo produto no catálogo. Revise o relatório antes de importar.');
  const rel=(await c.query(`INSERT INTO ca_relatorios(hash_conteudo,arquivo,tipo,periodo_inicio,periodo_fim,linhas,produtos,importado_por)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,[r.hash_conteudo,r.arquivo,r.tipo,r.periodo_inicio,r.periodo_fim,r.linhas,lista.length,user])).rows[0];
  const json=JSON.stringify(lista),params=[json,rel.id,r.periodo_fim];
  const novos=await c.query(`INSERT INTO ca_ocorrencias(codigo,codigo_original,descricao,quantidade,recebimento,dsv,referencia,ultimo_relatorio_id)
      SELECT x.codigo,x.codigo_original,x.descricao,x.quantidade,x.recebimento,x.dsv,COALESCE($3::date,${HOJE}),$2 FROM ${INPUT}
      WHERE $3::date IS NULL OR NOT EXISTS(SELECT 1 FROM ca_ocorrencias h WHERE h.codigo=x.codigo AND h.arquivado_em IS NULL AND h.resolvido_em IS NOT NULL AND h.referencia >= $3::date)
      ON CONFLICT(codigo) WHERE resolvido_em IS NULL AND arquivado_em IS NULL DO NOTHING RETURNING id,codigo`,params);
  // Acrescentar um relatório não reinicia o prazo nem apaga o histórico da ocorrência aberta.
  await c.query(`UPDATE ca_ocorrencias o SET codigo_original=x.codigo_original,descricao=x.descricao,quantidade=x.quantidade,
      recebimento=x.recebimento,dsv=x.dsv,referencia=COALESCE($3::date,${HOJE}),ultimo_relatorio_id=$2
      FROM ${INPUT} WHERE o.codigo=x.codigo AND o.arquivado_em IS NULL AND o.resolvido_em IS NULL AND o.referencia<=COALESCE($3::date,${HOJE})`,params);
  const vinculos=await c.query(`INSERT INTO ca_relatorio_itens(relatorio_id,ocorrencia_id,codigo_original,descricao,quantidade,recebimento,dsv)
      SELECT $2,o.id,x.codigo_original,x.descricao,x.quantidade,x.recebimento,x.dsv FROM ${INPUT}
      JOIN LATERAL (SELECT id FROM ca_ocorrencias WHERE codigo=x.codigo AND arquivado_em IS NULL AND (resolvido_em IS NULL OR ($3::date IS NOT NULL AND referencia >= $3::date)) ORDER BY (resolvido_em IS NULL) DESC,id DESC LIMIT 1) o ON TRUE`,[json,rel.id,r.periodo_fim]);
  if(vinculos.rowCount!==lista.length)fail('Falha ao vincular produtos. Importação revertida.',500);
  await c.query(`INSERT INTO ca_eventos(ocorrencia_id,usuario_id,acao,status_resultante,detalhes)
      SELECT o.id,$2,CASE WHEN o.id=ANY($3::bigint[]) THEN 'INCLUIDO' ELSE 'RELATORIO_ANEXADO' END,o.status,
      jsonb_build_object('relatorio_id',$1::bigint,'codigo_original',i.codigo_original,'quantidade',i.quantidade,'recebimento',i.recebimento,'dsv',i.dsv)
      FROM ca_relatorio_itens i JOIN ca_ocorrencias o ON o.id=i.ocorrencia_id WHERE i.relatorio_id=$1`,[rel.id,user,novos.rows.map(x=>x.id)]);
  return {id:rel.id,produtos:lista.length,novos:novos.rowCount,vinculados:lista.length-novos.rowCount};
 });
}
async function fila(query,f={}){
 const page=pagina(f.pagina),busca=String(f.busca||'').trim().slice(0,120),status=f.status||'todos',tipo=f.tipo||'todos';
 if(!['todos','abertos','fisicos',...estados].includes(status)||!['todos','recebidos','sem_venda','manual'].includes(tipo))fail('Filtro inválido.');
 const ordenar=f.ordem==='az'?'o.descricao ASC,o.id':f.ordem==='antigos'?'o.criado_em ASC,o.id':'o.dsv DESC,o.data_inclusao ASC,o.id';
 const p=[status,busca,tipo,100,(page-1)*100];
 const where=`WHERE o.arquivado_em IS NULL AND ($1='todos' OR ($1='abertos' AND o.resolvido_em IS NULL) OR ($1='fisicos' AND COALESCE(${ultimaAcaoFisica('o')} IN ('CONFERIDO','ABASTECIDO'),FALSE)) OR o.status=$1)
   AND ($2='' OR o.codigo ILIKE '%'||$2||'%' OR o.codigo_original ILIKE '%'||$2||'%' OR o.descricao ILIKE '%'||$2||'%')
   AND ($3='todos' OR ($3='manual' AND o.inclusao_manual) OR EXISTS(SELECT 1 FROM ca_relatorio_itens i JOIN ca_relatorios r ON r.id=i.relatorio_id WHERE i.ocorrencia_id=o.id AND r.excluido_em IS NULL AND r.tipo=$3))`;
 const total=qtd((await query('SELECT COUNT(*)::int AS n FROM ca_ocorrencias o '+where,p.slice(0,3))).rows[0]?.n);
 const pg=Math.min(page,Math.max(1,Math.ceil(total/100)));p[4]=(pg-1)*100;
 const rows=(await query(`SELECT o.*,COALESCE(${ultimaAcaoFisica('o')} IN ('CONFERIDO','ABASTECIDO'),FALSE) AS conferido_fisicamente,COALESCE(${ultimaAcaoFisica('o')}<>'DESCONFERIDO',FALSE) AS pode_desconferir,CASE WHEN o.inclusao_manual THEN 'manual' ELSE COALESCE(r.tipo,'preservado') END AS tipo, u.nome AS responsavel,ev.observacao AS ultima_observacao,
   (SELECT COUNT(*)::int FROM ca_ocorrencias h WHERE h.codigo=o.codigo AND h.arquivado_em IS NULL) AS ocorrencias
   FROM ca_ocorrencias o LEFT JOIN ca_relatorios r ON r.id=o.ultimo_relatorio_id LEFT JOIN usuarios u ON u.id=o.resolvido_por
   LEFT JOIN LATERAL (SELECT observacao FROM ca_eventos WHERE ocorrencia_id=o.id AND observacao IS NOT NULL AND acao<>'RELATORIO_EXCLUIDO' ORDER BY id DESC LIMIT 1) ev ON TRUE
   ${where} ORDER BY (o.resolvido_em IS NOT NULL),${ordenar} LIMIT $4 OFFSET $5`,p)).rows;
 return {itens:rows,total,pagina:pg,paginas:Math.max(1,Math.ceil(total/100))};
}
async function relatorios(query,p=1,f={}){
 const pg=pagina(p),busca=String(f.busca||'').trim().slice(0,120),situacao=f.situacao||'todos';
 if(!['todos','ativos','excluidos'].includes(situacao))fail('Filtro inválido.');
 const where=`WHERE ($1='' OR r.arquivo ILIKE '%'||$1||'%') AND ($2='todos' OR ($2='ativos' AND r.excluido_em IS NULL) OR ($2='excluidos' AND r.excluido_em IS NOT NULL))`;
 const total=qtd((await query('SELECT COUNT(*)::int n FROM ca_relatorios r '+where,[busca,situacao])).rows[0]?.n),n=Math.min(pg,Math.max(1,Math.ceil(total/30)));
 const itens=(await query(`SELECT r.*,u.nome,x.nome AS nome_exclusao FROM ca_relatorios r LEFT JOIN usuarios u ON u.id=r.importado_por LEFT JOIN usuarios x ON x.id=r.excluido_por ${where} ORDER BY r.id DESC LIMIT 30 OFFSET $3`,[busca,situacao,(n-1)*30])).rows;
 return {itens,total,pagina:n,paginas:Math.max(1,Math.ceil(total/30))};
}
async function verRelatorio(query,id){
 const r=(await query('SELECT r.*,u.nome,x.nome AS nome_exclusao FROM ca_relatorios r LEFT JOIN usuarios u ON u.id=r.importado_por LEFT JOIN usuarios x ON x.id=r.excluido_por WHERE r.id=$1',[idValido(id)])).rows[0];if(!r)fail('Relatório não encontrado.',404);
 const itens=(await query(`SELECT i.*,o.codigo,o.status AS status_original,CASE WHEN o.arquivado_em IS NOT NULL THEN 'arquivado' ELSE o.status END AS status FROM ca_relatorio_itens i JOIN ca_ocorrencias o ON o.id=i.ocorrencia_id WHERE i.relatorio_id=$1 ORDER BY i.descricao`,[r.id])).rows;
 return {...r,itens};
}
async function excluirRelatorio(pool,id,user,motivo){
 id=idValido(id);motivo=String(motivo||'').trim();
 if(!motivo||motivo.length>1000)fail('Informe o motivo da exclusão (até 1.000 caracteres).');
 return tx(pool,async c=>{
  await lock(c);
  const r=(await c.query('SELECT * FROM ca_relatorios WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!r)fail('Relatório não encontrado.',404);
  if(r.excluido_em)fail('Este relatório já foi excluído.',409);
  await c.query('UPDATE ca_relatorios SET excluido_em=NOW(),excluido_por=$2,motivo_exclusao=$3 WHERE id=$1',[id,user,motivo]);
  // Arquiva todos os produtos exclusivos da importação, independentemente da situação.
  // Não apaga ocorrências, fotos, eventos ou vendas; preserva inclusões manuais e vínculos ativos.
  const arquivados=await c.query(`UPDATE ca_ocorrencias o SET arquivado_em=NOW(),ultimo_relatorio_id=NULL
    WHERE o.arquivado_em IS NULL AND NOT o.inclusao_manual
    AND EXISTS(SELECT 1 FROM ca_relatorio_itens i WHERE i.relatorio_id=$1 AND i.ocorrencia_id=o.id)
    AND NOT EXISTS(SELECT 1 FROM ca_relatorio_itens i JOIN ca_relatorios r ON r.id=i.relatorio_id WHERE i.ocorrencia_id=o.id AND r.excluido_em IS NULL)
    RETURNING o.id`,[id]);
  // Se o relatório era a referência atual, recupera a última referência ativa.
  // Quando nenhuma sobra, somente ocorrências manuais continuam ativas.
  await c.query(`WITH substitutos AS (
   SELECT o.id,alt.relatorio_id,alt.codigo_original,alt.descricao,alt.quantidade,alt.recebimento,alt.dsv,alt.referencia
   FROM ca_ocorrencias o LEFT JOIN LATERAL (
    SELECT i.*,COALESCE(r.periodo_fim,(r.importado_em AT TIME ZONE 'America/Fortaleza')::date) AS referencia
    FROM ca_relatorio_itens i JOIN ca_relatorios r ON r.id=i.relatorio_id
    WHERE i.ocorrencia_id=o.id AND r.excluido_em IS NULL
    ORDER BY COALESCE(r.periodo_fim,(r.importado_em AT TIME ZONE 'America/Fortaleza')::date) DESC,r.id DESC LIMIT 1
   ) alt ON TRUE WHERE o.ultimo_relatorio_id=$1 AND o.arquivado_em IS NULL
  ) UPDATE ca_ocorrencias o SET ultimo_relatorio_id=s.relatorio_id,
   codigo_original=CASE WHEN o.resolvido_em IS NULL THEN COALESCE(s.codigo_original,o.codigo_original) ELSE o.codigo_original END,
   descricao=CASE WHEN o.resolvido_em IS NULL THEN COALESCE(s.descricao,o.descricao) ELSE o.descricao END,
   quantidade=CASE WHEN o.resolvido_em IS NULL THEN COALESCE(s.quantidade,o.quantidade) ELSE o.quantidade END,
   recebimento=CASE WHEN o.resolvido_em IS NULL AND s.relatorio_id IS NOT NULL THEN s.recebimento ELSE o.recebimento END,
   dsv=CASE WHEN o.resolvido_em IS NULL THEN COALESCE(s.dsv,o.dsv) ELSE o.dsv END,
   referencia=CASE WHEN o.resolvido_em IS NULL THEN COALESCE(s.referencia,CASE WHEN o.inclusao_manual THEN o.data_inclusao ELSE o.referencia END) ELSE o.referencia END
   FROM substitutos s WHERE o.id=s.id`,[id]);
  const audit=await c.query(`INSERT INTO ca_eventos(ocorrencia_id,usuario_id,acao,status_resultante,observacao,detalhes)
   SELECT DISTINCT o.id,$2::bigint,'RELATORIO_EXCLUIDO',o.status,$3::text,jsonb_build_object('relatorio_id',$1::bigint,'arquivado',o.arquivado_em IS NOT NULL)
   FROM ca_relatorio_itens i JOIN ca_ocorrencias o ON o.id=i.ocorrencia_id WHERE i.relatorio_id=$1 RETURNING ocorrencia_id`,[id,user,motivo]);
  return {id,arquivados:arquivados.rowCount,preservados:audit.rowCount-arquivados.rowCount};
 });
}
function validarConferencia(acao,observacao,foto){
 if(!['conferido','abastecido','divergente','deposito','avaria','estoque','validade','outros'].includes(acao))fail('Resultado inválido.');
 const obs=String(observacao||'').trim();
 if(obs.length>1000)fail('Observação excede 1.000 caracteres.');
 const positivo=acao==='conferido'||acao==='abastecido';
 if(!foto)fail('Evidência fotográfica obrigatória.');
 if(!positivo&&!obs)fail('Informe o motivo ou localização encontrada.');
 return {acao,obs,positivo};
}
async function conferir(pool,id,user,acao,observacao,foto){
 const v=validarConferencia(acao,observacao,foto?.id);
 return tx(pool,async c=>{
  await lock(c);
  const old=(await c.query('SELECT * FROM ca_ocorrencias WHERE id=$1 FOR UPDATE',[idValido(id)])).rows[0];
  if(!old||old.arquivado_em)fail('Produto não encontrado ou arquivado.',404);
  if(old.resolvido_em)fail('Esta ocorrência já foi concluída. Atualize a lista.',409);
  const r=(await c.query(`UPDATE ca_ocorrencias SET status=$2,resolvido_em=CASE WHEN $3 THEN NOW() ELSE NULL END,
   resolvido_por=CASE WHEN $3 THEN $4::bigint ELSE NULL END WHERE id=$1 RETURNING *`,[old.id,v.acao,v.positivo,user])).rows[0];
  await c.query(`INSERT INTO ca_eventos(ocorrencia_id,usuario_id,acao,status_resultante,observacao,foto_id,foto_formato)
   VALUES($1,$2,$3,$4,$5,$6,$7)`,[old.id,user,v.acao.toUpperCase(),v.acao,v.obs||null,foto?.id||null,foto?.formato||null]);
  return r;
 });
}
async function desconferir(pool,id,user,motivo){
 id=idValido(id);motivo=String(motivo||'').trim();
 if(!motivo||motivo.length>1000)fail('Informe o motivo da desconferência (até 1.000 caracteres).');
 return tx(pool,async c=>{
  await lock(c);
  const old=(await c.query(`SELECT o.*, ${ultimaAcaoFisica('o')} AS ultima_acao_fisica FROM ca_ocorrencias o WHERE o.id=$1 FOR UPDATE`,[id])).rows[0];
  if(!old||old.arquivado_em)fail('Produto não encontrado ou arquivado.',404);
  if(!old.ultima_acao_fisica||old.ultima_acao_fisica==='DESCONFERIDO')fail('Não há conferência ativa para desfazer.',409);
  const vendido=old.status==='venda';
  if(!vendido){
   const conflito=(await c.query('SELECT id FROM ca_ocorrencias WHERE codigo=$1 AND id<>$2 AND arquivado_em IS NULL AND resolvido_em IS NULL',[old.codigo,id])).rows[0];
   if(conflito)fail('Já existe outra pendência para este produto. Consulte a ocorrência aberta.',409);
  }
  const status=vendido?'venda':'pendente';
  const r=(await c.query(`UPDATE ca_ocorrencias SET status=$2,resolvido_em=CASE WHEN $2='venda' THEN resolvido_em ELSE NULL END,
   resolvido_por=NULL WHERE id=$1 RETURNING *`,[id,status])).rows[0];
  await c.query("INSERT INTO ca_eventos(ocorrencia_id,usuario_id,acao,status_resultante,observacao,detalhes) VALUES($1,$2,'DESCONFERIDO',$3,$4,jsonb_build_object('status_anterior',$5::text))",[id,user,status,motivo,old.status]);
  return r;
 });
}
async function recorrentes(query,f={}){
 const p=pagina(f.pagina),s=String(f.busca||'').trim().slice(0,120);
 const where="WHERE arquivado_em IS NULL AND ($1='' OR codigo ILIKE '%'||$1||'%' OR codigo_original ILIKE '%'||$1||'%' OR descricao ILIKE '%'||$1||'%')";
 const n=qtd((await query('SELECT COUNT(DISTINCT codigo)::int n FROM ca_ocorrencias '+where,[s])).rows[0]?.n);
 const page=Math.min(p,Math.max(1,Math.ceil(n/30)));
 const itens=(await query(`SELECT codigo,(array_agg(descricao ORDER BY id DESC))[1] AS descricao,COUNT(*)::int AS ocorrencias,
   COUNT(*) FILTER(WHERE status IN ('conferido','abastecido'))::int AS fisicos,
   COUNT(*) FILTER(WHERE status='conferido')::int AS encontrados,
   COUNT(*) FILTER(WHERE status='abastecido')::int AS abastecidos,
   COUNT(*) FILTER(WHERE status='venda')::int AS vendas,
   COUNT(*) FILTER(WHERE resolvido_em IS NULL)::int AS pendentes,
   COUNT(*) FILTER(WHERE EXISTS(SELECT 1 FROM ca_eventos e WHERE e.ocorrencia_id=ca_ocorrencias.id AND e.acao IN ('DIVERGENTE','DEPOSITO','AVARIA','ESTOQUE','VALIDADE','OUTROS')))::int AS ocorrencias_com_falha,
   MAX(criado_em) AS ultima_ocorrencia
   FROM ca_ocorrencias ${where} GROUP BY codigo ORDER BY ocorrencias DESC,encontrados DESC,codigo LIMIT 30 OFFSET $2`,[s,(page-1)*30])).rows;
 return {itens,total:n,pagina:page,paginas:Math.max(1,Math.ceil(n/30))};
}
async function historico(query,codigo){
 if(!/^\d{1,40}$/.test(String(codigo)))fail('Código inválido.');
 const ocorrencias=(await query('SELECT * FROM ca_ocorrencias WHERE codigo=$1 ORDER BY id DESC ',[codigo])).rows;
 const eventos=(await query(`SELECT e.id,e.ocorrencia_id,e.acao,e.status_resultante,e.observacao,e.criado_em,e.detalhes,
    (e.foto_id IS NOT NULL) AS tem_foto,u.nome FROM ca_eventos e JOIN ca_ocorrencias o ON o.id=e.ocorrencia_id
    LEFT JOIN usuarios u ON u.id=e.usuario_id WHERE o.codigo=$1 ORDER BY e.id DESC `,[codigo])).rows;
 return {ocorrencias,eventos};
}
async function sincronizar(pool){
 return tx(pool,async c=>{
  const got=(await c.query('SELECT pg_try_advisory_xact_lock($1) AS ok',[LOCK])).rows[0]?.ok;
  if(!got)return {ocupado:true};
  const sync=(await c.query("SELECT * FROM ca_sync WHERE id=1 AND atualizado_em>NOW()-interval '60 seconds'")).rows[0];
  if(sync)return {aguardar:true,...sync};
  const ult=(await c.query('SELECT MAX(data_movimento)::text AS ultima_data FROM gz_vendas_diarias WHERE loja=1')).rows[0]?.ultima_data||null;
  // Mesma fonte de vendas da Consulta de Produtos, sem restrição por origem.
  // Não supõe ausência de venda quando faltarem arquivos. Nenhuma consulta externa à GZ.
  const r=await c.query(`WITH candidatos AS (
    SELECT o.id,v.data_movimento,v.quantidade_vendida,v.hash,v.arquivo,v.codigo_produto,v.origem
    FROM ca_ocorrencias o LEFT JOIN LATERAL (
      SELECT COUNT(DISTINCT f.codigo_produto) AS n,MIN(f.codigo_produto) AS canon
      FROM gz_produto_fornecedor_importado f WHERE f.loja=1 AND (f.codigo_produto=o.codigo OR f.codigo_ean=o.codigo_original OR f.codigo_produto=o.codigo_original)
    ) m ON TRUE
    JOIN LATERAL (
      SELECT d.data_movimento,d.quantidade_vendida,d.codigo_produto,a.hash,a.arquivo,d.origem
      FROM gz_vendas_diarias d LEFT JOIN gz_vendas_diarias_arquivos a ON a.loja=d.loja AND a.data_movimento=d.data_movimento
      WHERE d.loja=1 AND d.codigo_produto=COALESCE(m.canon,o.codigo) AND d.data_movimento>o.referencia
        AND NOT EXISTS (SELECT 1 FROM ca_ocorrencias h WHERE h.codigo=o.codigo AND h.arquivado_em IS NULL AND h.id>o.id AND h.referencia<d.data_movimento) AND d.data_movimento<=${HOJE} AND d.quantidade_vendida>0
      ORDER BY d.data_movimento LIMIT 1
    ) v ON TRUE WHERE o.arquivado_em IS NULL AND o.data_venda IS NULL AND (o.resolvido_em IS NULL OR o.status IN ('conferido','abastecido')) AND m.n<=1
   ), atualizados AS (
     UPDATE ca_ocorrencias o SET status='venda',resolvido_em=COALESCE(o.resolvido_em,NOW()),data_venda=c.data_movimento,quantidade_venda=c.quantidade_vendida
     FROM candidatos c WHERE o.id=c.id AND o.data_venda IS NULL RETURNING o.id,c.data_movimento,c.quantidade_vendida,c.hash,c.arquivo,c.codigo_produto,c.origem
   ) INSERT INTO ca_eventos(ocorrencia_id,acao,status_resultante,detalhes)
     SELECT id,'VENDA_IDENTIFICADA','venda',jsonb_build_object('data',data_movimento,'quantidade',quantidade_vendida,'codigo_gz',codigo_produto,'arquivo',arquivo,'hash',hash,'origem',origem) FROM atualizados RETURNING ocorrencia_id`);
  await c.query(`INSERT INTO ca_sync(id,atualizado_em,ultima_data,resolvidos) VALUES(1,NOW(),$1,$2)
   ON CONFLICT(id) DO UPDATE SET atualizado_em=NOW(),ultima_data=EXCLUDED.ultima_data,resolvidos=EXCLUDED.resolvidos`,[ult,r.rowCount]);
  return {ultima_data:ult,resolvidos:r.rowCount};
 });
}
function resumo(rows,mes){
 const s={mes,carregados:0,novos:0,resolvidos_venda:0,resolvidos_fisico:0,pendentes:0,divergentes:0,total:rows.length};
 for(const r of rows){
  if(r.data_inclusao<mes)s.carregados++;else s.novos++;
  if(r.status_mes==='venda')s.resolvidos_venda++;
  else if(['conferido','abastecido'].includes(r.status_mes))s.resolvidos_fisico++;
  else {s.pendentes++;if(['divergente','deposito'].includes(r.status_mes))s.divergentes++;}
 }
 return s;
}
async function dadosMes(query,m){
 const mes=mesValido(m);
 const fechado=(await query('SELECT mes::text,fechado_em,fechado_por,resumo FROM ca_fechamentos WHERE mes=$1',[mes])).rows[0];
 if(fechado)return {fechado:true,...fechado};
 const rows=(await query(`WITH limites AS (SELECT $1::date AS inicio,($1::date+interval '1 month')::date AS fim)
 SELECT o.id,o.codigo,o.descricao,o.data_inclusao::text,o.criado_em,o.resolvido_em,
  COALESCE(e.status_resultante,'pendente') AS status_mes
 FROM ca_ocorrencias o CROSS JOIN limites l LEFT JOIN LATERAL (
  SELECT e.status_resultante FROM ca_eventos e WHERE e.ocorrencia_id=o.id AND e.criado_em<(l.fim::timestamp AT TIME ZONE 'America/Fortaleza') ORDER BY e.id DESC LIMIT 1
 ) e ON TRUE WHERE o.arquivado_em IS NULL AND o.data_inclusao<l.fim AND (o.resolvido_em IS NULL OR o.resolvido_em>=(l.inicio::timestamp AT TIME ZONE 'America/Fortaleza') OR EXISTS(SELECT 1 FROM ca_eventos v WHERE v.ocorrencia_id=o.id AND v.acao='VENDA_IDENTIFICADA' AND v.criado_em>=(l.inicio::timestamp AT TIME ZONE 'America/Fortaleza') AND v.criado_em<(l.fim::timestamp AT TIME ZONE 'America/Fortaleza')))
 ORDER BY o.id`,[mes])).rows;
 return {fechado:false,resumo:resumo(rows,mes),itens:rows};
}
async function dashboard(query,m){
 const d=await dadosMes(query,m||mesAtual());
 const aberta=(await query("SELECT COUNT(*)::int AS total,COUNT(*) FILTER(WHERE status='divergente')::int AS divergentes,COUNT(*) FILTER(WHERE status='deposito')::int AS deposito FROM ca_ocorrencias WHERE arquivado_em IS NULL AND resolvido_em IS NULL")).rows[0];
 const contagem=(await query(`SELECT COUNT(*)::int AS todos,COUNT(*) FILTER(WHERE status='venda')::int AS venda,COUNT(*) FILTER(WHERE COALESCE(${ultimaAcaoFisica('ca_ocorrencias')} IN ('CONFERIDO','ABASTECIDO'),FALSE))::int AS fisicos FROM ca_ocorrencias WHERE arquivado_em IS NULL`)).rows[0];
 const sync=(await query('SELECT * FROM ca_sync WHERE id=1')).rows[0]||null;
 const arquivos=(await query('SELECT MAX(data_movimento)::text AS ultima_data FROM gz_vendas_diarias WHERE loja=1')).rows[0];
 return {resumo:d.resumo,fechado:d.fechado,fechado_em:d.fechado_em||null,aberta,contagem,sync,ultima_data:arquivos?.ultima_data||null};
}
async function fechar(pool,m,user){
 const mes=mesValido(m);
 return tx(pool,async c=>{
  await lock(c);
  const pode=(await c.query(`SELECT ($1::date+interval '1 month')::date<=${HOJE} AS ok`,[mes])).rows[0]?.ok;
  if(!pode)fail('O fechamento definitivo só pode ocorrer após o término do mês.');
  const d=await dadosMes(c.query.bind(c),m);
  if(d.fechado)fail('Este mês já foi fechado.',409);
  await c.query('INSERT INTO ca_fechamentos(mes,fechado_por,resumo,itens) VALUES($1,$2,$3::jsonb,$4::jsonb)',[mes,user,JSON.stringify(d.resumo),JSON.stringify(d.itens)]);
  return d.resumo;
 });
}

const CATALOGO=`SELECT DISTINCT ON (codigo_produto) codigo_produto,codigo_ean,descricao FROM (
 SELECT codigo_produto,codigo_ean,descricao,0 AS prioridade FROM gz_produto_fornecedor_importado WHERE loja=1
 UNION ALL SELECT codigo_produto,codigo_ean,descricao,1 FROM gz_catalogo_produtos
 ) c WHERE NULLIF(descricao,'') IS NOT NULL ORDER BY codigo_produto,prioridade`;
async function buscarProdutos(query,busca){
 const b=String(busca||'').trim().slice(0,120);if(b.length<2)return [];
 return (await query(`SELECT * FROM (${CATALOGO}) c WHERE codigo_produto ILIKE '%'||$1||'%' OR codigo_ean ILIKE '%'||$1||'%' OR descricao ILIKE '%'||$1||'%' ORDER BY (codigo_produto=$1 OR codigo_ean=$1) DESC,descricao LIMIT 30`,[b])).rows;
}
async function adicionarManual(pool,user,body){
 const codigo=String(body.codigo||'').trim(),motivo=String(body.motivo||'').trim();
 if(!codigo||codigo.length>40||!motivo||motivo.length>1000)fail('Selecione o produto e informe o motivo (até 1.000 caracteres).');
 return tx(pool,async c=>{await lock(c);
 const produto=(await c.query(`SELECT * FROM (${CATALOGO}) c WHERE codigo_produto=$1`,[codigo])).rows[0];if(!produto)fail('Produto não localizado no cadastro.',404);
 const existente=(await c.query('SELECT id FROM ca_ocorrencias WHERE codigo=$1 AND arquivado_em IS NULL AND resolvido_em IS NULL',[codigo])).rows[0];
 if(existente)fail('Este produto já está em acompanhamento. Consulte a ocorrência existente.',409);
 const r=(await c.query(`INSERT INTO ca_ocorrencias(codigo,codigo_original,descricao,quantidade,dsv,referencia,inclusao_manual) VALUES($1,$2,$3,0,0,${HOJE},TRUE) RETURNING *`,[codigo,produto.codigo_ean||codigo,produto.descricao])).rows[0];
 await c.query("INSERT INTO ca_eventos(ocorrencia_id,usuario_id,acao,status_resultante,observacao) VALUES($1,$2,'INCLUIDO_MANUAL','pendente',$3)",[r.id,user,motivo]);return r;
 });
}

module.exports={excluirRelatorio,desconferir,buscarProdutos,adicionarManual,importar,existente,fila,relatorios,verRelatorio,conferir,validarConferencia,recorrentes,historico,sincronizar,dadosMes,dashboard,fechar,mesValido,mesAtual,resumo,idValido,tx};
