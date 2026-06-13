const asyncHandler = require('express-async-handler');
const { isValidObjectId } = require('mongoose');
const FollowUp = require('../collections/FollowUp');
const Meeting = require('../collections/Meeting');
const Client = require('../collections/Client');
const { ok, created, fail } = require('../utilities/response');

// When a follow-up is marked completed, the meeting it relates to should be
// completed too. We resolve that meeting in order of reliability:
//   1. followUp.meeting (explicit link — best)
//   2. followUp.client (the client's most recent still-open meeting)
//   3. followUp.contactPhone → matching client → their open meeting
//   4. followUp.contactName  → matching client → their open meeting
// Everything is scoped to the caller's org/owner, and already-finished meetings
// (completed/rejected/cancelled) are never touched.
async function completeLinkedMeeting(followUp, req) {
  if (!followUp) return;
  const hasOrg = !!req.user.organization;
  const meetingScope = hasOrg
    ? { organization: req.user.organization }
    : { organizer: req.user._id };
  const clientScope = hasOrg
    ? { organization: req.user.organization }
    : { createdBy: req.user._id };

  const completeMeeting = (filter) =>
    Meeting.findOneAndUpdate(
      { ...filter, ...meetingScope, status: { $nin: ['completed', 'rejected', 'cancelled'] } },
      { status: 'completed', completedAt: new Date() },
      { sort: { startTime: -1 } } // newest open meeting first
    );

  // 1. Explicit meeting link.
  if (followUp.meeting) {
    await completeMeeting({ _id: followUp.meeting });
    return;
  }

  // 2–4. Resolve a client, then complete their most recent open meeting.
  let clientId = followUp.client || null;
  if (!clientId && followUp.contactPhone && followUp.contactPhone.trim()) {
    const c = await Client.findOne({ ...clientScope, phone: followUp.contactPhone.trim() });
    clientId = c?._id || null;
  }
  if (!clientId && followUp.contactName && followUp.contactName.trim()) {
    const safe = followUp.contactName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const c = await Client.findOne({ ...clientScope, name: new RegExp(`^${safe}$`, 'i') });
    clientId = c?._id || null;
  }
  if (clientId) {
    await completeMeeting({ client: clientId });
  }
}

const STATUSES = ['pending', 'completed', 'cancelled'];
const MODES = ['call', 'email', 'sms', 'meeting', 'whatsapp', 'online', 'offline', 'other'];
const LOG_KINDS = [
  'called', 'emailed', 'messaged', 'met', 'voicemail',
  'rescheduled', 'no_response', 'next_meeting', 'create_meeting',
  'converted', 'note',
];

// Limit every query to the caller's org (or their own records when there's no org).
function scopeFilter(req) {
  return req.user.organization
    ? { organization: req.user.organization }
    : { createdBy: req.user._id };
}

// 1. GET /follow-ups — list (optional ?status, ?q, ?from, ?to).
exports.list = asyncHandler(async (req, res) => {
  const { status, q, from, to } = req.query;
  const filter = scopeFilter(req);
  if (status && STATUSES.includes(status)) filter.status = status;
  if (from || to) {
    filter.scheduledAt = {};
    if (from) filter.scheduledAt.$gte = new Date(from);
    if (to) filter.scheduledAt.$lte = new Date(to);
  }
  if (q) {
    const rx = new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ title: rx }, { contactName: rx }, { company: rx }, { contactPhone: rx }];
  }

  const items = await FollowUp.find(filter)
    .populate('client', 'name company phone')
    .populate('lead', 'name company phone')
    .populate('assignedTo', 'name email')
    .sort({ scheduledAt: 1, updatedAt: -1 })
    .limit(500);

  const counts = { pending: 0, completed: 0, cancelled: 0 };
  const all = await FollowUp.find(scopeFilter(req)).select('status');
  for (const f of all) if (counts[f.status] !== undefined) counts[f.status] += 1;

  return ok(res, { items, counts });
});

