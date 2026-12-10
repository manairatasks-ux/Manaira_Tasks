const router = require('express').Router();
const controller = require('./produtos-gz.controller');
const { auth } = require('../../middlewares/auth.middleware');
const { requireModuleAccess } = require('../../middlewares/module-access.middleware');
const syncController = require('./vendas-sync.controller');

router.get('/consulta', auth, requireModuleAccess('consulta_produtos'), controller.consultar);
router.get('/vendas', auth, requireModuleAccess('consulta_produtos'), syncController.historico);
router.get('/sincronizacao', auth, syncController.admin, syncController.status);
router.post('/sincronizacao/executar', auth, syncController.admin, (req,res)=>res.status(410).json({error:'Sincronização antiga substituída pela Ponte GZ (CSV).'}));
router.post('/sincronizacao/parar', auth, syncController.admin, (req,res)=>res.status(410).json({error:'Sincronização antiga desativada.'}));
router.get('/sincronizacao/cadastrados', auth, syncController.admin, syncController.cadastrados);

// Monitor sem vendas: consulta local do PostgreSQL, sem chamadas à API GZ.
router.get('/monitor-sem-vendas', auth, requireModuleAccess('consulta_produtos'), async (req,res) => {
  try { res.json(await require('./monitor-sem-vendas').listar(req.query)); }
  catch(e) { console.error('[monitor-sem-vendas]', e); res.status(500).json({error:'Não foi possível consultar o monitor de vendas.'}); }
});

// Inteligência de vendas calculada localmente, sem acessar a Ponte GZ.
router.get('/monitor-interrupcoes', auth, requireModuleAccess('consulta_produtos'), async (req,res) => {
  try { res.json(await require('./monitor-interrupcoes').listar(req.query)); }
  catch(e) { console.error('[monitor-interrupcoes]',e); res.status(500).json({error:'Não foi possível analisar as interrupções de vendas.'}); }
});
router.get('/monitor-interrupcoes/detalhe', auth, requireModuleAccess('consulta_produtos'), async (req,res) => {
  try { res.json(await require('./monitor-interrupcoes').detalhe(req.query)); }
  catch(e) { res.status(400).json({error:e.message}); }
});

module.exports = router;
