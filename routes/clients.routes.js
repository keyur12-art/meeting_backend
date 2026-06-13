const router = require('express').Router();
const asyncHandler = require('express-async-handler');
const Client = require('../collections/Client');
const Meeting = require('../collections/Meeting');
const FollowUp = require('../collections/FollowUp');
const { authRequired } = require('../middleware/auth');
const { ok, created, fail } = require('../utilities/response');
const { safeSearchRegex } = require('../utilities/regex');

router.use(authRequired);

// Valid client statuses (mirrors the Client model enum). Used to validate
// status on update so bad input can't corrupt the lead/client distinction.
const CLIENT_STATUSES = ['lead', 'client'];

function scopeFilter(req) {
  const f = {};
  if (req.user.organization) f.organization = req.user.organization;
  else f.createdBy = req.user._id;
  return f;
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = scopeFilter(req);
    if (req.query.q) {
      const rx = safeSearchRegex(req.query.q);
      filter.$or = [{ name: rx }, { company: rx }, { email: rx }, { phone: rx }];
    }
    // Status filter:
    //   - default → only converted clients (status='client' OR legacy records
    //     without a status). status:'lead' contacts live under the "Interested"
    //     tab and are NOT shown here.
    //   - 'lead'  → leads only (the Interested tab)
    //   - 'all'   → no status filter (used by internal autofill lookups)
    const statusParam = req.query.status;
    if (statusParam !== 'all') {
      if (statusParam === 'lead') {
        filter.status = 'lead';
      } else {
        const clientCond = { $or: [{ status: 'client' }, { status: { $exists: false } }] };
        if (filter.$or) {
          filter.$and = [{ $or: filter.$or }, clientCond];
          delete filter.$or;
        } else {
          Object.assign(filter, clientCond);
        }
      }
    }
    const list = await Client.find(filter).sort({ name: 1 }).limit(500);
    return ok(res, list);
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { name, company, email, phone, crmRef, notes, customFields, status } = req.body;
    if (!name) return fail(res, 400, 'name required');

    const trimmedName = String(name).trim();
    const trimmedPhone = phone ? String(phone).trim() : '';
    const trimmedEmail = email ? String(email).trim().toLowerCase() : '';
    const incomingStatus = status === 'client' ? 'client' : 'lead';

    // Dedupe by name (case-insensitive) within the user's org/scope.
    // If a client with the same name already exists, return it (and backfill
    // any blank phone/email/company on the existing record).
    if (trimmedName) {
      const scope = scopeFilter(req);
      const safeName = trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const existing = await Client.findOne({
        ...scope,
        name: new RegExp(`^${safeName}$`, 'i'),
      });
      if (existing) {
        const updates = {};
        if (!existing.phone && trimmedPhone) updates.phone = trimmedPhone;
        if (!existing.email && trimmedEmail) updates.email = trimmedEmail;
        if (!existing.company && company) updates.company = company;
        if (!existing.notes && notes) updates.notes = notes;
        // Promote lead → client (never demote)
        if (incomingStatus === 'client' && existing.status !== 'client') {
          updates.status = 'client';
        }
        if (Object.keys(updates).length) {
          Object.assign(existing, updates);
          await existing.save();
        }
        return ok(res, existing);
      }
    }

    const c = await Client.create({
      name: trimmedName,
      company,
      email: trimmedEmail || undefined,
      phone: trimmedPhone || undefined,
      crmRef,
      notes,
      customFields: customFields || {},
      status: incomingStatus,
      organization: req.user.organization,
      createdBy: req.user._id,
    });
    return created(res, c);
  })
);

// Summary counts for the dashboard / clients screen. Declared before '/:id'
// so the literal "stats" path isn't captured as an id.
router.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const scope = scopeFilter(req);
    const [clients, leads, total] = await Promise.all([
      Client.countDocuments({ ...scope, $or: [{ status: 'client' }, { status: { $exists: false } }] }),
      Client.countDocuments({ ...scope, status: 'lead' }),
      Client.countDocuments(scope),
    ]);
    return ok(res, { clients, leads, total });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const c = await Client.findOne({ _id: req.params.id, ...scopeFilter(req) });
    if (!c) return fail(res, 404, 'Client not found');
    return ok(res, c);
  })
);

router.get(
  '/:id/meetings',
  asyncHandler(async (req, res) => {
    const c = await Client.findOne({ _id: req.params.id, ...scopeFilter(req) });
    if (!c) return fail(res, 404, 'Client not found');
    const meetings = await Meeting.find({ client: req.params.id })
      .sort({ startTime: -1 })
      .populate('organizer', 'name email');
    return ok(res, meetings);
  })
);

// Follow-ups linked to this client, newest first.
router.get(
  '/:id/follow-ups',
  asyncHandler(async (req, res) => {
    const c = await Client.findOne({ _id: req.params.id, ...scopeFilter(req) });
    if (!c) return fail(res, 404, 'Client not found');
    const followUps = await FollowUp.find({ client: req.params.id, ...scopeFilter(req) })
      .sort({ scheduledAt: -1, createdAt: -1 });
    return ok(res, followUps);
  })
);

// Promote a lead to a full client. Idempotent — already-client stays client.
router.post(
  '/:id/convert',
  asyncHandler(async (req, res) => {
    const c = await Client.findOneAndUpdate(
      { _id: req.params.id, ...scopeFilter(req) },
      { status: 'client', convertedFromLead: true },
      { new: true }
    );
    if (!c) return fail(res, 404, 'Client not found');
    return ok(res, c);
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const allowed = ['name', 'company', 'email', 'phone', 'crmRef', 'notes', 'customFields', 'status'];
    const update = {};
    for (const k of allowed) if (req.body[k] !== undefined) update[k] = req.body[k];
    // Status must be one of the known values — reject anything else so the
    // lead/client distinction (and the list filters) stay reliable.
    if (update.status !== undefined && !CLIENT_STATUSES.includes(update.status)) {
      return fail(res, 400, `status must be one of: ${CLIENT_STATUSES.join(', ')}`);
    }
    // Promoting an existing lead → client: remember it originated as a lead so
    // the Clients list can flag it.
    if (update.status === 'client') {
      const existing = await Client.findOne({ _id: req.params.id, ...scopeFilter(req) }).select('status');
      if (existing && existing.status === 'lead') update.convertedFromLead = true;
    }
    const c = await Client.findOneAndUpdate(
      { _id: req.params.id, ...scopeFilter(req) },
      update,
      { new: true }
    );
    if (!c) return fail(res, 404, 'Client not found');
    return ok(res, c);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const c = await Client.findOneAndDelete({ _id: req.params.id, ...scopeFilter(req) });
    if (!c) return fail(res, 404, 'Client not found');
    return ok(res, { id: req.params.id });
  })
);

module.exports = router;
