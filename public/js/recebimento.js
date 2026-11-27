/* Plataforma Manaíra V67: Recebimento → CPD */
(() => {
  let tab='notas',notaAtual=null, retornoFoco=null;
  const xmlFiltro={aba:'pendentes',mes:(()=>{const partes=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit'}).formatToParts(new Date());return partes.find(x=>x.type==='year').value+'-'+partes.find(x=>x.type==='month').value})(),pagina:1,busca:''};
  const painelFiltro={modo:'hoje',inicio:null,fim:null,busca:'',paginas:{recebidas:1,conferencia:1,cpd:1,pendencias:1,lancadas:1}};
  const el=()=>document.getElementById('recebimentoPanel');
  const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const moeda=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const data=v=>v?new Date(v).toLocaleString('pt-BR',{timeZone:'America/Fortaleza'}):'—';
  const hoje=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const aviso=(m,erro=false)=>{const x=document.getElementById('recAviso');if(x){x.textContent=m;x.style.color=erro?'#ad3030':'#176a4e'}};
  function fecharDetalhe(){
    const area=document.getElementById('recConferencia');
    if(area?.dataset?.unsaved==='1'&&!confirm('Existem dados de conferência não salvos. Deseja fechar e descartá-los?'))return;
    notaAtual=null;
    const modal=document.getElementById('recModal');
    if(modal)modal.remove();
    document.body.classList.remove('rec-modal-open');
    document.removeEventListener('keydown',teclaModal);
    if(retornoFoco?.isConnected)retornoFoco.focus();
    retornoFoco=null;
  }
  function teclaModal(ev){
    if(ev.key==='Escape'){ev.preventDefault();fecharDetalhe();return;}
    if(ev.key!=='Tab')return;
    const modal=document.getElementById('recModal');
    if(!modal)return;
    const focaveis=[...modal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]')].filter(x=>x.getClientRects().length);
    if(!focaveis.length)return;
    const primeiro=focaveis[0],ultimo=focaveis[focaveis.length-1];
    if(ev.shiftKey&&document.activeElement===primeiro){ev.preventDefault();ultimo.focus();}
    else if(!ev.shiftKey&&document.activeElement===ultimo){ev.preventDefault();primeiro.focus();}
  }
  function montarModal(){
    let modal=document.getElementById('recModal');
    if(!modal){
      modal=document.createElement('div');modal.id='recModal';modal.className='rec-modal-overlay';
      modal.innerHTML=`<section class="rec-modal" role="dialog" aria-modal="true" aria-labelledby="recModalTitulo"><div class="rec-modal-head"><strong id="recModalTitulo">Detalhes da nota fiscal</strong><button type="button" class="rec-modal-close" aria-label="Fechar detalhes">×</button></div><div class="rec-modal-content" id="recDetalhe"></div></section>`;
      document.body.appendChild(modal);
      modal.querySelector('.rec-modal-close').onclick=fecharDetalhe;
      // Clique fora não fecha: protege preenchimento de lotes e validades no celular.
      document.addEventListener('keydown',teclaModal);
      document.body.classList.add('rec-modal-open');
      modal.querySelector('.rec-modal-close').focus();
    }
    return modal.querySelector('#recDetalhe');
  }
  const campo=(label,name,type='text',value='',extra='')=>`<div><label>${label}</label><input name="${name}" type="${type}" value="${e(value)}" ${extra} required></div>`;
  window.addEventListener('hashchange',()=>{if(location.hash!=='#recebimento')fecharDetalhe()});
  window.abrirRecebimento=async()=>{
    if(!exigirModulo('recebimento_cpd','Recebimento e CPD'))return;
    setModule('recebimento');setView('recebimento');history.replaceState(null,'','#recebimento');
    await render();
  };
  async function render(){
    if(!el())return;
    el().innerHTML=`<div class="rec-top"><div><h2>Recebimento e CPD</h2><p class="rec-muted">Controle de notas físicas e recebidas por mensagem · V67.6</p></div><button class="rec-btn secondary" id="recRefresh">↻ Atualizar</button></div><nav class="rec-tabs"><button class="rec-btn ${tab==='notas'?'':'secondary'}" data-rec-tab="notas">Notas fiscais</button><button class="rec-btn ${tab==='nova'?'':'secondary'}" data-rec-tab="nova">+ Nova nota</button><button class="rec-btn ${tab==='xml'?'':'secondary'}" data-rec-tab="xml">📥 Notas disponíveis (XML)</button><button class="rec-btn ${tab==='caminhoes'?'':'secondary'}" data-rec-tab="caminhoes">Caminhões</button><button class="rec-btn ${tab==='cpd'?'':'secondary'}" data-rec-tab="cpd">CPD / PIN</button></nav><div id="recAviso" aria-live="polite"></div><div id="recBody"></div>`;
    document.querySelectorAll('[data-rec-tab]').forEach(b=>b.onclick=()=>{fecharDetalhe();tab=b.dataset.recTab;render()});
    document.getElementById('recRefresh').onclick=render;
    try{if(tab==='notas')await notas();if(tab==='nova')nova();if(tab==='xml')await xmlDisponiveis();if(tab==='caminhoes')await caminhoes();if(tab==='cpd')await cpd()}catch(err){aviso(err.message,true)}
  }
  // Arquivos fiscais exigem o mesmo Bearer token utilizado nas outras APIs.
  // Abrir a URL diretamente em outra aba perderia o header de autenticação.
  async function abrirDocumentoFiscal(chave,tipo,botao){
    if(!/^\d{44}$/.test(String(chave||''))||!['pdf','xml'].includes(tipo))return aviso('Chave da nota fiscal inválida.',true);
    if(botao.disabled)return;
    const pdf=tipo==='pdf';
    // Abre a aba durante o clique (antes do await) para evitar bloqueio de pop-ups.
    // Nunca inclui o token na URL do documento nem usa links públicos.
    let aba=null;
    if(pdf){
      aba=window.open('','_blank');
      if(aba){
        aba.opener=null;
        aba.document.title='Carregando DANFE...';
        aba.document.body.textContent='Preparando DANFE. Aguarde...';
      }
    }
    const rotulo=botao.textContent;
    botao.disabled=true;
    botao.textContent=pdf?'Abrindo DANFE...':'Baixando XML...';
    try{
      if(!state.token)throw new Error('Sua sessão expirou. Entre novamente na Manaíra Board.');
      const resposta=await fetch('/api/recebimento/xml-pendentes/'+chave+'/'+tipo,{
        headers:{Authorization:'Bearer '+state.token},
        cache:'no-store'
      });
      if(!resposta.ok){
        let erro='Não foi possível '+(pdf?'abrir a DANFE.':'baixar o XML.');
        try{const json=await resposta.json();erro=json.error||erro}catch(_){/* mantém mensagem padrão */}
        if(resposta.status===401)erro+=' Verifique sua sessão e entre novamente.';
        throw new Error(erro);
      }
      const arquivo=await resposta.blob();
      const url=URL.createObjectURL(arquivo);
      if(pdf){
        if(aba&&!aba.closed){
          aba.location.replace(url);
        }else{
          // Caso o navegador bloqueie a nova aba, baixa o PDF autenticado.
          const link=document.createElement('a');
          link.href=url;link.download='DANFE-'+chave+'.pdf';
          document.body.appendChild(link);link.click();link.remove();
          aviso('O navegador bloqueou a aba. A DANFE foi baixada como PDF.');
        }
        // O visualizador do navegador pode precisar do URL durante a impressão.
        // Mantém o objeto até fechar/recarregar a página principal.
        window.addEventListener('pagehide',()=>URL.revokeObjectURL(url),{once:true});
      }else{
        const link=document.createElement('a');
        link.href=url;link.download='NFe-'+chave+'.xml';
        document.body.appendChild(link);link.click();link.remove();
        window.setTimeout(()=>URL.revokeObjectURL(url),60000);
      }
    }catch(err){
      if(aba&&!aba.closed)aba.close();
      aviso(err.message||'Não foi possível obter o documento fiscal.',true);
    }finally{
      botao.disabled=false;
      botao.textContent=rotulo;
    }
  }
  async function xmlDisponiveis(){
    const area=document.getElementById('recBody');
    area.innerHTML=`<section class="rec-card"><div class="rec-top"><div><h3>Notas disponíveis na rede</h3><p class="rec-muted">Pendentes segundo o último inventário completo; notas com problemas ficam em Sob observação. Todas as notas permite consultar o histórico.</p></div><button class="rec-btn secondary" id="xmlAtualizar">Atualizar lista</button></div>
      <div class="xml-tabs" role="tablist" aria-label="Situação das notas fiscais"><button type="button" class="rec-btn secondary" data-xml-aba="pendentes">Pendentes</button><button type="button" class="rec-btn secondary" data-xml-aba="observacao">Sob observação</button><button type="button" class="rec-btn secondary" data-xml-aba="todas">Todas as notas</button></div>
      <div class="rec-grid"><div><label for="xmlBusca">Buscar fornecedor, nota ou chave</label><input class="rec-filter" id="xmlBusca" placeholder="Ex.: Coca-Cola" value="${e(xmlFiltro.busca)}"></div><div id="xmlMesBox" ${xmlFiltro.aba==='todas'?'':'hidden'}><label for="xmlMes">Mês de emissão</label><input class="rec-filter" id="xmlMes" type="month" value="${e(xmlFiltro.mes)}"></div><div id="xmlOrigemBox" ${xmlFiltro.aba==='pendentes'?'':'hidden'}><label>Origem dos documentos recebidos</label><select class="rec-filter" id="xmlOrigem"><option value="PAPEL">Papel</option><option value="MENSAGEM">Mensagem</option></select></div></div>
      <p id="xmlAcoes" ${xmlFiltro.aba==='pendentes'?'':'hidden'}><button class="rec-btn secondary" id="xmlTodos">Selecionar disponíveis</button> <button class="rec-btn" id="xmlConfirmar">Confirmar recebimento físico das selecionadas</button></p>
      <p class="rec-muted" id="xmlInfo" role="status">Carregando notas...</p>
      <div class="rec-table-wrap"><table class="rec-table"><thead><tr><th></th><th>Fornecedor</th><th>NF / Série</th><th>Emissão</th><th>Valor</th><th>DANFE / XML</th><th>Situação</th></tr></thead><tbody id="xmlLinhas"></tbody></table></div>
      <div class="xml-pagination"><button type="button" class="rec-btn secondary" id="xmlAnterior">Anterior</button><span id="xmlPaginaTexto"></span><button type="button" class="rec-btn secondary" id="xmlProximo">Próxima</button></div></section>`;
    const atualizarAbas=()=>{
      document.querySelectorAll('[data-xml-aba]').forEach(btn=>{const ativa=btn.dataset.xmlAba===xmlFiltro.aba;btn.classList.toggle('secondary',!ativa);btn.setAttribute('aria-selected',String(ativa))});
      document.getElementById('xmlMesBox').hidden=xmlFiltro.aba!=='todas';
      document.getElementById('xmlOrigemBox').hidden=xmlFiltro.aba!=='pendentes';
      document.getElementById('xmlAcoes').hidden=xmlFiltro.aba!=='pendentes';
    };
    const carregar=async()=>{
      const qs=new URLSearchParams({aba:xmlFiltro.aba,busca:xmlFiltro.busca,pagina:String(xmlFiltro.pagina)});
      if(xmlFiltro.aba==='todas')qs.set('mes',xmlFiltro.mes);
      const resultado=await api('/api/recebimento/xml-pendentes/consulta?'+qs.toString());
      xmlFiltro.pagina=resultado.pagina;
      const dados=resultado.itens;
      const tr=document.getElementById('xmlLinhas');
      tr.innerHTML=dados.map(n=>`<tr><td>${xmlFiltro.aba==='pendentes'?`<input type="checkbox" class="xmlEscolha" value="${e(n.chave)}" ${n.recebido_nota_id||!n.autorizada||n.tratamento_especial?'disabled':''} aria-label="Selecionar nota ${e(n.numero)}">`:''}</td><td>${e(n.fornecedor)}<small class="rec-muted" style="display:block">${e(n.cnpj_fornecedor)}</small></td><td>${e(n.numero)} / ${e(n.serie)}<small class="rec-muted" style="display:block">${e(n.chave)}</small></td><td>${e(n.emissao_texto?String(n.emissao_texto).slice(0,10).split('-').reverse().join('/'):'—')}</td><td>${moeda(n.valor)}</td><td>${n.tem_danfe?`<button type="button" class="rec-btn secondary xmlAbrirPdf" data-chave="${e(n.chave)}">Visualizar DANFE</button> <button type="button" class="rec-btn secondary xmlBaixarXml" data-chave="${e(n.chave)}">Baixar XML</button>`:'<span class="rec-muted">XML integral indisponível</span>'}</td><td>${n.motivo_observacao?`<strong>${e(n.motivo_observacao)}</strong>`:n.lancamento_origem==='AUTOMATICO'?'Classificada automaticamente no Board (não confirma GZ)':n.lancamento_origem==='MANUAL'||n.status_recebimento==='LANCADA'?'Lançada no Board':n.presente_principal&&n.presente_adicional?'Presente nas duas pastas':n.presente_principal?'Presente na pasta principal':n.presente_adicional?'Presente na pasta adicional':n.ausente_desde?'Ausente desde '+data(n.ausente_desde):'Sem presença confirmada no inventário'}</td></tr>`).join('')||'<tr><td colspan="7">Nenhuma nota encontrada para este filtro.</td></tr>';
      tr.querySelectorAll('.xmlAbrirPdf').forEach(btn=>btn.onclick=()=>abrirDocumentoFiscal(btn.dataset.chave,'pdf',btn));
      tr.querySelectorAll('.xmlBaixarXml').forEach(btn=>btn.onclick=()=>abrirDocumentoFiscal(btn.dataset.chave,'xml',btn));
      document.getElementById('xmlInfo').textContent=`${resultado.total} nota(s) nesta categoria. Exibindo ${dados.length} nesta página.`;
      document.getElementById('xmlPaginaTexto').textContent=`Página ${resultado.pagina} de ${resultado.paginas}`;
      document.getElementById('xmlAnterior').disabled=resultado.pagina<=1;
      document.getElementById('xmlProximo').disabled=resultado.pagina>=resultado.paginas;

    };
    document.querySelectorAll('[data-xml-aba]').forEach(btn=>btn.onclick=()=>{xmlFiltro.aba=btn.dataset.xmlAba;xmlFiltro.pagina=1;atualizarAbas();carregar().catch(err=>aviso(err.message,true))});
    document.getElementById('xmlMes').onchange=ev=>{xmlFiltro.mes=ev.target.value;xmlFiltro.pagina=1;carregar().catch(err=>aviso(err.message,true))};
    document.getElementById('xmlAnterior').onclick=()=>{xmlFiltro.pagina=Math.max(1,xmlFiltro.pagina-1);carregar().catch(err=>aviso(err.message,true))};
    document.getElementById('xmlProximo').onclick=()=>{xmlFiltro.pagina++;carregar().catch(err=>aviso(err.message,true))};
    document.getElementById('xmlAtualizar').onclick=()=>carregar().catch(err=>aviso(err.message,true));
    document.getElementById('xmlBusca').onchange=ev=>{xmlFiltro.busca=ev.target.value.trim();xmlFiltro.pagina=1;carregar().catch(err=>aviso(err.message,true))};
    document.getElementById('xmlBusca').onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();ev.target.blur()}};
    atualizarAbas();
    document.getElementById('xmlTodos').onclick=()=>document.querySelectorAll('.xmlEscolha:not(:disabled)').forEach(x=>x.checked=true);
    document.getElementById('xmlConfirmar').onclick=async()=>{
      const chaves=[...document.querySelectorAll('.xmlEscolha:checked')].map(x=>x.value);
      if(!chaves.length)return aviso('Selecione ao menos uma nota.',true);
      if(!confirm(`Você CONFERIU a chegada física destas ${chaves.length} notas fiscais? Este registro será associado ao seu usuário.`))return;
      try{const r=await api('/api/recebimento/xml-pendentes/receber',{method:'POST',body:JSON.stringify({chaves,origem:document.getElementById('xmlOrigem').value})});
        await carregar();aviso(`${r.registradas} nota(s) registradas. ${r.resultados.filter(x=>x.status!=='recebida').length} exigem conferência.`);
      }catch(err){aviso(err.message,true)}
    };
    await carregar();
  }

  // V74.41: dados técnicos fora do fluxo operacional. Esta área só é montada
  // após validação do perfil administrativo pelo endpoint de CPD/PIN.
  async function carregarDiagnosticoXml(){
    const area=document.getElementById('recDiagnosticoConteudo');
    if(!area)return;
    area.innerHTML='<p class="rec-muted" role="status">Consultando sincronização e inventários...</p>';
    try{
      const [resumo,historico]=await Promise.all([
        api('/api/recebimento/xml-sync/resumo'),
        api('/api/recebimento/xml-sync/historico?limite=20')
      ]);
      if(!area.isConnected)return;
      const ultima=resumo.ultima_sincronizacao?data(resumo.ultima_sincronizacao):'Nenhuma sincronização registrada';
      const completo=resumo.ultimo_inventario;
      const parcial=resumo.ultimo_parcial;
      const fontes=Array.isArray(parcial?.detalhes?.fontes)?parcial.detalhes.fontes:[];
      const registros=Array.isArray(historico)?historico:[];
      area.innerHTML=`<p class="rec-muted"><strong>Último XML sincronizado:</strong> ${e(ultima)} · ${Number(resumo.total)||0} NF-e única(s) no banco · ${Number(resumo.com_xml_integral)||0} com XML integral · ${Number(resumo.ausencia_monitorada)||0} sob observação · ${Number(resumo.lancadas_automaticamente)||0} classificada(s) automaticamente no Board.</p>
        <div class="rec-inventory-monitor">
          <div><strong>Inventário completo:</strong> ${completo?e(data(completo.criado_em)):'ainda não recebido'} (verificação das duas pastas)</div>
          <div><strong>Relatório parcial:</strong> ${parcial?e(data(parcial.gerado_em)):'ainda não recebido'} (acompanhamento, sem lançamento)</div>
          ${parcial?`<div>Último parcial: ${Number(parcial.examinados)||0} examinados · ${Number(parcial.sincronizadas)||0} sincronizados · ${fontes.map(f=>e(f.id)+': '+e(f.estado)).join(' / ')}</div>`:''}
          <div>Janela máxima entre inventários completos: ${Number(resumo.janela_maxima_minutos)||150} minutos. Se ultrapassada, a contagem de ausência é reiniciada por segurança.</div>
        </div>
        <h4>Histórico das verificações das pastas</h4>
        ${registros.length?`<div class="rec-table-wrap"><table class="rec-table"><thead><tr><th>Verificação</th><th>Data/hora</th><th>Resultado</th></tr></thead><tbody>${registros.map(h=>`<tr><td>${e(h.tipo)}</td><td>${e(data(h.data))}</td><td>${h.tipo==='COMPLETO'?`Duas pastas confirmadas: ${Number(h.notas_principal)||0} + ${Number(h.notas_adicional)||0} chaves · ${Number(h.lancadas_automaticamente)||0} classificações automáticas`:`${Number(h.examinados)||0} examinados · ${Number(h.sincronizadas)||0} sincronizados · ${(Array.isArray(h.detalhes?.fontes)?h.detalhes.fontes:[]).map(f=>e(f.id)+': '+e(f.estado)).join(' / ')}`}</td></tr>`).join('')}</tbody></table></div>`:'<p class="rec-muted">Nenhum inventário ou relatório parcial registrado.</p>'}
        <p class="rec-muted xml-safety">A presença em pasta corresponde ao último inventário completo aceito. A classificação de lançamento no Board não comprova lançamento fiscal no GZ.</p>`;
    }catch(err){if(area.isConnected)area.innerHTML=`<p class="rec-notice" role="alert">Não foi possível consultar o diagnóstico: ${e(err.message)}</p>`;}
  }

  async function notas(){
    const hojeLocal=hoje();
    if(painelFiltro.modo==='hoje'){painelFiltro.inicio=hojeLocal;painelFiltro.fim=hojeLocal;}
    if(!painelFiltro.inicio){painelFiltro.inicio=hojeLocal;painelFiltro.fim=hojeLocal;}
    const qs=new URLSearchParams({inicio:painelFiltro.inicio,fim:painelFiltro.fim,busca:painelFiltro.busca});
    Object.entries(painelFiltro.paginas).forEach(([chave,pagina])=>qs.set('pagina_'+chave,String(pagina)));
    const area=document.getElementById('recBody');if(area&&!area.querySelector('.rec-board'))area.innerHTML='<div class="rec-card" role="status" aria-live="polite">Carregando quadro de notas...</div>';
    const painel=await api('/api/recebimento/notas/painel?'+qs.toString());
    const definicoes=[
      {id:'recebidas',titulo:'1. Recebidas',sub:'Aguardando conferência física',classe:'rec-stage-recebidas'},
      {id:'conferencia',titulo:'2. Em conferência',sub:'Itens, quantidades, lotes e validades',classe:'rec-stage-conferencia'},
      {id:'cpd',titulo:'3. No CPD',sub:'Recebidas pela Cibele · aguardando lançamento',classe:'rec-stage-cpd'},
      {id:'pendencias',titulo:'4. Pendências',sub:'Produtos para cadastrar ou divergências',classe:'rec-stage-pendencias'},
      {id:'lancadas',titulo:'5. Lançadas',sub:'Notas finalizadas pelo CPD',classe:'rec-stage-lancadas'}
    ];
    const rotuloStatus={NAO_RECEBIDA_CPD:'Recebida no mercado',RECEBIDA_CPD:'No CPD',PRODUTOS_CADASTRAR:'Cadastro de produtos',DIVERGENCIA:'Divergência',LANCADA:'Lançada'};
    const total=definicoes.reduce((s,g)=>s+(painel.grupos[g.id]?.total||0),0);
    const cardNota=n=>`<article class="rec-board-note"><div class="rec-board-note-top"><strong>${e(n.fornecedor)}</strong><span class="rec-board-note-num">NF ${e(n.numero)}</span></div><div class="rec-board-note-value">${moeda(n.valor)}</div><div class="rec-board-note-meta"><span>📅 ${data(n.recebido_em)}</span><span>${n.origem==='PAPEL'?'📄 Papel':'📱 Mensagem'}</span></div><div class="rec-board-note-status"><span class="rec-status ${e(n.status)}">${e(n.conferencia_status==='AGUARDANDO_SUPERVISOR'?'Aguardando supervisor':n.conferencia_status==='EM_ANDAMENTO'?'Conferência em andamento':n.conferencia_status==='LIBERADA'&&n.status==='NAO_RECEBIDA_CPD'?'Conferência liberada':n.status==='LANCADA'&&n.lancamento_origem==='AUTOMATICO'?'Lançada automaticamente':n.status==='LANCADA'?'Lançada manualmente':rotuloStatus[n.status]||n.status)}</span></div>${n.conferente_nome?`<span class="rec-muted" style="font-size:11px">Conferente: ${e(n.conferente_nome)}</span>`:''}<button type="button" class="rec-btn secondary rec-board-open" data-nota="${Number(n.id)}">Abrir nota</button></article>`;
    document.getElementById('recBody').innerHTML=`
      <section class="rec-card rec-board-filters" aria-label="Filtros das notas fiscais">
        <div class="rec-top"><div><h3>Quadro de notas fiscais</h3><p class="rec-muted">${total} nota(s) no período selecionado · cada coluna mostra até ${painel.limite} notas por página.</p></div></div>
        <div class="rec-board-filter-line">
          <div><label for="recPeriodoModo">Visualização</label><select id="recPeriodoModo" class="rec-filter"><option value="hoje" ${painelFiltro.modo==='hoje'?'selected':''}>Hoje</option><option value="periodo" ${painelFiltro.modo==='periodo'?'selected':''}>Selecionar período</option></select></div>
          <div><label for="recDataInicio">De</label><input id="recDataInicio" type="date" class="rec-filter" value="${e(painelFiltro.inicio)}" ${painelFiltro.modo==='hoje'?'disabled':''}></div>
          <div><label for="recDataFim">Até</label><input id="recDataFim" type="date" class="rec-filter" value="${e(painelFiltro.fim)}" ${painelFiltro.modo==='hoje'?'disabled':''}></div>
          <div class="rec-board-search"><label for="recBusca">Fornecedor, código ou nota</label><input id="recBusca" class="rec-filter" placeholder="Pesquisar..." value="${e(painelFiltro.busca)}"></div>
          <button type="button" class="rec-btn" id="recAplicarFiltro">Aplicar filtros</button>
        </div>
      </section>
      <div class="rec-board" aria-label="Notas agrupadas por etapa">${definicoes.map(grupo=>{
        const d=painel.grupos[grupo.id]||{total:0,pagina:1,paginas:1,itens:[]};
        painelFiltro.paginas[grupo.id]=d.pagina;
        return `<section class="rec-board-col ${grupo.classe}" aria-labelledby="rec-title-${grupo.id}">
          <div class="rec-board-col-head"><h3 id="rec-title-${grupo.id}">${grupo.titulo} <span class="rec-board-count">${d.total}</span></h3><p>${grupo.sub}</p></div>
          <div class="rec-board-items">${d.itens.length?d.itens.map(cardNota).join(''):'<div class="rec-board-empty">Nenhuma nota neste grupo para o período selecionado.</div>'}</div>
          <div class="rec-board-pager"><button class="rec-btn secondary" data-rec-page="${grupo.id}" data-rec-delta="-1" ${d.pagina<=1?'disabled':''} aria-label="Página anterior em ${grupo.titulo}">Anterior</button><span>${d.pagina} / ${d.paginas}</span><button class="rec-btn secondary" data-rec-page="${grupo.id}" data-rec-delta="1" ${d.pagina>=d.paginas?'disabled':''} aria-label="Próxima página em ${grupo.titulo}">Próxima</button></div>
        </section>`;
      }).join('')}</div>`;
    const resetPaginas=()=>{Object.keys(painelFiltro.paginas).forEach(k=>painelFiltro.paginas[k]=1)};
    const filtrar=async()=>{
      const modo=document.getElementById('recPeriodoModo').value;
      const inicio=document.getElementById('recDataInicio').value;
      const fim=document.getElementById('recDataFim').value;
      if(modo==='periodo'&&(!inicio||!fim||inicio>fim)){aviso('Escolha um período válido: data inicial igual ou anterior à final.',true);return;}
      painelFiltro.modo=modo;
      painelFiltro.inicio=modo==='hoje'?hoje():inicio;
      painelFiltro.fim=modo==='hoje'?hoje():fim;
      painelFiltro.busca=document.getElementById('recBusca').value.trim();
      resetPaginas();
      try{await notas();aviso('Listagem atualizada.')}catch(err){aviso(err.message,true)}
    };
    document.getElementById('recPeriodoModo').onchange=ev=>{
      const personalizado=ev.target.value==='periodo';
      document.getElementById('recDataInicio').disabled=!personalizado;
      document.getElementById('recDataFim').disabled=!personalizado;
      if(!personalizado){document.getElementById('recDataInicio').value=hoje();document.getElementById('recDataFim').value=hoje();}
    };
    document.getElementById('recAplicarFiltro').onclick=filtrar;
    document.getElementById('recBusca').onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();filtrar()}};
    document.querySelectorAll('[data-rec-page]').forEach(btn=>btn.onclick=async()=>{
      const grupo=btn.dataset.recPage;
      painelFiltro.paginas[grupo]=Math.max(1,painelFiltro.paginas[grupo]+Number(btn.dataset.recDelta));
      try{await notas()}catch(err){aviso(err.message,true)}
    });
    const itens=Object.values(painel.grupos).flatMap(g=>g.itens);
    document.querySelectorAll('.rec-board-open[data-nota]').forEach(btn=>btn.onclick=async()=>{
      const n=itens.find(x=>String(x.id)===btn.dataset.nota);
      if(!n){aviso('Nota não encontrada. Atualize a listagem.',true);return;}
      retornoFoco=btn;btn.disabled=true;const antes=btn.textContent;btn.textContent='Abrindo...';
      try{await detalhe(n)}catch(err){console.error('Falha ao abrir nota:',err);aviso('Não foi possível abrir a nota: '+err.message,true)}finally{btn.disabled=false;btn.textContent=antes}
    });
    if(notaAtual){const n=itens.find(x=>String(x.id)===String(notaAtual));if(n)await detalhe(n);else fecharDetalhe()}
  }
  // V74.43: paginação da conferência e atualização local após salvar, sem reconstruir toda a nota.
  async function carregarConferencia(notaId){
    const area=document.getElementById('recConferencia');if(!area)return;
    let d;try{d=await api(`/api/recebimento/notas/${notaId}/conferencia`)}catch(err){area.textContent='Erro ao consultar conferência: '+err.message;return}
    const botaoDanfe=d.chave_xml?`<button type="button" class="rec-btn secondary rec-conf-danfe">Visualizar DANFE</button>`:'';
    const vincularDanfe=()=>{const b=area.querySelector('.rec-conf-danfe');if(b)b.onclick=()=>abrirDocumentoFiscal(d.chave_xml,'pdf',b)};
    if(!d.conferencia){
      area.innerHTML=`<h4>Conferência de mercadorias</h4>${botaoDanfe}<p class="rec-conf-muted">Os produtos são carregados do XML integral. A conferência não realiza lançamento no GZ.</p>${d.possui_xml&&d.nota_status==='NAO_RECEBIDA_CPD'?'<button class="rec-btn" id="recIniciarConf">Iniciar conferência dos produtos</button>':'<p class="rec-notice">Nota finalizada ou sem XML integral. Solicite regularização.</p>'}`;
      vincularDanfe();const btn=area.querySelector('#recIniciarConf');if(btn)btn.onclick=async()=>{try{btn.disabled=true;await api(`/api/recebimento/notas/${notaId}/conferencia/iniciar`,{method:'POST',body:'{}'});await carregarConferencia(notaId)}catch(err){alert(err.message);btn.disabled=false}};return;
    }
    const cf=d.conferencia, itens=cf.itens||[], tamanho=6;
    let pagina=0,alterado=false;
    const editavel=cf.status==='EM_ANDAMENTO'&&(Number(cf.responsavel_id)===Number(d.usuario_id)||d.administrador);
    const qtd=v=>Number(v||0).toLocaleString('pt-BR',{maximumFractionDigits:4});
    const paginaTotal=()=>Math.max(1,Math.ceil(itens.length/tamanho));
    const completo=()=>itens.filter(i=>i.conferido).length;
    const escapeCampo=v=>e(String(v??''));
    const loteLinha=(l={})=>`<div class="rec-conf-lote"><input class="conf-lote" aria-label="Lote" maxlength="90" value="${escapeCampo(l.lote)}" placeholder="Lote (opcional)" ${editavel?'':'disabled'}><input type="date" aria-label="Validade" class="conf-validade" value="${escapeCampo(l.validade)}" ${editavel?'':'disabled'}><input type="number" aria-label="Quantidade recebida" class="conf-quantidade" min="0.0001" step="0.0001" value="${escapeCampo(l.quantidade)}" placeholder="Qtd." ${editavel?'':'disabled'}>${editavel?'<button type="button" class="rec-btn secondary conf-remover-lote" title="Remover validade">×</button>':''}</div>`;
    const statusItem=i=>i.conferido?'<span class="rec-conf-done">✓ Salvo</span>':'<span class="rec-conf-pending">Não conferido</span>';
    const renderItem=item=>{
      const total=(item.lotes||[]).reduce((v,l)=>v+Number(l.quantidade||0),0);
      return `<section class="rec-conf-item" data-item="${Number(item.id)}"><header class="rec-conf-item-head"><strong>${item.numero_item}. ${e(item.descricao)}</strong>${statusItem(item)}</header><div class="rec-conf-side-by-side"><div class="rec-conf-xml"><div class="rec-conf-col-title">NA NOTA FISCAL</div><div class="rec-conf-nf-qty">${qtd(item.quantidade_nf)} <small>${e(item.unidade)}</small></div><div class="rec-conf-ref">Código: ${e(item.codigo||'—')}</div><div class="rec-conf-ref">EAN: ${e(item.ean||'—')}</div></div><div class="rec-conf-physical"><div class="rec-conf-col-title">CONFERÊNCIA FÍSICA</div><div class="rec-conf-received">Recebido: <b>${qtd(total)} ${e(item.unidade)}</b></div><div class="rec-conf-lotes-header"><span>Lote</span><span>Validade</span><span>Quantidade</span><span></span></div><div class="conf-lotes">${(item.lotes||[]).map(loteLinha).join('')}</div>${editavel?'<button type="button" class="rec-btn secondary conf-add-lote">+ Outra validade</button>':''}</div></div><div class="rec-conf-bottom"><label>Ocorrência<select class="conf-ocorrencia" ${editavel?'':'disabled'}>${[['NENHUMA','Sem divergência'],['FALTA','Falta'],['EXCESSO','Excesso'],['AVARIA','Avaria'],['VALIDADE_CURTA','Validade curta/vencida'],['OUTRA','Outra']].map(([v,t])=>`<option value="${v}" ${item.ocorrencia===v?'selected':''}>${t}</option>`).join('')}</select></label><label>Observação<input class="conf-observacao" maxlength="1000" value="${escapeCampo(item.observacao)}" placeholder="Motivo, quando necessário" ${editavel?'':'disabled'}></label><label class="rec-conf-check"><input class="conf-conferido" type="checkbox" ${item.conferido?'checked':''} ${editavel?'':'disabled'}> Conferido</label>${editavel?'<button type="button" class="rec-btn conf-salvar">Salvar item</button>':''}</div><p class="rec-conf-feedback" role="status" aria-live="polite"></p></section>`;
    };
    area.innerHTML=`<div class="rec-conf-toolbar"><div><h4>Conferência física · itens da NF-e</h4><p class="rec-conf-muted">Responsável: ${e(cf.responsavel_nome)} · ${e(cf.status==='EM_ANDAMENTO'?'Em andamento':cf.status==='AGUARDANDO_SUPERVISOR'?'Aguardando supervisor':'Liberada')}</p></div>${botaoDanfe}</div><div class="rec-conf-progress"><span id="recConfProgress">${completo()} de ${itens.length} itens conferidos</span><span>Exibição de 6 itens por página</span></div><div class="rec-conf-pager"><button type="button" class="rec-btn secondary" id="recConfAnterior">Anterior</button><span id="recConfPagina"></span><button type="button" class="rec-btn secondary" id="recConfProximo">Próxima</button></div><div id="recConfItens"></div><div class="rec-conf-actions">${editavel?'<button class="rec-btn" id="recConcluirConf" disabled>Concluir conferência</button>':''}${cf.status==='AGUARDANDO_SUPERVISOR'&&d.administrador?'<button class="rec-btn" id="recAprovarConf">Aprovar divergências e liberar ao CPD</button>':''}</div>${cf.status==='AGUARDANDO_SUPERVISOR'?'<p class="rec-notice">Divergências dependem da aprovação de um administrador.</p>':''}${cf.status==='LIBERADA'?'<p class="rec-notice">Liberada ao CPD. Não confirma lançamento fiscal ou estoque no GZ.</p>':''}`;
    vincularDanfe();
    const atualizarProgresso=()=>{const label=area.querySelector('#recConfProgress'),concluir=area.querySelector('#recConcluirConf');if(label)label.textContent=`${completo()} de ${itens.length} itens conferidos`;if(concluir)concluir.disabled=completo()!==itens.length||alterado};
    const desenharPagina=()=>{
      const lista=area.querySelector('#recConfItens');if(!lista)return;
      lista.innerHTML=itens.slice(pagina*tamanho,(pagina+1)*tamanho).map(renderItem).join('');
      area.querySelector('#recConfPagina').textContent=`Página ${pagina+1} de ${paginaTotal()}`;
      area.querySelector('#recConfAnterior').disabled=pagina===0;
      area.querySelector('#recConfProximo').disabled=pagina>=paginaTotal()-1;
      alterado=false;area.dataset.unsaved='0';atualizarProgresso();
    };
    const sujo=()=>{alterado=true;area.dataset.unsaved='1';atualizarProgresso()};
    const navegar=delta=>{if(alterado&&!confirm('Existem dados não salvos nesta página. Deseja descartá-los?'))return;pagina=Math.max(0,Math.min(paginaTotal()-1,pagina+delta));desenharPagina()};
    area.querySelector('#recConfAnterior').onclick=()=>navegar(-1);
    area.querySelector('#recConfProximo').onclick=()=>navegar(1);
    const lista=area.querySelector('#recConfItens');
    lista.addEventListener('input',ev=>{if(ev.target.matches('input,select,textarea'))sujo()});
    lista.addEventListener('change',ev=>{if(ev.target.matches('input,select,textarea'))sujo()});
    lista.addEventListener('click',async ev=>{
      const sec=ev.target.closest('.rec-conf-item');if(!sec||!editavel)return;
      const lotes=sec.querySelector('.conf-lotes');
      if(ev.target.closest('.conf-add-lote')){lotes.insertAdjacentHTML('beforeend',loteLinha());sujo();return}
      if(ev.target.closest('.conf-remover-lote')){ev.target.closest('.rec-conf-lote').remove();sujo();return}
      const btn=ev.target.closest('.conf-salvar');if(!btn)return;
      const linhas=[...sec.querySelectorAll('.rec-conf-lote')].map(row=>({lote:row.querySelector('.conf-lote').value,validade:row.querySelector('.conf-validade').value,quantidade:row.querySelector('.conf-quantidade').value}));
      if(linhas.some(l=>!l.validade||!Number.isFinite(Number(l.quantidade))||Number(l.quantidade)<=0)){alert('Preencha validade e quantidade positiva em todas as linhas.');return}
      const body={lotes:linhas,ocorrencia:sec.querySelector('.conf-ocorrencia').value,observacao:sec.querySelector('.conf-observacao').value,conferido:sec.querySelector('.conf-conferido').checked};
      const feedback=sec.querySelector('.rec-conf-feedback');
      try{
        btn.disabled=true;btn.textContent='Salvando...';
        await api(`/api/recebimento/notas/${notaId}/conferencia/itens/${sec.dataset.item}`,{method:'PUT',body:JSON.stringify(body)});
        const item=itens.find(i=>String(i.id)===sec.dataset.item);
        if(item){Object.assign(item,body);item.lotes=linhas.map(l=>({...l,quantidade:Number(l.quantidade)}));}
        sec.querySelector('.rec-conf-item-head span').outerHTML=statusItem(item);
        sec.querySelector('.rec-conf-received b').textContent=`${qtd(linhas.reduce((v,l)=>v+Number(l.quantidade),0))} ${item.unidade}`;
        alterado=[...lista.querySelectorAll('.rec-conf-item')].some(row=>row!==sec&&row.dataset.dirty==='1');
        sec.dataset.dirty='0';area.dataset.unsaved=alterado?'1':'0';atualizarProgresso();
        feedback.textContent='✓ Salvo com sucesso';feedback.className='rec-conf-feedback rec-conf-success';
      }catch(err){feedback.textContent='Não foi salvo: '+err.message;feedback.className='rec-conf-feedback rec-conf-error'}
      finally{btn.disabled=false;btn.textContent='Salvar item'}
    });
    lista.addEventListener('input',ev=>{const sec=ev.target.closest('.rec-conf-item');if(sec)sec.dataset.dirty='1'});
    const concluir=area.querySelector('#recConcluirConf');if(concluir)concluir.onclick=async()=>{
      if(alterado){alert('Salve os dados alterados antes de concluir.');return}
      if(!confirm('Todos os itens foram conferidos? Finalizar e enviar ao fluxo do CPD?'))return;
      try{concluir.disabled=true;await api(`/api/recebimento/notas/${notaId}/conferencia/concluir`,{method:'POST',body:'{}'});await carregarConferencia(notaId)}catch(err){alert(err.message);concluir.disabled=false}
    };
    const aprovar=area.querySelector('#recAprovarConf');if(aprovar)aprovar.onclick=async()=>{
      const justificativa=prompt('Justifique a aprovação (mínimo 10 caracteres):');if(justificativa===null)return;
      try{aprovar.disabled=true;await api(`/api/recebimento/notas/${notaId}/conferencia/aprovar`,{method:'POST',body:JSON.stringify({justificativa})});await carregarConferencia(notaId)}catch(err){alert(err.message);aprovar.disabled=false}
    };
    desenharPagina();
  }
  async function detalhe(n){if(!n)throw new Error('Nota não encontrada');notaAtual=n.id;const [completa,eventos,anexos,perfil]=await Promise.all([api(`/api/recebimento/notas/${n.id}/detalhe`),api(`/api/recebimento/notas/${n.id}/eventos`),api(`/api/recebimento/notas/${n.id}/anexos`),api('/api/recebimento/cpd/perfil')]);n=completa;
    montarModal().innerHTML=`<div class="rec-card"><div class="rec-top"><h3>Nota ${e(n.numero)} · ${e(n.fornecedor)}</h3><span class="rec-status ${e(n.status)}">${e(n.status)}</span></div><p><b>Código fornecedor:</b> ${e(n.codigo_fornecedor||'Não informado')} · <b>Valor:</b> ${moeda(n.valor)} · <b>Origem:</b> ${n.origem==='PAPEL'?'Papel':'Mensagem'} · <b>Registrada por:</b> ${e(n.recebido_por_nome)}</p><p><b>CPD:</b> ${e(n.cpd_por_nome||'Ainda não recebido')} · <b>Pendência:</b> ${e(n.pendencia||'Nenhuma')}</p><div id="recConferencia" class="rec-conferencia"><p class="rec-muted">Carregando conferência...</p></div><h4>Duplicatas</h4><div class="rec-table-wrap"><table class="rec-table"><thead><tr><th>Número</th><th>Vencimento</th><th>Valor</th></tr></thead><tbody>${(Array.isArray(n.duplicatas)?n.duplicatas:[]).map(d=>`<tr><td>${e(d.numero)}</td><td>${e(d.vencimento)}</td><td>${moeda(d.valor)}</td></tr>`).join('')}</tbody></table></div><h4>Anexos</h4><div id="recAnexos">${anexos.map(a=>`<button class="rec-btn secondary" data-anexo="${a.id}">${e(a.nome_original)}</button>`).join(' ')||'<p class="rec-muted">Nenhum anexo.</p>'}</div><div class="rec-upload"><p class="rec-muted">Anexe uma foto legível ou um PDF da nota (até 8 MB por arquivo).</p><div class="rec-upload-actions"><button type="button" class="rec-btn secondary" id="recEscolherArquivo">📁 Escolher arquivo</button><button type="button" class="rec-btn secondary" id="recTirarFoto">📷 Tirar foto</button></div><input type="file" id="recArquivo" accept="image/jpeg,image/png,image/webp,application/pdf" class="rec-file-hidden" tabindex="-1"><input type="file" id="recCamera" accept="image/*" capture="environment" class="rec-file-hidden" tabindex="-1"><div id="recArquivoPreview" class="rec-upload-preview" aria-live="polite" hidden></div><div class="rec-actions"><button type="button" class="rec-btn" id="recEnviarArquivo" disabled>Enviar anexo</button><button type="button" class="rec-btn secondary" id="recLimparArquivo" hidden>Cancelar</button></div><p id="recUploadAviso" class="rec-muted" role="status" aria-live="polite"></p></div>${perfil.autorizado?`<hr><h4>Movimentar nota no CPD</h4><div class="rec-grid"><div><label>Operação</label><select class="rec-filter" id="recAcao">${[['RECEBER_CPD','Confirmar recebimento físico/digital'],['PENDENCIA','Produtos para cadastrar'],['DIVERGENCIA','Informar divergência'],['RESOLVER','Resolver pendência'],['LANCAR','Marcar como lançada']].map(x=>`<option value="${x[0]}">${x[1]}</option>`).join('')}</select></div><div><label>PIN pessoal do CPD</label><input class="rec-filter" type="password" id="recPin" autocomplete="off"></div></div><p><textarea class="rec-filter" id="recObs" placeholder="Motivo ou observação (obrigatório em pendências)"></textarea></p><button class="rec-btn" id="recConfirmar">Confirmar operação</button>`:'<p class="rec-notice">Somente o responsável habilitado pelo administrador pode confirmar ou alterar o status no CPD.</p>'}<h4>Histórico de eventos</h4><div class="rec-table-wrap"><table class="rec-table"><tbody>${eventos.map(x=>`<tr><td>${data(x.criado_em)}</td><td>${e(x.usuario)}</td><td>${e(x.acao)}</td><td>${e(x.detalhes)}</td></tr>`).join('')}</tbody></table></div></div>`;
    await carregarConferencia(n.id);
    document.querySelectorAll('#recModal [data-anexo]').forEach(b=>b.onclick=async()=>{try{const x=await api(`/api/recebimento/anexos/${b.dataset.anexo}/abrir`);window.open(x.url,'_blank','noopener,noreferrer')}catch(err){alert(err.message)}});
    // Arquivo e câmera são entradas diferentes para facilitar o uso no celular.
    // capture="environment" solicita a câmera traseira quando o navegador oferece suporte.
    const seletor=document.getElementById('recArquivo');
    const camera=document.getElementById('recCamera');
    const preview=document.getElementById('recArquivoPreview');
    const uploadAviso=document.getElementById('recUploadAviso');
    const enviar=document.getElementById('recEnviarArquivo');
    const limpar=document.getElementById('recLimparArquivo');
    let arquivoSelecionado=null;
    let urlPreview=null;
    function limparSelecao(){
      if(urlPreview){URL.revokeObjectURL(urlPreview);urlPreview=null;}
      arquivoSelecionado=null;seletor.value='';camera.value='';
      preview.hidden=true;preview.replaceChildren();enviar.disabled=true;limpar.hidden=true;
      uploadAviso.textContent='';
    }
    function selecionarArquivo(file){
      limparSelecao();
      if(!file)return;
      const formatos=['image/jpeg','image/png','image/webp','application/pdf'];
      if(!formatos.includes(file.type)){uploadAviso.textContent='Formato inválido. Use JPG, PNG, WebP ou PDF.';return;}
      if(file.size>8*1024*1024){uploadAviso.textContent='O arquivo excede o limite de 8 MB.';return;}
      arquivoSelecionado=file;
      const titulo=document.createElement('div');titulo.className='rec-preview-name';titulo.textContent=`${file.name||'Foto da câmera'} · ${(file.size/1024/1024).toFixed(2)} MB`;
      preview.appendChild(titulo);
      if(file.type.startsWith('image/')){
        urlPreview=URL.createObjectURL(file);
        const img=document.createElement('img');img.src=urlPreview;img.alt='Prévia da foto selecionada';img.className='rec-preview-image';
        preview.appendChild(img);
      }else{
        const texto=document.createElement('div');texto.textContent='PDF selecionado e pronto para envio.';preview.appendChild(texto);
      }
      preview.hidden=false;enviar.disabled=false;limpar.hidden=false;
      uploadAviso.textContent='Confira se todas as informações da nota estão legíveis.';
    }
    document.getElementById('recEscolherArquivo').onclick=()=>seletor.click();
    document.getElementById('recTirarFoto').onclick=()=>camera.click();
    seletor.onchange=()=>selecionarArquivo(seletor.files[0]);
    camera.onchange=()=>selecionarArquivo(camera.files[0]);
    limpar.onclick=limparSelecao;
    enviar.onclick=async()=>{
      if(!arquivoSelecionado)return;
      const file=arquivoSelecionado;
      enviar.disabled=true;enviar.textContent='Enviando...';uploadAviso.textContent='Enviando anexo, não feche a janela.';
      try{
        const fd=new FormData();fd.append('arquivo',file,file.name||'foto-nota.jpg');
        const r=await fetch(`/api/recebimento/notas/${n.id}/anexos`,{method:'POST',headers:{Authorization:`Bearer ${state.token}`},body:fd});
        const x=await r.json();if(!r.ok)throw Error(x.error||'Erro ao enviar');
        limparSelecao();await notas();aviso('Arquivo enviado com sucesso.');
      }catch(err){uploadAviso.textContent='Falha no envio: '+err.message;enviar.disabled=false;}
      finally{if(enviar.isConnected)enviar.textContent='Enviar anexo';}
    };
    if(perfil.autorizado)document.getElementById('recConfirmar').onclick=async()=>{try{const acao=document.getElementById('recAcao').value,pin=document.getElementById('recPin').value,observacao=document.getElementById('recObs').value;if(!confirm('Confirmar esta operação no histórico da nota?'))return;await api(`/api/recebimento/notas/${n.id}/acao`,{method:'POST',body:JSON.stringify({acao,pin,observacao})});await notas();aviso('Operação registrada com sucesso')}catch(err){alert(err.message)}};
  }
  function nova(){document.getElementById('recBody').innerHTML=`<form id="recNova" class="rec-card"><h3>Nova nota fiscal</h3><div class="rec-grid"><div><label>Código fornecedor (opcional)</label><input name="codigo_fornecedor" type="text" maxlength="40" placeholder="Pode deixar em branco"></div>${campo('Fornecedor','fornecedor')}${campo('Número NF','numero')}<div><label>Série (opcional)</label><input name="serie" placeholder="Opcional"></div>${campo('Valor total (R$)','valor','number','','min="0.01" step="0.01"')}<div><label>Como chegou ao CPD?</label><select name="origem"><option value="PAPEL">Nota física / papel</option><option value="MENSAGEM">Mensagem / digital</option></select></div></div><p><label>Observação</label><textarea class="rec-filter" name="observacao" placeholder="Informações adicionais"></textarea></p><h4>Duplicatas e vencimentos</h4><div id="recDuplicatas"></div><button class="rec-btn secondary" type="button" id="recAddDup">+ Vencimento</button><p class="rec-muted">A soma dos vencimentos deve ser igual ao valor da nota. A data/hora e o responsável são registrados automaticamente.</p><button class="rec-btn" type="submit">Registrar nota fiscal</button></form>`;
    const adicionar=()=>{const div=document.createElement('div');div.className='rec-dup';div.innerHTML=`<input placeholder="Duplicata" aria-label="Duplicata" class="dup-num"><input type="date" aria-label="Vencimento" class="dup-data" required><input type="number" min="0.01" step="0.01" placeholder="Valor" aria-label="Valor" class="dup-valor" required><button type="button" class="rec-btn danger">×</button>`;div.querySelector('button').onclick=()=>div.remove();document.getElementById('recDuplicatas').appendChild(div)};
    document.getElementById('recAddDup').onclick=adicionar;adicionar();
    document.getElementById('recNova').onsubmit=async event=>{event.preventDefault();const f=event.currentTarget,d=Object.fromEntries(new FormData(f).entries());d.duplicatas=[...document.querySelectorAll('.rec-dup')].map(row=>({numero:row.querySelector('.dup-num').value,vencimento:row.querySelector('.dup-data').value,valor:row.querySelector('.dup-valor').value}));try{const n=await api('/api/recebimento/notas',{method:'POST',body:JSON.stringify(d)});notaAtual=n.id;tab='notas';await render();aviso('Nota cadastrada. Abra-a para anexar fotos/PDF.')}catch(err){aviso(err.message,true)}};
  }
  async function caminhoes(){const dia=hoje();document.getElementById('recBody').innerHTML=`<div class="rec-card"><h3>Registro diário de caminhões</h3><p class="rec-muted">Cada caminhão deve ser registrado uma única vez, mesmo trazendo várias notas.</p><form id="recCam"><div class="rec-grid"><div><label>Data</label><input type="date" name="dia" value="${dia}" required></div><div><label>Setor</label><select name="categoria"><option>MERCEARIA</option><option>HORTIFRUTI</option><option>FRIOS</option></select></div>${campo('Quantidade','quantidade','number','1','min="1" max="100"')}${campo('Observação','observacao')}</div><p><button class="rec-btn" type="submit">Registrar caminhão(ões)</button></p></form><div id="recCamLista"></div></div>`;const carregar=async()=>{const dia=document.querySelector('#recCam [name=dia]').value;const dados=await api(`/api/recebimento/caminhoes?dia=${dia}`);document.getElementById('recCamLista').innerHTML=`<h4>Registros de ${e(dia)} · ${dados.reduce((s,x)=>s+Number(x.quantidade),0)} caminhão(ões)</h4><div class="rec-table-wrap"><table class="rec-table"><thead><tr><th>Setor</th><th>Qtde.</th><th>Usuário</th><th>Hora</th><th>Obs.</th></tr></thead><tbody>${dados.map(x=>`<tr><td>${e(x.categoria)}</td><td>${x.quantidade}</td><td>${e(x.registrado_por_nome)}</td><td>${data(x.criado_em)}</td><td>${e(x.observacao)}</td></tr>`).join('')}</tbody></table></div>`};document.querySelector('#recCam [name=dia]').onchange=carregar;document.getElementById('recCam').onsubmit=async ev=>{ev.preventDefault();try{await api('/api/recebimento/caminhoes',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(ev.currentTarget)))});await carregar();aviso('Caminhão(ões) registrado(s).')}catch(err){aviso(err.message,true)}};await carregar()}
  async function cpd(){const perfil=await api('/api/recebimento/cpd/perfil');let html=`<div class="rec-card"><h3>Permissão CPD</h3><p class="rec-muted">${perfil.autorizado?'Seu usuário está habilitado para confirmar notas mediante PIN.':'Seu usuário não possui autorização para confirmar notas.'}</p><p>O PIN não substitui o login. Cada ação fica associada ao usuário autenticado.</p></div>`;if(perfil.administrador){const users=await api('/api/recebimento/usuarios');html+=`<form class="rec-card" id="recConfigPin"><h3>Configurar responsável autorizado (administrador)</h3><div class="rec-grid"><div><label>Usuário</label><select name="usuario_id">${users.map(u=>`<option value="${u.id}">${e(u.nome)} (${e(u.email)})</option>`).join('')}</select></div><div><label>PIN numérico (6–10 dígitos)</label><input name="pin" type="password" minlength="6" maxlength="10" pattern="[0-9]{6,10}" autocomplete="new-password" required></div></div><p><button class="rec-btn" type="submit">Salvar autorização</button></p></form>`}if(perfil.administrador)html+=`<section class="rec-card"><div class="rec-top"><div><h3>Diagnóstico de sincronização XML</h3><p class="rec-muted">Inventários, relatórios parciais e histórico técnico da Ponte GZ. Área administrativa.</p></div><button type="button" class="rec-btn secondary" id="recAbrirDiagnostico" aria-expanded="false">Abrir diagnóstico</button></div><div id="recDiagnosticoConteudo" hidden></div></section>`;document.getElementById('recBody').innerHTML=html;if(perfil.administrador){const botao=document.getElementById('recAbrirDiagnostico'),conteudo=document.getElementById('recDiagnosticoConteudo');botao.onclick=async()=>{const abrir=conteudo.hidden;conteudo.hidden=!abrir;botao.setAttribute('aria-expanded',String(abrir));botao.textContent=abrir?'Fechar diagnóstico':'Abrir diagnóstico';if(abrir)await carregarDiagnosticoXml();};}if(perfil.administrador)document.getElementById('recConfigPin').onsubmit=async ev=>{ev.preventDefault();try{await api('/api/recebimento/cpd/configurar',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(ev.currentTarget)))});aviso('PIN e permissão configurados.')}catch(err){aviso(err.message,true)}};
  }
})();
