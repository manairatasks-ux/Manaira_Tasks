/* Uso Interno V74.65 - separado da movimentação de estoque do Almoxarifado */
(function(){
'use strict';
const base='/api/almoxarifado/uso-interno';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const mesAtual=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`};
const hoje=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
const fmt=n=>Number(n||0).toLocaleString('pt-BR',{maximumFractionDigits:3});
let baixarAutenticado=null,setores=[],podeGerenciar=false,filtroSetor='',panel,api,mes=mesAtual(),tela='novo',edicao=null,linhas=[],seq=0,bloqueado=false;
const elem=(id)=>panel.querySelector('#'+id);
async function carregarSetores(){
 const r=await api(`${base}/setores`);setores=r.setores||[];podeGerenciar=!!r.pode_gerenciar;
}
function opcoesSetores(comTodos=false,atual=''){
 const list=setores.filter(x=>x.ativo||x.nome===atual);
 const op=list.map(x=>`<option value="${esc(x.nome)}" ${x.nome===atual?'selected':''}>${esc(x.nome)}${x.ativo?'':' (desativado)'}</option>`).join('');
 return `${comTodos?'<option value="">Todos os setores</option>':'<option value="">Selecione o setor...</option>'}${atual&&!list.some(x=>x.nome===atual)?`<option value="${esc(atual)}" selected>${esc(atual)} (histórico)</option>`:''}${op}`;
}
function escolhaSetor(id,atual='',comTodos=false){return `<select id="${id}" ${comTodos?'':'required'}>${opcoesSetores(comTodos,atual)}${!comTodos&&podeGerenciar?'<option value="__gerenciar__">⚙ Gerenciar setores...</option>':''}</select>`;}
function setorFerramentas(){return podeGerenciar?'<button type="button" class="ui-light ui-manage" id="ui-gerenciar-setores">⚙ Gerenciar setores</button>':'';}
function ligarGerencia(){const b=elem('ui-gerenciar-setores');if(b)b.onclick=gerenciarSetores;const seletor=elem('ui-setor');if(seletor){seletor.dataset.anterior=seletor.value;seletor.onchange=()=>{if(seletor.value==='__gerenciar__'){seletor.value=seletor.dataset.anterior||'';gerenciarSetores();}else seletor.dataset.anterior=seletor.value;};}}
async function gerenciarSetores(){
 if(!podeGerenciar)return;
 // Overlay independente para não apagar os campos que o usuário está preenchendo.
 const shade=document.createElement('div');shade.className='ui-modal-backdrop';
 shade.innerHTML=`<div class="ui-modal" role="dialog" aria-modal="true" aria-label="Gerenciar setores"><div class="ui-heading"><h3>Gerenciar setores</h3><button type="button" class="ui-light" id="ui-setores-fechar">Fechar</button></div><p>Os nomes são únicos. Renomear um setor atualiza os lançamentos relacionados e registra a alteração no histórico. Desativar impede novas retiradas, sem apagar o histórico.</p><form id="ui-setores-novo" class="ui-setores-form"><input aria-label="Novo setor" maxlength="120" placeholder="Nome do novo setor" required><button class="ui-primary" type="submit">＋ Cadastrar</button></form><div id="ui-setores-lista"></div><small id="ui-setores-feedback" role="status"></small></div>`;
 panel.appendChild(shade);
 const fechar=()=>shade.remove();shade.querySelector('#ui-setores-fechar').onclick=fechar;
 shade.addEventListener('click',e=>{if(e.target===shade)fechar();});
 const feedback=shade.querySelector('#ui-setores-feedback');
 const lista=shade.querySelector('#ui-setores-lista');
 const recarregar=async()=>{await carregarSetores();const sel=elem('ui-setor');if(sel){const atual=sel.value;sel.innerHTML=opcoesSetores(false,atual)+(podeGerenciar?'<option value="__gerenciar__">⚙ Gerenciar setores...</option>':'');sel.value=atual;sel.dataset.anterior=atual;}if(elem('ui-filtro-setor')){const f=elem('ui-filtro-setor');f.innerHTML=opcoesSetores(true,filtroSetor);f.value=filtroSetor;}desenhar();};
 function desenhar(){lista.innerHTML=setores.map(x=>`<form class="ui-setor-row" data-setor-id="${x.id}"><input aria-label="Nome do setor" value="${esc(x.nome)}" maxlength="120" required><label class="ui-setor-toggle"><input type="checkbox" ${x.ativo?'checked':''}> Ativo</label><button class="ui-light" type="submit">Salvar</button></form>`).join('')||'<p>Nenhum setor.</p>';
 lista.querySelectorAll('form').forEach(f=>f.onsubmit=async e=>{e.preventDefault();const id=Number(f.dataset.setorId);const nome=f.querySelector('input[type="text"],input:not([type])').value.trim();const ativo=f.querySelector('input[type="checkbox"]').checked;const original=setores.find(x=>Number(x.id)===id);
 if(!ativo&&original?.ativo&&!confirm(`Desativar ${original.nome}? Lançamentos antigos permanecerão no histórico.`))return;
 if(original?.nome!==nome&&!confirm(`Renomear ${original.nome} para ${nome}? Os lançamentos deste setor serão atualizados e a operação será auditada.`))return;
 try{f.querySelector('button').disabled=true;await api(`${base}/setores/${id}`,{method:'PUT',body:JSON.stringify({nome,ativo})});feedback.textContent='Setor atualizado.';await recarregar();}catch(err){feedback.textContent=err.message;f.querySelector('button').disabled=false;}
 });}
 shade.querySelector('#ui-setores-novo').onsubmit=async e=>{e.preventDefault();const field=e.currentTarget.querySelector('input');const nome=field.value.trim();if(!nome)return;
 try{await api(`${base}/setores`,{method:'POST',body:JSON.stringify({nome})});field.value='';feedback.textContent='Setor cadastrado.';await recarregar();}catch(err){feedback.textContent=err.message;}};
 desenhar();
}

const linha=(v={})=>({uid:++seq,codigo_barras:v.codigo_barras||'',descricao:v.descricao||'',quantidade:String(v.quantidade??1),unidade:v.unidade||'UN'});
function mostrarErro(e){alert(e?.message||'Não foi possível realizar a operação.');}
function menu(){return `<div class="ui-tabs"><button data-tela="novo" class="${tela==='novo'?'ativo':''}">＋ Nova retirada</button><button data-tela="historico" class="${tela==='historico'?'ativo':''}">▤ Histórico</button><button data-tela="fechamento" class="${tela==='fechamento'?'ativo':''}">▦ Fechamento mensal</button></div>`;}
function baseTela(html){panel.innerHTML=`<div class="ui-wrap">${menu()}${html}</div>`;panel.querySelectorAll('[data-tela]').forEach(b=>b.onclick=()=>{tela=b.dataset.tela;edicao=null;abrir()});}
function renderLinhas(){const host=elem('ui-linhas');if(!host)return;host.innerHTML=linhas.map((l,i)=>`<div class="ui-item" data-uid="${l.uid}"><span class="ui-item-number">${i+1}</span><label>Código de barras<input data-campo="codigo_barras" autocomplete="off" inputmode="numeric" placeholder="Opcional" value="${esc(l.codigo_barras)}"></label><label>Descrição do produto<input data-campo="descricao" maxlength="300" placeholder="Descrição do produto" value="${esc(l.descricao)}"></label><label>Quantidade<input data-campo="quantidade" inputmode="decimal" type="text" value="${esc(l.quantidade)}"></label><label>Unidade<input data-campo="unidade" maxlength="16" value="${esc(l.unidade)}"></label><button class="ui-remove" data-remove="${l.uid}" title="Remover item" type="button">×</button><div class="ui-hint" data-info="${l.uid}"></div></div>`).join('');
 host.querySelectorAll('[data-campo]').forEach(input=>{input.addEventListener('input',()=>{const row=linhas.find(r=>r.uid===Number(input.closest('[data-uid]').dataset.uid));row[input.dataset.campo]=input.value;});if(input.dataset.campo==='codigo_barras'){input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();input.blur()}});input.addEventListener('blur',()=>consulta(input));}});
 host.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{if(linhas.length===1)return alert('A retirada precisa ter pelo menos um produto.');linhas=linhas.filter(x=>x.uid!==Number(b.dataset.remove));renderLinhas()});
}
async function consulta(input){const row=linhas.find(r=>r.uid===Number(input.closest('[data-uid]').dataset.uid));if(!row||!row.codigo_barras.trim())return;const codigo=row.codigo_barras.trim();const info=panel.querySelector(`[data-info="${row.uid}"]`);if(info)info.textContent='Consultando no GZ...';try{const p=await api(`${base}/produto/${encodeURIComponent(codigo)}`);if(row.codigo_barras.trim()!==codigo)return;if(!row.descricao.trim())row.descricao=p.descricao||'';if(!row.unidade||row.unidade==='UN')row.unidade=p.unidade||'UN';const item=panel.querySelector(`[data-uid="${row.uid}"]`);if(item){item.querySelector('[data-campo="descricao"]').value=row.descricao;item.querySelector('[data-campo="unidade"]').value=row.unidade;}if(info)info.textContent='Produto consultado.';}catch(e){if(info)info.textContent='Consulta indisponível: informe a descrição manualmente.';}}
function novo(){if(!edicao)linhas=[linha()];else linhas=edicao.itens.map(x=>linha(x));
 baseTela(`<div class="ui-card"><h3>${edicao?'Editar retirada #'+edicao.id:'Nova retirada de Uso Interno'}</h3><p>Uma retirada pode conter vários produtos. Os itens com código serão somados no relatório mensal.</p><form id="ui-form"><div class="ui-fields"><label>Setor de destino${escolhaSetor('ui-setor',edicao?.setor||'')}</label><label>Data<input id="ui-data" type="date" required value="${esc(edicao?.data?String(edicao.data).slice(0,10):hoje())}"></label><label>Nome de quem retirou<input id="ui-colaborador" maxlength="160" required value="${esc(edicao?.colaborador||'')}"></label></div>${setorFerramentas()}<h4>Itens da retirada</h4><div id="ui-linhas"></div><button type="button" class="ui-light" id="ui-add">＋ Adicionar outro produto</button><label class="ui-observacao">Observações (opcional)<textarea id="ui-obs" maxlength="1000" rows="2">${esc(edicao?.observacao||'')}</textarea></label><div class="ui-actions"><button type="submit" class="ui-primary" id="ui-save">${edicao?'Salvar alterações':'Registrar retirada'}</button><span id="ui-msg" role="status"></span></div></form></div>`);
 renderLinhas();ligarGerencia();elem('ui-add').onclick=()=>{linhas.push(linha());renderLinhas();const inputs=panel.querySelectorAll('[data-campo="codigo_barras"]');inputs[inputs.length-1]?.focus()};
 elem('ui-form').onsubmit=async e=>{e.preventDefault();if(bloqueado)return;const b={setor:elem('ui-setor').value.trim(),data:elem('ui-data').value,colaborador:elem('ui-colaborador').value.trim(),observacao:elem('ui-obs').value.trim(),itens:linhas.map(x=>({...x,quantidade:String(x.quantidade).replace(',','.')}))};
 if(!b.itens.length||b.itens.some(x=>!x.descricao.trim()||!Number.isFinite(Number(x.quantidade))||Number(x.quantidade)<=0))return alert('Revise a descrição e a quantidade dos produtos.');
 try{bloqueado=true;elem('ui-save').disabled=true;elem('ui-msg').textContent='Salvando...';await api(`${base}/retiradas${edicao?'/'+edicao.id:''}`,{method:edicao?'PUT':'POST',body:JSON.stringify(b)});edicao=null;tela='historico';await abrir();}catch(err){mostrarErro(err);elem('ui-save').disabled=false;elem('ui-msg').textContent='Não foi possível salvar.';}finally{bloqueado=false;}};
}
async function historico(){
 baseTela(`<div class="ui-card"><div class="ui-heading"><h3>Histórico de retiradas</h3><div class="ui-filter-row"><label>Competência <input type="month" id="ui-mes" value="${mes}"></label><label>Setor ${escolhaSetor('ui-filtro-setor',filtroSetor,true)}</label></div></div><div id="ui-lista">Carregando registros...</div></div>`);
 elem('ui-mes').onchange=e=>{mes=e.target.value;historico()};
 elem('ui-filtro-setor').onchange=e=>{filtroSetor=e.target.value;historico()};
 try{
  const dados=await api(`${base}/retiradas?mes=${encodeURIComponent(mes)}&setor=${encodeURIComponent(filtroSetor)}`);
  if(tela!=='historico')return;
  const box=elem('ui-lista');
  box.innerHTML=dados.length?dados.map(r=>{
   const itens=Array.isArray(r.itens)?r.itens:[];
   const cancelada=!!r.cancelada_em;
   const detalheId=`ui-detalhe-${r.id}`;
   return `<div class="ui-retirada ui-retirada-colapsavel">
    <div class="ui-retirada-resumo">
     <div class="ui-retirada-identificacao">
      <b>#${r.id} · ${esc(String(r.data).slice(0,10).split('-').reverse().join('/'))} · ${esc(r.setor)}</b>
      <div>${esc(r.colaborador)} · ${itens.length} item(ns)</div>
      ${cancelada?`<small class="ui-retirada-cancelada">Cancelada — ${esc(r.motivo_cancelamento||'Sem motivo informado')}</small>`:''}
     </div>
     <div class="ui-tools">
      <button type="button" class="ui-ver-itens" data-ver-itens="${r.id}" aria-expanded="false" aria-controls="${detalheId}">Ver itens (${itens.length}) <span aria-hidden="true">▾</span></button>
      ${cancelada?'<span class="ui-retirada-cancelada">Cancelada</span>':`<button data-editar="${r.id}">Editar</button><button data-cancelar="${r.id}">Cancelar</button>`}
     </div>
    </div>
    <div id="${detalheId}" class="ui-retirada-detalhes" hidden>
     <div class="ui-retirada-detalhes-titulo">Produtos desta retirada</div>
     ${itens.length?`<ol class="ui-retirada-itens">${itens.map(i=>`<li class="ui-retirada-item"><span class="ui-retirada-item-nome">${esc(i.descricao||'Produto sem descrição')}</span><span class="ui-retirada-item-quantidade">${fmt(i.quantidade)} ${esc(i.unidade||'UN')}</span>${i.codigo_barras?`<small>Código: ${esc(i.codigo_barras)}</small>`:''}</li>`).join('')}</ol>`:'<p>Nenhum item registrado.</p>'}
     ${r.observacao?`<p class="ui-retirada-observacao"><b>Observações:</b> ${esc(r.observacao)}</p>`:''}
    </div>
   </div>`;
  }).join(''):'<p>Nenhuma retirada para os filtros selecionados.</p>';
  box.querySelectorAll('[data-ver-itens]').forEach(b=>b.onclick=()=>{
   const detalhes=box.querySelector('#ui-detalhe-'+b.dataset.verItens);
   if(!detalhes)return;
   const abrir=detalhes.hidden;
   detalhes.hidden=!abrir;
   b.setAttribute('aria-expanded',String(abrir));
   b.innerHTML=abrir?'Ocultar itens <span aria-hidden="true">▴</span>':`Ver itens (${(dados.find(r=>r.id===Number(b.dataset.verItens))?.itens||[]).length}) <span aria-hidden="true">▾</span>`;
  });
  box.querySelectorAll('[data-editar]').forEach(b=>b.onclick=()=>{edicao=dados.find(x=>x.id===Number(b.dataset.editar));tela='novo';novo()});
  box.querySelectorAll('[data-cancelar]').forEach(b=>b.onclick=async()=>{
   const motivo=prompt('Justificativa do cancelamento (mín. 5 caracteres):');
   if(motivo===null)return;
   if(motivo.trim().length<5)return alert('Informe a justificativa.');
   if(!confirm('Cancelar esta retirada? Ela deixará de contar no fechamento mensal.'))return;
   try{await api(`${base}/retiradas/${b.dataset.cancelar}/cancelar`,{method:'POST',body:JSON.stringify({motivo})});historico()}catch(e){mostrarErro(e)}
  });
 }catch(e){if(elem('ui-lista'))elem('ui-lista').textContent=e.message;}
}
function csv(text,filename){const blob=new Blob(['\ufeff'+text],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1200)}
function escapeCSV(x){let v=String(x??'');if(/^[\s]*[=+@\-]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'}
async function fechamento(){baseTela(`<div class="ui-card"><div class="ui-heading"><h3>Fechamento mensal</h3><div class="ui-filter-row"><label>Competência <input type="month" id="ui-mes" value="${mes}"></label><label>Setor ${escolhaSetor('ui-filtro-setor',filtroSetor,true)}</label></div></div><div id="ui-fechamento">Carregando relatório...</div></div>`);elem('ui-mes').onchange=e=>{mes=e.target.value;fechamento()};elem('ui-filtro-setor').onchange=e=>{filtroSetor=e.target.value;fechamento()};try{const r=await api(`${base}/resumo?mes=${encodeURIComponent(mes)}&setor=${encodeURIComponent(filtroSetor)}`);if(tela!=='fechamento')return;const box=elem('ui-fechamento');box.innerHTML=`<div class="ui-status">Situação do mês: <strong>${esc(r.status)}</strong> · ${esc(filtroSetor||'Todos os setores')}</div><p>Os produtos com código são agrupados para baixa manual no GZ. Produtos sem código ficam separados. Nenhuma baixa automática é realizada.</p><h4>Produtos com código de barras (${r.com_codigo.length})</h4><div class="ui-scroll"><table class="ui-table"><thead><tr><th>Código</th><th>Descrição</th><th>Unidade</th><th>Quantidade total</th></tr></thead><tbody>${r.com_codigo.map(x=>`<tr><td>${esc(x.codigo_barras)}</td><td>${esc(x.descricao)}</td><td>${esc(x.unidade)}</td><td>${fmt(x.quantidade)}</td></tr>`).join('')||'<tr><td colspan="4">Nenhum item</td></tr>'}</tbody></table></div><h4>Itens sem código (${r.sem_codigo.length})</h4><div class="ui-scroll"><table class="ui-table"><thead><tr><th>Data</th><th>Setor</th><th>Descrição</th><th>Quantidade</th><th>Colaborador</th></tr></thead><tbody>${r.sem_codigo.map(x=>`<tr><td>${esc(String(x.data).slice(0,10))}</td><td>${esc(x.setor)}</td><td>${esc(x.descricao)}</td><td>${fmt(x.quantidade)} ${esc(x.unidade)}</td><td>${esc(x.colaborador)}</td></tr>`).join('')||'<tr><td colspan="5">Nenhum item</td></tr>'}</tbody></table></div><div class="ui-actions"><button id="ui-relatorio-pdf" class="ui-primary">⬇ Relatório por setor (PDF)</button><button id="ui-relatorio-csv" class="ui-light">⬇ Detalhado por setor (Excel/CSV)</button><button id="ui-exportar" class="ui-light">Exportar CSV para GZ</button><button id="ui-exportar-sem" class="ui-light">Exportar itens sem código</button>${!filtroSetor&&r.status==='ABERTO'?'<button data-status="CONFERIDO" class="ui-light">Marcar como conferido</button>':!filtroSetor&&r.status==='CONFERIDO'?'<button data-status="ABERTO" class="ui-light">Reabrir</button><button data-status="BAIXADO" class="ui-light">Confirmar baixa no GZ</button>':''}</div>`;
 const baixarRelatorio=async formato=>{
  if(typeof baixarAutenticado!=='function')return alert('Download indisponível. Recarregue a página.');
  const url=`${base}/relatorio-setores/${formato}?mes=${encodeURIComponent(mes)}&setor=${encodeURIComponent(filtroSetor)}`;
  const nome=`uso_interno_por_setor_${mes}_${formato==='pdf'?'relatorio.pdf':'detalhado.csv'}`;
  const botao=elem(formato==='pdf'?'ui-relatorio-pdf':'ui-relatorio-csv');
  try{botao.disabled=true;await baixarAutenticado(url,nome);}catch(e){mostrarErro(e);}finally{if(botao?.isConnected)botao.disabled=false;}
 };
 elem('ui-relatorio-pdf').onclick=()=>baixarRelatorio('pdf');
 elem('ui-relatorio-csv').onclick=()=>baixarRelatorio('csv');
 elem('ui-exportar').onclick=()=>csv([['Código de barras','Descrição','Unidade','Quantidade total'],...r.com_codigo.map(x=>[x.codigo_barras,x.descricao,x.unidade,x.quantidade])].map(a=>a.map(escapeCSV).join(';')).join('\r\n'),`uso_interno_baixa_${mes}_${filtroSetor?filtroSetor.replace(/[^a-z0-9]/gi,'_'):'geral'}.csv`);
 elem('ui-exportar-sem').onclick=()=>csv([['Retirada','Data','Setor','Colaborador','Descrição','Unidade','Quantidade'],...r.sem_codigo.map(x=>[x.retirada_id,String(x.data).slice(0,10),x.setor,x.colaborador,x.descricao,x.unidade,x.quantidade])].map(a=>a.map(escapeCSV).join(';')).join('\r\n'),`uso_interno_sem_codigo_${mes}_${filtroSetor?filtroSetor.replace(/[^a-z0-9]/gi,'_'):'geral'}.csv`);
 box.querySelectorAll('[data-status]').forEach(b=>b.onclick=async()=>{const status=b.dataset.status;const pergunta=status==='BAIXADO'?'Confirma que a baixa deste mês JÁ FOI REALIZADA no GZ? Essa ação bloqueará alterações.':'Confirma alterar a situação do fechamento?';if(!confirm(pergunta))return;try{await api(`${base}/competencias/${mes}/status`,{method:'POST',body:JSON.stringify({status})});fechamento()}catch(e){mostrarErro(e)}});
 }catch(e){if(elem('ui-fechamento'))elem('ui-fechamento').textContent=e.message;}}
async function abrir(){try{await carregarSetores();}catch(err){return mostrarErro(err);}if(tela==='historico')return historico();if(tela==='fechamento')return fechamento();return novo();}
window.renderUsoInterno=function(p,request,download){panel=p;api=request;baixarAutenticado=download;bloqueado=false;tela='novo';edicao=null;filtroSetor='';return abrir();};
})();