// 2. GET /follow-ups/:id — single detail.
exports.get = asyncHandler(async (req, res) => {
  const item = await FollowUp.findOne({ _id: req.params.id, ...scopeFilter(req) })
    .populate('client', 'name company phone')
    .populate('lead', 'name company phone')
    .populate('meeting', 'title startTime status')
    .populate('assignedTo', 'name email')
    .populate('logs.createdBy', 'name email');
  if (!item) return fail(res, 404, 'Follow-up not found');
  return ok(res, item);
});

// 3. POST /follow-ups — create.
exports.create = asyncHandler(async (req, res) => {
  const {
    title, client, lead, meeting, contactName, contactPhone, company,
    scheduledAt, mode, notes, status, assignedTo,
  } = req.body;

  if (!title && !contactName && !client && !lead) {
    return fail(res, 400, 'Provide at least a title or a contact/client/lead');
  }

  const item = await FollowUp.create({
    title,
    client: isValidObjectId(client) ? client : undefined,
    lead: isValidObjectId(lead) ? lead : undefined,
    meeting: isValidObjectId(meeting) ? meeting : undefined,
    contactName,
    contactPhone,
    company,
    scheduledAt: scheduledAt ? new Date(scheduledAt) : undefined,
    mode: MODES.includes(mode) ? mode : undefined,
    notes,
    status: STATUSES.includes(status) ? status : undefined,
    assignedTo: isValidObjectId(assignedTo) ? assignedTo : undefined,
    organization: req.user.organization,
    createdBy: req.user._id,
  });

  return created(res, item);
});

// 4. PATCH /follow-ups/:id — update fields (date / mode / notes / status / completedAt …).
exports.update = asyncHandler(async (req, res) => {
  const allowed = [
    'title', 'contactName', 'contactPhone', 'company',
    'scheduledAt', 'mode', 'notes', 'status', 'completedAt', 'assignedTo',
  ];
  const update = {};
  for (const k of allowed) if (req.body[k] !== undefined) update[k] = req.body[k];

  // Sanitise constrained / ObjectId fields so bad input can't 500.
  if (update.mode !== undefined && !MODES.includes(update.mode)) delete update.mode;
  if (update.status !== undefined && !STATUSES.includes(update.status)) delete update.status;
  if (update.assignedTo !== undefined && !isValidObjectId(update.assignedTo)) delete update.assignedTo;
  if (update.scheduledAt) update.scheduledAt = new Date(update.scheduledAt);

  // Auto-stamp completedAt when moving to completed (unless caller set it).
  if (update.status === 'completed' && update.completedAt === undefined) {
    update.completedAt = new Date();
  }

  const item = await FollowUp.findOneAndUpdate(
    { _id: req.params.id, ...scopeFilter(req) },
    update,
    { new: true }
  );
  if (!item) return fail(res, 404, 'Follow-up not found');
  // Marking the follow-up completed completes its linked meeting too.
  if (update.status === 'completed') await completeLinkedMeeting(item, req);
  return ok(res, item);
});

// 5. DELETE /follow-ups/:id — delete.
exports.remove = asyncHandler(async (req, res) => {
  const item = await FollowUp.findOneAndDelete({ _id: req.params.id, ...scopeFilter(req) });
  if (!item) return fail(res, 404, 'Follow-up not found');
  return ok(res, { id: req.params.id, deleted: true });
});

// 6. POST /follow-ups/:id/logs — add an outcome log entry.
exports.addLog = asyncHandler(async (req, res) => {
  const { kind, text, at } = req.body;
  if (!LOG_KINDS.includes(kind)) {
    return fail(res, 400, `kind must be one of: ${LOG_KINDS.join(', ')}`);
  }
  const item = await FollowUp.findOne({ _id: req.params.id, ...scopeFilter(req) });
  if (!item) return fail(res, 404, 'Follow-up not found');

  item.logs.push({ kind, text, at: at ? new Date(at) : new Date(), createdBy: req.user._id });

  // Convenience: certain outcomes move the follow-up's status.
  if (kind === 'converted') { item.status = 'completed'; if (!item.completedAt) item.completedAt = new Date(); }
  if (kind === 'no_response' && item.status === 'pending') { /* stays pending */ }

  await item.save();
  // A 'converted' log completes the follow-up — complete its linked meeting too.
  if (item.status === 'completed') await completeLinkedMeeting(item, req);
  return ok(res, item);
});
