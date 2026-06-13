const router = require('express').Router();
const asyncHandler = require('express-async-handler');
const Reminder = require('../collections/Reminder');
const { authRequired } = require('../middleware/auth');
const { ok, created, fail } = require('../utilities/response');

router.use(authRequired);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = { user: req.user._id };
    if (req.query.status) filter.status = req.query.status;
    const list = await Reminder.find(filter)
      .populate('meeting', 'title startTime')
      .sort({ scheduledAt: 1 })
      .limit(200);
    return ok(res, list);
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { meeting, channel, scheduledAt, message } = req.body;
    if (!meeting || !scheduledAt) return fail(res, 400, 'meeting and scheduledAt required');
    const r = await Reminder.create({
      meeting,
      user: req.user._id,
      channel: channel || 'in_app',
      scheduledAt,
      message,
    });
    return created(res, r);
  })
);

router.post(
  '/:id/snooze',
  asyncHandler(async (req, res) => {
    const { minutes } = req.body;
    const r = await Reminder.findOne({ _id: req.params.id, user: req.user._id });
    if (!r) return fail(res, 404, 'Reminder not found');
    r.scheduledAt = new Date(Date.now() + (Number(minutes) || 10) * 60 * 1000);
    r.status = 'pending';
    r.sentAt = null;
    await r.save();
    return ok(res, r);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const r = await Reminder.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id },
      { status: 'cancelled' }
    );
    if (!r) return fail(res, 404, 'Reminder not found');
    return ok(res, { id: req.params.id });
  })
);

module.exports = router;
