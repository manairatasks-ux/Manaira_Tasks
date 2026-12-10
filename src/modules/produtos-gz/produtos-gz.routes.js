const router = require('express').Router();
const controller = require('./produtos-gz.controller');
const { auth } = require('../../middlewares/auth.middleware');
const { requireModuleAccess } = require('../../middlewares/module-access.middleware');
const syncController = require('./vendas-sync.controller');

router.get('/consulta', auth, requireModuleAccess('consulta_produtos'), controller.consultar);
router.get('/vendas', auth, requireModuleAccess('consulta_produtos'), syncController.principal, syncController.historico);
router.get('/sincronizacao', auth, syncController.admin, syncController.status);
router.post('/sincronizacao/executar', auth, syncController.admin, (req,res)=>res.status(410).json({error:'Sincronização antiga substituída pela Ponte GZ (CSV).'}));
router.post('/sincronizacao/parar', auth, syncController.admin, (req,res)=>res.status(410).json({error:'Sincronização antiga desativada.'}));
router.get('/sincronizacao/cadastrados', auth, syncController.admin, syncController.cadastrados);

module.exports = router;
