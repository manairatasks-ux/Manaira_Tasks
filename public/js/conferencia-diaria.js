/* Manaíra Board V74.110 — Conferência Diária: verificação do preço vigente dos itens pendentes. */
(()=>{'use strict';
const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>v==null?'—':Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL',minimumFractionDigits:2,maximumFractionDigits:3});
const date=v=>v?String(v).slice(0,10).split('-').reverse().join('/'):'—';
const tipos={alterados:'Preços alterados',entrando:'Entrando em promoção',saindo:'Saindo de promoção'};
let pin='',ano=null,mes=null,dia=null,lista=[],aba='operacao',filtro='todos';
let precosGz=new Map(),checagemId=0,checagemEmAndamento=false,navegacaoId=0;
let mensagemGz='',controladoresGz=new Set();
function cancelarVerificacao(){
 ++checagemId;checagemEmAndamento=false;
 for(const controller of controladoresGz)controller.abort();
 controladoresGz.clear();
}
function telaOperacional(){return aba==='operacao'&&!!root()&&!root().classList.contains('hidden');}
const root=()=>$('conferenciaDiariaPanel');
const currentYear=()=>new Date().getFullYear();
async function api(url,opts={},admin=false){const token=window.state?.token||localStorage.getItem('mb_token');const headers={...(token?{Authorization:'Bearer '+token}:{}),...(admin?{'X-Conferencia-Senha':pin}:{}),...(opts.body instanceof FormData?{}:{'Content-Type':'application/json'}),...(opts.headers||{})};const r=await fetch('/api/conferencia-diaria'+url,{...opts,headers});const data=await r.json().catch(()=>({error:'Resposta inválida do servidor.'}));if(!r.ok)throw Error(data.error||'Falha na requisição.');return data}
function aviso(msg,err=false){const el=$('cdAviso');if(el){el.textContent=msg;el.hidden=false;el.className=err?'cd-alert erro':'cd-alert';}}
const status=d=>d.itens===0?'vazio':(d.dia&&Number(d.lotes)<3?'pendente':Number(d.conferidos)===Number(d.itens)?'concluido':'pendente');
const selo=s=>s==='concluido'?'Concluído':s==='vazio'?'Sem itens':'Pendente';
const marca=s=>`<span class="cd-state ${esc(s)}">${selo(s)}</span>`;
function base(){root().innerHTML=`<div class="cd-shell"><div class="cd-head"><div><h2>Conferência Diária</h2><p>Preços, entradas e saídas de promoção · Conferência operacional</p></div><button id="cdAdminBtn" class="cd-outline">${aba==='admin'?'Voltar à operação':'🔒 Administração'}</button></div><div id="cdAviso" class="cd-alert" hidden></div><div id="cdConteudo"></div></div>`;$('cdAdminBtn').onclick=()=>{if(aba==='admin'){aba='operacao';pin='';abrir()}else entrarAdmin()};}
async function abrir(){cancelarVerificacao();++navegacaoId;base();if(aba==='admin')return adminUI();return arvore();}
// Navegação por caminho, com uma única listagem.
const nomesMeses=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const voltar=[],avancar=[];
const caminho=()=>[ano,mes,dia];
function navegar(destino,registrar=true){if(registrar){voltar.push(caminho());avancar.length=0;}[ano,mes,dia]=destino;return arvore();}
const folderItem=(text,meta,st,attr)=>`<button type="button" class="cd-folder-item" ${attr}><span class="cd-folder-name"><span aria-hidden="true">📁</span><strong>${esc(text)}</strong></span><small>${esc(meta)}</small>${marca(st)}</button>`;
async function arvore(){
 cancelarVerificacao();const nav=++navegacaoId;precosGz.clear();mensagemGz='';
 const target=$('cdConteudo');if(!target)return;
 target.innerHTML='<p class="cd-count">Carregando pastas de conferência...</p>';
 try{
  const anosData=await api('/anos');if(nav!==navegacaoId||!telaOperacional())return;const anosList=anosData.length?anosData:[{ano:currentYear(),itens:0,conferidos:0}];
  if(ano!=null&&!anosList.some(a=>Number(a.ano)===Number(ano)))ano=mes=dia=null;
  const mesesList=ano!=null?await api('/meses/'+ano):[];if(nav!==navegacaoId||!telaOperacional())return;
  if(mes!=null&&!mesesList.some(m=>Number(m.mes)===Number(mes)))mes=dia=null;
  const diasList=ano!=null&&mes!=null?await api(`/dias/${ano}/${mes}`):[];if(nav!==navegacaoId||!telaOperacional())return;
  if(dia!=null&&!diasList.some(d=>String(d.dia).slice(0,10)===dia))dia=null;
  const rows=ano==null?anosList.map(a=>folderItem(a.ano,`${a.conferidos}/${a.itens} conferidos`,status(a),`data-ano="${a.ano}"`)):mes==null?mesesList.map(m=>folderItem(nomesMeses[m.mes-1],`${m.conferidos}/${m.itens} conferidos`,status(m),`data-mes="${m.mes}"`)):diasList.map(d=>folderItem(date(d.dia),`${d.conferidos}/${d.itens} conferidos · ${d.divergentes} divergências`,status(d),`data-dia="${String(d.dia).slice(0,10)}"`));
  target.innerHTML=`<div class="cd-explorer"><div role="navigation" class="cd-nav" aria-label="Navegação de pastas"><button id="cdBack" title="Voltar" aria-label="Voltar" ${voltar.length?'':'disabled'}>←</button><button id="cdForward" title="Avançar" aria-label="Avançar" ${avancar.length?'':'disabled'}>→</button><button id="cdUp" title="Subir um nível" aria-label="Subir um nível" ${ano==null?'disabled':''}>↑</button><div class="cd-address"><span aria-hidden="true">📁</span><button data-level="0">Conferência Diária</button>${ano!=null?`<span>›</span><button data-level="1">${ano}</button>`:''}${mes!=null?`<span>›</span><button data-level="2">${nomesMeses[mes-1]}</button>`:''}${dia?`<span>›</span><button data-level="3">${date(dia)}</button>`:''}</div><button id="cdRefresh" title="Atualizar" aria-label="Atualizar">⟳</button></div>${dia?'':`<div class="cd-file-list"><div class="cd-file-header"><span>Nome</span><span>Conferência</span><span>Situação</span></div>${rows.join('')||'<p class="cd-explorer-empty">Nenhuma pasta disponível.</p>'}</div>`}</div><div id="cdDiaArea"></div>`;
  $('cdBack').onclick=()=>{if(voltar.length){avancar.push(caminho());navegar(voltar.pop(),false)}};
  $('cdForward').onclick=()=>{if(avancar.length){voltar.push(caminho());navegar(avancar.pop(),false)}};
  $('cdUp').onclick=()=>navegar(dia?[ano,mes,null]:mes!=null?[ano,null,null]:[null,null,null]);
  $('cdRefresh').onclick=()=>arvore();
  target.querySelectorAll('[data-level]').forEach(b=>b.onclick=()=>{const n=Number(b.dataset.level),p=caminho().map((v,i)=>i<n?v:null);if(p.some((v,i)=>v!==caminho()[i]))navegar(p)});
  target.querySelectorAll('[data-ano]').forEach(b=>b.onclick=()=>navegar([Number(b.dataset.ano),null,null]));
  target.querySelectorAll('[data-mes]').forEach(b=>b.onclick=()=>navegar([ano,Number(b.dataset.mes),null]));
  target.querySelectorAll('[data-dia]').forEach(b=>b.onclick=()=>navegar([ano,mes,b.dataset.dia]));
  if(dia)await carregarDia(true);
 }catch(e){if(nav===navegacaoId&&telaOperacional())aviso(e.message,true)}
}
const counts=arr=>({total:arr.length,conferidos:arr.filter(x=>x.status==='conferido').length,divergentes:arr.filter(x=>x.status==='divergente').length});
async function carregarDia(consultar=true){
 const data=dia,nav=navegacaoId;
 if(!data||!telaOperacional())return;
 try{
  if(consultar){cancelarVerificacao();precosGz=new Map();mensagemGz='Preparando consulta dos preços…';}
  const novos=await api('/dia/'+data);
  if(nav!==navegacaoId||dia!==data||!telaOperacional())return;
  const area=$('cdDiaArea');if(!area)return;
  const tipoAnterior=consultar?'todos':($('cdTipo')?.value||'todos'),buscaAnterior=consultar?'':($('cdBusca')?.value||'');
  lista=novos;const c=counts(lista),pendentes=lista.filter(v=>v.status==='pendente');
  const idsPendentes=new Set(pendentes.map(v=>Number(v.id)));
  for(const id of precosGz.keys())if(!idsPendentes.has(id))precosGz.delete(id);
  // Se um produto foi desconferido, voltará a ser consultado automaticamente.
  const precisaConsultar=consultar||pendentes.some(v=>!precosGz.has(Number(v.id)));
  if(precisaConsultar){
   cancelarVerificacao();
   precosGz=new Map(pendentes.map(v=>[Number(v.id),{situacao:'verificando'}]));
   mensagemGz='Preparando consulta dos preços…';
  }
  area.innerHTML=`<div class="cd-summary"><strong>${date(data)}</strong><span>${c.conferidos} / ${c.total} conferidos</span><span class="cd-warning">${c.divergentes} divergências</span><button id="cdAtualizarGz" type="button" class="cd-outline cd-refresh-prices">⟳ Atualizar preços GZ</button><div class="cd-gz-legend" aria-label="Legenda do preço atual"><span><i class="cd-gz-dot atualizado" aria-hidden="true"></i> Atualizado</span><span><i class="cd-gz-dot desatualizado" aria-hidden="true"></i> Desatualizado</span><span><i class="cd-gz-dot verificando" aria-hidden="true"></i> Consultando</span><span><i class="cd-gz-dot indisponivel" aria-hidden="true"></i> Sem consulta</span></div><small id="cdProgressGz" class="cd-gz-progress" role="status" aria-live="polite">${esc(mensagemGz||'Atualize para consultar os preços novamente.')}</small></div><div class="cd-filters"><label>Relatório<select id="cdTipo"><option value="todos">Todos os relatórios</option>${Object.entries(tipos).map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}</select></label><label>Situação<select id="cdStatus"><option value="todos">Todos</option><option value="pendente">Pendentes</option><option value="conferido">Conferidos</option><option value="divergente">Divergências</option></select></label><label class="cd-query">Pesquisar<input id="cdBusca" placeholder="Código ou descrição"></label></div><div id="cdLista"></div>`;
  $('cdStatus').value=filtro;$('cdTipo').value=tipoAnterior;$('cdBusca').value=buscaAnterior;
  $('cdTipo').onchange=mostrar;$('cdStatus').onchange=e=>{filtro=e.target.value;mostrar()};$('cdBusca').oninput=mostrar;
  $('cdAtualizarGz').onclick=()=>void verificarPrecosGz();
  $('cdAtualizarGz').disabled=checagemEmAndamento||precisaConsultar;
  mostrar();
  if(precisaConsultar)void verificarPrecosGz();
 }catch(e){if(nav===navegacaoId&&dia===data&&telaOperacional())aviso(e.message,true)}
}
function sequencia(v){
 const lista=Array.isArray(v.historico_precos)?v.historico_precos:[];
 return lista.length?lista.map(h=>money(h.preco)): [money(v.preco_referencia)];
}
function precosLinha(v){
 if(v.tipo==='alterados'){
  return `<div class="cd-price-current"><strong>${money(v.preco_referencia)}</strong></div>`;
 }
 if(v.tipo==='saindo')return `<div class="cd-promo-prices cd-exit"><div class="cd-old-values"><s>De ${money(v.preco_normal_terminal)}</s><s>Por ${money(v.preco_promocional_terminal)}</s></div><strong class="cd-exit-current">${money(v.preco_referencia)}</strong><small class="cd-promo-period">${date(v.inicio_promocao)} até ${date(v.fim_promocao)}</small></div>`;
 return `<div class="cd-promo-prices"><div class="cd-promo-values"><span>De <s>${money(v.preco_normal_terminal)}</s></span><strong>Por ${money(v.preco_promocional_terminal)}</strong></div><small class="cd-promo-period">${date(v.inicio_promocao)} até ${date(v.fim_promocao)}</small></div>`;
}
function indicadorGz(v){
 if(v.status!=='pendente')return '';
 // Ainda não existe resultado na primeira renderização. Nunca acessar propriedades
 // de undefined e nunca declarar um preço desatualizado sem resposta da GZ.
 const r=precosGz.get(Number(v.id))||{situacao:'verificando'};
 const validas=['atualizado','desatualizado','indisponivel','verificando'];
 const situacao=validas.includes(r.situacao)?r.situacao:'indisponivel';
 const titulo=situacao==='atualizado'?'Preço atual igual ao relatório':situacao==='desatualizado'?'Preço do relatório desatualizado. Preço atual: '+money(r.preco_atual):situacao==='indisponivel'?(r.motivo||'Não foi possível conferir o preço na GZ'):'Aguardando consulta à GZ';
 return `<span class="cd-gz-indicator" title="${esc(titulo)}" aria-label="${esc(titulo)}"><span class="cd-gz-dot ${situacao}" aria-hidden="true"></span>${situacao==='desatualizado'?`<small>GZ: ${money(r.preco_atual)}</small>`:situacao==='indisponivel'?'<small>Sem consulta</small>':''}</span>`;
}
function atualizarProgresso(texto){
 mensagemGz=texto;const el=$('cdProgressGz');if(el)el.textContent=texto;
}
async function verificarPrecosGz(){
 if(!dia||!$('cdProgressGz')||!telaOperacional())return;
 cancelarVerificacao();
 const meuTurno=checagemId,data=dia,nav=navegacaoId;
 const vigente=()=>meuTurno===checagemId&&data===dia&&nav===navegacaoId&&telaOperacional()&&!!$('cdProgressGz');
 const pendentes=lista.filter(v=>v.status==='pendente');
 precosGz=new Map(pendentes.map(v=>[Number(v.id),{situacao:'verificando'}]));
 checagemEmAndamento=true;
 const botao=$('cdAtualizarGz');if(botao)botao.disabled=true;
 try{
  mostrar();
  if(!pendentes.length){atualizarProgresso('Nenhum item pendente para consultar.');return;}
  let processados=0,desatualizados=0,indisponiveis=0;
  atualizarProgresso(`GZ: 0/${pendentes.length} produtos consultados`);
  // Cada requisição tem até 3 itens (3 workers no servidor). Assim, um lote não
  // expira enquanto dezenas de consultas individuais ainda estão na fila.
  const lotes=[];for(let i=0;i<pendentes.length;i+=3)lotes.push(pendentes.slice(i,i+3));
  let cursor=0;
  async function worker(){
   while(vigente()&&cursor<lotes.length){
    const lote=lotes[cursor++];let resultados=[];
    const controller=new AbortController();
    controladoresGz.add(controller);
    const deadline=setTimeout(()=>controller.abort(),55000);
    try{
     const response=await api('/precos-atuais',{method:'POST',body:JSON.stringify({data,ids:lote.map(v=>v.id)}),signal:controller.signal});
     resultados=Array.isArray(response.resultados)?response.resultados:[];
    }catch(err){
     const motivo=controller.signal.aborted?'Tempo limite ou consulta interrompida.':err?.message||'Falha na consulta GZ.';
     resultados=lote.map(v=>({id:v.id,situacao:'indisponivel',motivo}));
    }finally{clearTimeout(deadline);controladoresGz.delete(controller);}
    if(!vigente())return;
    const mapa=new Map(resultados.map(v=>[Number(v.id),v]));
    const aindaPendentes=new Set(lista.filter(v=>v.status==='pendente').map(v=>Number(v.id)));
    for(const v of lote){
     const id=Number(v.id),r=mapa.get(id)||{situacao:'indisponivel',motivo:'Não foi possível verificar este produto.'};
     if(aindaPendentes.has(id))precosGz.set(id,r);
     processados++;if(r.situacao==='desatualizado')desatualizados++;if(r.situacao==='indisponivel')indisponiveis++;
    }
    atualizarProgresso(`GZ: ${processados}/${pendentes.length} consultados · ${desatualizados} desatualizados · ${indisponiveis} indisponíveis`);
    mostrar();
   }
  }
  await Promise.all(Array.from({length:Math.min(2,lotes.length)},()=>worker()));
  if(vigente())atualizarProgresso(`GZ: verificação concluída · ${processados}/${pendentes.length} itens · ${desatualizados} desatualizados · ${indisponiveis} sem resposta${indisponiveis?' (use Atualizar preços GZ para tentar novamente)':''}`);
 }catch(err){
  if(vigente()){for(const v of pendentes){const id=Number(v.id);if(precosGz.get(id)?.situacao==='verificando')precosGz.set(id,{situacao:'indisponivel',motivo:'Consulta interrompida.'});}atualizarProgresso('Não foi possível concluir a consulta. Use Atualizar preços GZ para tentar novamente.');mostrar();}
 }finally{
  if(meuTurno===checagemId){checagemEmAndamento=false;const b=$('cdAtualizarGz');if(b)b.disabled=false;}
 }
}
function mostrar(){
 if(!$('cdLista')||!telaOperacional())return;
 const tipo=$('cdTipo')?.value||'todos',q=($('cdBusca')?.value||'').trim().toLowerCase(),sit=$('cdStatus')?.value||'todos';
 const arr=lista.filter(v=>(tipo==='todos'||v.tipo===tipo)&&(sit==='todos'||v.status===sit)&&(!q||[v.codigo,v.ean,v.descricao].some(x=>String(x||'').toLowerCase().includes(q))));
 const display=arr.map(v=>`<div class="cd-row cd-type-${esc(v.tipo)} ${v.tipo==='entrando'||v.tipo==='saindo'?'cd-row-promo':''} ${v.status==='conferido'?'cd-row-done':v.status==='divergente'?'cd-row-divergent':''}"><span class="cd-dot ${v.status}" title="${esc(v.status)}"></span><div class="cd-description"><strong>${esc(v.descricao)}</strong><small>${esc(v.codigo)} · <span class="cd-type-label">${esc(tipos[v.tipo])}</span></small>${v.conferido_nome?`<small>Por ${esc(v.conferido_nome)} · ${esc(v.conferido_em?new Date(v.conferido_em).toLocaleString('pt-BR'):'')}</small>`:''}</div><div class="cd-price">${precosLinha(v)}</div><div class="cd-points">${v.pontos?.length?`${v.pontos.length} ${v.pontos.length===1?'ponto':'pontos'}`:'Sem pontos cadastrados'}</div><div class="cd-actions">${indicadorGz(v)}<button data-more="${v.id}" class="cd-help" aria-label="Ver informações do produto ${esc(v.codigo)}" title="Mais informações">?</button><button data-check="${v.id}" class="cd-check" aria-label="${v.status==='conferido'?'Desconferir produto':'Conferir produto'}">${v.status==='conferido'?'✓ Conferido':v.status==='divergente'?'⚠ Divergente':'Conferir'}</button></div></div>`).join('');
 $('cdLista').innerHTML=`<p class="cd-count">${arr.length} produto(s) na lista${sit==='conferido'?' · Conferidos':' · Inclui os já conferidos'}</p>${display||'<p>Nenhum produto corresponde aos filtros.</p>'}`;
 root().querySelectorAll('[data-more]').forEach(b=>b.onclick=()=>detalhes(lista.find(x=>x.id==b.dataset.more)));
 root().querySelectorAll('[data-check]').forEach(b=>b.onclick=()=>conferir(lista.find(x=>x.id==b.dataset.check)));
}
function overlay(content){const x=document.createElement('div');x.className='cd-backdrop';x.innerHTML=`<div class="cd-modal" role="dialog" aria-modal="true"><div class="cd-modal-body">${content}</div></div>`;document.body.append(x);x.addEventListener('click',e=>{if(e.target===x||e.target.closest('[data-close-cd]'))x.remove()});return x}
function precoAtualDetalhe(v){
 const r=precosGz.get(Number(v.id));if(!r||v.status!=='pendente')return '';
 if(r.situacao==='desatualizado')return `<p class="cd-gz-diff"><b>Preço atual na GZ:</b> ${money(r.preco_atual)} · Referência desatualizada. ${r.em_promocao?'Promoção vigente.':''}</p>`;
 if(r.situacao==='atualizado')return `<p class="cd-gz-ok"><b>Preço atual confirmado pela GZ:</b> ${money(r.preco_atual)}</p>`;
 if(r.situacao==='indisponivel')return `<p class="cd-gz-unknown"><b>Consulta GZ indisponível:</b> ${esc(r.motivo||'Não confirmada.')}</p>`;
 return '<p class="cd-gz-unknown">Aguardando consulta à GZ...</p>';
}
function detailsMarkup(v){return `<h3>${esc(v.descricao)}</h3><p><b>Código:</b> ${esc(v.codigo)} ${v.ean&&v.ean!==v.codigo?'· EAN '+esc(v.ean):''}</p><p><b>Relatório:</b> ${esc(tipos[v.tipo])}</p><p><b>Preço de referência (terminal):</b> ${money(v.preco_referencia)}</p>${precoAtualDetalhe(v)}${v.tipo==='alterados'?`<p><b>Sequência de alterações:</b> ${sequencia(v).join(' → ')}</p>${Array.isArray(v.historico_precos)&&v.historico_precos.length?`<ul>${v.historico_precos.map(h=>`<li>${esc(h.hora||'')} — ${money(h.preco)} ${esc(h.usuario||'')}</li>`).join('')}</ul>`:''}`:''}${v.preco_normal_terminal!=null?`<p>Preço normal terminal: ${money(v.preco_normal_terminal)}</p>`:''}${v.preco_promocional_terminal!=null?`<p>Preço promocional terminal: ${money(v.preco_promocional_terminal)}</p>`:''}${v.inicio_promocao?`<p>Promoção: ${date(v.inicio_promocao)} até ${date(v.fim_promocao)}</p>`:''}${v.alterado_em?`<p>Última alteração: ${esc(new Date(v.alterado_em).toLocaleString('pt-BR'))} · ${esc(v.usuario_alteracao||'')}</p>`:''}<h4>Locais de exposição cadastrados (${v.pontos?.length||0})</h4>${v.pontos?.length?`<ul>${v.pontos.map(p=>`<li>${esc(p.tipo)} · ${esc(p.ponto_codigo)} — ${esc(p.ponto_nome)}</li>`).join('')}</ul>`:'<p>Nenhum vínculo cadastrado em Pontos Sazonais.</p>'}<p><b>Conferência:</b> ${esc(v.status)} ${v.conferido_nome?'por '+esc(v.conferido_nome):''} ${v.conferido_em?esc(new Date(v.conferido_em).toLocaleString('pt-BR')):''}</p>${v.preco_encontrado!=null?`<p>Preço encontrado: ${money(v.preco_encontrado)}</p>`:''}${v.observacao?`<p>Observação: ${esc(v.observacao)}</p>`:''}`}
function detalhes(v){overlay(`${detailsMarkup(v)}<div class="cd-buttons"><button data-close-cd>Fechar</button><button data-edit-cd>Registrar situação / divergência</button></div>`).querySelector('[data-edit-cd]').onclick=()=>{document.querySelector('.cd-backdrop')?.remove();editarSituacao(v)}}
function editarSituacao(v){const x=overlay(`<h3>Conferir produto</h3><p><strong>${esc(v.descricao)}</strong></p><p>Preço terminal de referência: <b>${money(v.preco_referencia)}</b></p>${precoAtualDetalhe(v)}${v.pontos?.length>1?`<p class="cd-warning">⚠ Produto cadastrado em ${v.pontos.length} pontos de exposição. Confira todos os locais.</p>`:''}<form id="cdCheckForm"><label>Situação<select name="status"><option value="pendente">Pendente</option><option value="conferido">Conferido · preço correto</option><option value="divergente">Divergência encontrada</option></select></label><label>Preço encontrado na loja (opcional)<input name="preco_encontrado" type="number" step="0.001" min="0" placeholder="0,00" value="${v.preco_encontrado??''}"></label><label>Observação<textarea name="observacao" rows="3" placeholder="Descreva divergência ou providência">${esc(v.observacao||'')}</textarea></label><div class="cd-buttons"><button type="button" data-close-cd>Cancelar</button><button type="submit">Salvar conferência</button></div></form><p id="cdModalErro" class="cd-error"></p>`);const f=x.querySelector('form');f.elements.status.value=v.status;f.onsubmit=async e=>{e.preventDefault();const btn=f.querySelector('[type=submit]');btn.disabled=true;try{await api('/item/'+v.id,{method:'PUT',body:JSON.stringify(Object.fromEntries(new FormData(f)))});x.remove();await carregarDia(false);aviso('Conferência registrada.')}catch(err){x.querySelector('#cdModalErro').textContent=err.message}finally{btn.disabled=false}}}
function conferir(v){
 const desfazer=v.status==='conferido',status=desfazer?'pendente':'conferido';
 const x=overlay(`<h3>${desfazer?'Desconferir produto':'Confirmar conferência'}</h3><p>Deseja realmente ${desfazer?'desconferir este produto':'marcar este produto como conferido'}?</p><p><strong>${esc(v.descricao)}</strong> · ${money(v.preco_referencia)}</p>${precoAtualDetalhe(v)}${!desfazer&&v.pontos?.length>1?`<p class="cd-warning">Confira todos os ${v.pontos.length} pontos cadastrados.</p>`:''}${!desfazer&&precosGz.get(Number(v.id))?.situacao==='desatualizado'?'<p class="cd-warning">Atenção: a referência está desatualizada na GZ. Confira o preço atual e a etiqueta antes de confirmar.</p>':''}<form><div class="cd-buttons"><button type="button" data-close-cd>Cancelar</button><button type="submit">${desfazer?'Sim, desconferir':'Sim, confirmar'}</button></div></form><p id="cdModalErro" class="cd-error" role="alert"></p>`);
 const f=x.querySelector('form');f.onsubmit=async e=>{e.preventDefault();const btn=f.querySelector('[type=submit]');btn.disabled=true;try{const tipo=$('cdTipo')?.value,q=$('cdBusca')?.value;await api('/item/'+v.id,{method:'PUT',body:JSON.stringify({status})});x.remove();await carregarDia(false);if($('cdTipo')&&tipo)$('cdTipo').value=tipo;if($('cdBusca'))$('cdBusca').value=q||'';mostrar();aviso(desfazer?'Conferência desfeita.':'Conferência registrada.')}catch(err){x.querySelector('#cdModalErro').textContent=err.message}finally{btn.disabled=false}};
}
async function adminEstado(){return api('/admin/estado')}
function formSenha(titulo,descricao,campos,onSubmit){
 const x=overlay(`<h3>${esc(titulo)}</h3><p>${esc(descricao)}</p><form id="cdSenhaForm">${campos.map(c=>`<label>${esc(c.label)}<input name="${c.name}" type="password" autocomplete="new-password" maxlength="128" required></label>`).join('')}<div class="cd-buttons"><button type="button" data-close-cd>Cancelar</button><button type="submit">Salvar</button></div></form><p id="cdModalErro" class="cd-error" role="alert"></p>`);
 const f=x.querySelector('form');f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector('[type=submit]');b.disabled=true;const vals=Object.fromEntries(new FormData(f));try{await onSubmit(vals);x.remove()}catch(err){x.querySelector('#cdModalErro').textContent=err.message}finally{b.disabled=false}};
 return x;
}
function criarSenha(){formSenha('Primeiro acesso · Criar senha','Somente o administrador principal pode definir a senha inicial da Conferência Diária.',[{name:'senha',label:'Nova senha'},{name:'confirmar',label:'Confirme a senha'}],async v=>{
 if(v.senha!==v.confirmar)throw Error('As senhas não conferem.');await api('/admin/configurar',{method:'POST',body:JSON.stringify({senha:v.senha})});pin=v.senha;aba='admin';abrir();
})}
function redefinirSenha(){formSenha('Redefinir senha administrativa','O administrador principal pode definir uma nova senha sem conhecer a anterior. A senha antiga deixa de funcionar.',[{name:'nova_senha',label:'Nova senha'},{name:'confirmar',label:'Confirme a nova senha'}],async v=>{
 if(v.nova_senha!==v.confirmar)throw Error('As senhas não conferem.');await api('/admin/redefinir-senha',{method:'POST',body:JSON.stringify({nova_senha:v.nova_senha})});pin=v.nova_senha;aba='admin';abrir();
})}
function alterarSenha(){formSenha('Alterar senha administrativa','Informe a senha atual e defina uma nova.',[{name:'antiga',label:'Senha atual'},{name:'nova_senha',label:'Nova senha'},{name:'confirmar',label:'Confirme a nova senha'}],async v=>{
 if(v.nova_senha!==v.confirmar)throw Error('As senhas não conferem.');const anterior=pin;pin=v.antiga;try{await api('/admin/alterar-senha',{method:'POST',body:JSON.stringify({nova_senha:v.nova_senha})},true);pin=v.nova_senha;aba='admin';abrir()}catch(err){pin=anterior;throw err}
})}
async function entrarAdmin(){
 try{
 const estado=await adminEstado();
 if(!estado.configurada){if(estado.administrador_principal)return criarSenha();return aviso('A senha da Conferência Diária ainda não foi criada. Solicite a configuração ao administrador principal.',true)}
 if(pin){try{await api('/admin/verificar',{method:'POST'},true);aba='admin';return abrir()}catch{pin=''}}
 const x=overlay(`<h3>Administração · Conferência Diária</h3><p>Informe a senha administrativa para importar e gerenciar os relatórios.</p><form id="cdPinForm"><label>Senha<input type="password" name="senha" autocomplete="current-password" required autofocus></label><div class="cd-buttons"><button type="button" data-close-cd>Cancelar</button><button type="submit">Entrar</button></div></form>${estado.administrador_principal?'<button type="button" id="cdRecuperarSenha" class="cd-outline">Esqueci a senha · Redefinir como administrador principal</button>':''}<p id="cdModalErro" class="cd-error"></p>`);
 if(estado.administrador_principal)x.querySelector('#cdRecuperarSenha').onclick=()=>{x.remove();redefinirSenha()};
 x.querySelector('form').onsubmit=async e=>{e.preventDefault();pin=x.querySelector('[name=senha]').value;try{await api('/admin/verificar',{method:'POST'},true);x.remove();aba='admin';abrir()}catch(err){pin='';x.querySelector('#cdModalErro').textContent=err.message}};
 }catch(err){aviso(err.message,true)}
}
function resumoLote(l){
 return {itens:Number(l.itens||0),pendentes:Number(l.pendentes||0),conferidos:Number(l.conferidos||0),divergentes:Number(l.divergentes||0)};
}
function dataHoraAdmin(v){return v?new Date(v).toLocaleString('pt-BR'):'—'}
function tabelaItensAdmin(itens,tipo,comStatus=false){
 const promocao=tipo!=='alterados';
 return `<div class="cd-admin-table-scroll"><table class="cd-admin-table cd-items-table"><thead><tr><th>Código / EAN</th><th>Produto</th><th>Preço de referência</th>${promocao?'<th>Normal terminal</th><th>Promocional terminal</th><th>Vigência</th>':'<th>Última alteração</th>'}${comStatus?'<th>Situação</th>':''}</tr></thead><tbody>${itens.map(v=>`<tr><td><b>${esc(v.codigo)}</b>${v.ean&&v.ean!==v.codigo?`<small>${esc(v.ean)}</small>`:''}</td><td>${esc(v.descricao)}</td><td class="cd-price-reference">${money(v.preco_referencia)}</td>${promocao?`<td>${money(v.preco_normal_terminal)}</td><td>${money(v.preco_promocional_terminal)}</td><td>${date(v.inicio_promocao)} – ${date(v.fim_promocao)}</td>`:`<td>${esc(v.alterado_em?String(v.alterado_em).slice(11,19):'—')}${v.usuario_alteracao?`<small>${esc(v.usuario_alteracao)}</small>`:''}</td>`}${comStatus?`<td>${esc(v.status)}</td>`:''}</tr>`).join('')||'<tr><td colspan="7">Nenhum produto encontrado.</td></tr>'}</tbody></table></div>`;
}
function adminUI(){
 const painel=$('cdConteudo');
 painel.innerHTML=`<div class="cd-admin cd-admin-manage">
  <div class="cd-admin-heading"><h3>Importar relatórios MercoFlex</h3><button type="button" class="cd-outline" id="cdAlterarSenha">Alterar senha</button><button type="button" class="cd-outline" id="cdRedefinirSenha" hidden>Redefinir senha (admin principal)</button></div>
  <p class="cd-admin-instruction">Selecione um PDF para conferir os produtos antes de salvar. O tipo e a data válida são identificados automaticamente pelo conteúdo do relatório.</p>
  <form id="cdImport"><label class="cd-upload">Arquivo PDF<input type="file" name="arquivo" accept=".pdf,application/pdf" required></label><button type="submit">Visualizar relatório</button></form>
  <div id="cdImportMsg" class="cd-admin-message" role="status"></div><div id="cdPrevia"></div>
 </div>
 <div class="cd-admin cd-admin-manage cd-admin-history">
  <div class="cd-admin-heading"><h3>Relatórios importados</h3><button id="cdAtualizarRelatorios" class="cd-outline" type="button">⟳ Atualizar</button></div>
  <div class="cd-admin-filters"><label>Mês<input type="month" id="cdRelMes"></label><label>Tipo<select id="cdRelTipo"><option value="">Todos os tipos</option>${Object.entries(tipos).map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}</select></label><button type="button" id="cdRelLimpar" class="cd-outline">Limpar filtros</button></div>
  <div id="cdRelMsg" class="cd-admin-message" role="status"></div><div id="cdRelLista"></div><div id="cdRelPaginacao" class="cd-admin-pages"></div>
 </div>`;
 $('cdAlterarSenha').onclick=alterarSenha;
 adminEstado().then(e=>{const b=$('cdRedefinirSenha');if(b&&e.administrador_principal){b.hidden=false;b.onclick=redefinirSenha}}).catch(()=>{});
 const f=$('cdImport'),msg=$('cdImportMsg'),prev=$('cdPrevia'),btn=f.querySelector('[type=submit]');
 let geracao=0,reqLista=0,pagina=1;
 const ativo=()=>aba==='admin'&&$('cdImport')===f;
 function mensagem(el,texto,erro=false){el.textContent=texto;el.classList.toggle('erro',erro);}
 function invalidarPrevia(){++geracao;prev.innerHTML='';mensagem(msg,'');}
 f.elements.arquivo.onchange=invalidarPrevia;
 function travarImportacao(v){btn.disabled=v;f.elements.arquivo.disabled=v;}
 function mostrarPrevia(rel,arquivo){
  const existe=rel.existente,temConferencia=existe&&Number(existe.conferidos)+Number(existe.divergentes)>0;
  const avisoExistente=existe?temConferencia?`<div class="cd-alert erro">Já existe um relatório de ${date(rel.data)} com ${existe.conferidos} conferidos e ${existe.divergentes} divergências. Não será possível sobrescrever. Se for um relatório errado, exclua-o explicitamente na lista abaixo.</div>`:`<div class="cd-alert">Já existe um relatório neste dia e tipo, com ${existe.itens} produtos pendentes. Confirmar a substituição removerá o lote anterior.</div>`:'';
  prev.innerHTML=`<section class="cd-preview"><div class="cd-preview-heading"><div><h4>Prévia da importação</h4><span class="cd-preview-file">${esc(rel.arquivo)}</span></div><span class="cd-preview-badge">Ainda não salvo</span></div>
   <div class="cd-admin-summary"><div><small>Data válida</small><strong>${date(rel.data)}</strong></div><div><small>Tipo</small><strong>${esc(tipos[rel.tipo])}</strong></div><div><small>Produtos identificados</small><strong>${rel.itens.length}</strong></div></div>
   ${rel.estatisticas?`<div class="cd-preview-read-info"><span>${rel.estatisticas.linhas_pdf} linhas lidas no PDF</span><span>${rel.estatisticas.duplicatas} repetições descartadas</span>${rel.tipo==='alterados'?`<span>${rel.estatisticas.registros_unicos} alterações únicas</span><span>${rel.estatisticas.produtos_multiplas_alteracoes} produtos com mais de uma alteração (último preço utilizado)</span>`:''}</div>`:''}
   ${avisoExistente}<label>Pesquisar na prévia<input type="search" id="cdPreviaBusca" placeholder="Código, EAN ou descrição"></label><div id="cdPreviaContagem" class="cd-count"></div><div id="cdPreviaItens"></div>
   <div class="cd-preview-actions"><button type="button" class="cd-outline" id="cdCancelarPrevia">Cancelar</button><button type="button" class="cd-admin-primary" id="cdConfirmarImportacao" ${temConferencia?'disabled':''}>${existe?'Confirmar substituição':'Confirmar importação'}</button></div></section>`;
  const pesquisar=()=>{
   const q=$('cdPreviaBusca').value.trim().toLowerCase();
   const itens=rel.itens.filter(v=>!q||[v.codigo,v.ean,v.descricao].some(x=>String(x||'').toLowerCase().includes(q)));
   $('cdPreviaContagem').textContent=`${itens.length} de ${rel.itens.length} produtos`;$('cdPreviaItens').innerHTML=tabelaItensAdmin(itens,rel.tipo);
  };
  pesquisar();$('cdPreviaBusca').oninput=pesquisar;
  $('cdCancelarPrevia').onclick=()=>{invalidarPrevia();mensagem(msg,'Prévia cancelada. Nenhum produto foi salvo.');};
  const confirmar=$('cdConfirmarImportacao');
  confirmar.onclick=async()=>{
   if(temConferencia||!ativo())return;
   confirmar.disabled=true;$('cdCancelarPrevia').disabled=true;travarImportacao(true);mensagem(msg,'Salvando o relatório confirmado...');
   const body=new FormData();body.append('arquivo',arquivo);body.append('previa_hash',rel.hash);
   if(existe){body.append('lote_esperado',String(existe.id));body.append('substituir','true');}
   try{
    const dados=await api('/admin/importar',{method:'POST',body},true);
    if(!ativo())return;
    invalidarPrevia();f.elements.arquivo.value='';mensagem(msg,`Relatório salvo: ${dados.itens} produtos na data válida de ${date(dados.data)}.`);
    ano=Number(dados.data.slice(0,4));mes=Number(dados.data.slice(5,7));dia=dados.data;
    pagina=1;await carregarRelatorios();
   }catch(err){if(ativo()){mensagem(msg,'Erro: '+err.message,true);confirmar.disabled=false;$('cdCancelarPrevia').disabled=false;}}
   finally{if(ativo())travarImportacao(false);}
  };
 }
 f.onsubmit=async e=>{
  e.preventDefault();invalidarPrevia();
  const atual=geracao,arquivo=f.elements.arquivo.files[0],body=new FormData(f);
  if(!arquivo){mensagem(msg,'Selecione o PDF.',true);return;}
  travarImportacao(true);mensagem(msg,'Identificando tipo, data válida e produtos do PDF...');
  try{const rel=await api('/admin/previa',{method:'POST',body},true);if(ativo()&&atual===geracao){mensagem(msg,'Confira a prévia antes de confirmar.');mostrarPrevia(rel,arquivo);}}
  catch(err){if(ativo()&&atual===geracao)mensagem(msg,'Erro: '+err.message,true);}
  finally{if(ativo()&&atual===geracao)travarImportacao(false);}
 };
 async function abrirRelatorio(l){
  const x=overlay('<h3>Relatório importado</h3><p>Carregando produtos...</p><div class="cd-buttons"><button data-close-cd>Fechar</button></div>');
  try{
   const rel=await api('/admin/relatorios/'+encodeURIComponent(l.id),{},true);
   x.querySelector('.cd-modal').classList.add('cd-modal-report');
   x.querySelector('.cd-modal-body').innerHTML=`<h3>${esc(tipos[rel.tipo])} — ${date(rel.data)}</h3><p>${esc(rel.arquivo||'Sem nome de arquivo')} · ${rel.itens} produtos</p>${tabelaItensAdmin(rel.itens_detalhes,rel.tipo,true)}<div class="cd-buttons"><button data-close-cd>Fechar</button></div>`;
  }catch(err){x.querySelector('.cd-modal-body').innerHTML=`<h3>Relatório importado</h3><p class="cd-error">${esc(err.message)}</p><div class="cd-buttons"><button data-close-cd>Fechar</button></div>`;}
 }
 function confirmarExclusao(l){
  const resumo=resumoLote(l),jaConferidos=resumo.conferidos+resumo.divergentes;
  const x=overlay(`<h3>Excluir relatório?</h3><p><b>${esc(tipos[l.tipo])} — ${date(l.data)}</b></p><p>${esc(l.arquivo||'Sem nome de arquivo')}</p><p>${resumo.itens} produtos · ${resumo.pendentes} pendentes · ${resumo.conferidos} conferidos · ${resumo.divergentes} divergências.</p>
   ${jaConferidos?'<p class="cd-alert erro">Atenção: este relatório possui produtos já conferidos ou divergentes. Eles também serão removidos da conferência operacional.</p>':''}
   <p>A exclusão remove todos os itens deste relatório, sem afetar os outros relatórios do dia. O histórico de auditoria será preservado.</p>
   <form><label>Motivo da exclusão<textarea name="motivo" rows="2" maxlength="500" placeholder="Ex.: relatório importado na data incorreta" required></textarea></label>
   <label class="cd-delete-confirm"><input type="checkbox" name="confirmar" required> Confirmo a exclusão deste relatório e de todos os seus itens.</label>
   <div class="cd-buttons"><button type="button" data-close-cd>Cancelar</button><button type="submit" class="cd-danger">Excluir relatório</button></div></form><p class="cd-error" role="alert"></p>`);
  const form=x.querySelector('form'),b=form.querySelector('[type=submit]');
  form.onsubmit=async e=>{
   e.preventDefault();b.disabled=true;
   try{await api('/admin/relatorios/'+encodeURIComponent(l.id),{method:'DELETE',body:JSON.stringify({confirmar:form.elements.confirmar.checked,motivo:form.elements.motivo.value,resumo})},true);
    x.remove();if(ativo()){mensagem($('cdRelMsg'),'Relatório excluído com sucesso.');await carregarRelatorios(true);}
   }catch(err){x.querySelector('.cd-error').textContent=err.message;if(ativo())await carregarRelatorios(false);}
   finally{b.disabled=false;}
  };
 }
 async function carregarRelatorios(preservarMsg=false){
  if(!ativo())return;
  const token=++reqLista,area=$('cdRelLista'),relMsg=$('cdRelMsg'),pag=$('cdRelPaginacao');
  const params=new URLSearchParams({pagina:String(pagina)});
  if($('cdRelMes').value)params.set('mes',$('cdRelMes').value);
  if($('cdRelTipo').value)params.set('tipo',$('cdRelTipo').value);
  area.innerHTML='<p class="cd-count">Carregando relatórios...</p>';pag.innerHTML='';
  if(!preservarMsg)mensagem(relMsg,'');
  try{
   const dados=await api('/admin/relatorios?'+params,{},true);if(!ativo()||token!==reqLista)return;
   pagina=dados.pagina;
   const rows=dados.relatorios;
   area.innerHTML=rows.length?`<div class="cd-admin-table-scroll"><table class="cd-admin-table"><thead><tr><th>Data válida / tipo</th><th>Arquivo / importação</th><th>Produtos</th><th>Conferência</th><th>Ações</th></tr></thead><tbody>${rows.map((l,i)=>`<tr><td><b>${date(l.data)}</b><small>${esc(tipos[l.tipo])}</small></td><td class="cd-file-name">${esc(l.arquivo||'—')}<small>${esc(dataHoraAdmin(l.importado_em))} · ${esc(l.importado_nome||'—')}</small></td><td>${l.itens}</td><td><span class="cd-admin-status">${l.pendentes} pendentes</span><small>${l.conferidos} conferidos · ${l.divergentes} divergências</small></td><td><div class="cd-admin-row-actions"><button class="cd-outline" type="button" data-rel-ver="${i}">Visualizar</button><button type="button" class="cd-danger" data-rel-excluir="${i}">Excluir</button></div></td></tr>`).join('')}</tbody></table></div>`:'<p class="cd-count">Nenhum relatório importado para os filtros selecionados.</p>';
   area.querySelectorAll('[data-rel-ver]').forEach(b=>b.onclick=()=>abrirRelatorio(rows[Number(b.dataset.relVer)]));
   area.querySelectorAll('[data-rel-excluir]').forEach(b=>b.onclick=()=>confirmarExclusao(rows[Number(b.dataset.relExcluir)]));
   const paginas=Math.max(1,Math.ceil(dados.total/dados.limite));
   pag.innerHTML=`<span>${dados.total} relatório(s) · Página ${pagina} de ${paginas}</span><div><button class="cd-outline" type="button" id="cdRelAnterior" ${pagina<=1?'disabled':''}>Anterior</button><button class="cd-outline" type="button" id="cdRelProximo" ${pagina>=paginas?'disabled':''}>Próximo</button></div>`;
   $('cdRelAnterior').onclick=()=>{pagina--;void carregarRelatorios();};$('cdRelProximo').onclick=()=>{pagina++;void carregarRelatorios();};
  }catch(err){if(ativo()&&token===reqLista){area.innerHTML='';mensagem(relMsg,'Erro: '+err.message,true);}}
 }
 $('cdAtualizarRelatorios').onclick=()=>void carregarRelatorios();
 $('cdRelMes').onchange=$('cdRelTipo').onchange=()=>{pagina=1;void carregarRelatorios();};
 $('cdRelLimpar').onclick=()=>{$('cdRelMes').value='';$('cdRelTipo').value='';pagina=1;void carregarRelatorios();};
 void carregarRelatorios();
}
window.addEventListener('hashchange',()=>{if(location.hash!=='#conferencia-diaria'){cancelarVerificacao();++navegacaoId;}});
window.abrirConferenciaDiaria=()=>{if(typeof exigirModulo==='function'&&!exigirModulo('conferencia_diaria','Conferência Diária'))return;setModule('conferencia-diaria');setView('conferencia-diaria');abrir()};
})();
