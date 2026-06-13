const router = require('express').Router();
const { authRequired } = require('../middleware/auth');
const ctrl = require('../controllers/followups.controller');

router.use(authRequired);

router.get('/', ctrl.list);            // 1. list
router.post('/', ctrl.create);         // 3. create
router.get('/:id', ctrl.get);          // 2. detail
// Update accepts both PUT (consistent with every other resource) and PATCH.
router.put('/:id', ctrl.update);       // 4. update
router.patch('/:id', ctrl.update);     // 4. update (alias)
router.delete('/:id', ctrl.remove);    // 5. delete
router.post('/:id/logs', ctrl.addLog); // 6. add outcome log

module.exports = router;
