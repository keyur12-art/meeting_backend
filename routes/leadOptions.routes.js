const router = require('express').Router();
const asyncHandler = require('express-async-handler');
const LeadOption = require('../collections/LeadOption');
const { authRequired } = require('../middleware/auth');
const { ok, created, fail } = require('../utilities/response');

router.use(authRequired);

function scopeFilter(req) {
  const filter = {};
  if (req.user.organization) filter.organization = req.user.organization;
  else filter.createdBy = req.user._id;
  return filter;
}

// Fixed defaults that the API always provides. Users can add more via POST.
const DEFAULT_OPTIONS = {
  priority: ['Low', 'Medium', 'High'],
  source: ['Social', 'WhatsApp', 'Walk-in', 'Email', 'Exhibition', 'Referral', 'Other'],
};
// Logical (not alphabetical) order for priority so Low → Medium → High.
const PRIORITY_RANK = { low: 0, medium: 1, high: 2 };

// Make sure the fixed defaults exist for this scope, seeding any that are missing.
async function ensureDefaults(req) {
  const scope = scopeFilter(req);
  const existing = await LeadOption.find(scope).select('type value');
  const have = { source: new Set(), priority: new Set() };
  for (const o of existing) have[o.type]?.add(String(o.value).trim().toLowerCase());

  const toInsert = [];
  for (const type of ['priority', 'source']) {
    for (const value of DEFAULT_OPTIONS[type]) {
      if (!have[type].has(value.toLowerCase())) {
        toInsert.push({ type, value, organization: req.user.organization, createdBy: req.user._id });
      }
    }
  }
  if (toInsert.length) {
    try { await LeadOption.insertMany(toInsert, { ordered: false }); }
    catch (_) { /* ignore duplicate races */ }
  }
}

// Priority in logical order (Low → Medium → High), everything else A–Z.
function sortOptions(list) {
  list.sort((a, b) => {
    if (a.type !== b.type) return a.type < b.type ? -1 : 1;
    if (a.type === 'priority') {
      const ra = PRIORITY_RANK[String(a.value).toLowerCase()] ?? 99;
      const rb = PRIORITY_RANK[String(b.value).toLowerCase()] ?? 99;
      if (ra !== rb) return ra - rb;
    }
    return String(a.value).localeCompare(String(b.value));
  });
  return list;
}

// Create a new option (or return the existing one) — used by every POST route.
async function upsertOption(req, type, value) {
  const trimmed = String(value).trim();
  const scope = scopeFilter(req);
  const existing = await LeadOption.findOne({
    ...scope, type,
    value: new RegExp(`^${trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
  });
  if (existing) return { opt: existing, existed: true };
  try {
    const opt = await LeadOption.create({
      type, value: trimmed,
      organization: req.user.organization,
      createdBy: req.user._id,
    });
    return { opt, existed: false };
  } catch (e) {
    if (e && e.code === 11000) {
      const dup = await LeadOption.findOne({ ...scope, type, value: trimmed });
      if (dup) return { opt: dup, existed: true };
    }
    throw e;
  }
}

// List options of one type (with defaults ensured + sorted).
async function listByType(req, type) {
  await ensureDefaults(req);
  const list = await LeadOption.find({ ...scopeFilter(req), type });
  return sortOptions(list);
}

// ─── Source ───────────────────────────────────────────────────────
router.get('/source', asyncHandler(async (req, res) => {
  return ok(res, await listByType(req, 'source'));
}));
router.post('/source', asyncHandler(async (req, res) => {
  const { value } = req.body;
  if (!value || !String(value).trim()) return fail(res, 400, 'value is required');
  const { opt, existed } = await upsertOption(req, 'source', value);
  return existed ? ok(res, opt) : created(res, opt);
}));

// ─── Priority ─────────────────────────────────────────────────────
router.get('/priority', asyncHandler(async (req, res) => {
  return ok(res, await listByType(req, 'priority'));
}));
router.post('/priority', asyncHandler(async (req, res) => {
  const { value } = req.body;
  if (!value || !String(value).trim()) return fail(res, 400, 'value is required');
  const { opt, existed } = await upsertOption(req, 'priority', value);
  return existed ? ok(res, opt) : created(res, opt);
}));

// ─── Generic (both types) — kept for the existing UI ──────────────
router.get('/', asyncHandler(async (req, res) => {
  await ensureDefaults(req);
  const filter = scopeFilter(req);
  if (req.query.type) filter.type = req.query.type;
  const list = await LeadOption.find(filter);
  return ok(res, sortOptions(list));
}));

router.post('/', asyncHandler(async (req, res) => {
  const { type, value } = req.body;
  if (!type || !['source', 'priority'].includes(type))
    return fail(res, 400, 'type must be "source" or "priority"');
  if (!value || !String(value).trim()) return fail(res, 400, 'value is required');
  const { opt, existed } = await upsertOption(req, type, value);
  return existed ? ok(res, opt) : created(res, opt);
}));

// Rename / delete are scoped per type, so source and priority each have their
// own endpoints (no shared /:id route).
function renameHandler(type) {
  return asyncHandler(async (req, res) => {
    const { value } = req.body;
    if (!value || !String(value).trim()) return fail(res, 400, 'value is required');
    const opt = await LeadOption.findOneAndUpdate(
      { _id: req.params.id, type, ...scopeFilter(req) },
      { value: String(value).trim() },
      { new: true }
    );
    if (!opt) return fail(res, 404, 'Option not found');
    return ok(res, opt);
  });
}
function deleteHandler(type) {
  return asyncHandler(async (req, res) => {
    const opt = await LeadOption.findOneAndDelete({ _id: req.params.id, type, ...scopeFilter(req) });
    if (!opt) return fail(res, 404, 'Option not found');
    return ok(res, { id: req.params.id });
  });
}

router.put('/source/:id', renameHandler('source'));
router.delete('/source/:id', deleteHandler('source'));
router.put('/priority/:id', renameHandler('priority'));
router.delete('/priority/:id', deleteHandler('priority'));

module.exports = router;
