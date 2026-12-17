/* Manaíra Board V71.4 — Pontos Extras. Interface baseada no aplicativo V3.0.13. */
(()=>{'use strict';
const $=id=>document.getElementById(id), panel=()=> $('pontosExtrasPanel');
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const money=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const date=v=>v?String(v).slice(0,10).split('-').reverse().join('/'):'—';
 const normalize=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();
const iso=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Fortaleza'});
let tab='mapa',pontos=[],fornecedores=[],contratos=[],comerciais=[],pacotes=[],cobrancas=[],recebimentos=[],selected=null,reposicionar=false,search='',placement=false,mapFocus=null,periodoInicio=iso(),periodoFim=iso(),mapZoom=1,mapScrollX=0,mapScrollY=0,mapDraggingUntil=0;
async function req(path,options={}){const r=await fetch('/api/pontos-extras'+path,{...options,headers:{'Authorization':'Bearer '+state.token,...(options.body instanceof FormData?{}:{'Content-Type':'application/json'}),...(options.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'Erro ao consultar dados');return d}
function toast(msg,error=false){const el=$('peMsg');if(el){el.innerHTML=`<div class="pe-toast ${error?'error':''}">${esc(msg)}</div>`;setTimeout(()=>{if(el)el.innerHTML=''},5500)}else alert(msg)}
async function refresh(){[pontos,fornecedores,contratos,comerciais,pacotes,cobrancas,recebimentos]=await Promise.all(['/pontos','/fornecedores','/contratos','/contratos-comerciais','/pacotes','/cobrancas','/recebimentos'].map(p=>req(p)))}
const menuIds={mapa:'btnPontosExtrasMapa',dashboard:'btnPontosExtrasDashboard',fornecedores:'btnPontosExtrasFornecedores',pontos:'btnPontosExtrasPontos',contratos:'btnPontosExtrasContratos',pagamentos:'btnPontosExtrasPagamentos',relatorios:'btnPontosExtrasRelatorios',auditoria:'btnPontosExtrasAuditoria'};
const menuTitles={mapa:'Mapa da loja',dashboard:'Dashboard',fornecedores:'Fornecedores',pontos:'Pontos',contratos:'Contratos',pagamentos:'Pagamentos',relatorios:'Relatórios financeiros',auditoria:'Auditoria'};
function syncMenu(){
  for(const [id,buttonId] of Object.entries(menuIds)){
    const el=$(buttonId);if(el){el.classList.toggle('active',id===tab);el.setAttribute('aria-current',id===tab?'page':'false')}
  }
  if($('setorTitulo'))$('setorTitulo').textContent=menuTitles[tab]+' — Pontos Extras';
  if($('setorDescricao'))$('setorDescricao').textContent='Gestão comercial dos espaços da loja';
}
window.navegarPontosExtras=async id=>{
  if(!menuIds[id])return;
  if(!panel()||panel().classList.contains('hidden')){await window.abrirPontosExtras()}
  tab=id;selected=null;reposicionar=false;placement=false;
  await render();
};
async function render(){if(!panel())return;panel().innerHTML=`<div class="pe-shell"><div id="peMsg"></div><main class="pe-main"><div id="peContent"></div></main></div>`;syncMenu();try{if(tab==='mapa')mapa();if(tab==='dashboard')await dashboard();if(tab==='fornecedores')listaFornecedores();if(tab==='pontos')listaPontos();if(tab==='contratos')listaContratos();if(tab==='pagamentos')listaPagamentos();if(tab==='relatorios')await listaRelatorios();if(tab==='auditoria')await listaAuditoria()}catch(e){toast(e.message,true)}}
function title(h,desc,buttons=''){return `<div class="pe-title"><div><h2>${h}</h2><p class="pe-sub">${desc}</p></div><div class="pe-actions">${buttons}</div></div>`}
function input(name,label,value='',type='text',extra=''){return `<div class="pe-field"><label for="pe_${name}">${label}</label><input type="${type}" id="pe_${name}" name="${name}" value="${esc(value)}" ${extra}></div>`}
function select(name,label,opts,value=''){return `<div class="pe-field"><label>${label}</label><select name="${name}" id="pe_${name}">${opts.map(o=>`<option value="${esc(o[0])}" ${String(o[0])===String(value)?'selected':''}>${esc(o[1])}</option>`).join('')}</select></div>`}
const fornecedorSelect=(v)=>select('fornecedor_id','Fornecedor',fornecedores.map(f=>[f.id,f.nome]),v);
const pontoSelect=v=>select('ponto_id','Ponto',pontos.map(p=>[p.id,p.codigo+' — '+p.localizacao]),v);
const formaSelect=v=>select('forma_pagamento','Forma de pagamento',[['Boleto','Boleto'],['Bonificação','Bonificação'],['Desconto em boleto','Desconto em boleto'],['Depósito bancário','Depósito bancário']],v||'Boleto');
function modal(h,html,submit){const div=document.createElement('div');div.className='pe-dialog';div.id='peDialog';div.innerHTML=`<div class="pe-modal" role="dialog" aria-modal="true"><div class="pe-modal-head"><h3>${h}</h3><button class="pe-btn alt" id="peClose">Fechar ✕</button></div><form id="peForm"><div class="pe-fields">${html}</div><div class="pe-actions" style="margin-top:18px"><button class="pe-btn" type="submit">Salvar</button><button type="button" class="pe-btn alt" id="peCancel">Cancelar</button></div></form></div>`;document.body.append(div);const close=()=>div.remove();div.querySelector('#peClose').onclick=close;div.querySelector('#peCancel').onclick=close;/* Clique fora do modal não fecha: protege dados ainda não salvos. */div.querySelector('#peForm').onsubmit=async e=>{e.preventDefault();const btn=div.querySelector('[type=submit]');btn.disabled=true;try{const data=Object.fromEntries(new FormData(e.target));await submit(data,div);close();await refresh();render();toast('Operação salva com sucesso.')}catch(err){alert(err.message)}finally{btn.disabled=false}};return div}
function tabela(headers,rows){return `<div class="pe-table-wrap"><table class="pe-table"><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')||`<tr><td colspan="${headers.length}">Nenhum registro cadastrado.</td></tr>`}</tbody></table></div>`}
// O mapa é uma consulta histórica/futura: nenhum registro é alterado pelo filtro.
const contratosNoPeriodo=(id)=>contratos.filter(c=>Number(c.ponto_id)===Number(id)&&c.tipo!=='comercial'&&String(c.inicio).slice(0,10)<=periodoFim&&String(c.fim).slice(0,10)>=periodoInicio);
const pontoNoPeriodo=p=>({...p,ocupado:contratosNoPeriodo(p.id).length>0});
function mapResults(list){return list.map(p=>`<div class="pe-listitem found-result" data-point="${p.id}" role="button" tabindex="0"><strong>${esc(p.codigo)} · ${esc(p.tipo)}</strong><span>${esc(p.localizacao)} · ${p.ocupado?'Ocupado':'Disponível'}</span></div>`).join('')||'<p class="pe-help">Nenhum ponto encontrado.</p>'}
function pointCoords(event){const img=$('peMapaImg');if(!img||!img.complete||!img.naturalWidth)return null;const rect=img.getBoundingClientRect();const x=(event.clientX-rect.left)/rect.width,y=(event.clientY-rect.top)/rect.height;return x>=0&&x<=1&&y>=0&&y<=1?{x:Number(x.toFixed(6)),y:Number(y.toFixed(6))}:null}
function selectPointToMove(){if(!pontos.length)return toast('Cadastre um ponto antes de reposicionar.',true);const html=select('ponto_id','Selecione o ponto que deseja reposicionar',pontos.map(p=>[p.id,p.codigo+' — '+p.localizacao]));return modal('Reposicionar ponto',html,async d=>{selected=Number(d.ponto_id);reposicionar=true;placement=false;mapa();toast('Toque no local exato do mapa para posicionar o ponto.')})}
function guardarScrollMapa(){const viewport=$('peMapa');if(viewport){mapScrollX=viewport.scrollLeft;mapScrollY=viewport.scrollTop}}
function ajustarZoom(novo,anchorX,anchorY){
 const viewport=$('peMapa'),layer=$('peMapaInner');if(!viewport||!layer)return;
 const anterior=mapZoom,proximo=Math.max(0.5,Math.min(2.5,Math.round(novo*100)/100));if(proximo===anterior)return;
 const x=Number.isFinite(anchorX)?anchorX:viewport.clientWidth/2,y=Number.isFinite(anchorY)?anchorY:viewport.clientHeight/2;
 const imgX=(viewport.scrollLeft+x)/anterior,imgY=(viewport.scrollTop+y)/anterior;
 mapZoom=proximo;layer.style.width=(mapZoom*100)+'%';layer.style.setProperty('--pe-map-zoom', String(mapZoom));
 viewport.scrollLeft=imgX*mapZoom-x;viewport.scrollTop=imgY*mapZoom-y;
 $('peZoomValor').textContent=Math.round(mapZoom*100)+'%';
 $('peZoomMenos').disabled=mapZoom<=0.5;$('peZoomMais').disabled=mapZoom>=2.5;
 guardarScrollMapa();
}
function focarPonto(id){
 const p=pontos.find(x=>Number(x.id)===Number(id));if(!p||p.x==null||p.y==null)return;
 mapFocus=Number(id);mapa();const viewport=$('peMapa');if(!viewport)return;
 if(mapZoom<1.75)ajustarZoom(1.75);
 const layer=$('peMapaInner');viewport.scrollLeft=Number(p.x)*layer.offsetWidth-viewport.clientWidth/2;
 viewport.scrollTop=Number(p.y)*layer.offsetHeight-viewport.clientHeight/2;
 guardarScrollMapa();viewport.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function mapa(){
 // Mantém a posição ao refazer a tela durante pesquisas e filtros.
 guardarScrollMapa();
 const todos=pontos.map(pontoNoPeriodo);
 const ativos=todos.filter(p=>p.ocupado).length;
 const normalized=normalize(search);
 const found=normalized?todos.filter(p=>p.ocupado&&contratosNoPeriodo(p.id).some(c=>normalize(c.fornecedor_nome).includes(normalized))):[];
 const encontrados=new Set(found.map(p=>Number(p.id)));
 const located=todos.filter(p=>p.x!=null&&p.y!=null);
 const markers=located.map(p=>`<button type="button" class="pe-marker ${p.ocupado?'occupied':''} ${encontrados.has(Number(p.id))?'found':''} ${Number(mapFocus)===Number(p.id)?'pe-selected':''}" data-point="${p.id}" style="left:${Number(p.x)*100}%;top:${Number(p.y)*100}%" title="${esc(p.codigo)} · ${esc(p.tipo)}" aria-label="Ver ponto ${esc(p.codigo)}">${esc(String(p.codigo).slice(0,4))}</button>`).join('');
 const mode=reposicionar?`<div class="pe-mode">Reposicionando <strong>${esc(pontos.find(p=>Number(p.id)===Number(selected))?.codigo||'')}</strong>. Toque na nova posição no mapa. <button class="pe-btn alt" id="peCancelMode">Cancelar</button></div>`:placement?`<div class="pe-mode">Toque no mapa exatamente onde deseja cadastrar o novo ponto. <button class="pe-btn alt" id="peCancelMode">Cancelar</button></div>`:'';
 $('peContent').innerHTML=title('Mapa da loja','Selecione um espaço no mapa',`<button type="button" class="pe-btn alt" id="peReposicionar">Reposicionar ponto</button><button type="button" class="pe-btn" id="peNovoPonto">+ Cadastrar ponto</button>`)+
 `<div class="pe-panel pe-search-panel"><div class="pe-map-filters"><div class="pe-search"><label for="peBusca">Buscar fornecedor</label><input id="peBusca" placeholder="Digite o nome do fornecedor..." value="${esc(search)}"><button class="pe-btn alt" id="peLimpar">Limpar</button></div><div class="pe-period-controls"><span class="pe-period-label">Ocupação no período</span><label for="pePeriodoInicio">De <input id="pePeriodoInicio" type="date" value="${esc(periodoInicio)}"></label><label for="pePeriodoFim">Até <input id="pePeriodoFim" type="date" value="${esc(periodoFim)}"></label><button class="pe-btn alt" type="button" id="pePeriodoHoje">Hoje</button></div><p class="pe-period-error" id="pePeriodoErro" role="alert" hidden>A data final não pode ser anterior à inicial.</p></div></div>
 <p class="pe-help pe-period-summary">${located.length} ponto(s) no mapa · ${ativos} ocupado(s) e ${todos.length-ativos} disponível(is) de ${date(periodoInicio)} até ${date(periodoFim)}. Um ponto é considerado ocupado quando o contrato coincide com pelo menos um dia do período.</p>${mode}
 <div class="pe-panel pe-map-grid"><div class="pe-map-container"><div class="pe-map-toolbar"><strong>Mapa interativo</strong><div class="pe-map-zoom-controls"><button type="button" id="peZoomMenos" title="Afastar mapa" aria-label="Afastar mapa" ${mapZoom<=0.5?'disabled':''}>−</button><span id="peZoomValor">${Math.round(mapZoom*100)}%</span><button type="button" id="peZoomMais" title="Aproximar mapa" aria-label="Aproximar mapa" ${mapZoom>=2.5?'disabled':''}>+</button><button type="button" id="peZoomReset" title="Zoom original">100%</button></div></div><div class="pe-map-box" id="peMapa"><div class="pe-map-inner" id="peMapaInner" style="width:${mapZoom*100}%;--pe-map-zoom:${mapZoom}"><img id="peMapaImg" class="pe-map-image" src="/img/pontos-extras-planta.png" draggable="false" alt="Planta original da loja Manaíra">${markers}</div><div class="pe-legend"><span>● Disponível</span><span>● Ocupado</span><span>★ Encontrado</span></div></div><div class="pe-map-tip">Roda do mouse: zoom · Arraste para navegar · Botões +/− para ajustar</div></div><aside class="pe-results"><h4>PONTOS LOCALIZADOS</h4><p class="pe-help">${normalized?`${found.length} ponto(s) encontrado(s)`:'Digite um fornecedor para começar'}</p><button class="pe-btn pe-zoom" id="peZoom" ${!found.some(p=>p.x!=null&&p.y!=null)?'disabled':''}>${mapFocus?'Mostrar mapa inteiro':'Aproximar resultados'}</button><div id="peResultList">${normalized?mapResults(found):'<p class="pe-empty-results">Os pontos encontrados vão aparecer aqui, com acesso à foto e à localização.</p>'}</div></aside></div><p class="pe-help pe-map-foot">Passe o mouse sobre um marcador para ver a foto do ponto. Clique para abrir detalhes. No celular, toque no marcador.</p>`;
 const viewport=$('peMapa'),layer=$('peMapaInner');
 viewport.scrollLeft=mapScrollX;viewport.scrollTop=mapScrollY;
 viewport.addEventListener('scroll',guardarScrollMapa,{passive:true});
 $('peZoomMais').onclick=()=>ajustarZoom(mapZoom+0.25);
 $('peZoomMenos').onclick=()=>ajustarZoom(mapZoom-0.25);
 $('peZoomReset').onclick=()=>ajustarZoom(1);
 viewport.addEventListener('wheel',e=>{if(reposicionar||placement)return;e.preventDefault();const r=viewport.getBoundingClientRect();ajustarZoom(mapZoom+(e.deltaY<0?0.15:-0.15),e.clientX-r.left,e.clientY-r.top)},{passive:false});
 let drag=null;
 viewport.addEventListener('pointerdown',e=>{if(reposicionar||placement||e.target.closest('.pe-marker')||e.button!==0)return;drag={id:e.pointerId,x:e.clientX,y:e.clientY,sx:viewport.scrollLeft,sy:viewport.scrollTop,moved:false};viewport.setPointerCapture(e.pointerId)});
 viewport.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.abs(dx)+Math.abs(dy)>5)drag.moved=true;if(drag.moved){viewport.classList.add('pe-panning');viewport.scrollLeft=drag.sx-dx;viewport.scrollTop=drag.sy-dy}});
 const pararArraste=e=>{if(!drag||e.pointerId!==drag.id)return;if(drag.moved)mapDraggingUntil=Date.now()+400;drag=null;viewport.classList.remove('pe-panning');guardarScrollMapa()};
 viewport.addEventListener('pointerup',pararArraste);viewport.addEventListener('pointercancel',pararArraste);
 $('peNovoPonto').onclick=()=>{reposicionar=false;selected=null;placement=true;mapa();toast('Toque na posição onde deseja cadastrar o novo ponto.')};
 $('peReposicionar').onclick=selectPointToMove;
 $('peCancelMode')?.addEventListener('click',()=>{placement=false;reposicionar=false;selected=null;mapa()});
 $('peLimpar').onclick=()=>{search='';mapFocus=null;mapa()};
 $('peBusca').addEventListener('input',e=>{const pos=e.target.selectionStart;search=e.target.value;mapFocus=null;mapa();const input=$('peBusca');input.focus();input.setSelectionRange(pos,pos)});
 const alterarPeriodo=()=>{const de=$('pePeriodoInicio').value,ate=$('pePeriodoFim').value;if(!de||!ate||ate<de){$('pePeriodoErro').hidden=false;return}periodoInicio=de;periodoFim=ate;mapFocus=null;mapa()};
 $('pePeriodoInicio').addEventListener('change',alterarPeriodo);
 $('pePeriodoFim').addEventListener('change',alterarPeriodo);
 $('pePeriodoHoje').onclick=()=>{periodoInicio=iso();periodoFim=iso();mapFocus=null;mapa()};
 viewport.querySelectorAll('.pe-marker').forEach(b=>{
   b.onclick=e=>{e.stopPropagation();const id=Number(b.dataset.point);if(reposicionar){selected=id;toast('Ponto selecionado. Toque no novo local do mapa.');return}if(placement){toast('Para cadastrar novo ponto, toque em uma área vazia do mapa.');return}detalhePonto(id)};
   let preview=null;
   b.onmouseenter=async()=>{
     const p=todos.find(x=>Number(x.id)===Number(b.dataset.point));if(!p)return;
     const ct=contratosNoPeriodo(p.id);
     preview=document.createElement('div');preview.className='pe-point-tooltip';
     preview.innerHTML=`<strong>${esc(p.codigo)} · ${esc(p.tipo)}</strong><small>${esc(p.localizacao)}</small><small>${p.ocupado?'Ocupado':'Disponível'}${ct.length?' · '+esc(ct.map(c=>c.fornecedor_nome).join(', ')):''}</small><small>${esc(p.observacao||'')}</small><div class="pe-tooltip-photo">${p.foto_id?'Carregando foto...':'Sem foto cadastrada'}</div>`;
     viewport.append(preview);
     const posicionarPreview=()=>{if(!preview?.isConnected||!viewport?.isConnected)return;const area=viewport.getBoundingClientRect(),ponto=b.getBoundingClientRect(),largura=preview.offsetWidth,altura=preview.offsetHeight,px=ponto.left+ponto.width/2-area.left,py=ponto.top+ponto.height/2-area.top,margem=8;let left=px+20;if(left+largura+margem>area.width)left=px-largura-20;preview.style.left=Math.max(margem,Math.min(left,Math.max(margem,area.width-largura-margem)))+viewport.scrollLeft+'px';preview.style.top=Math.max(margem,Math.min(py-altura/2,Math.max(margem,area.height-altura-margem)))+viewport.scrollTop+'px'};
     posicionarPreview();
     if(p.foto_id){try{const f=await req('/pontos/'+p.id+'/foto');if(preview?.isConnected){const holder=preview.querySelector('.pe-tooltip-photo');holder.innerHTML=`<img alt="Foto do ponto" src="${esc(f.url)}">`;holder.querySelector('img')?.addEventListener('load',posicionarPreview,{once:true});posicionarPreview()}}catch(e){if(preview?.isConnected){preview.querySelector('.pe-tooltip-photo').textContent='Foto indisponível';posicionarPreview()}}}
   };
   b.onmouseleave=()=>{preview?.remove();preview=null};
 });
 $('peMapaImg').onclick=async e=>{
   if(Date.now()<mapDraggingUntil)return;
   const c=pointCoords(e);if(!c)return;
   if(reposicionar&&selected){try{await req('/pontos/'+selected+'/posicao',{method:'PATCH',body:JSON.stringify(c)});reposicionar=false;selected=null;await refresh();mapa();toast('Posição do ponto salva com sucesso.')}catch(err){toast(err.message,true)}return}
   if(placement){placement=false;pontoForm(null,c);return}
   if(confirm('Deseja cadastrar um ponto comercial nesta localização?'))pontoForm(null,c);
 };
 $('peZoom').onclick=()=>{if(mapFocus){mapFocus=null;mapZoom=1;mapScrollX=0;mapScrollY=0;mapa();return}const p=found.find(p=>p.x!=null&&p.y!=null);if(!p)return toast('Nenhum marcador encontrado.',true);focarPonto(p.id)};
 $('peResultList').querySelectorAll('[data-point]').forEach(el=>{const fn=()=>focarPonto(el.dataset.point);el.onclick=fn;el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();fn()}})});
}
async function detalhePonto(id){const p=pontos.find(p=>Number(p.id)===Number(id));if(!p)return;const contratosPonto=contratos.filter(c=>Number(c.ponto_id)===Number(id));const div=modal('Ponto '+esc(p.codigo),`<div class="pe-span pe-cardnote"><strong>${esc(p.tipo)} · ${esc(p.localizacao)}</strong><p>${esc(p.observacao||'Sem observações.')}</p><p>Situação no período (${date(periodoInicio)} a ${date(periodoFim)}): ${contratosNoPeriodo(id).length?'Ocupado':'Disponível'}</p></div><div class="pe-span" id="peFotoPonto"></div><div class="pe-span"><strong>Contratos deste ponto</strong><p>${contratosPonto.map(c=>esc(c.fornecedor_nome)+' ('+date(c.inicio)+' a '+date(c.fim)+')').join('<br>')||'Nenhum contrato.'}</p></div><div class="pe-span"><label>Enviar foto do espaço</label><input type="file" id="peUploadPonto" accept="image/*"></div>`,async(d,div)=>{const file=div.querySelector('#peUploadPonto').files[0];if(!file)return;const form=new FormData();form.append('foto',file);await req('/pontos/'+id+'/foto',{method:'POST',body:form})});div.classList.add('pe-point-full');div.querySelector('form .pe-actions').insertAdjacentHTML('beforeend',`<button type="button" class="pe-btn alt" id="peEditarPonto">Editar ponto</button><button type="button" class="pe-btn alt" id="peContratarPonto">Vincular fornecedor</button><button type="button" class="pe-btn alt" id="peFinancePoint">Ver pagamentos</button><button type="button" class="pe-btn alt" id="peMovePoint">Reposicionar</button>`);div.querySelector('#peFinancePoint').onclick=()=>{div.remove();tab='pagamentos';render()};div.querySelector('#peMovePoint').onclick=()=>{div.remove();tab='mapa';reposicionar=true;selected=Number(id);mapa();toast('Escolha a nova posição no mapa.');};div.querySelector('#peEditarPonto').onclick=()=>{div.remove();pontoForm(p)};div.querySelector('#peContratarPonto').onclick=()=>{div.remove();contratoForm(null,p.id)};if(p.foto_id){try{const r=await req('/pontos/'+id+'/foto');div.querySelector('#peFotoPonto').innerHTML=`<img src="${esc(r.url)}" class="pe-photo-preview" alt="Foto do ponto">`}catch(e){}}}
function pontoForm(p,coordenadas=null){
 const fields=input('codigo','Código do ponto',p?.codigo||'')+
 select('tipo','Tipo',[['Ponta de gôndola','Ponta de gôndola'],['Display','Display'],['Ponto extra','Ponto extra'],['Ilha promocional','Ilha promocional'],['Outro','Outro']],p?.tipo)+
 input('localizacao','Localização',p?.localizacao||'')+
 `<div class="pe-field pe-span"><label>Foto do local (opcional)</label><input type="file" name="fotoponto" accept="image/jpeg,image/png,image/webp" capture="environment"><small>Mostraremos esta imagem ao passar o mouse sobre o marcador.</small></div>`+
 `<div class="pe-field pe-span"><label>Observação</label><textarea name="observacao">${esc(p?.observacao||'')}</textarea></div>`+
 (coordenadas?'<div class="pe-field pe-span pe-location-ok">✓ Localização selecionada no mapa</div>':'');
 const div=modal(p?'Editar ponto':'Novo - Pontos',fields,async(d,dlg)=>{
 const file=dlg.querySelector('[name=fotoponto]')?.files?.[0];delete d.fotoponto;
 const saved=await req('/pontos'+(p?'/'+p.id:''),{method:p?'PUT':'POST',body:JSON.stringify(p?d:{...d,...(coordenadas||{})})});
 if(file){const form=new FormData();form.append('foto',file);await req('/pontos/'+saved.id+'/foto',{method:'POST',body:form})}
 placement=false;return saved;
 });
 if(coordenadas)div.addEventListener('click',e=>{if(e.target?.id==='peCancel'||e.target?.id==='peClose'||e.target===div)placement=false});
}

