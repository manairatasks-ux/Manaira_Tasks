/* V74.119 — Conferência de Abastecimento */
(()=>{'use strict';
const $=id=>document.getElementById(id),root=()=>$('conferenciaAbastecimentoPanel');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=v=>v?String(v).slice(0,10).split('-').reverse().join('/'):'—';
const hora=v=>v?new Date(v).toLocaleString('pt-BR',{timeZone:'America/Fortaleza'}):'—';
const num=v=>v===null||v===undefined?'—':Number(v).toLocaleString('pt-BR',{maximumFractionDigits:3});
const labels={pendente:'Pendente',divergente:'Não encontrado',deposito:'No depósito',conferido:'Conferido na loja',abastecido:'Abastecido',venda:'Venda identificada',avaria:'Avaria',estoque:'Divergência de estoque',validade:'Problema de validade',outros:'Outros',arquivado:'Retirado da fila'};
const tipos={recebidos:'Recebidos sem venda',sem_venda:'Produtos sem venda',manual:'Inclusão manual',preservado:'Histórico preservado'};
const abas={fila:'Conferência',dashboard:'Dashboard',importacao:'Importação',recorrentes:'Produtos recorrentes',mensal:'Fechamento mensal'};
const eventos={ARQUIVADO_IMPORTACAO_EXCLUIDA:'Retirado da fila (importação excluída anteriormente)',RELATORIO_EXCLUIDO:'Importação excluída',DESCONFERIDO:'Conferência desfeita',INCLUIDO:'Incluído na lista',INCLUIDO_MANUAL:'Inclusão manual',AVARIA:'Avaria',ESTOQUE:'Divergência de estoque',VALIDADE:'Problema de validade',OUTROS:'Outros',RELATORIO_ANEXADO:'Relatório anexado',CONFERIDO:'Conferido na prateleira',ABASTECIDO:'Abastecido e conferido',DIVERGENTE:'Não encontrado',DEPOSITO:'Localizado no depósito',VENDA_IDENTIFICADA:'Venda identificada'};
let aba='fila',config={},nav=0,modal=null,mes='',filaFiltro={status:'todos',tipo:'todos',ordem:'dsv',busca:'',pagina:1},recFiltro={busca:'',pagina:1},relPage=1,relFiltro={busca:'',situacao:'todos'};
const ativo=()=>root()&&!root().classList.contains('hidden');
function atual(n){return ativo()&&n===nav;}
async function api(url,opts={}){
 const token=localStorage.getItem('mb_token')||(typeof state!=='undefined'?state.token:'');
 const headers={...(token?{Authorization:'Bearer '+token}:{}),...(opts.body instanceof FormData?{}:{'Content-Type':'application/json'}),...(opts.headers||{})};
 const r=await fetch('/api/conferencia-abastecimento'+url,{...opts,headers});
 const d=await r.json().catch(()=>({error:'Resposta inválida do servidor.'}));
 if(!r.ok)throw Error(d.error||'Falha na requisição.');return d;
}
function avisar(msg,erro=false,el=$('caMsg')){if(!el)return;el.hidden=!msg;el.textContent=msg||'';el.className='ca-msg'+(erro?' error':'');}
const badge=s=>'<span class="ca-status '+esc(s)+'">'+esc(labels[s]||s)+'</span>';
const opt=(list,atual)=>list.map(([v,n])=>'<option value="'+esc(v)+'"'+(v===atual?' selected':'')+'>'+esc(n)+'</option>').join('');
const empty=t=>'<div class="ca-empty">'+esc(t)+'</div>';
const stat=(t,v,c='')=>'<div class="ca-stat '+c+'"><small>'+esc(t)+'</small><strong>'+num(v)+'</strong></div>';
const statLink=(t,v,c,f)=>'<button type="button" class="ca-stat '+c+'" data-kpi="'+f+'" aria-pressed="'+(filaFiltro.status===f)+'"><small>'+esc(t)+'</small><strong>'+num(v)+'</strong></button>';
function base(){
 root().innerHTML='<div class="ca-shell"><div class="ca-head"><div><h2>'+esc(abas[aba])+'</h2><p>Consulta de Produtos · vendas do banco de dados</p></div><button id="caAtualizaVendas" class="ca-btn">⟳ Atualizar vendas</button></div><div id="caMsg" class="ca-msg" hidden></div><div id="caConteudo" class="ca-list"></div></div>';
 document.querySelectorAll('[data-ca-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.caTab===aba);if(b.dataset.caTab==='importacao')b.classList.toggle('hidden',!config.gestao)});
 $('caAtualizaVendas').onclick=async()=>{const b=$('caAtualizaVendas');b.disabled=true;try{const r=await api('/vendas/atualizar',{method:'POST'});if(!ativo())return;
 const msg=r.ocupado?'Atualização já está em andamento.':r.aguardar?'Vendas conferidas recentemente.':num(r.resolvidos)+' ocorrência(s) resolvida(s) por venda. Última data disponível: '+fmt(r.ultima_data)+'.';
 await navegar(aba);avisar(msg);
 }catch(e){avisar(e.message,true)}finally{b.disabled=false;}};
}
async function navegar(tab){
 if(!abas[tab]||!ativo())return;if(tab==='importacao'&&!config.gestao){avisar('Importação exclusiva da gestão.',true);return;}
 if(modal?.busy)return;
 fecharModal();aba=tab;const n=++nav;base();$('caConteudo').innerHTML=empty('Carregando…');
 try{
  if(tab==='fila')await renderFila(n);
  else if(tab==='dashboard'||tab==='mensal')await renderDashboard(n,tab==='mensal');
  else if(tab==='importacao')await renderImportacao(n);
  else await renderRecorrentes(n);
 }catch(e){if(atual(n)){$('caConteudo').innerHTML=empty('Não foi possível carregar os dados.');avisar(e.message,true);}}
}
function paginacao(el,d,fn){
 el.innerHTML='<span>'+num(d.total)+' registro(s) · Página '+d.pagina+' de '+d.paginas+'</span><div class="ca-row"><button class="ca-btn" data-ant '+(d.pagina<=1?'disabled':'')+'>Anterior</button><button class="ca-btn" data-prox '+(d.pagina>=d.paginas?'disabled':'')+'>Próxima</button></div>';
 el.querySelector('[data-ant]').onclick=()=>fn(d.pagina-1);el.querySelector('[data-prox]').onclick=()=>fn(d.pagina+1);
}
async function renderFila(n){
 const [d,kpi]=await Promise.all([api('/fila?'+new URLSearchParams(filaFiltro)),api('/dashboard?mes='+encodeURIComponent(config.mes))]);if(!atual(n))return;
 filaFiltro.pagina=d.pagina;
 $('caConteudo').innerHTML='<div class="ca-grid ca-summary">'+statLink('Em aberto',kpi.aberta.total,'warn','abertos')+statLink('Conferidos',kpi.contagem.fisicos,'good','fisicos')+statLink('Vendidos',kpi.contagem.venda,'good','venda')+statLink('Não encontrados',kpi.aberta.divergentes,'bad','divergente')+statLink('Todos',kpi.contagem.todos,'','todos')+'</div><p class="ca-sub">Última data de vendas no banco: '+fmt(kpi.ultima_data)+' · Verificação: '+hora(kpi.sync?.atualizado_em)+'</p><section class="ca-card ca-fila"><div class="ca-row ca-between"><div><h3>Fila de conferência</h3><p class="ca-sub">Produtos das importações ativas e inclusões manuais; pendências primeiro.</p></div><div class="ca-row"><button class="ca-btn primary" id="caManual">+ Adicionar produto</button><button class="ca-btn" id="caFilaRefresh">⟳ Atualizar</button></div></div><form id="caFiltro" class="ca-filter"><label class="ca-label ca-busca">Produto ou código<input name="busca" id="caBusca" value="'+esc(filaFiltro.busca)+'" placeholder="Descrição ou EAN" autocomplete="off"></label><label class="ca-label">Situação<select name="status">'+opt([['abertos','Em aberto'],['todos','Todos'],['fisicos','Conferidos fisicamente'],...Object.entries(labels).filter(([k])=>k!=='arquivado')],filaFiltro.status)+'</select></label><label class="ca-label">Origem<select name="tipo">'+opt([['todos','Todas'],...Object.entries(tipos).filter(([k])=>k!=='preservado')],filaFiltro.tipo)+'</select></label><label class="ca-label">Ordenar<select name="ordem">'+opt([['dsv','Maior D.S.V.'],['antigos','Mais antigos'],['az','Descrição A–Z']],filaFiltro.ordem)+'</select></label><div class="ca-row"><button type="submit" class="ca-btn primary">Buscar</button><button id="caScan" type="button" class="ca-btn" title="Ler código pela câmera">Ler código</button></div></form><div class="ca-compact-wrap" tabindex="0" aria-label="Lista de produtos com rolagem"><table class="ca-compact-table"><thead><tr><th>Produto / EAN</th><th>Qtd.</th><th>Recebimento</th><th>D.S.V.</th><th>Venda</th><th>Situação</th><th>Ações</th></tr></thead><tbody>'+ (d.itens.map((i,k)=>'<tr class="ca-compact-row '+esc(i.status)+'"><td><strong title="'+esc(i.descricao)+'">'+esc(i.descricao)+'</strong><small title="'+esc(tipos[i.tipo]||i.tipo)+' · '+num(i.ocorrencias)+' ocorrência(s) · Incluído: '+fmt(i.data_inclusao)+' · '+esc(i.ultima_observacao||'')+'">'+esc(i.codigo_original)+' · '+esc(tipos[i.tipo]||i.tipo)+'</small></td><td>'+(i.tipo==='manual'?'—':num(i.quantidade))+'</td><td>'+fmt(i.recebimento)+'</td><td>'+num(i.dsv)+'</td><td>'+fmt(i.data_venda)+(i.data_venda?' <small>'+num(i.quantidade_venda)+' un.</small>':'')+'</td><td>'+badge(i.status)+(i.status==='venda'&&i.conferido_fisicamente?'<small>Também conferido</small>':'')+'</td><td><div class="ca-actions">'+(!i.resolvido_em?'<button class="ca-btn primary" data-conferir="'+k+'" title="Conferir produto">Conferir</button>':'<span></span>')+(i.pode_desconferir?'<button class="ca-btn ca-danger-outline" data-desconf="'+k+'" title="Desconferir produto">Desconferir</button>':'<span></span>')+'<button class="ca-btn" data-hist="'+k+'" title="Histórico do produto">Histórico</button></div></td></tr>').join('')||'<tr><td colspan="7">'+empty('Nenhum produto corresponde aos filtros.')+'</td></tr>')+'</tbody></table></div><div id="caFilaPag" class="ca-pagination"></div></section>';
 root().querySelectorAll('[data-kpi]').forEach(b=>b.onclick=()=>{filaFiltro={status:b.dataset.kpi,tipo:'todos',ordem:filaFiltro.ordem,busca:'',pagina:1};navegar('fila');});
 $('caManual').onclick=adicionarManual;
 $('caFilaRefresh').onclick=()=>navegar('fila');
 $('caFiltro').onsubmit=e=>{e.preventDefault();filaFiltro={...Object.fromEntries(new FormData(e.currentTarget)),pagina:1};navegar('fila');};
 $('caScan').onclick=async()=>{try{if(!window.ManairaBarcodeCamera)throw Error('Leitor de câmera indisponível.');await window.ManairaBarcodeCamera.open({onDetected:codigo=>{if(!atual(n))return;$('caBusca').value=String(codigo);$('caFiltro').requestSubmit();}})}catch(e){avisar(e.message,true)}};
 root().querySelectorAll('[data-conferir]').forEach(b=>b.onclick=()=>conferir(d.itens[Number(b.dataset.conferir)]));
 root().querySelectorAll('[data-desconf]').forEach(b=>b.onclick=()=>desconferir(d.itens[Number(b.dataset.desconf)]));
 root().querySelectorAll('[data-hist]').forEach(b=>b.onclick=()=>historico(d.itens[Number(b.dataset.hist)].codigo));
 paginacao($('caFilaPag'),d,p=>{filaFiltro.pagina=p;navegar('fila');});
}
function abrirModal(titulo,html){
 fecharModal();const node=document.createElement('dialog');node.className='ca-dialog';
 node.innerHTML='<header class="ca-modal-head"><h3>'+esc(titulo)+'</h3><button type="button" class="ca-btn" data-fechar aria-label="Fechar">✕</button></header><div class="ca-modal-body">'+html+'</div>';
 document.body.appendChild(node);const m={node,busy:false,urls:[]};modal=m;
 node.querySelector('[data-fechar]').onclick=()=>fecharModal();
 node.addEventListener('cancel',e=>{e.preventDefault();fecharModal()});
 node.showModal();return m;
}
function fecharModal(force=false){if(!modal||modal.busy&&!force)return;const m=modal;modal=null;m.urls.forEach(u=>URL.revokeObjectURL(u));m.node.close();m.node.remove();}
async function comprimir(file){
 if(!file||!file.type.startsWith('image/'))throw Error('Selecione uma imagem válida.');
 if(file.size>30*1024*1024)throw Error('Imagem muito grande. Utilize uma foto de até 30 MB.');
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('Não foi possível abrir a imagem. Use JPG, PNG ou WEBP.'));img.src=url;});
  const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
  const b=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.80));if(!b||b.size>8*1024*1024)throw Error('Não foi possível comprimir a foto.');
  return new File([b],'prateleira.jpg',{type:'image/jpeg'});
 }finally{URL.revokeObjectURL(url);}
}
function adicionarManual(){
 const m=abrirModal('Adicionar produto à conferência','<form id="caManualBusca" class="ca-row"><input id="caManualTermo" required minlength="2" placeholder="Código, EAN ou descrição" style="flex:1"><button class="ca-btn primary">Pesquisar</button></form><div id="caManualResultados" class="ca-list"></div><form id="caManualForm" class="ca-list"><label class="ca-label">Produto selecionado<input id="caManualEscolha" readonly required></label><label class="ca-label">Motivo da inclusão<textarea id="caManualMotivo" required maxlength="1000"></textarea></label><p id="caManualMsg" class="ca-msg" hidden></p><button class="ca-btn primary" type="submit">Adicionar à conferência</button></form>');
 let escolhido=null,seq=0;
 $('caManualBusca').onsubmit=async e=>{e.preventDefault();const n=++seq;escolhido=null;$('caManualEscolha').value='';try{const itens=await api('/produtos?busca='+encodeURIComponent($('caManualTermo').value));if(modal!==m||n!==seq)return;$('caManualResultados').innerHTML=itens.map((i,k)=>'<button type="button" class="ca-btn" data-prod="'+k+'">'+esc(i.descricao)+' · '+esc(i.codigo_produto)+' · '+esc(i.codigo_ean||'')+'</button>').join('')||empty('Nenhum produto encontrado.');m.node.querySelectorAll('[data-prod]').forEach(b=>b.onclick=()=>{escolhido=itens[Number(b.dataset.prod)];$('caManualEscolha').value=escolhido.descricao+' · '+escolhido.codigo_produto;});}catch(e){if(modal===m)avisar(e.message,true,$('caManualMsg'));}};
 $('caManualForm').onsubmit=async e=>{e.preventDefault();if(m.busy)return;if(!escolhido){avisar('Selecione um produto.',true,$('caManualMsg'));return;}m.busy=true;const b=e.currentTarget.querySelector('button');b.disabled=true;try{await api('/manual',{method:'POST',body:JSON.stringify({codigo:escolhido.codigo_produto,motivo:$('caManualMotivo').value})});m.busy=false;fecharModal();filaFiltro={status:'todos',tipo:'todos',ordem:'dsv',busca:escolhido.codigo_produto,pagina:1};await navegar('fila');avisar('Produto incluído manualmente.');}catch(e){m.busy=false;b.disabled=false;if(modal===m)avisar(e.message,true,$('caManualMsg'));}};
}
function conferir(i){
 const m=abrirModal('Conferir produto','<h4>'+esc(i.descricao)+'</h4><p class="ca-sub">'+esc(i.codigo_original)+' · Quantidade no relatório: '+num(i.quantidade)+' · D.S.V.: '+num(i.dsv)+'</p><form id="caConfForm" class="ca-list"><label class="ca-label">Resultado<select name="acao" id="caAcao">'+opt([['conferido','Encontrado na prateleira'],['abastecido','Abastecido e conferido'],['divergente','Não encontrado / divergência'],['deposito','Localizado no depósito, ainda pendente'],['avaria','Avaria'],['estoque','Divergência de estoque'],['validade','Problema de validade'],['outros','Outros']],'conferido')+'</select></label><label class="ca-label"><span id="caFotoLabel">Foto do produto na prateleira (obrigatória)</span><input type="file" name="foto" id="caFoto" accept="image/*" capture="environment" required></label><img id="caFotoPrev" class="ca-photo-preview" hidden alt="Prévia da fotografia"><label class="ca-label"><span id="caObsLabel">Observação (opcional)</span><textarea name="observacao" maxlength="1000" id="caObs" placeholder="Localização ou situação encontrada"></textarea></label><p id="caConfMsg" class="ca-msg" hidden></p><button class="ca-btn primary" type="submit">Salvar conferência</button></form>');
 const form=$('caConfForm'),acao=$('caAcao'),foto=$('caFoto'),obs=$('caObs');let arquivo=null,photoSeq=0;
 function atualizar(){
  const positivo=['conferido','abastecido'].includes(acao.value);foto.required=!arquivo;obs.required=!positivo;
  $('caFotoLabel').textContent='Evidência fotográfica (obrigatória)';
  $('caObsLabel').textContent=positivo?'Observação (opcional)':'Justificativa ou localização (obrigatória)';
 }
 acao.onchange=atualizar;
 foto.onchange=async()=>{
  const seq=++photoSeq;arquivo=null;$('caFotoPrev').hidden=true;
  if(!foto.files[0]){form.querySelector('button[type=submit]').disabled=false;atualizar();return;}
  const btn=form.querySelector('button[type=submit]');btn.disabled=true;avisar('Preparando foto…',false,$('caConfMsg'));
  try{const f=await comprimir(foto.files[0]);if(modal!==m||seq!==photoSeq)return;arquivo=f;const url=URL.createObjectURL(f);m.urls.push(url);$('caFotoPrev').src=url;$('caFotoPrev').hidden=false;avisar('',false,$('caConfMsg'));}
  catch(e){if(modal===m&&seq===photoSeq){foto.value='';avisar(e.message,true,$('caConfMsg'));}}
  finally{if(modal===m&&seq===photoSeq){btn.disabled=false;atualizar();}}
 };
 form.onsubmit=async e=>{
  e.preventDefault();if(m.busy)return;
  const positivo=['conferido','abastecido'].includes(acao.value);
  if(!arquivo){avisar('Anexe uma evidência fotográfica antes de salvar.',true,$('caConfMsg'));return;}
  if(!positivo&&!obs.value.trim()){avisar('Informe a justificativa ou localização.',true,$('caConfMsg'));return;}
  const f=new FormData();f.append('acao',acao.value);f.append('observacao',obs.value);if(arquivo)f.append('foto',arquivo);
  m.busy=true;const btn=form.querySelector('button[type=submit]');btn.disabled=true;avisar('Salvando conferência…',false,$('caConfMsg'));
  try{await api('/conferir/'+i.id,{method:'POST',body:f});m.busy=false;if(modal===m){fecharModal();if(ativo()){await navegar('fila');avisar('Conferência registrada.');}}}
  catch(err){m.busy=false;btn.disabled=false;if(modal===m)avisar(err.message,true,$('caConfMsg'));}
 };
}
function tabelaItens(itens,limite=Infinity,comHistorico=false){
 return '<div class="ca-table-wrap"><table class="ca-table"><thead><tr><th>Código</th><th>Descrição</th><th>Quant.</th><th>Recebimento</th><th>D.S.V.</th>'+((itens[0]||{}).status?'<th>Situação</th>':'')+(comHistorico?'<th>Ações</th>':'')+'</tr></thead><tbody>'+itens.slice(0,limite).map(i=>'<tr><td>'+esc(i.codigo_original||i.codigo)+'</td><td>'+esc(i.descricao)+'</td><td>'+num(i.quantidade)+'</td><td>'+fmt(i.recebimento)+'</td><td>'+num(i.dsv)+'</td>'+(i.status?'<td>'+badge(i.status)+(i.status==='arquivado'&&i.status_original?'<small>Situação anterior: '+esc(labels[i.status_original]||i.status_original)+'</small>':'')+'</td>':'')+(comHistorico?'<td><button class="ca-btn" type="button" data-hist-rel="'+esc(i.codigo)+'">Histórico</button></td>':'')+'</tr>').join('')+'</tbody></table></div>';
}
async function renderImportacao(n){
 const d=await api('/relatorios?'+new URLSearchParams({...relFiltro,pagina:relPage}));if(!atual(n))return;
 relPage=d.pagina;
 $('caConteudo').innerHTML='<section class="ca-card"><h3>Importar relatório</h3><p class="ca-sub">Anexe PDF ou XLSX. Na planilha, a primeira aba precisa conter o título e as colunas do relatório.</p><form id="caImport" class="ca-import-fields"><label class="ca-label">Tipo<select name="tipo">'+opt(Object.entries(tipos).filter(([k])=>['recebidos','sem_venda'].includes(k)),'recebidos')+'</select></label><label class="ca-label">Arquivo<input type="file" name="arquivo" accept=".pdf,.xlsx" required></label><button class="ca-btn primary" type="submit">Visualizar relatório</button></form><div id="caPreview"></div></section><section class="ca-card"><h3>Histórico de importações</h3><form id="caRelFiltro" class="ca-filter"><label class="ca-label ca-busca">Nome do arquivo<input name="busca" value="'+esc(relFiltro.busca)+'" placeholder="Pesquisar relatório"></label><label class="ca-label">Situação<select name="situacao">'+opt([['todos','Todas'],['ativos','Ativas'],['excluidos','Excluídas']],relFiltro.situacao)+'</select></label><button class="ca-btn primary" type="submit">Buscar</button></form><div class="ca-table-wrap ca-import-history"><table class="ca-table"><thead><tr><th>Arquivo / Tipo</th><th>Período</th><th>Importação / Responsável</th><th>Produtos</th><th>Situação</th><th>Ações</th></tr></thead><tbody>'+ (d.itens.map((r,i)=>'<tr class="'+(r.excluido_em?'ca-report-deleted':'')+'"><td><b title="'+esc(r.arquivo)+'">'+esc(r.arquivo)+'</b><small>'+esc(tipos[r.tipo]||r.tipo)+'</small></td><td>'+fmt(r.periodo_inicio)+' a '+fmt(r.periodo_fim)+'</td><td>'+hora(r.importado_em)+'<small>'+esc(r.nome||'—')+'</small></td><td>'+num(r.produtos)+'</td><td>'+(r.excluido_em?'<span class="ca-status arquivado">Excluída</span><small>'+hora(r.excluido_em)+' · '+esc(r.nome_exclusao||'—')+'</small>':'<span class="ca-status conferido">Ativa</span>')+'</td><td><div class="ca-actions"><button class="ca-btn" data-rel="'+i+'">Visualizar</button>'+(!r.excluido_em&&config.gestao?'<button class="ca-btn ca-danger-outline" data-excluir-rel="'+i+'">Excluir</button>':'')+'</div></td></tr>').join('')||'<tr><td colspan="6">'+empty('Nenhum relatório encontrado.')+'</td></tr>')+'</tbody></table></div><div id="caRelPag" class="ca-pagination"></div></section>';
 $('caRelFiltro').onsubmit=e=>{e.preventDefault();relFiltro=Object.fromEntries(new FormData(e.currentTarget));relPage=1;navegar('importacao');};
 const form=$('caImport');let previewSeq=0;const limpar=()=>{++previewSeq;$('caPreview').innerHTML='';};form.elements.arquivo.onchange=limpar;form.elements.tipo.onchange=limpar;
 form.onsubmit=async e=>{
  e.preventDefault();const seq=++previewSeq,btn=form.querySelector('button[type=submit]'),body=new FormData(form);btn.disabled=true;
  $('caPreview').innerHTML=empty('Lendo relatório…');
  try{
   const r=await api('/previa',{method:'POST',body});if(!atual(n)||seq!==previewSeq)return;
   $('caPreview').innerHTML='<div class="ca-card" style="margin-top:14px"><div class="ca-row ca-between"><h3>Prévia · '+num(r.itens.length)+' produtos</h3><span class="ca-status">Ainda não salvo</span></div><p class="ca-sub">'+esc(r.arquivo)+' · '+fmt(r.periodo_inicio)+' a '+fmt(r.periodo_fim)+' · '+num(r.repetidos)+' repetições idênticas.</p>'+(r.existente?'<p class="ca-msg error">Este mesmo relatório já foi importado: '+esc(r.existente.arquivo)+'</p>':'')+'<label class="ca-label">Pesquisar na prévia<input id="caPreviewBusca" type="search" placeholder="Código ou descrição"></label><div id="caPreviewTabela"></div><div class="ca-row" style="margin-top:12px"><button class="ca-btn primary" id="caConfirmar" '+(r.existente?'disabled':'')+'>Confirmar importação</button><button class="ca-btn" id="caCancelar">Cancelar</button></div></div>';
   function lista(){const v=$('caPreviewBusca').value.toLowerCase(),rows=r.itens.filter(i=>i.codigo.includes(v)||i.descricao.toLowerCase().includes(v));$('caPreviewTabela').innerHTML='<p class="ca-sub">'+num(rows.length)+' produto(s)</p>'+tabelaItens(rows);}
   $('caPreviewBusca').oninput=lista;lista();$('caCancelar').onclick=limpar;
   $('caConfirmar').onclick=async()=>{
    const b=$('caConfirmar');b.disabled=true;const c=new FormData();for(const [k,v] of body)c.append(k,v);c.append('previa_hash',r.previa_hash);
    try{const result=await api('/importar',{method:'POST',body:c});if(atual(n)){relPage=1;relFiltro={busca:'',situacao:'todos'};await navegar('importacao');avisar('Importado: '+num(result.novos)+' novas ocorrências; '+num(result.vinculados)+' vinculadas ao histórico existente.');}}
    catch(e){if(atual(n)){avisar(e.message,true);b.disabled=false;}}
   };
  }catch(e){if(atual(n)&&seq===previewSeq){$('caPreview').innerHTML='';avisar(e.message,true);}}
  finally{if(atual(n))btn.disabled=false;}
 };
 root().querySelectorAll('[data-rel]').forEach(b=>b.onclick=async()=>{try{const r=await api('/relatorios/'+d.itens[Number(b.dataset.rel)].id);if(atual(n)){const m=abrirModal(r.arquivo,'<p class="ca-sub">'+num(r.itens.length)+' produtos · '+esc(tipos[r.tipo]||r.tipo)+'</p><p class="ca-sub">Importado: '+hora(r.importado_em)+' · '+esc(r.nome||'—')+'</p>'+(r.excluido_em?'<p class="ca-msg error">Excluído: '+hora(r.excluido_em)+' · '+esc(r.nome_exclusao||'—')+' · Motivo: '+esc(r.motivo_exclusao||'—')+'</p>':'')+tabelaItens(r.itens,Infinity,true));m.node.querySelectorAll('[data-hist-rel]').forEach(b=>b.onclick=()=>historico(b.dataset.histRel));}}catch(e){avisar(e.message,true)}});
 root().querySelectorAll('[data-excluir-rel]').forEach(b=>b.onclick=()=>excluirImportacao(d.itens[Number(b.dataset.excluirRel)]));
 paginacao($('caRelPag'),d,p=>{relPage=p;navegar('importacao');});
}
function confirmarAcao(titulo,contexto,descricao,botao,url,method,tab,retorno){
 const m=abrirModal(titulo,'<h4>'+esc(contexto)+'</h4><p class="ca-sub">'+esc(descricao)+'</p><form id="caConfirmAcao" class="ca-list"><label class="ca-label">Motivo obrigatório<textarea name="motivo" required maxlength="1000"></textarea></label><p class="ca-msg" id="caConfirmMsg" hidden></p><div class="ca-row"><button type="submit" class="ca-btn ca-danger">'+esc(botao)+'</button><button type="button" class="ca-btn" id="caCancelaAcao">Cancelar</button></div></form>');
 $('caCancelaAcao').onclick=()=>fecharModal();
 $('caConfirmAcao').onsubmit=async e=>{e.preventDefault();if(m.busy)return;const btn=e.currentTarget.querySelector('button[type=submit]');m.busy=true;btn.disabled=true;
 try{const d=await api(url,{method,body:JSON.stringify({confirmar:true,motivo:new FormData(e.currentTarget).get('motivo')})});m.busy=false;if(modal===m){fecharModal();if(ativo()){await navegar(tab);avisar(retorno(d));}}}
 catch(err){m.busy=false;btn.disabled=false;if(modal===m)avisar(err.message,true,$('caConfirmMsg'));}
 };
}
function excluirImportacao(r){
 confirmarAcao('Excluir importação',r.arquivo,'Todos os produtos exclusivos desta importação sairão da fila e dos indicadores, inclusive vendidos e conferidos. Inclusões manuais e produtos vinculados a outras importações ativas permanecerão. O arquivo, as fotos e o histórico continuarão disponíveis.','Confirmar exclusão','/relatorios/'+encodeURIComponent(r.id),'DELETE','importacao',d=>'Importação excluída: '+num(d.arquivados)+' produto(s) retirado(s) da fila e '+num(d.preservados)+' mantido(s) por inclusão manual ou outro relatório ativo.');
}
function desconferir(i){
 confirmarAcao('Desconferir produto',i.descricao,i.status==='venda'?'A venda comprovada será preservada. A conferência física será invalidada e o histórico anterior permanecerá intacto.':'A ocorrência volta para pendente. As evidências e o histórico serão mantidos.','Desconferir','/desconferir/'+encodeURIComponent(i.id),'POST','fila',d=>d.status==='venda'?'Conferência desfeita; venda preservada.':'Produto voltou para pendente.');
}
async function renderRecorrentes(n){
 const d=await api('/recorrentes?'+new URLSearchParams(recFiltro));if(!atual(n))return;
 recFiltro.pagina=d.pagina;
 $('caConteudo').innerHTML='<section class="ca-card"><h3>Produtos recorrentes</h3><p class="ca-sub">Ocorrências independentes por produto. Presença repetida na prateleira é um indício de baixo giro, não uma conclusão automática.</p><form id="caRecBusca" class="ca-row" style="margin:12px 0"><input name="busca" value="'+esc(recFiltro.busca)+'" placeholder="Código ou descrição" style="flex:1;min-width:140px"><button class="ca-btn primary">Buscar</button></form><div class="ca-table-wrap"><table class="ca-table"><thead><tr><th>Produto</th><th>Ocorrências</th><th>Na loja</th><th>Abastecidos</th><th>Com falha</th><th>Por venda</th><th>Pendentes</th><th></th></tr></thead><tbody>'+d.itens.map((i,k)=>'<tr><td><b>'+esc(i.descricao)+'</b><br><small>'+esc(i.codigo)+'</small></td><td>'+num(i.ocorrencias)+'</td><td>'+num(i.encontrados)+'</td><td>'+num(i.abastecidos)+'</td><td>'+num(i.ocorrencias_com_falha)+'</td><td>'+num(i.vendas)+'</td><td>'+num(i.pendentes)+'</td><td><button class="ca-btn" data-rec="'+k+'">Histórico</button></td></tr>').join('')+'</tbody></table></div>'+(!d.itens.length?empty('Nenhum histórico disponível.'):'')+'<div id="caRecPag" class="ca-pagination"></div></section>';
 $('caRecBusca').onsubmit=e=>{e.preventDefault();recFiltro={busca:new FormData(e.currentTarget).get('busca'),pagina:1};navegar('recorrentes');};
 root().querySelectorAll('[data-rec]').forEach(b=>b.onclick=()=>historico(d.itens[Number(b.dataset.rec)].codigo));
 paginacao($('caRecPag'),d,p=>{recFiltro.pagina=p;navegar('recorrentes');});
}
async function historico(codigo){
 const n=nav;
 try{
  const d=await api('/historico/'+encodeURIComponent(codigo));if(!atual(n))return;
  const m=abrirModal('Histórico do produto','<h4>'+esc(d.ocorrencias[0]?.descricao||codigo)+'</h4><p class="ca-sub">Código '+esc(codigo)+' · '+num(d.ocorrencias.length)+' ocorrência(s) exibidas.</p>'+d.ocorrencias.map(o=>'<section class="ca-card"><div class="ca-row ca-between"><b>Ocorrência #'+esc(o.id)+'</b>'+badge(o.arquivado_em?'arquivado':o.status)+'</div><p class="ca-sub">Incluído '+fmt(o.data_inclusao)+' · D.S.V. '+num(o.dsv)+'</p>'+d.eventos.filter(e=>String(e.ocorrencia_id)===String(o.id)).map(e=>'<article class="ca-event"><b>'+esc(eventos[e.acao]||e.acao)+'</b><br><small>'+hora(e.criado_em)+' · '+esc(e.nome||'Sistema')+'</small>'+(e.observacao?'<p>'+esc(e.observacao)+'</p>':'')+(e.acao==='VENDA_IDENTIFICADA'?'<p>Venda em '+fmt(e.detalhes?.data)+' · Quant. '+num(e.detalhes?.quantidade)+'</p>':'')+(e.tem_foto?'<div><button class="ca-btn" data-foto="'+esc(e.id)+'">Ver foto da conferência</button><div data-img="'+esc(e.id)+'"></div></div>':'')+'</article>').join('')+'</section>').join(''));
  m.node.querySelectorAll('[data-foto]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{const f=await api('/foto/'+b.dataset.foto);if(modal!==m)return;const url=new URL(f.url);if(url.protocol!=='https:')throw Error('Endereço da fotografia inválido.');const area=m.node.querySelector('[data-img="'+b.dataset.foto+'"]');const img=document.createElement('img');img.className='ca-photo-preview';img.alt='Evidência da conferência';img.src=url.href;area.replaceChildren(img);}catch(e){if(modal===m)m.node.querySelector('[data-img="'+b.dataset.foto+'"]').textContent=e.message;}finally{b.disabled=false;}});
 }catch(e){if(atual(n))avisar(e.message,true)}
}
async function renderDashboard(n,mensal){
 const d=await api('/dashboard?mes='+encodeURIComponent(mes||config.mes));if(!atual(n))return;
 const r=d.resumo,done=r.resolvidos_fisico+r.resolvidos_venda,pct=r.total?Math.round(done/r.total*100):0;
 const fechado=d.fechado;
 $('caConteudo').innerHTML='<section class="ca-card"><div class="ca-row ca-between"><div><h3>'+(mensal?'Fechamento mensal':'Acompanhamento mensal')+'</h3><p class="ca-sub">'+(fechado?'Mês fechado · fotografia histórica imutável.':'Mês em acompanhamento · pendências continuam automaticamente para o próximo mês.')+'</p></div><label class="ca-label">Mês de referência<input id="caMes" type="month" value="'+esc(mes||config.mes)+'"></label></div><div class="ca-grid" style="margin-top:12px">'+stat('Pendências anteriores',r.carregados)+stat('Novas ocorrências',r.novos)+stat('Resolvidas por venda',r.resolvidos_venda,'good')+stat('Conferências físicas',r.resolvidos_fisico,'good')+stat('Pendentes no mês',r.pendentes,'warn')+stat('Divergência / depósito',r.divergentes,'bad')+'</div><div class="ca-progress"><span style="width:'+pct+'%"></span></div><p class="ca-sub" style="margin-top:6px">'+pct+'% resolvido · '+num(done)+' de '+num(r.total)+' ocorrências</p>'+(mensal&&config.gestao&&!fechado?'<div class="ca-row" style="margin-top:14px"><button id="caFechar" class="ca-btn primary">Fechar mês definitivamente</button><small class="ca-sub">Disponível após o término do mês.</small></div>':'')+'</section><section class="ca-card"><h3>Fila operacional atual</h3><div class="ca-grid">'+stat('Em aberto',d.aberta.total,'warn')+stat('Não encontrados',d.aberta.divergentes,'bad')+stat('No depósito',d.aberta.deposito)+'</div><p class="ca-sub" style="margin-top:12px">Último dia de vendas disponível: <b>'+fmt(d.ultima_data)+'</b> · Última verificação: '+hora(d.sync?.atualizado_em)+'. Vendas positivas no banco da Consulta de Produtos, posteriores à referência do relatório, concluem automaticamente. A ausência de dados não elimina itens.</p>'+(!config.foto_configurada?'<p class="ca-msg error" style="margin-top:8px">Cloudinary não configurado. As conferências com foto precisam da configuração de armazenamento já utilizada pelo Board.</p>':'')+'</section>'+(mensal?'<section class="ca-card"><h3>Fechamentos salvos</h3><div id="caFechados"></div></section>':'');
 $('caMes').onchange=e=>{if(e.target.value){mes=e.target.value;navegar(aba);}};
 if($('caFechar'))$('caFechar').onclick=async()=>{if(!confirm('Fechar '+(mes||config.mes)+'? O resumo ficará congelado; pendências continuam na fila.'))return;const b=$('caFechar');b.disabled=true;try{await api('/fechamentos/'+(mes||config.mes),{method:'POST',body:JSON.stringify({confirmar:true})});await navegar('mensal');avisar('Fechamento salvo.');}catch(e){avisar(e.message,true);b.disabled=false;}};
 if(mensal){const f=await api('/fechamentos');if(!atual(n))return;$('caFechados').innerHTML=f.map((x,k)=>'<div class="ca-row ca-between" style="padding:9px 0;border-bottom:1px solid #e4eaf1"><div><b>'+esc(x.mes.slice(0,7))+'</b> · '+num(x.resumo.total)+' ocorrências · '+num(x.resumo.pendentes)+' pendentes<small class="ca-sub"> · '+hora(x.fechado_em)+'</small></div><button class="ca-btn" data-fechado="'+k+'">Ver fechamento</button></div>').join('')||empty('Nenhum mês fechado.');
 $('caFechados').querySelectorAll('[data-fechado]').forEach(b=>b.onclick=async()=>{try{const x=await api('/fechamentos/'+f[Number(b.dataset.fechado)].mes.slice(0,7));if(!atual(n))return;abrirModal('Fechamento '+x.mes.slice(0,7),'<div class="ca-grid">'+stat('Ocorrências',x.resumo.total)+stat('Por venda',x.resumo.resolvidos_venda,'good')+stat('Físicas',x.resumo.resolvidos_fisico,'good')+stat('Pendentes',x.resumo.pendentes,'warn')+'</div><div class="ca-table-wrap"><table class="ca-table"><thead><tr><th>Código</th><th>Produto</th><th>Incluído</th><th>Situação no fechamento</th></tr></thead><tbody>'+x.itens.map(i=>'<tr><td>'+esc(i.codigo)+'</td><td>'+esc(i.descricao)+'</td><td>'+fmt(i.data_inclusao)+'</td><td>'+badge(i.status_mes)+'</td></tr>').join('')+'</tbody></table></div>');}catch(e){avisar(e.message,true)}});
 }
}
window.sairConferenciaAbastecimento=()=>{++nav;fecharModal(true);window.ManairaBarcodeCamera?.close();};
window.abrirConferenciaAbastecimento=async()=>{
 if(typeof exigirModulo==='function'&&!exigirModulo('conferencia_abastecimento','Conferência de Abastecimento'))return;
 setModule('conferencia-abastecimento');setView('conferencia-abastecimento');
 if($('setorTitulo'))$('setorTitulo').textContent='Conferência de Abastecimento';
 if($('setorDescricao'))$('setorDescricao').textContent='Fila contínua, evidência fotográfica e acompanhamento mensal.';
 const n=++nav;root().innerHTML='<div class="ca-card">Carregando módulo…</div>';
 try{config=await api('/estado');if(!atual(n))return;mes=config.mes;if(aba==='importacao'&&!config.gestao)aba='fila';await navegar(aba);}catch(e){if(atual(n))root().innerHTML='<div class="ca-msg error">'+esc(e.message)+'</div>';}
};
window.navegarConferenciaAbastecimento=navegar;
window.addEventListener('pagehide',()=>window.sairConferenciaAbastecimento());
})();
