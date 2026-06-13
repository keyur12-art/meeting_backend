const router = require('express').Router();
const asyncHandler = require('express-async-handler');
const Notification = require('../collections/Notification');
const { authRequired } = require('../middleware/auth');
const { ok, fail } = require('../utilities/response');

router.use(authRequired);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const list = await Notification.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .limit(100);
    return ok(res, list);
  })
);

router.post(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const n = await Notification.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id },
      { readAt: new Date() },
      { new: true }
    );
    if (!n) return fail(res, 404, 'Notification not found');
    return ok(res, n);
  })
);

router.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    await Notification.updateMany({ user: req.user._id, readAt: null }, { readAt: new Date() });
    return ok(res, { ok: true });
  })
);

module.exports = router;
