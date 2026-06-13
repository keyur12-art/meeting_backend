const router = require('express').Router();
const { authRequired } = require('../middleware/auth');
const ctrl = require('../controllers/meetings.controller');

router.use(authRequired);

router.get('/', ctrl.list);
router.post('/', ctrl.create);
router.get('/today', ctrl.today);
router.get('/:id', ctrl.get);
// Update accepts both PUT and PATCH so mobile/web clients can use either.
router.put('/:id', ctrl.update);
router.patch('/:id', ctrl.update);
router.delete('/:id', ctrl.remove);
router.get('/:id/occurrences', ctrl.occurrences);

module.exports = router;
