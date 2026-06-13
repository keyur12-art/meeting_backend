const router = require('express').Router();
const asyncHandler = require('express-async-handler');
const bcrypt = require('bcryptjs');
const { isValidObjectId } = require('mongoose');

const User = require('../collections/User');
const Meeting = require('../collections/Meeting');
const Reminder = require('../collections/Reminder');
const Client = require('../collections/Client');
const Organization = require('../collections/Organization');
const Plan = require('../collections/Plan');
const { authRequired, requireRole } = require('../middleware/auth');
const { ok, created, fail } = require('../utilities/response');
const { safeSearchRegex } = require('../utilities/regex');
const { queuePlan } = require('../utilities/subscription');

router.use(authRequired, requireRole('admin'));

router.get(
  '/stats',
  asyncHandler(async (req, res) => {
    // Platform-wide stats — the admin panel lists ALL users (see GET /users),
    // so the dashboard counts must be global too, not scoped to the admin's org.
    const [totalUsers, totalMeetings, completedMeetings, cancelledMeetings, totalClients, interested, pendingReminders] = await Promise.all([
      User.countDocuments({}),
      Meeting.countDocuments({}),
      Meeting.countDocuments({ status: 'completed' }),
      Meeting.countDocuments({ status: 'cancelled' }),
      Client.countDocuments({}),
      // "Interested" = registered users who signed up but haven't paid yet
      // (still on trial, expired, or no subscription) — i.e. interested
      // prospects. Paid/active users (and admins, who are forced active) are
      // excluded.
      User.countDocuments({ subscriptionStatus: { $ne: 'active' } }),
      Reminder.countDocuments({ status: 'pending' }),
    ]);

    const recent = await Meeting.find({})
      .populate('organizer', 'name email')
      .sort({ createdAt: -1 })
      .limit(10);

    const usersByRole = await User.aggregate([
      { $group: { _id: '$role', count: { $sum: 1 } } },
    ]);

    return ok(res, {
      counts: { totalUsers, totalMeetings, completedMeetings, cancelledMeetings, totalClients, interested, pendingReminders },
      usersByRole,
      recentMeetings: recent,
    });
  })
);

router.get(
  '/users',
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.q) {
      const rx = safeSearchRegex(req.query.q);
      filter.$or = [{ name: rx }, { email: rx }];
    }
    const users = await User.find(filter).select('-passwordHash').sort({ name: 1 });
    return ok(res, users);
  })
);

router.post(
  '/users',
  asyncHandler(async (req, res) => {
    const { name, email, password, phone, role } = req.body;
    if (!name || !email || !password) return fail(res, 400, 'name, email, password required');
    const exists = await User.findOne({ email: email.toLowerCase() });
    if (exists) return fail(res, 409, 'Email already in use');
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({
      name,
      email: email.toLowerCase(),
      passwordHash,
      phone,
      role: ['admin', 'user'].includes(role) ? role : 'user',
      organization: req.user.organization,
    });
    const safe = user.toObject();
    delete safe.passwordHash;
    return created(res, safe);
  })
);

router.put(
  '/users/:id',
  asyncHandler(async (req, res) => {
    const allowed = ['name', 'phone', 'role'];
    const update = {};
    for (const k of allowed) if (req.body[k] !== undefined) update[k] = req.body[k];
    if (update.role && !['admin', 'user'].includes(update.role)) {
      return fail(res, 400, 'Invalid role');
    }
    const user = await User.findOneAndUpdate(
      { _id: req.params.id, ...(req.user.organization ? { organization: req.user.organization } : {}) },
      update,
      { new: true }
    ).select('-passwordHash');
    if (!user) return fail(res, 404, 'User not found');
    return ok(res, user);
  })
);

router.post(
  '/users/:id/reset-password',
  asyncHandler(async (req, res) => {
    const { password } = req.body;
    if (!password || password.length < 6) return fail(res, 400, 'Password must be at least 6 chars');
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.findOneAndUpdate(
      { _id: req.params.id, ...(req.user.organization ? { organization: req.user.organization } : {}) },
      { passwordHash },
      { new: true }
    ).select('-passwordHash');
    if (!user) return fail(res, 404, 'User not found');
    return ok(res, { id: user._id });
  })
);

router.post(
  '/users/:id/activate-subscription',
  asyncHandler(async (req, res) => {
    const { planId, durationDays } = req.body;
    if (planId && !isValidObjectId(planId)) return fail(res, 400, 'Invalid planId');
    const user = await User.findById(req.params.id);
    if (!user) return fail(res, 404, 'User not found');
    // Queue the plan onto the schedule so GET /auth/me (which recomputes the
    // subscription from planSchedule) keeps the activation instead of reverting it.
    const plan = planId ? await Plan.findById(planId) : null;
    queuePlan(user, plan || planId, durationDays);
    await user.save();
    const safe = user.toObject();
    delete safe.passwordHash;
    return ok(res, safe);
  })
);

router.delete(
  '/users/:id',
  asyncHandler(async (req, res) => {
    if (req.params.id === req.user._id.toString()) return fail(res, 400, 'Cannot delete yourself');
    await User.deleteOne({ _id: req.params.id });
    return ok(res, { id: req.params.id });
  })
);

router.get(
  '/organization',
  asyncHandler(async (req, res) => {
    if (!req.user.organization) return ok(res, null);
    const org = await Organization.findById(req.user.organization);
    return ok(res, org);
  })
);

router.put(
  '/organization',
  asyncHandler(async (req, res) => {
    if (!req.user.organization) return fail(res, 400, 'No organization');
    const allowed = ['name', 'plan', 'settings'];
    const update = {};
    for (const k of allowed) if (req.body[k] !== undefined) update[k] = req.body[k];
    const org = await Organization.findByIdAndUpdate(req.user.organization, update, { new: true });
    return ok(res, org);
  })
);

router.get(
  '/meetings',
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    const meetings = await Meeting.find(filter)
      .populate('organizer', 'name email')
      .populate('client', 'name company')
      .sort({ startTime: -1 })
      .limit(500);
    return ok(res, meetings);
  })
);

router.delete(
  '/meetings/:id',
  asyncHandler(async (req, res) => {
    await Meeting.findByIdAndDelete(req.params.id);
    return ok(res, { id: req.params.id });
  })
);

module.exports = router;
