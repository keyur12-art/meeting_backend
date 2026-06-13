const router = require('express').Router();
const asyncHandler = require('express-async-handler');
const Meeting = require('../collections/Meeting');
const ActionItem = require('../collections/ActionItem');
const { authRequired } = require('../middleware/auth');
const { ok } = require('../utilities/response');

router.use(authRequired);

function dayRange(date) {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  const end = new Date(date);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

router.get(
  '/daily',
  asyncHandler(async (req, res) => {
    const { start, end } = dayRange(req.query.date || new Date());
    const filter = {
      startTime: { $gte: start, $lte: end },
      $or: [{ organizer: req.user._id }, { 'attendees.user': req.user._id }],
    };
    const meetings = await Meeting.find(filter)
      .populate('client', 'name company')
      .populate('attendees.user', 'name')
      .sort({ startTime: 1 });

    const summary = {
      total: meetings.length,
      completed: meetings.filter((m) => m.status === 'completed').length,
      cancelled: meetings.filter((m) => m.status === 'cancelled').length,
      rejected: meetings.filter((m) => m.status === 'rejected').length,
      upcoming: meetings.filter((m) => ['scheduled', 'confirmed'].includes(m.status)).length,
    };
    return ok(res, { date: start, summary, meetings });
  })
);

router.get(
  '/weekly',
  asyncHandler(async (req, res) => {
    const base = req.query.start ? new Date(req.query.start) : new Date();
    const start = new Date(base);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - start.getDay());
    const end = new Date(start);
    end.setDate(end.getDate() + 7);

    const filter = {
      startTime: { $gte: start, $lt: end },
      $or: [{ organizer: req.user._id }, { 'attendees.user': req.user._id }],
    };
    const meetings = await Meeting.find(filter).populate('client', 'name company').sort({ startTime: 1 });

    const dayCounts = Array.from({ length: 7 }, (_, i) => ({
      date: new Date(start.getTime() + i * 86400000),
      total: 0,
      completed: 0,
    }));
    for (const m of meetings) {
      const idx = Math.floor((new Date(m.startTime).getTime() - start.getTime()) / 86400000);
      if (idx >= 0 && idx < 7) {
        dayCounts[idx].total += 1;
        if (m.status === 'completed') dayCounts[idx].completed += 1;
      }
    }

    return ok(res, {
      start,
      end,
      summary: {
        total: meetings.length,
        completed: meetings.filter((m) => m.status === 'completed').length,
        completionRate: meetings.length ? meetings.filter((m) => m.status === 'completed').length / meetings.length : 0,
      },
      dayCounts,
      meetings,
    });
  })
);

router.get(
  '/action-items',
  asyncHandler(async (req, res) => {
    const filter = { assignedTo: req.user._id };
    if (req.query.status) filter.status = req.query.status;
    const items = await ActionItem.find(filter)
      .populate('meeting', 'title startTime')
      .sort({ dueDate: 1 });
    return ok(res, items);
  })
);

router.get(
  '/no-shows',
  asyncHandler(async (req, res) => {
    const meetings = await Meeting.find({
      status: { $in: ['rejected', 'cancelled'] },
      $or: [{ organizer: req.user._id }, { 'attendees.user': req.user._id }],
    })
      .populate('attendees.user', 'name email')
      .sort({ startTime: -1 })
      .limit(200);
    return ok(res, meetings);
  })
);

module.exports = router;
