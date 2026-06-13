const router = require('express').Router();
const asyncHandler = require('express-async-handler');
const Plan = require('../collections/Plan');
const { authRequired, requireRole } = require('../middleware/auth');
const { ok, created, fail } = require('../utilities/response');

// Public plans - no auth required
router.get('/public', asyncHandler(async (req, res) => {
  const list = await Plan.find({ isActive: true }).sort({ price: 1 });
  return ok(res, list);
}));

router.use(authRequired);

router.get('/', asyncHandler(async (req, res) => {
  const list = await Plan.find({}).sort({ createdAt: -1 });
  return ok(res, list);
}));

router.post('/', requireRole('admin'), asyncHandler(async (req, res) => {
  const { name, description, price, currency, duration, durationDays, features, isActive, paymentSettings } = req.body;
  if (!name || price === undefined) return fail(res, 400, 'name and price required');
  const p = await Plan.create({
    name, description, price, currency, duration, durationDays,
    features: features || [],
    isActive: isActive !== undefined ? isActive : true,
    paymentSettings: paymentSettings || {},
    organization: req.user.organization,
    createdBy: req.user._id,
  });
  return created(res, p);
}));

router.put('/:id', requireRole('admin'), asyncHandler(async (req, res) => {
  const allowed = ['name', 'description', 'price', 'currency', 'duration', 'durationDays', 'features', 'isActive', 'paymentSettings'];
  const update = {};
  for (const k of allowed) if (req.body[k] !== undefined) update[k] = req.body[k];
  const p = await Plan.findByIdAndUpdate(req.params.id, update, { new: true });
  if (!p) return fail(res, 404, 'Plan not found');
  return ok(res, p);
}));

router.delete('/:id', requireRole('admin'), asyncHandler(async (req, res) => {
  const deleted = await Plan.findByIdAndDelete(req.params.id);
  if (!deleted) return fail(res, 404, 'Plan not found');
  return ok(res, { id: req.params.id });
}));

module.exports = router;
