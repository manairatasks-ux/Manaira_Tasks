/* Manaíra Board — Monitor sem vendas. Etapa 1: somente consulta. */
(function () {
  'use strict';
  const model = { pagina:1, busca:'', minimo:1, estoque:'positivo', saldoMinimo:0, carregando:false };
  const esc = x => String(x == null ? '' : x).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = x => x ? String(x).slice(0,10).split('-').reverse().join('/') : 'Não identificada no período';
  function template() {
    return `<div class="msv-root">
      <div class="msv-heading"><div><p class="msv-eyebrow">CONSULTA DE PRODUTOS · INTELIGÊNCIA DE VENDAS</p><h2>Monitor de produtos sem vendas</h2><p>Produtos sem movimentação de venda no período diário importado. Sem conexão adicional à API GZ.</p></div><span class="msv-phase">FASE 1 · SOMENTE LEITURA</span></div>
      <div class="msv-note"><strong>Como interpretar:</strong> a contagem considera somente dias consecutivos com importação concluída. Se o produto não vendeu em nenhum desses dias, o sistema informa “pelo menos X dias”. O saldo vem do último PDF de posição de estoque importado; não confirma a presença física na prateleira.</div>
      <div class="msv-filtros"><label>Buscar produto, código ou fornecedor<input id="msvBusca" placeholder="Código interno, EAN, descrição..." value="${esc(model.busca)}" maxlength="100"></label>
      <label>Tempo mínimo sem vender<select id="msvMinimo"><option value="1">1 dia</option><option value="3">3 dias</option><option value="7">7 dias</option><option value="15">15 dias</option><option value="30">30 dias</option></select></label>
      <label>Situação do estoque<select id="msvEstoque"><option value="positivo">Somente estoque positivo</option><option value="todos">Todos os saldos</option><option value="zerado">Saldo zerado</option><option value="negativo">Saldo negativo</option><option value="sem_dados">Sem posição importada</option></select></label>
      <label>Saldo mínimo (positivo)<input id="msvSaldoMinimo" type="number" step="0.001" min="0" value="0"></label>
      <button class="primary" id="msvFiltrar">Pesquisar</button><button id="msvAtualizar">↻ Atualizar</button></div>
      <div id="msvResumo" class="msv-resumo"></div><div id="msvLista"></div>
      <div class="msv-futuro"><strong>Preparado para as próximas etapas:</strong> confirmação da presença na prateleira ou depósito, verificações por colaboradores, responsáveis, prazos e histórico de ações. Essas funções ainda não estão ativas.</div>
    </div>`;
  }
  async function buscar() {
    if (model.carregando) return;
    const alvo = document.getElementById('msvLista');
    if (!alvo) return;
    model.carregando=true; alvo.innerHTML='<div class="msv-loading">Consultando vendas registradas...</div>';
    try {
      const url = '/api/produtos-gz/monitor-sem-vendas?' + new URLSearchParams({pagina:model.pagina,minimo:model.minimo,busca:model.busca,estoque:model.estoque,saldoMinimo:model.saldoMinimo});
      const dados=await api(url);
      const resumo=document.getElementById('msvResumo');
      if (resumo) resumo.innerHTML = dados.periodo ? `<div><small>Período diário confiável</small><strong>${fmt(dados.periodo.inicio)} a ${fmt(dados.periodo.fim)}</strong></div><div><small>Dias consecutivos analisados</small><strong>${dados.periodo.dias}</strong></div><div><small>Produtos no filtro</small><strong>${Number(dados.total).toLocaleString('pt-BR')}</strong></div><div><small>Situação do estoque</small><strong>${dados.estoque?fmt(dados.estoque.data_saldo):'Não importado'}</strong></div>` : '';
      const registros=dados.itens||[];
      let html = dados.aviso ? `<p class="msv-advertencia">${esc(dados.aviso)}</p>` : '';
      if (!registros.length) html += '<div class="msv-empty">Nenhum produto encontrado para os critérios e dias disponíveis. Verifique se existem arquivos diários importados.</div>';
      else html += `<div class="msv-table-wrap"><table class="msv-table"><thead><tr><th>Código</th><th>Produto</th><th>Fornecedor</th><th>Estoque</th><th>Dias sem venda</th><th>Última venda registrada no período</th></tr></thead><tbody>${registros.map(x => `<tr><td><b>${esc(x.codigo_produto)}</b></td><td>${esc(x.descricao)}</td><td>${esc(x.fornecedor||'—')}</td><td>${x.saldo_estoque==null?'<span class="msv-muted">Sem dados</span>':Number(x.saldo_estoque).toLocaleString('pt-BR',{minimumFractionDigits:0,maximumFractionDigits:3})+' '+esc(x.unidade_estoque||'')}</td><td><span class="msv-days">${x.sem_venda_no_periodo?'≥ ':''}${Number(x.dias_sem_venda)} dia(s)</span></td><td>${x.ultima_venda?fmt(x.ultima_venda):'<span class="msv-muted">Não houve venda no intervalo analisado</span>'}</td></tr>`).join('')}</tbody></table></div>`;
      if (dados.paginas > 1) html += `<div class="msv-pages"><button id="msvAnterior" ${model.pagina<=1?'disabled':''}>Anterior</button><span>Página ${dados.pagina} de ${dados.paginas}</span><button id="msvProximo" ${model.pagina>=dados.paginas?'disabled':''}>Próxima</button></div>`;
      alvo.innerHTML=html;
      document.getElementById('msvAnterior')?.addEventListener('click',()=>{model.pagina--;buscar();});
      document.getElementById('msvProximo')?.addEventListener('click',()=>{model.pagina++;buscar();});
    } catch(e) { alvo.innerHTML=`<div class="msv-error">Não foi possível carregar os produtos: ${esc(e.message)}</div>`; }
    finally { model.carregando=false; }
  }
  window.abrirMonitorSemVendas=function () {
    if (typeof exigirModulo==='function' && !exigirModulo('consulta_produtos','Consulta de Produtos')) return;
    setModule('produtos-gz'); setView('produtos-gz'); atualizarMenuProdutosGz('monitor');
    document.getElementById('setorTitulo').textContent='Monitor de produtos sem vendas';
    document.getElementById('setorDescricao').textContent='Identifique produtos sem vendas nos dias importados pelo GZ.';
    boardNavigate('#monitor-sem-vendas');
    const panel=document.getElementById('produtosGzPanel');
    panel.innerHTML=template();
    document.getElementById('msvMinimo').value=String(model.minimo);document.getElementById('msvEstoque').value=model.estoque;document.getElementById('msvSaldoMinimo').value=model.saldoMinimo;
    document.getElementById('msvFiltrar').onclick=()=>{model.pagina=1;model.busca=document.getElementById('msvBusca').value.trim();model.minimo=Number(document.getElementById('msvMinimo').value);model.estoque=document.getElementById('msvEstoque').value;model.saldoMinimo=Number(document.getElementById('msvSaldoMinimo').value)||0;buscar();};
    document.getElementById('msvBusca').onkeydown=e=>{if(e.key==='Enter')document.getElementById('msvFiltrar').click();};
    document.getElementById('msvAtualizar').onclick=()=>{model.pagina=1;buscar();};
    buscar();
  };
})();