function listaPontos(){ $('peContent').innerHTML=title('Pontos comerciais','Espaços físicos cadastrados',`<button id="peNovoPonto" class="pe-btn">+ Cadastrar ponto</button>`)+`<div class="pe-panel">${tabela(['Código','Tipo','Localização','Referência','Status','Ações'],pontos.map(p=>`<tr><td><strong>${esc(p.codigo)}</strong></td><td>${esc(p.tipo)}</td><td>${esc(p.localizacao)}</td><td>${money(p.valor)}</td><td><span class="pe-status ${p.ocupado?'':'ok'}">${p.ocupado?'Ocupado':'Disponível'}</span></td><td><button class="pe-btn alt" data-view="${p.id}">Detalhes</button> <button class="pe-btn alt" data-edit="${p.id}">Editar</button> <button class="pe-btn danger" data-del-point="${p.id}">Excluir</button></td></tr>`))}</div>`;$('peNovoPonto').onclick=()=>pontoForm();document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>detalhePonto(b.dataset.view));document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>pontoForm(pontos.find(p=>p.id==b.dataset.edit)));document.querySelectorAll('[data-del-point]').forEach(b=>b.onclick=()=>excluirRegistro('/pontos/'+b.dataset.delPoint,'o ponto'))}
function fornecedorForm(f){modal(f?'Editar fornecedor':'Cadastrar fornecedor',input('nome','Fornecedor',f?.nome)+input('cnpj','CNPJ',f?.cnpj)+input('contato','Contato',f?.contato)+input('telefone','Telefone',f?.telefone)+input('email','E-mail',f?.email,'email'),d=>req('/fornecedores'+(f?'/'+f.id:''),{method:f?'PUT':'POST',body:JSON.stringify(d)}))}
function listaFornecedores(){$('peContent').innerHTML=title('Fornecedores','Cadastro de parceiros comerciais',`<button class="pe-btn" id="peNovoFornecedor">+ Novo fornecedor</button>`)+`<div class="pe-panel">${tabela(['Nome','CNPJ','Contato','Telefone','E-mail','Ações'],fornecedores.map(f=>`<tr><td><strong>${esc(f.nome)}</strong></td><td>${esc(f.cnpj)}</td><td>${esc(f.contato)}</td><td>${esc(f.telefone)}</td><td>${esc(f.email)}</td><td><button class="pe-btn alt" data-fornecedor="${f.id}">Editar</button> <button class="pe-btn danger" data-del-fornecedor="${f.id}">Excluir</button></td></tr>`))}</div>`;$('peNovoFornecedor').onclick=()=>fornecedorForm();document.querySelectorAll('[data-fornecedor]').forEach(b=>b.onclick=()=>fornecedorForm(fornecedores.find(f=>f.id==b.dataset.fornecedor)));document.querySelectorAll('[data-del-fornecedor]').forEach(b=>b.onclick=()=>excluirRegistro('/fornecedores/'+b.dataset.delFornecedor,'o fornecedor'))}
async function abrirAnexo(tipo,id,campo){try{const r=await req(`/anexo?tipo=${encodeURIComponent(tipo)}&id=${encodeURIComponent(id)}&campo=${encodeURIComponent(campo)}`);window.open(r.url,'_blank','noopener,noreferrer')}catch(e){toast(e.message,true)}}
async function enviarArquivo(rota,file){if(!file)return;const fd=new FormData();fd.append('arquivo',file);await req(rota,{method:'POST',body:fd})}
async function excluirRegistro(rota,descricao){if(!confirm(`Excluir ${descricao}? Esta operação não poderá ser desfeita.`))return;try{await req(rota,{method:'DELETE'});await refresh();await render();toast('Registro excluído.')}catch(e){toast(e.message,true)}}
function contratoForm(c,pontoId){if(!fornecedores.length||!pontos.length)return alert('Cadastre pelo menos um fornecedor e um ponto.');
 const form=fornecedorSelect(c?.fornecedor_id)+pontoSelect(c?.ponto_id||pontoId)+input('inicio','Início',c?String(c.inicio).slice(0,10):iso(),'date')+input('fim','Término',c?String(c.fim).slice(0,10):'','date')+input('valor',c?.modelo_valor==='legado_mensal'?'Valor original (modelo mensal legado) (R$)':'Valor total contratado (R$)',c?.valor||'0','number','step="0.01" min="0"')+`<div class="pe-field pe-span pe-cardnote">${c?.modelo_valor==='legado_mensal'?'Contrato antigo: o valor original foi preservado como mensal. Não será convertido automaticamente.':'O valor total será distribuído em parcelas na tela Pagamentos. A forma de quitação será registrada por recebimento.'}</div>`+`<div class="pe-field pe-span"><label>Contrato / anexo (PDF ou imagem)</label><input type="file" name="anexo" accept="application/pdf,image/png,image/jpeg,image/webp">${c?.arquivo_id?'<small>Arquivo já anexado. Anexe outro apenas para substituir.</small>':''}</div><div class="pe-field pe-span"><label>Observação</label><textarea name="observacao">${esc(c?.observacao||'')}</textarea></div>`;
 modal(c?'Editar contrato':'Novo contrato',form,async(d,dlg)=>{d.forma_pagamento=c?.forma_pagamento||'';const file=dlg.querySelector('[name=anexo]')?.files?.[0];delete d.anexo;const result=await req('/contratos'+(c?'/'+c.id:''),{method:c?'PUT':'POST',body:JSON.stringify(d)});if(file)await enviarArquivo('/contratos/'+result.id+'/anexo',file);return result})
}

