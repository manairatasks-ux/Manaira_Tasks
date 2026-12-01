/* Plataforma Manaíra V67: Recebimento → CPD */
(() => {
  let tab='notas',notaAtual=null, retornoFoco=null, modo='recebimento';
  const xmlFiltro={aba:'pendentes',mes:(()=>{const partes=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit'}).formatToParts(new Date());return partes.find(x=>x.type==='year').value+'-'+partes.find(x=>x.type==='month').value})(),pagina:1,busca:''};
  const painelFiltro={modo:'hoje',inicio:null,fim:null,busca:'',paginas:{recebidas:1,conferencia:1,cpd:1,pendencias:1,lancadas:1,fila:1,pronta:1}};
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
  window.addEventListener('hashchange',()=>{if(!['#recebimento','#cpd'].includes(location.hash))fecharDetalhe()});
  window.abrirRecebimento=async(aba='notas')=>{
    if(!exigirModulo('recebimento','Recebimento'))return;
    modo='recebimento'; tab=['notas','nova','xml','caminhoes'].includes(aba)?aba:'notas';
    setModule('recebimento');setView('recebimento');window.boardNavigate('#recebimento');
    await render();
  };
  window.abrirCpd=async(aba='notas')=>{
    if(!exigirModulo('cpd','CPD'))return;
    modo='cpd'; tab=['notas','xml','cpd'].includes(aba)?aba:'notas';
    setModule('cpd');setView('cpd');window.boardNavigate('#cpd');
    await render();
  };
  async function render(){
    if(!el())return;
    const rec=modo==='recebimento';
    const opcoes=rec?[['notas','Conferências'],['xml','Receber XML'],['nova','+ Nova nota'],['caminhoes','Caminhões']]:[['notas','Controle de notas'],['xml','Notas disponíveis (XML)'],['cpd','Diagnóstico']];
    el().classList.toggle('rec-tablet-mode',rec);
    el().classList.toggle('rec-cpd-mode',!rec);
    el().innerHTML=`<div class="rec-top"><div><h2>${rec?'Recebimento':'CPD'}</h2><p class="rec-muted">${rec?'Entrada e conferência de mercadorias · tablet':'Controle documental e acompanhamento de notas · computador'}</p></div><button class="rec-btn secondary" id="recRefresh">↻ Atualizar</button></div><nav class="rec-tabs">${opcoes.map(([id,label])=>`<button type="button" class="rec-btn ${tab===id?'':'secondary'}" data-rec-tab="${id}">${label}</button>`).join('')}</nav><div id="recAviso" aria-live="polite"></div><div id="recBody"></div>`;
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
      <div class="rec-grid"><div><label for="xmlBusca">Buscar fornecedor, nota ou chave</label><input class="rec-filter" id="xmlBusca" placeholder="Ex.: Coca-Cola" value="${e(xmlFiltro.busca)}"></div><div id="xmlMesBox" ${xmlFiltro.aba==='todas'?'':'hidden'}><label for="xmlMes">Mês de emissão</label><input class="rec-filter" id="xmlMes" type="month" value="${e(xmlFiltro.mes)}"></div><div id="xmlOrigemBox" ${modo==='recebimento'&&xmlFiltro.aba==='pendentes'?'':'hidden'}><label>Origem dos documentos recebidos</label><select class="rec-filter" id="xmlOrigem"><option value="PAPEL">Papel</option><option value="MENSAGEM">Mensagem</option></select></div></div>
      <p id="xmlAcoes" ${modo==='recebimento'&&xmlFiltro.aba==='pendentes'?'':'hidden'}><button class="rec-btn secondary" id="xmlTodos">Selecionar disponíveis</button> <button class="rec-btn" id="xmlConfirmar">Confirmar recebimento físico das selecionadas</button></p>
      <p class="rec-muted" id="xmlInfo" role="status">Carregando notas...</p>
      <div class="rec-table-wrap"><table class="rec-table"><thead><tr><th></th><th>Fornecedor</th><th>NF / Série</th><th>Emissão</th><th>Valor</th><th>DANFE / XML</th><th>Situação</th></tr></thead><tbody id="xmlLinhas"></tbody></table></div>
      <div class="xml-pagination"><button type="button" class="rec-btn secondary" id="xmlAnterior">Anterior</button><span id="xmlPaginaTexto"></span><button type="button" class="rec-btn secondary" id="xmlProximo">Próxima</button></div></section>`;
    const atualizarAbas=()=>{
      document.querySelectorAll('[data-xml-aba]').forEach(btn=>{const ativa=btn.dataset.xmlAba===xmlFiltro.aba;btn.classList.toggle('secondary',!ativa);btn.setAttribute('aria-selected',String(ativa))});
      document.getElementById('xmlMesBox').hidden=xmlFiltro.aba!=='todas';
      document.getElementById('xmlOrigemBox').hidden=modo!=='recebimento'||xmlFiltro.aba!=='pendentes';
      document.getElementById('xmlAcoes').hidden=modo!=='recebimento'||xmlFiltro.aba!=='pendentes';
    };
    const carregar=async()=>{
      const qs=new URLSearchParams({aba:xmlFiltro.aba,busca:xmlFiltro.busca,pagina:String(xmlFiltro.pagina)});
      if(xmlFiltro.aba==='todas')qs.set('mes',xmlFiltro.mes);
      const resultado=await api('/api/recebimento/xml-pendentes/consulta?'+qs.toString());
      xmlFiltro.pagina=resultado.pagina;
      const dados=resultado.itens;
      const tr=document.getElementById('xmlLinhas');
      tr.innerHTML=dados.map(n=>`<tr><td>${modo==='recebimento'&&xmlFiltro.aba==='pendentes'?`<input type="checkbox" class="xmlEscolha" value="${e(n.chave)}" ${n.recebido_nota_id||!n.autorizada||n.tratamento_especial?'disabled':''} aria-label="Selecionar nota ${e(n.numero)}">`:''}</td><td>${e(n.fornecedor)}<small class="rec-muted" style="display:block">${e(n.cnpj_fornecedor)}</small></td><td>${e(n.numero)} / ${e(n.serie)}<small class="rec-muted" style="display:block">${e(n.chave)}</small></td><td>${e(n.emissao_texto?String(n.emissao_texto).slice(0,10).split('-').reverse().join('/'):'—')}</td><td>${moeda(n.valor)}</td><td>${n.tem_danfe?`<button type="button" class="rec-btn secondary xmlAbrirPdf" data-chave="${e(n.chave)}">Visualizar DANFE</button> <button type="button" class="rec-btn secondary xmlBaixarXml" data-chave="${e(n.chave)}">Baixar XML</button>`:'<span class="rec-muted">XML integral indisponível</span>'}</td><td>${n.motivo_observacao?`<strong>${e(n.motivo_observacao)}</strong>`:n.lancamento_origem==='AUTOMATICO'?'Classificada automaticamente no Board (não confirma GZ)':n.lancamento_origem==='MANUAL'||n.status_recebimento==='LANCADA'?'Lançada no Board':n.presente_principal&&n.presente_adicional?'Presente nas duas pastas':n.presente_principal?'Presente na pasta principal':n.presente_adicional?'Presente na pasta adicional':n.ausente_desde?'Ausente desde '+data(n.ausente_desde):'Sem presença confirmada no inventário'}</td></tr>`).join('')||'<tr><td colspan="7">Nenhuma nota encontrada para este filtro.</td></tr>';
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
      {id:'cpd',titulo:modo==='recebimento'?'3. Enviadas ao CPD':'2. Recebidas',sub:modo==='recebimento'?'Enviadas; aguardando confirmação ou recebidas pelo CPD':'Aguardando confirmação de recebimento ou lançamento',classe:'rec-stage-cpd'},
      {id:'pendencias',titulo:'3. Pendências',sub:'Produtos para cadastrar ou divergências',classe:'rec-stage-pendencias'},
      {id:'lancadas',titulo:'4. Lançadas',sub:'Notas finalizadas pelo CPD',classe:'rec-stage-lancadas'},
      {id:'fila',titulo:'1. Recebidas / Em conferência',sub:'Aguardando conferência ou conferência em andamento',classe:'rec-stage-recebidas'},
      {id:'pronta',titulo:modo==='recebimento'?'2. Aguardando envio':'1. Aguardando envio',sub:'Conferidas e liberadas, ainda não encaminhadas ao CPD',classe:'rec-stage-pronta'}
    ];
    const rotuloStatus={NAO_RECEBIDA_CPD:'Recebida no mercado',RECEBIDA_CPD:'No CPD',PRODUTOS_CADASTRAR:'Cadastro de produtos',DIVERGENCIA:'Divergência',LANCADA:'Lançada'};
    const visiveis=(modo==='recebimento'?['fila','pronta','cpd']:['pronta','cpd','pendencias','lancadas']).map(id=>definicoes.find(g=>g.id===id));
    const total=visiveis.reduce((s,g)=>s+(painel.grupos[g.id]?.total||0),0);
    const cardNota=n=>`<article class="rec-board-note"><div class="rec-board-note-top"><strong>${e(n.fornecedor)}</strong><span class="rec-board-note-num">NF ${e(n.numero)}</span></div><div class="rec-board-note-value">${moeda(n.valor)}</div><div class="rec-board-note-meta"><span>📅 ${data(n.recebido_em)}</span><span>${n.origem==='PAPEL'?'📄 Papel':'📱 Mensagem'}</span></div><div class="rec-board-note-status"><span class="rec-status ${e(n.status)}">${e(n.conferencia_status==='AGUARDANDO_SUPERVISOR'?'Aguardando supervisor':n.conferencia_status==='EM_ANDAMENTO'?'Conferência em andamento':n.enviado_cpd_em&&n.status==='NAO_RECEBIDA_CPD'?'Aguardando confirmação do CPD':n.conferencia_status==='LIBERADA'&&n.status==='NAO_RECEBIDA_CPD'?'Pronta para enviar ao CPD':n.status==='LANCADA'&&n.lancamento_origem==='AUTOMATICO'?'Lançada automaticamente':n.status==='LANCADA'?'Lançada manualmente':rotuloStatus[n.status]||n.status)}</span></div>${n.conferente_nome?`<span class="rec-muted" style="font-size:11px">Conferente: ${e(n.conferente_nome)}</span>`:''}<button type="button" class="rec-btn secondary rec-board-open" data-nota="${Number(n.id)}">${modo==='cpd'&&n.conferencia_status==='LIBERADA'&&!n.enviado_cpd_em?'Visualizar nota':'Abrir nota'}</button></article>`;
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
      <div class="rec-board rec-receiving-board rec-flow-${modo}" aria-label="Fluxo horizontal de notas por etapa">${visiveis.map(grupo=>{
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
    const itens=visiveis.flatMap(g=>painel.grupos[g.id]?.itens||[]);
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
    // V74.47 — lista compacta, um único editor por vez e cálculos de caixas.
    const cf=d.conferencia, itens=cf.itens||[];
    const editavel=cf.status==='EM_ANDAMENTO'&&(Number(cf.responsavel_id)===Number(d.usuario_id)||d.administrador);
    const qtd=v=>Number(v||0).toLocaleString('pt-BR',{maximumFractionDigits:4});
    const escapeCampo=v=>e(String(v??''));
    let ativo=null, sujo=false, salvando=false, filtro='todos', pesquisa='';
    const completo=()=>itens.filter(i=>i.conferido).length;
    const totalItem=i=>(i.lotes||[]).reduce((n,l)=>n+Number(l.quantidade||0),0);
    const ocorrencias=[['NENHUMA','Sem divergência'],['FALTA','Falta'],['EXCESSO','Excesso'],['AVARIA','Avaria'],['VALIDADE_CURTA','Validade curta/vencida'],['OUTRA','Outra']];
    const progresso=()=>{const el=area.querySelector('#recConfProgress'),btn=area.querySelector('#recConcluirConf');if(el)el.textContent=`${completo()} de ${itens.length} produtos conferidos`;if(btn)btn.disabled=completo()!==itens.length||sujo||salvando;};
    const marcador=i=>i.conferido?'<span class="rec-conf-done">✓ Conferido</span>':'<span class="rec-conf-pending">Pendente</span>';
    const linhaResumo=i=>`<article class="rec-compact-product ${ativo===Number(i.id)?'is-active':''}" data-item="${Number(i.id)}"><button type="button" class="rec-compact-open" data-abrir="${Number(i.id)}" aria-expanded="${ativo===Number(i.id)}"><span class="rec-compact-number">${Number(i.numero_item)}</span><span class="rec-compact-description"><strong>${e(i.descricao)}</strong><small>Cód. ${e(i.codigo||'—')} · EAN ${e(i.ean||'—')}</small></span><span class="rec-compact-qtd">NF <b>${qtd(i.quantidade_nf)} ${e(i.unidade)}</b></span><span class="rec-compact-qtd">Contado <b>${qtd(totalItem(i))} ${e(i.unidade)}</b></span>${marcador(i)}<span class="rec-compact-chevron">${ativo===Number(i.id)?'−':'+'}</span></button>${ativo===Number(i.id)?'<div class="rec-compact-editor" id="recCompactEditor"></div>':''}</article>`;
    const loteLinha=(l={})=>{
      const caixas=Number(l.caixas||0),porCaixa=Number(l.unidades_por_caixa||0);
      const avulsas=l.avulsas===undefined||l.avulsas===null?Number(l.quantidade||0):Number(l.avulsas||0);
      // Lotes antigos não têm composição; são exibidos como quantidade direta.
      return `<div class="rec-compact-lote"><div class="rec-compact-lote-top"><label>Lote<input class="conf-lote" maxlength="90" value="${escapeCampo(l.lote)}" placeholder="Opcional" ${editavel?'':'disabled'}></label><label>Validade<input type="date" class="conf-validade" value="${escapeCampo(l.validade)}" ${editavel?'':'disabled'}></label>${editavel?'<button type="button" class="rec-btn secondary conf-remover-lote" title="Remover linha">×</button>':''}</div><div class="rec-compact-lote-calc"><label>Caixas<input class="conf-caixas" type="number" min="0" step="1" inputmode="numeric" value="${caixas}" ${editavel?'':'disabled'}></label><span class="rec-compact-times">×</span><label>Un./caixa<input class="conf-por-caixa" type="number" min="0" step="0.0001" inputmode="decimal" value="${porCaixa}" ${editavel?'':'disabled'}></label><span class="rec-compact-plus">+</span><label>Avulsas / kg<input class="conf-avulsas" type="number" min="0" step="0.0001" inputmode="decimal" value="${avulsas}" ${editavel?'':'disabled'}></label><span class="rec-compact-result">= <b class="conf-total">${qtd(l.quantidade||0)}</b></span></div></div>`;
    };
    function mostraEditor(){
      const i=itens.find(x=>Number(x.id)===ativo),editor=area.querySelector('#recCompactEditor');if(!i||!editor)return;
      editor.innerHTML=`<div class="rec-compact-comparison"><div><span>Na NF-e</span><strong>${qtd(i.quantidade_nf)} ${e(i.unidade)}</strong></div><div><span>Total contado</span><strong id="recCompactTotal">${qtd(totalItem(i))} ${e(i.unidade)}</strong></div><div><span>Diferença</span><strong id="recCompactDiferenca">${qtd(totalItem(i)-Number(i.quantidade_nf))} ${e(i.unidade)}</strong></div></div><div class="conf-lotes">${(i.lotes||[]).map(loteLinha).join('')}</div>${editavel?'<button type="button" class="rec-btn secondary conf-add-lote">+ Lote / embalagem / validade</button>':''}<div class="rec-compact-issue"><label>Ocorrência<select class="conf-ocorrencia" ${editavel?'':'disabled'}>${ocorrencias.map(([v,t])=>`<option value="${v}" ${i.ocorrencia===v?'selected':''}>${t}</option>`).join('')}</select></label><div class="rec-compact-issue-detail" ${i.ocorrencia==='NENHUMA'?'hidden':''}><label>Observações<input class="conf-observacao" maxlength="1000" value="${escapeCampo(i.observacao)}" placeholder="Descreva a divergência" ${editavel?'':'disabled'}></label></div></div><div class="rec-compact-footer"><label class="rec-conf-check"><input type="checkbox" class="conf-conferido" ${i.conferido?'checked':''} ${editavel?'':'disabled'}> Produto conferido</label>${editavel?'<button type="button" class="rec-btn conf-salvar">Salvar produto</button>':''}<span class="rec-conf-feedback" role="status" aria-live="polite"></span></div>`;
      recalcular();
    }
    const numeroCampo=(el)=>Number(el?.value||0);
    function recalcular(){
      const editor=area.querySelector('#recCompactEditor'),i=itens.find(x=>Number(x.id)===ativo);if(!editor||!i)return;
      let total=0;
      editor.querySelectorAll('.rec-compact-lote').forEach(l=>{
        const ca=numeroCampo(l.querySelector('.conf-caixas')),uc=numeroCampo(l.querySelector('.conf-por-caixa')),av=numeroCampo(l.querySelector('.conf-avulsas'));
        const vl=ca*uc+av;total+=vl;l.querySelector('.conf-total').textContent=qtd(vl);
      });
      editor.querySelector('#recCompactTotal').textContent=`${qtd(total)} ${i.unidade}`;
      const dif=total-Number(i.quantidade_nf);const el=editor.querySelector('#recCompactDiferenca');el.textContent=`${dif>0?'+':''}${qtd(dif)} ${i.unidade}`;el.classList.toggle('rec-compact-diff',Math.abs(dif)>0.0001);
    }
    function descartarOuContinuar(){return !sujo||confirm('Há alterações não salvas. Deseja descartá-las?')}
    function visiveis(){return itens.filter(i=>{
      if(filtro==='pendentes'&&i.conferido)return false;
      if(filtro==='conferidos'&&!i.conferido)return false;
      if(filtro==='divergencias'&&i.ocorrencia==='NENHUMA')return false;
      const t=`${i.descricao} ${i.codigo||''} ${i.ean||''} ${i.numero_item}`.toLowerCase();return t.includes(pesquisa);
    })}
    function desenhar(){const lista=area.querySelector('#recConfItens');if(!lista)return;const v=visiveis();if(!v.some(i=>Number(i.id)===ativo))ativo=null;lista.innerHTML=v.map(linhaResumo).join('')||'<p class="rec-conf-muted">Nenhum produto encontrado.</p>';if(ativo!==null)mostraEditor();sujo=false;area.dataset.unsaved='0';progresso()}
    area.innerHTML=`<div class="rec-conf-toolbar"><div><h4>Conferência de mercadorias</h4><p class="rec-conf-muted">${e(cf.responsavel_nome)} · ${e(cf.status==='EM_ANDAMENTO'?'Em andamento':cf.status==='AGUARDANDO_SUPERVISOR'?'Aguardando supervisor':'Liberada')}</p></div>${botaoDanfe}</div><div class="rec-conf-progress"><span id="recConfProgress"></span><span>Toque no produto para conferir</span></div><div class="rec-compact-tools"><input id="recConfBusca" type="search" placeholder="Buscar nome, código ou EAN" aria-label="Buscar produto"><select id="recConfFiltro" aria-label="Filtrar produtos"><option value="todos">Todos</option><option value="pendentes">Pendentes</option><option value="conferidos">Conferidos</option><option value="divergencias">Com ocorrência</option></select></div><div id="recConfItens" class="rec-compact-list"></div><div class="rec-conf-actions">${editavel?'<button class="rec-btn" id="recConcluirConf" disabled>Concluir conferência</button>':''}${cf.status==='AGUARDANDO_SUPERVISOR'&&d.administrador?'<button class="rec-btn" id="recAprovarConf">Aprovar divergências e liberar ao CPD</button>':''}</div>${cf.status==='AGUARDANDO_SUPERVISOR'?'<p class="rec-notice">Divergências exigem aprovação administrativa.</p>':''}${cf.status==='LIBERADA'?'<p class="rec-notice">Conferência liberada. Envie a documentação ao CPD pelo botão da nota. Não confirma recebimento pelo CPD nem lançamento no GZ.</p>':''}`;
    vincularDanfe();desenhar();
    area.querySelector('#recConfBusca').addEventListener('input',ev=>{if(!descartarOuContinuar()){ev.target.value=pesquisa;return}pesquisa=ev.target.value.toLowerCase().trim();desenhar()});
    area.querySelector('#recConfFiltro').addEventListener('change',ev=>{if(!descartarOuContinuar()){ev.target.value=filtro;return}filtro=ev.target.value;desenhar()});
    const lista=area.querySelector('#recConfItens');
    lista.addEventListener('input',ev=>{if(!ev.target.closest('.rec-compact-editor'))return;sujo=true;area.dataset.unsaved='1';progresso();recalcular()});
    lista.addEventListener('change',ev=>{if(!ev.target.closest('.rec-compact-editor'))return;sujo=true;area.dataset.unsaved='1';const ed=area.querySelector('#recCompactEditor');if(ev.target.matches('.conf-ocorrencia'))ed.querySelector('.rec-compact-issue-detail').hidden=ev.target.value==='NENHUMA';progresso();recalcular()});
    lista.addEventListener('click',async ev=>{
      const abrir=ev.target.closest('[data-abrir]');if(abrir){if(salvando||!descartarOuContinuar())return;const id=Number(abrir.dataset.abrir);ativo=ativo===id?null:id;desenhar();return}
      const ed=ev.target.closest('#recCompactEditor');if(!ed||!editavel||salvando)return;
      if(ev.target.closest('.conf-add-lote')){ed.querySelector('.conf-lotes').insertAdjacentHTML('beforeend',loteLinha());sujo=true;area.dataset.unsaved='1';progresso();recalcular();return}
      if(ev.target.closest('.conf-remover-lote')){ev.target.closest('.rec-compact-lote').remove();sujo=true;area.dataset.unsaved='1';progresso();recalcular();return}
      const btn=ev.target.closest('.conf-salvar');if(!btn)return;
      const linhas=[...ed.querySelectorAll('.rec-compact-lote')].map(row=>{
        const caixas=numeroCampo(row.querySelector('.conf-caixas')),unidades_por_caixa=numeroCampo(row.querySelector('.conf-por-caixa')),avulsas=numeroCampo(row.querySelector('.conf-avulsas'));
        return {lote:row.querySelector('.conf-lote').value,validade:row.querySelector('.conf-validade').value,quantidade:Number((caixas*unidades_por_caixa+avulsas).toFixed(4)),caixas,unidades_por_caixa,avulsas};
      });
      if(linhas.some(l=>!l.validade||!Number.isFinite(l.quantidade)||l.quantidade<=0||[l.caixas,l.unidades_por_caixa,l.avulsas].some(n=>!Number.isFinite(n)||n<0)||!Number.isInteger(l.caixas)||(l.caixas>0&&l.unidades_por_caixa<=0))){alert('Confira as linhas: validade, caixas inteiras e quantidades positivas são obrigatórias.');return}
      const item=itens.find(i=>Number(i.id)===ativo),body={lotes:linhas,ocorrencia:ed.querySelector('.conf-ocorrencia').value,observacao:ed.querySelector('.conf-observacao')?.value||'',conferido:ed.querySelector('.conf-conferido').checked};
      const feedback=ed.querySelector('.rec-conf-feedback');
      try{
        salvando=true;btn.disabled=true;btn.textContent='Salvando...';
        await api(`/api/recebimento/notas/${notaId}/conferencia/itens/${item.id}`,{method:'PUT',body:JSON.stringify(body)});
        Object.assign(item,body);item.lotes=linhas;sujo=false;area.dataset.unsaved='0';desenhar();
        const novo=area.querySelector('#recCompactEditor .rec-conf-feedback');if(novo){novo.textContent='✓ Produto salvo';novo.className='rec-conf-feedback rec-conf-success'}
      }catch(err){feedback.textContent='Erro: '+err.message;feedback.className='rec-conf-feedback rec-conf-error'}
      finally{salvando=false;const atual=area.querySelector('#recCompactEditor .conf-salvar');if(atual){atual.disabled=false;atual.textContent='Salvar produto'}progresso()}
    });
    const concluir=area.querySelector('#recConcluirConf');if(concluir)concluir.onclick=async()=>{
      if(sujo){alert('Salve as alterações antes de concluir.');return}
      if(!confirm('Concluir a conferência física? Depois será necessário clicar em Enviar ao CPD.'))return;
      try{concluir.disabled=true;await api(`/api/recebimento/notas/${notaId}/conferencia/concluir`,{method:'POST',body:'{}'});await carregarConferencia(notaId)}catch(err){alert(err.message);concluir.disabled=false}
    };
    const aprovar=area.querySelector('#recAprovarConf');if(aprovar)aprovar.onclick=async()=>{
      const justificativa=prompt('Justifique a aprovação (mínimo 10 caracteres):');if(justificativa===null)return;
      try{aprovar.disabled=true;await api(`/api/recebimento/notas/${notaId}/conferencia/aprovar`,{method:'POST',body:JSON.stringify({justificativa})});await carregarConferencia(notaId)}catch(err){alert(err.message);aprovar.disabled=false}
    };
  }
  async function detalhe(n){if(!n)throw new Error('Nota não encontrada');notaAtual=n.id;const [completa,eventos,anexos,perfil]=await Promise.all([api(`/api/recebimento/notas/${n.id}/detalhe`),api(`/api/recebimento/notas/${n.id}/eventos`),api(`/api/recebimento/notas/${n.id}/anexos`),api('/api/recebimento/cpd/perfil')]);n=completa;
    montarModal().innerHTML=`<div class="rec-card"><div class="rec-top"><h3>Nota ${e(n.numero)} · ${e(n.fornecedor)}</h3><span class="rec-status ${e(n.status)}">${e(n.status)}</span></div><p><b>Código fornecedor:</b> ${e(n.codigo_fornecedor||'Não informado')} · <b>Valor:</b> ${moeda(n.valor)} · <b>Origem:</b> ${n.origem==='PAPEL'?'Papel':'Mensagem'} · <b>Registrada por:</b> ${e(n.recebido_por_nome)}</p><p><b>CPD:</b> ${e(n.cpd_por_nome||'Ainda não recebido')} · <b>Pendência:</b> ${e(n.pendencia||'Nenhuma')}</p><div class="rec-handoff"><p><b>Transferência:</b> ${n.cpd_recebido_em?'✓ Confirmada em '+data(n.cpd_recebido_em):n.enviado_cpd_em?'Aguardando confirmação do CPD desde '+data(n.enviado_cpd_em):'Ainda não enviada ao CPD'}</p>${n.devolucao_cpd_motivo?`<p class="rec-notice"><b>Devolvida pelo CPD:</b> ${e(n.devolucao_cpd_motivo)}</p>`:''}${modo==='recebimento'&&n.status==='NAO_RECEBIDA_CPD'&&!n.enviado_cpd_em?'<button type="button" class="rec-btn" id="recEnviarCpd">Enviar nota conferida ao CPD</button>':''}${modo==='cpd'&&n.status==='NAO_RECEBIDA_CPD'&&n.enviado_cpd_em&&!n.cpd_recebido_em?'<button type="button" class="rec-btn secondary" id="recDevolverReceb">Devolver ao Recebimento</button>':''}</div><div id="recConferencia" class="rec-conferencia"><p class="rec-muted">Carregando conferência...</p></div><h4>Duplicatas</h4><div class="rec-table-wrap"><table class="rec-table"><thead><tr><th>Número</th><th>Vencimento</th><th>Valor</th></tr></thead><tbody>${(Array.isArray(n.duplicatas)?n.duplicatas:[]).map(d=>`<tr><td>${e(d.numero)}</td><td>${e(d.vencimento)}</td><td>${moeda(d.valor)}</td></tr>`).join('')}</tbody></table></div><h4>Anexos</h4><div id="recAnexos">${anexos.map(a=>`<button class="rec-btn secondary" data-anexo="${a.id}">${e(a.nome_original)}</button>`).join(' ')||'<p class="rec-muted">Nenhum anexo.</p>'}</div><div class="rec-upload" ${modo==='cpd'?'hidden':''}><p class="rec-muted">Anexe uma foto legível ou um PDF da nota (até 8 MB por arquivo).</p><div class="rec-upload-actions"><button type="button" class="rec-btn secondary" id="recEscolherArquivo">📁 Escolher arquivo</button><button type="button" class="rec-btn secondary" id="recTirarFoto">📷 Tirar foto</button></div><input type="file" id="recArquivo" accept="image/jpeg,image/png,image/webp,application/pdf" class="rec-file-hidden" tabindex="-1"><input type="file" id="recCamera" accept="image/*" capture="environment" class="rec-file-hidden" tabindex="-1"><div id="recArquivoPreview" class="rec-upload-preview" aria-live="polite" hidden></div><div class="rec-actions"><button type="button" class="rec-btn" id="recEnviarArquivo" disabled>Enviar anexo</button><button type="button" class="rec-btn secondary" id="recLimparArquivo" hidden>Cancelar</button></div><p id="recUploadAviso" class="rec-muted" role="status" aria-live="polite"></p></div>${modo==='cpd'&&perfil.autorizado&&n.status!=='LANCADA'&&(n.cpd_recebido_em||n.enviado_cpd_em)?`<hr><h4>Movimentar nota no CPD</h4><div class="rec-grid"><div><label>Operação</label><select class="rec-filter" id="recAcao">${(n.cpd_recebido_em?[['PENDENCIA','Produtos para cadastrar'],['DIVERGENCIA','Informar divergência'],['RESOLVER','Resolver pendência'],['LANCAR','Marcar como lançada']]:[['RECEBER_CPD','Confirmar recebimento no CPD']]).map(x=>`<option value="${x[0]}">${x[1]}</option>`).join('')}</select></div></div><p><textarea class="rec-filter" id="recObs" placeholder="Motivo ou observação (obrigatório em pendências)"></textarea></p><button class="rec-btn" id="recConfirmar">Confirmar operação</button>`:''}<h4>Histórico de eventos</h4><div class="rec-table-wrap"><table class="rec-table"><tbody>${eventos.map(x=>`<tr><td>${data(x.criado_em)}</td><td>${e(x.usuario)}</td><td>${e(x.acao)}</td><td>${e(x.detalhes)}</td></tr>`).join('')}</tbody></table></div></div>`;
    const botaoTransferir=document.getElementById('recEnviarCpd');if(botaoTransferir)botaoTransferir.onclick=async()=>{
      if(!confirm('A conferência está concluída e a nota será entregue ao CPD. Confirmar envio?'))return;
      try{botaoTransferir.disabled=true;await api(`/api/recebimento/notas/${n.id}/enviar-cpd`,{method:'POST',body:'{}'});fecharDetalhe();await notas();aviso('Nota enviada. Aguardando confirmação do CPD.');}catch(err){alert(err.message);botaoTransferir.disabled=false}
    };
    const devolver=document.getElementById('recDevolverReceb');if(devolver)devolver.onclick=async()=>{
      const motivo=prompt('Motivo da devolução ao Recebimento (mínimo de 10 caracteres):');if(motivo===null)return;
      if(motivo.trim().length<10){alert('Informe o motivo com pelo menos 10 caracteres.');return}
      if(!confirm('Devolver esta nota ao Recebimento para correção?'))return;
      try{devolver.disabled=true;await api(`/api/recebimento/notas/${n.id}/devolver-recebimento`,{method:'POST',body:JSON.stringify({motivo})});fecharDetalhe();await notas();aviso('Nota devolvida para correção.');}catch(err){alert(err.message);devolver.disabled=false}
    };
    if(modo==='recebimento')await carregarConferencia(n.id);
    else {
      const area=document.getElementById('recConferencia');
      try{
        const d=await api(`/api/recebimento/notas/${n.id}/conferencia`);
        if(!d.conferencia){area.innerHTML='<h4>Resumo da conferência</h4><p class="rec-muted">Conferência ainda não iniciada ou XML não vinculado.</p>';}
        else {
          const c=d.conferencia,items=c.itens||[],conferidos=items.filter(i=>i.conferido).length;
          area.innerHTML=`<h4>Resumo da conferência (somente leitura)</h4><p><b>Situação:</b> ${e(c.status)} · <b>Conferente:</b> ${e(c.responsavel_nome)} · <b>Itens:</b> ${conferidos}/${items.length}</p><div class="rec-table-wrap"><table class="rec-table"><thead><tr><th>Produto</th><th>NF</th><th>Contado</th><th>Ocorrência</th></tr></thead><tbody>${items.map(i=>`<tr><td>${e(i.descricao)}</td><td>${e(i.quantidade_nf)} ${e(i.unidade)}</td><td>${(i.lotes||[]).reduce((n,l)=>n+Number(l.quantidade||0),0).toLocaleString('pt-BR')} ${e(i.unidade)}</td><td>${e(i.ocorrencia||'NENHUMA')}</td></tr>`).join('')}</tbody></table></div>`;
        }
      }catch(err){area.textContent='Não foi possível consultar a conferência: '+err.message;}
    }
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
    if(modo==='cpd'&&perfil.autorizado&&document.getElementById('recConfirmar'))document.getElementById('recConfirmar').onclick=async()=>{try{const acao=document.getElementById('recAcao').value,observacao=document.getElementById('recObs').value;if(!confirm('Confirmar esta operação no histórico da nota?'))return;await api(`/api/recebimento/notas/${n.id}/acao`,{method:'POST',body:JSON.stringify({acao,observacao})});await notas();aviso('Operação registrada com sucesso')}catch(err){alert(err.message)}};
  }
  function nova(){document.getElementById('recBody').innerHTML=`<form id="recNova" class="rec-card"><h3>Nova nota fiscal</h3><div class="rec-grid"><div><label>Código fornecedor (opcional)</label><input name="codigo_fornecedor" type="text" maxlength="40" placeholder="Pode deixar em branco"></div>${campo('Fornecedor','fornecedor')}${campo('Número NF','numero')}<div><label>Série (opcional)</label><input name="serie" placeholder="Opcional"></div>${campo('Valor total (R$)','valor','number','','min="0.01" step="0.01"')}<div><label>Como chegou ao CPD?</label><select name="origem"><option value="PAPEL">Nota física / papel</option><option value="MENSAGEM">Mensagem / digital</option></select></div></div><p><label>Observação</label><textarea class="rec-filter" name="observacao" placeholder="Informações adicionais"></textarea></p><h4>Duplicatas e vencimentos</h4><div id="recDuplicatas"></div><button class="rec-btn secondary" type="button" id="recAddDup">+ Vencimento</button><p class="rec-muted">A soma dos vencimentos deve ser igual ao valor da nota. A data/hora e o responsável são registrados automaticamente.</p><button class="rec-btn" type="submit">Registrar nota fiscal</button></form>`;
    const adicionar=()=>{const div=document.createElement('div');div.className='rec-dup';div.innerHTML=`<input placeholder="Duplicata" aria-label="Duplicata" class="dup-num"><input type="date" aria-label="Vencimento" class="dup-data" required><input type="number" min="0.01" step="0.01" placeholder="Valor" aria-label="Valor" class="dup-valor" required><button type="button" class="rec-btn danger">×</button>`;div.querySelector('button').onclick=()=>div.remove();document.getElementById('recDuplicatas').appendChild(div)};
    document.getElementById('recAddDup').onclick=adicionar;adicionar();
    document.getElementById('recNova').onsubmit=async event=>{event.preventDefault();const f=event.currentTarget,d=Object.fromEntries(new FormData(f).entries());d.duplicatas=[...document.querySelectorAll('.rec-dup')].map(row=>({numero:row.querySelector('.dup-num').value,vencimento:row.querySelector('.dup-data').value,valor:row.querySelector('.dup-valor').value}));try{const n=await api('/api/recebimento/notas',{method:'POST',body:JSON.stringify(d)});notaAtual=n.id;tab='notas';await render();aviso('Nota cadastrada. Abra-a para anexar fotos/PDF.')}catch(err){aviso(err.message,true)}};
  }
  async function caminhoes(){const dia=hoje();document.getElementById('recBody').innerHTML=`<div class="rec-card"><h3>Registro diário de caminhões</h3><p class="rec-muted">Cada caminhão deve ser registrado uma única vez, mesmo trazendo várias notas.</p><form id="recCam"><div class="rec-grid"><div><label>Data</label><input type="date" name="dia" value="${dia}" required></div><div><label>Setor</label><select name="categoria"><option>MERCEARIA</option><option>HORTIFRUTI</option><option>FRIOS</option></select></div>${campo('Quantidade','quantidade','number','1','min="1" max="100"')}${campo('Observação','observacao')}</div><p><button class="rec-btn" type="submit">Registrar caminhão(ões)</button></p></form><div id="recCamLista"></div></div>`;const carregar=async()=>{const dia=document.querySelector('#recCam [name=dia]').value;const dados=await api(`/api/recebimento/caminhoes?dia=${dia}`);document.getElementById('recCamLista').innerHTML=`<h4>Registros de ${e(dia)} · ${dados.reduce((s,x)=>s+Number(x.quantidade),0)} caminhão(ões)</h4><div class="rec-table-wrap"><table class="rec-table"><thead><tr><th>Setor</th><th>Qtde.</th><th>Usuário</th><th>Hora</th><th>Obs.</th></tr></thead><tbody>${dados.map(x=>`<tr><td>${e(x.categoria)}</td><td>${x.quantidade}</td><td>${e(x.registrado_por_nome)}</td><td>${data(x.criado_em)}</td><td>${e(x.observacao)}</td></tr>`).join('')}</tbody></table></div>`};document.querySelector('#recCam [name=dia]').onchange=carregar;document.getElementById('recCam').onsubmit=async ev=>{ev.preventDefault();try{await api('/api/recebimento/caminhoes',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(ev.currentTarget)))});await carregar();aviso('Caminhão(ões) registrado(s).')}catch(err){aviso(err.message,true)}};await carregar()}
  async function cpd(){
    const perfil=await api('/api/recebimento/cpd/perfil');
    document.getElementById('recBody').innerHTML=perfil.administrador?`<section class="rec-card"><div class="rec-top"><div><h3>Diagnóstico de sincronização XML</h3><p class="rec-muted">Área administrativa. Permissões de CPD e Recebimento são gerenciadas em Administração → Módulos. Não há PIN adicional.</p></div><button type="button" class="rec-btn secondary" id="recAbrirDiagnostico">Abrir diagnóstico</button></div><div id="recDiagnosticoConteudo" hidden></div></section>`:'<section class="rec-card"><h3>CPD</h3><p>Permissões administradas pelo Manaíra Board. Nenhum PIN adicional é necessário.</p></section>';
    const b=document.getElementById('recAbrirDiagnostico');if(b)b.onclick=async()=>{const c=document.getElementById('recDiagnosticoConteudo');c.hidden=!c.hidden;if(!c.hidden)await carregarDiagnosticoXml();};
  }
})();
