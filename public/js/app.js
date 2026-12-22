function lerJsonLocal(chave, fallback) {
  try {
    const raw = localStorage.getItem(chave);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch (_) {
    return fallback;
  }
}

const state = {
  token: localStorage.getItem('mb_token'),
  usuario: null,
  setores: [],
  setorAtual: null,
  quadro: null,
  view: 'home',
  module: 'home',
  dashboardFilters: { periodo: '90', setor_id: '', responsavel: '', calendario_mes: new Date().toISOString().slice(0, 7) },
  dashboardData: null,
  osData: null,
  usuarios: [],
  minhasData: { tarefas: [], os: [] },
  osPages: {
    recebidos: 1,
    execucao: 1,
    pendencias: 1,
    concluidos: 1
  },
  osFilters: { busca: '', status: '', prioridade: '', responsavel: '', periodo: '30' },
  cache: { dashboard: new Map(), quadros: new Map() },
  pending: { dashboard: null, setor: null },
  renderTimer: null,
  configTab: 'usuarios',
  modulosAcesso: [],
  almoxView: 'dashboard',
  almoxItens: [],
  almoxHistorico: [],
  galpaoView: 'dashboard',
  galpaoProdutos: [],
  rhView: 'dashboard',
  rhTipos: [],
  rhResponsaveis: [],
  produtosGzResultados: [],
  produtosGzFiltro: { ordem: "az", situacao: "todos", promocao: "todas", estoque: "todos", precoMin: "", precoMax: "" },
  produtosGzPesquisa: "",
  produtoGzAtual: null,
  cartazesView: 'rapido',
  cartazProduto: null,
  cartazDraft: null,
  cartazModelo: 'normal',
  cartazFila: lerJsonLocal('mb_cartazes_fila', []),
  cartazImpressaoTamanho: 'pequena',
  cartazImpressaoPagina: 0,
  cartazImpressaoPaginas: lerJsonLocal('mb_cartazes_impressao_paginas', [])
};

const CACHE_TTL = 60 * 1000;

const $ = (id) => document.getElementById(id);

function debounce(fn, delay = 250) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

function isFresh(entry) {
  return entry && (Date.now() - entry.createdAt) < CACHE_TTL;
}

function setLoading(message = 'Carregando...') {
  const box = $('pageLoading');
  if (!box) return;
  box.querySelector('span').textContent = message;
  box.classList.remove('hidden');
}

function clearLoading() {
  const box = $('pageLoading');
  if (box) box.classList.add('hidden');
}

function scheduleRender(fn) {
  if (state.renderTimer) cancelAnimationFrame(state.renderTimer);
  state.renderTimer = requestAnimationFrame(() => {
    state.renderTimer = null;
    fn();
  });
}

function invalidateDashboard() {
  state.cache.dashboard.clear();
}

function invalidateSetor(id = state.setorAtual?.id) {
  if (id) state.cache.quadros.delete(String(id));
  invalidateDashboard();
}

function api(path, options = {}) {
  return fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      ...(options.headers || {})
    }
  }).then(async (res) => {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Erro na requisição');
    return data;
  });
}


async function baixarArquivoAutenticado(path, nomeFallback) {
  const res = await fetch(path, {
    headers: {
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {})
    }
  });

  if (!res.ok) {
    let mensagem = 'Não foi possível gerar o relatório.';
    try {
      const data = await res.json();
      mensagem = data?.error || mensagem;
    } catch (_) {}
    throw new Error(mensagem);
  }

  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') || '';
  const match = cd.match(/filename="?([^";]+)"?/i);
  const nome = match?.[1] || nomeFallback;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

window.galpaoBaixarEstoque = async formato => {
  const tipo = String(formato || '').toLowerCase();
  const ext = tipo === 'pdf' ? 'pdf' : 'xlsx';
  try {
    setLoading(`Gerando relatório ${ext.toUpperCase()} do estoque...`);
    await baixarArquivoAutenticado(`/api/galpao/estoque/relatorio.${ext}`, `estoque-galpao.${ext}`);
  } catch (e) {
    alert(e.message);
  } finally {
    clearLoading();
  }
};

function apiForm(path, formData, options = {}) {
  return fetch(path, {
    method: options.method || 'POST',
    headers: { ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}) },
    body: formData
  }).then(async (res) => {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Erro na requisição');
    return data;
  });
}

function showApp() {
  $('loginScreen').classList.add('hidden');
  $('app').classList.remove('hidden');
}

function showLogin() {
  $('app').classList.add('hidden');
  $('loginScreen').classList.remove('hidden');
}


function temAcessoModulo(codigo) {
  if (String(state.usuario?.perfil || '').toLowerCase() === 'administrador_principal') return true;
  return (state.modulosAcesso || state.usuario?.modulos || []).includes(codigo);
}

function exigirModulo(codigo, nome) {
  if (temAcessoModulo(codigo)) return true;
  alert(`Seu usuário não possui acesso ao módulo ${nome}.`);
  abrirHome();
  return false;
}

function configurarMenuPorPerfil() {
  const perfil = String(state.usuario?.perfil || '').toLowerCase();
  const isManager = ['administrador_principal', 'administrador', 'gerente', 'encarregado'].includes(perfil);
  const atividades = temAcessoModulo('atividades');
  const os = temAcessoModulo('os') && isManager;
  const admin = temAcessoModulo('administracao') && isManager;
  const almox = temAcessoModulo('almoxarifado');
  const solMateriais=temAcessoModulo('solicitacoes_materiais');
  const galpao = temAcessoModulo('galpao');
  const pedidosGalpao = temAcessoModulo('pedidos_galpao');
  const rh = temAcessoModulo('rh');
  const recebimento = temAcessoModulo('recebimento');
  const cpd = temAcessoModulo('cpd');
  const orcamentos = temAcessoModulo('orcamentos');
  const pitstop = temAcessoModulo('pitstop');
  const manairaRotas = temAcessoModulo('manaira_rotas');
  const ecommerceProd = temAcessoModulo('ecommerce_produtividade');
  const scanntech = temAcessoModulo('scanntech');
  const transferenciasAvaria=temAcessoModulo('transferencias_avaria');
  const onlineBoletos=temAcessoModulo('online_boletos');
  const financeiroBoletos=temAcessoModulo('financeiro_boletos');
  const pontosExtras = temAcessoModulo('pontos_extras');
  const pontosSazonais = temAcessoModulo('pontos_sazonais');
  const conferenciaDiaria = temAcessoModulo('conferencia_diaria');
  const conferenciaAbastecimento = temAcessoModulo('conferencia_abastecimento');
  const marketing = temAcessoModulo('marketing');
  const produtosGz = temAcessoModulo('consulta_produtos');
  const monitorVendas = temAcessoModulo('monitor_vendas');
  const cartazes = temAcessoModulo('cartazes');

  $('btnDashboard')?.classList.toggle('hidden', !atividades);
  $('btnMinhas')?.classList.toggle('hidden', !atividades);
  $('btnOS')?.classList.toggle('hidden', !os);
  $('btnConfig')?.classList.toggle('hidden', !admin);
  $('btnNovoSetor')?.classList.toggle('hidden', !atividades || !isManager);
  $('setoresList')?.classList.toggle('hidden', !atividades);
  $('cardAtividades')?.classList.toggle('hidden', !atividades);
  $('cardOS')?.classList.toggle('hidden', !os);
  $('cardAdmin')?.classList.toggle('hidden', !admin);
  $('cardAlmoxarifado')?.classList.toggle('hidden', !almox);
  $('cardSolicitacoesMateriais')?.classList.toggle('hidden', !solMateriais);
  $('cardGalpao')?.classList.toggle('hidden', !galpao);
  $('cardManairaIa')?.classList.toggle('hidden', perfil !== 'administrador_principal');
  $('manairaIaFloating')?.classList.toggle('hidden', perfil !== 'administrador_principal');
  $('cardPedidosGalpao')?.classList.toggle('hidden', !pedidosGalpao);
  $('cardRH')?.classList.toggle('hidden', !rh);
  $('cardRecebimento')?.classList.toggle('hidden', !recebimento);
  $('cardCpd')?.classList.toggle('hidden', !cpd);
  $('cardOrcamentos')?.classList.toggle('hidden', !orcamentos);
  $('cardPitstop')?.classList.toggle('hidden', !pitstop);
  $('cardManairaRotas')?.classList.toggle('hidden', !manairaRotas);
  $('cardEcommerceProd')?.classList.toggle('hidden', !ecommerceProd);
  $('cardScanntech')?.classList.toggle('hidden', !scanntech);
  $('cardTransferenciasAvaria')?.classList.toggle('hidden', !transferenciasAvaria);
  $('cardOnlineBoletos')?.classList.toggle('hidden', !onlineBoletos);
  $('cardFinanceiroBoletos')?.classList.toggle('hidden', !financeiroBoletos);
  $('cardPontosExtras')?.classList.toggle('hidden', !pontosExtras);
  $('cardPontosSazonais')?.classList.toggle('hidden', !pontosSazonais);
  $('cardConferenciaDiaria')?.classList.toggle('hidden', !conferenciaDiaria);
  $('cardConferenciaAbastecimento')?.classList.toggle('hidden', !conferenciaAbastecimento);
  $('cardMarketing')?.classList.toggle('hidden', !marketing);
  $('cardProdutosGz')?.classList.toggle('hidden', !produtosGz);
  $('cardMonitorSemVendas')?.classList.toggle('hidden', !monitorVendas);
  $('btnProdutosGzConsulta')?.classList.toggle('hidden', !produtosGz);
  $('btnProdutosGzLote')?.classList.toggle('hidden', !produtosGz);
  $('btnMonitorSemVendas')?.classList.toggle('hidden', !monitorVendas);
  $('cardCartazes')?.classList.toggle('hidden', !cartazes);
  $('btnGalpaoImportar')?.classList.toggle('hidden', state.usuario?.perfil !== 'administrador_principal');
}

function statusClass(status) {
  return 'status-' + (status || 'Não iniciado').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll(' ', '-');
}

function priorityClass(priority) {
  return 'priority-' + (priority || 'Média').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function fmtDate(date) {
  if (!date) return '-';
  const [y, m, d] = String(date).split('-');
  return d && m && y ? `${d}/${m}/${y}` : date;
}

function taskMatchesPeriod(t, periodo) {
  if (!periodo || periodo === 'todos') return true;
  if (!t.prazo) return false;
  const prazo = String(t.prazo).slice(0, 10);
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  if (periodo === 'hoje') return prazo === today;
  const d = new Date(prazo + 'T00:00:00');
  if (periodo === 'mes') return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  if (periodo === 'semana') {
    const start = new Date(now);
    const day = start.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    start.setDate(start.getDate() + diff);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);
    return d >= start && d <= end;
  }
  return true;
}

function currentBoardPdfParams() {
  const params = new URLSearchParams();
  if (state.token) params.set('token', state.token);
  const busca = $('busca')?.value?.trim();
  const status = $('filtroStatus')?.value;
  const periodo = $('filtroPeriodo')?.value || 'todos';
  if (busca) params.set('busca', busca);
  if (status) params.set('status', status);
  params.set('periodo', periodo);
  return params.toString();
}

function fmtDateTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function escapeHtml(text) {
  return String(text || '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
}

function setModule(module) {
  // Módulos que não alteravam a URL também precisam ter retorno pelo Android.
  const implicitRoutes = new Set(['pontos-extras','pontos-sazonais','conferencia-diaria','conferencia-abastecimento','marketing','manaira-rotas','ecommerce-produtividade','transferencias-avaria','online-boletos','financeiro-boletos','scanntech']);
  if (implicitRoutes.has(module) && typeof window.boardNavigate === 'function') window.boardNavigate('#' + module);
  state.module = module;
  $('activityMenu')?.classList.toggle('hidden', module !== 'atividades');
  $('osMenu')?.classList.toggle('hidden', module !== 'os');
  $('adminMenu')?.classList.toggle('hidden', module !== 'admin');
  $('almoxMenu')?.classList.toggle('hidden', module !== 'almoxarifado');
  $('galpaoMenu')?.classList.toggle('hidden', module !== 'galpao');
  $('manairaIaMenu')?.classList.toggle('hidden', module !== 'manaira-ia');
  $('pedidosGalpaoMenu')?.classList.toggle('hidden', module !== 'pedidos-galpao');
  $('rhMenu')?.classList.toggle('hidden', module !== 'rh');
  $('recebimentoMenu')?.classList.toggle('hidden', module !== 'recebimento');
  $('cpdMenu')?.classList.toggle('hidden', module !== 'cpd');
  $('orcamentosMenu')?.classList.toggle('hidden', module !== 'orcamentos');
  $('pitstopMenu')?.classList.toggle('hidden', module !== 'pitstop');
  $('manairaRotasMenu')?.classList.toggle('hidden', module !== 'manaira-rotas');
  $('ecommerceProdMenu')?.classList.toggle('hidden', module !== 'ecommerce-produtividade');
  $('scanntechMenu')?.classList.toggle('hidden', module !== 'scanntech');
  $('transferenciasAvariaMenu')?.classList.toggle('hidden', module !== 'transferencias-avaria');
  $('onlineBoletosMenu')?.classList.toggle('hidden', module !== 'online-boletos');
  $('financeiroBoletosMenu')?.classList.toggle('hidden', module !== 'financeiro-boletos');
  $('pontosExtrasMenu')?.classList.toggle('hidden', module !== 'pontos-extras');
  $('pontosSazonaisMenu')?.classList.toggle('hidden', module !== 'pontos-sazonais');
  $('conferenciaDiariaMenu')?.classList.toggle('hidden', module !== 'conferencia-diaria');
  $('conferenciaAbastecimentoMenu')?.classList.toggle('hidden', module !== 'conferencia-abastecimento');
  $('marketingMenu')?.classList.toggle('hidden', module !== 'marketing');
  $('produtosGzMenu')?.classList.toggle('hidden', module !== 'produtos-gz');
  $('cartazesMenu')?.classList.toggle('hidden', module !== 'cartazes');
  $('btnHome')?.classList.toggle('active', module === 'home');
  const labels = { home: 'Central de módulos', atividades: 'Módulo Atividades', os: 'Módulo Ordem de Serviço', admin: 'Administração', almoxarifado: 'Módulo Almoxarifado', galpao: 'Módulo Galpão', 'pedidos-galpao': 'Pedidos ao Galpão', rh: 'Módulo Recursos Humanos', recebimento: 'Módulo Recebimento', cpd: 'Módulo CPD', orcamentos: 'Orçamentos', pitstop: 'Pit Stop', 'manaira-rotas': 'Manaíra Rotas', 'ecommerce-produtividade': 'Produtividade E-commerce', scanntech: 'Scanntech', 'transferencias-avaria':'Prevenção e Avaria', 'online-boletos':'Online', 'financeiro-boletos':'Financeiro', 'pontos-extras': 'Pontos Extras', 'pontos-sazonais': 'Pontos Sazonais', 'conferencia-diaria': 'Conferência Diária', 'conferencia-abastecimento':'Conferência de Abastecimento', marketing: 'Marketing · Protótipo', 'produtos-gz': 'Consulta de Produtos', cartazes: 'Módulo Cartazes', 'manaira-ia': 'Manaíra IA' };
  if ($('moduleLabel')) $('moduleLabel').textContent = labels[module] || 'Manaíra Board';
}

function setView(view) {
  if (state.view==='conferencia-abastecimento' && view!==state.view) window.sairConferenciaAbastecimento?.();
  if (state.view === 'produtos-gz' && view !== 'produtos-gz' && $('prodGzForm')) window.ManairaBarcodeCamera?.close();
  state.view = view;
  const isHome = view === 'home';
  const isDashboard = view === 'dashboard';
  const isBoard = view === 'board';
  const isOS = view === 'os';
  const isMinhas = view === 'minhas';
  const isConfig = view === 'config';
  const isAlmox = view === 'almoxarifado';
  const isGalpao = view === 'galpao';
  const isManairaIa = view === 'manaira-ia';
  const isPedidosGalpao = view === 'pedidos-galpao';
  const isRH = view === 'rh';
  const isRecebimento = view === 'recebimento' || view === 'cpd';
  const isOrcamentos = view === 'orcamentos';
  const isPitstop = view === 'pitstop';
  const isManairaRotas = view === 'manaira-rotas';
  const isEcommerceProd = view === 'ecommerce-produtividade';
  const isScanntech = view === 'scanntech';
  const isTransferenciasAvaria=view==='transferencias-avaria';
  const isSolicitacoesBoletos=view==='online-boletos'||view==='financeiro-boletos';
  const isPontosExtras = view === 'pontos-extras';
  const isPontosSazonais = view === 'pontos-sazonais';
  const isConferenciaDiaria = view === 'conferencia-diaria';
  const isMarketing = view === 'marketing';
  const isProdutosGz = view === 'produtos-gz';
  const isCartazes = view === 'cartazes';
  $('homePanel')?.classList.toggle('hidden', !isHome);
  $('dashboard').classList.toggle('hidden', !isDashboard);
  $('board').classList.toggle('hidden', !isBoard);
  $('osPanel')?.classList.toggle('hidden', !isOS);
  $('minhasPanel')?.classList.toggle('hidden', !isMinhas);
  $('configPanel')?.classList.toggle('hidden', !isConfig);
  $('almoxPanel')?.classList.toggle('hidden', !isAlmox);
  $('galpaoPanel')?.classList.toggle('hidden', !isGalpao);
  $('manairaIaPanel')?.classList.toggle('hidden', !isManairaIa);
  $('pedidosGalpaoPanel')?.classList.toggle('hidden', !isPedidosGalpao);
  $('rhPanel')?.classList.toggle('hidden', !isRH);
  $('recebimentoPanel')?.classList.toggle('hidden', !isRecebimento);
  $('orcamentosPanel')?.classList.toggle('hidden', !isOrcamentos);
  $('pitstopPanel')?.classList.toggle('hidden', !isPitstop);
  $('manairaRotasPanel')?.classList.toggle('hidden', !isManairaRotas);
  $('ecommerceProdPanel')?.classList.toggle('hidden', !isEcommerceProd);
  $('scanntechPanel')?.classList.toggle('hidden', !isScanntech);
  $('transferenciasAvariaPanel')?.classList.toggle('hidden', !isTransferenciasAvaria);
  $('solicitacoesBoletosPanel')?.classList.toggle('hidden', !isSolicitacoesBoletos);
  $('pontosExtrasPanel')?.classList.toggle('hidden', !isPontosExtras);
  $('pontosSazonaisPanel')?.classList.toggle('hidden', !isPontosSazonais);
  $('conferenciaDiariaPanel')?.classList.toggle('hidden', !isConferenciaDiaria);
  $('conferenciaAbastecimentoPanel')?.classList.toggle('hidden', view !== 'conferencia-abastecimento');
  $('marketingPanel')?.classList.toggle('hidden', !isMarketing);
  $('produtosGzPanel')?.classList.toggle('hidden', !isProdutosGz);
  $('cartazesPanel')?.classList.toggle('hidden', !isCartazes);
  $('printFooter').classList.toggle('hidden', isHome || isCartazes);
  $('btnDashboard').classList.toggle('active', isDashboard);
  $('btnOS')?.classList.toggle('active', isOS);
  $('btnMinhas')?.classList.toggle('active', isMinhas);
  $('btnConfig')?.classList.toggle('active', isConfig);
  $('btnAlmoxDashboard')?.classList.remove('active');
  if (isAlmox) $('btnAlmoxDashboard')?.classList.add('active');

  ['btnGalpaoDashboard', 'btnGalpaoValidades', 'btnGalpaoImportar', 'btnGalpaoAjustes']
    .forEach(id => $(id)?.classList.remove('active'));

  const galpaoBtn = {
    dashboard: 'btnGalpaoDashboard',
    validades: 'btnGalpaoValidades',
    importar: 'btnGalpaoImportar',
    ajustes: 'btnGalpaoAjustes'
  }[state.galpaoView];

  if (isGalpao && galpaoBtn) {
    $(galpaoBtn)?.classList.add('active');
  }

  ['btnRhDashboard', 'btnRhSolicitacoes', 'btnRhTipos']
    .forEach(id => $(id)?.classList.remove('active'));

  const rhBtn = {
    dashboard: 'btnRhDashboard',
    solicitacoes: 'btnRhSolicitacoes',
    tipos: 'btnRhTipos'
  }[state.rhView];

  if (isRH && rhBtn) {
    $(rhBtn)?.classList.add('active');
  }


  $('btnExcluirSetor').classList.toggle('hidden', !isBoard);
  $('btnCompartilharSetor')?.classList.toggle('hidden', !isBoard);
  $('btnNovoGrupo').style.display = isBoard ? '' : 'none';
  $('btnNovaTarefa').style.display = isBoard ? '' : 'none';
  $('busca').style.display = isBoard ? '' : 'none';
  $('filtroStatus').style.display = isBoard ? '' : 'none';
  $('filtroPeriodo').style.display = isBoard ? '' : 'none';
  $('btnPdfSetor').style.display = isBoard ? '' : 'none';
  document.querySelector('.filters')?.classList.toggle('hidden', !isBoard);
  document.querySelector('.topbar')?.classList.toggle('hidden', isHome);
}

// V74.54: o Android deve voltar do módulo para a Central de módulos.
// Entrar num módulo cria uma entrada no histórico; trocar abas apenas substitui a URL.
function boardNavigate(hash) {
  if (location.hash === hash) return;
  if (location.hash === '#consulta-produtos') window.ManairaBarcodeCamera?.close();
  const old = location.hash || '#inicio';
  const grouping = h => h.replace(/^#/, '').split(/[\/-]/)[0];
  if (hash !== '#inicio' && (old === '#inicio' || grouping(old) !== grouping(hash))) {
    // Se o Board foi aberto diretamente pelo link do módulo, garante um retorno para #inicio.
    if (!location.hash) history.replaceState({mbHome:true}, '', '#inicio');
    history.pushState({mbRoute:true}, '', hash);
  } else {
    history.replaceState({mbRoute:true}, '', hash);
  }
}
window.boardNavigate = boardNavigate;
let boardRestoring = false;
window.addEventListener('popstate', () => {
  if (!state.token || boardRestoring) return;
  boardRestoring = true;
  try {
    const hash = location.hash || '#inicio';
    if (hash === '#inicio') abrirHome();
    else if (hash.startsWith('#almoxarifado') && temAcessoModulo('almoxarifado')) {
      const sub = hash.split('/')[1] || 'dashboard';
      entrarAlmoxarifado();
      abrirAlmoxarifado(sub);
    } else if (hash === '#pitstop') window.abrirPitstop?.();
    else if (hash === '#recebimento') window.abrirRecebimento?.();
    else if (hash === '#cpd') window.abrirCpd?.();
    else if (hash === '#atividades') entrarAtividades();
    else if (hash === '#ordens-servico') entrarOS();
    else if (hash === '#administracao') entrarAdmin();
    else if (hash === '#galpao') entrarGalpao();
    else if (hash === '#rh') entrarRH();
    else if (hash === '#conferencia-abastecimento' && temAcessoModulo('conferencia_abastecimento')) window.abrirConferenciaAbastecimento?.();
    else if (hash === '#cartazes') entrarCartazes?.('rapido');
    else abrirHome();
  } finally { boardRestoring = false; }
});

function abrirHome() {
  state.setorAtual = null;
  setModule('home');
  setView('home');
  renderSetores();
  if ($('homeUserName')) $('homeUserName').textContent = (state.usuario?.nome || 'usuário').split(' ')[0];
  boardNavigate('#inicio');
}

function entrarAtividades() {
  if (!exigirModulo('atividades', 'Atividades')) return;
  setModule('atividades');
  boardNavigate('#atividades');
  return abrirDashboard(true);
}

function entrarOS() {
  if (!exigirModulo('os', 'Ordem de Serviço')) return;
  setModule('os');
  boardNavigate('#ordens-servico');
  return abrirOS();
}

function entrarAdmin() {
  if (!exigirModulo('administracao', 'Administração')) return;
  setModule('admin');
  boardNavigate('#administracao');
  return abrirConfig();
}

function entrarAlmoxarifado() {
  if (!exigirModulo('almoxarifado', 'Almoxarifado')) return;
  setModule('almoxarifado');
  boardNavigate('#almoxarifado');
  return abrirAlmoxarifado('dashboard');
}

async function init() {
  if (!state.token) return showLogin();
  try {
    state.usuario = await api('/api/me');
    state.modulosAcesso = Array.isArray(state.usuario?.modulos) ? state.usuario.modulos : [];
    $('userName').textContent = state.usuario.nome;
    showApp();
    configurarMenuPorPerfil();
    invalidateDashboard();
    state.cache.quadros.clear();
    if (temAcessoModulo('atividades')) await carregarSetores(false);
    else { state.setores = []; renderSetores(); }
    state.usuarios = await carregarUsuarios();
    if (location.hash.startsWith('#almoxarifado') && temAcessoModulo('almoxarifado')) {
      const sub = location.hash.split('/')[1] || 'dashboard';
      await abrirAlmoxarifado(['dashboard','estoque','entrada','saida','historico','ajustes','uso-interno'].includes(sub) ? sub : 'dashboard');
    } else if (location.hash === '#pontos-sazonais' && temAcessoModulo('pontos_sazonais')) window.abrirPontosSazonais?.();
    else if (location.hash === '#conferencia-abastecimento' && temAcessoModulo('conferencia_abastecimento')) window.abrirConferenciaAbastecimento?.();
    else if (location.hash === '#conferencia-diaria' && temAcessoModulo('conferencia_diaria')) window.abrirConferenciaDiaria?.();
    else if (location.hash === '#marketing' && temAcessoModulo('marketing')) window.abrirMarketing?.();
    else abrirHome();
  } catch {
    localStorage.removeItem('mb_token');
    state.token = null;
    showLogin();
  }
}

async function carregarSetores(openFirst = true) {
  state.setores = await api('/api/setores');
  renderSetores();
  if (openFirst && !state.setorAtual && state.setores.length) {
    await abrirSetor(state.setores[0].id);
  } else if (openFirst && state.setorAtual) {
    await abrirSetor(state.setorAtual.id);
  }
}


async function carregarUsuarios(tipo = '') {
  const qs = tipo ? `?tipo=${encodeURIComponent(tipo)}` : '';
  return api(`/api/usuarios${qs}`);
}

function usuarioOptions(tipo = 'tarefas', selectedId = '') {
  const users = (state.usuarios || []).filter(u => {
    if (!u.ativo) return false;
    if (tipo === 'tarefas') return u.pode_receber_tarefas;
    if (tipo === 'os') return u.pode_receber_os;
    return true;
  });

  return ['<option value="">Selecione um responsável</option>']
    .concat(users.map(u => `<option value="${u.id}" ${String(selectedId || '') === String(u.id) ? 'selected' : ''}>${escapeHtml(u.nome)}${u.setor_nome ? ' • ' + escapeHtml(u.setor_nome) : ''}</option>`))
    .join('');
}

function perfilLabel(perfil) {
  return {
    administrador_principal: 'Administrador Principal',
    administrador: 'Administrador',
    gerente: 'Gerente',
    encarregado: 'Encarregado',
    colaborador: 'Colaborador'
  }[perfil] || perfil || '-';
}

function renderSetores() {
  const nav = $('setoresList');
  nav.innerHTML = '<span class="nav-label">Setores</span>';
  state.setores.forEach(setor => {
    const btn = document.createElement('button');
    btn.className = 'sector-item' + (state.view === 'board' && state.setorAtual?.id === setor.id ? ' active' : '');
    btn.innerHTML = `<span class="color-dot" style="background:${setor.cor}"></span><span>${escapeHtml(setor.nome)}</span>`;
    btn.onclick = () => abrirSetor(setor.id);
    nav.appendChild(btn);
  });
}

async function abrirDashboard(force = false) {
  setModule('atividades');
  setView('dashboard');
  state.setorAtual = null;
  renderSetores();
  $('setorTitulo').textContent = 'Dashboard Geral';
  $('setorDescricao').textContent = 'Visão executiva das tarefas, prazos, setores e responsáveis.';

  const qs = new URLSearchParams(state.dashboardFilters).toString();
  const cached = state.cache.dashboard.get(qs);
  if (!force && isFresh(cached)) {
    state.dashboardData = cached.data;
    scheduleRender(() => renderDashboard(cached.data));
    return;
  }

  try {
    setLoading('Carregando dashboard...');
    const request = api(`/api/dashboard?${qs}`);
    state.pending.dashboard = request;
    const data = await request;
    if (state.pending.dashboard !== request) return;
    state.cache.dashboard.set(qs, { data, createdAt: Date.now() });
    state.dashboardData = data;
    scheduleRender(() => renderDashboard(data));
  } finally {
    clearLoading();
  }
}

async function abrirSetor(id, force = false) {
  const key = String(id);
  const cached = state.cache.quadros.get(key);
  if (!force && isFresh(cached)) {
    state.quadro = cached.data;
    state.setorAtual = state.quadro.setor;
    setView('board');
    $('setorTitulo').textContent = state.setorAtual.nome;
    $('setorDescricao').textContent = state.setorAtual.descricao || 'Quadro de tarefas do setor.';
    atualizarAcoesSetor();
    renderSetores();
    scheduleRender(renderBoard);
    return;
  }

  try {
    setLoading('Carregando setor...');
    const request = api(`/api/setores/${id}/quadro`);
    state.pending.setor = request;
    const data = await request;
    if (state.pending.setor !== request) return;
    state.quadro = data;
    state.setorAtual = state.quadro.setor;
    state.cache.quadros.set(key, { data, createdAt: Date.now() });
    setView('board');
    $('setorTitulo').textContent = state.setorAtual.nome;
    $('setorDescricao').textContent = state.setorAtual.descricao || 'Quadro de tarefas do setor.';
    atualizarAcoesSetor();
    renderSetores();
    scheduleRender(renderBoard);
  } finally {
    clearLoading();
  }
}

function percent(done, total) {
  if (!total) return 0;
  return Math.round((Number(done || 0) / Number(total || 0)) * 100);
}

function maxValue(items, key) {
  return Math.max(1, ...(items || []).map(item => Number(item[key] || 0)));
}

function isOverdue(item) {
  if (!item.prazo || item.status === 'Feito') return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(`${item.prazo}T00:00:00`);
  return due < today;
}

function quickCount(data, key) {
  return (data.quickLists?.[key] || []).length;
}

function renderDashboard(data) {
  const t = data.totalizadores || {};
  const dashboard = $('dashboard');
  const maxMes = maxValue(data.tarefasPorMes, 'criadas');
  const maxResp = maxValue(data.porResponsavel, 'total');
  const setorOptions = ['<option value="">Todos os setores</option>']
    .concat(state.setores.map(s => `<option value="${s.id}" ${String(state.dashboardFilters.setor_id) === String(s.id) ? 'selected' : ''}>${escapeHtml(s.nome)}</option>`))
    .join('');

  dashboard.innerHTML = `
    <div class="dashboard-toolbar">
      <div>
        <strong>Filtros rápidos</strong>
        <span>Use para enxergar gargalos sem entrar em cada setor.</span>
      </div>
      <div class="dashboard-filters">
        <select id="dashSetor">${setorOptions}</select>
        <input id="dashResponsavel" placeholder="Filtrar responsável" value="${escapeHtml(state.dashboardFilters.responsavel || '')}">
        <select id="dashPeriodo">
          ${[['30', '30 dias'], ['90', '90 dias'], ['180', '180 dias'], ['365', '12 meses']].map(([v, l]) => `<option value="${v}" ${String(state.dashboardFilters.periodo) === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
        <button onclick="aplicarFiltrosDashboard()">Aplicar</button>
        <button onclick="limparFiltrosDashboard()">Limpar</button>
      </div>
    </div>

    <div class="quick-grid">
      <button onclick="abrirListaRapida('atrasadas')"><strong>${t.atrasadas || 0}</strong><span>Atrasadas</span></button>
      <button onclick="abrirListaRapida('hoje')"><strong>${t.vencem_hoje || 0}</strong><span>Vencem hoje</span></button>
      <button onclick="abrirListaRapida('semana')"><strong>${t.proximos_7_dias || 0}</strong><span>Próx. 7 dias</span></button>
      <button onclick="abrirListaRapida('alta')"><strong>${quickCount(data, 'alta')}</strong><span>Alta prioridade</span></button>
      <button onclick="abrirListaRapida('semResponsavel')"><strong>${quickCount(data, 'semResponsavel')}</strong><span>Sem responsável</span></button>
    </div>

    <div class="kpi-grid v2">
      <div class="kpi-card"><span>Total de tarefas</span><strong>${t.total || 0}</strong><small>Todos os setores filtrados</small></div>
      <div class="kpi-card"><span>Em aberto</span><strong>${t.abertas || 0}</strong><small>Pendentes de execução</small></div>
      <div class="kpi-card danger"><span>Atrasadas</span><strong>${t.atrasadas || 0}</strong><small>Prazo vencido</small></div>
      <div class="kpi-card success"><span>Conclusão geral</span><strong>${t.taxa_conclusao || 0}%</strong><small>${t.concluidas || 0} concluídas</small></div>
      <div class="kpi-card success"><span>Concluídas na semana</span><strong>${t.concluidas_semana || 0}</strong><small>Entregas recentes</small></div>
    </div>

    <div class="dash-grid">
      <section class="dash-panel wide">
        <div class="panel-head"><h2>Tarefas por mês</h2><button onclick="window.print()">🖨️ Imprimir</button></div>
        <div class="month-chart">
          ${(data.tarefasPorMes || []).map(m => {
    const h = Math.max(8, Math.round((Number(m.criadas || 0) / maxMes) * 100));
    const doneH = Math.max(4, Math.round((Number(m.concluidas || 0) / maxMes) * 100));
    const label = String(m.mes || '').split('-').reverse().join('/');
    return `<div class="month-col" title="${label}: ${m.criadas} criadas, ${m.concluidas} concluídas">
              <div class="month-bars"><span style="height:${h}%"></span><i style="height:${doneH}%"></i></div>
              <small>${label}</small>
            </div>`;
  }).join('') || '<p class="empty">Sem dados no período selecionado.</p>'}
        </div>
        <div class="chart-legend"><span>Criadas</span><span>Concluídas</span></div>
      </section>

      <section class="dash-panel wide">
        <h2>Produtividade por setor</h2>
        <div class="bar-list">
          ${(data.porSetor || []).map(s => {
    const p = Number(s.taxa_conclusao || percent(s.concluidas, s.total));
    return `<div class="bar-row" onclick="abrirSetor(${s.id})">
              <div class="bar-info"><strong>${escapeHtml(s.nome)}</strong><span>${s.total || 0} total • ${s.abertas || 0} abertas • ${s.atrasadas || 0} atrasadas • ${p}% concluído</span></div>
              <div class="bar-track"><div style="width:${p}%; background:${s.cor || '#2563eb'}"></div></div>
            </div>`;
  }).join('') || '<p class="empty">Nenhum setor com tarefas ainda.</p>'}
        </div>
      </section>

      <section class="dash-panel">
        <h2>Status das tarefas</h2>
        <div class="status-list">
          ${(data.porStatus || []).map(s => `<div><span class="badge ${statusClass(s.status)}">${escapeHtml(s.status)}</span><strong>${s.total}</strong></div>`).join('') || '<p class="empty">Sem tarefas cadastradas.</p>'}
        </div>
      </section>

      <section class="dash-panel">
        <h2>Produtividade por responsável</h2>
        <div class="responsavel-list">
          ${(data.porResponsavel || []).map(r => {
    const p = Number(r.taxa_conclusao || 0);
    return `<div class="resp-row">
              <div><strong>${escapeHtml(r.responsavel)}</strong><span>${r.total} total • ${r.abertas} abertas • ${r.atrasadas} atrasadas</span></div>
              <b>${p}%</b>
              <div class="mini-track"><i style="width:${p}%"></i></div>
            </div>`;
  }).join('') || '<p class="empty">Sem responsáveis informados.</p>'}
        </div>
      </section>

      <section class="dash-panel wide">
        <div class="calendar-titlebar"><h2>Agenda do mês</h2><div class="calendar-nav"><button type="button" onclick="mudarMesCalendario(-1)" title="Mês anterior">‹</button><strong id="calendarMonthLabel">${nomeMes(state.dashboardFilters.calendario_mes)}</strong><button type="button" onclick="mudarMesCalendario(1)" title="Próximo mês">›</button><button type="button" class="today-btn" onclick="irMesAtual()">Hoje</button></div></div>
        <div id="calendarContent">${renderCalendar(data.calendario || [], state.dashboardFilters.calendario_mes)}</div>
      </section>

      <section class="dash-panel wide">
        <h2>Próximos vencimentos</h2>
        ${renderTaskTable(data.proximosPrazos || [], true)}
      </section>

      <section class="dash-panel wide">
        <h2>Últimas movimentações</h2>
        <table class="dash-table">
          <thead><tr><th>Tarefa</th><th>Setor</th><th>Grupo</th><th>Responsável</th><th>Status</th><th>Atualização</th></tr></thead>
          <tbody>
            ${(data.ultimasAtividades || []).map(item => `<tr>
              <td>${escapeHtml(item.titulo)}</td>
              <td>${escapeHtml(item.setor)}</td>
              <td>${escapeHtml(item.grupo)}</td>
              <td>${escapeHtml(item.responsavel || '-')}</td>
              <td><span class="badge ${statusClass(item.status)}">${escapeHtml(item.status)}</span></td>
              <td>${fmtDateTime(item.atualizado_em)}</td>
            </tr>`).join('') || '<tr><td colspan="6" class="empty">Nenhuma movimentação.</td></tr>'}
          </tbody>
        </table>
      </section>
    </div>
  `;
}

function renderTaskTable(items, showStatus = false) {
  return `<table class="dash-table">
    <thead><tr><th>Tarefa</th><th>Setor</th><th>Grupo</th><th>Responsável</th><th>Prioridade</th><th>Prazo</th>${showStatus ? '<th>Status</th>' : ''}</tr></thead>
    <tbody>
      ${items.map(item => `<tr class="${isOverdue(item) ? 'overdue-row' : ''}">
        <td>${escapeHtml(item.titulo)}</td>
        <td>${escapeHtml(item.setor)}</td>
        <td>${escapeHtml(item.grupo || '-')}</td>
        <td>${escapeHtml(item.responsavel || '-')}</td>
        <td><span class="badge ${priorityClass(item.prioridade)}">${escapeHtml(item.prioridade)}</span></td>
        <td>${fmtDate(item.prazo)}</td>
        ${showStatus ? `<td><span class="badge ${statusClass(item.status)}">${escapeHtml(item.status)}</span></td>` : ''}
      </tr>`).join('') || `<tr><td colspan="${showStatus ? 7 : 6}" class="empty">Nenhuma tarefa encontrada.</td></tr>`}
    </tbody>
  </table>`;
}

function nomeMes(ym) {
  const [y, m] = String(ym || '').split('-').map(Number);
  return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1)).replace(/^./, c => c.toUpperCase());
}

async function carregarMesAgenda() {
  const content = $('calendarContent');
  const label = $('calendarMonthLabel');
  if (!content) return;
  const mes = state.dashboardFilters.calendario_mes;
  if (label) label.textContent = nomeMes(mes);
  content.classList.add('calendar-loading');
  try {
    const params = new URLSearchParams({ mes });
    if (state.dashboardFilters.setor_id) params.set('setor_id', state.dashboardFilters.setor_id);
    if (state.dashboardFilters.responsavel) params.set('responsavel', state.dashboardFilters.responsavel);
    const data = await api(`/api/agenda?${params.toString()}`);
    if (state.dashboardData) state.dashboardData.calendario = data.calendario || [];
    content.innerHTML = renderCalendar(data.calendario || [], mes);
  } catch (err) {
    content.innerHTML = '<p class="empty">Não foi possível carregar este mês.</p>';
    throw err;
  } finally {
    content.classList.remove('calendar-loading');
  }
}

window.mudarMesCalendario = async (delta) => {
  const [y, m] = state.dashboardFilters.calendario_mes.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  state.dashboardFilters.calendario_mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  await carregarMesAgenda();
};
window.irMesAtual = async () => {
  state.dashboardFilters.calendario_mes = new Date().toISOString().slice(0, 7);
  await carregarMesAgenda();
};

function renderCalendar(items, ym) {
  const now = new Date();
  const [year, month1] = String(ym || new Date().toISOString().slice(0, 7)).split('-').map(Number);
  const month = month1 - 1;
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const byDay = {};
  items.forEach(item => { const day = Number(String(item.prazo || '').slice(8, 10)); if (day) { (byDay[day] ||= []).push(item); } });
  const cells = [];
  for (let i = 0; i < first.getDay(); i++) cells.push('<div class="cal-cell muted"></div>');
  for (let day = 1; day <= last.getDate(); day++) {
    const dayItems = byDay[day] || [];
    const date = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const isToday = day === now.getDate() && month === now.getMonth() && year === now.getFullYear();
    const visibleItems = dayItems.slice(0, 3);
    cells.push(`<div class="cal-cell ${isToday ? 'today' : ''}" onclick="novoLancamentoAgenda('${date}', event)"><strong>${day}</strong><div class="cal-items">${visibleItems.map(item => `<button type="button" class="cal-task ${item.tipo === 'lembrete' ? 'reminder' : (isOverdue(item) ? 'late' : '')}" onclick="abrirItemAgenda(${item.id},'${item.tipo}',event)" title="${escapeHtml(item.titulo)}"><span class="cal-task-text">${item.horario_inicio ? String(item.horario_inicio).slice(0, 5) + ' ' : ''}${escapeHtml(item.titulo)}</span></button>`).join('')}${dayItems.length > 3 ? `<button type="button" class="cal-more" onclick="verItensDoDia('${date}',event)">+${dayItems.length - 3} ${dayItems.length - 3 === 1 ? 'item' : 'itens'}</button>` : ''}</div></div>`);
  }
  return `<div class="calendar-wrap"><div class="calendar-week"><span>Dom</span><span>Seg</span><span>Ter</span><span>Qua</span><span>Qui</span><span>Sex</span><span>Sáb</span></div><div class="calendar-grid">${cells.join('')}</div></div>`;
}

window.verItensDoDia = (data, event) => {
  event?.stopPropagation();
  const items = (state.dashboardData?.calendario || []).filter(x => String(x.prazo || '').slice(0, 10) === data);
  openModal(`Agenda • ${fmtDate(data)}`, `<div class="day-agenda-list">${items.map(item => `<button type="button" class="day-agenda-item ${item.tipo === 'lembrete' ? 'reminder' : ''}" onclick="abrirItemAgenda(${item.id},'${item.tipo}',event)"><span><b>${item.horario_inicio ? String(item.horario_inicio).slice(0, 5) : '--:--'}</b> ${escapeHtml(item.titulo)}</span><small>${escapeHtml(item.setor || 'Pessoal')} • ${item.tipo === 'lembrete' ? 'Lembrete' : escapeHtml(item.status || 'Atividade')}</small></button>`).join('') || '<p class="empty">Nenhum lançamento neste dia.</p>'}</div>`);
};

window.novoLancamentoAgenda = (data, event) => {
  if (event?.target?.closest('.cal-task')) return;
  openModal('Novo lançamento', `<div class="agenda-choice"><button type="button" class="primary" onclick="novoLembrete('${data}')">Lembrete / compromisso</button><button type="button" onclick="novaAtividadePeloCalendario('${data}')">Atividade</button></div><p class="muted">Escolha se este lançamento é apenas um compromisso da agenda ou uma atividade que precisa ser executada.</p>`);
};
window.novaAtividadePeloCalendario = (data) => { closeModal(); if (!state.setorAtual) { alert('Para criar uma atividade, entre primeiro no setor onde ela será lançada. A data escolhida será mantida.'); return; } tarefaForm({ prazo: data }); };
window.novoLembrete = (data) => {
  const setores = state.setores.map(s => `<option value="${s.id}">${escapeHtml(s.nome)}</option>`).join('');
  openModal('Novo lembrete', `<form id="lembreteForm"><div class="form-grid"><div class="full"><label>Título</label><input name="titulo" required></div><div><label>Data</label><input type="date" name="data" value="${data}" required></div><div><label>Setor</label><select name="setor_id"><option value="">Pessoal / sem setor</option>${setores}</select></div><div><label>Início</label><input type="time" name="horario_inicio"></div><div><label>Fim</label><input type="time" name="horario_fim"></div><div><label>Visibilidade</label><select name="visibilidade"><option value="setor">Meu setor / setor escolhido</option><option value="pessoal">Somente eu</option><option value="todos">Todos com acesso a Atividades</option></select></div><div class="full"><label>Descrição</label><textarea name="descricao" placeholder="Observações do compromisso"></textarea></div></div><div class="modal-actions"><button type="button" onclick="closeModal()">Cancelar</button><button class="primary" type="submit">Salvar lembrete</button></div></form>`);
  $('lembreteForm').onsubmit = async e => { e.preventDefault(); const data = Object.fromEntries(new FormData(e.target)); await api('/api/lembretes', { method: 'POST', body: JSON.stringify(data) }); closeModal(); state.cache.dashboard.clear(); await abrirDashboard(true); };
};
window.abrirItemAgenda = async (id, tipo, event) => { event?.stopPropagation(); if (tipo === 'lembrete') { const item = (state.dashboardData?.calendario || []).find(x => x.tipo === 'lembrete' && Number(x.id) === Number(id)); if (!item) return; openModal('Lembrete', `<div class="task-detail"><h3>${escapeHtml(item.titulo)}</h3><p>${escapeHtml(item.descricao || 'Sem descrição.')}</p><div class="detail-grid"><span><b>Data</b>${fmtDate(item.prazo)}</span><span><b>Horário</b>${item.horario_inicio ? String(item.horario_inicio).slice(0, 5) : '-'}${item.horario_fim ? ' às ' + String(item.horario_fim).slice(0, 5) : ''}</span><span><b>Setor</b>${escapeHtml(item.setor || 'Pessoal')}</span></div></div>`); } else { const t = (state.dashboardData?.calendario || []).find(x => x.tipo === 'tarefa' && Number(x.id) === Number(id)); if (t) alert(`${t.titulo}\nStatus: ${t.status}\nPrazo: ${fmtDate(t.prazo)}`); } };

function renderBoard() {
  const board = $('board');
  const busca = $('busca').value.toLowerCase().trim();
  const filtroStatus = $('filtroStatus').value;
  board.innerHTML = '';

  if (!state.quadro) return;

  const acessoNivel = permissaoNivel(state.quadro?.setor?.permissao);
  const podeCriar = acessoNivel >= 2;
  const podeEditarEstrutura = acessoNivel >= 4;
  const podeGerenciar = acessoNivel >= 4;

  state.quadro.grupos.forEach(grupo => {
    const tarefas = grupo.tarefas.filter(t => {
      const matchBusca = !busca || [t.titulo, t.responsavel, t.observacoes].join(' ').toLowerCase().includes(busca);
      const matchStatus = !filtroStatus || t.status === filtroStatus;
      const matchPeriodo = taskMatchesPeriod(t, $('filtroPeriodo')?.value || 'todos');
      return matchBusca && matchStatus && matchPeriodo;
    });

    const div = document.createElement('div');
    div.className = 'group';
    div.innerHTML = `
      <div class="group-title">
        <div class="group-title-left">
          <span class="group-bar" style="background:${grupo.cor}"></span>
          <span>${escapeHtml(grupo.nome)}</span>
          <small>(${tarefas.length})</small>
        </div>
        <div class="group-actions">
          <button onclick="imprimirGrupoPdf(${grupo.id})">📄 PDF do grupo</button>
          ${podeEditarEstrutura ? `<button onclick="editarGrupo(${grupo.id})">Editar grupo</button>` : ''}
          ${podeGerenciar ? `<button onclick="excluirGrupo(${grupo.id})">Excluir grupo</button>` : ''}
          ${podeCriar ? `<button class="primary" onclick="novaTarefa(${grupo.id})">+ Tarefa</button>` : ''}
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:310px">Tarefa</th>
            <th style="width:150px">Responsável</th>
            <th style="width:150px">Status</th>
            <th style="width:120px">Prioridade</th>
            <th style="width:120px">Prazo</th>
            <th style="width:190px">Cronograma</th>
            <th>Observações</th>
            <th style="width:130px">Ações</th>
          </tr>
        </thead>
        <tbody>
          ${tarefas.length ? tarefas.map(t => `
            <tr>
              <td><span class="task-title" onclick="verTarefa(${t.id})">${escapeHtml(t.titulo)}</span></td>
              <td>${escapeHtml(t.responsavel_nome || t.responsavel || '-')}</td>
              <td><span class="badge ${statusClass(t.status)}">${escapeHtml(t.status)}</span></td>
              <td><span class="badge ${priorityClass(t.prioridade)}">${escapeHtml(t.prioridade)}</span></td>
              <td>${fmtDate(t.prazo)}</td>
              <td>${fmtDate(t.cronograma_inicio)} até ${fmtDate(t.cronograma_fim)}</td>
              <td>${escapeHtml(t.observacoes || '')}</td>
              <td>
                <div class="task-actions">
                  ${(acessoNivel >= 3 || (acessoNivel >= 2 && String(t.criado_por) === String(state.usuario?.id))) ? `<button title="Editar" onclick="editarTarefa(${t.id})">✏️</button>` : ''}
                  ${(acessoNivel >= 4 || (acessoNivel >= 2 && String(t.criado_por) === String(state.usuario?.id))) ? `<button title="Excluir" class="danger" onclick="excluirTarefa(${t.id})">🗑️</button>` : ''}
                </div>
              </td>
            </tr>
          `).join('') : '<tr><td colspan="8" class="empty">Nenhuma tarefa cadastrada neste grupo.</td></tr>'}
        </tbody>
      </table>
      ${podeCriar ? `<button class="add-task-line" onclick="novaTarefa(${grupo.id})">+ Adicionar tarefa</button>` : ''}
    `;
    board.appendChild(div);
  });
}

function openModal(title, body) {
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = body;
  $('modal').classList.remove('hidden');
}

function closeModal() {
  $('modal').classList.add('hidden');
}

function permissaoNivel(p) { return ({ visualizar: 1, criar: 2, editar: 3, gerenciar: 4, proprietario: 5 })[p] || 0; }
function atualizarAcoesSetor() {
  const p = state.setorAtual?.permissao || '';
  const share = $('btnCompartilharSetor');
  if (share) share.classList.toggle('hidden', permissaoNivel(p) < 4);
  $('btnExcluirSetor')?.classList.toggle('hidden', p !== 'proprietario' && state.usuario?.perfil !== 'administrador_principal');
  $('btnNovoGrupo')?.classList.toggle('hidden', permissaoNivel(p) < 4);
  $('btnNovaTarefa')?.classList.toggle('hidden', permissaoNivel(p) < 2);
}

async function compartilharSetor() {
  if (!state.setorAtual) return;
  state.usuarios = await carregarUsuarios('');
  const atuais = await api(`/api/setores/${state.setorAtual.id}/compartilhamentos`);
  const map = new Map(atuais.map(x => [String(x.usuario_id), x]));
  const disponiveis = (state.usuarios || []).filter(u => String(u.id) !== String(state.setorAtual.proprietario_id));
  openModal('Compartilhar setor', `<p class="hint">Defina o acesso de cada funcionário ao setor <strong>${escapeHtml(state.setorAtual.nome)}</strong>.</p>
    <div class="share-list">${disponiveis.map(u => { const a = map.get(String(u.id)); return `<div class="share-row"><div><strong>${escapeHtml(u.nome)}</strong><small>${escapeHtml(perfilLabel(u.perfil))}</small></div><select data-share-user="${u.id}"><option value="">Sem acesso</option><option value="visualizar" ${a?.permissao === 'visualizar' ? 'selected' : ''}>Somente visualizar</option><option value="criar" ${a?.permissao === 'criar' ? 'selected' : ''}>Visualizar e criar</option><option value="editar" ${a?.permissao === 'editar' ? 'selected' : ''}>Editar</option><option value="gerenciar" ${a?.permissao === 'gerenciar' ? 'selected' : ''}>Gerenciar setor</option></select></div>` }).join('') || '<p>Nenhum outro usuário ativo.</p>'}</div><div class="modal-actions"><button onclick="closeModal()">Cancelar</button><button class="primary" id="salvarCompartilhamentos">Salvar</button></div>`);
  $('salvarCompartilhamentos').onclick = async () => { for (const sel of document.querySelectorAll('[data-share-user]')) { const uid = sel.dataset.shareUser, val = sel.value, old = map.get(String(uid)); if (!val && old) await api(`/api/setores/${state.setorAtual.id}/compartilhamentos/${uid}`, { method: 'DELETE' }); else if (val && (!old || old.permissao !== val)) await api(`/api/setores/${state.setorAtual.id}/compartilhamentos`, { method: 'PUT', body: JSON.stringify({ usuario_id: Number(uid), permissao: val }) }); } closeModal(); alert('Compartilhamentos atualizados.'); };
}

function setorForm(setor = {}) {
  openModal(setor.id ? 'Editar setor' : 'Novo setor', `
    <form id="setorForm">
      <label>Nome do setor/quadro</label>
      <input name="nome" value="${escapeHtml(setor.nome || '')}" required>
      <label>Descrição</label>
      <textarea name="descricao">${escapeHtml(setor.descricao || '')}</textarea>
      <label>Cor</label>
      <input name="cor" type="color" value="${setor.cor || '#2563eb'}">
      <div class="modal-actions">
        <button type="button" onclick="closeModal()">Cancelar</button>
        <button class="primary" type="submit">Salvar</button>
      </div>
    </form>
  `);
  $('setorForm').onsubmit = async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    if (setor.id) await api(`/api/setores/${setor.id}`, { method: 'PUT', body: JSON.stringify(data) });
    else await api('/api/setores', { method: 'POST', body: JSON.stringify(data) });
    closeModal();
    invalidateDashboard();
    state.cache.quadros.clear();
    await carregarSetores(false);
    await abrirDashboard(true);
  };
}

function grupoForm(grupo = {}) {
  if (!state.setorAtual) return alert('Selecione um setor primeiro.');
  openModal(grupo.id ? 'Editar grupo' : 'Novo grupo', `
    <form id="grupoForm">
      <label>Nome do grupo</label>
      <input name="nome" value="${escapeHtml(grupo.nome || '')}" required>
      <label>Cor</label>
      <input name="cor" type="color" value="${grupo.cor || '#2563eb'}">
      <div class="modal-actions">
        <button type="button" onclick="closeModal()">Cancelar</button>
        <button class="primary" type="submit">Salvar</button>
      </div>
    </form>
  `);
  $('grupoForm').onsubmit = async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    if (grupo.id) await api(`/api/grupos/${grupo.id}`, { method: 'PUT', body: JSON.stringify(data) });
    else await api('/api/grupos', { method: 'POST', body: JSON.stringify({ ...data, setor_id: state.setorAtual.id }) });
    closeModal();
    invalidateSetor(state.setorAtual.id);
    await abrirSetor(state.setorAtual.id, true);
  };
}

function tarefaForm(tarefa = {}, grupoId = null) {
  if (!state.quadro) return alert('Selecione um setor primeiro.');
  const gruposOptions = state.quadro.grupos.map(g => `<option value="${g.id}" ${(tarefa.grupo_id || grupoId) == g.id ? 'selected' : ''}>${escapeHtml(g.nome)}</option>`).join('');
  const responsavelOptions = usuarioOptions('tarefas', tarefa.responsavel_id || '');
  openModal(tarefa.id ? 'Editar tarefa' : 'Nova tarefa', `
    <form id="tarefaForm">
      <div class="form-grid">
        <div class="full">
          <label>Tarefa</label>
          <input name="titulo" value="${escapeHtml(tarefa.titulo || '')}" required>
        </div>
        <div><label>Grupo</label><select name="grupo_id">${gruposOptions}</select></div>
        <div><label>Responsável</label><select name="responsavel_id" required>${responsavelOptions}</select></div>
        <div><label>Status</label><select name="status">${['Não iniciado', 'Em andamento', 'Parado', 'Feito'].map(s => `<option ${tarefa.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
        <div><label>Prioridade</label><select name="prioridade">${['Baixa', 'Média', 'Alta'].map(p => `<option ${tarefa.prioridade === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
        <div><label>Prazo</label><input name="prazo" type="date" value="${tarefa.prazo || ''}"></div>
        <div><label>Início cronograma</label><input name="cronograma_inicio" type="date" value="${tarefa.cronograma_inicio || ''}"></div>
        <div><label>Fim cronograma</label><input name="cronograma_fim" type="date" value="${tarefa.cronograma_fim || ''}"></div>
        <div class="full"><label>Descrição da atividade</label><textarea name="descricao" placeholder="Explique o que precisa ser feito">${escapeHtml(tarefa.descricao || '')}</textarea></div>
        <div><label>Horário inicial</label><input name="horario_inicio" type="time" value="${String(tarefa.horario_inicio || '').slice(0, 5)}"></div>
        <div><label>Horário final</label><input name="horario_fim" type="time" value="${String(tarefa.horario_fim || '').slice(0, 5)}"></div>
        <div><label>Local</label><input name="local_atividade" value="${escapeHtml(tarefa.local_atividade || '')}" placeholder="Ex.: Frente de loja"></div>
        <div><label>Categoria</label><input name="categoria" value="${escapeHtml(tarefa.categoria || '')}" placeholder="Ex.: Precificação"></div>
        <div class="full"><label>Link de referência</label><input name="link_referencia" type="url" value="${escapeHtml(tarefa.link_referencia || '')}" placeholder="https://..."></div>
        <div><label>Recorrência</label><select name="recorrencia">${['Nenhuma', 'Diária', 'Semanal', 'Mensal'].map(r => `<option ${tarefa.recorrencia === r ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
        <div class="check-field"><label><input type="checkbox" name="exigir_comprovacao" ${tarefa.exigir_comprovacao ? 'checked' : ''}> Exigir comprovação ao concluir</label></div>
        <div class="full"><label>Checklist <small>(um item por linha)</small></label><textarea name="checklist" placeholder="Consultar alterações\nEmitir placas\nConferir impressão">${escapeHtml(tarefa.checklist || '')}</textarea></div>
        <div class="full"><label>Observações</label><textarea name="observacoes">${escapeHtml(tarefa.observacoes || '')}</textarea></div>
      </div>
      <div class="modal-actions">
        <button type="button" onclick="closeModal()">Cancelar</button>
        <button class="primary" type="submit">Salvar</button>
      </div>
    </form>
  `);
  $('tarefaForm').onsubmit = async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    data.exigir_comprovacao = e.target.querySelector('[name="exigir_comprovacao"]')?.checked || false;
    if (tarefa.id) await api(`/api/tarefas/${tarefa.id}`, { method: 'PUT', body: JSON.stringify(data) });
    else await api('/api/tarefas', { method: 'POST', body: JSON.stringify(data) });
    closeModal();
    invalidateSetor(state.setorAtual.id);
    await abrirSetor(state.setorAtual.id, true);
  };
}

window.excluirSetorAtual = async () => {
  if (!state.setorAtual) {
    return alert('Nenhum setor selecionado.');
  }

  const setor = state.setorAtual;

  const confirmar = confirm(
    `Deseja realmente excluir o setor "${setor.nome}"?\n\n` +
    `ATENÇÃO: todos os grupos e tarefas deste setor também serão excluídos.\n\n` +
    `Esta ação não poderá ser desfeita.`
  );

  if (!confirmar) return;

  try {
    setLoading('Excluindo setor...');

    await api(`/api/setores/${setor.id}`, {
      method: 'DELETE'
    });

    state.cache.quadros.delete(String(setor.id));

    state.setorAtual = null;
    state.quadro = null;

    invalidateDashboard();

    await carregarSetores(false);
    await abrirDashboard(true);

  } catch (err) {
    alert(`Erro ao excluir setor: ${err.message}`);
  } finally {
    clearLoading();
  }
};

window.abrirSetor = abrirSetor;
window.imprimirGrupoPdf = (id) => {
  if (!state.token) return alert('Sessão expirada. Faça login novamente.');
  const url = `/api/grupos/${id}/relatorio-pdf?${currentBoardPdfParams()}`;
  window.open(url, '_blank');
};

window.imprimirSetorPdf = () => {
  if (!state.token) return alert('Sessão expirada. Faça login novamente.');
  if (!state.setorAtual?.id) return alert('Selecione um setor primeiro.');
  const url = `/api/setores/${state.setorAtual.id}/relatorio-pdf?${currentBoardPdfParams()}`;
  window.open(url, '_blank');
};

window.editarGrupo = (id) => grupoForm(state.quadro.grupos.find(g => g.id === id));
window.excluirGrupo = async (id) => {
  if (!confirm('Excluir este grupo e todas as tarefas dentro dele?')) return;
  await api(`/api/grupos/${id}`, { method: 'DELETE' });
  invalidateSetor(state.setorAtual.id);
  await abrirSetor(state.setorAtual.id, true);
};
window.novaTarefa = (grupoId) => tarefaForm({}, grupoId);
window.editarTarefa = (id) => {
  const tarefa = state.quadro.grupos.flatMap(g => g.tarefas).find(t => t.id === id);
  tarefaForm(tarefa);
};
window.excluirTarefa = async (id) => {
  if (!confirm('Excluir esta tarefa?')) return;
  await api(`/api/tarefas/${id}`, { method: 'DELETE' });
  invalidateSetor(state.setorAtual.id);
  await abrirSetor(state.setorAtual.id, true);
};
window.verTarefa = async (id) => {
  const tarefa = state.quadro.grupos.flatMap(g => g.tarefas).find(t => t.id === id);
  const comentarios = await api(`/api/tarefas/${id}/comentarios`);
  openModal('Detalhes da tarefa', `
    <h3>${escapeHtml(tarefa.titulo)}</h3>
    <p><strong>Status:</strong> ${escapeHtml(tarefa.status)} | <strong>Responsável:</strong> ${escapeHtml(tarefa.responsavel || '-')} | <strong>Prazo:</strong> ${fmtDate(tarefa.prazo)}</p>
    <p>${escapeHtml(tarefa.observacoes || 'Sem observações.')}</p>
    <div class="comments">
      <h3>Comentários</h3>
      <form id="commentForm">
        <textarea name="comentario" placeholder="Adicionar comentário..." required></textarea>
        <div class="modal-actions"><button class="primary" type="submit">Comentar</button></div>
      </form>
      <div id="commentsList">${comentarios.map(c => `<div class="comment"><strong>${escapeHtml(c.usuario_nome || 'Usuário')}</strong><br><small>${fmtDateTime(c.criado_em)}</small><p>${escapeHtml(c.comentario)}</p></div>`).join('')}</div>
    </div>
  `);
  $('commentForm').onsubmit = async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    await api(`/api/tarefas/${id}/comentarios`, { method: 'POST', body: JSON.stringify(data) });
    invalidateSetor(state.setorAtual?.id);
    window.verTarefa(id);
  };
};


window.aplicarFiltrosDashboard = async () => {
  state.dashboardFilters = {
    setor_id: $('dashSetor')?.value || '',
    responsavel: $('dashResponsavel')?.value?.trim() || '',
    periodo: $('dashPeriodo')?.value || '90',
    calendario_mes: state.dashboardFilters.calendario_mes || new Date().toISOString().slice(0, 7)
  };
  await abrirDashboard(true);
};

window.limparFiltrosDashboard = async () => {
  state.dashboardFilters = { periodo: '90', setor_id: '', responsavel: '', calendario_mes: new Date().toISOString().slice(0, 7) };
  await abrirDashboard(true);
};

window.abrirListaRapida = (tipo) => {
  const labels = {
    atrasadas: 'Tarefas atrasadas',
    hoje: 'Tarefas que vencem hoje',
    semana: 'Tarefas dos próximos 7 dias',
    alta: 'Tarefas de alta prioridade',
    semResponsavel: 'Tarefas sem responsável'
  };
  const items = state.dashboardData?.quickLists?.[tipo] || [];
  openModal(labels[tipo] || 'Tarefas', `
    <div class="modal-report-head">
      <p>${items.length} tarefa(s) encontrada(s).</p>
      <button onclick="window.print()">🖨️ Imprimir</button>
    </div>
    ${renderTaskTable(items, true)}
  `);
};


// =========================
// Módulo Ordem de Serviço Operacional
// =========================
const OS_STATUS = ['Recebido', 'Em análise', 'Aguardando mão de obra', 'Aguardando material', 'Em execução', 'Pausado', 'Concluído', 'Cancelado'];
const OS_PRIORIDADES = ['Urgente', 'Alta', 'Média', 'Baixa'];
const OS_CATEGORIAS = ['Elétrica', 'Hidráulica', 'Pintura', 'Estrutura', 'Equipamento', 'Limpeza/apoio', 'Outros'];

function minutesLabel(min) {
  const n = Number(min || 0);
  if (!n) return '-';
  const h = Math.floor(n / 60);
  const m = n % 60;
  return h ? `${h}h${m ? ` ${m}min` : ''}` : `${m}min`;
}

function dateTimeInputValue(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 16);
  const off = d.getTimezoneOffset();
  const local = new Date(d.getTime() - off * 60000);
  return local.toISOString().slice(0, 16);
}

function osStatusClass(status) {
  return 'os-' + String(status || 'recebido').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll(' ', '-').replaceAll('/', '-');
}

async function abrirOS() {
  setModule('os');
  setView('os');
  state.setorAtual = null;
  renderSetores();
  $('setorTitulo').textContent = 'Ordem de Serviço Operacional';
  $('setorDescricao').textContent = 'Recepção, priorização, mão de obra, execução, pendências e conclusão dos chamados rápidos.';
  await carregarOS();
}

async function carregarOS() {
  try {
    setLoading('Carregando ordens de serviço...');
    const qs = new URLSearchParams(state.osFilters).toString();
    const data = await api(`/api/os/dashboard?${qs}`);
    state.osData = data;
    renderOS(data);
  } finally {
    clearLoading();
  }
}

function renderOS(data) {
  const t = data.totalizadores || {};
  const panel = $('osPanel');
  const statusOptions = ['<option value="">Todos os status</option>'].concat(OS_STATUS.map(s => `<option value="${s}" ${state.osFilters.status === s ? 'selected' : ''}>${s}</option>`)).join('');
  const prioridadeOptions = ['<option value="">Todas prioridades</option>'].concat(OS_PRIORIDADES.map(p => `<option value="${p}" ${state.osFilters.prioridade === p ? 'selected' : ''}>${p}</option>`)).join('');

  panel.innerHTML = `
    <div class="os-toolbar">
      <div>
        <strong>Painel de chamados rápidos</strong>
        <span>Controle operacional para manutenção, estrutura, elétrica, hidráulica e demandas urgentes.</span>
      </div>
      <div class="os-actions">
        <button onclick="imprimirOSAndamentoPdf('all')">📄 PDF andamento</button>
        <button onclick="imprimirOSAndamentoPdf('hoje')">📅 Hoje</button>
        <button onclick="imprimirOSAndamentoPdf('all')">📌 Todas</button>
        <button class="primary" onclick="osForm()">+ Nova OS</button>
      </div>
    </div>

    <div class="os-kpis">
      <div><span>Abertas</span><strong>${t.abertas || 0}</strong></div>
      <div class="danger"><span>Urgentes</span><strong>${t.urgentes || 0}</strong></div>
      <div><span>Recebidas</span><strong>${t.recebidas || 0}</strong></div>
      <div><span>Em execução</span><strong>${t.em_execucao || 0}</strong></div>
      <div><span>Pendentes</span><strong>${t.pendentes || 0}</strong></div>
      <div class="success"><span>Concluídas</span><strong>${t.concluidas || 0}</strong></div>
    </div>

    <div class="os-filters">
      <input id="osBusca" placeholder="Buscar OS, local, solicitante..." value="${escapeHtml(state.osFilters.busca || '')}">
      <select id="osStatus">${statusOptions}</select>
      <select id="osPrioridade">${prioridadeOptions}</select>
      <input id="osResponsavel" placeholder="Responsável" value="${escapeHtml(state.osFilters.responsavel || '')}">
      <button onclick="aplicarFiltrosOS()">Aplicar</button>
      <button onclick="limparFiltrosOS()">Limpar</button>
    </div>

    <div class="os-board">
      ${renderOSColumn('Recebidos', (data.recentes || []).filter(o => ['Recebido', 'Em análise'].includes(o.status)))}
      ${renderOSColumn('Em execução', (data.recentes || []).filter(o => o.status === 'Em execução'))}
      ${renderOSColumn('Pendências', (data.recentes || []).filter(o => ['Aguardando mão de obra', 'Aguardando material', 'Pausado'].includes(o.status)))}
      ${renderOSColumn('Concluídos/Cancelados', (data.recentes || []).filter(o => ['Concluído', 'Cancelado'].includes(o.status)))}
    </div>

    <div class="dash-grid os-bottom">
      <section class="dash-panel"><h2>Por status</h2><div class="status-list">${(data.porStatus || []).map(s => `<div><span class="badge ${osStatusClass(s.status)}">${escapeHtml(s.status)}</span><strong>${s.total}</strong></div>`).join('') || '<p class="empty">Sem dados.</p>'}</div></section>
      <section class="dash-panel"><h2>Por responsável</h2><div class="responsavel-list">${(data.porResponsavel || []).map(r => `<div class="resp-row"><div><strong>${escapeHtml(r.responsavel)}</strong><span>${r.total} total • ${r.abertas} abertas • ${r.concluidas} concluídas</span></div></div>`).join('') || '<p class="empty">Sem responsáveis.</p>'}</div></section>
    </div>
  `;
}

const OS_PAGE_SIZE = 5;

function getOSPageKey(title) {
  const t = String(title || '').toLowerCase();

  if (t.includes('receb')) return 'recebidos';
  if (t.includes('exec')) return 'execucao';
  if (t.includes('pend')) return 'pendencias';
  if (t.includes('concl')) return 'concluidos';

  return 'recebidos';
}

function renderOSColumn(title, items) {
  const pageKey = getOSPageKey(title);
  const currentPage = state.osPages?.[pageKey] || 1;
  const totalPages = Math.max(1, Math.ceil(items.length / OS_PAGE_SIZE));

  const safePage = Math.min(currentPage, totalPages);
  state.osPages[pageKey] = safePage;

  const start = (safePage - 1) * OS_PAGE_SIZE;
  const pageItems = items.slice(start, start + OS_PAGE_SIZE);

  return `
    <section class="os-column">
      <h3>${title} <small>${items.length}</small></h3>

      ${pageItems.map(renderOSCard).join('') || '<p class="empty">Nenhuma OS aqui.</p>'}

      ${items.length > OS_PAGE_SIZE ? `
        <div class="os-pagination">
          <button onclick="mudarPaginaOS('${pageKey}', -1)" ${safePage <= 1 ? 'disabled' : ''}>‹</button>
          <span>${safePage} / ${totalPages}</span>
          <button onclick="mudarPaginaOS('${pageKey}', 1)" ${safePage >= totalPages ? 'disabled' : ''}>›</button>
        </div>
      ` : ''}
    </section>
  `;
}

window.mudarPaginaOS = (pageKey, direction) => {
  state.osPages[pageKey] = Math.max(1, (state.osPages[pageKey] || 1) + direction);
  renderOS(state.osData);
};

function renderOSCard(o) {
  return `<article class="os-card ${o.prioridade === 'Urgente' ? 'urgent' : ''}" onclick="verOS(${o.id})">
    <div class="os-card-head"><strong>${escapeHtml(o.numero || `OS-${o.id}`)}</strong><span class="badge ${priorityClass(o.prioridade)}">${escapeHtml(o.prioridade)}</span></div>
    <h4>${escapeHtml(o.titulo)}</h4>
    <p>${escapeHtml(o.setor_local || 'Local não informado')}</p>
    <div class="os-meta"><span>Resp.: ${escapeHtml(o.responsavel_nome || o.responsavel_principal || 'Sem responsável')}</span><span>M.O.: ${o.quantidade_mao_obra || 1}</span></div>
    <div class="os-meta"><span>Estimado: ${minutesLabel(o.tempo_estimado_min)}</span><span>Real: ${minutesLabel(o.tempo_real_min)}</span></div>
    ${o.pendencias ? `<small class="os-pendency">Pendência: ${escapeHtml(o.pendencias)}</small>` : ''}
    <div class="os-card-actions" onclick="event.stopPropagation()">
      <select onchange="alterarStatusOS(${o.id}, this)">${OS_STATUS.map(s => `<option value="${s}" ${o.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <button onclick="editarOS(${o.id})">Editar</button>
    </div>
  </article>`;
}

function osForm(os = {}) {
  const statusOptions = OS_STATUS.map(s => `<option value="${s}" ${os.status === s ? 'selected' : ''}>${s}</option>`).join('');
  const prioridadeOptions = OS_PRIORIDADES.map(p => `<option value="${p}" ${os.prioridade === p ? 'selected' : ''}>${p}</option>`).join('');
  const categoriaOptions = OS_CATEGORIAS.map(c => `<option value="${c}" ${os.categoria === c ? 'selected' : ''}>${c}</option>`).join('');
  const responsavelOsOptions = usuarioOptions('os', os.responsavel_principal_id || '');

  openModal(os.id ? `Editar ${escapeHtml(os.numero || 'OS')}` : 'Nova Ordem de Serviço', `
    <form id="osForm">
      <div class="form-grid">
        <div class="full"><label>Título do chamado</label><input name="titulo" value="${escapeHtml(os.titulo || '')}" required></div>
        <div><label>Solicitante</label><input name="solicitante" value="${escapeHtml(os.solicitante || '')}"></div>
        <div><label>Setor/local</label><input name="setor_local" value="${escapeHtml(os.setor_local || '')}"></div>
        <div><label>Categoria</label><select name="categoria">${categoriaOptions}</select></div>
        <div><label>Prioridade</label><select name="prioridade">${prioridadeOptions}</select></div>
        <div><label>Status</label><select name="status">${statusOptions}</select></div>
        <div><label>Impacto na operação</label><input name="impacto" value="${escapeHtml(os.impacto || '')}"></div>
        <div><label>Responsável principal</label><select name="responsavel_principal_id">${responsavelOsOptions}</select></div>
        <div class="full"><label>Funcionários envolvidos</label><input name="funcionarios" value="${escapeHtml(os.funcionarios || '')}"></div>
        <div><label>Qtd. mão de obra</label><input name="quantidade_mao_obra" type="number" min="1" value="${os.quantidade_mao_obra || 1}"></div>
        <div><label>Tempo estimado (min)</label><input name="tempo_estimado_min" type="number" min="0" value="${os.tempo_estimado_min || 0}"></div>
        <div><label>Tempo real (min)</label><input name="tempo_real_min" type="number" min="0" value="${os.tempo_real_min || 0}"></div>
        <div><label>Previsão de conclusão</label><input name="previsao_conclusao" type="datetime-local" value="${dateTimeInputValue(os.previsao_conclusao)}"></div>
        <div class="full"><label>Descrição do chamado</label><textarea name="descricao">${escapeHtml(os.descricao || '')}</textarea></div>
        <div class="full"><label>Material necessário</label><textarea name="material_necessario">${escapeHtml(os.material_necessario || '')}</textarea></div>
        <div class="full"><label>Como está sendo executado</label><textarea name="execucao">${escapeHtml(os.execucao || '')}</textarea></div>
        <div class="full"><label>Pendências</label><textarea name="pendencias">${escapeHtml(os.pendencias || '')}</textarea></div>
        <div class="full"><label>Material utilizado</label><textarea name="material_utilizado">${escapeHtml(os.material_utilizado || '')}</textarea></div>
        <div class="full"><label>Observação de conclusão</label><textarea name="observacao_conclusao">${escapeHtml(os.observacao_conclusao || '')}</textarea></div>
      </div>
      <div class="modal-actions">
        <button type="button" onclick="closeModal()">Cancelar</button>
        ${os.id ? `<button type="button" class="danger" onclick="excluirOSConfirmada(${os.id})">Excluir</button>` : ''}
        <button class="primary" type="submit">Salvar OS</button>
      </div>
    </form>
  `);

  $('osForm').onsubmit = async (e) => {
    e.preventDefault();

    const btn = e.target.querySelector('button[type="submit"]');

    try {
      const data = Object.fromEntries(new FormData(e.target));

      data.quantidade_mao_obra = data.quantidade_mao_obra ? Number(data.quantidade_mao_obra) : 1;
      data.tempo_estimado_min = data.tempo_estimado_min ? Number(data.tempo_estimado_min) : 0;
      data.tempo_real_min = data.tempo_real_min ? Number(data.tempo_real_min) : 0;
      data.previsao_conclusao = data.previsao_conclusao || null;

      btn.disabled = true;
      btn.textContent = 'Salvando...';

      if (os.id) {
        await api(`/api/os/${os.id}`, {
          method: 'PUT',
          body: JSON.stringify(data)
        });
      } else {
        await api('/api/os', {
          method: 'POST',
          body: JSON.stringify(data)
        });
      }

      closeModal();
      await carregarOS();
    } catch (err) {
      alert(`Erro ao salvar OS: ${err.message}`);
      btn.disabled = false;
      btn.textContent = 'Salvar OS';
    }
  };
}


function renderDescricaoOS(descricao = '') {
  const texto = String(descricao || '').trim();

  if (!texto) {
    return '<p><strong>Descrição:</strong><br>Sem descrição.</p>';
  }

  const textoFormatado = escapeHtml(texto)
    .replace(
      /\s*Serviço solicitado:/gi,
      '<br><br><strong>Serviço solicitado:</strong><br>'
    )
    .replace(
      /\s*Material\/observação:/gi,
      '<br><br><strong>Material/observação:</strong><br>'
    )
    .replace(
      /\s*Local exato informado:/gi,
      '<br><br><strong>Local exato:</strong><br>'
    )
    .replace(
      /\s*Impacto informado:/gi,
      '<br><br><strong>Impacto:</strong><br>'
    );

  return `
    <div class="os-desc-box">
      <p>
        <strong>Descrição:</strong><br>
        ${textoFormatado}
      </p>
    </div>
  `;
}



window.verOS = (id) => {
  const os = state.osData?.recentes?.find(o => o.id === id);
  if (!os) return;
  openModal(`${escapeHtml(os.numero || 'OS')} - Detalhes`, `
    <div class="os-detail">
      <h3>${escapeHtml(os.titulo)}</h3>
      <p><strong>Status:</strong> ${escapeHtml(os.status)} | <strong>Prioridade:</strong> ${escapeHtml(os.prioridade)} | <strong>Local:</strong> ${escapeHtml(os.setor_local || '-')}</p>
      <p><strong>Responsável:</strong> ${escapeHtml(os.responsavel_nome || os.responsavel_principal || '-')} | <strong>Equipe:</strong> ${escapeHtml(os.funcionarios || '-')} | <strong>M.O.:</strong> ${os.quantidade_mao_obra || 1}</p>
      <p><strong>Tempo:</strong> estimado ${minutesLabel(os.tempo_estimado_min)} / real ${minutesLabel(os.tempo_real_min)}</p>
      <hr>
      ${renderDescricaoOS(os.descricao)}
      <p><strong>Execução:</strong><br>${escapeHtml(os.execucao || '-')}</p>
      <p><strong>Pendências:</strong><br>${escapeHtml(os.pendencias || '-')}</p>
      <p><strong>Material necessário:</strong><br>${escapeHtml(os.material_necessario || '-')}</p>
      <p><strong>Conclusão:</strong><br>${escapeHtml(os.observacao_conclusao || '-')}</p>
      <div class="modal-actions"><button onclick="editarOS(${os.id})">Editar OS</button></div>
    </div>
  `);
};

window.editarOS = (id) => {
  const os = state.osData?.recentes?.find(o => o.id === id);
  if (os) osForm(os);
};

window.alterarStatusOS = async (id, select) => {

  const status = select.value;

  select.disabled = true;

  const corOriginal = select.style.background;
  const textoOriginal = select.value;

  try {

    select.style.background = "#fff7ed";

    await api(`/api/os/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({
        status
      })
    });

    select.style.background = "#dcfce7";

    setTimeout(() => {
      carregarOS();
    }, 250);

  } catch (err) {

    alert(err.message);

    select.value = textoOriginal;
    select.style.background = "#fee2e2";

    setTimeout(() => {
      select.style.background = corOriginal;
    }, 1000);

  } finally {

    setTimeout(() => {
      select.disabled = false;
    }, 250);

  }

};

window.excluirOSConfirmada = async (id) => {
  if (!confirm('Excluir esta Ordem de Serviço?')) return;
  await api(`/api/os/${id}`, { method: 'DELETE' });
  closeModal();
  await carregarOS();
};

window.aplicarFiltrosOS = async () => {
  state.osFilters = {
    busca: $('osBusca')?.value || '',
    status: $('osStatus')?.value || '',
    prioridade: $('osPrioridade')?.value || '',
    responsavel: $('osResponsavel')?.value || '',
    periodo: '30'
  };
  state.osPages = {
    recebidos: 1,
    execucao: 1,
    pendencias: 1,
    concluidos: 1
  };
  await carregarOS();
};

window.limparFiltrosOS = async () => {
  state.osFilters = {
    busca: '',
    status: '',
    prioridade: '',
    responsavel: '',
    periodo: '30'
  };

  state.osPages = {
    recebidos: 1,
    execucao: 1,
    pendencias: 1,
    concluidos: 1
  };

  await carregarOS();
};

window.imprimirOSPdf = () => {
  if (!state.token) return alert('Sessão expirada. Faça login novamente.');
  window.open(`/api/os/relatorio-pdf?token=${state.token}`, '_blank');
};

window.imprimirOSAndamentoPdf = (range = 'all') => {
  if (!state.token) return alert('Sessão expirada. Faça login novamente.');

  const params = new URLSearchParams();
  params.set('token', state.token);
  params.set('range', range);

  const busca = $('osBusca')?.value?.trim() || state.osFilters.busca || '';
  const prioridade = $('osPrioridade')?.value || state.osFilters.prioridade || '';
  const responsavel = $('osResponsavel')?.value?.trim() || state.osFilters.responsavel || '';

  if (busca) params.set('busca', busca);
  if (prioridade) params.set('prioridade', prioridade);
  if (responsavel) params.set('responsavel', responsavel);

  window.open(`/api/os/relatorio-andamento-pdf?${params.toString()}`, '_blank');
};


async function abrirMinhas() {
  setModule('atividades');
  setView('minhas');
  state.setorAtual = null;
  renderSetores();
  $('setorTitulo').textContent = 'Minhas tarefas e OS';
  $('setorDescricao').textContent = 'Acompanhamento individual do colaborador logado.';

  const [tarefas, os] = await Promise.all([
    api('/api/minhas-tarefas'),
    api('/api/minhas-os')
  ]);

  state.minhasData = { tarefas, os };
  renderMinhas();
}

function mineDateOnly(value) {
  if (!value) return null;
  const raw = String(value).slice(0, 10);
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function mineTodayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function mineTaskCard(t) {
  return `
    <article class="mine-card mine-card-rich">
      <div class="mine-head"><div><strong>${escapeHtml(t.titulo)}</strong><span>${escapeHtml(t.setor_nome || '-')} • ${escapeHtml(t.grupo_nome || '-')}</span></div><span class="badge ${statusClass(t.status)}">${escapeHtml(t.status)}</span></div>
      ${t.descricao ? `<p class="mine-description">${escapeHtml(t.descricao)}</p>` : ''}
      <div class="mine-meta"><span class="badge ${priorityClass(t.prioridade)}">${escapeHtml(t.prioridade)}</span><span>Prazo: ${fmtDate(t.prazo)}</span>${t.horario_inicio ? `<span>Horário: ${String(t.horario_inicio).slice(0, 5)}${t.horario_fim ? '–' + String(t.horario_fim).slice(0, 5) : ''}</span>` : ''}${t.local_atividade ? `<span>Local: ${escapeHtml(t.local_atividade)}</span>` : ''}${t.categoria ? `<span>Categoria: ${escapeHtml(t.categoria)}</span>` : ''}</div>
      ${t.checklist ? `<div class="mine-checklist"><b>Checklist</b>${String(t.checklist).split('\n').filter(Boolean).map(x => `<span>□ ${escapeHtml(x)}</span>`).join('')}</div>` : ''}
      ${t.observacoes ? `<div class="mine-note"><b>Observações:</b> ${escapeHtml(t.observacoes)}</div>` : ''}
      <div class="mine-actions"><select onchange="alterarMinhaTarefa(${t.id}, this.value)">${['Não iniciado', 'Em andamento', 'Parado', 'Feito'].map(s => `<option value="${s}" ${t.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select><button type="button" onclick="verMinhaTarefa(${t.id})">Ver atividade</button></div>
    </article>`;
}

function mineTaskSection(title, subtitle, tarefas, kind) {
  return `
    <section class="mine-group mine-group-${kind}">
      <div class="mine-group-head">
        <div><h3>${title} <span>${tarefas.length}</span></h3>${subtitle ? `<p>${subtitle}</p>` : ''}</div>
      </div>
      <div class="mine-list">
        ${tarefas.map(mineTaskCard).join('') || '<p class="mine-group-empty">Nenhuma atividade nesta categoria.</p>'}
      </div>
    </section>`;
}

function renderMinhas() {
  const panel = $('minhasPanel');
  const tarefas = state.minhasData?.tarefas || [];
  const ordens = state.minhasData?.os || [];
  const hoje = mineTodayKey();
  const ativas = tarefas.filter(t => t.status !== 'Feito');
  const atrasadas = ativas.filter(t => mineDateOnly(t.prazo) && mineDateOnly(t.prazo) < hoje);
  const paraHoje = ativas.filter(t => mineDateOnly(t.prazo) === hoje);
  const proximas = ativas.filter(t => !mineDateOnly(t.prazo) || mineDateOnly(t.prazo) > hoje);
  const concluidas = tarefas.filter(t => t.status === 'Feito');

  const byDeadline = (a, b) => (mineDateOnly(a.prazo) || '9999-12-31').localeCompare(mineDateOnly(b.prazo) || '9999-12-31') || Number(b.id) - Number(a.id);
  atrasadas.sort(byDeadline); paraHoje.sort(byDeadline); proximas.sort(byDeadline);
  concluidas.sort((a, b) => Number(b.id) - Number(a.id));

  panel.innerHTML = `
    <div class="dashboard-toolbar">
      <div>
        <strong>Minha área</strong>
        <span>Primeiro o que exige sua atenção: atrasadas, atividades de hoje e próximas entregas.</span>
      </div>
    </div>

    <div class="mine-summary">
      <div><strong>${atrasadas.length}</strong><span>Atrasadas</span></div>
      <div><strong>${paraHoje.length}</strong><span>Para hoje</span></div>
      <div><strong>${proximas.length}</strong><span>Próximas</span></div>
      <div><strong>${concluidas.length}</strong><span>Concluídas</span></div>
    </div>

    <div class="mine-workflow">
      ${mineTaskSection('Atrasadas', 'Prioridade de execução.', atrasadas, 'late')}
      ${mineTaskSection('Para hoje', 'O que precisa ser resolvido hoje.', paraHoje, 'today')}
      ${mineTaskSection('Próximas', 'Atividades futuras e atividades sem prazo definido.', proximas, 'next')}
      ${mineTaskSection('Concluídas', 'Histórico recente das suas entregas.', concluidas, 'done')}
    </div>

    <section class="dash-panel wide mine-os-panel">
      <h2>Minhas OS (${ordens.length})</h2>
      <div class="mine-list">
        ${ordens.map(o => `
          <article class="mine-card">
            <div><strong>${escapeHtml(o.numero || 'OS')} - ${escapeHtml(o.titulo)}</strong><span>${escapeHtml(o.setor_local || '-')} • ${escapeHtml(o.categoria || '-')}</span></div>
            <div class="mine-meta"><span class="badge ${osStatusClass(o.status)}">${escapeHtml(o.status)}</span><span class="badge ${priorityClass(o.prioridade)}">${escapeHtml(o.prioridade)}</span><span>Criada: ${fmtDateTime(o.criado_em)}</span></div>
            <div class="mine-actions">
              <select onchange="alterarMinhaOS(${o.id}, this.value)">
                ${OS_STATUS.map(s => `<option value="${s}" ${o.status === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
          </article>
        `).join('') || '<p class="empty">Nenhuma OS vinculada ao seu usuário.</p>'}
      </div>
    </section>
  `;
}

window.verMinhaTarefa = async (id) => { const t = (state.minhasData?.tarefas || []).find(x => Number(x.id) === Number(id)); if (!t) return; let hist = []; try { hist = await api(`/api/tarefas/${id}/historico`); } catch { } openModal('Detalhes da atividade', `<div class="task-detail"><h3>${escapeHtml(t.titulo)}</h3><p>${escapeHtml(t.descricao || 'Sem descrição detalhada.')}</p><div class="detail-grid"><span><b>Status</b>${escapeHtml(t.status)}</span><span><b>Prioridade</b>${escapeHtml(t.prioridade)}</span><span><b>Prazo</b>${fmtDate(t.prazo)}</span><span><b>Setor</b>${escapeHtml(t.setor_nome || '-')}</span><span><b>Local</b>${escapeHtml(t.local_atividade || '-')}</span><span><b>Categoria</b>${escapeHtml(t.categoria || '-')}</span></div>${t.checklist ? `<div class="detail-section"><b>Checklist</b>${String(t.checklist).split('\n').filter(Boolean).map(x => `<p>□ ${escapeHtml(x)}</p>`).join('')}</div>` : ''}${t.observacoes ? `<div class="detail-section"><b>Observações</b><p>${escapeHtml(t.observacoes)}</p></div>` : ''}<div class="detail-section"><b>Histórico</b>${hist.map(h => `<p><strong>${escapeHtml(h.acao)}</strong> • ${escapeHtml(h.usuario_nome || 'Sistema')} • ${fmtDateTime(h.criado_em)}${h.detalhes ? `<br><small>${escapeHtml(h.detalhes)}</small>` : ''}</p>`).join('') || '<p>Sem movimentações registradas.</p>'}</div></div>`); };

window.alterarMinhaTarefa = async (id, status) => {
  const atualizada = await api(`/api/minhas-tarefas/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
  const idx = (state.minhasData?.tarefas || []).findIndex(t => Number(t.id) === Number(id));
  if (idx >= 0) state.minhasData.tarefas[idx] = { ...state.minhasData.tarefas[idx], ...atualizada };
  renderMinhas();
};

window.alterarMinhaOS = async (id, status) => {
  await api(`/api/minhas-os/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
  await abrirMinhas();
};

async function abrirConfig() {
  if (!exigirModulo('administracao', 'Administração')) return;
  setModule('admin');
  setView('config');
  state.setorAtual = null;
  renderSetores();
  $('setorTitulo').textContent = 'Configurações';
  $('setorDescricao').textContent = 'Cadastre usuários, permissões e responsáveis de tarefas/OS.';
  state.usuarios = await carregarUsuarios('');
  renderConfig();
}


async function abrirAlmoxarifado(view = 'dashboard') {
  if (!exigirModulo('almoxarifado', 'Almoxarifado')) return;
  state.almoxView = view;
  setModule('almoxarifado');
  setView('almoxarifado');
  const titulos = {
    dashboard: ['Almoxarifado', 'Visão rápida do estoque e das últimas movimentações.'],
    estoque: ['Estoque', 'Consulte os itens disponíveis e cadastre novos materiais.'],
    entrada: ['Registrar entrada', 'Adicione ao estoque o material que chegou ao almoxarifado.'],
    saida: ['Registrar saída', 'Registre o material entregue e mantenha o saldo atualizado.'],
    historico: ['Histórico', 'Veja tudo que entrou e saiu do almoxarifado.'],
    ajustes: ['Ajuste de estoque', 'Corrija divergências de inventário com auditoria.'],
    'uso-interno': ['Uso Interno', 'Registre retiradas de produtos e consolide a baixa mensal no GZ.']
  };
  const [titulo, descricao] = titulos[view] || titulos.dashboard;
  $('setorTitulo').textContent = titulo;
  $('setorDescricao').textContent = descricao;
  boardNavigate(view === 'dashboard' ? '#almoxarifado' : `#almoxarifado/${view}`);
  if (view === 'uso-interno') return window.renderUsoInterno($('almoxPanel'), api, baixarArquivoAutenticado);
  if (view === 'dashboard') return renderAlmoxDashboard();
  if (view === 'estoque') return renderAlmoxEstoque();
  if (view === 'entrada') return renderAlmoxMovimento('ENTRADA');
  if (view === 'saida') return renderAlmoxMovimento('SAIDA');
  if (view === 'ajustes') return renderAlmoxAjustes();
  return renderAlmoxHistorico();
}

async function carregarAlmoxItens(busca = '') {
  const qs = busca ? `?busca=${encodeURIComponent(busca)}` : '';
  state.almoxItens = await api(`/api/almoxarifado/itens${qs}`);
  return state.almoxItens;
}

function almoxFluxoBar(view = '') {
  const etapas = [
    ['estoque', '1', 'Estoque'],
    ['entrada', '2', 'Entrada'],
    ['saida', '3', 'Saída'],
    ['historico', '4', 'Histórico'],
    ['ajustes', '5', 'Ajustes']
  ];
  return `
    <div class="almox-flow">
      <div class="almox-flow-label"><strong>Fluxo do Almoxarifado</strong><span>Selecione uma etapa</span></div>
      <div class="almox-flow-steps">
        ${etapas.map(([codigo, numero, label], i) => `
          <button type="button" class="almox-flow-step ${view === codigo ? 'active' : ''}" onclick="abrirAlmoxarifado('${codigo}')">
            <span class="almox-flow-number">${numero}</span>${label}
          </button>${i < etapas.length - 1 ? '<span class="almox-flow-arrow">›</span>' : ''}
        `).join('')}
      </div>
    </div>`;
}

function almoxTipoBadge(tipo) {
  return tipo === 'ENTRADA'
    ? '<span class="almox-mov-badge entrada">Entrada</span>'
    : '<span class="almox-mov-badge saida">Saída</span>';
}

async function renderAlmoxDashboard() {
  const panel = $('almoxPanel');
  if (!panel) return;
  panel.innerHTML = '<div class="almox-loading">Carregando almoxarifado...</div>';
  try {
    const data = await api('/api/almoxarifado/dashboard');
    const r = data.resumo || {};
    panel.innerHTML = `
      ${almoxFluxoBar('')}
      <div class="almox-summary-grid">
        <article class="almox-summary-card"><strong>${Number(r.itens_cadastrados || 0)}</strong><span>Itens cadastrados</span></article>
        <article class="almox-summary-card"><strong>${Number(r.itens_com_saldo || 0)}</strong><span>Itens com saldo</span></article>
        <article class="almox-summary-card"><strong>${Number(r.entradas_mes || 0)}</strong><span>Entradas no mês</span></article>
        <article class="almox-summary-card"><strong>${Number(r.saidas_mes || 0)}</strong><span>Saídas no mês</span></article>
      </div>
      <section class="dash-panel wide almox-recentes">
        <div class="dashboard-toolbar"><div><strong>Últimas movimentações</strong><span>Os registros mais recentes do almoxarifado.</span></div></div>
        <div class="almox-history-list">
          ${(data.recentes || []).map(m => `
            <div class="almox-history-row">
              <div>${almoxTipoBadge(m.tipo)}<strong>${escapeHtml(m.item_descricao)}</strong><small>${fmtDateTime(m.criado_em)}${m.usuario_nome ? ' • por ' + escapeHtml(m.usuario_nome) : ''}</small></div>
              <div class="almox-history-qty"><strong>${m.tipo === 'SAIDA' ? '−' : '+'}${Number(m.quantidade)}</strong><small>${escapeHtml(m.unidade || 'UND')}</small></div>
            </div>`).join('') || '<p class="empty">Nenhuma movimentação registrada ainda.</p>'}
        </div>
      </section>`;
  } catch (err) {
    panel.innerHTML = `<section class="dash-panel wide"><p class="empty">${escapeHtml(err.message)}</p></section>`;
  }
}

async function renderAlmoxEstoque(busca = '') {
  const panel = $('almoxPanel');
  if (!panel) return;
  panel.innerHTML = '<div class="almox-loading">Carregando produtos...</div>';
  try {
    const produtos = await api(`/api/almoxarifado/produtos?busca=${encodeURIComponent(busca)}`);
    state.almoxProdutos = produtos;
    panel.innerHTML = `
      ${almoxFluxoBar('estoque')}
      <div class="dashboard-toolbar almox-toolbar">
        <div><strong>Estoque por produto</strong><span>Expanda um produto para consultar os saldos por variação. Movimentações preservam o histórico.</span></div>
        <button class="primary" onclick="almoxProdutoForm()">+ Novo produto</button>
      </div>
      <div class="almox-search"><input id="almoxBuscaItem" placeholder="Buscar produto, categoria ou variação..." value="${escapeHtml(busca)}"><button id="almoxBuscarBtn">Buscar</button></div>
      <section class="dash-panel wide almox-table-wrap">
        <table class="dash-table almox-table"><thead><tr><th>Produto / variações</th><th>Categoria</th><th>Saldo total</th><th>Unidade</th><th>Ações</th></tr></thead>
        <tbody>${produtos.map(p => `<tr>
          <td><details class="almox-product-details"><summary><strong>${escapeHtml(p.descricao)}</strong> <small>(${p.variacoes.length} ${p.variacoes.length===1?'variação':'variações'})</small></summary>
          <div class="almox-variants-list">${p.variacoes.map(v=>`<div><span>${escapeHtml(v.rotulo)}</span><span class="almox-variant-actions"><strong>${Number(v.quantidade_atual)} ${escapeHtml(p.unidade)}</strong>${Number(v.quantidade_atual)===0?`<button type="button" class="almox-deactivate-btn" onclick="almoxDesativarVariacao(${Number(p.id)},${Number(v.item_id)})">Desativar</button>`:''}</span></div>`).join('')}</div></details></td>
          <td>${escapeHtml(p.categoria||'-')}</td>
          <td><span class="almox-stock-number ${Number(p.quantidade_atual)===0?'zero':''}">${Number(p.quantidade_atual)}</span></td>
          <td>${escapeHtml(p.unidade||'UND')}</td>
          <td><button onclick="almoxProdutoForm(${p.id})">Editar / variações</button></td>
        </tr>`).join('')||'<tr><td colspan="5" class="empty">Nenhum produto cadastrado. Se você ainda não migrou os itens antigos, execute primeiro o migrador V62.</td></tr>'}</tbody></table>
      </section>`;
    $('almoxBuscarBtn').onclick=()=>renderAlmoxEstoque($('almoxBuscaItem').value.trim());
    $('almoxBuscaItem').onkeydown=e=>{if(e.key==='Enter')renderAlmoxEstoque(e.target.value.trim());};
  } catch(err) {panel.innerHTML=`<section class="dash-panel wide"><p class="empty">${escapeHtml(err.message)}</p></section>`;}
}

window.almoxDesativarVariacao = async (produtoId, itemId) => {
  const produto = (state.almoxProdutos || []).find(p => Number(p.id) === Number(produtoId));
  const variacao = produto?.variacoes.find(v => Number(v.item_id) === Number(itemId));
  if (!produto || !variacao) return alert('Item não encontrado. Atualize a listagem.');
  if (Number(variacao.quantidade_atual) !== 0) return alert('Somente itens sem estoque podem ser desativados.');
  const ultimo = produto.variacoes.length === 1;
  const aviso = `Desativar ${produto.descricao} — ${variacao.rotulo}?\n\n` +
    'O item sairá do estoque, mas as movimentações e ajustes anteriores serão preservados.' +
    (ultimo ? '\n\nEsta é a última variação ativa; o produto principal também será desativado.' : '');
  if (!confirm(aviso)) return;
  const motivo = prompt('Informe o motivo da desativação (mínimo 5 caracteres):', 'Cadastro sem estoque não utilizado');
  if (motivo === null) return;
  if (motivo.trim().length < 5 || motivo.trim().length > 500) return alert('Informe um motivo entre 5 e 500 caracteres.');
  try {
    await api(`/api/almoxarifado/produtos/${produtoId}/variacoes/${itemId}/desativar`, {
      method: 'PATCH', body: JSON.stringify({ motivo: motivo.trim() })
    });
    await renderAlmoxEstoque($('almoxBuscaItem')?.value.trim() || '');
    alert('Variação desativada. O histórico foi preservado.');
  } catch (err) { alert(err.message); }
};

window.almoxAdicionarLinhaVariacao = (tipo='Tamanho',valor='',quantidade='0') => {
  const container=$('almoxLinhasVariacoes');
  if(!container)return;
  const div=document.createElement('div');
  div.className='almox-variant-form-row';
  div.innerHTML=`<input class="almox-variant-type" placeholder="Tipo: Tamanho, Cor..." value="${escapeHtml(tipo)}" aria-label="Tipo de variação">
    <input class="almox-variant-label" placeholder="Ex.: 35 / Azul" value="${escapeHtml(valor)}" required aria-label="Variação">
    <input class="almox-variant-qty" type="number" min="0" step="1" value="${escapeHtml(quantidade)}" required aria-label="Quantidade inicial">
    <button type="button" title="Remover linha">×</button>`;
  div.querySelector('button').onclick=()=>div.remove();
  container.appendChild(div);
};

window.almoxProdutoForm = async (id=null) => {
  const produto=id ? (state.almoxProdutos||[]).find(p=>Number(p.id)===Number(id)):null;
  const categorias=['EPI','Fardamento','Manutenção','Equipamentos','Ferramentas','Material de limpeza','Outros'];
  openModal(produto?'Editar produto e variações':'Novo produto', `
    <form id="almoxProdutoForm">
      <div class="form-grid">
        <div class="full"><label>Nome do produto principal</label><input name="descricao" value="${escapeHtml(produto?.descricao||'')}" placeholder="Ex.: Botina Branca" required maxlength="180"></div>
        <div><label>Categoria</label><input name="categoria" value="${escapeHtml(produto?.categoria||'')}" list="almoxCategoriasV62" required><datalist id="almoxCategoriasV62">${categorias.map(c=>`<option value="${c}">`).join('')}</datalist></div>
        <div><label>Unidade</label><select name="unidade">${['UND','PAR','CX','PCT','KIT','M','KG'].map(u=>`<option value="${u}" ${(produto?.unidade||'UND')===u?'selected':''}>${u}</option>`).join('')}</select></div>
        <div class="full"><label>Observação</label><textarea name="observacao">${escapeHtml(produto?.observacao||'')}</textarea></div>
      </div>
      <div class="almox-variant-header"><strong>${produto?'Adicionar novas variações':'Variações do produto'}</strong><button type="button" id="almoxAddVariant">+ Adicionar variação</button></div>
      ${produto?`<p class="hint">Variações já cadastradas: ${produto.variacoes.map(v=>escapeHtml(v.rotulo)).join(', ')}. Para preservar o histórico, elas não são excluídas neste formulário.</p>`:''}
      <div class="almox-variant-columns"><span>Tipo</span><span>Valor / Tamanho</span><span>Saldo inicial</span><span></span></div>
      <div id="almoxLinhasVariacoes"></div>
      <p class="hint">Produto sem tamanho/cor: use uma variação "Padrão". O saldo inicial cria uma entrada registrada no histórico; novos saldos não podem ser editados diretamente.</p>
      <div class="modal-actions"><button type="button" onclick="closeModal()">Cancelar</button><button class="primary" type="submit">Salvar produto</button></div>
    </form>`);
  $('almoxAddVariant').onclick=()=>almoxAdicionarLinhaVariacao();
  if(!produto)almoxAdicionarLinhaVariacao('Padrão','Padrão','0');
  $('almoxProdutoForm').onsubmit=async e=>{
    e.preventDefault();
    const form=e.target;
    const dados=Object.fromEntries(new FormData(form));
    const variacoes=[...form.querySelectorAll('.almox-variant-form-row')].map(row=>({
      tipo:row.querySelector('.almox-variant-type').value.trim(),
      rotulo:row.querySelector('.almox-variant-label').value.trim(),
      quantidade_inicial:row.querySelector('.almox-variant-qty').value
    }));
    if(!produto && variacoes.length===0)return alert('Adicione pelo menos uma variação. Para produto simples, use Padrão.');
    if(variacoes.some(v=>!v.rotulo))return alert('Informe o valor de cada variação.');
    const btn=form.querySelector('[type="submit"]');btn.disabled=true;
    try {
      if(produto){
        // Atualiza os dados principais e insere as variações novas.
        // Confirme antes de salvar para não adicionar variações por engano.
        if(variacoes.length && !confirm(`Adicionar ${variacoes.length} nova(s) variação(ões) a este produto?`))return;
        await api(`/api/almoxarifado/produtos/${produto.id}`,{method:'PUT',body:JSON.stringify(dados)});
        for(const v of variacoes)await api(`/api/almoxarifado/produtos/${produto.id}/variacoes`,{method:'POST',body:JSON.stringify(v)});
      }else{
        await api('/api/almoxarifado/produtos',{method:'POST',body:JSON.stringify({...dados,variacoes})});
      }
      closeModal();await renderAlmoxEstoque();
    }catch(err){alert(err.message);}finally{btn.disabled=false;}
  };
};

async function renderAlmoxMovimento(tipo) {
  const panel = $('almoxPanel');
  if (!panel) return;
  try {
    const produtos = await api('/api/almoxarifado/produtos');
    await carregarAlmoxItens();
    const saida = tipo === 'SAIDA';
    panel.innerHTML = `
      ${almoxFluxoBar(saida ? 'saida' : 'entrada')}
      <div class="almox-form-shell">
        <div class="almox-form-head"><span class="almox-form-icon">${saida ? '−' : '+'}</span><div><strong>${saida ? 'Registrar saída' : 'Registrar entrada'}</strong><small>${saida ? 'Informe o material que foi entregue.' : 'Informe o material que chegou ao almoxarifado.'}</small></div></div>
        <form id="almoxMovForm" class="almox-movement-form">
          <label>Produto / variação</label>
          <select name="item_id" required><option value="">Selecione o produto e a variação</option>${produtos.map(p=>`<optgroup label="${escapeHtml(p.descricao)}">${p.variacoes.map(v=>`<option value="${v.item_id}">${escapeHtml(v.rotulo)} — saldo ${Number(v.quantidade_atual)} ${escapeHtml(p.unidade)}</option>`).join('')}</optgroup>`).join('')}</select>
          <label>Quantidade</label><input name="quantidade" type="number" min="1" step="1" value="1" required>
          ${saida ? '<label>Destino</label><input name="destino" placeholder="Ex.: Açougue, RH, Frente de Loja"><label>Responsável</label><input name="responsavel" placeholder="Nome de quem recebeu (opcional)">' : ''}
          <label>Observação <small>(opcional)</small></label><textarea name="observacao" rows="3" placeholder="Alguma informação importante sobre esta movimentação"></textarea>
          <div id="almoxMovMsg" class="almox-form-msg"></div>
          <button class="primary almox-confirm" type="submit">${saida ? 'Confirmar saída' : 'Confirmar entrada'}</button>
        </form>
      </div>`;
    $('almoxMovForm').onsubmit = async e => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.target));
      const btn = e.target.querySelector('button[type="submit"]');
      const msg = $('almoxMovMsg');
      btn.disabled = true; btn.textContent = 'Salvando...'; msg.textContent = '';
      try {
        await api(saida ? '/api/almoxarifado/saidas' : '/api/almoxarifado/entradas', { method: 'POST', body: JSON.stringify(data) });
        e.target.reset();
        msg.textContent = saida ? 'Saída registrada com sucesso.' : 'Entrada registrada com sucesso.';
        msg.className = 'almox-form-msg success';
        const produtosAtualizados = await api('/api/almoxarifado/produtos');
        const select = e.target.querySelector('[name="item_id"]');
        select.innerHTML = '<option value="">Selecione o item</option>' + produtosAtualizados.map(p=>`<optgroup label="${escapeHtml(p.descricao)}">${p.variacoes.map(v=>`<option value="${v.item_id}">${escapeHtml(v.rotulo)} — saldo ${Number(v.quantidade_atual)} ${escapeHtml(p.unidade)}</option>`).join('')}</optgroup>`).join('');
      } catch (err) {
        msg.textContent = err.message; msg.className = 'almox-form-msg error';
      } finally { btn.disabled = false; btn.textContent = saida ? 'Confirmar saída' : 'Confirmar entrada'; }
    };
  } catch (err) {
    panel.innerHTML = `<section class="dash-panel wide"><p class="empty">${escapeHtml(err.message)}</p></section>`;
  }
}

async function renderAlmoxAjustes() {
  const panel=$('almoxPanel');
  if(!panel)return;
  panel.innerHTML='<div class="almox-loading">Carregando ajustes do almoxarifado...</div>';
  try {
    const [produtos,historico]=await Promise.all([
      api('/api/almoxarifado/produtos'),api('/api/almoxarifado/ajustes?limite=100')
    ]);
    const opcoes=produtos.flatMap(p=>p.variacoes.map(v=>({
      id:Number(v.item_id),label:`${p.descricao} • ${v.rotulo}`,saldo:Number(v.quantidade_atual),unidade:p.unidade
    })));
    panel.innerHTML=`${almoxFluxoBar('ajustes')}
      <div class="dashboard-toolbar almox-toolbar"><div><strong>Ajuste de estoque</strong><span>Conferência física com registro permanente de auditoria.</span></div></div>
      <div class="galpao-adjust-alert"><strong>Atenção</strong><span>Use esta função para corrigir divergências de inventário. Entradas e saídas normais devem ser feitas nas respectivas abas. Todo ajuste registra o usuário, motivo e saldos antes/depois.</span></div>
      <section class="dash-panel wide" style="padding:20px">
        <div class="almox-form-shell" style="max-width:760px;margin:auto">
          <label>Pesquisar produto ou variação<input id="almoxAjBusca" placeholder="Digite nome, tamanho ou tipo..."></label>
          <label>Produto / variação<select id="almoxAjItem"><option value="">Selecione a variação</option></select></label>
          <div class="galpao-adjust-current"><span>Saldo atual no sistema</span><strong id="almoxAjSaldo">—</strong></div>
          <label>Quantidade física encontrada<input id="almoxAjFisico" type="number" min="0" step="1" placeholder="Informe a contagem física"></label>
          <div class="galpao-adjust-diff" id="almoxAjDiferenca">Selecione uma variação para conferir.</div>
          <label>Motivo<select id="almoxAjMotivo"><option value="">Selecione...</option><option>Inventário físico</option><option>Erro de lançamento</option><option>Divergência de contagem</option><option>Correção de saldo inicial</option><option>Outro</option></select></label>
          <label>Observação<textarea id="almoxAjObs" rows="3" maxlength="1000" placeholder="Explique a conferência e a razão do ajuste (mínimo 10 caracteres)"></textarea></label>
          <button class="primary" id="almoxAjConfirmar">Confirmar ajuste</button>
        </div>
      </section>
      <section class="dash-panel wide almox-table-wrap"><div class="dashboard-toolbar"><div><strong>Histórico de ajustes</strong><span>Últimos 100 registros; não podem ser excluídos pela interface.</span></div></div>
        <table class="dash-table"><thead><tr><th>Data</th><th>Produto / variação</th><th>Antes → Depois</th><th>Motivo / observação</th><th>Usuário</th></tr></thead><tbody>
        ${historico.map(a=>`<tr><td>${fmtDateTime(a.criado_em)}</td><td><strong>${escapeHtml(a.produto||'Produto antigo')}</strong><small class="almox-cell-note">${escapeHtml(a.variacao||'')}</small></td><td><strong>${Number(a.saldo_anterior)} → ${Number(a.saldo_posterior)}</strong><small class="almox-cell-note">Diferença: ${Number(a.diferenca)>0?'+':''}${Number(a.diferenca)}</small></td><td>${escapeHtml(a.motivo)}<small class="almox-cell-note">${escapeHtml(a.observacao)}</small></td><td>${escapeHtml(a.usuario_nome||'—')}</td></tr>`).join('')||'<tr><td colspan="5" class="empty">Nenhum ajuste registrado.</td></tr>'}
        </tbody></table>
      </section>`;
    const busca=$('almoxAjBusca'),sel=$('almoxAjItem'),fisico=$('almoxAjFisico');
    const atualizarOpcoes=()=>{
      const termo=busca.value.trim().toLocaleLowerCase('pt-BR'),selected=sel.value;
      sel.innerHTML='<option value="">Selecione a variação</option>'+opcoes.filter(o=>o.label.toLocaleLowerCase('pt-BR').includes(termo)).map(o=>`<option value="${o.id}">${escapeHtml(o.label)} — ${o.saldo} ${escapeHtml(o.unidade)}</option>`).join('');
      if([...sel.options].some(o=>o.value===selected))sel.value=selected;
      atualizarSaldo();
    };
    const selecionado=()=>opcoes.find(o=>String(o.id)===sel.value);
    const atualizarSaldo=()=>{
      const item=selecionado();
      $('almoxAjSaldo').textContent=item?`${item.saldo} ${item.unidade}`:'—';
      const n=Number(fisico.value);
      $('almoxAjDiferenca').textContent=!item||fisico.value===''?'Informe a contagem física.':!Number.isSafeInteger(n)||n<0?'Quantidade inválida.':`Diferença: ${n-item.saldo>0?'+':''}${n-item.saldo} ${item.unidade}`;
    };
    busca.oninput=atualizarOpcoes;sel.onchange=atualizarSaldo;fisico.oninput=atualizarSaldo;atualizarOpcoes();
    $('almoxAjConfirmar').onclick=async()=>{
      const item=selecionado(),q=Number(fisico.value),motivo=$('almoxAjMotivo').value,obs=$('almoxAjObs').value.trim();
      if(!item)return alert('Selecione uma variação.');
      if(fisico.value===''||!Number.isSafeInteger(q)||q<0)return alert('Informe uma quantidade física válida.');
      if(q===item.saldo)return alert('A quantidade informada é igual ao saldo atual.');
      if(!motivo||obs.length<10)return alert('Selecione um motivo e informe uma observação com pelo menos 10 caracteres.');
      if(!confirm(`Confirmar ajuste de ${item.label}?\nSaldo anterior: ${item.saldo}\nSaldo físico: ${q}\nDiferença: ${q-item.saldo}\nMotivo: ${motivo}`))return;
      const btn=$('almoxAjConfirmar');btn.disabled=true;
      try {await api('/api/almoxarifado/ajustes',{method:'POST',body:JSON.stringify({item_id:item.id,saldo_conferido:item.saldo,quantidade_fisica:q,motivo,observacao:obs})});await renderAlmoxAjustes();alert('Ajuste registrado com sucesso.');}
      catch(e){alert(e.message);btn.disabled=false;}
    };
  }catch(e){panel.innerHTML=`<section class="dash-panel wide"><p class="empty">${escapeHtml(e.message)}</p></section>`;}
}

async function renderAlmoxHistorico(busca = '', tipo = '') {
  const panel = $('almoxPanel');
  if (!panel) return;
  panel.innerHTML = '<div class="almox-loading">Carregando histórico...</div>';
  try {
    const params = new URLSearchParams();
    if (busca) params.set('busca', busca);
    if (tipo) params.set('tipo', tipo);
    const data = await api(`/api/almoxarifado/historico?${params.toString()}`);
    state.almoxHistorico = data;
    panel.innerHTML = `
      ${almoxFluxoBar('historico')}
      <div class="almox-history-filters">
        <input id="almoxHistBusca" placeholder="Buscar item, destino, responsável..." value="${escapeHtml(busca)}">
        <select id="almoxHistTipo"><option value="">Entradas e saídas</option><option value="ENTRADA" ${tipo === 'ENTRADA' ? 'selected' : ''}>Entradas</option><option value="SAIDA" ${tipo === 'SAIDA' ? 'selected' : ''}>Saídas</option></select>
        <button id="almoxHistBuscar">Filtrar</button>
      </div>
      <section class="dash-panel wide">
        <div class="almox-history-list detailed">
          ${data.map(m => `<div class="almox-history-row">
            <div>${almoxTipoBadge(m.tipo)}<strong>${escapeHtml(m.item_descricao)}</strong><small>${fmtDateTime(m.criado_em)}${m.usuario_nome ? ' • registrado por ' + escapeHtml(m.usuario_nome) : ''}</small>${m.destino || m.responsavel || m.observacao ? `<p>${m.destino ? '<b>Destino:</b> ' + escapeHtml(m.destino) + ' ' : ''}${m.responsavel ? '<b>Responsável:</b> ' + escapeHtml(m.responsavel) + ' ' : ''}${m.observacao ? '<b>Obs.:</b> ' + escapeHtml(m.observacao) : ''}</p>` : ''}</div>
            <div class="almox-history-qty"><strong>${m.tipo === 'SAIDA' ? '−' : '+'}${Number(m.quantidade)}</strong><small>${escapeHtml(m.unidade || 'UND')} • saldo ${Number(m.saldo_posterior)}</small></div>
          </div>`).join('') || '<p class="empty">Nenhuma movimentação encontrada.</p>'}
        </div>
      </section>`;
    const filtrar = () => renderAlmoxHistorico($('almoxHistBusca').value.trim(), $('almoxHistTipo').value);
    $('almoxHistBuscar').onclick = filtrar;
    $('almoxHistTipo').onchange = filtrar;
    $('almoxHistBusca').onkeydown = e => { if (e.key === 'Enter') filtrar(); };
  } catch (err) {
    panel.innerHTML = `<section class="dash-panel wide"><p class="empty">${escapeHtml(err.message)}</p></section>`;
  }
}

window.abrirAlmoxarifado = abrirAlmoxarifado;


// =========================
// V16 - Módulo Galpão
// =========================
function entrarGalpao() {
  if (!exigirModulo('galpao', 'Galpão')) return;
  setModule('galpao');
  boardNavigate('#galpao');
  return abrirGalpao('dashboard');
}

async function carregarGalpaoProdutos(busca = '') {
  const qs = busca ? `?busca=${encodeURIComponent(busca)}` : '';
  state.galpaoProdutos = await api(`/api/galpao/produtos${qs}`);
  return state.galpaoProdutos;
}

function galpaoValidadeLabel(v) { return v ? fmtDate(v) : 'Sem validade'; }
function galpaoTipoBadge(tipo) { return tipo === 'ENTRADA' ? '<span class="galpao-badge entrada">Entrada</span>' : '<span class="galpao-badge saida">Saída</span>'; }

function galpaoFluxoBar(view = state.galpaoView) {
  const etapas = [
    ['produtos', 'Cadastro', '1'],
    ['entrada', 'Entrada', '2'],
    ['saida', 'Saída', '3'],
    ['estoque', 'Estoque atual', '4'],
    ['historico_entradas', 'Histórico entradas', '5'],
    ['historico_saidas', 'Histórico saídas', '6']
  ];
  return `<nav class="galpao-flow" aria-label="Fluxo operacional do Galpão">
    <div class="galpao-flow-label"><strong>Fluxo operacional</strong><span>Siga a mesma sequência do sistema antigo</span></div>
    <div class="galpao-flow-steps">${etapas.map(([codigo, label, n]) => `<button type="button" class="galpao-flow-step ${view === codigo ? 'active' : ''}" onclick="abrirGalpao('${codigo}')"><span class="galpao-flow-number">${n}</span><span>${label}</span></button>`).join('<span class="galpao-flow-arrow">›</span>')}</div>
  </nav>`;
}
function galpaoDiasBadge(dias) {
  const n = Number(dias);
  if (n < 0) return `<span class="galpao-expiry danger">Vencido há ${Math.abs(n)} dia(s)</span>`;
  if (n <= 30) return `<span class="galpao-expiry warning">${n} dia(s)</span>`;
  return `<span class="galpao-expiry ok">${n} dia(s)</span>`;
}

async function abrirGalpao(view = 'dashboard') {
  if (!exigirModulo('galpao', 'Galpão')) return;
  state.galpaoView = view;
  setModule('galpao');
  setView('galpao');
  const metas = {
    dashboard: ['Galpão', 'Visão geral do estoque e das validades.'],
    produtos: ['Produtos do Galpão', 'Cadastro base por código de barras.'],
    estoque: ['Estoque do Galpão', 'Saldo separado por produto, validade e unidades por embalagem.'],
    entrada: ['Entrada no Galpão', 'Registre o recebimento de mercadorias.'],
    saida: ['Saída do Galpão', 'Retire mercadorias do lote correto.'],
    historico: ['Histórico do Galpão', 'Entradas e saídas registradas no sistema.'],
    historico_entradas: ['Histórico de Entradas', 'Todas as entradas registradas no Galpão.'],
    historico_saidas: ['Histórico de Saídas', 'Todas as saídas registradas no Galpão.'],
    validades: ['Validades', 'Acompanhe lotes vencidos ou próximos do vencimento.'],
    importar: ['Importar sistema antigo', 'Migre o controle_estoque.db do projeto Python para o PostgreSQL.'],
    ajustes: ['Ajuste de estoque', 'Regularize quantidades e validades com histórico completo de auditoria.']
  };
  const [titulo, descricao] = metas[view] || metas.dashboard;
  $('setorTitulo').textContent = titulo; $('setorDescricao').textContent = descricao;
  boardNavigate(view === 'dashboard' ? '#galpao' : `#galpao/${view}`);
  if (view === 'dashboard') return renderGalpaoDashboard();
  if (view === 'produtos') return renderGalpaoProdutos();
  if (view === 'estoque') return renderGalpaoEstoque();
  if (view === 'entrada') return renderGalpaoMovimento('ENTRADA');
  if (view === 'saida') return renderGalpaoMovimento('SAIDA');
  if (view === 'historico') return renderGalpaoHistorico();
  if (view === 'historico_entradas') return renderGalpaoHistorico('', 'ENTRADA', true);
  if (view === 'historico_saidas') return renderGalpaoHistorico('', 'SAIDA', true);
  if (view === 'validades') return renderGalpaoValidades();
  if (view === 'importar') return renderGalpaoImportar();
  if (view === 'ajustes') return renderGalpaoAjustes();
}

const GALPAO_AJUSTE_MOTIVOS = ['Erro de entrada','Erro de saída','Divergência de inventário','Avaria não registrada','Unidade/embalagem incorreta','Validade lançada incorretamente','Outro'];
function galpaoMotivosOptions(preferido='') { return GALPAO_AJUSTE_MOTIVOS.map(m=>`<option value="${escapeHtml(m)}" ${m===preferido?'selected':''}>${escapeHtml(m)}</option>`).join(''); }

async function renderGalpaoAjustes(busca='') {
  const panel=$('galpaoPanel');
  panel.innerHTML='<div class="almox-loading">Carregando ajustes...</div>';
  try {
    const hist=await api('/api/galpao/ajustes?limite=100');
    panel.innerHTML=`
      <div class="dashboard-toolbar almox-toolbar"><div><strong>Ajuste de estoque</strong><span>Corrija divergências sem apagar o histórico original.</span></div></div>
      <div class="galpao-adjust-alert"><strong>Auditoria permanente</strong><span>Todo ajuste registra usuário, data/hora, motivo, observação e saldo anterior. Uma correção de validade nunca altera o estoque total do produto.</span></div>
      <div class="galpao-filters galpao-adjust-search"><input id="galpaoAjusteBusca" placeholder="Digite código/EAN ou descrição do produto..." value="${escapeHtml(busca)}"><button id="galpaoAjusteBuscar">Buscar</button></div>
      <div id="galpaoAjusteResultados">${busca?'<div class="almox-loading">Buscando produto...</div>':'<section class="dash-panel wide"><p class="empty">Pesquise um produto para selecionar o lote que precisa de ajuste.</p></section>'}</div>
      <section class="dash-panel wide almox-table-wrap galpao-adjust-history"><div class="dashboard-toolbar"><div><strong>Histórico de ajustes</strong><span>Os ajustes não podem ser apagados.</span></div></div>
        <table class="dash-table galpao-table"><thead><tr><th>Data/hora</th><th>Produto</th><th>Tipo</th><th>Alteração</th><th>Motivo</th><th>Usuário</th></tr></thead><tbody>
        ${hist.map(a=>`<tr><td>${fmtDateTime(a.criado_em)}</td><td><strong>${escapeHtml(a.descricao)}</strong><small class="almox-cell-note mono">${escapeHtml(a.codigo_barra)}</small></td><td><span class="badge">${a.tipo==='QUANTIDADE'?'Quantidade':'Validade'}</span></td><td>${a.tipo==='QUANTIDADE'?`<strong>${Number(a.saldo_anterior)} → ${Number(a.saldo_posterior)}</strong><small class="almox-cell-note">Diferença: ${(Number(a.saldo_posterior)-Number(a.saldo_anterior))>0?'+':''}${Number(a.saldo_posterior)-Number(a.saldo_anterior)}</small>`:`<strong>${galpaoValidadeLabel(a.validade_anterior)} → ${galpaoValidadeLabel(a.validade_nova)}</strong><small class="almox-cell-note">${Number(a.quantidade_movida)} embalagem(ns)</small>`}</td><td>${escapeHtml(a.motivo)}<small class="almox-cell-note">${escapeHtml(a.observacao)}</small></td><td>${escapeHtml(a.usuario_nome||'—')}</td></tr>`).join('')||'<tr><td colspan="6" class="empty">Nenhum ajuste registrado.</td></tr>'}
        </tbody></table></section>`;
    const executar=()=>buscarGalpaoAjuste($('galpaoAjusteBusca').value.trim());
    $('galpaoAjusteBuscar').onclick=executar;
    $('galpaoAjusteBusca').onkeydown=e=>{if(e.key==='Enter')executar();};
    if(busca) await buscarGalpaoAjuste(busca);
  } catch(err) { panel.innerHTML=`<section class="dash-panel wide"><p class="empty">${escapeHtml(err.message)}</p></section>`; }
}

async function buscarGalpaoAjuste(busca) {
  const box=$('galpaoAjusteResultados'); if(!box)return;
  if(!busca){box.innerHTML='<section class="dash-panel wide"><p class="empty">Informe um código/EAN ou descrição.</p></section>';return;}
  box.innerHTML='<div class="almox-loading">Buscando estoque...</div>';
  try {
    const itens=await api(`/api/galpao/ajustes/estoque?busca=${encodeURIComponent(busca)}`);
    const ativos=itens.filter(i=>i.id && Number(i.quantidade)>=0);
    box.innerHTML=`<section class="dash-panel wide almox-table-wrap"><table class="dash-table galpao-table"><thead><tr><th>Código</th><th>Produto</th><th>Validade</th><th>Unid/Emb.</th><th>Estoque sistema</th><th>Ações</th></tr></thead><tbody>
      ${ativos.map(i=>`<tr><td class="mono">${escapeHtml(i.codigo_barra)}</td><td><strong>${escapeHtml(i.descricao)}</strong></td><td>${galpaoValidadeLabel(i.validade)}</td><td>${Number(i.unidades_por_embalagem)}</td><td><strong>${Number(i.quantidade).toLocaleString('pt-BR')}</strong></td><td><div class="galpao-adjust-actions"><button class="primary" onclick="abrirAjusteQuantidade(JSON.parse(decodeURIComponent('${encodeURIComponent(JSON.stringify(i))}')))">Ajustar quantidade</button><button ${Number(i.quantidade)<=0?'disabled title="Lote sem saldo"':''} onclick="abrirCorrecaoValidade(JSON.parse(decodeURIComponent('${encodeURIComponent(JSON.stringify(i))}')))">Corrigir validade</button></div></td></tr>`).join('')||'<tr><td colspan="6" class="empty">Nenhum lote encontrado para este produto.</td></tr>'}
      </tbody></table></section>`;
  } catch(err){box.innerHTML=`<section class="dash-panel wide"><p class="empty">${escapeHtml(err.message)}</p></section>`;}
}

function abrirAjusteQuantidade(item) {
  openModal('Ajustar quantidade',`<div class="galpao-adjust-modal"><div class="galpao-adjust-product"><strong>${escapeHtml(item.descricao)}</strong><span class="mono">${escapeHtml(item.codigo_barra)} • ${galpaoValidadeLabel(item.validade)} • Unid/Emb. ${Number(item.unidades_por_embalagem)}</span></div><div class="galpao-adjust-current"><span>Estoque no sistema</span><strong>${Number(item.quantidade).toLocaleString('pt-BR')}</strong></div><label>Quantidade física encontrada<input id="ajQtdFisica" type="number" min="0" step="1" value="${Number(item.quantidade)}"></label><div id="ajQtdDiferenca" class="galpao-adjust-diff"></div><label>Motivo<select id="ajMotivo"><option value="">Selecione...</option>${galpaoMotivosOptions()}</select></label><label>Observação<textarea id="ajObs" rows="3" maxlength="1000" placeholder="Descreva o que foi conferido e por que o saldo precisa ser corrigido."></textarea></label><button id="ajConfirmar" class="primary">Confirmar ajuste</button></div>`);
  const atualizar=()=>{const n=Number($('ajQtdFisica').value),d=n-Number(item.quantidade);$('ajQtdDiferenca').innerHTML=`Diferença calculada: <strong>${d>0?'+':''}${d}</strong> embalagem(ns)`;}; atualizar(); $('ajQtdFisica').oninput=atualizar;
  $('ajConfirmar').onclick=async()=>{if(!confirm(`Confirmar ajuste?\nEstoque atual: ${item.quantidade}\nNovo estoque: ${$('ajQtdFisica').value}`))return; try{await api('/api/galpao/ajustes/quantidade',{method:'POST',body:JSON.stringify({estoque_id:item.id,quantidade_fisica:$('ajQtdFisica').value,motivo:$('ajMotivo').value,observacao:$('ajObs').value})});closeModal();await renderGalpaoAjustes(item.codigo_barra);}catch(e){alert(e.message);}};
}

function abrirCorrecaoValidade(item) {
  openModal('Corrigir validade',`<div class="galpao-adjust-modal"><div class="galpao-adjust-product"><strong>${escapeHtml(item.descricao)}</strong><span class="mono">${escapeHtml(item.codigo_barra)} • Unid/Emb. ${Number(item.unidades_por_embalagem)}</span></div><div class="galpao-adjust-current"><span>Validade atual</span><strong>${galpaoValidadeLabel(item.validade)}</strong><small>Saldo do lote: ${Number(item.quantidade)} embalagem(ns)</small></div><label>Quantidade a transferir<input id="ajValQtd" type="number" min="1" max="${Number(item.quantidade)}" step="1" value="${Number(item.quantidade)}"></label><label>Nova validade<input id="ajValNova" type="date"></label><label class="galpao-adjust-check"><input id="ajSemValidade" type="checkbox"> Produto/lote sem validade</label><label>Motivo<select id="ajValMotivo"><option value="">Selecione...</option>${galpaoMotivosOptions('Validade lançada incorretamente')}</select></label><label>Observação<textarea id="ajValObs" rows="3" maxlength="1000" placeholder="Descreva a correção realizada."></textarea></label><div class="galpao-adjust-alert compact"><span>A quantidade será transferida para a nova validade. O estoque total do produto permanecerá igual.</span></div><button id="ajValConfirmar" class="primary">Confirmar correção</button></div>`);
  $('ajSemValidade').onchange=()=>{$('ajValNova').disabled=$('ajSemValidade').checked;if($('ajSemValidade').checked)$('ajValNova').value='';};
  $('ajValConfirmar').onclick=async()=>{const qtd=$('ajValQtd').value,nova=$('ajValNova').value,sem=$('ajSemValidade').checked;if(!confirm(`Confirmar correção de validade?\nQuantidade: ${qtd}\nDe: ${galpaoValidadeLabel(item.validade)}\nPara: ${sem?'Sem validade':(nova||'não informada')}`))return;try{await api('/api/galpao/ajustes/validade',{method:'POST',body:JSON.stringify({estoque_id:item.id,quantidade:qtd,validade_nova:nova,sem_validade:sem,motivo:$('ajValMotivo').value,observacao:$('ajValObs').value})});closeModal();await renderGalpaoAjustes(item.codigo_barra);}catch(e){alert(e.message);}};
}

async function renderGalpaoDashboard() {
  const panel = $('galpaoPanel'); panel.innerHTML = '<div class="almox-loading">Carregando Galpão...</div>';
  try {
    const data = await api('/api/galpao/dashboard'); const r = data.resumo || {};
    panel.innerHTML = `
      ${galpaoFluxoBar('dashboard')}
      
      <div class="almox-summary-grid galpao-summary-grid">
        <article class="almox-summary-card"><strong>${Number(r.produtos || 0).toLocaleString('pt-BR')}</strong><span>Produtos cadastrados</span></article>
        <article class="almox-summary-card"><strong>${Number(r.lotes_com_saldo || 0).toLocaleString('pt-BR')}</strong><span>Lotes com saldo</span></article>
        <article class="almox-summary-card"><strong>${Number(r.embalagens_estoque || 0).toLocaleString('pt-BR')}</strong><span>Embalagens em estoque</span></article>
        <article class="almox-summary-card"><strong>${Number(r.unidades_estoque || 0).toLocaleString('pt-BR')}</strong><span>Unidades totais</span></article>
        <article class="almox-summary-card alert"><strong>${Number(r.vencem_60_dias || 0)}</strong><span>Vencem em até 60 dias</span></article>
        <article class="almox-summary-card danger"><strong>${Number(r.vencidos || 0)}</strong><span>Lotes vencidos</span></article>
      </div>
      <section class="dash-panel wide">
        <div class="dashboard-toolbar"><div><strong>Movimentações recentes</strong><span>Últimos registros do Galpão.</span></div><button onclick="abrirGalpao('historico')">Ver histórico</button></div>
        <div class="almox-history-list">${(data.recentes || []).map(m => `<div class="almox-history-row"><div>${galpaoTipoBadge(m.tipo)}<strong>${escapeHtml(m.descricao)}</strong><small>${fmtDate(m.data_movimento)} • ${galpaoValidadeLabel(m.validade)} • ${Number(m.unidades_por_embalagem)} unid/emb${m.usuario_nome ? ' • ' + escapeHtml(m.usuario_nome) : ''}</small></div><div class="almox-history-qty"><strong>${m.tipo === 'SAIDA' ? '−' : '+'}${Number(m.quantidade)}</strong><small>embalagem(ns)</small></div></div>`).join('') || '<p class="empty">Nenhuma movimentação registrada.</p>'}</div>
      </section>`;
  } catch (err) { panel.innerHTML = `<section class="dash-panel wide"><p class="empty">${escapeHtml(err.message)}</p></section>`; }
}

async function renderGalpaoProdutos(busca = '') {
  const panel = $('galpaoPanel'); panel.innerHTML = '<div class="almox-loading">Carregando produtos...</div>';
  try {
    const produtos = await carregarGalpaoProdutos(busca);
    panel.innerHTML = `${galpaoFluxoBar('produtos')}<div class="dashboard-toolbar almox-toolbar"><div><strong>${produtos.length.toLocaleString('pt-BR')} produto(s)</strong><span>O código de barras identifica o produto em entradas e saídas.</span></div><button class="primary" onclick="galpaoProdutoForm()">+ Novo produto</button></div>
      <div class="almox-search"><input id="galpaoBuscaProduto" placeholder="Buscar código ou descrição..." value="${escapeHtml(busca)}"><button id="galpaoBuscarProduto">Buscar</button></div>
      <section class="dash-panel wide almox-table-wrap"><table class="dash-table galpao-table"><thead><tr><th>Código</th><th>Descrição</th><th>Lotes ativos</th><th>Emb.</th><th>Total unid.</th><th>Ação</th></tr></thead><tbody>${produtos.map(p => `<tr><td class="mono">${escapeHtml(p.codigo_barra)}</td><td><strong>${escapeHtml(p.descricao)}</strong></td><td>${Number(p.lotes)}</td><td>${Number(p.embalagens).toLocaleString('pt-BR')}</td><td>${Number(p.unidades).toLocaleString('pt-BR')}</td><td><button onclick="galpaoProdutoForm(${p.id})">Editar</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">Nenhum produto encontrado.</td></tr>'}</tbody></table></section>`;
    const buscar = () => renderGalpaoProdutos($('galpaoBuscaProduto').value.trim()); $('galpaoBuscarProduto').onclick = buscar; $('galpaoBuscaProduto').onkeydown = e => { if (e.key === 'Enter') buscar(); };
  } catch (err) { panel.innerHTML = `<section class="dash-panel wide"><p class="empty">${escapeHtml(err.message)}</p></section>`; }
}

window.galpaoProdutoForm = async (id = null) => {
  if (!state.galpaoProdutos.length) await carregarGalpaoProdutos(); const p = id ? state.galpaoProdutos.find(x => Number(x.id) === Number(id)) : null;
  openModal(p ? 'Editar produto' : 'Novo produto', `<form id="galpaoProdutoForm"><div class="form-grid"><div><label>Código de barras</label><input name="codigo_barra" value="${escapeHtml(p?.codigo_barra || '')}" required autofocus></div><div class="full"><label>Descrição</label><input name="descricao" value="${escapeHtml(p?.descricao || '')}" required></div></div><div class="modal-actions"><button type="button" onclick="closeModal()">Cancelar</button><button class="primary" type="submit">Salvar produto</button></div></form>`);
  $('galpaoProdutoForm').onsubmit = async e => { e.preventDefault(); const data = Object.fromEntries(new FormData(e.target)); try { await api(p ? `/api/galpao/produtos/${p.id}` : '/api/galpao/produtos', { method: p ? 'PUT' : 'POST', body: JSON.stringify(data) }); closeModal(); await renderGalpaoProdutos(); } catch (err) { alert(err.message); } };
};

async function renderGalpaoEstoque(busca = '', validade = '') {
  const panel = $('galpaoPanel');
  panel.innerHTML = '<div class="almox-loading">Carregando estoque...</div>';

  try {
    const qs = new URLSearchParams();

    if (busca) {
      qs.set('busca', busca);
    }

    if (validade) {
      qs.set('validade', validade);
    }

    const dados = await api(`/api/galpao/estoque?${qs}`);

    // V39: a visão padrão mantém produtos zerados visíveis.
    // O backend devolve somente os lotes ativos e, quando o produto não tem
    // saldo, uma única linha operacional marcada como sem_estoque.
    const estoque = dados;

    // Agrupa os lotes pelo produto.
    const grupos = new Map();

    estoque.forEach(item => {
      const chave = String(item.produto_id);

      if (!grupos.has(chave)) {
        grupos.set(chave, {
          produto_id: item.produto_id,
          codigo_barra: item.codigo_barra,
          descricao: item.descricao,
          lotes: []
        });
      }

      grupos.get(chave).lotes.push(item);
    });

    const gruposArray = [...grupos.values()];

    // Resumo do resultado exibido.
    const resumo = gruposArray.reduce(
      (acc, grupo) => {
        acc.produtos += 1;
        acc.lotes += grupo.lotes.filter(item => Number(item.quantidade || 0) > 0).length;

        grupo.lotes.forEach(item => {
          acc.embalagens += Number(
            item.quantidade || 0
          );

          acc.unidades += Number(
            item.total_unidades || 0
          );
        });

        return acc;
      },
      {
        produtos: 0,
        lotes: 0,
        embalagens: 0,
        unidades: 0
      }
    );

    // Define o destaque visual da validade.
    function validadeEstoqueHtml(valor) {
      if (!valor) {
        return `
          <span class="galpao-stock-validade sem-validade">
            Sem validade
          </span>
        `;
      }

      const dataTexto = String(valor).slice(0, 10);
      const partes = dataTexto
        .split('-')
        .map(Number);

      if (
        partes.length !== 3 ||
        partes.some(Number.isNaN)
      ) {
        return `
          <span class="galpao-stock-validade">
            ${escapeHtml(
          galpaoValidadeLabel(valor)
        )}
          </span>
        `;
      }

      const hoje = new Date();

      const hojeUtc = Date.UTC(
        hoje.getFullYear(),
        hoje.getMonth(),
        hoje.getDate()
      );

      const validadeUtc = Date.UTC(
        partes[0],
        partes[1] - 1,
        partes[2]
      );

      const dias = Math.floor(
        (validadeUtc - hojeUtc) / 86400000
      );

      let classe = 'ok';
      let complemento = '';

      if (dias < 0) {
        classe = 'vencido';
        complemento = 'Vencido';
      } else if (dias <= 30) {
        classe = 'urgente';
        complemento = `${dias}d`;
      } else if (dias <= 60) {
        classe = 'atencao';
        complemento = `${dias}d`;
      }

      return `
        <span class="galpao-stock-validade ${classe}">
          <span>
            ${escapeHtml(
        galpaoValidadeLabel(valor)
      )}
          </span>

          ${complemento
          ? `<small>${complemento}</small>`
          : ''
        }
        </span>
      `;
    }

    // Monta os grupos de produtos.
    const linhas = gruposArray
      .map((grupo, grupoIndex) => {
        let totalEmbalagens = 0;
        let totalUnidades = 0;

        const lotes = grupo.lotes
          .map((item, loteIndex) => {
            const quantidade = Number(
              item.quantidade || 0
            );

            const unidades = Number(
              item.total_unidades || 0
            );

            const primeiroLote =
              loteIndex === 0;

            const semEstoque = item.sem_estoque === true || item.sem_estoque === 'true';
            const lotesAtivos = grupo.lotes.filter(l => Number(l.quantidade || 0) > 0).length;
            const multiplo = lotesAtivos > 1;

            totalEmbalagens += quantidade;
            totalUnidades += unidades;

            return `
              <tr
                class="
                  galpao-stock-row
                  ${grupoIndex % 2 === 0
                ? 'grupo-a'
                : 'grupo-b'
              }
                  ${primeiroLote
                ? 'produto-inicio'
                : 'produto-continuacao'
              }
                "
              >

                <td class="mono galpao-stock-code">
                  ${primeiroLote
                ? escapeHtml(
                  item.codigo_barra
                )
                : ''
              }
                </td>

                <td class="galpao-stock-product">

                  ${primeiroLote
                ? `
                        <strong>
                          ${escapeHtml(
                  item.descricao
                )}
                        </strong>

                        ${multiplo
                  ? `
                              <small>
                                ${lotesAtivos}
                                lotes ativos
                              </small>
                            `
                  : ''
                }
                      `
                : `
                        <span
                          class="galpao-lote-continuacao"
                        >
                          ↳ Outro lote
                        </span>
                      `
              }

                </td>

                <td>
                  ${semEstoque
                    ? '<span class="galpao-stock-validade sem-validade">Sem estoque</span>'
                    : validadeEstoqueHtml(item.validade)
                  }
                </td>

                <td
                  class="galpao-stock-number-cell"
                >
                  ${Number(
                item.unidades_por_embalagem
              ).toLocaleString('pt-BR')}
                </td>

                <td
                  class="galpao-stock-number-cell"
                >
                  <span
                    class="almox-stock-number ${quantidade === 0 ? 'zero' : ''}"
                  >
                    ${quantidade.toLocaleString(
                'pt-BR'
              )}
                  </span>
                </td>

                <td
                  class="
                    galpao-stock-number-cell
                    galpao-stock-total-unid
                  "
                >
                  ${unidades.toLocaleString(
                'pt-BR'
              )}
                </td>

              </tr>
            `;
          })
          .join('');

        // Só mostra TOTAL quando houver
        // mais de um lote.
        const total =
          grupo.lotes.filter(item => Number(item.quantidade || 0) > 0).length > 1
            ? `
              <tr
                class="
                  galpao-product-total
                  ${grupoIndex % 2 === 0
              ? 'grupo-a'
              : 'grupo-b'
            }
                "
              >

                <td></td>

                <td colspan="3">

                  <span
                    class="galpao-total-label"
                  >
                    Total do produto
                  </span>

                  <strong>
                    ${escapeHtml(
              grupo.descricao
            )}
                  </strong>

                </td>

                <td
                  class="galpao-stock-number-cell"
                >
                  <strong>
                    ${totalEmbalagens.toLocaleString(
              'pt-BR'
            )}
                  </strong>
                </td>

                <td
                  class="galpao-stock-number-cell"
                >
                  <strong>
                    ${totalUnidades.toLocaleString(
              'pt-BR'
            )}
                  </strong>
                </td>

              </tr>
            `
            : '';

        return `
          <tbody class="galpao-stock-group">

            ${lotes}

            ${total}

          </tbody>
        `;
      })
      .join('');

    panel.innerHTML = `

      ${galpaoFluxoBar('estoque')}

      <div
        class="
          dashboard-toolbar
          galpao-stock-toolbar
        "
      >

        <div>

          <strong>
            Estoque por produto e lote
          </strong>

          <span>
            Cada produto fica agrupado.
            Quando há mais de um lote,
            o total aparece ao final do grupo.
          </span>

        </div>

        <div class="galpao-stock-actions">
          <button
            type="button"
            onclick="galpaoBaixarEstoque('xlsx')"
            title="Baixar todos os itens do estoque atual em Excel"
          >
            Excel
          </button>

          <button
            type="button"
            onclick="galpaoBaixarEstoque('pdf')"
            title="Baixar todos os itens do estoque atual em PDF"
          >
            PDF
          </button>

          <button
            class="primary"
            onclick="abrirGalpao('entrada')"
          >
            + Entrada
          </button>
        </div>

      </div>


      <div class="galpao-stock-summary">

        <div>
          <span>Produtos</span>

          <strong>
            ${resumo.produtos.toLocaleString(
      'pt-BR'
    )}
          </strong>
        </div>

        <div>
          <span>Lotes ativos</span>

          <strong>
            ${resumo.lotes.toLocaleString(
      'pt-BR'
    )}
          </strong>
        </div>

        <div>
          <span>Embalagens</span>

          <strong>
            ${resumo.embalagens.toLocaleString(
      'pt-BR'
    )}
          </strong>
        </div>

        <div>
          <span>Unidades</span>

          <strong>
            ${resumo.unidades.toLocaleString(
      'pt-BR'
    )}
          </strong>
        </div>

      </div>


      <div
        class="
          galpao-filters
          galpao-stock-filters
        "
      >

        <div class="galpao-stock-search">

          <span>⌕</span>

          <input
            id="galpaoEstoqueBusca"
            placeholder="
              Digite o código ou nome do produto...
            "
            value="${escapeHtml(busca)}"
            autocomplete="off"
          >

        </div>


        <select id="galpaoEstoqueValidade">

          <option
            value=""
            ${!validade
        ? 'selected'
        : ''
      }
          >
            Todos os lotes
          </option>

          <option
            value="saldo"
            ${validade === 'saldo'
        ? 'selected'
        : ''
      }
          >
            Somente com saldo
          </option>

          <option
            value="60"
            ${validade === '60'
        ? 'selected'
        : ''
      }
          >
            Vence em até 60 dias
          </option>

          <option
            value="vencidos"
            ${validade === 'vencidos'
        ? 'selected'
        : ''
      }
          >
            Vencidos
          </option>

          <option
            value="sem"
            ${validade === 'sem'
        ? 'selected'
        : ''
      }
          >
            Sem validade
          </option>

        </select>


        <button id="galpaoEstoqueFiltrar">
          Filtrar
        </button>

      </div>


      <section
        class="
          dash-panel
          wide
          almox-table-wrap
          galpao-stock-shell
        "
      >

        <table
          class="
            dash-table
            galpao-table
            galpao-stock-table
          "
        >

          <thead>

            <tr>

              <th>
                Código
              </th>

              <th>
                Produto
              </th>

              <th>
                Validade
              </th>

              <th class="number">
                Unid/Emb.
              </th>

              <th class="number">
                Emb.
              </th>

              <th class="number">
                Total unid.
              </th>

            </tr>

          </thead>


          ${linhas ||
      `
              <tbody>

                <tr>

                  <td
                    colspan="6"
                    class="empty"
                  >
                    Nenhum produto
                    com saldo encontrado.
                  </td>

                </tr>

              </tbody>
            `
      }

        </table>

      </section>
    `;


    const filtrar = () => {
      renderGalpaoEstoque(
        $('galpaoEstoqueBusca')
          .value
          .trim(),

        $('galpaoEstoqueValidade')
          .value
      );
    };


    $('galpaoEstoqueFiltrar').onclick =
      filtrar;


    $('galpaoEstoqueValidade').onchange =
      filtrar;


    $('galpaoEstoqueBusca').onkeydown =
      e => {
        if (e.key === 'Enter') {
          filtrar();
        }
      };


  } catch (err) {

    panel.innerHTML = `
      <section
        class="dash-panel wide"
      >

        <p class="empty">
          ${escapeHtml(err.message)}
        </p>

      </section>
    `;

  }
}

async function renderGalpaoMovimento(tipo) {
  const panel = $('galpaoPanel');
  panel.innerHTML = '<div class="almox-loading">Carregando produtos...</div>';

  try {
    const produtos = await carregarGalpaoProdutos();
    const saida = tipo === 'SAIDA';

    panel.innerHTML = `
      ${galpaoFluxoBar(saida ? 'saida' : 'entrada')}

      <section class="dash-panel wide galpao-form-panel">

        <div class="dashboard-toolbar">
          <div>
            <strong>${saida ? 'Registrar saída' : 'Registrar entrada'}</strong>
            <span>
              ${saida
        ? 'Digite ou bip o código do produto e selecione o lote que será retirado.'
        : 'Digite ou bip o código do produto para continuar.'}
            </span>
          </div>
        </div>

        <form id="galpaoMovForm">

          <div class="form-grid">

            <div class="full">
              <label>Código do produto</label>

              <input
                id="galpaoCodigoProduto"
                type="text"
                inputmode="numeric"
                autocomplete="off"
                placeholder="Digite ou bip o código..."
                autofocus
              >

              <input
                type="hidden"
                name="produto_id"
                id="galpaoMovProduto"
              >

              <div id="galpaoProdutoEncontrado"></div>
            </div>

            ${saida
        ? `
                  <div
                    class="full hidden"
                    id="galpaoLoteArea"
                  >
                    <label>Lote / validade / Unid/Emb.</label>

                    <select
                      id="galpaoMovLote"
                      required
                    >
                      <option value="">
                        Selecione o lote...
                      </option>
                    </select>
                  </div>
                `
        : `
                  <div>
                    <label>Validade</label>
                    <input
                      id="galpaoMovValidade"
                      name="validade"
                      type="date"
                    >
                    <label class="galpao-sem-validade-check" style="display:flex;align-items:center;gap:8px;margin-top:8px;font-weight:500;cursor:pointer;">
                      <input
                        id="galpaoMovSemValidade"
                        type="checkbox"
                        style="width:auto;"
                      >
                      Produto sem validade
                    </label>
                  </div>

                  <div>
                    <label>Unidades por embalagem</label>
                    <input
                      name="unidades_por_embalagem"
                      type="number"
                      min="1"
                      step="1"
                      value="1"
                      required
                    >
                  </div>
                `
      }

            <div>
              <label>Quantidade de embalagens</label>
              <input
                name="quantidade"
                type="number"
                min="1"
                step="1"
                required
              >
            </div>

            <div>
              <label>Data</label>
              <input
                name="data_movimento"
                type="date"
                value="${new Date().toISOString().slice(0, 10)}"
                required
              >
            </div>

            <div class="full">
              <label>Observação (opcional)</label>

              <input
                name="observacao"
                placeholder="Informação complementar..."
              >
            </div>

          </div>

          <div class="modal-actions galpao-form-actions">
            <button
              type="button"
              onclick="abrirGalpao('estoque')"
            >
              Cancelar
            </button>

            <button
              class="primary"
              type="submit"
            >
              ${saida ? 'Registrar saída' : 'Registrar entrada'}
            </button>
          </div>

        </form>
      </section>
    `;

    const codigoInput = $('galpaoCodigoProduto');
    const produtoIdInput = $('galpaoMovProduto');
    const resultado = $('galpaoProdutoEncontrado');

    let produtoAtual = null;
    let timerBusca = null;

    async function buscarProdutoPorCodigo() {
      const codigo = codigoInput.value.trim();

      produtoAtual = null;
      produtoIdInput.value = '';

      if (saida) {
        $('galpaoLoteArea')?.classList.add('hidden');

        if ($('galpaoMovLote')) {
          $('galpaoMovLote').innerHTML =
            '<option value="">Selecione o lote...</option>';
        }
      }

      if (!codigo) {
        resultado.innerHTML = '';
        return;
      }

      const produto = produtos.find(
        p => String(p.codigo_barra || '').trim() === codigo
      );

      if (!produto) {
        resultado.innerHTML = `
          <div class="galpao-produto-status nao-encontrado">
            <strong>Produto não encontrado</strong>
            <span>Confira o código informado.</span>
          </div>
        `;
        return;
      }

      produtoAtual = produto;
      produtoIdInput.value = produto.id;

      resultado.innerHTML = `
        <div class="galpao-produto-status encontrado">
          <span class="galpao-produto-ok">✓</span>

          <div>
            <strong>${escapeHtml(produto.descricao)}</strong>
            <small>
              Código: ${escapeHtml(produto.codigo_barra)}
            </small>
          </div>
        </div>
      `;

      if (saida) {
        const loteArea = $('galpaoLoteArea');
        const loteSelect = $('galpaoMovLote');

        loteArea.classList.remove('hidden');
        loteSelect.disabled = true;

        loteSelect.innerHTML =
          '<option value="">Carregando lotes...</option>';

        try {
          const lotes = await api(
            `/api/galpao/produtos/${produto.id}/estoque`
          );

          const disponiveis = lotes.filter(
            lote => Number(lote.quantidade) > 0
          );

          if (!disponiveis.length) {
            loteSelect.innerHTML = `
              <option value="">
                Produto sem estoque disponível
              </option>
            `;

            resultado.innerHTML += `
              <div class="galpao-produto-alerta">
                Este produto não possui saldo disponível.
              </div>
            `;

            return;
          }

          loteSelect.innerHTML =
            '<option value="">Selecione o lote...</option>' +
            disponiveis.map(lote => `
              <option
                value="${lote.validade || ''}|${lote.unidades_por_embalagem}"
              >
                ${galpaoValidadeLabel(lote.validade)}
                • ${lote.unidades_por_embalagem} unid/emb
                • saldo ${Number(lote.quantidade).toLocaleString('pt-BR')} emb.
              </option>
            `).join('');

          loteSelect.disabled = false;

        } catch (err) {
          loteSelect.innerHTML = `
            <option value="">
              Erro ao carregar lotes
            </option>
          `;
        }
      }
    }

    codigoInput.addEventListener('input', () => {
      clearTimeout(timerBusca);

      timerBusca = setTimeout(() => {
        buscarProdutoPorCodigo();
      }, 250);
    });

    codigoInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        clearTimeout(timerBusca);
        buscarProdutoPorCodigo();
      }
    });

    if (!saida) {
      const validadeInput = $('galpaoMovValidade');
      const semValidadeCheck = $('galpaoMovSemValidade');

      semValidadeCheck?.addEventListener('change', () => {
        if (!validadeInput) return;
        if (semValidadeCheck.checked) {
          validadeInput.value = '';
          validadeInput.disabled = true;
        } else {
          validadeInput.disabled = false;
        }
      });
    }

    $('galpaoMovForm').onsubmit = async e => {
      e.preventDefault();

      if (!produtoAtual || !produtoIdInput.value) {
        alert('Digite um código de produto válido.');
        codigoInput.focus();
        return;
      }

      const raw = Object.fromEntries(
        new FormData(e.target)
      );

      if (saida) {
        const lote = $('galpaoMovLote').value;

        if (!lote) {
          alert('Selecione o lote.');
          return;
        }

        const [validade, unidades] = lote.split('|');

        raw.validade = validade;
        raw.unidades_por_embalagem = Number(unidades);
      }

      try {
        await api(
          saida
            ? '/api/galpao/saidas'
            : '/api/galpao/entradas',
          {
            method: 'POST',
            body: JSON.stringify(raw)
          }
        );

        alert(
          `${saida ? 'Saída' : 'Entrada'} registrada com sucesso.`
        );

        await abrirGalpao('estoque');

      } catch (err) {
        alert(err.message);
      }
    };

    codigoInput.focus();

  } catch (err) {
    panel.innerHTML = `
      <section class="dash-panel wide">
        <p class="empty">
          ${escapeHtml(err.message)}
        </p>
      </section>
    `;
  }
}

function galpaoPodeEstornar(m) {
  if (!m || m.estornado || !m.dentro_prazo_estorno || m.origem !== 'WEB') return false;
  const perfil=String(state.usuario?.perfil||'').toLowerCase();
  const admin=['administrador_principal','administrador','admin'].includes(perfil) || state.usuario?.administrador_principal===true;
  return admin || Number(m.usuario_id)===Number(state.usuario?.id);
}

window.estornarGalpaoMov = (id) => {
  const m=(state.galpaoHistoricoAtual||[]).find(x=>Number(x.id)===Number(id));
  if(!m) return;
  const acao=m.tipo==='ENTRADA'?'retirará':'devolverá';
  openModal(`Estornar ${m.tipo==='ENTRADA'?'entrada':'saída'}`, `
    <form id="galpaoEstornoForm">
      <div class="task-detail">
        <h3>${escapeHtml(m.descricao)}</h3>
        <div class="detail-grid">
          <span><b>Código</b>${escapeHtml(m.codigo_barra)}</span>
          <span><b>Quantidade</b>${Number(m.quantidade).toLocaleString('pt-BR')} emb.</span>
          <span><b>Validade</b>${galpaoValidadeLabel(m.validade)}</span>
          <span><b>Impacto</b>O estorno ${acao} ${Number(m.quantidade).toLocaleString('pt-BR')} emb. do estoque.</span>
        </div>
      </div>
      <label>Motivo do estorno</label>
      <select id="galpaoEstornoMotivo" required>
        <option value="">Selecione...</option>
        <option>Erro de quantidade</option><option>Produto incorreto</option><option>Validade incorreta</option><option>Lançamento duplicado</option><option value="Outro">Outro</option>
      </select>
      <div id="galpaoEstornoOutroArea" class="hidden" style="margin-top:10px"><label>Descreva o motivo</label><textarea id="galpaoEstornoOutro" maxlength="500"></textarea></div>
      <p class="hint">O registro não será apagado: ficará marcado como ESTORNADO para auditoria. Esta ação só é permitida nas primeiras 24 horas.</p>
      <div class="modal-actions"><button type="button" onclick="closeModal()">Cancelar</button><button class="danger" type="submit">Confirmar estorno</button></div>
    </form>`);
  const sel=$('galpaoEstornoMotivo'), area=$('galpaoEstornoOutroArea');
  sel.onchange=()=>area.classList.toggle('hidden',sel.value!=='Outro');
  $('galpaoEstornoForm').onsubmit=async e=>{
    e.preventDefault(); let motivo=sel.value;
    if(motivo==='Outro'){const detalhe=$('galpaoEstornoOutro').value.trim();if(!detalhe){alert('Descreva o motivo do estorno.');return;}motivo=`Outro: ${detalhe}`;}
    if(!motivo)return;
    const btn=e.target.querySelector('button[type="submit"]');btn.disabled=true;btn.textContent='Estornando...';
    try{await api(`/api/galpao/movimentacoes/${m.id}/estornar`,{method:'POST',body:JSON.stringify({motivo})});closeModal();await renderGalpaoHistorico('',m.tipo,true);alert('Movimentação estornada com sucesso. O estoque foi atualizado e a auditoria foi preservada.');}
    catch(err){alert(err.message);btn.disabled=false;btn.textContent='Confirmar estorno';}
  };
};

async function renderGalpaoHistorico(busca = '', tipo = '', fixo = false) {
  const panel = $('galpaoPanel');
  panel.innerHTML = '<div class="almox-loading">Carregando histórico...</div>';

  try {
    const qs = new URLSearchParams({ limite: '500' });
    if (busca) qs.set('busca', busca);
    if (tipo) qs.set('tipo', tipo);

    const data = await api(`/api/galpao/historico?${qs}`);
    state.galpaoHistoricoAtual = data;

    const viewAtual =
      tipo === 'ENTRADA' && fixo
        ? 'historico_entradas'
        : (
          tipo === 'SAIDA' && fixo
            ? 'historico_saidas'
            : 'historico'
        );

    const titulo =
      tipo === 'ENTRADA'
        ? 'Histórico de entradas'
        : (
          tipo === 'SAIDA'
            ? 'Histórico de saídas'
            : 'Histórico completo'
        );

    const podeCopiar = fixo && (tipo === 'ENTRADA' || tipo === 'SAIDA');

    panel.innerHTML = `
      ${galpaoFluxoBar(viewAtual)}

      <div class="dashboard-toolbar almox-toolbar galpao-history-head">
        <div>
          <strong>${titulo}</strong>
          <span>${data.length.toLocaleString('pt-BR')} registro(s) exibido(s).</span>
        </div>

        ${podeCopiar ? `
          <div class="galpao-copy-actions">
            <span id="galpaoCopyCount">0 selecionado(s)</span>

            <button
              type="button"
              id="galpaoCopiarSelecionados"
              class="primary"
              disabled
            >
              Copiar selecionados
            </button>

            <button
              type="button"
              id="galpaoLimparSelecao"
              disabled
            >
              Limpar seleção
            </button>
          </div>
        ` : ''}
      </div>

      <div class="galpao-filters ${fixo ? 'galpao-filters-simple' : ''}">
        <input
          id="galpaoHistBusca"
          placeholder="Código, produto ou observação..."
          value="${escapeHtml(busca)}"
        >

        ${fixo
        ? ''
        : `
            <select id="galpaoHistTipo">
              <option value="">Entradas e saídas</option>
              <option value="ENTRADA" ${tipo === 'ENTRADA' ? 'selected' : ''}>
                Entradas
              </option>
              <option value="SAIDA" ${tipo === 'SAIDA' ? 'selected' : ''}>
                Saídas
              </option>
            </select>
          `
      }

        <button id="galpaoHistFiltrar">
          Filtrar
        </button>
      </div>

      ${podeCopiar ? `
        <div class="galpao-copy-hint">
          Marque os registros do carregamento e clique em
          <strong>Copiar selecionados</strong>.
          O texto será copiado no formato:
          <span>código &nbsp;|&nbsp; quantidade (2 colunas no Excel)</span>
        </div>
      ` : ''}

      <section class="dash-panel wide almox-table-wrap">
        <table class="dash-table galpao-table galpao-history-table ${podeCopiar ? 'galpao-history-selectable' : ''}">
          <thead>
            <tr>
              ${podeCopiar ? `
                <th class="galpao-select-col">
                  <label
                    class="galpao-history-check"
                    title="Selecionar todos os registros exibidos"
                  >
                    <input
                      type="checkbox"
                      id="galpaoSelecionarTodos"
                      aria-label="Selecionar todos"
                    >
                  </label>
                </th>
              ` : ''}

              <th>Data</th>
              <th>Código</th>
              <th>Produto</th>
              <th>Validade</th>
              <th>Unid/Emb.</th>
              <th>Quantidade</th>
              <th>Usuário / observação</th>
              <th>Ações</th>
            </tr>
          </thead>

          <tbody>
            ${data.map((m, index) => `
              <tr
                class="${podeCopiar ? 'galpao-history-select-row' : ''}"
                ${podeCopiar ? `data-copy-index="${index}"` : ''}
              >
                ${podeCopiar ? `
                  <td class="galpao-select-col">
                    ${m.estornado ? '<span title="Registro estornado">—</span>' : `<label class="galpao-history-check">
                      <input type="checkbox" class="galpaoHistCheck" data-index="${index}" aria-label="Selecionar ${escapeHtml(m.descricao)}">
                    </label>`}
                  </td>
                ` : ''}

                <td>${fmtDate(m.data_movimento)}</td>

                <td class="mono">
                  ${escapeHtml(m.codigo_barra)}
                </td>

                <td>
                  <strong>${escapeHtml(m.descricao)}</strong>
                  ${!fixo
          ? `
                      <small class="almox-cell-note">
                        ${m.tipo === 'ENTRADA' ? 'Entrada' : 'Saída'}
                      </small>
                    `
          : ''
        }
                </td>

                <td>${galpaoValidadeLabel(m.validade)}</td>

                <td>${Number(m.unidades_por_embalagem)}</td>

                <td>
                  <strong
                    class="galpao-history-qty ${m.tipo === 'SAIDA' ? 'saida' : 'entrada'}"
                  >
                    ${m.tipo === 'SAIDA' ? '−' : '+'}${Number(m.quantidade).toLocaleString('pt-BR')}
                  </strong>
                </td>

                <td>
                  <span>
                    ${m.usuario_nome
          ? escapeHtml(m.usuario_nome)
          : (
            m.origem === 'SQLITE'
              ? 'Importado do Python'
              : '—'
          )
        }
                  </span>

                  ${m.observacao
          ? `
                      <small class="almox-cell-note">
                        ${escapeHtml(m.observacao)}
                      </small>
                    `
          : ''
        }
                  ${m.estornado ? `<small class="almox-cell-note"><strong>ESTORNADO</strong> • ${m.estornado_por_nome ? escapeHtml(m.estornado_por_nome) : 'Usuário'} • ${fmtDateTime(m.estornado_em)}<br>Motivo: ${escapeHtml(m.motivo_estorno || '—')}</small>` : ''}
                </td>
                <td>
                  ${m.estornado ? '<span class="badge">Estornado</span>' : (galpaoPodeEstornar(m) ? `<button type="button" class="danger" onclick="estornarGalpaoMov(${m.id})">Estornar</button>` : '<span class="muted">—</span>')}
                </td>
              </tr>
            `).join('') || `
              <tr>
                <td
                  colspan="${podeCopiar ? '9' : '8'}"
                  class="empty"
                >
                  Nenhuma movimentação encontrada.
                </td>
              </tr>
            `}
          </tbody>
        </table>
      </section>
    `;

    const filtrar = () => {
      const novaBusca = $('galpaoHistBusca').value.trim();
      const novoTipo = fixo ? tipo : $('galpaoHistTipo').value;

      renderGalpaoHistorico(
        novaBusca,
        novoTipo,
        fixo
      );
    };

    $('galpaoHistFiltrar').onclick = filtrar;

    if (!fixo) {
      $('galpaoHistTipo').onchange = filtrar;
    }

    $('galpaoHistBusca').onkeydown = e => {
      if (e.key === 'Enter') {
        filtrar();
      }
    };

    if (podeCopiar) {
      const checks = [
        ...document.querySelectorAll('.galpaoHistCheck')
      ];

      const selecionarTodos = $('galpaoSelecionarTodos');
      const copiarBtn = $('galpaoCopiarSelecionados');
      const limparBtn = $('galpaoLimparSelecao');
      const contador = $('galpaoCopyCount');

      const selecionados = () =>
        checks.filter(check => check.checked);

      const atualizarSelecao = () => {
        const marcados = selecionados();
        const quantidade = marcados.length;

        contador.textContent =
          `${quantidade} selecionado(s)`;

        copiarBtn.disabled = quantidade === 0;
        limparBtn.disabled = quantidade === 0;

        if (selecionarTodos) {
          selecionarTodos.checked =
            checks.length > 0 &&
            quantidade === checks.length;

          selecionarTodos.indeterminate =
            quantidade > 0 &&
            quantidade < checks.length;
        }

        document
          .querySelectorAll('.galpao-history-select-row')
          .forEach(row => {
            const check = row.querySelector('.galpaoHistCheck');
            row.classList.toggle(
              'selected',
              Boolean(check?.checked)
            );
          });
      };

      checks.forEach(check => {
        check.addEventListener(
          'change',
          atualizarSelecao
        );
      });

      if (selecionarTodos) {
        selecionarTodos.addEventListener(
          'change',
          () => {
            checks.forEach(check => {
              check.checked =
                selecionarTodos.checked;
            });

            atualizarSelecao();
          }
        );
      }

      limparBtn.addEventListener(
        'click',
        () => {
          checks.forEach(check => {
            check.checked = false;
          });

          if (selecionarTodos) {
            selecionarTodos.checked = false;
            selecionarTodos.indeterminate = false;
          }

          atualizarSelecao();
        }
      );

      async function copiarTexto(texto) {
        if (
          navigator.clipboard &&
          window.isSecureContext
        ) {
          await navigator.clipboard.writeText(texto);
          return;
        }

        const area = document.createElement('textarea');
        area.value = texto;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        area.style.pointerEvents = 'none';

        document.body.appendChild(area);
        area.select();

        const sucesso =
          document.execCommand('copy');

        area.remove();

        if (!sucesso) {
          throw new Error(
            'Não foi possível copiar automaticamente.'
          );
        }
      }

      copiarBtn.addEventListener(
        'click',
        async () => {
          const marcados = selecionados();

          if (!marcados.length) {
            return;
          }

          // Consolida os registros selecionados pelo código do produto.
          // Lotes/validades diferentes do mesmo código são somados antes da cópia.
          const totaisPorCodigo = new Map();

          marcados.forEach(check => {
            const registro =
              data[Number(check.dataset.index)];

            const codigo =
              String(registro.codigo_barra || '').trim();

            if (!codigo) return;

            // A quantidade copiada representa a quantidade física movimentada.
            // Por isso, tanto entradas quanto saídas são copiadas como valor positivo.
            const quantidade =
              Math.abs(Number(registro.quantidade || 0));

            totaisPorCodigo.set(
              codigo,
              (totaisPorCodigo.get(codigo) || 0) + quantidade
            );
          });

          const linhas = [...totaisPorCodigo.entries()]
            .map(([codigo, quantidade]) =>
              `${codigo}\t${quantidade}`
            );

          const texto = linhas.join('\n');
          const textoOriginal = copiarBtn.textContent;

          try {
            await copiarTexto(texto);

            copiarBtn.textContent =
              `✓ ${linhas.length} código(s) copiado(s)`;

            copiarBtn.classList.add('copiado');

            setTimeout(() => {
              copiarBtn.textContent =
                textoOriginal;

              copiarBtn.classList.remove('copiado');
            }, 1800);

          } catch (err) {
            alert(
              'Não foi possível copiar automaticamente. ' +
              'Tente novamente ou verifique a permissão do navegador.'
            );
          }
        }
      );

      atualizarSelecao();
    }

  } catch (err) {
    panel.innerHTML = `
      <section class="dash-panel wide">
        <p class="empty">
          ${escapeHtml(err.message)}
        </p>
      </section>
    `;
  }
}


async function renderGalpaoValidades(dias = 90, busca = '') {
  const panel = $('galpaoPanel'); panel.innerHTML = '<div class="almox-loading">Carregando validades...</div>'; try {
    const qs = new URLSearchParams({ dias: String(dias) }); if (busca) qs.set('busca', busca); const data = await api(`/api/galpao/validades?${qs}`);
    panel.innerHTML = `${galpaoFluxoBar('validades')}<div class="dashboard-toolbar"><div><strong>Controle de validades</strong><span>Inclui vencidos e lotes que vencem dentro do período escolhido.</span></div></div><div class="galpao-filters"><input id="galpaoValBusca" placeholder="Código ou descrição..." value="${escapeHtml(busca)}"><select id="galpaoValDias"><option value="30" ${Number(dias) === 30 ? 'selected' : ''}>Próximos 30 dias</option><option value="60" ${Number(dias) === 60 ? 'selected' : ''}>Próximos 60 dias</option><option value="90" ${Number(dias) === 90 ? 'selected' : ''}>Próximos 90 dias</option><option value="180" ${Number(dias) === 180 ? 'selected' : ''}>Próximos 180 dias</option><option value="365" ${Number(dias) === 365 ? 'selected' : ''}>Próximo ano</option></select><button id="galpaoValFiltrar">Filtrar</button></div><section class="dash-panel wide almox-table-wrap"><table class="dash-table galpao-table"><thead><tr><th>Produto</th><th>Validade</th><th>Situação</th><th>Unid/Emb.</th><th>Emb.</th><th>Total unid.</th></tr></thead><tbody>${data.map(x => `<tr><td><strong>${escapeHtml(x.descricao)}</strong><small class="almox-cell-note">${escapeHtml(x.codigo_barra)}</small></td><td>${fmtDate(x.validade)}</td><td>${galpaoDiasBadge(x.dias_restantes)}</td><td>${Number(x.unidades_por_embalagem)}</td><td>${Number(x.quantidade).toLocaleString('pt-BR')}</td><td>${Number(x.total_unidades).toLocaleString('pt-BR')}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Nenhum lote nesse período.</td></tr>'}</tbody></table></section>`;
    const f = () => renderGalpaoValidades(Number($('galpaoValDias').value), $('galpaoValBusca').value.trim()); $('galpaoValFiltrar').onclick = f; $('galpaoValDias').onchange = f; $('galpaoValBusca').onkeydown = e => { if (e.key === 'Enter') f(); };
  } catch (err) { panel.innerHTML = `<section class="dash-panel wide"><p class="empty">${escapeHtml(err.message)}</p></section>`; }
}

async function renderGalpaoImportar() {
  const panel = $('galpaoPanel'); if (state.usuario?.perfil !== 'administrador_principal') { panel.innerHTML = '<section class="dash-panel wide"><p class="empty">Somente o Administrador Principal pode executar a migração do banco antigo.</p></section>'; return; }
  panel.innerHTML = `${galpaoFluxoBar('importar')}<section class="dash-panel wide galpao-import"><div class="dashboard-toolbar"><div><strong>Importar controle_estoque.db</strong><span>Use o banco ATUAL que está sendo alimentado no sistema Python no momento da implantação.</span></div></div><div class="galpao-import-warning"><strong>Importante</strong><span>O banco que usamos durante o desenvolvimento possui dados antigos de teste. Na implantação, selecione o arquivo atualizado do computador do Galpão.</span></div><form id="galpaoPreviewForm"><label>Arquivo SQLite (.db)</label><input id="galpaoArquivoDb" name="arquivo" type="file" accept=".db" required><div class="modal-actions"><button class="primary" type="submit">Analisar arquivo</button></div></form><div id="galpaoImportResumo"></div></section>`;
  $('galpaoPreviewForm').onsubmit = async e => { e.preventDefault(); const file = $('galpaoArquivoDb').files[0]; if (!file) return; const fd = new FormData(); fd.append('arquivo', file); const btn = e.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Analisando...'; try { const r = await apiForm('/api/galpao/importar/preview', fd); $('galpaoImportResumo').innerHTML = `<div class="galpao-import-summary"><h3>Arquivo válido</h3><div class="galpao-import-counts"><div><strong>${r.produtos}</strong><span>Produtos</span></div><div><strong>${r.estoque}</strong><span>Lotes de estoque</span></div><div><strong>${r.entradas}</strong><span>Entradas</span></div><div><strong>${r.saidas}</strong><span>Saídas</span></div></div>${r.possui_dados_atuais ? '<label class="galpao-replace"><input id="galpaoSubstituir" type="checkbox"> Substituir completamente os dados atuais do módulo Galpão</label>' : '<p class="hint">O módulo Galpão está vazio e pronto para receber esta base.</p>'}<button class="primary" id="galpaoExecutarImport">Importar para a Plataforma</button></div>`; $('galpaoExecutarImport').onclick = () => executarImportacaoGalpao(file, r.possui_dados_atuais); } catch (err) { alert(err.message); } finally { btn.disabled = false; btn.textContent = 'Analisar arquivo'; } };
}

async function executarImportacaoGalpao(file, possuiDados) {
  const substituir = possuiDados && Boolean($('galpaoSubstituir')?.checked);
  if (possuiDados && !substituir) return alert('Como já existem dados no módulo, marque a opção de substituir completamente os dados atuais.');
  if (!confirm('Confirmar a migração deste banco para o módulo Galpão?' + (substituir ? ' Os dados atuais do Galpão serão substituídos.' : ''))) return;

  const fd = new FormData();
  fd.append('arquivo', file);
  fd.append('substituir', String(substituir));
  fd.append('confirmacao', 'IMPORTAR');

  const btn = $('galpaoExecutarImport');
  btn.disabled = true;
  btn.textContent = 'Importando...';

  const summary = btn.closest('.galpao-import-summary');
  let loading = summary?.querySelector('.galpao-import-loading');
  if (!loading && summary) {
    loading = document.createElement('div');
    loading.className = 'galpao-import-loading';
    loading.innerHTML = `
      <div class="galpao-import-loading-head">
        <strong>Importando banco do Galpão...</strong>
        <span id="galpaoImportPercent">0%</span>
      </div>
      <div class="galpao-import-progress"><div id="galpaoImportProgressBar"></div></div>
      <span id="galpaoImportStatus">Preparando a substituição segura dos dados...</span>
      <small>Não feche, atualize ou saia desta página até a conclusão.</small>
    `;
    btn.insertAdjacentElement('beforebegin', loading);
  }

  const bar = $('galpaoImportProgressBar');
  const percent = $('galpaoImportPercent');
  const status = $('galpaoImportStatus');
  let progresso = 4;
  const atualizar = () => {
    if (!bar || !percent) return;
    bar.style.width = `${progresso}%`;
    percent.textContent = `${Math.round(progresso)}%`;
    if (status) {
      if (progresso < 25) status.textContent = 'Preparando produtos e estoque...';
      else if (progresso < 55) status.textContent = 'Gravando estoque no PostgreSQL...';
      else if (progresso < 82) status.textContent = 'Importando histórico de entradas e saídas...';
      else status.textContent = 'Finalizando e validando a transação...';
    }
  };
  atualizar();
  const timer = setInterval(() => {
    // Indicador visual: avança gradualmente ate 92% e so chega a 100% apos resposta do servidor.
    const incremento = progresso < 35 ? 5 : progresso < 70 ? 3 : progresso < 88 ? 1.5 : 0.5;
    progresso = Math.min(92, progresso + incremento);
    atualizar();
  }, 650);

  try {
    const r = await apiForm('/api/galpao/importar', fd);
    clearInterval(timer);
    progresso = 100;
    atualizar();
    if (status) status.textContent = 'Importação concluída com sucesso.';
    const i = r.importacao;
    await new Promise(resolve => setTimeout(resolve, 300));
    alert(`Migração concluída.\nProdutos: ${i.produtos_importados}\nEstoque: ${i.estoque_importado}\nEntradas: ${i.entradas_importadas}\nSaídas: ${i.saidas_importadas}`);
    state.galpaoProdutos = [];
    await abrirGalpao('dashboard');
  } catch (err) {
    clearInterval(timer);
    if (loading) loading.classList.add('erro');
    if (status) status.textContent = 'A importação não foi concluída. Nenhuma importação parcial foi confirmada.';
    alert(err.message);
    btn.disabled = false;
    btn.textContent = 'Tentar importar novamente';
  }
}

window.abrirGalpao = abrirGalpao;



// =========================
// V36 - Consulta de Produtos GZ + Consulta em Lote, filtros e cópia Excel corrigida
// =========================
function atualizarMenuProdutosGz(modo = 'consulta') {
  $('btnProdutosGzConsulta')?.classList.toggle('active', modo === 'consulta');
  $('btnProdutosGzLote')?.classList.toggle('active', modo === 'lote');
  $('btnMonitorSemVendas')?.classList.toggle('active', modo === 'monitor');
}

function entrarProdutosGz() {
  if (!exigirModulo('consulta_produtos', 'Consulta de Produtos')) return;
  setModule('produtos-gz');
  setView('produtos-gz');
  atualizarMenuProdutosGz('consulta');
  $('setorTitulo').textContent = 'Consulta de Produtos';
  $('setorDescricao').textContent = 'Consulte preço, custo, margem e estoque diretamente da GZ.';
  boardNavigate('#consulta-produtos');
  renderProdutosGz();
}

function entrarProdutosGzLote() {
  if (!exigirModulo('consulta_produtos', 'Consulta de Produtos')) return;
  setModule('produtos-gz');
  setView('produtos-gz');
  atualizarMenuProdutosGz('lote');
  $('setorTitulo').textContent = 'Consulta em Lote';
  $('setorDescricao').textContent = 'Cole produtos da Scanntech, Excel ou qualquer lista de códigos e consulte tudo de uma vez.';
  boardNavigate('#consulta-produtos-lote');
  renderProdutosGzLote();
}

function brl(value) {
  const n = Number(value || 0);
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function numPt(value, casas = 3) {
  const n = Number(value || 0);
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: casas });
}

function produtoGzStatus(p) {
  return String(p?.situacao || '').trim().toUpperCase();
}

function produtoGzNaoAtivo(p) {
  const status = produtoGzStatus(p);
  return Boolean(status) && status !== 'ATIVO';
}

let prodGzConsultaSeq = 0;

function renderProdutosGz() {
  const panel = $('produtosGzPanel');
  const atual = state.produtoGzAtual;
  panel.innerHTML = `
    <div class="prod-gz-shell">
      <section class="prod-gz-search-card">
        <div class="prod-gz-search-head"><div><strong>Buscar produto</strong><span>Use código, EAN ou a busca GZ: coca (começa), %coca (contém), %coca %100 (contém ambos).</span></div></div>
        <form id="prodGzForm" class="prod-gz-search-row">
          <select id="prodGzTipo">
            <option value="codigoBarras">Código de barras / EAN</option>
            <option value="codigoInterno">Código interno</option>
            <option value="descricao">Descrição</option>
          </select>
          <input id="prodGzBusca" autocomplete="off" inputmode="search" placeholder="Ex.: 7894900010398" value="">
          <button id="prodGzCamera" class="prod-gz-camera-btn" type="button" title="Ler código de barras pela câmera" aria-label="Ler código de barras pela câmera">
            <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M8 9v6m3-6v6m3-6v6m2-6v6"/></svg>
            <span>Ler código</span>
          </button>
          <button type="submit">Consultar</button>
        </form>
        <p id="prodGzCameraMsg" class="prod-gz-camera-msg" role="status" aria-live="polite" hidden></p>
        <div class="prod-gz-hint">Consulta somente leitura. Nenhuma informação é alterada na GZ.</div>
      </section>
      <div class="prod-gz-tabs">
        <button class="prod-gz-tab active" id="prodGzTabResumo" type="button">Resumo</button>
        <button class="prod-gz-tab" id="prodGzTabVendas" type="button">Vendas</button>
        <button class="prod-gz-tab disabled" type="button" title="Em desenvolvimento">Movimentações · em desenvolvimento</button>
      </div>
      <div id="prodGzConteudo">${atual ? produtoGzCard(atual) : '<div class="prod-gz-empty">Pesquise um produto para visualizar as informações.</div>'}</div>
    </div>`;

  const tipo = $('prodGzTipo');
  const busca = $('prodGzBusca');
  const form = $('prodGzForm');
  const botaoCamera = $('prodGzCamera');
  const cameraMsg = $('prodGzCameraMsg');
  const limparAvisoCamera = () => { cameraMsg.hidden = true; cameraMsg.textContent = ''; };
  const avisoCamera = msg => { cameraMsg.textContent = msg; cameraMsg.hidden = false; };
  const telaAtiva = () => form.isConnected && $('prodGzForm') === form && state.module === 'produtos-gz' && state.view === 'produtos-gz' && !panel.classList.contains('hidden');
  tipo.onchange = () => {
    busca.placeholder = tipo.value === 'codigoBarras' ? 'Ex.: 7894900010398' : tipo.value === 'codigoInterno' ? 'Ex.: 5300' : 'Ex.: coca cola';
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    limparAvisoCamera();
    await consultarProdutoGz(tipo.value, busca.value.trim());
  };
  botaoCamera.onclick = async () => {
    limparAvisoCamera();
    if (!window.ManairaBarcodeCamera) {
      avisoCamera('Leitor de câmera indisponível. Digite o código ou utilize o leitor físico.');
      return;
    }
    botaoCamera.disabled = true;
    try {
      await window.ManairaBarcodeCamera.open({onDetected: async codigo => {
        if (!telaAtiva()) return;
        const valor = String(codigo ?? '').trim();
        if (!valor) { avisoCamera('Código vazio. Tente novamente.'); return; }
        // O código é texto: não remover zeros à esquerda nem converter a número.
        tipo.value = 'codigoBarras';
        tipo.onchange();
        busca.value = valor;
        limparAvisoCamera();
        await consultarProdutoGz('codigoBarras', valor);
      }});
    } catch (err) {
      if (!telaAtiva()) return;
      const nomes = {
        NotAllowedError: 'Acesso à câmera negado. Permita a câmera nas configurações do navegador ou use o leitor físico.',
        NotFoundError: 'Nenhuma câmera encontrada. Conecte uma câmera ou use o leitor físico.',
        NotReadableError: 'Não foi possível acessar a câmera. Verifique se ela está sendo usada por outro aplicativo.',
        SecurityError: 'Câmera bloqueada. Abra o Manaíra Board em uma conexão HTTPS.'
      };
      avisoCamera(nomes[err?.name] || err?.message || 'Não foi possível abrir a câmera. Digite o código ou utilize o leitor físico.');
    } finally {
      if (telaAtiva()) botaoCamera.disabled = false;
    }
  };
  $('prodGzTabResumo').onclick = () => abrirAbaResumoProdutoGz();
  if ($('prodGzTabVendas')) $('prodGzTabVendas').onclick = () => abrirAbaVendasProdutoGz();
  setTimeout(() => busca?.focus(), 50);
}

// V74.85 - Pesquisa no padrão GZ e filtros combináveis, inspirados no Excel.
// O primeiro termo é enviado à Ponte; os demais termos são validados localmente,
// sempre antes da ordenação e da exibição. Nenhum filtro escreve na GZ.
function normalizarTextoProdutoGz(v) {
  return String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim();
}
function termosPesquisaProdutoGz(valor) {
  return String(valor || '').trim().split(/\s+/).filter(Boolean).map((termo, i) => ({
    texto: normalizarTextoProdutoGz(termo.replace(/^%+/, '')),
    contem: termo.startsWith('%') || i > 0
  })).filter(t => t.texto);
}
function correspondePesquisaProdutoGz(p, valor) {
  const nome = normalizarTextoProdutoGz(p.descricao || p.descpdv || '');
  return termosPesquisaProdutoGz(valor).every(t => t.contem ? nome.includes(t.texto) : nome.startsWith(t.texto));
}
function numeroProdutoGz(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const txt = String(v).replace(/R\$/gi, '').replace(/\s/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.');
  const n = Number(txt);
  return Number.isFinite(n) ? n : null;
}
function promocaoProdutoGz(p) {
  // Usa exatamente a regra de vigência já utilizada pelo módulo de cartazes.
  const ativa = cartazTemOferta(p);
  return { ativa, valor: ativa ? cartazPrecoOferta(p) : numeroProdutoGz(p.precoVenda), inicio: p.dataInicioPromocao, fim: p.dataTerminoPromocao };
}
function moedaProdutoGz(p) {
  const info = promocaoProdutoGz(p);
  return info.valor ?? 0;
}
function filtrarProdutosGz(itens) {
  const f = state.produtosGzFiltro;
  const minimo = numeroProdutoGz(f.precoMin);
  const maximo = numeroProdutoGz(f.precoMax);
  return itens.filter(p => {
    const status = produtoGzStatus(p);
    const promo = promocaoProdutoGz(p);
    const estoque = numeroProdutoGz(p.quantidadeEstoque);
    const preco = moedaProdutoGz(p);
    return (f.situacao === 'todos' || (f.situacao === 'ativos' ? status === 'ATIVO' : status !== 'ATIVO'))
      && (f.promocao === 'todas' || (f.promocao === 'ativas' ? promo.ativa : !promo.ativa))
      && (f.estoque === 'todos' || (f.estoque === 'positivo' ? estoque !== null && estoque > 0 : estoque !== null && estoque <= 0))
      && (minimo === null || preco >= minimo) && (maximo === null || preco <= maximo);
  }).sort((a,b) => {
    const na = String(a.descricao || a.descpdv || ''), nb = String(b.descricao || b.descpdv || '');
    if (f.ordem === 'menor') return moedaProdutoGz(a) - moedaProdutoGz(b) || na.localeCompare(nb, 'pt-BR');
    if (f.ordem === 'maior') return moedaProdutoGz(b) - moedaProdutoGz(a) || na.localeCompare(nb, 'pt-BR');
    return f.ordem === 'za' ? nb.localeCompare(na, 'pt-BR') : na.localeCompare(nb, 'pt-BR');
  });
}
function renderResultadosProdutoGz() {
  const conteudo = $('prodGzConteudo');
  if (!conteudo) return;
  const produtos = filtrarProdutosGz(state.produtosGzResultados || []);
  const filtro = state.produtosGzFiltro;
  const options = (lista, atual) => lista.map(([v,t]) => `<option value="${v}" ${v === atual ? 'selected' : ''}>${t}</option>`).join('');
  conteudo.innerHTML = `<section class="prod-gz-product prod-gz-consulta-resultado">
    <div class="prod-gz-product-head"><div class="prod-gz-product-title"><small>RESULTADOS DA CONSULTA</small><h3>${produtos.length} de ${state.produtosGzResultados.length} produtos</h3></div>
    <button type="button" class="prod-gz-reset-btn" id="prodGzLimparFiltros">Limpar filtros</button></div>
    <div class="prod-gz-filter-toolbar">
      <label>Ordenar por<select id="prodGzOrdenar">${options([['az','Descrição: A a Z'],['za','Descrição: Z a A'],['menor','Preço: menor para maior'],['maior','Preço: maior para menor']], filtro.ordem)}</select></label>
      <label>Situação<select id="prodGzSituacao">${options([['todos','Todos'],['ativos','Somente ativos'],['inativos','Inativos / outros']], filtro.situacao)}</select></label>
      <label>Promoções<select id="prodGzPromocao">${options([['todas','Todas'],['ativas','Em promoção agora'],['normais','Sem promoção ativa']], filtro.promocao)}</select></label>
      <label>Estoque<select id="prodGzEstoque">${options([['todos','Todos'],['positivo','Com estoque'],['zerado','Zerado ou negativo']], filtro.estoque)}</select></label>
      <details class="prod-gz-filter-more"><summary>Filtrar por preço ▾</summary><div class="prod-gz-price-filter">
        <label>De (R$)<input id="prodGzPrecoMin" inputmode="decimal" placeholder="0,00" value="${escapeHtml(filtro.precoMin)}"></label>
        <label>Até (R$)<input id="prodGzPrecoMax" inputmode="decimal" placeholder="999,00" value="${escapeHtml(filtro.precoMax)}"></label>
        <button type="button" id="prodGzAplicarPreco">Aplicar</button>
      </div></details>
    </div>
    <p class="prod-gz-filter-note">Ordenação e filtros combinados, como no Excel. Promoção considera as datas informadas pela GZ. Preço usado na ordenação: promocional vigente ou normal.</p>
    <div class="prod-gz-results-list">${produtos.length ? produtos.map(p => {
      const i = state.produtosGzResultados.indexOf(p);
      const status = produtoGzStatus(p);
      const naoAtivo = produtoGzNaoAtivo(p);
      const promo = promocaoProdutoGz(p);
      const precoVenda = numeroProdutoGz(p.precoVenda);
      return `<button type="button" class="prod-gz-result-item ${naoAtivo ? 'inativo' : ''}" onclick="selecionarProdutoGz(${i})">
        <span class="prod-gz-result-name"><strong>${escapeHtml(p.descricao || p.descpdv || 'Produto')}</strong><small>Cód. ${escapeHtml(p.codigo || '-')} · EAN ${escapeHtml(p.codigoEan || '-')}</small>
        ${promo.ativa ? `<span class="prod-gz-promo-dates">OFERTA · De ${escapeHtml(fmtDate(promo.inicio))} até ${escapeHtml(fmtDate(promo.fim))}</span>` : ''}</span>
        <span class="prod-gz-result-side">${status ? `<span class="prod-gz-status ${naoAtivo ? 'inativo' : ''}">${escapeHtml(status)}</span>` : ''}
          ${promo.ativa ? `<span class="prod-gz-price-stack"><del>${brl(precoVenda)}</del><strong class="prod-gz-offer-value">${brl(promo.valor)}</strong></span>` : `<strong>${brl(precoVenda)}</strong>`}
        </span></button>`;
    }).join('') : '<div class="prod-gz-empty">Nenhum produto corresponde aos filtros. Experimente limpar os filtros.</div>'}</div>
  </section>`;
  const relacionar = (id, chave) => { const el = $(id); if (el) el.onchange = () => { state.produtosGzFiltro[chave] = el.value; renderResultadosProdutoGz(); }; };
  relacionar('prodGzOrdenar','ordem'); relacionar('prodGzSituacao','situacao');
  relacionar('prodGzPromocao','promocao'); relacionar('prodGzEstoque','estoque');
  $('prodGzLimparFiltros').onclick = () => {
    state.produtosGzFiltro = { ordem:'az', situacao:'todos', promocao:'todas', estoque:'todos', precoMin:'', precoMax:'' };
    renderResultadosProdutoGz();
  };
  $('prodGzAplicarPreco').onclick = () => {
    state.produtosGzFiltro.precoMin = $('prodGzPrecoMin').value.trim();
    state.produtosGzFiltro.precoMax = $('prodGzPrecoMax').value.trim();
    renderResultadosProdutoGz();
  };
}
async function consultarProdutoGz(tipo, valor) {
  if (!valor) return alert('Informe um produto para pesquisar.');
  const conteudo = $('prodGzConteudo');
  if (!conteudo) return;
  const consultaId = ++prodGzConsultaSeq;
  const vigente = () => consultaId === prodGzConsultaSeq && $('prodGzConteudo') === conteudo && state.view === 'produtos-gz';
  conteudo.innerHTML = '<div class="prod-gz-loading">Consultando a GZ...</div>';
  try {
    // Para pesquisas com vários termos, traz candidatos pelo primeiro termo e
    // valida o restante localmente. O prefixo % é preservado para a GZ.
    const termos = tipo === 'descricao' ? String(valor).trim().split(/\s+/) : [];
    const termoInicial = termos.length ? termos[0] : valor;
    const params = new URLSearchParams({ [tipo]: termoInicial });
    const data = await api(`/api/produtos-gz/consulta?${params.toString()}`);
    if (!vigente()) return;
    const recebidos = Array.isArray(data.produtos) ? data.produtos : [];
    state.produtosGzResultados = tipo === 'descricao' ? recebidos.filter(p => correspondePesquisaProdutoGz(p, valor)) : recebidos;
    state.produtosGzPesquisa = valor;
    state.produtoGzAtual = null;
    if (!state.produtosGzResultados.length) {
      conteudo.innerHTML = '<div class="prod-gz-empty">Nenhum produto encontrado. Experimente iniciar a descrição com % para buscar no meio do nome.</div>';
      return;
    }
    if (state.produtosGzResultados.length === 1) {
      state.produtoGzAtual = state.produtosGzResultados[0];
      conteudo.innerHTML = produtoGzCard(state.produtoGzAtual);
      marcarAbaProdutoGz('resumo');
      return;
    }
    renderResultadosProdutoGz();
    marcarAbaProdutoGz('resumo');
  } catch (err) {
    if (vigente()) conteudo.innerHTML = `<div class="prod-gz-empty"><strong>Não foi possível consultar.</strong><br>${escapeHtml(err.message)}</div>`;
  }
}

function produtoGzCard(p) {
  const status = produtoGzStatus(p);
  const naoAtivo = produtoGzNaoAtivo(p);
  return `<section class="prod-gz-product ${naoAtivo ? 'prod-gz-product-inativo' : ''}">
    ${state.produtosGzResultados?.length > 1 ? '<button type="button" class="prod-gz-back-btn" onclick="voltarResultadosProdutoGz()">← Voltar à lista de resultados</button>' : ''}
    <div class="prod-gz-product-head">
      <div class="prod-gz-product-title"><small>${escapeHtml(p.codigoEan || p.codigo || '-')}</small><h3>${escapeHtml(p.descricao || p.descpdv || 'Produto')}</h3></div>
      <span class="prod-gz-status ${naoAtivo ? 'inativo' : ''}">${escapeHtml(status || '-')}</span>
    </div>
    ${naoAtivo ? '<div class="prod-gz-inativo-alerta">⚠ Produto inativo na GZ</div>' : ''}
    ${cartazTemOferta(p) ? `<div class="prod-gz-promo-highlight">EM PROMOÇÃO · ${brl(cartazPrecoOferta(p))} · De ${escapeHtml(fmtDate(p.dataInicioPromocao))} até ${escapeHtml(fmtDate(p.dataTerminoPromocao))}</div>` : ''}
    <div class="prod-gz-highlight-grid">
      <div class="prod-gz-highlight"><span>Preço de venda</span><strong>${brl(p.precoVenda)}</strong></div>
      <div class="prod-gz-highlight"><span>Custo aquisição</span><strong>${brl(p.valorCustoAquisicao)}</strong></div>
      <div class="prod-gz-highlight"><span>Margem</span><strong>${numPt(p.percMargemLucro, 2)}%</strong></div>
      <div class="prod-gz-highlight"><span>Estoque</span><strong>${numPt(p.quantidadeEstoque)} ${escapeHtml(p.unidade || '')}</strong></div>
    </div>
    <div class="prod-gz-detail-grid">
      <div class="prod-gz-detail"><span>Código</span><strong>${escapeHtml(p.codigo || '-')}</strong></div>
      <div class="prod-gz-detail"><span>EAN</span><strong>${escapeHtml(p.codigoEan || '-')}</strong></div>
      <div class="prod-gz-detail"><span>Unidade</span><strong>${escapeHtml(p.unidade || '-')}</strong></div>
      <div class="prod-gz-detail"><span>Custo nota fiscal</span><strong>${brl(p.valorCustoNotaFiscal)}</strong></div>
      <div class="prod-gz-detail"><span>Preço atacado</span><strong>${brl(p.precoAtacado)}</strong></div>
      <div class="prod-gz-detail"><span>Preço especial</span><strong>${brl(p.precoEspecial)}</strong></div>
      <div class="prod-gz-detail"><span>Preço promoção</span><strong>${brl(p.precoPromocao)}</strong></div>
      <div class="prod-gz-detail"><span>Início promoção</span><strong>${fmtDate(p.dataInicioPromocao)}</strong></div>
      <div class="prod-gz-detail"><span>Término promoção</span><strong>${fmtDate(p.dataTerminoPromocao)}</strong></div>
      <div class="prod-gz-detail"><span>Cadastro</span><strong>${fmtDate(p.dataCadastro)}</strong></div>
      <div class="prod-gz-detail"><span>Alteração de preço</span><strong>${fmtDate(p.dataAlteracaoPreco)}</strong></div>
      <div class="prod-gz-detail"><span>Alteração de estoque</span><strong>${fmtDate(p.dataAlteracaoEstoque)}</strong></div>
      <div class="prod-gz-detail"><span>Loja</span><strong>${escapeHtml(p.loja ?? '-')}</strong></div>
      <div class="prod-gz-detail"><span>Departamento</span><strong>${escapeHtml(p.departamento ?? '-')}</strong></div>
      <div class="prod-gz-detail"><span>Grupo</span><strong>${escapeHtml(p.grupo ?? '-')}</strong></div>
      <div class="prod-gz-detail"><span>Marca</span><strong>${escapeHtml(p.marca ?? '-')}</strong></div>
      <div class="prod-gz-detail"><span>Armação</span><strong>${escapeHtml(p.armacao ?? '-')}</strong></div>
      <div class="prod-gz-detail"><span>Setor</span><strong>${escapeHtml(p.setor ?? '-')}</strong></div>
    </div>
  </section>`;
}

window.voltarResultadosProdutoGz = () => {
  if (state.produtosGzResultados?.length > 1) {
    state.produtoGzAtual = null;
    marcarAbaProdutoGz('resumo');
    renderResultadosProdutoGz();
  }
};

window.selecionarProdutoGz = (index) => {
  state.produtoGzAtual = state.produtosGzResultados[index] || null;
  const conteudo = $('prodGzConteudo');
  if (conteudo && state.produtoGzAtual) {
    conteudo.innerHTML = produtoGzCard(state.produtoGzAtual);
    marcarAbaProdutoGz('resumo');
  }
};


function marcarAbaProdutoGz(aba) {
  $('prodGzTabResumo')?.classList.toggle('active', aba === 'resumo');
  $('prodGzTabVendas')?.classList.toggle('active', aba === 'vendas');
}

function abrirAbaResumoProdutoGz() {
  marcarAbaProdutoGz('resumo');
  const conteudo = $('prodGzConteudo');
  if (!conteudo) return;
  conteudo.innerHTML = state.produtoGzAtual
    ? produtoGzCard(state.produtoGzAtual)
    : '<div class="prod-gz-empty">Pesquise um produto para visualizar as informações.</div>';
}

function mesChaveData(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function nomeMesCurto(date) {
  const nome = date.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('.', '');
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

function montarMesesVendasGz(movimentos, mensais = []) {
  const hoje = new Date();
  const meses = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
    meses.push({
      chave: mesChaveData(d),
      data: d,
      quantidade: 0,
      diasComDados: new Set(),
      parcial: d.getFullYear() === hoje.getFullYear() && d.getMonth() === hoje.getMonth()
    });
  }
  const porChave = new Map(meses.map(m => [m.chave, m]));

  for (const mov of (movimentos || [])) {
    const raw = String(mov?.dataMovimento || '').trim().slice(0, 10);
    const partes = raw.split('-').map(Number);
    if (partes.length !== 3 || !partes[0] || !partes[1] || !partes[2]) continue;

    // A GZ retorna dataMovimento como DD-MM-AAAA (ex.: 31-08-2026).
    // Mantemos compatibilidade também com AAAA-MM-DD caso a API mude.
    let ano, mesNum, dia;
    if (partes[0] > 31) {
      [ano, mesNum, dia] = partes;
    } else {
      [dia, mesNum, ano] = partes;
    }
    const chave = `${ano}-${String(mesNum).padStart(2, '0')}`;
    const mes = porChave.get(chave);
    if (!mes) continue;

    const produtos = Array.isArray(mov.produto) ? mov.produto : [];
    for (const prod of produtos) {
      // O código da GZ pode vir preenchido com espaços à esquerda.
      const codigo = String(prod?.codigo || '').trim();
      if (!codigo || codigo === String(state.produtoGzAtual?.codigo || '').trim()) {
        mes.quantidade += Number(prod?.quantidadeVendida || 0);
      }
    }
    mes.diasComDados.add(`${ano}-${String(mesNum).padStart(2, '0')}-${String(dia).padStart(2, '0')}`);
  }

  // Prioridade: consolidado mensal em meses fechados; venda diária nos demais.
  // Não soma o consolidado com os dias já sincronizados pela API GZ.
  for (const m of mensais || []) {
    const competencia=String(m.competencia||'').slice(0,7);
    const alvo=porChave.get(competencia);
    if(alvo && !alvo.parcial){alvo.quantidade=Number(m.quantidade_vendida||0);alvo.origem='RELATORIO_GZ';}
  }
  return meses.map(m => {
    const diasPeriodo = m.parcial
      ? Math.max(1, hoje.getDate())
      : new Date(m.data.getFullYear(), m.data.getMonth() + 1, 0).getDate();
    return { ...m, mediaDia: m.quantidade / diasPeriodo };
  });
}

function variacaoVenda(atual, anterior) {
  const a = Number(atual || 0);
  const b = Number(anterior || 0);
  if (b === 0) return a === 0 ? '<span class="prod-gz-var neutra">—</span>' : '<span class="prod-gz-var neutra">Novo</span>';
  const pct = ((a - b) / Math.abs(b)) * 100;
  const classe = pct > 0 ? 'alta' : pct < 0 ? 'baixa' : 'neutra';
  const seta = pct > 0 ? '↑' : pct < 0 ? '↓' : '→';
  return `<span class="prod-gz-var ${classe}">${seta} ${numPt(Math.abs(pct), 1)}%</span>`;
}

function renderVendasProdutoGz(p, movimentos, mensais = [], diasImportados = []) {
  const meses = montarMesesVendasGz(movimentos, mensais);
  const total = meses.reduce((s, m) => s + m.quantidade, 0);
  const mediaMensal = total / Math.max(1, meses.length);
  const hoje = new Date();
  const inicio = new Date(hoje.getFullYear(), hoje.getMonth() - 11, 1);
  const diasPeriodo = Math.max(1, Math.floor((hoje - inicio) / 86400000) + 1);
  const mediaDia = total / diasPeriodo;
  const max = Math.max(1, ...meses.map(m => m.quantidade));
  const atual = meses[meses.length - 1];

  return `<section class="prod-gz-product prod-gz-vendas-card">
    <div class="prod-gz-product-head">
      <div class="prod-gz-product-title">
        <small>${escapeHtml(p.codigoEan || p.codigo || '-')}</small>
        <h3>${escapeHtml(p.descricao || p.descpdv || 'Produto')}</h3>
        <span class="prod-gz-vendas-sub">Vendas dos últimos 12 meses${atual?.parcial ? ' · mês atual parcial' : ''}</span>
      </div>
      <span class="prod-gz-status">GZ · Loja ${escapeHtml(p.loja ?? '1')}</span>
    </div>
    <div class="prod-gz-vendas-resumo">
      <div class="prod-gz-highlight"><span>Vendido em 12 meses</span><strong>${numPt(total)}</strong></div>
      <div class="prod-gz-highlight"><span>Média mensal</span><strong>${numPt(mediaMensal, 2)}</strong></div>
      <div class="prod-gz-highlight"><span>Média diária</span><strong>${numPt(mediaDia, 2)}</strong></div>
      <div class="prod-gz-highlight"><span>Estoque atual</span><strong>${numPt(p.quantidadeEstoque)} ${escapeHtml(p.unidade || '')}</strong></div>
    </div>
    <p class="prod-gz-vendas-hint">Clique em uma barra do gráfico para visualizar as vendas dia a dia.</p>
    <div class="prod-gz-vendas-chart" aria-label="Gráfico de vendas mensais">
      ${meses.map(m => `<button type="button" class="prod-gz-vendas-bar-wrap prod-gz-vendas-mes-botao" aria-label="Ver vendas diárias de ${nomeMesCurto(m.data)}" title="Ver vendas diárias de ${nomeMesCurto(m.data)}" onclick="abrirDetalheDiarioProdutoGz('${m.chave}')">
        <div class="prod-gz-vendas-bar-value">${numPt(m.quantidade)}</div>
        <div class="prod-gz-vendas-bar-track"><div class="prod-gz-vendas-bar" style="height:${Math.max(m.quantidade > 0 ? 5 : 0, (m.quantidade / max) * 100)}%"></div></div>
        <div class="prod-gz-vendas-bar-label">${nomeMesCurto(m.data)}${m.parcial ? '*' : ''}</div>
      </button>`).join('')}
    </div>
    <div id="prodGzDetalheDiario" class="prod-gz-diario-painel" hidden></div>
    ${atual?.parcial ? '<div class="prod-gz-vendas-note">* O mês atual está em andamento. A quantidade e a média consideram os dias transcorridos até hoje.</div>' : ''}
  </section>`;
}

// V74.71 — Consulta diária sob demanda, usando somente registros já recebidos.
// Um dia sem arquivo é diferente de um dia com arquivo e zero vendas para este produto.
window.abrirDetalheDiarioProdutoGz = function (competencia) {
  const painel = $('prodGzDetalheDiario');
  if (!painel || !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(competencia))) return;
  const atual = painel.dataset.competencia;
  if (!painel.hidden && atual === competencia) {
    painel.hidden = true;
    painel.dataset.competencia = '';
    document.querySelectorAll('.prod-gz-vendas-mes-botao').forEach(el => el.classList.remove('selecionado'));
    return;
  }
  const dados = state.produtoGzVendas || {};
  const registros = new Map();
  for (const venda of (dados.vendas || [])) {
    const dia = String(venda.data_movimento || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia.slice(0,7) !== competencia) continue;
    registros.set(dia, (registros.get(dia) || 0) + Number(venda.quantidade_vendida || 0));
  }
  const diasCobertos = new Set((dados.diasImportados || []).map(x => String(x.data || x).slice(0,10)));
  const [ano, mes] = competencia.split('-').map(Number);
  const quantidadeDias = new Date(ano, mes, 0).getDate();
  const hoje = new Date();
  const hojeChave = mesChaveData(hoje) + '-' + String(hoje.getDate()).padStart(2,'0');
  const linhas = [];
  let total = 0, comDados = 0, diasSemVenda = 0, diasPendentes = 0;
  for (let dia = 1; dia <= quantidadeDias; dia++) {
    const chave = competencia + '-' + String(dia).padStart(2,'0');
    if (chave > hojeChave) continue;
    const temRegistro = registros.has(chave);
    const importado = diasCobertos.has(chave) || temRegistro;
    const qtd = registros.get(chave) || 0;
    const status = importado ? (qtd === 0 ? 'Sem venda' : 'Importado') : 'Sem dados importados';
    if (importado) { comDados++; total += qtd; if (qtd === 0) diasSemVenda++; }
    else diasPendentes++;
    linhas.push(`<tr><td>${String(dia).padStart(2,'0')}/${String(mes).padStart(2,'0')}/${ano}</td><td class="prod-gz-diario-qtd">${importado ? numPt(qtd,3) : '—'}</td><td><span class="prod-gz-diario-status ${importado ? (qtd === 0 ? 'zero' : 'ok') : 'pendente'}">${status}</span></td></tr>`);
  }
  const titulo = new Date(ano, mes-1, 1).toLocaleDateString('pt-BR',{month:'long',year:'numeric'});
  const consolidado = (dados.mensais || []).find(x => String(x.competencia || '').slice(0,7) === competencia);
  painel.dataset.competencia = competencia;
  painel.hidden = false;
  painel.innerHTML = `<div class="prod-gz-diario-head"><div><h4>Vendas diárias — ${escapeHtml(titulo)}</h4><p>${comDados} dia(s) importado(s) · ${diasSemVenda} sem venda · ${diasPendentes} sem dados</p></div><button type="button" class="btn btn-sm" onclick="abrirDetalheDiarioProdutoGz('${competencia}')">Fechar ×</button></div>
    <div class="prod-gz-diario-summary"><div><span>Total dos dias importados</span><strong>${numPt(total,3)}</strong></div>${consolidado ? `<div><span>Consolidado mensal GZ</span><strong>${numPt(Number(consolidado.quantidade_vendida || 0),3)}</strong></div>` : ''}</div>
    ${consolidado ? '<p class="prod-gz-diario-alerta">O total diário pode estar incompleto. O consolidado mensal é mantido separadamente; as duas fontes não são somadas.</p>' : ''}
    <div class="prod-gz-diario-tabela-wrap"><table class="prod-gz-vendas-table"><thead><tr><th>Dia</th><th>Quantidade vendida</th><th>Situação</th></tr></thead><tbody>${linhas.join('')}</tbody></table></div>
    <p class="prod-gz-vendas-note">“Sem dados importados” não significa venda zero. Dias com arquivo recebido e sem registro do produto aparecem como “Sem venda”.</p>`;
  document.querySelectorAll('.prod-gz-vendas-mes-botao').forEach(el => el.classList.remove('selecionado'));
  document.querySelectorAll('.prod-gz-vendas-mes-botao').forEach(el => { if (el.getAttribute('onclick')?.includes(competencia)) el.classList.add('selecionado'); });
  painel.scrollIntoView({behavior:'smooth',block:'nearest'});
};

async function abrirAbaVendasProdutoGz() {
  const conteudo = $('prodGzConteudo');
  const p = state.produtoGzAtual;
  marcarAbaProdutoGz('vendas');
  if (!conteudo) return;
  if (!p?.codigo) {
    conteudo.innerHTML = '<div class="prod-gz-empty">Pesquise e selecione um produto antes de consultar as vendas.</div>';
    return;
  }

  conteudo.innerHTML = '<div class="prod-gz-loading">Carregando vendas do histórico do Manaíra Board...</div>';
  try {
    const params = new URLSearchParams({ codigoProduto: String(p.codigo) });
    const data = await api(`/api/produtos-gz/vendas?${params.toString()}`);
    state.produtoGzVendas = data;
    const movimentos = (data.vendas || []).map(v => ({
      dataMovimento: String(v.data_movimento || '').split('-').reverse().join('-'),
      produto: [{ codigo: String(p.codigo), quantidadeVendida: Number(v.quantidade_vendida || 0) }]
    }));
    conteudo.innerHTML = renderVendasProdutoGz(p, movimentos, data.mensais || [], data.diasImportados || []);
  } catch (err) {
    conteudo.innerHTML = `<div class="prod-gz-empty"><strong>Não foi possível consultar as vendas.</strong><br>${escapeHtml(err.message)}</div>`;
  }
}

// -------------------------
// Consulta em lote
// -------------------------
function renderProdutosGzLote() {
  const panel = $('produtosGzPanel');
  panel.innerHTML = `
    <div class="prod-gz-shell prod-gz-lote-shell">
      <section class="prod-gz-search-card">
        <div class="prod-gz-search-head">
          <div>
            <strong>Consulta em lote</strong>
            <span>Cole produtos da Scanntech, colunas do Excel ou uma lista simples de códigos.</span>
          </div>
        </div>

        <textarea id="prodGzLoteTexto" class="prod-gz-lote-textarea" spellcheck="false" placeholder="Exemplo Scanntech:\n78934146 - REXONA WOMEN50ML\n78923409 - DESODORANTE ROLL-ON REXONA SENSIT 50ML\n\nOu cole direto do Excel:\n7894904265817\n7509546687865\n7509546673202"></textarea>

        <div class="prod-gz-lote-info">
          <span id="prodGzLoteContagem">Nenhum código identificado</span>
          <button type="button" id="btnProdGzLoteLimpar" class="prod-gz-lote-secondary">Limpar</button>
        </div>

        <button type="button" id="btnProdGzLoteConsultar" class="prod-gz-lote-consultar">Consultar produtos</button>

        <div class="prod-gz-hint">O sistema ignora espaços, células vazias, tabulações, separadores do Excel/Markdown e descrições. Códigos repetidos são consultados apenas uma vez.</div>
      </section>

      <div id="prodGzLoteResultado" class="prod-gz-lote-resultado"></div>
    </div>`;

  const textarea = $('prodGzLoteTexto');
  textarea.addEventListener('input', atualizarContagemLote);

  $('btnProdGzLoteLimpar')?.addEventListener('click', () => {
    textarea.value = '';
    $('prodGzLoteResultado').innerHTML = '';
    atualizarContagemLote();
    textarea.focus();
  });

  $('btnProdGzLoteConsultar')?.addEventListener('click', consultarProdutosGzLote);
  setTimeout(() => textarea?.focus(), 50);
}

function extrairProdutosGzLote(texto) {
  if (!texto) return [];

  const normalizado = String(texto)
    .replace(/\u00a0/g, ' ')
    .replace(/\r/g, '');

  const produtos = new Map();

  for (const linhaOriginal of normalizado.split('\n')) {
    const linha = linhaOriginal.replace(/\*\*/g, '').trim();
    if (!linha) continue;

    // EAN-8, EAN-13 e códigos equivalentes copiados da Scanntech/Excel.
    // Números curtos de descrições (50ML, 48H etc.) ficam de fora.
    const encontrados = linha.match(/\b\d{8,14}\b/g) || [];

    for (const codigo of encontrados) {
      if (produtos.has(codigo)) continue;

      let descricaoOrigem = '';
      if (encontrados.length === 1) {
        const posicao = linha.indexOf(codigo);
        descricaoOrigem = linha
          .slice(posicao + codigo.length)
          .replace(/^[\s|\-–—:;]+/, '')
          .replace(/[|]+$/g, '')
          .trim();
      }

      produtos.set(codigo, { codigo, descricaoOrigem });
    }
  }

  return [...produtos.values()];
}

function atualizarContagemLote() {
  const textarea = $('prodGzLoteTexto');
  const contador = $('prodGzLoteContagem');
  const botao = $('btnProdGzLoteConsultar');
  if (!textarea || !contador) return;

  const produtos = extrairProdutosGzLote(textarea.value);
  const total = produtos.length;
  contador.textContent = total
    ? `${total} ${total === 1 ? 'produto identificado' : 'produtos identificados'}`
    : 'Nenhum código identificado';

  if (botao && !botao.dataset.consultando) botao.disabled = total === 0;
}

function escolherProdutoLote(produtos, codigo) {
  if (!Array.isArray(produtos) || !produtos.length) return null;
  const alvo = String(codigo || '').trim();
  return produtos.find((p) =>
    String(p?.codigoEan ?? '').trim() === alvo ||
    String(p?.codigo ?? '').trim() === alvo
  ) || produtos[0];
}

async function consultarCodigoLoteGz(item) {
  let houveRespostaValida = false;
  let ultimoErro = null;

  for (const tipo of ['codigoBarras', 'codigoInterno']) {
    try {
      const params = new URLSearchParams({ [tipo]: item.codigo });
      const data = await api(`/api/produtos-gz/consulta?${params.toString()}`);
      houveRespostaValida = true;
      const produto = escolherProdutoLote(data.produtos || [], item.codigo);
      if (produto) return { ...item, encontrado: true, produto, erro: null };
    } catch (err) {
      ultimoErro = err;
    }
  }

  if (!houveRespostaValida && ultimoErro) {
    return { ...item, encontrado: false, produto: null, erro: ultimoErro.message || 'Erro ao consultar a GZ.' };
  }

  return { ...item, encontrado: false, produto: null, erro: null };
}

async function consultarProdutosGzLote() {
  const textarea = $('prodGzLoteTexto');
  const resultado = $('prodGzLoteResultado');
  const botao = $('btnProdGzLoteConsultar');
  if (!textarea || !resultado || !botao) return;

  const itens = extrairProdutosGzLote(textarea.value);
  if (!itens.length) {
    alert('Nenhum código válido foi identificado.');
    textarea.focus();
    return;
  }

  if (itens.length > 500) {
    alert('Para segurança, consulte no máximo 500 códigos por vez.');
    return;
  }

  botao.disabled = true;
  botao.dataset.consultando = '1';
  botao.textContent = 'Consultando...';

  resultado.innerHTML = `
    <div class="prod-gz-lote-loading">
      <div class="prod-gz-lote-loading-head"><strong>Consultando produtos na GZ...</strong><span id="prodGzLoteProgresso">0 de ${itens.length}</span></div>
      <div class="prod-gz-progress"><div id="prodGzProgressBar" class="prod-gz-progress-bar" style="width:0%"></div></div>
    </div>`;

  const respostas = new Array(itens.length);
  let proximoIndice = 0;
  let concluidos = 0;

  async function trabalhador() {
    while (true) {
      const indice = proximoIndice++;
      if (indice >= itens.length) return;

      respostas[indice] = await consultarCodigoLoteGz(itens[indice]);
      concluidos++;

      const progresso = $('prodGzLoteProgresso');
      const barra = $('prodGzProgressBar');
      if (progresso) progresso.textContent = `${concluidos} de ${itens.length}`;
      if (barra) barra.style.width = `${(concluidos / itens.length) * 100}%`;
    }
  }

  const quantidadeTrabalhadores = Math.min(4, itens.length);
  await Promise.all(Array.from({ length: quantidadeTrabalhadores }, () => trabalhador()));

  delete botao.dataset.consultando;
  botao.disabled = false;
  botao.textContent = 'Consultar produtos';

  state.produtosGzLoteResultados = respostas;
  renderResultadoProdutosGzLote(respostas);
}

function classificarResultadoLote(r) {
  if (r.erro) return { texto: 'Erro na consulta', classe: 'erro' };
  if (!r.encontrado || !r.produto) return { texto: 'Sem cadastro', classe: 'nao-encontrado' };

  const naoAtivo = produtoGzNaoAtivo(r.produto);
  const estoque = Number(r.produto.quantidadeEstoque || 0);

  if (naoAtivo && estoque <= 0) return { texto: 'Inativo · Sem estoque', classe: 'inativo' };
  if (naoAtivo) return { texto: 'Inativo', classe: 'inativo' };
  if (estoque <= 0) return { texto: 'Sem estoque', classe: 'sem-estoque' };
  return { texto: 'OK', classe: 'ok' };
}

function garantirPreferenciasLote() {
  if (!state.produtosGzLoteFiltros) {
    state.produtosGzLoteFiltros = {
      ativos: true,
      inativos: true,
      semEstoque: true,
      semCadastro: true,
      erros: true
    };
  }

  if (!state.produtosGzLoteOrdenacao) {
    state.produtosGzLoteOrdenacao = 'original';
  }
}

function categoriasResultadoLote(r) {
  if (r.erro) return ['erros'];
  if (!r.encontrado || !r.produto) return ['semCadastro'];

  const categorias = [];
  const status = produtoGzStatus(r.produto);
  if (status === 'ATIVO') categorias.push('ativos');
  else categorias.push('inativos');

  if (Number(r.produto.quantidadeEstoque || 0) <= 0) categorias.push('semEstoque');
  return categorias;
}

function compararCodigoLote(a, b) {
  const normalizar = (valor) => {
    const digitos = String(valor || '').replace(/\D/g, '').replace(/^0+/, '');
    return digitos || '0';
  };
  const ca = normalizar(a?.codigo);
  const cb = normalizar(b?.codigo);
  if (ca.length !== cb.length) return ca.length - cb.length;
  return ca.localeCompare(cb, 'pt-BR', { numeric: true });
}

function descricaoResultadoLote(r) {
  return String(r?.produto?.descricao || r?.produto?.descpdv || r?.descricaoOrigem || '').trim();
}

function ordenarResultadosLote(resultados, ordenacao) {
  const lista = [...resultados];
  const numero = (r, campo) => {
    if (!r?.encontrado || !r?.produto) return null;
    const n = Number(r.produto[campo]);
    return Number.isFinite(n) ? n : null;
  };
  const compararNumero = (campo, direcao = 1) => (a, b) => {
    const na = numero(a, campo);
    const nb = numero(b, campo);
    if (na === null && nb === null) return 0;
    if (na === null) return 1;
    if (nb === null) return -1;
    return (na - nb) * direcao;
  };

  switch (ordenacao) {
    case 'codigo-asc':
      return lista.sort(compararCodigoLote);
    case 'codigo-desc':
      return lista.sort((a, b) => compararCodigoLote(b, a));
    case 'descricao-asc':
      return lista.sort((a, b) => descricaoResultadoLote(a).localeCompare(descricaoResultadoLote(b), 'pt-BR', { sensitivity: 'base', numeric: true }));
    case 'descricao-desc':
      return lista.sort((a, b) => descricaoResultadoLote(b).localeCompare(descricaoResultadoLote(a), 'pt-BR', { sensitivity: 'base', numeric: true }));
    case 'preco-asc':
      return lista.sort(compararNumero('precoVenda', 1));
    case 'preco-desc':
      return lista.sort(compararNumero('precoVenda', -1));
    case 'custo-asc':
      return lista.sort(compararNumero('valorCustoAquisicao', 1));
    case 'custo-desc':
      return lista.sort(compararNumero('valorCustoAquisicao', -1));
    case 'estoque-asc':
      return lista.sort(compararNumero('quantidadeEstoque', 1));
    case 'estoque-desc':
      return lista.sort(compararNumero('quantidadeEstoque', -1));
    case 'ativos-primeiro':
      return lista.sort((a, b) => {
        const rank = (r) => r.erro ? 3 : (!r.encontrado || !r.produto) ? 2 : produtoGzStatus(r.produto) === 'ATIVO' ? 0 : 1;
        return rank(a) - rank(b);
      });
    case 'inativos-primeiro':
      return lista.sort((a, b) => {
        const rank = (r) => r.erro ? 3 : (!r.encontrado || !r.produto) ? 2 : produtoGzNaoAtivo(r.produto) ? 0 : 1;
        return rank(a) - rank(b);
      });
    case 'sem-estoque-primeiro':
      return lista.sort((a, b) => {
        const rank = (r) => r.erro ? 3 : (!r.encontrado || !r.produto) ? 2 : Number(r.produto.quantidadeEstoque || 0) <= 0 ? 0 : 1;
        return rank(a) - rank(b);
      });
    case 'sem-cadastro-primeiro':
      return lista.sort((a, b) => {
        const rank = (r) => r.erro ? 2 : (!r.encontrado || !r.produto) ? 0 : 1;
        return rank(a) - rank(b);
      });
    default:
      return lista;
  }
}

function obterResultadosGzLoteVisiveis() {
  garantirPreferenciasLote();
  const resultados = Array.isArray(state.produtosGzLoteResultados) ? state.produtosGzLoteResultados : [];
  const filtros = state.produtosGzLoteFiltros;

  const filtrados = resultados.filter((r) => {
    const categorias = categoriasResultadoLote(r);
    return categorias.some((categoria) => Boolean(filtros[categoria]));
  });

  return ordenarResultadosLote(filtrados, state.produtosGzLoteOrdenacao);
}

function contagensResultadosLote(resultados) {
  const encontrados = resultados.filter((r) => r.encontrado && r.produto);
  return {
    total: resultados.length,
    ativos: encontrados.filter((r) => produtoGzStatus(r.produto) === 'ATIVO').length,
    inativos: encontrados.filter((r) => produtoGzNaoAtivo(r.produto)).length,
    semEstoque: encontrados.filter((r) => Number(r.produto.quantidadeEstoque || 0) <= 0).length,
    semCadastro: resultados.filter((r) => !r.encontrado && !r.erro).length,
    erros: resultados.filter((r) => r.erro).length
  };
}

function renderControlesProdutosGzLote(contagens, visiveis) {
  garantirPreferenciasLote();
  const f = state.produtosGzLoteFiltros;
  const todosMarcados = ['ativos', 'inativos', 'semEstoque', 'semCadastro', 'erros'].every((chave) => f[chave]);
  const checked = (valor) => valor ? 'checked' : '';

  return `
    <section class="prod-gz-lote-toolbar">
      <div class="prod-gz-lote-toolbar-group prod-gz-lote-filtros">
        <span class="prod-gz-lote-toolbar-label">Mostrar</span>
        <label class="prod-gz-lote-filter-chip todos"><input id="prodGzFiltroTodos" type="checkbox" ${checked(todosMarcados)}> Todos</label>
        <label class="prod-gz-lote-filter-chip"><input data-lote-filtro="ativos" type="checkbox" ${checked(f.ativos)}> Ativos <small>${contagens.ativos}</small></label>
        <label class="prod-gz-lote-filter-chip inativo"><input data-lote-filtro="inativos" type="checkbox" ${checked(f.inativos)}> Inativos <small>${contagens.inativos}</small></label>
        <label class="prod-gz-lote-filter-chip alerta"><input data-lote-filtro="semEstoque" type="checkbox" ${checked(f.semEstoque)}> Sem estoque <small>${contagens.semEstoque}</small></label>
        <label class="prod-gz-lote-filter-chip neutro"><input data-lote-filtro="semCadastro" type="checkbox" ${checked(f.semCadastro)}> Sem cadastro <small>${contagens.semCadastro}</small></label>
        ${contagens.erros ? `<label class="prod-gz-lote-filter-chip erro"><input data-lote-filtro="erros" type="checkbox" ${checked(f.erros)}> Erros <small>${contagens.erros}</small></label>` : ''}
      </div>

      <div class="prod-gz-lote-toolbar-actions">
        <label class="prod-gz-lote-sort-wrap">
          <span>Ordenar por</span>
          <select id="prodGzLoteOrdenacao">
            <option value="original">Ordem original</option>
            <option value="codigo-asc">Código: menor → maior</option>
            <option value="codigo-desc">Código: maior → menor</option>
            <option value="descricao-asc">Descrição: A → Z</option>
            <option value="descricao-desc">Descrição: Z → A</option>
            <option value="preco-asc">Preço: menor → maior</option>
            <option value="preco-desc">Preço: maior → menor</option>
            <option value="custo-asc">Custo aquisição: menor → maior</option>
            <option value="custo-desc">Custo aquisição: maior → menor</option>
            <option value="estoque-asc">Estoque: menor → maior</option>
            <option value="estoque-desc">Estoque: maior → menor</option>
            <option value="ativos-primeiro">Ativos primeiro</option>
            <option value="inativos-primeiro">Inativos primeiro</option>
            <option value="sem-estoque-primeiro">Sem estoque primeiro</option>
            <option value="sem-cadastro-primeiro">Sem cadastro primeiro</option>
          </select>
        </label>
        <button type="button" id="btnProdGzLoteCopiar" class="prod-gz-lote-copy-btn" ${visiveis ? '' : 'disabled'}>⧉ Copiar dados</button>
      </div>

      <div class="prod-gz-lote-visible-count"><strong>${visiveis}</strong> de ${contagens.total} produtos exibidos</div>
    </section>`;
}

function vincularControlesProdutosGzLote() {
  garantirPreferenciasLote();

  const select = $('prodGzLoteOrdenacao');
  if (select) {
    select.value = state.produtosGzLoteOrdenacao;
    select.addEventListener('change', () => {
      state.produtosGzLoteOrdenacao = select.value;
      renderResultadoProdutosGzLote();
    });
  }

  document.querySelectorAll('[data-lote-filtro]').forEach((input) => {
    input.addEventListener('change', () => {
      const chave = input.dataset.loteFiltro;
      if (chave) state.produtosGzLoteFiltros[chave] = input.checked;
      renderResultadoProdutosGzLote();
    });
  });

  $('prodGzFiltroTodos')?.addEventListener('change', (e) => {
    const marcar = Boolean(e.target.checked);
    Object.keys(state.produtosGzLoteFiltros).forEach((chave) => {
      state.produtosGzLoteFiltros[chave] = marcar;
    });
    renderResultadoProdutosGzLote();
  });

  $('btnProdGzLoteCopiar')?.addEventListener('click', abrirPopupCopiarProdutosGzLote);
}

function renderResultadoProdutosGzLote(resultados = null) {
  const container = $('prodGzLoteResultado');
  if (!container) return;

  if (Array.isArray(resultados)) state.produtosGzLoteResultados = resultados;
  garantirPreferenciasLote();

  const todos = Array.isArray(state.produtosGzLoteResultados) ? state.produtosGzLoteResultados : [];
  const contagens = contagensResultadosLote(todos);
  const visiveis = obterResultadosGzLoteVisiveis();

  container.innerHTML = `
    <div class="prod-gz-lote-resumo">
      <div><strong>${contagens.total}</strong><span>Consultados</span></div>
      <div><strong>${contagens.ativos}</strong><span>Ativos</span></div>
      <div class="resumo-inativo"><strong>${contagens.inativos}</strong><span>Inativos</span></div>
      <div class="resumo-alerta"><strong>${contagens.semEstoque}</strong><span>Sem estoque</span></div>
      <div><strong>${contagens.semCadastro}</strong><span>Sem cadastro</span></div>
      ${contagens.erros ? `<div class="resumo-inativo"><strong>${contagens.erros}</strong><span>Erros</span></div>` : ''}
    </div>

    ${renderControlesProdutosGzLote(contagens, visiveis.length)}

    <div class="prod-gz-lote-table-wrap">
      <table class="prod-gz-lote-table">
        <thead>
          <tr>
            <th>Código informado</th>
            <th>Descrição recebida</th>
            <th>Produto GZ</th>
            <th>Situação</th>
            <th>Preço venda</th>
            <th>Custo aquisição</th>
            <th>Estoque</th>
            <th>Resultado</th>
          </tr>
        </thead>
        <tbody>${visiveis.length
          ? visiveis.map(resultadoLinhaProdutoGzLote).join('')
          : '<tr class="prod-gz-lote-sem-resultados"><td colspan="8">Nenhum produto corresponde aos filtros selecionados.</td></tr>'}
        </tbody>
      </table>
    </div>`;

  vincularControlesProdutosGzLote();
}

function resultadoLinhaProdutoGzLote(r) {
  if (r.erro) {
    return `<tr class="prod-gz-lote-row-erro">
      <td><strong>${escapeHtml(r.codigo)}</strong></td>
      <td>${escapeHtml(r.descricaoOrigem || '-')}</td>
      <td colspan="5">${escapeHtml(r.erro)}</td>
      <td><span class="lote-status lote-status-erro">Erro na consulta</span></td>
    </tr>`;
  }

  if (!r.encontrado || !r.produto) {
    return `<tr class="prod-gz-lote-nao-encontrado">
      <td><strong>${escapeHtml(r.codigo)}</strong></td>
      <td>${escapeHtml(r.descricaoOrigem || '-')}</td>
      <td>-</td><td>-</td><td>-</td><td>-</td><td>-</td>
      <td><span class="lote-status lote-status-neutro">Sem cadastro</span></td>
    </tr>`;
  }

  const p = r.produto;
  const status = produtoGzStatus(p);
  const naoAtivo = produtoGzNaoAtivo(p);
  const classificacao = classificarResultadoLote(r);
  const rowClasse = naoAtivo
    ? 'prod-gz-lote-row-inativo'
    : classificacao.classe === 'sem-estoque'
      ? 'prod-gz-lote-row-sem-estoque'
      : '';

  const statusClasse = naoAtivo ? 'inativo' : '';
  const badgeClasse = classificacao.classe === 'ok'
    ? 'lote-status-ok'
    : classificacao.classe === 'sem-estoque'
      ? 'lote-status-alerta'
      : classificacao.classe === 'inativo'
        ? 'lote-status-erro'
        : 'lote-status-neutro';

  return `<tr class="${rowClasse}">
    <td><strong>${escapeHtml(r.codigo)}</strong></td>
    <td>${escapeHtml(r.descricaoOrigem || '-')}</td>
    <td><strong>${escapeHtml(p.descricao || p.descpdv || '-')}</strong><small class="prod-gz-lote-codigo-gz">EAN GZ: ${escapeHtml(p.codigoEan || '-')} · Cód.: ${escapeHtml(p.codigo || '-')}</small></td>
    <td><span class="prod-gz-status ${statusClasse}">${escapeHtml(status || '-')}</span></td>
    <td><strong>${brl(p.precoVenda)}</strong></td>
    <td><strong>${brl(p.valorCustoAquisicao)}</strong></td>
    <td><strong>${numPt(p.quantidadeEstoque)} ${escapeHtml(p.unidade || '')}</strong></td>
    <td><span class="lote-status ${badgeClasse}">${escapeHtml(classificacao.texto)}</span></td>
  </tr>`;
}

function camposCopiaProdutosGzLote() {
  return [
    { chave: 'codigo', titulo: 'Código informado', padrao: true },
    { chave: 'descricaoOrigem', titulo: 'Descrição recebida', padrao: false },
    { chave: 'produto', titulo: 'Produto GZ', padrao: true },
    { chave: 'ean', titulo: 'EAN GZ', padrao: false },
    { chave: 'codigoInterno', titulo: 'Código interno GZ', padrao: false },
    { chave: 'situacao', titulo: 'Situação', padrao: true },
    { chave: 'preco', titulo: 'Preço de venda', padrao: true },
    { chave: 'custoAquisicao', titulo: 'Custo de aquisição', padrao: true },
    { chave: 'estoque', titulo: 'Estoque', padrao: true },
    { chave: 'unidade', titulo: 'Unidade', padrao: false },
    { chave: 'resultado', titulo: 'Resultado', padrao: true }
  ];
}

function abrirPopupCopiarProdutosGzLote() {
  const visiveis = obterResultadosGzLoteVisiveis();
  if (!visiveis.length) return alert('Não há produtos visíveis para copiar.');

  document.querySelector('.prod-gz-copy-overlay')?.remove();
  const campos = camposCopiaProdutosGzLote();
  const overlay = document.createElement('div');
  overlay.className = 'prod-gz-copy-overlay';
  overlay.innerHTML = `
    <div class="prod-gz-copy-modal" role="dialog" aria-modal="true" aria-labelledby="prodGzCopyTitle">
      <div class="prod-gz-copy-head">
        <div>
          <strong id="prodGzCopyTitle">Copiar dados</strong>
          <span>Serão copiados somente os ${visiveis.length} produtos que estão visíveis, na ordem atual.</span>
        </div>
        <button type="button" class="prod-gz-copy-close" aria-label="Fechar">×</button>
      </div>

      <div class="prod-gz-copy-shortcuts">
        <button type="button" data-copy-preset="codigos">Somente códigos</button>
        <button type="button" data-copy-preset="completo">Consulta completa</button>
      </div>

      <div class="prod-gz-copy-fields">
        ${campos.map((campo) => `<label><input type="checkbox" data-copy-field="${campo.chave}" ${campo.padrao ? 'checked' : ''}> <span>${campo.titulo}</span></label>`).join('')}
      </div>

      <label class="prod-gz-copy-header"><input id="prodGzCopyHeader" type="checkbox" checked> Incluir cabeçalho para colar no Excel</label>
      <div id="prodGzCopyFeedback" class="prod-gz-copy-feedback"></div>

      <div class="prod-gz-copy-actions">
        <button type="button" class="prod-gz-copy-cancel">Cancelar</button>
        <button type="button" id="btnProdGzConfirmarCopia" class="prod-gz-copy-confirm">Copiar para área de transferência</button>
      </div>
    </div>`;

  document.body.appendChild(overlay);

  const fechar = () => overlay.remove();
  overlay.addEventListener('click', (e) => { if (e.target === overlay) fechar(); });
  overlay.querySelector('.prod-gz-copy-close')?.addEventListener('click', fechar);
  overlay.querySelector('.prod-gz-copy-cancel')?.addEventListener('click', fechar);

  overlay.querySelector('[data-copy-preset="codigos"]')?.addEventListener('click', () => {
    overlay.querySelectorAll('[data-copy-field]').forEach((input) => { input.checked = input.dataset.copyField === 'codigo'; });
    const cabecalho = overlay.querySelector('#prodGzCopyHeader');
    if (cabecalho) cabecalho.checked = false;
  });

  overlay.querySelector('[data-copy-preset="completo"]')?.addEventListener('click', () => {
    overlay.querySelectorAll('[data-copy-field]').forEach((input) => { input.checked = true; });
    const cabecalho = overlay.querySelector('#prodGzCopyHeader');
    if (cabecalho) cabecalho.checked = true;
  });

  overlay.querySelector('#btnProdGzConfirmarCopia')?.addEventListener('click', () => copiarProdutosGzLoteSelecionados(overlay));
  setTimeout(() => overlay.querySelector('#btnProdGzConfirmarCopia')?.focus(), 20);
}

function valorCampoCopiaLote(r, chave) {
  const p = r?.produto || null;
  const classificacao = classificarResultadoLote(r);
  const limpar = (valor) => String(valor ?? '').replace(/[\t\r\n]+/g, ' ').trim();

  switch (chave) {
    case 'codigo': return limpar(r?.codigo);
    case 'descricaoOrigem': return limpar(r?.descricaoOrigem);
    case 'produto': return limpar(p?.descricao || p?.descpdv || '');
    case 'ean': return limpar(p?.codigoEan || '');
    case 'codigoInterno': return limpar(p?.codigo || '');
    case 'situacao': return limpar(p ? produtoGzStatus(p) : '');
    case 'preco': {
      if (!p) return '';
      const n = Number(p.precoVenda);
      return Number.isFinite(n) ? n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
    }
    case 'custoAquisicao': {
      if (!p) return '';
      const n = Number(p.valorCustoAquisicao);
      return Number.isFinite(n) ? n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
    }
    case 'estoque': {
      if (!p) return '';
      const n = Number(p.quantidadeEstoque);
      return Number.isFinite(n) ? n.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) : '';
    }
    case 'unidade': return limpar(p?.unidade || '');
    case 'resultado': return limpar(classificacao.texto);
    default: return '';
  }
}

function montarHtmlTabelaCopiaLote(selecionados, visiveis, incluirCabecalho, tituloPorChave) {
  const cabecalho = incluirCabecalho
    ? `<thead><tr>${selecionados.map((chave) => `<th>${escapeHtml(tituloPorChave[chave] || chave)}</th>`).join('')}</tr></thead>`
    : '';

  const corpo = visiveis.map((r) => `
    <tr>
      ${selecionados.map((chave) => `<td>${escapeHtml(valorCampoCopiaLote(r, chave))}</td>`).join('')}
    </tr>`).join('');

  return `<!doctype html><html><head><meta charset="utf-8"></head><body><table>${cabecalho}<tbody>${corpo}</tbody></table></body></html>`;
}

async function escreverTabelaAreaTransferencia(textoTsv, htmlTabela) {
  // Preferimos gravar simultaneamente texto TSV + tabela HTML.
  // O Excel reconhece a tabela HTML como células/colunas separadas.
  if (
    navigator.clipboard?.write &&
    window.ClipboardItem &&
    window.isSecureContext
  ) {
    try {
      const item = new ClipboardItem({
        'text/plain': new Blob([textoTsv], { type: 'text/plain' }),
        'text/html': new Blob([htmlTabela], { type: 'text/html' })
      });

      await navigator.clipboard.write([item]);
      return;
    } catch (_) {
      // Continua para o fallback abaixo.
    }
  }

  // Fallback: copia uma tabela HTML real selecionada no DOM.
  // Esse formato também é entendido pelo Excel como linhas e colunas.
  const area = document.createElement('div');
  area.contentEditable = 'true';
  area.setAttribute('aria-hidden', 'true');
  area.style.position = 'fixed';
  area.style.left = '-10000px';
  area.style.top = '0';
  area.style.opacity = '0';
  area.innerHTML = htmlTabela;

  document.body.appendChild(area);

  const range = document.createRange();
  range.selectNodeContents(area);

  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);

  const ok = document.execCommand('copy');

  selection.removeAllRanges();
  area.remove();

  if (!ok) {
    // Última tentativa: texto tabulado tradicional com CRLF para Excel/Windows.
    const textarea = document.createElement('textarea');
    textarea.value = textoTsv;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-10000px';
    textarea.style.top = '0';

    document.body.appendChild(textarea);
    textarea.select();

    const okTexto = document.execCommand('copy');
    textarea.remove();

    if (!okTexto) {
      throw new Error('O navegador não permitiu copiar automaticamente.');
    }
  }
}

async function copiarProdutosGzLoteSelecionados(overlay) {
  const camposDisponiveis = camposCopiaProdutosGzLote();
  const selecionados = [...overlay.querySelectorAll('[data-copy-field]:checked')].map((input) => input.dataset.copyField);
  const feedback = overlay.querySelector('#prodGzCopyFeedback');
  const botao = overlay.querySelector('#btnProdGzConfirmarCopia');

  if (!selecionados.length) {
    if (feedback) feedback.textContent = 'Selecione pelo menos um campo para copiar.';
    return;
  }

  const visiveis = obterResultadosGzLoteVisiveis();
  const incluirCabecalho = Boolean(overlay.querySelector('#prodGzCopyHeader')?.checked);
  const tituloPorChave = Object.fromEntries(camposDisponiveis.map((campo) => [campo.chave, campo.titulo]));
  const linhas = [];

  if (incluirCabecalho) linhas.push(selecionados.map((chave) => tituloPorChave[chave] || chave).join('\t'));
  visiveis.forEach((r) => linhas.push(selecionados.map((chave) => valorCampoCopiaLote(r, chave)).join('\t')));

  // CRLF é o separador de linha mais compatível com Excel no Windows.
  const textoTsv = linhas.join('\r\n');
  const htmlTabela = montarHtmlTabelaCopiaLote(
    selecionados,
    visiveis,
    incluirCabecalho,
    tituloPorChave
  );

  if (botao) {
    botao.disabled = true;
    botao.textContent = 'Copiando...';
  }

  try {
    await escreverTabelaAreaTransferencia(textoTsv, htmlTabela);
    if (feedback) feedback.textContent = `${visiveis.length} ${visiveis.length === 1 ? 'produto copiado' : 'produtos copiados'} para a área de transferência.`;
    if (botao) botao.textContent = 'Copiado!';
    setTimeout(() => overlay.remove(), 750);
  } catch (err) {
    if (feedback) feedback.textContent = err.message || 'Não foi possível copiar os dados.';
    if (botao) {
      botao.disabled = false;
      botao.textContent = 'Copiar para área de transferência';
    }
  }
}

window.entrarProdutosGz = entrarProdutosGz;
window.entrarProdutosGzLote = entrarProdutosGzLote;

// =========================
// V17 - Módulo RH
// =========================
function rhStatusBadge(status) {
  const cls = String(status || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replaceAll(' ', '-');
  return `<span class="rh-status rh-status-${cls}">${escapeHtml(status || '-')}</span>`;
}

function entrarRH() {
  if (!exigirModulo('rh', 'Recursos Humanos')) return;
  setModule('rh');
  boardNavigate('#rh');
  return abrirRH('dashboard');
}

async function abrirRH(view = 'dashboard') {
  if (!exigirModulo('rh', 'Recursos Humanos')) return;
  state.rhView = view;
  setModule('rh');
  setView('rh');

  const metas = {
    dashboard: ['Recursos Humanos', 'Visão geral dos chamados e pedidos recebidos pelo RH.'],
    solicitacoes: ['Solicitações ao RH', 'Acompanhe, atribua responsáveis e registre o andamento dos pedidos.'],
    tipos: ['Tipos de solicitação', 'Configure as categorias disponíveis para os colaboradores.']
  };

  const [titulo, descricao] = metas[view] || metas.dashboard;
  $('setorTitulo').textContent = titulo;
  $('setorDescricao').textContent = descricao;
  boardNavigate(view === 'dashboard' ? '#rh' : `#rh/${view}`);

  if (view === 'solicitacoes') return renderRhSolicitacoes();
  if (view === 'tipos') return renderRhTipos();
  return renderRhDashboard();
}

async function carregarRhTipos(ativos = false) {
  const endpoint = ativos ? '/api/rh/public/tipos' : '/api/rh/tipos';
  state.rhTipos = await api(endpoint);
  return state.rhTipos;
}

async function carregarRhResponsaveis() {
  state.rhResponsaveis = await api('/api/rh/responsaveis');
  return state.rhResponsaveis;
}

async function renderRhDashboard() {
  const panel = $('rhPanel');
  panel.innerHTML = '<div class="almox-loading">Carregando RH...</div>';

  try {
    const data = await api('/api/rh/dashboard');
    const r = data.resumo || {};

    panel.innerHTML = `
      <div class="rh-toolbar">
        <div>
          <strong>Central de solicitações do RH</strong>
          <span>Pedidos ficam registrados desde a abertura até a conclusão.</span>
        </div>
        <div class="rh-toolbar-actions">
          <button onclick="window.open('/solicitar-rh.html','_blank')">Abrir formulário do colaborador</button>
          <button class="primary" onclick="abrirRH('solicitacoes')">Ver solicitações</button>
        </div>
      </div>

      <div class="almox-summary-grid rh-summary-grid">
        <article class="almox-summary-card"><strong>${Number(r.abertos || 0)}</strong><span>Em aberto</span></article>
        <article class="almox-summary-card"><strong>${Number(r.recebidos || 0)}</strong><span>Recebidos</span></article>
        <article class="almox-summary-card alert"><strong>${Number(r.em_analise || 0)}</strong><span>Em análise</span></article>
        <article class="almox-summary-card"><strong>${Number(r.aguardando || 0)}</strong><span>Aguardando colaborador</span></article>
        <article class="almox-summary-card"><strong>${Number(r.em_andamento || 0)}</strong><span>Em andamento</span></article>
        <article class="almox-summary-card success"><strong>${Number(r.concluidos_mes || 0)}</strong><span>Concluídos no mês</span></article>
      </div>

      <div class="rh-dashboard-grid">
        <section class="dash-panel">
          <h2>Solicitações recentes</h2>
          <div class="rh-request-list">
            ${(data.recentes || []).map(s => `
              <button class="rh-request-card" onclick="verRhSolicitacao(${s.id})">
                <div><strong>${escapeHtml(s.protocolo)}</strong><span>${escapeHtml(s.tipo_nome)}</span></div>
                <div><b>${escapeHtml(s.solicitante_nome)}</b><small>${escapeHtml(s.responsavel_nome || 'Sem responsável')}</small></div>
                ${rhStatusBadge(s.status)}
              </button>
            `).join('') || '<p class="empty">Nenhuma solicitação recebida ainda.</p>'}
          </div>
        </section>

        <section class="dash-panel">
          <h2>Demandas em aberto por tipo</h2>
          <div class="rh-type-list">
            ${(data.por_tipo || []).map(x => `<div><span>${escapeHtml(x.nome)}</span><strong>${Number(x.total)}</strong></div>`).join('') || '<p class="empty">Sem demandas em aberto.</p>'}
          </div>
        </section>
      </div>
    `;
  } catch (err) {
    panel.innerHTML = `<section class="dash-panel wide"><p class="empty">${escapeHtml(err.message)}</p></section>`;
  }
}

async function renderRhSolicitacoes(busca = '', status = '', tipoId = '') {
  const panel = $('rhPanel');
  panel.innerHTML = '<div class="almox-loading">Carregando solicitações...</div>';

  try {
    const tipos = state.rhTipos.length ? state.rhTipos : await carregarRhTipos(false);
    const qs = new URLSearchParams();
    if (busca) qs.set('busca', busca);
    if (status) qs.set('status', status);
    if (tipoId) qs.set('tipo_id', tipoId);
    const data = await api(`/api/rh/solicitacoes?${qs}`);

    panel.innerHTML = `
      <div class="rh-toolbar">
        <div><strong>Caixa de solicitações</strong><span>${data.length.toLocaleString('pt-BR')} registro(s) exibido(s).</span></div>
        <button class="primary" onclick="rhSolicitacaoInternaForm()">+ Nova solicitação</button>
      </div>

      <div class="rh-filters">
        <input id="rhBusca" placeholder="Protocolo, colaborador, CPF/matrícula ou descrição..." value="${escapeHtml(busca)}">
        <select id="rhStatusFiltro">
          <option value="">Todos os status</option>
          ${['Recebido', 'Em análise', 'Aguardando colaborador', 'Em andamento', 'Concluído', 'Cancelado'].map(s => `<option value="${s}" ${status === s ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
        <select id="rhTipoFiltro">
          <option value="">Todos os tipos</option>
          ${tipos.map(t => `<option value="${t.id}" ${String(tipoId) === String(t.id) ? 'selected' : ''}>${escapeHtml(t.nome)}</option>`).join('')}
        </select>
        <button id="rhFiltrar">Filtrar</button>
      </div>

      <section class="dash-panel wide almox-table-wrap">
        <table class="dash-table rh-table">
          <thead><tr><th>Protocolo</th><th>Solicitante</th><th>Tipo</th><th>Status</th><th>Responsável</th><th>Abertura</th></tr></thead>
          <tbody>
            ${data.map(s => `
              <tr class="rh-click-row" onclick="verRhSolicitacao(${s.id})">
                <td class="mono"><strong>${escapeHtml(s.protocolo)}</strong></td>
                <td><strong>${escapeHtml(s.solicitante_nome)}</strong><small class="almox-cell-note">${escapeHtml(s.identificacao || s.contato || '')}</small></td>
                <td>${escapeHtml(s.tipo_nome)}</td>
                <td>${rhStatusBadge(s.status)}</td>
                <td>${escapeHtml(s.responsavel_nome || 'Não atribuído')}</td>
                <td>${fmtDateTime(s.criado_em)}</td>
              </tr>
            `).join('') || '<tr><td colspan="6" class="empty">Nenhuma solicitação encontrada.</td></tr>'}
          </tbody>
        </table>
      </section>
    `;

    const filtrar = () => renderRhSolicitacoes(
      $('rhBusca').value.trim(),
      $('rhStatusFiltro').value,
      $('rhTipoFiltro').value
    );

    $('rhFiltrar').onclick = filtrar;
    $('rhStatusFiltro').onchange = filtrar;
    $('rhTipoFiltro').onchange = filtrar;
    $('rhBusca').onkeydown = e => { if (e.key === 'Enter') filtrar(); };
  } catch (err) {
    panel.innerHTML = `<section class="dash-panel wide"><p class="empty">${escapeHtml(err.message)}</p></section>`;
  }
}

window.rhSolicitacaoInternaForm = async () => {
  const tipos = state.rhTipos.length ? state.rhTipos.filter(t => t.ativo) : await carregarRhTipos(false);
  openModal('Nova solicitação ao RH', `
    <form id="rhNovaSolicitacaoForm">
      <div class="form-grid">
        <div class="full"><label>Solicitante</label><input name="solicitante_nome" required></div>
        <div><label>CPF ou matrícula</label><input name="identificacao"></div>
        <div><label>Contato</label><input name="contato"></div>
        <div class="full"><label>Tipo</label><select name="tipo_id" required><option value="">Selecione...</option>${tipos.map(t => `<option value="${t.id}">${escapeHtml(t.nome)}</option>`).join('')}</select></div>
        <div class="full"><label>Descrição</label><textarea name="descricao" required></textarea></div>
      </div>
      <div class="modal-actions"><button type="button" onclick="closeModal()">Cancelar</button><button class="primary" type="submit">Abrir solicitação</button></div>
    </form>
  `);

  $('rhNovaSolicitacaoForm').onsubmit = async e => {
    e.preventDefault();
    try {
      await api('/api/rh/solicitacoes', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
      closeModal();
      await renderRhSolicitacoes();
    } catch (err) { alert(err.message); }
  };
};

window.verRhSolicitacao = async id => {
  try {
    const [data, responsaveis] = await Promise.all([
      api(`/api/rh/solicitacoes/${id}`),
      state.rhResponsaveis.length ? Promise.resolve(state.rhResponsaveis) : carregarRhResponsaveis()
    ]);
    const s = data.solicitacao;

    openModal(`${s.protocolo} • ${s.tipo_nome}`, `
      <div class="rh-detail-head">
        <div><span>Solicitante</span><strong>${escapeHtml(s.solicitante_nome)}</strong><small>${escapeHtml(s.identificacao || '-')} • ${escapeHtml(s.contato || 'sem contato')}</small></div>
        ${rhStatusBadge(s.status)}
      </div>

      <div class="rh-detail-description">${escapeHtml(s.descricao)}</div>

      <div class="rh-detail-controls">
        <div><label>Status</label><select id="rhDetalheStatus">${['Recebido', 'Em análise', 'Aguardando colaborador', 'Em andamento', 'Concluído', 'Cancelado'].map(st => `<option ${s.status === st ? 'selected' : ''}>${st}</option>`).join('')}</select></div>
        <div><label>Responsável</label><select id="rhDetalheResponsavel"><option value="">Não atribuído</option>${responsaveis.map(u => `<option value="${u.id}" ${String(s.responsavel_id || '') === String(u.id) ? 'selected' : ''}>${escapeHtml(u.nome)}</option>`).join('')}</select></div>
      </div>

      <div class="rh-timeline">
        <h3>Histórico</h3>
        ${(data.interacoes || []).map(i => `
          <div class="rh-timeline-item ${i.tipo === 'EVENTO' ? 'event' : ''}">
            <span></span>
            <div><strong>${escapeHtml(i.usuario_nome || i.autor_nome || 'Sistema')}</strong><p>${escapeHtml(i.mensagem)}</p><small>${fmtDateTime(i.criado_em)}</small></div>
          </div>
        `).join('')}
      </div>

      <form id="rhComentarioForm" class="rh-comment-form">
        <label>Registrar comentário interno</label>
        <textarea name="mensagem" placeholder="Registre uma observação ou atualização do atendimento..." required></textarea>
        <div class="modal-actions"><button class="primary" type="submit">Adicionar comentário</button></div>
      </form>
    `);

    $('rhDetalheStatus').onchange = async e => {
      try { await api(`/api/rh/solicitacoes/${id}/status`, { method: 'PUT', body: JSON.stringify({ status: e.target.value }) }); await verRhSolicitacao(id); }
      catch (err) { alert(err.message); }
    };
    $('rhDetalheResponsavel').onchange = async e => {
      try { await api(`/api/rh/solicitacoes/${id}/responsavel`, { method: 'PUT', body: JSON.stringify({ responsavel_id: e.target.value || null }) }); await verRhSolicitacao(id); }
      catch (err) { alert(err.message); }
    };
    $('rhComentarioForm').onsubmit = async e => {
      e.preventDefault();
      try { await api(`/api/rh/solicitacoes/${id}/comentarios`, { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) }); await verRhSolicitacao(id); }
      catch (err) { alert(err.message); }
    };
  } catch (err) { alert(err.message); }
};

async function renderRhTipos() {
  const panel = $('rhPanel');
  panel.innerHTML = '<div class="almox-loading">Carregando tipos...</div>';
  try {
    const tipos = await carregarRhTipos(false);
    panel.innerHTML = `
      <div class="rh-toolbar">
        <div><strong>Tipos de solicitação</strong><span>Essas opções aparecem no formulário usado pelos colaboradores.</span></div>
        <button class="primary" onclick="rhTipoForm()">+ Novo tipo</button>
      </div>
      <section class="dash-panel wide almox-table-wrap">
        <table class="dash-table rh-table">
          <thead><tr><th>Ordem</th><th>Tipo</th><th>Descrição</th><th>Status</th><th>Ação</th></tr></thead>
          <tbody>${tipos.map(t => `<tr><td>${Number(t.ordem)}</td><td><strong>${escapeHtml(t.nome)}</strong></td><td>${escapeHtml(t.descricao || '-')}</td><td>${t.ativo ? 'Ativo' : 'Inativo'}</td><td><button onclick="rhTipoForm(${t.id})">Editar</button></td></tr>`).join('')}</tbody>
        </table>
      </section>
    `;
  } catch (err) {
    panel.innerHTML = `<section class="dash-panel wide"><p class="empty">${escapeHtml(err.message)}</p></section>`;
  }
}

window.rhTipoForm = async (id = null) => {
  const tipos = state.rhTipos.length ? state.rhTipos : await carregarRhTipos(false);
  const atual = id ? tipos.find(t => Number(t.id) === Number(id)) : null;
  openModal(atual ? 'Editar tipo de solicitação' : 'Novo tipo de solicitação', `
    <form id="rhTipoForm">
      <label>Nome</label><input name="nome" value="${escapeHtml(atual?.nome || '')}" required>
      <label>Descrição</label><textarea name="descricao">${escapeHtml(atual?.descricao || '')}</textarea>
      <label>Ordem</label><input name="ordem" type="number" value="${Number(atual?.ordem || 0)}">
      ${atual ? `<label class="rh-active-check"><input name="ativo" type="checkbox" ${atual.ativo ? 'checked' : ''}> Tipo ativo</label>` : ''}
      <div class="modal-actions"><button type="button" onclick="closeModal()">Cancelar</button><button class="primary" type="submit">Salvar</button></div>
    </form>
  `);
  $('rhTipoForm').onsubmit = async e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    if (atual) body.ativo = e.target.elements.ativo.checked;
    try {
      await api(atual ? `/api/rh/tipos/${atual.id}` : '/api/rh/tipos', { method: atual ? 'PUT' : 'POST', body: JSON.stringify(body) });
      closeModal(); state.rhTipos = []; await renderRhTipos();
    } catch (err) { alert(err.message); }
  };
};

window.entrarRH = entrarRH;
window.abrirRH = abrirRH;


function podeGerenciarUsuario(usuario) {
  const niveis = { colaborador: 1, encarregado: 2, gerente: 3, administrador: 4, administrador_principal: 5 };
  return !usuario.administrador_principal && (niveis[usuario.perfil] || 0) < (niveis[state.usuario?.perfil] || 0);
}

window.mudarAbaConfig = async (aba) => {
  state.configTab = aba;
  renderConfig();
};

function renderConfig() {
  const panel = $('configPanel');
  const principal = state.usuario?.perfil === 'administrador_principal';
  const adminSync = ['administrador_principal','administrador'].includes(state.usuario?.perfil);
  const adminVendas = ['administrador_principal','administrador','gerente'].includes(state.usuario?.perfil);
  const permitidas = principal ? ['usuarios', 'acessos', 'setores', 'hierarquia', 'sincronizacao', 'importar_vendas'] : (adminSync ? ['usuarios', 'acessos', 'hierarquia', 'sincronizacao', 'importar_vendas'] : ['usuarios', 'acessos', 'hierarquia', 'importar_vendas']);
  if (!permitidas.includes(state.configTab)) state.configTab = 'usuarios';
  const tab = state.configTab;
  panel.innerHTML = `
    <div class="config-hero">
      <div><strong>Central de administração</strong><span>Gerencie usuários, hierarquia, proprietários e acessos aos módulos.</span></div>
      <div class="config-user-badge">${escapeHtml(perfilLabel(state.usuario?.perfil))}</div>
    </div>
    <div class="config-tabs">
      <button class="${tab === 'usuarios' ? 'active' : ''}" onclick="mudarAbaConfig('usuarios')">👥 Usuários</button>
      <button class="${tab === 'acessos' ? 'active' : ''}" onclick="mudarAbaConfig('acessos')">🔐 Acessos aos módulos</button>
      ${principal ? `<button class="${tab === 'setores' ? 'active' : ''}" onclick="mudarAbaConfig('setores')">🗂️ Setores e proprietários</button>` : ''}
      <button class="${tab === 'hierarquia' ? 'active' : ''}" onclick="mudarAbaConfig('hierarquia')">🛡️ Hierarquia</button>
      ${adminSync ? `<button class="${tab === 'sincronizacao' ? 'active' : ''}" onclick="mudarAbaConfig('sincronizacao')">🔄 Vendas diárias (Ponte)</button>` : ''}
      ${adminVendas ? `<button class="${tab === 'importar_vendas' ? 'active' : ''}" onclick="mudarAbaConfig('importar_vendas')">📈 Importar vendas GZ</button>` : ''}
    </div>
    <div id="configConteudo"></div>`;

  if (tab === 'usuarios') renderConfigUsuarios();
  else if (tab === 'acessos') renderConfigAcessos();
  else if (tab === 'setores') renderConfigSetores();
  else if (tab === 'sincronizacao') renderConfigSincronizacao();
  else if (tab === 'importar_vendas') renderConfigImportarVendas();
  else renderConfigHierarquia();
}



// V74.67 — importação mensal de vendas de produtos (gestão, somente área administrativa).
let arquivoVendasGz = null;
let previaVendasGz = null;
function vendasImportarApi(modo,arquivo,confirmacao='') {
  const form=new FormData();
  form.append('arquivo',arquivo);
  if(confirmacao)form.append('confirmacao',confirmacao);
  return fetch(`/api/admin/vendas-importacao/${modo}`,{
    method:'POST',body:form,headers:state.token?{Authorization:`Bearer ${state.token}`}:{}}
  ).then(async res=>{const d=await res.json().catch(()=>({}));if(!res.ok)throw Error(d.error||'Erro de importação');return d;});
}
async function renderConfigImportarVendas(){
  const el=$('configConteudo');if(!el)return;
  arquivoVendasGz=null;previaVendasGz=null;
  el.innerHTML=`<section class="dash-panel wide">
    <div class="dashboard-toolbar"><div><strong>Importar histórico mensal de vendas — GZ</strong>
      <span>Somente gerente ou administrador. Importa janeiro–novembro/2026 (loja 1). Dezembro, estoque, custos e média são ignorados.</span></div></div>
    <div style="display:grid;gap:12px;max-width:820px;margin-top:18px">
      <div class="prod-gz-inativo-alerta" style="display:block">O código interno identifica o produto. Também salvamos Cód. fornecedor e nome do fornecedor para uso futuro. Reimportações <strong>substituem</strong> a competência, nunca somam novamente.</div>
      <label for="gzImportArquivo">Relatório Acompanhamento de Desempenho (.xlsx)</label>
      <input id="gzImportArquivo" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button id="gzImportPrevia" class="primary" type="button">Analisar arquivo</button>
        <button id="gzImportConfirmar" class="primary" type="button" disabled>Confirmar importação</button>
      </div>
      <div id="gzImportResultado" role="status">Selecione o relatório para validar antes de importar.</div>
    </div>
  </section><section class="dash-panel wide" style="margin-top:14px">
    <div class="dashboard-toolbar"><div><strong>Completar vendas diárias — relatório analítico PDF do GZ</strong><span>Selecione os dias que faltam. Datas já recebidas da Ponte ficam protegidas. Não duplica o histórico mensal.</span></div></div>
    <div style="display:grid;gap:10px;max-width:850px;margin-top:14px">
      <label for="gzPdfArquivo">Relatório de vendas diária — Analítico (.pdf, até 40 MB)</label>
      <input id="gzPdfArquivo" type="file" accept="application/pdf,.pdf">
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button id="gzPdfPrevia" type="button" class="primary">Analisar PDF</button><button id="gzPdfAplicar" type="button" class="primary" disabled>Importar dias selecionados</button></div>
      <div id="gzPdfResultado">Selecione um PDF pesquisável do relatório analítico.</div>
    </div>
  </section><section class="dash-panel wide" style="margin-top:14px">
    <div class="dashboard-toolbar"><div><strong>Atualizar posição de estoque — PDF do GZ</strong><span>Importe o relatório analítico de posição do estoque (loja 1, até 40 MB). O novo saldo substitui a posição anterior, sem alterar as vendas ou a Ponte.</span></div></div>
    <div style="display:grid;gap:10px;max-width:850px;margin-top:14px">
      <label for="gzEstoqueArquivo">Posição do estoque (.pdf, até 40 MB)</label><input id="gzEstoqueArquivo" type="file" accept=".pdf,application/pdf">
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button id="gzEstoquePrevia" type="button" class="primary">Analisar estoque</button><button id="gzEstoqueAplicar" type="button" class="primary" disabled>Atualizar posição de estoque</button></div>
      <div id="gzEstoqueResultado" role="status">Selecione um relatório de posição do estoque.</div>
    </div>
  </section><section class="dash-panel wide" style="margin-top:14px">
    <div class="dashboard-toolbar"><div><strong>Últimas importações</strong><span>Histórico de uploads e responsáveis.</span></div></div>
    <div id="gzImportHistorico">Carregando...</div>
  </section><section class="dash-panel wide" style="margin-top:14px"><div class="dashboard-toolbar"><div><strong>Vendas diárias — Ponte e PDF</strong><span>CSV da rede e relatórios PDF importados; dados diários separados do consolidado mensal.</span></div><button id="gzDiariasRefresh" class="primary" type="button">Atualizar</button></div><div id="gzVendasDiariasLog">Consultando...</div></section>`;
  configurarImportadorPdfGz();
  configurarImportadorEstoqueGz();
  $('gzDiariasRefresh').onclick=carregarVendasDiariasPonte;
  carregarVendasDiariasPonte();
  const arquivo=$('gzImportArquivo'),pre=$('gzImportPrevia'),conf=$('gzImportConfirmar'),r=$('gzImportResultado');
  arquivo.onchange=()=>{arquivoVendasGz=arquivo.files?.[0]||null;previaVendasGz=null;conf.disabled=true;r.textContent='Arquivo selecionado. Clique em Analisar arquivo.';};
  pre.onclick=async()=>{
    if(!arquivoVendasGz)return alert('Selecione um arquivo .xlsx.');
    pre.disabled=true;r.textContent='Validando o relatório...';
    try{previaVendasGz=await vendasImportarApi('previa',arquivoVendasGz);const d=previaVendasGz;
      r.innerHTML=`<div class="prod-gz-vendas-resumo" style="margin:12px 0">
        <div class="prod-gz-highlight"><span>Produtos</span><strong>${Number(d.produtos).toLocaleString('pt-BR')}</strong></div>
        <div class="prod-gz-highlight"><span>Registros/mês</span><strong>${Number(d.registros).toLocaleString('pt-BR')}</strong></div>
        <div class="prod-gz-highlight"><span>Período</span><strong>Jan–Nov/2026</strong></div>
        <div class="prod-gz-highlight"><span>Produtos com fornecedor</span><strong>${Number(d.fornecedores).toLocaleString('pt-BR')}</strong></div>
      </div><p><strong>Totais por mês:</strong> ${(d.totaisMes||[]).map((q,i)=>`${['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov'][i]}: ${Number(q).toLocaleString('pt-BR')}`).join(' · ')}</p><p>Dezembro será ignorado. A importação pode substituir vendas mensais de 2026 já gravadas. Confira antes de confirmar.</p>`;
      conf.disabled=false;
    }catch(e){previaVendasGz=null;conf.disabled=true;r.textContent=e.message;}finally{pre.disabled=false;}
  };
  conf.onclick=async()=>{
    if(!previaVendasGz||!arquivoVendasGz)return;
    if(!confirm('Confirmar importação de janeiro a novembro de 2026? Valores anteriores desses meses serão substituídos por produto.'))return;
    conf.disabled=true;pre.disabled=true;r.textContent='Gravando os meses no PostgreSQL...';
    try{const d=await vendasImportarApi('aplicar',arquivoVendasGz,previaVendasGz.hash);
      r.innerHTML=`<strong>Importação #${Number(d.importacaoId)} concluída.</strong> ${Number(d.produtos).toLocaleString('pt-BR')} produtos e ${Number(d.registros).toLocaleString('pt-BR')} registros mensais gravados. Dezembro não foi importado.`;
      previaVendasGz=null;await carregarHistoricoVendasGz();
    }catch(e){r.textContent=`Falha: ${e.message}`;conf.disabled=false;}finally{pre.disabled=false;}
  };
  await carregarHistoricoVendasGz();
}
// V74.70 — seleção explícita de dias do PDF, com bloqueio de períodos já importados.
function configurarImportadorEstoqueGz(){
  const file=$('gzEstoqueArquivo'),pre=$('gzEstoquePrevia'),aplicar=$('gzEstoqueAplicar'),out=$('gzEstoqueResultado');
  if(!file||!pre||!aplicar)return;
  let hash=null;
  file.onchange=()=>{hash=null;aplicar.disabled=true;out.textContent='Arquivo selecionado. Clique em Analisar estoque.';};
  const enviar=async modo=>{
    const f=file.files?.[0];if(!f)throw Error('Selecione um PDF de estoque.');
    const form=new FormData();form.append('arquivo',f);if(modo==='aplicar')form.append('confirmacao',hash);
    const r=await fetch('/api/admin/estoque-importacao/'+modo,{method:'POST',body:form,headers:state.token?{Authorization:'Bearer '+state.token}:{}});
    const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'Erro na importação.');return d;
  };
  pre.onclick=async()=>{pre.disabled=true;aplicar.disabled=true;out.textContent='Lendo o relatório de estoque...';
    try{const d=await enviar('previa');hash=d.hash;
      out.innerHTML=`<p><strong>Posição em ${escapeHtml(d.dataSaldo)} · ${Number(d.paginas)} páginas</strong></p><p><b>${Number(d.produtos).toLocaleString('pt-BR')}</b> produtos · <b>${Number(d.positivos).toLocaleString('pt-BR')}</b> positivos · <b>${Number(d.zerados).toLocaleString('pt-BR')}</b> zerados · <b>${Number(d.negativos).toLocaleString('pt-BR')}</b> negativos.</p><p>Posição anterior: ${d.ultima?escapeHtml(String(d.ultima.data_saldo)):'Não importada'}.</p><p><strong>Importante:</strong> os saldos são uma fotografia da data do PDF, não estoques em tempo real.</p>`;
      aplicar.disabled=false;
    }catch(e){out.textContent=e.message;}finally{pre.disabled=false;}
  };
  aplicar.onclick=async()=>{if(!hash)return;if(!confirm('Confirmar atualização da posição do estoque? Esta operação substitui todos os saldos anteriormente importados.'))return;
    aplicar.disabled=true;pre.disabled=true;out.textContent='Gravando nova posição de estoque...';
    try{const d=await enviar('aplicar');out.innerHTML=`<p><strong>✓ Posição de ${escapeHtml(d.dataSaldo)} atualizada.</strong> ${Number(d.produtos).toLocaleString('pt-BR')} produtos gravados. O Monitor sem Vendas já pode utilizar os saldos.</p>`;hash=null;}
    catch(e){out.textContent=e.message;aplicar.disabled=false;}finally{pre.disabled=false;}
  };
}

function configurarImportadorPdfGz(){
  const file=$('gzPdfArquivo'),pre=$('gzPdfPrevia'),botao=$('gzPdfAplicar'),out=$('gzPdfResultado');
  if(!file||!pre||!botao||!out)return;
  let hash=null,info=null;
  file.onchange=()=>{hash=null;info=null;botao.disabled=true;out.textContent='Arquivo selecionado. Clique em Analisar PDF.';};
  async function enviar(modo,selecionadas=[]){
    const f=new FormData();f.append('arquivo',file.files[0]);
    if(modo==='aplicar'){f.append('confirmacao',hash);f.append('datas',JSON.stringify(selecionadas));}
    const res=await fetch(`/api/admin/vendas-importacao/pdf/${modo}`,{method:'POST',body:f,headers:state.token?{Authorization:`Bearer ${state.token}`}:{}});
    const d=await res.json().catch(()=>({}));if(!res.ok)throw Error(d.error||'Falha ao processar PDF.');return d;
  }
  pre.onclick=async()=>{
    if(!file.files?.[0])return alert('Selecione um PDF do GZ.');
    pre.disabled=true;botao.disabled=true;out.textContent='Lendo relatório PDF. Arquivos grandes podem levar algum tempo...';
    try{
      info=await enviar('previa');hash=info.hash;
      const dias=(info.dias||[]);
      out.innerHTML=`<p><strong>Período informado:</strong> ${escapeHtml(info.periodoInicio)} a ${escapeHtml(info.periodoFim)} · <strong>${Number(info.paginas||0).toLocaleString('pt-BR')} páginas</strong></p>
      <p><strong>Datas com vendas:</strong> ${dias.length}. Dias sem registros no relatório não são criados artificialmente.</p>
      <div class="almox-table-wrap"><table class="dash-table"><thead><tr><th>Importar</th><th>Dia</th><th>Produtos</th><th>Qtd. vendida</th><th>Situação</th></tr></thead><tbody>
      ${dias.map(d=>`<tr><td><input type="checkbox" class="gzPdfDia" value="${escapeHtml(d.data)}" ${d.bloqueado?'disabled':'checked'}></td><td>${escapeHtml(d.data)}</td><td>${Number(d.produtos).toLocaleString('pt-BR')}</td><td>${Number(d.quantidade).toLocaleString('pt-BR',{maximumFractionDigits:3})}</td><td>${d.bloqueado?'Já existente — protegido':'Disponível para importação'}</td></tr>`).join('')}
      </tbody></table></div><p><strong>Atenção:</strong> para meses com consolidado mensal já importado (por exemplo novembro/2026), os dados diários são mantidos separadamente. A consulta mensal dá prioridade ao consolidado, sem somar as mesmas vendas.</p>`;
      botao.disabled=!dias.some(d=>!d.bloqueado);
    }catch(e){hash=null;out.textContent=e.message;}finally{pre.disabled=false;}
  };
  botao.onclick=async()=>{
    if(!hash||!info)return;
    const datas=Array.from(out.querySelectorAll('.gzPdfDia:checked')).map(x=>x.value);
    if(!datas.length)return alert('Selecione pelo menos um dia ainda não importado.');
    if(!confirm(`Importar ${datas.length} dia(s) do PDF? Datas já registradas não serão sobrescritas.`))return;
    botao.disabled=true;pre.disabled=true;
    try{const d=await enviar('aplicar',datas);out.innerHTML=`<strong>Importação #${Number(d.importacaoId)} concluída!</strong> ${d.dias} dia(s), ${Number(d.registros).toLocaleString('pt-BR')} produtos/dia. Consulte o histórico para conferir.`;await carregarHistoricoVendasGz();await carregarVendasDiariasPonte();hash=null;}
    catch(e){out.textContent=`Falha: ${e.message}`;botao.disabled=false;}finally{pre.disabled=false;}
  };
}

async function carregarHistoricoVendasGz(){
  const el=$('gzImportHistorico');if(!el)return;
  try{const d=await api('/api/admin/vendas-importacao/historico');
    el.innerHTML=(d.importacoes||[]).length ? `<div class="almox-table-wrap"><table class="dash-table"><thead><tr><th>Data</th><th>Arquivo</th><th>Produtos</th><th>Registros</th><th>Responsável</th></tr></thead><tbody>${d.importacoes.map(x=>`<tr><td>${escapeHtml(gzFmtDataHora(x.criado_em))}</td><td>${escapeHtml(x.arquivo||'')}</td><td>${Number(x.produtos||0).toLocaleString('pt-BR')}</td><td>${Number(x.registros||0).toLocaleString('pt-BR')}</td><td>${escapeHtml(x.usuario||'-')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">Nenhuma importação registrada.</p>';
  }catch(e){el.textContent=e.message;}
}

function gzFmtDataHora(v) {
  if (!v) return '-';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString('pt-BR');
}
function gzDuracao(inicio, fim) {
  if (!inicio) return '-';
  const a = new Date(inicio), b = fim ? new Date(fim) : new Date();
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return '-';
  let s = Math.max(0, Math.floor((b-a)/1000));
  const h=Math.floor(s/3600); s%=3600; const m=Math.floor(s/60); const seg=s%60;
  return h ? `${h}h ${m}min ${seg}s` : (m ? `${m}min ${seg}s` : `${seg}s`);
}
function gzStatusLabel(v){ return String(v||'-').replaceAll('_',' '); }
function gzExecRows(execs){
  return (execs||[]).map(e=>{
    const dur=gzDuracao(e.iniciado_em,e.finalizado_em);
    const mins=Math.max(1/60,(new Date(e.finalizado_em||Date.now())-new Date(e.iniciado_em))/60000);
    const ritmo=e.itens_processados ? `${(Number(e.itens_processados)/mins).toFixed(1)}/min` : '-';
    return `<tr><td>${escapeHtml(gzFmtDataHora(e.iniciado_em))}</td><td>${escapeHtml(gzFmtDataHora(e.finalizado_em))}</td><td>${escapeHtml(dur)}</td><td>${escapeHtml(e.tipo)}</td><td>${escapeHtml(gzStatusLabel(e.status))}</td><td>${e.itens_processados||0}</td><td>${e.erros||0}</td><td>${escapeHtml(ritmo)}</td></tr>`;
  }).join('')||'<tr><td colspan="8">Nenhuma execução ainda.</td></tr>';
}
function gzMs(v){ const n=Number(v||0); return n>=1000?`${(n/1000).toFixed(2)}s`:`${n}ms`; }
function gzDiagRows(execs){
  return (execs||[]).map(e=>{
    const cp=Number(e.chamadas_produtos||0), cm=Number(e.chamadas_movimento||0);
    const mp=cp?Math.round(Number(e.tempo_produtos_ms||0)/cp):0, mm=cm?Math.round(Number(e.tempo_movimento_ms||0)/cm):0;
    return `<tr><td>${escapeHtml(gzFmtDataHora(e.iniciado_em))}</td><td>${cp}</td><td>${cm}</td><td>${cp?escapeHtml(gzMs(mp)):'-'}</td><td>${cm?escapeHtml(gzMs(mm)):'-'}</td><td>${e.api_media_ms!=null?escapeHtml(gzMs(e.api_media_ms)):'-'}</td><td>${e.api_max_ms!=null?escapeHtml(gzMs(e.api_max_ms)):'-'}</td><td>${e.http_200||0}</td><td>${e.http_204||0}</td><td>${e.http_429||0}</td><td>${e.http_5xx||0}</td><td>${e.retries||0}</td><td>${e.backoffs||0}</td><td>${escapeHtml(gzMs(e.tempo_espera_ms||0))}</td></tr>`;
  }).join('')||'<tr><td colspan="14">Sem métricas registradas.</td></tr>';
}
function gzApiLogRows(logs){
  return (logs||[]).map(l=>`<tr><td>${escapeHtml(gzFmtDataHora(l.criado_em))}</td><td>${escapeHtml(l.rota||'-')}</td><td>${escapeHtml(l.codigo_produto||'-')}</td><td>${escapeHtml(String(l.data_movimento||'').slice(0,10)||'-')}</td><td>${l.http_status||'-'}</td><td>${escapeHtml(gzMs(l.latencia_ms||0))}</td><td>${l.tentativa||1}</td><td>${l.intervalo_ms||0} ms</td><td>${escapeHtml(l.erro||'OK')}</td></tr>`).join('')||'<tr><td colspan="9">Nenhuma chamada registrada ainda.</td></tr>';
}
function gzCadRows(itens){
  return (itens||[]).map(x=>`<tr><td>${escapeHtml(String(x.data_cadastro_gz||'').slice(0,10)||'-')}</td><td>${escapeHtml(x.codigo_produto||'-')}</td><td>${escapeHtml(x.codigo_ean||'-')}</td><td>${escapeHtml(x.descricao||'-')}</td><td>${escapeHtml(x.situacao_ao_detectar||'-')}</td></tr>`).join('')||'<tr><td colspan="5">Nenhum produto com data de cadastro de hoje.</td></tr>';
}
function gzOcorrRows(ocorr){
  return (ocorr||[]).map(o=>`<tr><td>${escapeHtml(o.codigo_produto||'-')}</td><td>${escapeHtml(String(o.data_movimento||'').slice(0,10))}</td><td>${escapeHtml(o.tipo||'-')}</td><td>${escapeHtml(o.mensagem||'')}</td></tr>`).join('')||'<tr><td colspan="4">Nenhuma ocorrência recente.</td></tr>';
}
function atualizarConfigSincronizacaoSilenciosa(d){
  if(state.configTab!=='sincronizacao' || !$('gzSyncPainel')) return;
  const r=d.resumo||{}, c=d.catalogo||{}, prog=d.progresso||{};
  const emCatalogo=prog.fase==='CATALOGO';
  const total=Number(emCatalogo ? (prog.total||0) : (prog.total||r.monitorados||0)), indice=Number(prog.indice||0);
  const pct=total?Math.min(100,Math.round(indice/total*100)):0;
  const set=(id,v)=>{const el=$(id);if(el && el.textContent!==String(v)) el.textContent=v;};
  set('gzMon',r.monitorados||0); set('gzDia',r.em_dia||0); set('gzPend',r.pendentes||0); set('gzInat',r.inativos||0); set('gzErr',r.com_erro||0); set('gzEsperado',d.esperadoAte||'-');
  set('gzCatTotal',c.total||0); set('gzCatAtivos',c.ativos||0); set('gzCatInativos',c.inativos||0); set('gzCatDesc',c.desconhecidos||0); set('gzCatNovos',c.novos_hoje||0); set('gzCatReativ',c.reativados_hoje||0); set('gzCatInativ',c.inativados_hoje||0); set('gzCatAtualizado',gzFmtDataHora(c.ultima_atualizacao));
  set('gzFase',prog.fase==='CATALOGO'?'Atualizando catálogo':prog.fase==='VENDAS'?'Sincronizando vendas':'-');
  const box=$('gzAndamento'); if(box) box.style.display=d.executando?'block':'none';
  set('gzProg',emCatalogo && !total ? 'Baixando catálogo...' : `${indice}/${total} (${pct}%)`); set('gzAtual',prog.codigo||'-'); set('gzTempoAtual',d.executando?gzDuracao(prog.iniciadoEm,null):'-');
  const barra=$('gzBarra'); if(barra) barra.style.width=`${pct}%`;
  const btn=$('btnSyncGzAgora'); if(btn){btn.disabled=!!d.executando;btn.textContent=d.executando?'Sincronizando...':'Sincronizar agora';}
  const parar=$('btnSyncGzParar'); if(parar){parar.style.display=d.executando?'inline-flex':'none';parar.disabled=false;parar.textContent='Parar sincronização';}
  set('gzIntervaloAtual',`${d.intervaloChamadasMs||500} ms`);
  const tb=$('gzExecBody'); if(tb) tb.innerHTML=gzExecRows(d.execucoes);
  const db=$('gzDiagBody'); if(db) db.innerHTML=gzDiagRows(d.execucoes);
  const ob=$('gzOcorrBody'); if(ob) ob.innerHTML=gzOcorrRows(d.ocorrencias);
  const ab=$('gzApiLogBody'); if(ab) ab.innerHTML=gzApiLogRows(d.apiLogs);
  const cb=$('gzCadBody'); if(cb) cb.innerHTML=gzCadRows(d.cadastradosHoje);
}
async function pollingConfigSincronizacao(){
  clearTimeout(window._gzSyncRefreshTimer);
  if(state.configTab!=='sincronizacao') return;
  try{ const d=await api('/api/produtos-gz/sincronizacao'); atualizarConfigSincronizacaoSilenciosa(d); }
  catch(e){ console.warn('Falha ao atualizar status GZ:',e.message); }
  if(state.configTab==='sincronizacao') window._gzSyncRefreshTimer=setTimeout(pollingConfigSincronizacao,3000);
}
async function renderConfigSincronizacao() {
  const el=$('configConteudo'); if(!el)return;
  el.innerHTML=`<section class="dash-panel wide"><div class="dashboard-toolbar"><div><strong>Vendas diárias — Ponte GZ</strong><span>Rotina antiga de consulta de vendas produto a produto desativada. A Ponte lê os CSVs da rede e envia os totais diários ao Render.</span></div><button class="primary" id="gzVendasAtualizar">Atualizar</button></div>
    <p class="muted">Fonte: \\cpdvh\\VHSISTEMAS\\VENDAS_DO_DIA · Cada arquivo substitui integralmente as vendas da respectiva data. Reenvios iguais são ignorados.</p>
    <div id="gzVendasDiariasLog">Consultando importações...</div></section>`;
  $('gzVendasAtualizar').onclick=carregarVendasDiariasPonte;
  await carregarVendasDiariasPonte();
}
async function carregarVendasDiariasPonte() {
  const el=$('gzVendasDiariasLog');if(!el)return;
  try {const d=await api('/api/admin/vendas-importacao/diarias');
    el.innerHTML=(d.arquivos||[]).length?`<div class="almox-table-wrap"><table class="dash-table"><thead><tr><th>Data das vendas</th><th>Arquivo / origem</th><th>Produtos</th><th>Quantidade</th><th>Valor</th><th>Recebido no Render</th></tr></thead><tbody>${d.arquivos.map(x=>`<tr><td>${escapeHtml(String(x.data||'').slice(0,10))}</td><td>${escapeHtml(x.arquivo||'')}</td><td>${Number(x.registros||0).toLocaleString('pt-BR')}</td><td>${Number(x.quantidade_total||0).toLocaleString('pt-BR',{maximumFractionDigits:3})}</td><td>${Number(x.valor_total||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</td><td>${escapeHtml(gzFmtDataHora(x.importado_em))}</td></tr>`).join('')}</tbody></table></div>`:'<p class="empty">Ainda não há arquivos diários recebidos da Ponte. Confira o serviço e as variáveis de ambiente.</p>';
  }catch(e){el.textContent='Falha ao consultar recebimentos diários: '+e.message;}
}

function renderConfigUsuarios() {
  const conteudo = $('configConteudo');
  conteudo.innerHTML = `
    <div class="dashboard-toolbar">
      <div><strong>Usuários cadastrados</strong><span>Você só pode alterar pessoas de nível inferior ao seu.</span></div>
      <button class="primary" onclick="usuarioForm()">+ Novo usuário</button>
    </div>
    <section class="dash-panel wide">
      <table class="dash-table">
        <thead><tr><th>Nome</th><th>Email/Login</th><th>Perfil</th><th>Setor de vínculo</th><th>Tarefas</th><th>OS</th><th>Status</th><th>Ações</th></tr></thead>
        <tbody>${(state.usuarios || []).map(u => {
    const pode = podeGerenciarUsuario(u);
    return `<tr><td>${escapeHtml(u.nome)}${u.administrador_principal ? ' <span class="principal-tag">Principal</span>' : ''}</td><td>${escapeHtml(u.email)}</td><td>${escapeHtml(perfilLabel(u.perfil))}</td><td>${escapeHtml(u.setor_nome || '-')}</td><td>${u.pode_receber_tarefas ? 'Sim' : 'Não'}</td><td>${u.pode_receber_os ? 'Sim' : 'Não'}</td><td>${u.ativo ? 'Ativo' : 'Inativo'}</td><td><div class="task-actions">${pode ? `<button onclick="usuarioForm(${u.id})">✏️</button><button class="danger" onclick="desativarUsuario(${u.id})">🚫</button>` : '<span class="muted">Protegido</span>'}</div></td></tr>`;
  }).join('') || '<tr><td colspan="8" class="empty">Nenhum usuário cadastrado.</td></tr>'}</tbody>
      </table>
    </section>`;
}

// V74.81 — Acessos compactos, um usuário por vez, sem alterar a hierarquia.
let acessoUsuarioExpandido = null;
function filtrarListaAcessos() {
  const termo = String(document.getElementById('buscaUsuarioAcessos')?.value || '').trim().toLocaleLowerCase('pt-BR');
  let visiveis = 0;
  document.querySelectorAll('[data-access-user]').forEach(row => {
    const texto = (row.getAttribute('data-access-search') || '').toLocaleLowerCase('pt-BR');
    const mostrar = !termo || texto.includes(termo);
    row.classList.toggle('hidden', !mostrar);
    if (mostrar) visiveis++;
  });
  const vazio = document.getElementById('acessosSemResultados');
  if (vazio) vazio.classList.toggle('hidden', visiveis > 0);
}
window.alternarAcessosUsuario = (id) => {
  const row = document.querySelector(`[data-access-user="${id}"]`);
  if (!row) return;
  const abrir = !row.classList.contains('is-open');
  document.querySelectorAll('[data-access-user]').forEach(el => {
    el.classList.remove('is-open');
    el.querySelector('.module-access-details')?.classList.add('hidden');
    const btn = el.querySelector('[data-access-toggle]');
    if (btn) { btn.setAttribute('aria-expanded','false'); btn.querySelector('.module-access-chevron').textContent='▾'; }
  });
  acessoUsuarioExpandido = abrir ? Number(id) : null;
  if (abrir) {
    row.classList.add('is-open');
    row.querySelector('.module-access-details')?.classList.remove('hidden');
    const btn = row.querySelector('[data-access-toggle]');
    if (btn) { btn.setAttribute('aria-expanded','true'); btn.querySelector('.module-access-chevron').textContent='▴'; }
  }
};

async function renderConfigAcessos() {
  const conteudo = $('configConteudo');
  if (!conteudo) return;
  conteudo.innerHTML = '<section class="dash-panel wide"><p class="empty">Carregando acessos...</p></section>';
  try {
    const data = await api('/api/modulos/acessos');
    const modulos = data.modulos || [];
    const usuarios = data.usuarios || [];
    const principalAtual = state.usuario?.perfil === 'administrador_principal';
    const nivel = { colaborador: 1, encarregado: 2, gerente: 3, administrador: 4, administrador_principal: 5 };
    conteudo.innerHTML = `
      <div class="dashboard-toolbar">
        <div><strong>Acessos aos módulos</strong><span>Selecione um usuário para visualizar ou alterar os módulos liberados. Alterações exigem salvar.</span></div>
      </div>
      <section class="dash-panel wide">
        <div class="module-access-topbar">
          <input id="buscaUsuarioAcessos" type="search" placeholder="Buscar usuário por nome, e-mail ou perfil" aria-label="Buscar usuário" autocomplete="off">
          <span>${usuarios.length} usuário(s)</span>
        </div>
        <div class="module-access-list">
          ${usuarios.map(u => {
      const protegido = u.administrador_principal || u.perfil === 'administrador_principal';
      const podeEditar = !protegido && (nivel[u.perfil] || 0) < (nivel[state.usuario?.perfil] || 0);
      const acessos = Array.isArray(u.modulos) ? u.modulos : [];
      const pesquisa = [u.nome,u.email,perfilLabel(u.perfil)].join(' ');
      return `<article class="module-access-row${u.ativo ? '' : ' access-inactive'}" data-access-user="${u.id}" data-access-search="${escapeHtml(pesquisa)}">
              <button type="button" class="module-access-summary" data-access-toggle aria-expanded="false" aria-controls="access-details-${u.id}" onclick="alternarAcessosUsuario(${u.id})">
                <span class="module-access-user"><strong>${escapeHtml(u.nome)}${protegido ? ' <span class="principal-tag">Principal</span>' : ''}</strong>
                <small>${escapeHtml(perfilLabel(u.perfil))} • ${escapeHtml(u.email)}${u.ativo ? '' : ' • Inativo'}</small></span>
                <span class="module-access-count">${protegido ? 'Acesso completo' : `${acessos.length} módulo(s)`}</span>
                <span class="module-access-chevron" aria-hidden="true">▾</span>
              </button>
              <div class="module-access-details hidden" id="access-details-${u.id}">
                <div class="module-access-options">
                  ${modulos.map(m => {
        const isAdmin = m.codigo === 'administracao';
        const incompatColab = u.perfil === 'colaborador' && (m.codigo === 'os' || isAdmin);
        const disabled = protegido || !podeEditar || incompatColab || (isAdmin && !principalAtual);
        const checked = protegido || acessos.includes(m.codigo);
        const title = incompatColab ? 'Exige perfil de Encarregado ou superior' : (isAdmin && !principalAtual ? 'Somente o Administrador Principal altera este acesso' : '');
        return `<label class="module-access-check ${disabled ? 'disabled' : ''}" title="${escapeHtml(title || m.descricao || '')}"><input type="checkbox" data-module="${m.codigo}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span><strong>${escapeHtml(m.nome)}</strong></span></label>`;
      }).join('')}
                </div>
                <div class="module-access-action">${podeEditar ? `<button class="primary" onclick="salvarAcessosModulos(${u.id})">Salvar acessos</button>` : '<span class="muted">Protegido pela hierarquia</span>'}</div>
              </div>
            </article>`;
    }).join('') || '<p class="empty">Nenhum usuário cadastrado.</p>'}
          <p id="acessosSemResultados" class="empty hidden">Nenhum usuário encontrado.</p>
        </div>
      </section>`;
    document.getElementById('buscaUsuarioAcessos')?.addEventListener('input', filtrarListaAcessos);
    // Nenhum usuário é expandido ao abrir a tela.
    acessoUsuarioExpandido = null;
  } catch (err) {
    conteudo.innerHTML = `<section class="dash-panel wide"><p class="empty">${escapeHtml(err.message)}</p></section>`;
  }
}

window.salvarAcessosModulos = async (usuarioId) => {
  const row = document.querySelector(`[data-access-user="${usuarioId}"]`);
  if (!row) return;
  const modulos = [...row.querySelectorAll('[data-module]:checked')].map(i => i.dataset.module);
  const btn = row.querySelector('.module-access-action button');
  if (btn) { btn.disabled = true; btn.textContent = 'Salvando...'; }
  try {
    await api(`/api/modulos/usuarios/${usuarioId}`, { method: 'PUT', body: JSON.stringify({ modulos }) });
    if (btn) { btn.textContent = 'Salvo ✓'; btn.disabled = false; }
    const count = row.querySelector('.module-access-count');
    if (count) count.textContent = `${modulos.length} módulo(s)`;
    // Mantém o usuário aberto após salvar, sem perder o contexto da edição.
  } catch (err) {
    alert(err.message);
    if (btn) { btn.disabled = false; btn.textContent = 'Salvar acessos'; }
  }
};

async function renderConfigSetores() {
  const conteudo = $('configConteudo');
  if (!conteudo || state.usuario?.perfil !== 'administrador_principal') return;
  conteudo.innerHTML = '<section class="dash-panel wide"><p class="empty">Carregando setores...</p></section>';
  try {
    const setores = await api('/api/admin/setores');
    const usuarios = (state.usuarios || []).filter(u => u.ativo);
    conteudo.innerHTML = `
      <div class="dashboard-toolbar"><div><strong>Proprietários dos setores</strong><span>Todos os setores antigos ficam inicialmente sob seu controle. A transferência não apaga tarefas.</span></div></div>
      <section class="dash-panel wide"><div class="admin-sector-list">${setores.map(s => `
        <div class="admin-sector-row"><div><strong><span class="color-dot" style="background:${s.cor}"></span>${escapeHtml(s.nome)}</strong><small>Proprietário: ${escapeHtml(s.proprietario_nome || 'Não definido')} • ${s.compartilhados || 0} compartilhamento(s)</small></div>
        <select data-owner-sector="${s.id}">${usuarios.map(u => `<option value="${u.id}" ${String(u.id) === String(s.proprietario_id) ? 'selected' : ''}>${escapeHtml(u.nome)} — ${escapeHtml(perfilLabel(u.perfil))}</option>`).join('')}</select>
        <button class="primary" data-save-owner="${s.id}">Salvar proprietário</button></div>`).join('') || '<p class="empty">Nenhum setor cadastrado.</p>'}</div></section>`;
    document.querySelectorAll('[data-save-owner]').forEach(btn => btn.onclick = async () => {
      const id = btn.dataset.saveOwner, sel = document.querySelector(`[data-owner-sector="${id}"]`);
      btn.disabled = true; btn.textContent = 'Salvando...';
      try { await api(`/api/admin/setores/${id}/proprietario`, { method: 'PUT', body: JSON.stringify({ usuario_id: Number(sel.value) }) }); await carregarSetores(false); btn.textContent = 'Salvo ✓'; }
      finally { setTimeout(() => { btn.disabled = false; btn.textContent = 'Salvar proprietário'; }, 900); }
    });
  } catch (err) { conteudo.innerHTML = `<section class="dash-panel wide"><p class="empty">${escapeHtml(err.message)}</p></section>`; }
}

function renderConfigHierarquia() {
  $('configConteudo').innerHTML = `<section class="dash-panel wide hierarchy-panel">
    <h3>Hierarquia oficial da V11</h3>
    <div class="hierarchy-flow"><div>Administrador Principal<small>Controle mestre e proprietário inicial</small></div><span>↓</span><div>Administrador<small>Gerencia gerente, encarregado e colaborador</small></div><span>↓</span><div>Gerente<small>Gerencia encarregado e colaborador</small></div><span>↓</span><div>Encarregado<small>Gerencia colaborador</small></div><span>↓</span><div>Colaborador<small>Sem acesso à gestão de usuários</small></div></div>
    <p class="hint">Nenhum usuário pode editar, desativar ou promover alguém para o mesmo nível ou para um nível superior ao seu.</p>
  </section>`;
}

window.usuarioForm = (id = null) => {
  const usuario = id ? state.usuarios.find(u => u.id === id) : {};
  const setorOptions = ['<option value="">Sem setor</option>']
    .concat(state.setores.map(s => `<option value="${s.id}" ${String(usuario?.setor_id || '') === String(s.id) ? 'selected' : ''}>${escapeHtml(s.nome)}</option>`))
    .join('');

  openModal(id ? 'Editar usuário' : 'Novo usuário', `
    <form id="usuarioForm">
      <div class="form-grid">
        <div><label>Nome</label><input name="nome" value="${escapeHtml(usuario?.nome || '')}" required></div>
        <div><label>Email/Login</label><input name="email" type="email" value="${escapeHtml(usuario?.email || '')}" required></div>
        <div><label>Senha ${id ? '(preencha apenas para alterar)' : ''}</label><input name="senha" type="password" ${id ? '' : 'required'}></div>
        <div><label>Perfil</label><select name="perfil">
          ${['administrador', 'gerente', 'encarregado', 'colaborador'].filter(p => ({ administrador: 4, gerente: 3, encarregado: 2, colaborador: 1 })[p] < ({ administrador_principal: 5, administrador: 4, gerente: 3, encarregado: 2, colaborador: 1 })[state.usuario?.perfil]).map(p => `<option value="${p}" ${usuario?.perfil === p ? 'selected' : ''}>${perfilLabel(p)}</option>`).join('')}
        </select></div>
        <div><label>Setor</label><select name="setor_id">${setorOptions}</select></div>
        <div><label>Status</label><select name="ativo"><option value="true" ${usuario?.ativo !== false ? 'selected' : ''}>Ativo</option><option value="false" ${usuario?.ativo === false ? 'selected' : ''}>Inativo</option></select></div>
        <div class="full"><label><input type="checkbox" name="pode_receber_tarefas" ${usuario?.pode_receber_tarefas !== false ? 'checked' : ''}> Pode receber tarefas</label></div>
        <div class="full"><label><input type="checkbox" name="pode_receber_os" ${usuario?.pode_receber_os ? 'checked' : ''}> Pode receber OS</label></div>
      </div>
      <div class="modal-actions"><button type="button" onclick="closeModal()">Cancelar</button><button class="primary" type="submit">Salvar usuário</button></div>
    </form>
  `);

  $('usuarioForm').onsubmit = async (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target));
    const data = {
      ...raw,
      ativo: raw.ativo === 'true',
      pode_receber_tarefas: e.target.querySelector('[name="pode_receber_tarefas"]').checked,
      pode_receber_os: e.target.querySelector('[name="pode_receber_os"]').checked
    };
    if (!data.senha) delete data.senha;
    if (id) await api(`/api/usuarios/${id}`, { method: 'PUT', body: JSON.stringify(data) });
    else await api('/api/usuarios', { method: 'POST', body: JSON.stringify(data) });
    closeModal();
    state.usuarios = await carregarUsuarios('');
    renderConfig();
  };
};

window.desativarUsuario = async (id) => {
  if (!confirm('Desativar este usuário?')) return;
  await api(`/api/usuarios/${id}`, { method: 'DELETE' });
  state.usuarios = await carregarUsuarios('');
  renderConfig();
};


// =========================
// V30 - Cartazes / Plaquinhas Manaíra
// Revisão completa do módulo: preview, edição, fila e impressão A4.
// =========================

const CARTAZ_STORAGE_FILA = 'mb_cartazes_fila';
const CARTAZ_STORAGE_IMPRESSAO = 'mb_cartazes_impressao_paginas';
const CARTAZ_SCHEMA = 30;

const CARTAZ_LAYOUTS = {
  normal: {
    desc: { left: 18, top: 2.7, width: 78, height: 27, scale: 120 },
    por: { left: 24, top: 40, width: 68, height: 51, scale: 165 }
  },
  oferta: {
    desc: { left: 16, top: 4, width: 78, height: 25, scale: 120 },
    validade: { left: 63, top: 33, width: 37, height: 9, scale: 80 },
    de: { left: 12, top: 37, width: 24, height: 15, scale: 90 },
    por: { left: 35, top: 46, width: 59, height: 42, scale: 180 }
  }
};

const CARTAZ_PRECO_CQW = {
  normal: {
    por: {
      1: 30,
      2: 27.5,
      3: 24,
      4: 20.5,
      5: 18,
      default: 16
    }
  },

  oferta: {
    de: {
      1: 9.8,
      2: 9.1,
      3: 8,
      4: 6.9,
      default: 6.1
    },

    por: {
      1: 26,
      2: 23.5,
      3: 20.5,
      4: 17.5,
      5: 15,
      default: 13.5
    }
  }
};

// V31 - controles numéricos: o valor digitado pelo usuário é a fonte de verdade.
const CARTAZ_ESCALA_LIMITES = {
  desc: { min: 50, max: 250 },
  de: { min: 50, max: 250 },
  por: { min: 50, max: 300 },
  validade: { min: 60, max: 160 }
};

function cartazLimitesEscala(campo) {
  return CARTAZ_ESCALA_LIMITES[campo] || { min: 50, max: 300 };
}

function cartazNormalizarEscala(campo, valor, fallback = 100) {
  const { min, max } = cartazLimitesEscala(campo);
  const n = Number(valor);
  const base = Number.isFinite(n) ? n : fallback;
  return Math.max(min, Math.min(max, base));
}

let cartazResultadosBusca = [];
let cartazBuscaSeq = 0;

function cartazClone(v) {
  return JSON.parse(JSON.stringify(v));
}

function cartazUid(prefix = 'cartaz') {
  if (globalThis.crypto?.randomUUID) return `${prefix}_${crypto.randomUUID()}`;
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function cartazSalvarFila() {
  try { localStorage.setItem(CARTAZ_STORAGE_FILA, JSON.stringify(state.cartazFila || [])); } catch (_) { }
}

function cartazImpressaoSalvar() {
  try { localStorage.setItem(CARTAZ_STORAGE_IMPRESSAO, JSON.stringify(state.cartazImpressaoPaginas || [])); } catch (_) { }
}

function cartazValor(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const txt = String(v ?? '').trim();
  if (!txt) return 0;
  const normalizado = txt
    .replace(/R\$/gi, '')
    .replace(/\s/g, '')
    .replace(/\.(?=\d{3}(?:\D|$))/g, '')
    .replace(',', '.');
  const n = Number(normalizado);
  return Number.isFinite(n) ? n : 0;
}

function cartazPreco(v) {
  return cartazValor(v).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function cartazPrecoPartes(v) {
  const [inteiro = '0', cent = '00'] = cartazPreco(v).split(',');
  return { inteiro, cent };
}

function cartazDescricao(p) {
  return String(p?.descricao || p?.descpdv || 'PRODUTO').trim().replace(/\s+/g, ' ');
}

// Código interno GZ para identificação discreta na placa; EAN como alternativa.
// Nunca converter para Number, para preservar eventuais zeros à esquerda.
function cartazCodigo(p) {
  return String(p?.codigo ?? p?.codigoInterno ?? p?.ean ?? p?.codigoEan ?? '').trim();
}

function cartazPrecoOferta(p) {
  // Mantém a regra validada do módulo: preço especial primeiro e promoção como fallback.
  const especial = cartazValor(p?.precoEspecial);
  const promocao = cartazValor(p?.precoPromocao);
  return especial > 0 ? especial : promocao;
}

function cartazDataPartes(v) {
  if (!v) return null;
  const raw = String(v).trim().slice(0, 10);
  let m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return { y: +m[1], m: +m[2], d: +m[3] };
  m = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return { y: +m[3], m: +m[2], d: +m[1] };
  return null;
}

function cartazDataNumero(v) {
  const p = cartazDataPartes(v);
  return p ? p.y * 10000 + p.m * 100 + p.d : null;
}

function cartazHojeNumero() {
  const d = new Date();
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

function cartazTemOferta(p) {
  const promocional = cartazPrecoOferta(p);
  const normal = cartazValor(p?.precoVenda);
  const ini = cartazDataNumero(p?.dataInicioPromocao);
  const fim = cartazDataNumero(p?.dataTerminoPromocao);
  const hoje = cartazHojeNumero();
  return promocional > 0 && promocional !== normal && ini !== null && fim !== null && hoje >= ini && hoje <= fim;
}

function cartazValidade(p) {
  const x = cartazDataPartes(p?.dataTerminoPromocao);
  if (!x) return '';
  // Regra já existente no projeto: a validade impressa é o dia seguinte ao término retornado pela GZ.
  const d = new Date(Date.UTC(x.y, x.m - 1, x.d));
  d.setUTCDate(d.getUTCDate() + 1);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

function cartazLayoutPadrao(modelo) {
  return cartazClone(CARTAZ_LAYOUTS[modelo === 'oferta' ? 'oferta' : 'normal']);
}

function cartazNumeroCss(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function cartazPercentualAntigo(v, fallback) {
  const m = String(v || '').trim().match(/^(-?\d+(?:\.\d+)?)%$/);
  return m ? Number(m[1]) : fallback;
}

function cartazNormalizarLayoutAntigo(c) {
  const modelo = c?.modelo === 'oferta' ? 'oferta' : 'normal';
  const layout = cartazLayoutPadrao(modelo);
  const fields = c?.fields || {};
  Object.keys(layout).forEach(campo => {
    const antigo = fields[campo] || {};
    layout[campo].left = cartazPercentualAntigo(antigo.left, layout[campo].left);
    layout[campo].top = cartazPercentualAntigo(antigo.top, layout[campo].top);
    const fontPct = campo === 'de' || campo === 'por' ? Number(antigo.strongFontSizePct) : Number(antigo.fontSizePct);
    if (Number.isFinite(fontPct) && fontPct > 0 && fontPct < 60) layout[campo].fitCqw = fontPct;
  });
  return layout;
}

function cartazNormalizarLayout(c, modelo) {
  const base = cartazLayoutPadrao(modelo);
  if (!c?.layout || typeof c.layout !== 'object') return cartazNormalizarLayoutAntigo(c);
  Object.keys(base).forEach(campo => {
    const src = c.layout[campo] || {};
    base[campo] = {
      ...base[campo],
      ...src,
      left: cartazNumeroCss(src.left, base[campo].left),
      top: cartazNumeroCss(src.top, base[campo].top),
      width: Math.max(1, cartazNumeroCss(src.width, base[campo].width)),
      height: Math.max(1, cartazNumeroCss(src.height, base[campo].height)),
      scale: cartazNormalizarEscala(campo, src.scale, base[campo].scale || 100)
    };
    // fitCqw guarda apenas o tamanho resolvido para fila/impressão. Não altera o número digitado.
    const fit = Number(src.fitCqw ?? src.fontCqw);
    if (Number.isFinite(fit) && fit > 0 && fit < 60) base[campo].fitCqw = fit;
    else delete base[campo].fitCqw;
    delete base[campo].fontCqw;
  });
  return base;
}

function cartazNormalizarItemFila(c) {
  if (!c || typeof c !== 'object') return null;
  const modelo = c.modelo === 'oferta' ? 'oferta' : 'normal';
  return {
    schema: CARTAZ_SCHEMA,
    id: c.id || cartazUid('fila'),
    modelo,
    descricao: String(c.descricao || c?.fields?.desc?.text || 'PRODUTO').trim(),
    ean: String(c.ean || ''),
    codigo: String(c.codigo ?? c.ean ?? ''),
    preco: cartazValor(c.preco),
    precoDe: cartazValor(c.precoDe),
    validade: modelo === 'oferta' ? String(c.validade || c?.fields?.validade?.text || '') : '',
    layout: cartazNormalizarLayout(c, modelo)
  };
}

function cartazNormalizarFila() {
  const fila = Array.isArray(state.cartazFila) ? state.cartazFila : [];
  state.cartazFila = fila.map(cartazNormalizarItemFila).filter(Boolean);
  cartazSalvarFila();
}

function cartazCriarDraft(p) {
  const modelo = cartazTemOferta(p) ? 'oferta' : 'normal';
  return {
    modelo,
    descricao: cartazDescricao(p),
    codigo: cartazCodigo(p),
    precoNormal: cartazValor(p?.precoVenda),
    precoOferta: cartazPrecoOferta(p) || cartazValor(p?.precoVenda),
    validade: cartazValidade(p),
    quantidade: 1,
    layout: cartazLayoutPadrao(modelo)
  };
}

function cartazDraftAtual() {
  if (!state.cartazDraft && state.cartazProduto) state.cartazDraft = cartazCriarDraft(state.cartazProduto);
  return state.cartazDraft;
}

function cartazCampoStyle(layout = {}, fontCqw = null) {
  const left = cartazNumeroCss(layout.left, 0);
  const top = cartazNumeroCss(layout.top, 0);
  const width = Math.max(1, cartazNumeroCss(layout.width, 10));
  const height = Math.max(1, cartazNumeroCss(layout.height, 10));
  const out = [`left:${left}%`, `top:${top}%`, `width:${width}%`, `height:${height}%`];
  if (Number.isFinite(Number(fontCqw)) && Number(fontCqw) > 0) out.push(`--cartaz-font:${Number(fontCqw).toFixed(3)}cqw`);
  return out.join(';');
}

function cartazQuantidadeDigitos(v) {
  return String(cartazPrecoPartes(v).inteiro).replace(/\D/g, '').length || 1;
}

function cartazPrecoBaseCqw(modelo, campo, valor) {
  const tabela = CARTAZ_PRECO_CQW[modelo]?.[campo] || CARTAZ_PRECO_CQW.normal.por;
  const digitos = cartazQuantidadeDigitos(valor);
  return tabela[digitos] ?? tabela.default;
}

function cartazPrecoFontCqw(dados, campo, { preferFit = false } = {}) {
  const layout = dados?.layout?.[campo] || {};
  const fit = Number(layout.fitCqw);
  if (preferFit && Number.isFinite(fit) && fit > 0) return fit;
  const valor = campo === 'de' ? dados.precoDe : dados.preco;
  const base = cartazPrecoBaseCqw(dados.modelo, campo, valor);
  return base * (cartazNormalizarEscala(campo, layout.scale, 100) / 100);
}

function cartazDescricaoFontCqw(dados, { preferFit = false } = {}) {
  const l = dados?.layout?.desc || {};
  const fit = Number(l.fitCqw);
  if (preferFit && Number.isFinite(fit) && fit > 0) return fit;
  return 7.1 * (cartazNormalizarEscala('desc', l.scale, 100) / 100);
}

function cartazValidadeFontCqw(dados, { preferFit = false } = {}) {
  const l = dados?.layout?.validade || {};
  const fit = Number(l.fitCqw);
  if (preferFit && Number.isFinite(fit) && fit > 0) return fit;
  return 4.0 * (cartazNormalizarEscala('validade', l.scale, 100) / 100);
}

function cartazPrecoHtml(valor) {
  const p = cartazPrecoPartes(valor);
  return `<span class="cartaz-price"><span class="cartaz-price-int">${escapeHtml(p.inteiro)}</span><i class="cartaz-price-comma">,</i><em class="cartaz-price-cents">${escapeHtml(p.cent)}</em></span>`;
}

function cartazArteHtml(dados, { preview = false, id = '' } = {}) {
  const modelo = dados.modelo === 'oferta' ? 'oferta' : 'normal';
  const layout = dados.layout || cartazLayoutPadrao(modelo);
  const idAttr = id ? ` id="${id}"` : '';
  const editClass = preview ? ' cartaz-field-editable' : '';
  const tab = preview ? ' tabindex="0"' : '';
  const preferFit = !preview;
  return `<div class="cartaz-art ${modelo}${preview ? ' cartaz-canvas' : ''}"${idAttr} style="background-image:url('/img/cartazes/${modelo}.jpeg')">
    <div class="cartaz-field cartaz-desc${editClass}" data-field="desc"${tab} style="${cartazCampoStyle(layout.desc, cartazDescricaoFontCqw(dados, { preferFit }))}">${escapeHtml(dados.descricao || 'PRODUTO')}</div>
    ${dados.codigo ? `<div class="cartaz-codigo" aria-label="Código do produto">COD: ${escapeHtml(String(dados.codigo))}</div>` : ''}
    ${modelo === 'oferta' ? `
      <div class="cartaz-field cartaz-validade${editClass}" data-field="validade"${tab} style="${cartazCampoStyle(layout.validade, cartazValidadeFontCqw(dados, { preferFit }))}">${dados.validade ? `Validade: ${escapeHtml(dados.validade)}` : ''}</div>
      <div class="cartaz-field cartaz-de${editClass}" data-field="de"${tab} style="${cartazCampoStyle(layout.de, cartazPrecoFontCqw(dados, 'de', { preferFit }))}">${cartazPrecoHtml(dados.precoDe)}</div>` : ''}
    <div class="cartaz-field cartaz-por${editClass}" data-field="por"${tab} style="${cartazCampoStyle(layout.por, cartazPrecoFontCqw(dados, 'por', { preferFit }))}">${cartazPrecoHtml(dados.preco)}</div>
  </div>`;
}

function cartazDadosDoDraft() {
  const d = cartazDraftAtual();
  if (!d) return null;
  return {
    modelo: d.modelo,
    descricao: d.descricao,
    codigo: String(d.codigo || ''),
    preco: d.modelo === 'oferta' ? d.precoOferta : d.precoNormal,
    precoDe: d.precoNormal,
    validade: d.modelo === 'oferta' ? d.validade : '',
    layout: d.layout
  };
}

function cartazLimparFontCalculada(campo) {
  const d = cartazDraftAtual();
  if (!d?.layout?.[campo]) return;
  delete d.layout[campo].fitCqw;
  delete d.layout[campo].fontCqw; // compatibilidade com filas antigas
}

function cartazLerCamposNoDraft() {
  const d = cartazDraftAtual();
  if (!d) return;
  if ($('cartazDesc')) d.descricao = $('cartazDesc').value.trimStart();
  if ($('cartazQtd')) d.quantidade = Math.max(1, Math.min(50, Number($('cartazQtd').value) || 1));
  if ($('cartazValidade')) d.validade = $('cartazValidade').value.trim();
  if ($('cartazDe')) d.precoNormal = cartazValor($('cartazDe').value);
  if ($('cartazPor')) {
    if (d.modelo === 'oferta') d.precoOferta = cartazValor($('cartazPor').value);
    else d.precoNormal = cartazValor($('cartazPor').value);
  }
}

function cartazControlesProduto(p) {
  const d = cartazDraftAtual();
  const oferta = d.modelo === 'oferta';
  const ativo = cartazTemOferta(p);
  const layout = d.layout || cartazLayoutPadrao(d.modelo);
  return `<div class="cartaz-product-box"><small>PRODUTO</small><strong>${escapeHtml(cartazDescricao(p))}</strong><span>${escapeHtml(p.codigoEan || p.codigo || '')}</span></div>
    <div class="cartaz-form-grid">
      <label class="full">Descrição<input id="cartazDesc" value="${escapeHtml(d.descricao)}"></label>
      <label>Modelo<select id="cartazModelo"><option value="normal" ${!oferta ? 'selected' : ''}>Normal</option><option value="oferta" ${oferta ? 'selected' : ''}>Oferta</option></select></label>
      <label>Quantidade<input id="cartazQtd" type="number" min="1" max="50" value="${d.quantidade || 1}"></label>
      ${oferta ? `<label>Preço DE<input id="cartazDe" inputmode="decimal" value="${cartazPreco(d.precoNormal)}"></label><label>Preço POR<input id="cartazPor" inputmode="decimal" value="${cartazPreco(d.precoOferta)}"></label><label class="full">Validade da placa<input id="cartazValidade" value="${escapeHtml(d.validade || '')}"></label>` : `<label class="full">Preço terminal<input id="cartazPor" inputmode="decimal" value="${cartazPreco(d.precoNormal)}"></label>`}
    </div>
    <div class="cartaz-size-panel">
      <div class="cartaz-size-head"><strong>Ajuste fino</strong><span>Digite o tamanho em %. 100% é o padrão. Pressione Enter ou clique fora para aplicar.</span></div>
      <label><span>Descrição</span><div class="cartaz-number-size"><input id="cartazScaleDesc" type="number" min="50" max="250" step="1" value="${Math.round(layout.desc?.scale || 100)}"><span>%</span></div></label>
      ${oferta ? `<label><span>Preço DE</span><div class="cartaz-number-size"><input id="cartazScaleDe" type="number" min="50" max="250" step="1" value="${Math.round(layout.de?.scale || 100)}"><span>%</span></div></label>` : ''}
      <label><span>Preço ${oferta ? 'POR' : ''}</span><div class="cartaz-number-size"><input id="cartazScalePor" type="number" min="50" max="300" step="1" value="${Math.round(layout.por?.scale || 100)}"><span>%</span></div></label>
    </div>
    <div class="cartaz-auto-note">${ativo ? `Promoção ativa pela GZ. Vigência até ${escapeHtml(fmtDate(p.dataTerminoPromocao))}; validade exibida na placa: ${escapeHtml(cartazValidade(p))}.` : 'Modelo normal pela vigência atual da GZ.'} O modelo pode ser trocado manualmente.</div>
    <div class="cartaz-actions"><button type="button" id="cartazReset">Restaurar layout</button><button type="button" class="primary" id="cartazAddFila">＋ Enviar para fila</button></div>`;
}

function entrarCartazes(view = 'rapido') {
  if (!exigirModulo('cartazes', 'Cartazes')) return;
  cartazNormalizarFila();
  state.cartazesView = ['rapido', 'fila', 'impressao'].includes(view) ? view : 'rapido';
  setModule('cartazes');
  setView('cartazes');
  $('setorTitulo').textContent = 'Cartazes';
  $('setorDescricao').textContent = 'Crie plaquinhas com os preços da GZ, ajuste o layout e monte a impressão A4.';
  boardNavigate('#cartazes');
  renderCartazes();
}

function renderCartazes() {
  const panel = $('cartazesPanel');
  if (!panel) return;
  if (state.cartazesView === 'fila') return renderCartazesFila();
  if (state.cartazesView === 'impressao') return renderCartazesImpressao();
  const p = state.cartazProduto;
  panel.innerHTML = `<div class="cartazes-shell">
    <section class="cartazes-toolbar">
      <div><strong>Criação rápida</strong><span>Busque por EAN, código ou descrição. Enter consulta sem recarregar a página.</span></div>
      <button type="button" class="cartaz-fila-btn" id="cartazAbrirFila">Fila <b>${state.cartazFila.length}</b></button>
    </section>
    <section class="cartazes-workspace">
      <aside class="cartazes-controls">
        <form id="cartazBuscaForm" class="cartaz-search-form">
          <label>Buscar produto</label>
          <div class="cartaz-search-line"><select id="cartazBuscaTipo"><option value="codigoBarras">EAN</option><option value="codigoInterno">Código</option><option value="descricao">Descrição</option></select><input id="cartazBusca" autocomplete="off" placeholder="Digite o EAN e pressione Enter"><button class="primary" type="submit">Buscar</button></div>
        </form>
        <div id="cartazResultados"></div>
        ${p ? cartazControlesProduto(p) : '<div class="cartaz-empty-side">Consulte um produto para começar.</div>'}
      </aside>
      <main class="cartaz-preview-wrap"><div class="cartaz-preview-head"><strong>Pré-visualização</strong><span>Arraste os campos ou use as setas do teclado para ajuste fino.</span></div><div id="cartazPreviewArea">${p ? cartazArteHtml(cartazDadosDoDraft(), { preview: true, id: 'cartazCanvas' }) : '<div class="cartaz-preview-empty">A plaquinha aparecerá aqui.</div>'}</div></main>
    </section>
  </div>`;

  $('cartazAbrirFila').onclick = () => entrarCartazes('fila');
  $('cartazBuscaForm').onsubmit = async e => { e.preventDefault(); await buscarProdutoCartaz(); };
  $('cartazBuscaTipo').onchange = () => {
    const tipo = $('cartazBuscaTipo').value;
    $('cartazBusca').placeholder = tipo === 'descricao' ? 'Digite parte da descrição' : tipo === 'codigoInterno' ? 'Digite o código interno' : 'Digite o EAN e pressione Enter';
    $('cartazBusca').focus();
  };
  if (p) ligarEditorCartaz();
  setTimeout(() => $('cartazBusca')?.focus(), 30);
}

async function buscarProdutoCartaz() {
  const tipo = $('cartazBuscaTipo')?.value || 'codigoBarras';
  const valor = $('cartazBusca')?.value?.trim() || '';
  if (!valor) return;
  const out = $('cartazResultados');
  if (!out) return;
  const seq = ++cartazBuscaSeq;
  out.innerHTML = '<div class="cartaz-loading">Consultando GZ...</div>';
  try {
    const data = await api(`/api/cartazes/consulta?${new URLSearchParams({ [tipo]: valor })}`);
    if (seq !== cartazBuscaSeq) return;
    cartazResultadosBusca = Array.isArray(data?.produtos) ? data.produtos : [];
    if (!cartazResultadosBusca.length) {
      out.innerHTML = '<div class="cartaz-search-msg">Nenhum produto encontrado.</div>';
      return;
    }
    if (cartazResultadosBusca.length === 1) return selecionarProdutoCartaz(cartazResultadosBusca[0]);
    out.innerHTML = `<div class="cartaz-result-list">${cartazResultadosBusca.slice(0, 40).map((p, i) => `<button type="button" data-i="${i}"><span><strong>${escapeHtml(cartazDescricao(p))}</strong><small>${escapeHtml(p.codigoEan || p.codigo || '')}</small></span><b>${brl(cartazTemOferta(p) ? cartazPrecoOferta(p) : p.precoVenda)}</b></button>`).join('')}</div>`;
    out.querySelectorAll('[data-i]').forEach(b => b.onclick = () => selecionarProdutoCartaz(cartazResultadosBusca[Number(b.dataset.i)]));
  } catch (err) {
    if (seq !== cartazBuscaSeq) return;
    out.innerHTML = `<div class="cartaz-search-msg">${escapeHtml(err.message)}</div>`;
  }
}

function selecionarProdutoCartaz(p) {
  state.cartazProduto = { ...p };
  state.cartazDraft = cartazCriarDraft(state.cartazProduto);
  state.cartazModelo = state.cartazDraft.modelo;
  renderCartazes();
}

function cartazAtualizarPreview() {
  const area = $('cartazPreviewArea');
  const dados = cartazDadosDoDraft();
  if (!area || !dados) return;
  area.innerHTML = cartazArteHtml(dados, { preview: true, id: 'cartazCanvas' });
  habilitarEditorVisualCartaz();
}

function cartazAtualizarEscalaNumero(input, campo, { render = true } = {}) {
  const d = cartazDraftAtual();
  if (!d?.layout?.[campo] || !input) return;
  const valor = cartazNormalizarEscala(campo, input.value, d.layout[campo].scale || 100);
  d.layout[campo].scale = valor;
  cartazLimparFontCalculada(campo);
  input.value = String(Math.round(valor));
  if (render) cartazAtualizarPreview();
}

function cartazVincularCampoEscala(id, campo) {
  const input = $(id);
  if (!input) return;
  input.addEventListener('change', () => cartazAtualizarEscalaNumero(input, campo));
  input.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    cartazAtualizarEscalaNumero(input, campo);
    input.select();
  });
}

function cartazLerEscalasNoDraft() {
  [['cartazScaleDesc', 'desc'], ['cartazScaleDe', 'de'], ['cartazScalePor', 'por']].forEach(([id, campo]) => {
    const input = $(id);
    if (input) cartazAtualizarEscalaNumero(input, campo, { render: false });
  });
}

function ligarEditorCartaz() {
  const d = cartazDraftAtual();
  if (!d) return;

  $('cartazModelo').onchange = () => {
    cartazLerCamposNoDraft();
    const novo = $('cartazModelo').value === 'oferta' ? 'oferta' : 'normal';
    d.modelo = novo;
    state.cartazModelo = novo;
    // Cada modelo possui áreas diferentes; ao trocar, restaura somente o layout visual do novo modelo.
    d.layout = cartazLayoutPadrao(novo);
    renderCartazes();
  };

  const syncTexto = debounce(() => {
    d.descricao = $('cartazDesc')?.value || '';
    cartazLimparFontCalculada('desc');
    cartazAtualizarPreview();
  }, 80);
  $('cartazDesc')?.addEventListener('input', syncTexto);

  const syncPreco = debounce(() => {
    cartazLerCamposNoDraft();
    cartazLimparFontCalculada('de');
    cartazLimparFontCalculada('por');
    cartazAtualizarPreview();
  }, 80);
  $('cartazDe')?.addEventListener('input', syncPreco);
  $('cartazPor')?.addEventListener('input', syncPreco);
  $('cartazValidade')?.addEventListener('input', debounce(() => {
    d.validade = $('cartazValidade').value;
    cartazLimparFontCalculada('validade');
    cartazAtualizarPreview();
  }, 80));
  $('cartazQtd')?.addEventListener('input', () => { d.quantidade = Math.max(1, Math.min(50, Number($('cartazQtd').value) || 1)); });

  ['cartazDe', 'cartazPor'].forEach(id => $(id)?.addEventListener('blur', () => {
    const el = $(id);
    if (el) el.value = cartazPreco(cartazValor(el.value));
  }));

  cartazVincularCampoEscala('cartazScaleDesc', 'desc');
  cartazVincularCampoEscala('cartazScaleDe', 'de');
  cartazVincularCampoEscala('cartazScalePor', 'por');

  $('cartazReset').onclick = () => {
    d.layout = cartazLayoutPadrao(d.modelo);
    renderCartazes();
  };
  $('cartazAddFila').onclick = adicionarCartazFila;
  habilitarEditorVisualCartaz();
}

function cartazAjustarDescricaoPreview() {
  const canvas = $('cartazCanvas');
  const el = canvas?.querySelector('.cartaz-desc');
  const d = cartazDraftAtual();
  if (!canvas || !el || !d?.layout?.desc) return;
  let cqw = cartazDescricaoFontCqw(cartazDadosDoDraft());
  const min = 2.4;
  el.style.setProperty('--cartaz-font', `${cqw}cqw`);
  let guard = 0;
  while (cqw > min && guard < 80 && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) {
    cqw -= 0.12;
    el.style.setProperty('--cartaz-font', `${cqw}cqw`);
    guard++;
  }
  d.layout.desc.fitCqw = Number(cqw.toFixed(3));
}

function cartazAjustarPrecoPreview(campo) {
  const canvas = $('cartazCanvas');
  const el = canvas?.querySelector(`.cartaz-${campo}`);
  const price = el?.querySelector('.cartaz-price');
  const d = cartazDraftAtual();
  if (!canvas || !el || !price || !d?.layout?.[campo]) return;
  let cqw = cartazPrecoFontCqw(cartazDadosDoDraft(), campo);
  const min = campo === 'de' ? 4.5 : 9;
  price.style.setProperty('--cartaz-font', `${cqw}cqw`);
  let guard = 0;
  while (cqw > min && guard < 80 && (price.scrollWidth > el.clientWidth * 1.02 || price.scrollHeight > el.clientHeight * 1.04)) {
    cqw -= 0.15;
    price.style.setProperty('--cartaz-font', `${cqw}cqw`);
    guard++;
  }
  d.layout[campo].fitCqw = Number(cqw.toFixed(3));
}

function cartazAjustarPreview() {
  cartazAjustarDescricaoPreview();
  if (state.cartazDraft?.modelo === 'oferta') cartazAjustarPrecoPreview('de');
  cartazAjustarPrecoPreview('por');
}

function cartazMoverCampo(el, left, top) {
  const d = cartazDraftAtual();
  const campo = el?.dataset?.field;
  if (!d?.layout?.[campo]) return;
  const x = Math.max(-10, Math.min(100, Number(left)));
  const y = Math.max(-10, Math.min(100, Number(top)));
  d.layout[campo].left = Number(x.toFixed(3));
  d.layout[campo].top = Number(y.toFixed(3));
  el.style.left = `${d.layout[campo].left}%`;
  el.style.top = `${d.layout[campo].top}%`;
}

function habilitarEditorVisualCartaz() {
  const canvas = $('cartazCanvas');
  if (!canvas) return;

  requestAnimationFrame(cartazAjustarPreview);

  canvas.querySelectorAll('.cartaz-field-editable').forEach(el => {
    el.addEventListener('pointerdown', ev => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      el.focus();
      el.classList.add('is-dragging');
      el.setPointerCapture?.(ev.pointerId);
      const canvasRect = canvas.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const offsetX = ev.clientX - elRect.left;
      const offsetY = ev.clientY - elRect.top;

      const move = e => {
        const left = ((e.clientX - canvasRect.left - offsetX) / canvasRect.width) * 100;
        const top = ((e.clientY - canvasRect.top - offsetY) / canvasRect.height) * 100;
        cartazMoverCampo(el, left, top);
      };
      const stop = () => {
        el.classList.remove('is-dragging');
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', stop);
        el.removeEventListener('pointercancel', stop);
        try { el.releasePointerCapture?.(ev.pointerId); } catch (_) { }
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', stop);
      el.addEventListener('pointercancel', stop);
    });

    el.addEventListener('keydown', ev => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(ev.key)) return;
      ev.preventDefault();
      const campo = el.dataset.field;
      const atual = cartazDraftAtual()?.layout?.[campo];
      if (!atual) return;
      const passo = ev.shiftKey ? 1 : 0.25;
      let left = Number(atual.left) || 0;
      let top = Number(atual.top) || 0;
      if (ev.key === 'ArrowLeft') left -= passo;
      if (ev.key === 'ArrowRight') left += passo;
      if (ev.key === 'ArrowUp') top -= passo;
      if (ev.key === 'ArrowDown') top += passo;
      cartazMoverCampo(el, left, top);
    });
  });
}

function adicionarCartazFila() {
  const p = state.cartazProduto;
  const d = cartazDraftAtual();
  if (!p || !d) return;
  cartazLerCamposNoDraft();
  cartazLerEscalasNoDraft();
  cartazAjustarPreview();
  const qtd = Math.max(1, Math.min(50, Number(d.quantidade) || 1));
  const base = {
    schema: CARTAZ_SCHEMA,
    modelo: d.modelo,
    descricao: String(d.descricao || 'PRODUTO').trim(),
    ean: String(p.codigoEan || p.codigo || ''),
    codigo: String(d.codigo || cartazCodigo(p)),
    preco: d.modelo === 'oferta' ? cartazValor(d.precoOferta) : cartazValor(d.precoNormal),
    precoDe: cartazValor(d.precoNormal),
    validade: d.modelo === 'oferta' ? String(d.validade || '') : '',
    layout: cartazClone(d.layout)
  };
  for (let i = 0; i < qtd; i++) state.cartazFila.push({ ...cartazClone(base), id: cartazUid('fila') });
  cartazSalvarFila();
  const btn = $('cartazAddFila');
  if (btn) {
    const old = btn.textContent;
    btn.textContent = `Adicionado ✓ (${qtd})`;
    btn.disabled = true;
    setTimeout(() => { if ($('cartazAddFila')) { $('cartazAddFila').textContent = old; $('cartazAddFila').disabled = false; } }, 700);
  }
  const filaBadge = document.querySelector('.cartaz-fila-btn b');
  if (filaBadge) filaBadge.textContent = state.cartazFila.length;
}

function renderCartazesFila() {
  cartazNormalizarFila();
  const panel = $('cartazesPanel');
  panel.innerHTML = `<div class="cartazes-shell">
    <section class="cartazes-toolbar"><div><strong>Fila de cartazes</strong><span>O tamanho físico é escolhido somente na montagem A4. A mesma plaquinha pode ser usada várias vezes.</span></div><button type="button" id="cartazVoltar">← Criação rápida</button></section>
    <section class="cartaz-queue">${state.cartazFila.length ? state.cartazFila.map((c, i) => `<article>
      <div class="cartaz-queue-thumb" style="background-image:url('/img/cartazes/${c.modelo}.jpeg')"></div>
      <div><small>${c.modelo === 'oferta' ? 'OFERTA' : 'NORMAL'}</small><strong>${escapeHtml(c.descricao)}</strong><span>${escapeHtml(c.ean)} · ${brl(c.preco)}${c.validade ? ` · validade ${escapeHtml(c.validade)}` : ''}</span></div>
      <button type="button" data-remove="${i}" title="Remover">×</button>
    </article>`).join('') : '<div class="cartaz-preview-empty">A fila está vazia. Gere uma plaquinha na Criação rápida.</div>'}</section>
    <div class="cartaz-queue-footer"><span>${state.cartazFila.length} cartaz(es) na fila</span><div><button id="cartazLimpar" type="button" ${!state.cartazFila.length ? 'disabled' : ''}>Limpar fila</button><button class="primary" id="cartazAbrirImpressao" type="button" ${!state.cartazFila.length ? 'disabled' : ''}>🖨 Área de impressão A4</button></div></div>
  </div>`;
  $('cartazVoltar').onclick = () => entrarCartazes('rapido');
  $('cartazAbrirImpressao')?.addEventListener('click', () => entrarCartazes('impressao'));
  panel.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => {
    state.cartazFila.splice(Number(b.dataset.remove), 1);
    cartazSalvarFila();
    renderCartazesFila();
  });
  $('cartazLimpar')?.addEventListener('click', () => {
    if (!confirm('Limpar toda a fila de cartazes?')) return;
    state.cartazFila = [];
    cartazSalvarFila();
    renderCartazesFila();
  });
}

function cartazImpressaoNovaPagina() {
  return { id: cartazUid('pagina'), inteira: null, colunas: [{ tipo: null, itens: [] }, { tipo: null, itens: [] }] };
}

function cartazImpressaoNormalizarPaginas() {
  const pags = Array.isArray(state.cartazImpressaoPaginas) ? state.cartazImpressaoPaginas : [];
  state.cartazImpressaoPaginas = pags.map(p => {
    const cols = Array.isArray(p?.colunas) ? p.colunas.slice(0, 2) : [];
    while (cols.length < 2) cols.push({ tipo: null, itens: [] });
    return {
      id: p?.id || cartazUid('pagina'),
      inteira: p?.inteira?.cartaz ? { uid: p.inteira.uid || cartazUid('slot'), tamanho: 'inteira', cartaz: cartazNormalizarItemFila(p.inteira.cartaz) || p.inteira.cartaz } : null,
      colunas: cols.map(col => {
        let itens = Array.isArray(col?.itens) ? col.itens.filter(x => x?.cartaz) : [];
        let tipo = col?.tipo === 'grande' ? 'grande' : col?.tipo === 'pequena' ? 'pequena' : null;
        if (!tipo && itens.length) tipo = itens[0]?.tamanho === 'grande' ? 'grande' : 'pequena';
        if (tipo === 'grande') itens = itens.slice(0, 1);
        if (tipo === 'pequena') itens = itens.slice(0, 2);
        if (!itens.length) tipo = null;
        itens = itens.map(item => ({
          uid: item.uid || cartazUid('slot'),
          tamanho: tipo || (item.tamanho === 'grande' ? 'grande' : 'pequena'),
          cartaz: cartazNormalizarItemFila(item.cartaz) || item.cartaz
        }));
        return { tipo, itens };
      })
    };
  });
  if (!state.cartazImpressaoPaginas.length) state.cartazImpressaoPaginas.push(cartazImpressaoNovaPagina());
  state.cartazImpressaoPagina = Math.max(0, Math.min(Number(state.cartazImpressaoPagina) || 0, state.cartazImpressaoPaginas.length - 1));
  cartazImpressaoSalvar();
}

function cartazImpressaoTemConteudo(pagina) {
  return !!pagina?.inteira || !!pagina?.colunas?.some(col => Array.isArray(col.itens) && col.itens.length);
}

function cartazImpressaoAdicionar(c) {
  cartazImpressaoNormalizarPaginas();
  const tamanho = ['pequena', 'grande', 'inteira'].includes(state.cartazImpressaoTamanho) ? state.cartazImpressaoTamanho : 'pequena';
  let pagina = state.cartazImpressaoPaginas[state.cartazImpressaoPagina];
  if (tamanho === 'inteira') {
    if (cartazImpressaoTemConteudo(pagina)) {
      pagina = cartazImpressaoNovaPagina();
      state.cartazImpressaoPaginas.push(pagina);
      state.cartazImpressaoPagina = state.cartazImpressaoPaginas.length - 1;
    }
    pagina.inteira = { uid: cartazUid('slot'), tamanho: 'inteira', cartaz: cartazClone(cartazNormalizarItemFila(c) || c) };
    cartazImpressaoSalvar();
    renderCartazesImpressao();
    return;
  }
  if (pagina.inteira) {
    pagina = cartazImpressaoNovaPagina();
    state.cartazImpressaoPaginas.push(pagina);
    state.cartazImpressaoPagina = state.cartazImpressaoPaginas.length - 1;
  }

  const encontrar = p => tamanho === 'grande'
    ? p.colunas.findIndex(col => !col.itens.length)
    : p.colunas.findIndex(col => (!col.tipo || col.tipo === 'pequena') && col.itens.length < 2);

  let ci = encontrar(pagina);
  if (ci < 0) {
    pagina = cartazImpressaoNovaPagina();
    state.cartazImpressaoPaginas.push(pagina);
    state.cartazImpressaoPagina = state.cartazImpressaoPaginas.length - 1;
    ci = encontrar(pagina);
  }

  const col = pagina.colunas[ci];
  col.tipo = tamanho;
  col.itens.push({ uid: cartazUid('slot'), tamanho, cartaz: cartazClone(cartazNormalizarItemFila(c) || c) });
  cartazImpressaoSalvar();
  renderCartazesImpressao();
}

function cartazImpressaoRemover(paginaIndex, colunaIndex, itemIndex) {
  const pagina = state.cartazImpressaoPaginas?.[paginaIndex];
  if (colunaIndex === -1 && pagina?.inteira) {
    pagina.inteira = null;
    cartazImpressaoSalvar();
    renderCartazesImpressao();
    return;
  }
  const col = pagina?.colunas?.[colunaIndex];
  if (!col) return;
  col.itens.splice(itemIndex, 1);
  if (!col.itens.length) col.tipo = null;
  cartazImpressaoSalvar();
  renderCartazesImpressao();
}

function cartazImpressaoLimparPagina() {
  const pagina = state.cartazImpressaoPaginas[state.cartazImpressaoPagina];
  if (!pagina) return;
  if (cartazImpressaoTemConteudo(pagina) && !confirm('Limpar todos os cartazes desta folha?')) return;
  pagina.inteira = null;
  pagina.colunas = [{ tipo: null, itens: [] }, { tipo: null, itens: [] }];
  cartazImpressaoSalvar();
  renderCartazesImpressao();
}

function cartazImpressaoExcluirPagina() {
  if (state.cartazImpressaoPaginas.length <= 1) return cartazImpressaoLimparPagina();
  if (!confirm('Excluir esta folha da montagem?')) return;
  state.cartazImpressaoPaginas.splice(state.cartazImpressaoPagina, 1);
  state.cartazImpressaoPagina = Math.max(0, state.cartazImpressaoPagina - 1);
  cartazImpressaoSalvar();
  renderCartazesImpressao();
}

function cartazImpressaoNovaFolha() {
  state.cartazImpressaoPaginas.push(cartazImpressaoNovaPagina());
  state.cartazImpressaoPagina = state.cartazImpressaoPaginas.length - 1;
  cartazImpressaoSalvar();
  renderCartazesImpressao();
}

function cartazImpressaoItemHtml(item, opts = {}) {
  const remove = opts.remove !== false;
  return `<div class="cartaz-print-card ${item.tamanho}"><div class="cartaz-print-art-frame">${cartazArteHtml(item.cartaz)}</div>${remove ? `<button type="button" class="cartaz-print-remove" data-pagina="${opts.pagina}" data-coluna="${opts.coluna}" data-item="${opts.item}" title="Remover desta folha">×</button>` : ''}</div>`;
}

function cartazImpressaoPaginaHtml(pagina, paginaIndex, opts = {}) {
  const remove = opts.remove !== false;
  const output = !!opts.output;
  if (pagina.inteira) return `<div class="cartaz-print-sheet cartaz-print-sheet-full ${output ? 'cartaz-print-sheet-output' : ''}">${cartazImpressaoItemHtml(pagina.inteira, { remove, pagina: paginaIndex, coluna: -1, item: 0 })}</div>`;
  return `<div class="cartaz-print-sheet ${output ? 'cartaz-print-sheet-output' : ''}">${pagina.colunas.map((col, ci) => ({ col, ci })).reverse().map(({ col, ci }) => `<div class="cartaz-print-column ${col.tipo || 'vazia'}">${col.itens.length ? col.itens.map((item, ii) => ({ item, ii })).reverse().map(({ item, ii }) => cartazImpressaoItemHtml(item, { remove, pagina: paginaIndex, coluna: ci, item: ii })).join('') : '<div class="cartaz-print-slot-empty">Espaço livre</div>'}</div>`).join('')}</div>`;
}

function cartazImpressaoResumoPagina(pagina) {
  if (pagina?.inteira) return '1 folha inteira (A4)';
  let pequenas = 0, grandes = 0;
  pagina?.colunas?.forEach(col => {
    if (col.tipo === 'grande') grandes += col.itens.length;
    if (col.tipo === 'pequena') pequenas += col.itens.length;
  });
  const p = [];
  if (pequenas) p.push(`${pequenas} pequena${pequenas > 1 ? 's' : ''}`);
  if (grandes) p.push(`${grandes} grande${grandes > 1 ? 's' : ''}`);
  return p.length ? p.join(' + ') : 'folha vazia';
}

function cartazImprimirA4() {
  // Chrome/Edge nem sempre aplicam corretamente uma @page nomeada.
  // Criamos a regra de página apenas durante a impressão dos cartazes,
  // sem alterar os relatórios/impressões dos outros módulos da plataforma.
  let pageStyle = document.getElementById('cartazPrintPageStyle');
  if (!pageStyle) {
    pageStyle = document.createElement('style');
    pageStyle.id = 'cartazPrintPageStyle';
    document.head.appendChild(pageStyle);
  }

  pageStyle.textContent = `
    @page {
      size: 297mm 210mm;
      margin: 0;
    }
  `;

  document.body.classList.add('cartaz-printing');

  const limpar = () => {
    document.body.classList.remove('cartaz-printing');
    document.getElementById('cartazPrintPageStyle')?.remove();
    window.removeEventListener('afterprint', limpar);
  };

  window.addEventListener('afterprint', limpar, { once: true });

  // Dois frames garantem que o navegador aplicou a @page e o layout em mm
  // antes de abrir a pré-visualização de impressão.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => window.print());
  });
}

function renderCartazesImpressao() {
  cartazNormalizarFila();
  cartazImpressaoNormalizarPaginas();
  const panel = $('cartazesPanel');
  const pagina = state.cartazImpressaoPaginas[state.cartazImpressaoPagina];
  const paginasComConteudo = state.cartazImpressaoPaginas.filter(cartazImpressaoTemConteudo);
  panel.innerHTML = `<div class="cartazes-shell cartaz-print-screen">
    <section class="cartazes-toolbar"><div><strong>Impressão A4</strong><span>Escolha o tamanho e clique na plaquinha. O sistema encaixa no próximo espaço compatível.</span></div><div class="cartaz-print-toolbar-actions"><button type="button" id="cartazPrintVoltarFila">← Fila</button><button class="primary" type="button" id="cartazPrintImprimir" ${!paginasComConteudo.length ? 'disabled' : ''}>🖨 Imprimir ${paginasComConteudo.length || ''} folha${paginasComConteudo.length === 1 ? '' : 's'}</button></div></section>
    <section class="cartaz-print-layout">
      <aside class="cartaz-print-sidebar">
        <div class="cartaz-print-size-box"><strong>Tamanho ao clicar</strong><div class="cartaz-print-size-toggle"><button type="button" data-print-size="pequena" class="${state.cartazImpressaoTamanho === 'pequena' ? 'active' : ''}"><b>Pequena</b><span>14 cm · até 4/A4</span></button><button type="button" data-print-size="grande" class="${state.cartazImpressaoTamanho === 'grande' ? 'active' : ''}"><b>Grande</b><span>20 cm · até 2/A4</span></button><button type="button" data-print-size="inteira" class="${state.cartazImpressaoTamanho === 'inteira' ? 'active' : ''}"><b>Folha inteira</b><span>A4 · 1 por folha</span></button></div><small>É possível misturar: duas pequenas em uma coluna e uma grande na outra.</small></div>
        <div class="cartaz-print-source-head"><strong>Fila de plaquinhas</strong><span>${state.cartazFila.length}</span></div>
        <div class="cartaz-print-source-list">${state.cartazFila.length ? state.cartazFila.map((c, i) => `<button type="button" class="cartaz-print-source" data-cartaz-print="${i}"><div class="cartaz-queue-thumb" style="background-image:url('/img/cartazes/${c.modelo}.jpeg')"></div><div><small>${c.modelo === 'oferta' ? 'OFERTA' : 'NORMAL'}</small><strong>${escapeHtml(c.descricao)}</strong><span>${brl(c.preco)}</span></div><b>＋</b></button>`).join('') : '<div class="cartaz-preview-empty">A fila está vazia.</div>'}</div>
      </aside>
      <main class="cartaz-print-workspace">
        <div class="cartaz-print-pagebar"><div><strong>Folha ${state.cartazImpressaoPagina + 1} de ${state.cartazImpressaoPaginas.length}</strong><span>${cartazImpressaoResumoPagina(pagina)}</span></div><div><button type="button" id="cartazPrintAnterior" ${state.cartazImpressaoPagina <= 0 ? 'disabled' : ''}>‹</button><button type="button" id="cartazPrintProxima" ${state.cartazImpressaoPagina >= state.cartazImpressaoPaginas.length - 1 ? 'disabled' : ''}>›</button><button type="button" id="cartazPrintNovaFolha">＋ Nova folha</button></div></div>
        <div class="cartaz-print-sheet-stage">${cartazImpressaoPaginaHtml(pagina, state.cartazImpressaoPagina)}</div>
        <div class="cartaz-print-page-actions"><span>A4 horizontal · impressão em tamanho real / 100%</span><div><button type="button" id="cartazPrintLimparFolha">Limpar folha</button><button type="button" id="cartazPrintExcluirFolha">Excluir folha</button></div></div>
      </main>
    </section>
    <div id="cartazPrintOutput" class="cartaz-print-pages-output">${paginasComConteudo.map((p, i) => cartazImpressaoPaginaHtml(p, i, { remove: false, output: true })).join('')}</div>
  </div>`;

  $('cartazPrintVoltarFila').onclick = () => entrarCartazes('fila');
  $('cartazPrintImprimir').onclick = cartazImprimirA4;
  $('cartazPrintNovaFolha').onclick = cartazImpressaoNovaFolha;
  $('cartazPrintLimparFolha').onclick = cartazImpressaoLimparPagina;
  $('cartazPrintExcluirFolha').onclick = cartazImpressaoExcluirPagina;
  $('cartazPrintAnterior').onclick = () => { if (state.cartazImpressaoPagina > 0) state.cartazImpressaoPagina--; renderCartazesImpressao(); };
  $('cartazPrintProxima').onclick = () => { if (state.cartazImpressaoPagina < state.cartazImpressaoPaginas.length - 1) state.cartazImpressaoPagina++; renderCartazesImpressao(); };
  panel.querySelectorAll('[data-print-size]').forEach(b => b.onclick = () => { state.cartazImpressaoTamanho = ['pequena', 'grande', 'inteira'].includes(b.dataset.printSize) ? b.dataset.printSize : 'pequena'; renderCartazesImpressao(); });
  panel.querySelectorAll('[data-cartaz-print]').forEach(b => b.onclick = () => { const c = state.cartazFila[Number(b.dataset.cartazPrint)]; if (c) cartazImpressaoAdicionar(c); });
  panel.querySelectorAll('.cartaz-print-remove').forEach(b => b.onclick = e => { e.stopPropagation(); cartazImpressaoRemover(Number(b.dataset.pagina), Number(b.dataset.coluna), Number(b.dataset.item)); });
}

window.entrarCartazes = entrarCartazes;

$('loginForm').onsubmit = async (e) => {
  e.preventDefault();
  $('loginMsg').textContent = '';
  try {
    const data = await api('/api/login', { method: 'POST', body: JSON.stringify({ email: $('email').value, senha: $('senha').value }) });
    state.token = data.token;
    localStorage.setItem('mb_token', data.token);
    await init();
  } catch (err) {
    $('loginMsg').textContent = err.message;
  }
};
$('btnSair').onclick = () => { localStorage.removeItem('mb_token'); location.reload(); };
$('btnHome').onclick = abrirHome;
$('cardAtividades').onclick = entrarAtividades;
$('cardOS').onclick = entrarOS;
$('cardAdmin').onclick = entrarAdmin;
$('cardAlmoxarifado').onclick = entrarAlmoxarifado;
$('cardGalpao').onclick = entrarGalpao;
$('cardPedidosGalpao').onclick = window.entrarPedidosGalpao;
$('btnPedidosGalpao')?.addEventListener('click', window.entrarPedidosGalpao);
$('cardRH').onclick = entrarRH;
$('cardRecebimento').onclick = () => window.abrirRecebimento();
$('cardCpd').onclick = () => window.abrirCpd();
$('btnCpd')?.addEventListener('click', () => window.abrirCpd('notas'));
$('btnCpdXml')?.addEventListener('click', () => window.abrirCpd('xml'));
$('btnRecebimentoXml')?.addEventListener('click', () => window.abrirRecebimento('xml'));
$('btnRecebimentoCaminhoes')?.addEventListener('click', () => window.abrirRecebimento('caminhoes'));
$('btnRecebimento')?.addEventListener('click', () => window.abrirRecebimento());
$('cardProdutosGz').onclick = entrarProdutosGz;
$('cardMonitorSemVendas')?.addEventListener('click', () => window.abrirMonitorSemVendas?.());
$('cardCartazes').onclick = () => entrarCartazes('rapido');
$('btnGalpaoDashboard')?.addEventListener('click', () => abrirGalpao('dashboard'));
$('btnGalpaoValidades')?.addEventListener('click', () => abrirGalpao('validades'));
$('btnGalpaoImportar')?.addEventListener('click', () => abrirGalpao('importar'));
$('btnGalpaoAjustes')?.addEventListener('click', () => abrirGalpao('ajustes'));
$('btnRhDashboard')?.addEventListener('click', () => abrirRH('dashboard'));
$('btnRhSolicitacoes')?.addEventListener('click', () => abrirRH('solicitacoes'));
$('btnRhTipos')?.addEventListener('click', () => abrirRH('tipos'));
$('btnRhNovaPublica')?.addEventListener('click', () => window.open('/solicitar-rh.html', '_blank'));
$('btnProdutosGzConsulta')?.addEventListener('click', entrarProdutosGz);
$('btnProdutosGzLote')?.addEventListener('click', entrarProdutosGzLote);
$('btnMonitorSemVendas')?.addEventListener('click', () => window.abrirMonitorSemVendas?.());
$('btnCartazesRapido')?.addEventListener('click', () => entrarCartazes('rapido'));
$('btnCartazesFila')?.addEventListener('click', () => entrarCartazes('fila'));
$('btnCartazesImpressao')?.addEventListener('click', () => entrarCartazes('impressao'));
$('btnAlmoxDashboard')?.addEventListener('click', () => abrirAlmoxarifado('dashboard'));
$('btnAlmoxUsoInterno')?.addEventListener('click', () => abrirAlmoxarifado('uso-interno'));
$('btnDashboard').onclick = abrirDashboard;
$('btnOS').onclick = abrirOS;
$('btnMinhas').onclick = abrirMinhas;
$('btnConfig').onclick = abrirConfig;
$('btnSolicitarOS').onclick = () => window.open('/solicitar-os.html', '_blank');
window.abrirGestaoSetores = async () => { state.configTab = 'setores'; await abrirConfig(); };

$('btnNovoSetor').onclick = () => setorForm();
$('btnCompartilharSetor').onclick = compartilharSetor;
$('btnExcluirSetor').onclick = () => window.excluirSetorAtual();
$('btnNovoGrupo').onclick = () => grupoForm();
$('btnNovaTarefa').onclick = () => tarefaForm({}, state.quadro?.grupos?.[0]?.id);
$('modalClose').onclick = closeModal;
const renderBoardDebounced = debounce(() => scheduleRender(renderBoard), 180);
$('busca').oninput = renderBoardDebounced;
$('filtroStatus').onchange = () => scheduleRender(renderBoard);
$('filtroPeriodo').onchange = () => scheduleRender(renderBoard);
$('btnPdfSetor').onclick = () => window.imprimirSetorPdf();

init();

$('cardOrcamentos')?.addEventListener('click',()=>window.abrirOrcamentos());
$('btnOrcamentos')?.addEventListener('click',()=>window.abrirOrcamentos());

$('cardPitstop')?.addEventListener('click',()=>window.abrirPitstop());
$('btnPitstop')?.addEventListener('click',()=>window.abrirPitstop());

$('cardPontosExtras')?.addEventListener('click',()=>window.abrirPontosExtras());
$('cardPontosSazonais')?.addEventListener('click',()=>window.abrirPontosSazonais());
$('cardConferenciaDiaria')?.addEventListener('click',()=>window.abrirConferenciaDiaria?.());
$('cdMenuAbrir')?.addEventListener('click',()=>window.abrirConferenciaDiaria?.());
document.querySelectorAll('[data-ps-menu]').forEach(b=>b.addEventListener('click',()=>window.navegarPontosSazonais(b.dataset.psMenu)));
document.querySelectorAll('[data-pe-menu]').forEach(button=>{
  button.addEventListener('click',()=>window.navegarPontosExtras(button.dataset.peMenu));
});

$('cardManairaRotas')?.addEventListener('click',()=>window.abrirManairaRotas());
document.querySelectorAll('[data-rotas-tab]').forEach(b=>b.addEventListener('click',()=>window.navegarManairaRotas(b.dataset.rotasTab)));

$('cardEcommerceProd')?.addEventListener('click',()=>window.abrirProdEcommerce());

$('cardScanntech')?.addEventListener('click',()=>window.abrirScanntech());
document.querySelectorAll('[data-st-tab]').forEach(b=>b.addEventListener('click',()=>window.navegarScanntech(b.dataset.stTab)));

$('cardTransferenciasAvaria')?.addEventListener('click',()=>window.abrirTransferenciasAvaria());


// V74.29 — entradas independentes para Online e Financeiro.
$('cardOnlineBoletos')?.addEventListener('click',()=>window.abrirSolicitacoesBoletos?.('online'));
$('cardFinanceiroBoletos')?.addEventListener('click',()=>window.abrirSolicitacoesBoletos?.('financeiro'));
document.querySelectorAll('[data-sb-area]').forEach(b=>b.addEventListener('click',()=>window.abrirSolicitacoesBoletos?.(b.dataset.sbArea)));

// Solicitações digitais: página própria, acessível pelo novo módulo e pelo Almoxarifado.
$('cardSolicitacoesMateriais')?.addEventListener('click',()=>window.open('/solicitacoes-materiais.html','_self'));
$('btnAlmoxSolicitacoes')?.addEventListener('click',()=>window.open('/almoxarifado-solicitacoes.html','_self'));
$('btnSolicitacoesAcessar')?.addEventListener('click',()=>window.open('/solicitacoes-materiais.html','_self'));

$('cardMarketing')?.addEventListener('click',()=>window.abrirMarketing?.());
document.querySelectorAll('[data-mkt-tab]').forEach(b=>b.addEventListener('click',()=>window.navegarMarketing?.(b.dataset.mktTab)));

$('cardConferenciaAbastecimento')?.addEventListener('click',()=>window.abrirConferenciaAbastecimento?.());
document.querySelectorAll('[data-ca-tab]').forEach(b=>b.addEventListener('click',()=>window.navegarConferenciaAbastecimento?.(b.dataset.caTab)));