function pacoteForm(p){if(!fornecedores.length||!pontos.length)return alert('Cadastre fornecedores e pontos primeiro.');const html=fornecedorSelect(p?.fornecedor_id)+input('nome','Nome do pacote',p?.nome)+input('inicio','Início',p?String(p.inicio).slice(0,10):iso(),'date')+input('fim','Término',p?String(p.fim).slice(0,10):'','date')+input('valor','Valor total do pacote (R$)',p?.valor||0,'number','step="0.01" min="0"')+`<div class="pe-field pe-span pe-cardnote">${p?.modelo_valor==='legado_pacote'?'Pacote anterior: os valores existentes serão preservados.':'O valor total será distribuído em parcelas na tela Pagamentos.'}</div>`+`<div class="pe-field pe-span"><label>Contrato / anexo (PDF ou imagem)</label><input type="file" name="anexo" accept="application/pdf,image/png,image/jpeg,image/webp"></div><div class="pe-field pe-span"><label>Selecione os pontos (o valor é do pacote inteiro)</label><div class="pe-checkbox-list">${pontos.map(pt=>`<label><input type="checkbox" name="ponto" value="${pt.id}" ${p?.pontos?.some(x=>Number(x.id)===Number(pt.id))?'checked':''}>${esc(pt.codigo)} · ${esc(pt.localizacao)}</label>`).join('')}</div></div><div class="pe-field pe-span"><label>Observação</label><textarea name="observacao">${esc(p?.observacao||'')}</textarea></div>`;modal(p?'Editar contrato pacote':'Novo contrato pacote',html,async(d,div)=>{d.forma_pagamento=p?.forma_pagamento||'';const ids=[...div.querySelectorAll('[name=ponto]:checked')].map(x=>Number(x.value));const file=div.querySelector('[name=anexo]')?.files?.[0];delete d.anexo;if(ids.length<2)throw new Error('Selecione ao menos dois pontos para o pacote.');const result=await req('/pacotes'+(p?'/'+p.id:''),{method:p?'PUT':'POST',body:JSON.stringify({...d,pontos:ids})});if(file)await enviarArquivo('/pacotes/'+(p?.id||result.id)+'/anexo',file);return result})}
function comercialForm(c){
 if(!fornecedores.length)return alert('Cadastre um fornecedor primeiro.');
 const campos=fornecedorSelect(c?.fornecedor_id)+input('numero','Número / referência (opcional)',c?.numero||'')+
 input('descricao','Descrição do contrato comercial',c?.descricao||'')+
 select('ponto_id','Associar a um ponto extra (opcional)',[['','Sem ponto extra'],...pontos.map(p=>[p.id,p.codigo+' — '+p.localizacao])],c?.ponto_id||'')+
 input('inicio','Início',c?String(c.inicio).slice(0,10):iso(),'date')+
 input('fim','Término',c?String(c.fim).slice(0,10):'','date')+
 input('valor','Valor total contratado (R$)',c?.valor||'0','number','step="0.01" min="0"')+
 formaSelect(c?.forma_pagamento)+
 `<div class="pe-field pe-span pe-cardnote">A associação ao ponto é opcional e não reserva nem bloqueia fisicamente o espaço. Para controlar recebimentos, programe parcelas na aba Pagamentos.</div>`+
 `<div class="pe-field pe-span"><label>Contrato / anexo (PDF ou imagem)</label><input type="file" name="anexo" accept="application/pdf,image/png,image/jpeg,image/webp">${c?.arquivo_id?'<small>Já existe um anexo; outro arquivo o substituirá.</small>':''}</div>`+
 `<div class="pe-field pe-span"><label>Observações</label><textarea name="observacao">${esc(c?.observacao||'')}</textarea></div>`;
 modal(c?'Editar contrato comercial':'Novo contrato comercial',campos,async(d,dlg)=>{
  const file=dlg.querySelector('[name=anexo]')?.files?.[0];delete d.anexo;
  if(!d.descricao.trim())throw Error('Informe a descrição do contrato.');
  const saved=await req('/contratos-comerciais'+(c?'/'+c.id:''),{method:c?'PUT':'POST',body:JSON.stringify(d)});
  if(file)await enviarArquivo('/contratos-comerciais/'+saved.id+'/anexo',file);
  return saved;
 });
}
function listaContratos(){
 const individual=contratos.filter(c=>!c.pacote_id&&c.tipo!=='comercial');
 $('peContent').innerHTML=title('Contratos','Contratos individuais, pacotes e comerciais',
 `<button class="pe-btn" id="peNovoContrato">+ Novo contrato</button><button class="pe-btn alt" id="peNovoPacote">+ Novo contrato pacote</button><button class="pe-btn alt" id="peNovoComercial">+ Novo contrato comercial</button>`)+
 `<div class="pe-panel"><h3>Contratos individuais</h3>${tabela(['Fornecedor','Ponto','Início','Término','Valor','Pagamento','Ações'],individual.map(c=>`<tr><td>${esc(c.fornecedor_nome)}</td><td>${esc(c.ponto_codigo)}</td><td>${date(c.inicio)}</td><td>${date(c.fim)}</td><td>${money(c.valor)}</td><td>${esc(c.forma_pagamento)}</td><td><button class="pe-btn alt" data-contract="${c.id}">Editar</button> ${c.arquivo_id?`<button class="pe-btn alt" data-anexo-contrato="${c.id}">Anexo</button>`:''} <button class="pe-btn danger" data-del-contract="${c.id}">Excluir</button></td></tr>`))}</div>`+
 `<div class="pe-panel"><h3>Pacotes</h3>${tabela(['Fornecedor','Pacote','Pontos','Período','Valor único','Pagamento','Ações'],pacotes.map(p=>`<tr><td>${esc(p.fornecedor_nome)}</td><td>${esc(p.nome)}</td><td>${(p.pontos||[]).map(x=>esc(x.codigo)).join(', ')}</td><td>${date(p.inicio)} a ${date(p.fim)}</td><td>${money(p.valor)}</td><td>${esc(p.forma_pagamento)}</td><td><button class="pe-btn alt" data-pacote="${p.id}">Editar</button> ${p.arquivo_id?`<button class="pe-btn alt" data-anexo-pacote="${p.id}">Anexo</button>`:''} <button class="pe-btn danger" data-del-pacote="${p.id}">Excluir</button></td></tr>`))}</div>`+
 `<div class="pe-panel"><h3>Contratos comerciais</h3>${tabela(['Fornecedor','Contrato / descrição','Ponto associado','Início','Término','Valor','Pagamento','Ações'],comerciais.map(c=>`<tr><td>${esc(c.fornecedor_nome)}</td><td><strong>${esc(c.numero||'Contrato comercial')}</strong><div>${esc(c.descricao||'')}</div></td><td>${esc(c.ponto_codigo||'Sem vínculo')}</td><td>${date(c.inicio)}</td><td>${date(c.fim)}</td><td>${money(c.valor)}</td><td>${esc(c.forma_pagamento||'—')}</td><td><button class="pe-btn alt" data-comercial="${c.id}">Editar</button> ${c.arquivo_id?`<button class="pe-btn alt" data-anexo-comercial="${c.id}">Anexo</button>`:''} <button class="pe-btn danger" data-del-comercial="${c.id}">Excluir</button></td></tr>`))}</div>`;
 $('peNovoContrato').onclick=()=>contratoForm();$('peNovoPacote').onclick=()=>pacoteForm(null);$('peNovoComercial').onclick=()=>comercialForm();
 document.querySelectorAll('[data-contract]').forEach(b=>b.onclick=()=>contratoForm(individual.find(c=>c.id==b.dataset.contract)));
 document.querySelectorAll('[data-pacote]').forEach(b=>b.onclick=()=>pacoteForm(pacotes.find(p=>p.id==b.dataset.pacote)));
 document.querySelectorAll('[data-comercial]').forEach(b=>b.onclick=()=>comercialForm(comerciais.find(c=>c.id==b.dataset.comercial)));
 document.querySelectorAll('[data-anexo-contrato]').forEach(b=>b.onclick=()=>abrirAnexo('pe_contratos',b.dataset.anexoContrato,'arquivo_id'));
 document.querySelectorAll('[data-anexo-pacote]').forEach(b=>b.onclick=()=>abrirAnexo('pe_pacotes',b.dataset.anexoPacote,'arquivo_id'));
 document.querySelectorAll('[data-anexo-comercial]').forEach(b=>b.onclick=()=>abrirAnexo('pe_contratos',b.dataset.anexoComercial,'arquivo_id'));
 document.querySelectorAll('[data-del-contract]').forEach(b=>b.onclick=()=>excluirRegistro('/contratos/'+b.dataset.delContract,'o contrato'));
 document.querySelectorAll('[data-del-pacote]').forEach(b=>b.onclick=()=>excluirRegistro('/pacotes/'+b.dataset.delPacote,'o pacote'));
 document.querySelectorAll('[data-del-comercial]').forEach(b=>b.onclick=()=>excluirRegistro('/contratos-comerciais/'+b.dataset.delComercial,'o contrato comercial'));
}

