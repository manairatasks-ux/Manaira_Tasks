const path=require('path');
const express=require('express');
const cors=require('cors');
const {query}=require('./config/database');
const authRoutes=require('./modules/auth/auth.routes');
const usuarioRoutes=require('./modules/usuarios/usuario.routes');
const atividadesRoutes=require('./modules/atividades/atividades.routes');
const osRoutes=require('./modules/os/os.routes');
const moduloRoutes=require('./modules/modulos/modulo.routes');
const almoxarifadoRoutes=require('./modules/almoxarifado/almoxarifado.routes');
const solicitacoesMateriaisRoutes=require('./modules/solicitacoes-materiais/routes');
const galpaoRoutes=require('./modules/galpao/galpao.routes');
const pedidosGalpaoRoutes=require('./modules/pedidos-galpao/pedidos-galpao.routes');
const recebimentoRoutes=require('./modules/recebimento/recebimento.routes');
const orcamentosRoutes=require('./modules/orcamentos/orcamentos.routes');
const pitstopRoutes=require('./modules/pitstop/pitstop.routes');
const pontosExtrasRoutes=require('./modules/pontos-extras/pontos-extras.routes');
const manairaRotasRoutes=require('./modules/manaira-rotas/manaira-rotas.routes');
const ecommerceProdRoutes=require('./modules/ecommerce-produtividade/routes');
const rhRoutes=require('./modules/rh/rh.routes');
const produtosGzRoutes=require('./modules/produtos-gz/produtos-gz.routes');
const cartazesRoutes=require('./modules/cartazes/cartazes.routes');
const scanntechRoutes = require('./modules/scanntech/routes');
const transferenciasAvariaRoutes=require('./modules/transferencias-avaria/routes');
const solicitacoesBoletosRoutes=require('./modules/solicitacoes-boletos/routes');
const mobileRoutes =
  require('./modules/mobile/mobile.routes');

const app=express();
app.use(cors());
// Apenas o webhook da Ponte recebe corpo bruto: HMAC precisa dos bytes originais.
// Integração da Ponte GZ: assinatura HMAC sobre bytes exatos.
app.use('/api/integracoes/vendas-diarias',express.raw({type:'application/json',limit:'12mb'}),require('./modules/produtos-gz/vendas-diarias-ponte.routes'));
app.post('/api/recebimento/xml-sync',express.raw({type:'application/json',limit:'5mb'}),require('./modules/recebimento/xml-sync.routes').receberSync);
app.post('/api/recebimento/xml-sync/inventario',express.raw({type:'application/json',limit:'5mb'}),require('./modules/recebimento/xml-sync.routes').receberInventario);
app.post('/api/recebimento/xml-sync/parcial',express.raw({type:'application/json',limit:'128kb'}),require('./modules/recebimento/xml-sync.routes').receberParcial);
app.post('/api/recebimento/xml-sync/ocorrencias',express.raw({type:'application/json',limit:'256kb'}),require('./modules/recebimento/xml-sync.routes').receberOcorrencias);
app.use(express.json());
app.use(express.urlencoded({extended:true}));
app.use(express.static(path.join(__dirname,'..','public')));
// URL curta e permanente para a televisão do e-commerce (somente leitura).
app.get('/tv',(req,res)=>res.sendFile(path.join(__dirname,'..','public','produtividade-tv.html')));
app.use('/uploads',express.static(path.join(__dirname,'..','uploads')));

app.get('/api/health',async(req,res)=>{try{await query('SELECT 1');res.json({ok:true,database:'connected'});}catch(err){res.status(500).json({ok:false,error:err.message});}});
app.use('/api',authRoutes);
app.use('/api',moduloRoutes);
app.use('/api/usuarios',usuarioRoutes);
app.use('/api/almoxarifado',almoxarifadoRoutes);
app.use('/api/almoxarifado/uso-interno',require('./modules/uso-interno/routes')); 
app.use('/api/solicitacoes-materiais',solicitacoesMateriaisRoutes);
app.use('/api/galpao',galpaoRoutes);
app.use('/api/manaira-ia',require('./modules/manaira-ia/routes'));
app.use('/api/pedidos-galpao',pedidosGalpaoRoutes);
app.use('/api/recebimento',require('./modules/recebimento/xml-sync.routes').router);
app.use('/api/recebimento',recebimentoRoutes);
app.use('/api/orcamentos',orcamentosRoutes);
app.use('/api/pitstop',pitstopRoutes);
app.use('/api/pontos-extras',pontosExtrasRoutes);
app.use('/api/pontos-sazonais',require('./modules/pontos-sazonais/routes'));
app.use('/api/conferencia-diaria',require('./modules/conferencia-diaria/routes'));
app.use('/api/conferencia-abastecimento',require('./modules/conferencia-abastecimento/routes'));
app.use('/api/manaira-rotas',manairaRotasRoutes);
app.use('/api/ecommerce-produtividade',ecommerceProdRoutes);
app.use('/api/rh',rhRoutes);
app.use('/api/produtos-gz',produtosGzRoutes);
// V74.84: API externa de vendas/estoque (somente leitura, sem autenticação).
app.use('/api/integracoes/consulta',require('./modules/produtos-gz/api-consulta-externa.routes'));
app.use('/api/admin/vendas-importacao',require('./modules/produtos-gz/vendas-importacao.routes'));
app.use('/api/admin/estoque-importacao',require('./modules/produtos-gz/estoque-importacao.routes'));
app.use('/api/cartazes',cartazesRoutes);
app.use('/api/scanntech',scanntechRoutes);
app.use('/api/transferencias-avaria',transferenciasAvariaRoutes);
app.use('/api/mobile', mobileRoutes);
app.use('/api/solicitacoes-boletos',solicitacoesBoletosRoutes);
app.use('/',atividadesRoutes);
app.use('/',osRoutes);
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'..','public','index.html')));
module.exports=app;
