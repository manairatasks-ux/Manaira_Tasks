/* Manaíra Board — Monitor de interrupções e quedas de vendas. Somente leitura. */
(function(){
'use strict';
const state={historico:7,recentes:2,tipo:'todas',pagina:1,busca:'',minimoMedia:2,frequencia:0.6,saldoMinimo:0,loading:false};
const escape=x=>String(x==null?'':x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=(x,casas=2)=>Number(x||0).toLocaleString('pt-BR',{minimumFractionDigits:0,maximumFractionDigits:casas});
const data=x=>x?String(x).slice(0,10).split('-').reverse().join('/'):'—';
const msg='A análise compara períodos completos de vendas diárias importadas. O saldo vem do último relatório de estoque e não confirma exposição na prateleira.';
const dicas={
  busca:'Digite parte do nome, código ou fornecedor. Deixe vazio para analisar todos os produtos.',
  historico:'É o período usado para descobrir como o produto costumava vender ANTES dos dias recentes. Exemplo: 30 dias. Um período maior reduz oscilações ocasionais, mas exige mais vendas diárias importadas.',
  recentes:'É o período mais novo que será comparado com o histórico anterior. Exemplo: 3 dias. Quanto maior, mais tempo o sistema leva para perceber uma parada.',
  tipo:'Interrupção: parou completamente de vender nos dias recentes. Queda: ainda vende, mas a média caiu pelo menos 65%. Ambos: mostra os dois casos.',
  media:'Exige que o produto vendesse no mínimo esta quantidade por dia, em média, no período anterior. Exemplo: 2 significa média de pelo menos 2 unidades ou kg por dia.',
  frequencia:'Exige que o produto tenha vendido em uma parte dos dias anteriores. Exemplo: 60% quer dizer que vendeu em pelo menos 6 de cada 10 dias.',
  saldo:'Mostra apenas produtos com saldo MAIOR que o valor informado, conforme o último PDF de estoque. Zero mostra qualquer estoque positivo; 10 mostra somente acima de 10 unidades ou kg.'
};
function ajuda(chave){return `<span class="miv-ajuda-wrap"><button type="button" class="miv-ajuda" aria-label="Explicar filtro" aria-expanded="false" title="O que significa este filtro?">?</button><span class="miv-ajuda-text" role="tooltip">${escape(dicas[chave])}</span></span>`;}
function estrutura(){return `<div class="miv-root"><div class="msv-note"><strong>Interrupções inesperadas:</strong> produtos que vendiam com frequência e passaram a não vender. <strong>Quedas acentuadas:</strong> continuam vendendo, mas com média pelo menos 65% menor. ${escape(msg)}</div>
 <div class="msv-filtros miv-filtros">
 <label><span class="miv-rotulo">Pesquisar produto, código ou fornecedor ${ajuda('busca')}</span><input id="mivBusca" maxlength="100" placeholder="Código, descrição ou fornecedor" value="${escape(state.busca)}"></label>
 <label><span class="miv-rotulo">Histórico anterior ${ajuda('historico')}</span><select id="mivHistorico"><option value="7">7 dias</option><option value="14">14 dias</option><option value="30">30 dias</option><option value="45">45 dias</option><option value="60">60 dias</option><option value="90">90 dias</option></select></label>
 <label><span class="miv-rotulo">Últimos dias ${ajuda('recentes')}</span><select id="mivRecentes"><option value="2">2 dias</option><option value="3">3 dias</option><option value="5">5 dias</option><option value="7">7 dias</option><option value="14">14 dias</option></select></label>
 <label><span class="miv-rotulo">Tipo de alerta ${ajuda('tipo')}</span><select id="mivTipo"><option value="todas">Ambos</option><option value="interrupcao">Interrupção total</option><option value="queda">Queda acentuada</option></select></label>
 <label><span class="miv-rotulo">Média anterior mínima / dia ${ajuda('media')}</span><input id="mivMedia" type="number" min="0.01" step="0.5" value="${state.minimoMedia}"></label>
 <label><span class="miv-rotulo">Frequência mínima ${ajuda('frequencia')}</span><select id="mivFrequencia"><option value="0.5">50% dos dias</option><option value="0.6">60% dos dias</option><option value="0.8">80% dos dias</option><option value="1">100% dos dias</option></select></label>
 <label><span class="miv-rotulo">Estoque mínimo ${ajuda('saldo')}</span><input id="mivSaldo" type="number" min="0" step="0.001" value="${state.saldoMinimo}"></label>
 <button id="mivAplicar" class="primary">Analisar</button><button id="mivAtualizar">↻ Atualizar</button></div>
 <div id="mivResumo" class="msv-resumo"></div><div id="mivResultado"></div>
 <div class="msv-futuro"><strong>Leitura do alerta:</strong> um produto pode parar de vender por falta de exposição, problema de preço, sazonalidade ou demanda. O módulo identifica mudanças no comportamento, mas não determina sozinho a causa. A próxima etapa poderá encaminhar casos à equipe operacional.</div></div>`;}
function ligar(){
 document.querySelectorAll('#msvInterrupcoes .miv-ajuda').forEach(botao=>{
   botao.addEventListener('click',e=>{
     e.preventDefault();e.stopPropagation();
     const abrir=botao.getAttribute('aria-expanded')!=='true';
     document.querySelectorAll('#msvInterrupcoes .miv-ajuda').forEach(b=>{b.setAttribute('aria-expanded','false');b.closest('.miv-ajuda-wrap').classList.remove('aberto');});
     botao.setAttribute('aria-expanded',String(abrir));botao.closest('.miv-ajuda-wrap').classList.toggle('aberto',abrir);
   });
 });
 ['Historico','Recentes','Tipo','Frequencia'].forEach(k=>{const el=document.getElementById('miv'+k);if(el)el.value=String(state[{Historico:'historico',Recentes:'recentes',Tipo:'tipo',Frequencia:'frequencia'}[k]])});
 const filtros=()=>{state.pagina=1;state.busca=document.getElementById('mivBusca').value.trim();state.historico=Number(document.getElementById('mivHistorico').value);state.recentes=Number(document.getElementById('mivRecentes').value);state.tipo=document.getElementById('mivTipo').value;state.minimoMedia=Number(document.getElementById('mivMedia').value)||2;state.frequencia=Number(document.getElementById('mivFrequencia').value);state.saldoMinimo=Number(document.getElementById('mivSaldo').value)||0;buscar();};
 document.getElementById('mivAplicar').onclick=filtros;
 document.getElementById('mivAtualizar').onclick=()=>{state.pagina=1;buscar();};
 document.getElementById('mivBusca').onkeydown=e=>{if(e.key==='Enter')filtros();};
}
async function detalhes(codigo,linha){
 const area=linha.querySelector('.miv-detalhe');
 if(area.dataset.carregado==='sim'){area.hidden=!area.hidden;return;}
 area.hidden=false;area.innerHTML='<span class="msv-muted">Carregando dias...</span>';
 try{
  const params=new URLSearchParams({codigo,historico:state.historico,recentes:state.recentes});
  const r=await api('/api/produtos-gz/monitor-interrupcoes/detalhe?'+params);
  const lista=r.linhas||[];
  const max=Math.max(1,...lista.map(x=>Number(x.quantidade)||0));
  area.innerHTML=`<strong>Vendas por dia — ${escape(codigo)}</strong><div class="miv-grafico">${lista.map(x=>`<div class="miv-coluna" title="${data(x.data)}: ${num(x.quantidade,3)}"><span>${num(x.quantidade,1)}</span><div class="miv-barra-espaco"><div class="miv-barra ${x.fase==='recente'?'recente':''}" style="height:${Math.max(0,Number(x.quantidade)/max*100)}%"></div></div><small>${data(x.data).slice(0,5)}</small></div>`).join('')}</div><p class="msv-muted">Barras escuras: histórico anterior. Barras claras: dias recentes. Zero é confirmado somente em datas importadas.</p>`;
  area.dataset.carregado='sim';
 }catch(e){area.innerHTML=`<span class="msv-error">${escape(e.message)}</span>`;}
}
async function buscar(){
 if(state.loading||!document.getElementById('mivResultado'))return;
 state.loading=true;const alvo=document.getElementById('mivResultado');alvo.innerHTML='<div class="msv-loading">Analisando comportamento de vendas no banco...</div>';
 try{
  const params=new URLSearchParams(Object.fromEntries(Object.entries(state).filter(([k])=>k!=='loading')));
  const r=await api('/api/produtos-gz/monitor-interrupcoes?'+params);
  const resumo=document.getElementById('mivResumo');
  resumo.innerHTML=`<div><small>Período anterior</small><strong>${r.janela.inicio?`${data(r.janela.inicio)} a ${data(new Date(Date.parse(r.janela.corte+'T12:00:00Z')-86400000).toISOString())}`:'Insuficiente'}</strong></div><div><small>Dias recentes analisados</small><strong>${r.janela.corte?`${data(r.janela.corte)} a ${data(r.janela.fim)}`:'Sem intervalo completo'}</strong></div><div><small>Produtos em alerta</small><strong>${num(r.total,0)}</strong></div><div><small>Posição de estoque</small><strong>${data(r.estoque?.data_saldo)}</strong></div>`;
  let html=`<p class="msv-advertencia">${escape(r.aviso||'')}</p>`;
  if(!r.itens?.length)html+='<div class="msv-empty">Nenhuma anomalia encontrada com esses critérios. Se o histórico estiver incompleto, importe os dias que faltam ou diminua os períodos selecionados.</div>';
  else html+=`<div class="msv-table-wrap"><table class="msv-table miv-tabela"><thead><tr><th>Produto</th><th>Situação</th><th>Média anterior/dia</th><th>Média recente/dia</th><th>Dias com venda</th><th>Estoque</th><th>Ação</th></tr></thead><tbody>${r.itens.map(x=>`<tr><td><b>${escape(x.codigo_produto)}</b><div>${escape(x.descricao)}</div><small class="msv-muted">${escape(x.fornecedor||'')}</small></td><td><span class="miv-status ${x.situacao==='interrupcao'?'critico':'queda'}">${x.situacao==='interrupcao'?'Interrupção':'Queda '+num(x.queda_percentual,1)+'%'}</span><div class="msv-muted">${x.situacao==='interrupcao'?(x.sem_venda_no_periodo?'pelo menos ':'')+num(x.dias_sem_venda,0)+' dia(s) sem venda':''}</div></td><td><strong>${num(x.media_anterior,3)}</strong></td><td><strong>${num(x.media_recente,3)}</strong></td><td>${num(x.dias_ativos,0)}/${r.janela.historico}</td><td>${num(x.saldo_estoque,3)} ${escape(x.unidade_estoque||'')}<small class="msv-muted" style="display:block">${x.data_estoque?'Saldo de '+data(x.data_estoque)+(x.origem_estoque==='PONTE_CSV'?' · CSV':' · PDF'):''}</small></td><td><button class="miv-ver" data-codigo="${escape(x.codigo_produto)}">Ver dias</button></td></tr><tr class="miv-linha-expandir"><td colspan="7"><div class="miv-detalhe" hidden></div></td></tr>`).join('')}</tbody></table></div>`;
  if(r.paginas>1)html+=`<div class="msv-pages"><button id="mivAnterior" ${state.pagina<=1?'disabled':''}>Anterior</button><span>Página ${r.pagina} de ${r.paginas}</span><button id="mivProximo" ${state.pagina>=r.paginas?'disabled':''}>Próxima</button></div>`;
  alvo.innerHTML=html;
  alvo.querySelectorAll('.miv-ver').forEach(btn=>btn.onclick=()=>detalhes(btn.dataset.codigo,btn.closest('tr').nextElementSibling));
  alvo.querySelector('#mivAnterior')?.addEventListener('click',()=>{state.pagina--;buscar();});
  alvo.querySelector('#mivProximo')?.addEventListener('click',()=>{state.pagina++;buscar();});
 }catch(e){alvo.innerHTML=`<div class="msv-error">Falha na análise: ${escape(e.message)}</div>`;}
 finally{state.loading=false;}
}
window.msvCarregarInterrupcoes=function(){
 const alvo=document.getElementById('msvInterrupcoes');if(!alvo)return;
 if(!alvo.querySelector('#mivResultado')){alvo.innerHTML=estrutura();ligar();}
 buscar();
};
})();