function cobrancaForm(){const options=[...contratos.filter(c=>!c.pacote_id&&c.tipo!=='comercial').map(c=>['individual:'+c.id,c.fornecedor_nome+' — '+c.ponto_codigo]),...comerciais.map(c=>['comercial:'+c.id,c.fornecedor_nome+' — Comercial '+c.descricao]),...pacotes.map(p=>['pacote:'+p.id,p.fornecedor_nome+' — Pacote '+p.nome])];if(!options.length)return alert('Cadastre contratos primeiro.');const html=select('referencia','Contrato ou pacote',options)+input('competencia','Competência (AAAA-MM)',iso().slice(0,7),'month')+input('vencimento','Vencimento',iso(),'date')+input('valor','Valor da cobrança (R$)',0,'number','step="0.01" min="0.01"');modal('Nova mensalidade / cobrança',html,d=>{const [origem,referencia_id]=d.referencia.split(':');return req('/cobrancas',{method:'POST',body:JSON.stringify({...d,origem,referencia_id})})})}
// V71.6 — edição/exclusão financeira com atualização automática de saldos
function editarCobranca(c){
 const html=`<div class="pe-span pe-cardnote"><strong>${esc(c.fornecedor_nome)} — ${esc(c.referencia)}</strong><p>Já recebido: ${money(c.pago)}. O novo valor não pode ser inferior ao recebido.</p></div>`+
 input('competencia','Competência (AAAA-MM)',c.competencia,'month')+
 input('vencimento','Vencimento',String(c.vencimento).slice(0,10),'date')+
 input('valor','Valor da mensalidade',c.valor,'number',`step="0.01" min="${Math.max(0.01,Number(c.pago))}"`)+
 `<div class="pe-field pe-span"><label>Motivo da correção</label><textarea name="motivo" placeholder="Ex.: vencimento cadastrado incorretamente"></textarea></div>`;
 modal('Editar mensalidade',html,d=>req('/cobrancas/'+c.id,{method:'PUT',body:JSON.stringify(d)}));
}
function excluirCobranca(c){
 if(Number(c.pago)>0)return toast('Mensalidade com pagamentos: remova as baixas primeiro.',true);
 const html=`<div class="pe-span pe-cardnote">Excluir definitivamente a mensalidade <strong>${esc(c.fornecedor_nome)} — ${esc(c.referencia)}</strong> de ${esc(c.competencia)} (${money(c.valor)})?</div>`+
 `<div class="pe-field pe-span"><label>Motivo da exclusão</label><textarea name="motivo" required></textarea></div>`;
 modal('Excluir mensalidade',html,d=>req('/cobrancas/'+c.id,{method:'DELETE',body:JSON.stringify(d)}));
}
// V71.10 — Identificação documental contextual à modalidade de quitação.
function camposDocumentoRecebimento(r={}){
 return `<div class="pe-field pe-span pe-doc-group" data-doc-group="Bonificação">${input('numero_nota','Número da nota de bonificação',r.numero_nota||'')}</div>`+
 `<div class="pe-field pe-span pe-doc-group" data-doc-group="Desconto em boleto"><div class="pe-fields">${input('duplicata','Número da duplicata',r.duplicata||'')}${input('parcela','Parcela (ex.: 1/3)',r.parcela||'')}</div></div>`+
 `<div class="pe-field pe-span pe-doc-group" data-doc-group="Boleto">${input('numero_boleto','Número do boleto',r.numero_boleto||'')}</div>`;
}
function alternarCamposDocumento(dlg){
 const escolha=()=>{const tipo=dlg.querySelector('[name="modalidade"]')?.value;
 dlg.querySelectorAll('.pe-doc-group').forEach(el=>{const visible=el.dataset.docGroup===tipo;el.hidden=!visible;el.querySelectorAll('input').forEach(input=>input.disabled=!visible)})};
 dlg.querySelector('[name="modalidade"]')?.addEventListener('change',escolha);escolha();
}
function referenciaRecebimento(r){
 if(r.modalidade==='Bonificação'&&r.numero_nota)return 'Nota de bonificação: '+r.numero_nota;
 if(r.modalidade==='Desconto em boleto')return [r.duplicata?'Duplicata: '+r.duplicata:'',r.parcela?'Parcela: '+r.parcela:''].filter(Boolean).join(' · ');
 if(r.modalidade==='Boleto'&&r.numero_boleto)return 'Boleto: '+r.numero_boleto;
 if(r.modalidade==='Depósito bancário')return 'Depósito bancário';
 return '';
}

function editarRecebimento(r){
 const c=cobrancas.find(x=>Number(x.id)===Number(r.cobranca_id));
 const html=`<div class="pe-span pe-cardnote"><strong>Recebimento #${esc(r.id)}</strong><p>${esc(c?.fornecedor_nome||'')} · ${esc(r.competencia)}</p></div>`+
 input('data','Data',String(r.data).slice(0,10),'date')+
 input('valor','Valor recebido',r.valor,'number','step="0.01" min="0.01"')+
 select('modalidade','Modalidade',[['Boleto','Boleto'],['Bonificação','Bonificação'],['Desconto em boleto','Desconto em boleto'],['Depósito bancário','Depósito bancário']],r.modalidade)+
 camposDocumentoRecebimento(r)+
 `<div class="pe-field pe-span"><label>Observação</label><textarea name="observacao">${esc(r.observacao||'')}</textarea></div>`+
 `<div class="pe-field pe-span"><label>Motivo da alteração</label><textarea name="motivo" required></textarea></div>`;
 const dlg=modal('Editar recebimento',html,d=>req('/recebimentos/'+r.id,{method:'PUT',body:JSON.stringify(d)}));alternarCamposDocumento(dlg);
}
function excluirRecebimento(r){
 const html=`<div class="pe-span pe-cardnote">Excluir o recebimento de <strong>${money(r.valor)}</strong> de ${date(r.data)}? O saldo pendente será recalculado automaticamente.</div>`+
 `<div class="pe-field pe-span"><label>Motivo da exclusão</label><textarea name="motivo" required></textarea></div>`;
 modal('Excluir recebimento',html,d=>req('/recebimentos/'+r.id,{method:'DELETE',body:JSON.stringify(d)}));
}
function receber(c){
 const restante=Number(c.valor)-Number(c.pago);
 const html=`<div class="pe-span pe-cardnote"><strong>${esc(c.fornecedor_nome)} — ${esc(c.referencia)}</strong><p>Competência: ${esc(c.competencia)} · Saldo: ${money(restante)}</p></div>`+
 input('data','Data do pagamento',iso(),'date')+input('valor','Valor recebido',restante,'number',`min="0.01" max="${restante}" step="0.01"`)+
 select('modalidade','Forma do recebimento',[['Boleto','Boleto'],['Bonificação','Bonificação'],['Desconto em boleto','Desconto em boleto'],['Depósito bancário','Depósito bancário']])+
 camposDocumentoRecebimento()+
 `<div class="pe-field pe-span"><label>Comprovante (PDF ou foto, opcional)</label><input type="file" name="comprovante" accept="application/pdf,image/png,image/jpeg,image/webp"><small>Para bonificação, anexe a nota fiscal quando disponível.</small></div>`+
 `<div class="pe-field pe-span"><label>Observação</label><textarea name="observacao"></textarea></div>`;
 const dlg=modal('Registrar recebimento',html,async(d,dialog)=>{
   const file=dialog.querySelector('[name=comprovante]')?.files?.[0];delete d.comprovante;
   const rec=await req('/cobrancas/'+c.id+'/receber',{method:'POST',body:JSON.stringify(d)});
   if(file){try{await enviarArquivo('/recebimentos/'+rec.id+'/comprovante',file)}catch(err){toast('Recebimento salvo, mas o anexo falhou: '+err.message,true)}}
   return rec;
 });
 alternarCamposDocumento(dlg);
}

function detalhesCobranca(c){const eventos=recebimentos.filter(r=>Number(r.cobranca_id)===Number(c.id));const saldo=Math.max(0,Number(c.valor)-Number(c.pago));const html=`<div class="pe-span pe-cardnote"><strong>${esc(c.fornecedor_nome)} · ${esc(c.referencia)}</strong><p>Competência: ${esc(c.competencia)} · Vencimento: ${date(c.vencimento)}</p><p>Condição: ${esc(c.forma_pagamento||'Conforme contrato')}</p></div><div class="pe-span pe-summary-grid"><div><small>COBRANÇA</small><b>${money(c.valor)}</b></div><div><small>LIQUIDADO</small><b>${money(c.pago)}</b></div><div><small>SALDO</small><b>${money(saldo)}</b></div></div><div class="pe-span"><h4>HISTÓRICO DE RECEBIMENTOS</h4>${eventos.length?eventos.map(r=>`<div class="pe-receipt"><strong>${date(r.data)} · ${esc(r.modalidade)} · ${money(r.valor)}</strong><p>${esc(referenciaRecebimento(r))}</p><p>${esc(r.observacao||'')}</p>${r.comprovante_id?`<button type="button" class="pe-btn alt" data-recibo="${r.id}">Ver comprovante</button>`:''}</div>`).join(''):'<p>Nenhum recebimento detalhado cadastrado.</p>'}</div><div class="pe-span pe-cardnote">${saldo>0?'Existe saldo a liquidar.':'Cobrança totalmente liquidada.'}</div>`;
 const div=modal('Detalhamento financeiro',html,async()=>{});div.classList.add('pe-financial-modal');div.querySelector('[type=submit]').remove();div.querySelectorAll('[data-recibo]').forEach(b=>b.onclick=()=>abrirAnexo('pe_recebimentos',b.dataset.recibo,'comprovante_id'));if(saldo>0){div.querySelector('form .pe-actions').insertAdjacentHTML('beforeend','<button type="button" class="pe-btn" id="peLaunchPayment">Registrar baixa</button>');div.querySelector('#peLaunchPayment').onclick=()=>{div.remove();receber(c)}}}
function listaPagamentos(){const totals=cobrancas.reduce((a,c)=>{a.prev+=Number(c.valor);a.pago+=Number(c.pago);a.venc+=c.vencimento<iso()?Math.max(0,Number(c.valor)-Number(c.pago)):0;return a},{prev:0,pago:0,venc:0});$('peContent').innerHTML=title('Pagamentos','Parcelas, cobranças e recebimentos por fornecedor',`<button class="pe-btn" id="peProgramar">+ Programar parcelas</button><button class="pe-btn" id="peNovaCobranca">+ Nova cobrança</button><button class="pe-btn alt" id="peExportar">Exportar CSV</button>`)+`<div class="pe-kpis"><div class="pe-kpi"><small>Cobranças programadas</small><strong>${money(totals.prev)}</strong></div><div class="pe-kpi"><small>Recebido</small><strong>${money(totals.pago)}</strong></div><div class="pe-kpi"><small>A receber</small><strong>${money(totals.prev-totals.pago)}</strong></div><div class="pe-kpi"><small>Vencido</small><strong>${money(totals.venc)}</strong></div></div><div class="pe-panel" style="margin-top:16px"><h3>Cobranças</h3><div class="pe-filters"><input id="peFinanceSearch" placeholder="Buscar fornecedor, ponto, competência..."><select id="peFinanceStatus"><option value="">Todas as situações</option><option value="aberto">Em aberto</option><option value="atrasado">Atrasado</option><option value="parcial">Parcial</option><option value="quitado">Quitado</option></select><select id="peFinanceTipo"><option value="">Todos os contratos</option><option value="individual">Individuais</option><option value="pacote">Pacotes</option><option value="comercial">Comerciais</option></select></div>${tabela(['Fornecedor','Referência','Competência','Vencimento','Valor','Pago','Saldo','Ação'],cobrancas.map(c=>`<tr data-finance-id="${c.id}"><td>${esc(c.fornecedor_nome)}</td><td>${esc(c.referencia)}</td><td>${esc(c.competencia)}</td><td>${date(c.vencimento)}</td><td>${money(c.valor)}</td><td>${money(c.pago)}</td><td>${money(Number(c.valor)-Number(c.pago))}</td><td>${Number(c.valor)>Number(c.pago)?`<button class="pe-btn" data-baixa="${c.id}">Receber</button>`:'<span class="pe-status ok">Quitado</span>'} <button class="pe-btn alt" data-fin-detail="${c.id}">Detalhes</button> <button class="pe-btn alt" data-edit-cobranca="${c.id}">Editar</button> <button class="pe-btn danger" data-del-cobranca="${c.id}">Excluir</button></td></tr>`))}</div><div class="pe-panel"><h3>Histórico de recebimentos</h3>${tabela(['Data','Cobrança','Valor','Modalidade','Observação'],recebimentos.map(r=>`<tr><td>${date(r.data)}</td><td>#${r.cobranca_id} · ${esc(r.competencia)}</td><td>${money(r.valor)}</td><td>${esc(r.modalidade)}</td><td>${esc(referenciaRecebimento(r))}${r.observacao?' · '+esc(r.observacao):''} ${r.comprovante_id?`<button class="pe-btn alt" data-recibo="${r.id}">Comprovante</button>`:''} <button class="pe-btn alt" data-edit-recebimento="${r.id}">Editar</button> <button class="pe-btn danger" data-del-recebimento="${r.id}">Excluir</button></td></tr>`))}</div>`;const filterFinance=()=>{const q=normalize($('peFinanceSearch')?.value),status=$('peFinanceStatus')?.value,tipo=$('peFinanceTipo')?.value;
 document.querySelectorAll('[data-finance-id]').forEach(row=>{const c=cobrancas.find(x=>String(x.id)===row.dataset.financeId);if(!c)return;const saldo=Number(c.valor)-Number(c.pago);const matches=!q||normalize([c.fornecedor_nome,c.referencia,c.competencia,c.forma_pagamento].join(' ')).includes(q);const estado=!status||(status==='quitado'&&saldo<=0)||(status==='parcial'&&saldo>0&&Number(c.pago)>0)||(status==='atrasado'&&saldo>0&&c.vencimento<iso())||(status==='aberto'&&saldo>0);row.hidden=!(matches&&estado&&(!tipo||c.origem===tipo))})};['peFinanceSearch','peFinanceStatus','peFinanceTipo'].forEach(id=>$(id)?.addEventListener('input',filterFinance));document.querySelectorAll('[data-recibo]').forEach(b=>b.onclick=()=>abrirAnexo('pe_recebimentos',b.dataset.recibo,'comprovante_id'));
 document.querySelectorAll('[data-edit-cobranca]').forEach(b=>b.onclick=()=>editarCobranca(cobrancas.find(c=>String(c.id)===b.dataset.editCobranca)));document.querySelectorAll('[data-del-cobranca]').forEach(b=>b.onclick=()=>excluirCobranca(cobrancas.find(c=>String(c.id)===b.dataset.delCobranca)));document.querySelectorAll('[data-edit-recebimento]').forEach(b=>b.onclick=()=>editarRecebimento(recebimentos.find(r=>String(r.id)===b.dataset.editRecebimento)));document.querySelectorAll('[data-del-recebimento]').forEach(b=>b.onclick=()=>excluirRecebimento(recebimentos.find(r=>String(r.id)===b.dataset.delRecebimento)));document.querySelectorAll('[data-fin-detail]').forEach(b=>b.onclick=()=>detalhesCobranca(cobrancas.find(c=>String(c.id)===b.dataset.finDetail)));$('peNovaCobranca').onclick=cobrancaForm;$('peProgramar').onclick=programarParcelas;document.querySelectorAll('[data-baixa]').forEach(b=>b.onclick=()=>receber(cobrancas.find(c=>c.id==b.dataset.baixa)));$('peExportar').onclick=()=>{const header=['Fornecedor','Referência','Competência','Vencimento','Valor','Pago','Saldo'];const rows=cobrancas.map(c=>[c.fornecedor_nome,c.referencia,c.competencia,date(c.vencimento),c.valor,c.pago,Number(c.valor)-Number(c.pago)]);const csv=[header,...rows].map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(';')).join('\r\n');const url=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='pontos_extras_cobrancas.csv';a.click();URL.revokeObjectURL(url)}}

function baixarRelatorio(tipo,formato,filtros){const qs=new URLSearchParams({...filtros,tipo});const sufixo=formato==='pdf'?'.pdf':formato==='xlsx'?'.xlsx':'.csv';fetch('/api/pontos-extras/relatorios/financeiro'+sufixo+'?'+qs,{headers:{Authorization:'Bearer '+state.token}}).then(async res=>{if(!res.ok){const x=await res.json().catch(()=>({}));throw Error(x.error||'Falha ao gerar arquivo')}return res.blob()}).then(blob=>{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='pontos_extras_'+tipo+sufixo;a.click();setTimeout(()=>URL.revokeObjectURL(url),2500)}).catch(e=>toast(e.message,true));}

// V71.9 — Auditoria central de Pontos Extras.
async function listaAuditoria(pagina=1){
 const filtroAtual=window.peAuditoriaFiltros||{};
 $('peContent').innerHTML=title('Auditoria','Histórico de alterações em Pontos Extras — consulta somente leitura')+`
 <div class="pe-panel"><div class="pe-audit-filters">
 <div class="pe-field"><label>Área</label><select id="peAuditEntidade"><option value="">Todas as áreas</option>${[['fornecedores','Fornecedores'],['pontos','Pontos'],['contratos','Contratos'],['pacotes','Pacotes'],['cobrancas','Cobranças'],['recebimentos','Recebimentos']].map(([v,t])=>`<option value="${v}" ${filtroAtual.entidade===v?'selected':''}>${t}</option>`).join('')}</select></div>
 <div class="pe-field"><label>Ação</label><select id="peAuditAcao"><option value="">Todas as ações</option>${['CADASTRAR','EDITAR','ALTERAR','EXCLUIR','RECEBER','ANEXO','FOTO','COMPROVANTE'].map(v=>`<option ${filtroAtual.acao===v?'selected':''}>${v}</option>`).join('')}</select></div>
 <div class="pe-field"><label>Início</label><input type="date" id="peAuditInicio" value="${esc(filtroAtual.inicio||'')}"></div>
 <div class="pe-field"><label>Fim</label><input type="date" id="peAuditFim" value="${esc(filtroAtual.fim||'')}"></div>
 <div class="pe-field pe-audit-search"><label>Usuário, ID ou informação</label><input id="peAuditBusca" value="${esc(filtroAtual.busca||'')}" placeholder="Pesquisar histórico..."></div></div>
 <div class="pe-actions" style="margin-top:14px"><button class="pe-btn" id="peAuditFiltrar">Consultar</button><button class="pe-btn alt" id="peAuditLimpar">Limpar filtros</button></div>
 <p class="pe-help">As operações anteriores a esta versão aparecem somente quando já existia registro de auditoria. Alterações antigas não auditadas não podem ser recuperadas.</p></div>
 <div class="pe-panel" id="peAuditLista"><p class="pe-help">Carregando histórico...</p></div>`;
 const ler=()=>({entidade:$('peAuditEntidade').value,acao:$('peAuditAcao').value,inicio:$('peAuditInicio').value,fim:$('peAuditFim').value,busca:$('peAuditBusca').value.trim()});
 const consultar=async(pag)=>{
  const qs=new URLSearchParams({...window.peAuditoriaFiltros,pagina:pag,limite:50});
  $('peAuditLista').innerHTML='<p class="pe-help">Consultando alterações...</p>';
  try{
   const resposta=await req('/auditoria?'+qs.toString());
   const rows=resposta.registros.map((ev,i)=>{
    const data=new Date(ev.criado_em).toLocaleString('pt-BR',{timeZone:'America/Fortaleza'});
    const titulo={fornecedores:'Fornecedor',pontos:'Ponto',contratos:'Contrato',pacotes:'Pacote',cobrancas:'Cobrança',recebimentos:'Recebimento'}[ev.entidade]||ev.entidade;
    return `<tr><td>${esc(data)}</td><td>${esc(ev.usuario||'Usuário não identificado')}</td><td>${esc(titulo)} #${esc(ev.registro_id||'—')}</td><td><span class="pe-status">${esc(ev.acao)}</span></td><td>${esc(ev.motivo||'—')}</td><td><button class="pe-btn alt" data-audit-detail="${i}" type="button">Detalhes</button></td></tr>`;
   });
   $('peAuditLista').innerHTML=`<h3>Histórico de alterações</h3>${tabela(['Data e hora','Responsável','Área / Registro','Ação','Motivo','Detalhes'],rows)}<div class="pe-actions pe-audit-pagination"><button type="button" class="pe-btn alt" id="peAuditAnterior" ${pag<=1?'disabled':''}>Anterior</button><span>Página ${pag}</span><button type="button" class="pe-btn alt" id="peAuditProximo" ${!resposta.mais?'disabled':''}>Próxima</button></div>`;
   $('peAuditAnterior').onclick=()=>consultar(pag-1);
   $('peAuditProximo').onclick=()=>consultar(pag+1);
   document.querySelectorAll('[data-audit-detail]').forEach(b=>b.onclick=()=>{
    const ev=resposta.registros[Number(b.dataset.auditDetail)];
    const formato=obj=>obj?`<pre class="pe-audit-json">${esc(JSON.stringify(obj,null,2))}</pre>`:'<p class="pe-help">Sem informações registradas.</p>';
    const dlg=modal('Detalhes da alteração',`<div class="pe-span"><p><strong>Data:</strong> ${esc(new Date(ev.criado_em).toLocaleString('pt-BR',{timeZone:'America/Fortaleza'}))}</p><p><strong>Responsável:</strong> ${esc(ev.usuario||'Usuário não identificado')}</p><p><strong>Registro:</strong> ${esc(ev.entidade)} #${esc(ev.registro_id||'—')} · ${esc(ev.acao)}</p><p><strong>Motivo:</strong> ${esc(ev.motivo||'Não informado')}</p><h4>Antes</h4>${formato(ev.antes)}<h4>Depois</h4>${formato(ev.depois)}</div>`,async()=>{});
    dlg.querySelector('[type=submit]').remove();dlg.querySelector('#peCancel').textContent='Fechar';
   });
  }catch(err){$('peAuditLista').innerHTML=`<div class="pe-toast error">${esc(err.message)}</div>`}
 };
 $('peAuditFiltrar').onclick=()=>{window.peAuditoriaFiltros=ler();consultar(1)};
 $('peAuditLimpar').onclick=()=>{window.peAuditoriaFiltros={};listaAuditoria(1)};
 await consultar(pagina);
}

async function listaRelatorios(){const opts=[['consolidado','Consolidado'],['abertos','Em aberto / atrasados'],['quitados','Quitados'],['fornecedor','Extrato por fornecedor'],['modalidade','Recebidos por modalidade']];$('peContent').innerHTML=title('Relatórios Financeiros','O que foi pago e o que está em aberto por fornecedor')+`<div class="pe-panel"><div class="pe-fields">${select('tipo','Relatório',opts)}${select('fornecedor_id','Fornecedor',[['','Todos os fornecedores'],...fornecedores.map(f=>[f.id,f.nome])])}${input('inicio','Vencimento a partir de','','date')}${input('fim','Vencimento até','','date')}</div><div class="pe-actions" style="margin:16px 0"><button class="pe-btn" id="peGerarRelatorio">Consultar</button><button class="pe-btn alt" id="peRelPdf">Exportar PDF</button><button class="pe-btn alt" id="peRelCsv">Exportar Excel (.xlsx)</button></div><div class="pe-help">O filtro de período se refere ao vencimento nas cobranças e à data de pagamento no resumo de modalidades. Contratos antigos não são recalculados.</div></div><div id="peRelContent" class="pe-panel">Selecione os filtros e clique em Consultar.</div>`;const get=()=>({tipo:$('pe_tipo').value,fornecedor_id:$('pe_fornecedor_id').value,inicio:$('pe_inicio').value,fim:$('pe_fim').value});$('peGerarRelatorio').onclick=async()=>{try{const f=get(),d=await req('/relatorios/financeiro?'+new URLSearchParams(f)),resumo=await req('/resumo-contratos');const tipo=f.tipo;const header=`<div class="pe-kpis"><div class="pe-kpi"><small>Cobrado</small><strong>${money(d.totais.valor)}</strong></div><div class="pe-kpi"><small>Recebido</small><strong>${money(d.totais.pago)}</strong></div><div class="pe-kpi"><small>Em aberto</small><strong>${money(d.totais.saldo)}</strong></div><div class="pe-kpi"><small>Vencido</small><strong>${money(d.totais.vencido)}</strong></div></div>`;let rows;if(tipo==='modalidade'){rows=tabela(['Modalidade','Valor recebido'],Object.entries(d.porModalidade).map(([mod,v])=>`<tr><td>${esc(mod)}</td><td>${money(v)}</td></tr>`))}else{rows=tabela(['Fornecedor','Ponto / Pacote','Competência','Vencimento','Valor','Recebido','Saldo','Status'],d.itens.map(x=>`<tr><td>${esc(x.fornecedor)}</td><td>${esc(x.referencia)}</td><td>${esc(x.competencia)}</td><td>${date(x.vencimento)}</td><td>${money(x.valor)}</td><td>${money(x.pago)}</td><td>${money(x.saldo)}</td><td><span class="pe-status ${x.status==='Quitado'?'ok':''}">${esc(x.status)}</span></td></tr>`))}const anexos=tipo==='fornecedor'||tipo==='quitados'?`<h3>Recebimentos e documentos</h3>${tabela(['Fornecedor','Data','Modalidade','Valor','Comprovante'],d.recebimentos.map(r=>`<tr><td>${esc(r.fornecedor)}</td><td>${date(r.data)}</td><td>${esc(r.modalidade)}</td><td>${money(r.valor)}</td><td>${r.comprovante_id?`<button class="pe-btn alt" data-rel-rec="${r.id}">Abrir</button>`:'—'}</td></tr>`))}`:'';const referentes=resumo.filter(x=>(!f.fornecedor_id||String(x.fornecedor_id)===String(f.fornecedor_id))&&x.modelo_valor==='total');const semProgramar=referentes.reduce((sum,x)=>sum+Math.max(0,Number(x.valor)-Number(x.programado)),0);const aviso=`<div class="pe-cardnote" style="margin-top:14px"><strong>Contratos novos com saldo ainda não programado: ${money(semProgramar)}</strong><p>Este valor não entra nos totais de cobranças acima. Contratos antigos são mantidos como legados.</p></div>`;$('peRelContent').innerHTML=header+aviso+'<div style="margin-top:18px">'+rows+'</div>'+anexos;document.querySelectorAll('[data-rel-rec]').forEach(b=>b.onclick=()=>abrirAnexo('pe_recebimentos',b.dataset.relRec,'comprovante_id'));}catch(e){toast(e.message,true)}};$('peRelPdf').onclick=()=>{const f=get();baixarRelatorio(f.tipo,'pdf',f)};$('peRelCsv').onclick=()=>{const f=get();baixarRelatorio(f.tipo,'xlsx',f)};}
async function programarParcelas(){const registros=await req('/resumo-contratos');const opcoes=registros.map(c=>[c.tipo+':'+c.id,c.fornecedor+' — '+c.referencia+' • '+(c.modelo_valor==='total'?`Total ${money(c.valor)}, já programado ${money(c.programado)}`:'Contrato anterior (legado)')]);if(!opcoes.length)return alert('Cadastre um contrato primeiro.');const html=select('referencia','Contrato ou pacote',opcoes)+input('primeira','Competência inicial',iso().slice(0,7),'month')+input('vencimento_dia','Dia do vencimento',30,'number','min="1" max="28"')+input('parcelas','Número de parcelas',1,'number','min="1" max="60"')+input('total','Total a distribuir (R$)',0,'number','min="0.01" step="0.01"')+`<div class="pe-field pe-span pe-cardnote">As parcelas são distribuídas entre competências sucessivas, com ajustes de centavos na última. Para contratos novos, a soma de todas as parcelas não poderá superar o total contratado. Contratos legados não são convertidos.</div>`;modal('Programar parcelas do contrato',html,async d=>{const [origem,referencia_id]=d.referencia.split(':');const n=Number(d.parcelas),dia=Number(d.vencimento_dia),total=Math.round(Number(d.total)*100);if(!Number.isInteger(n)||n<1||n>60||!Number.isInteger(dia)||dia<1||dia>28||!Number.isSafeInteger(total)||total<n)throw Error('Informe parcelas, dia e valor válidos.');const [ano,mes]=d.primeira.split('-').map(Number);if(!ano||!mes||mes<1||mes>12)throw Error('Competência inicial inválida.');const base=Math.floor(total/n);const itens=Array.from({length:n},(_,i)=>{const dt=new Date(Date.UTC(ano,mes-1+i,1));const competencia=dt.toISOString().slice(0,7);return {competencia,vencimento:competencia+'-'+String(dia).padStart(2,'0'),valor:(i===n-1?total-base*(n-1):base)/100}});return req('/cobrancas/programar',{method:'POST',body:JSON.stringify({origem,referencia_id,parcelas:itens})})})}
async function dashboard(){const d=await req('/dashboard');$('peContent').innerHTML=title('Dashboard','Visão geral dos pontos comerciais e recebimentos')+`<div class="pe-kpis"><div class="pe-kpi"><small>Pontos cadastrados</small><strong>${d.pontos}</strong></div><div class="pe-kpi"><small>Fornecedores</small><strong>${d.fornecedores}</strong></div><div class="pe-kpi"><small>Contratos ativos</small><strong>${d.contratos.ativos}</strong></div><div class="pe-kpi"><small>Valores a receber</small><strong>${money(d.financeiro.saldo)}</strong></div></div><div class="pe-panel" style="margin-top:18px"><h3>Resumo financeiro</h3>${tabela(['Cobranças registradas','Recebido','Pendente','Vencido'],[`<tr><td>${money(d.financeiro.previsto)}</td><td>${money(d.financeiro.recebido)}</td><td>${money(d.financeiro.saldo)}</td><td>${money(d.financeiro.vencido)}</td></tr>`])}<p class="pe-help">Valores consolidados somente das cobranças cadastradas, como no projeto original. Contratos futuros sem mensalidade cadastrada não entram no saldo.</p></div>`}
window.abrirPontosExtras=async()=>{if(typeof exigirModulo==='function'&&!exigirModulo('pontos_extras','Pontos Extras'))return;setModule('pontos-extras');setView('pontos-extras');panel().innerHTML='<div class="pe-panel">Carregando Pontos Extras...</div>';try{await refresh();await render()}catch(e){panel().innerHTML='<div class="pe-panel">'+esc(e.message)+'</div>'}};
})();
