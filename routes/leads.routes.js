const router = require('express').Router();
const asyncHandler = require('express-async-handler');
const { isValidObjectId } = require('mongoose');
const Lead = require('../collections/Lead');
const Meeting = require('../collections/Meeting');
const Client = require('../collections/Client');
const { authRequired } = require('../middleware/auth');
const { ok, created, fail } = require('../utilities/response');
const { safeSearchRegex } = require('../utilities/regex');

const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost', 'completed'];
// Must stay in sync with the Lead model callOutcome / lastCallOutcome enum.
const CALL_OUTCOMES = ['answered', 'no_answer', 'busy', 'callback', 'wrong_number'];
// Single activity endpoint kinds — every lead interaction goes through one POST.
const ACTIVITY_KINDS = ['call', 'email', 'meeting', 'note', 'follow_up', 'convert', 'not_interested'];

// Format a UTC date as a readable India (IST = UTC+5:30) string, e.g.
// "02 Jun 2026, 11:42 AM". Returns null for empty input.
function toIST(date) {
  if (!date) return null;
  const d = new Date(date);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  });
}
// Must stay in sync with the Lead model `statusTags` enum and the frontend `StatusTag` type.
const STATUS_TAGS = ['pending', 'confirmed', 'cancelled', 'contacted', 'not_answered', 'call_back', 'interested', 'success', 'lost'];

// Build activity logs in a clean { kind, text, at, createdBy, _id } shape.
// `kind` comes from the "[xxx] text" prefix in the note (call/email/note/
// next_meeting/…), else the call outcome, else 'note'. `text` is the rest.
function buildLogs(followUps) {
  return (followUps || []).map((f) => {
    const o = typeof f.toObject === 'function' ? f.toObject() : f;
    const raw = (o.note || '').trim();
    const m = raw.match(/^\[([^\]]+)\]\s*(.*)$/);
    // Prefix "[kind] text" wins; otherwise a scheduled entry is a follow-up,
    // then fall back to the call outcome, then a plain note.
    const kind = m ? m[1] : (o.scheduledAt ? 'follow_up' : (o.callOutcome || 'note'));
    return {
      kind,
      text: m ? m[2] : raw,
      at: o.doneAt || o.scheduledAt || o.createdAt,
      createdBy: o.createdBy,
      _id: o._id,
    };
  }).sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

router.use(authRequired);

function scopeFilter(req) {
  const filter = {};
  if (req.user.organization) filter.organization = req.user.organization;
  else filter.createdBy = req.user._id;
  return filter;
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = scopeFilter(req);
    if (req.query.status) filter.status = req.query.status;
    if (req.query.callOutcome) filter.lastCallOutcome = req.query.callOutcome;
    if (req.query.statusTag) filter.statusTags = req.query.statusTag;
    if (req.query.assignedTo) filter.assignedTo = req.query.assignedTo;
    if (req.query.q) {
      const rx = safeSearchRegex(req.query.q);
      filter.$or = [
        { name: rx },
        { company: rx },
        { email: rx },
        { phone: rx },
      ];
    }

    const now = new Date();
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);

    if (req.query.followUp === 'overdue') {
      filter.nextFollowUpAt = { $lt: now };
      filter.status = filter.status || { $nin: ['won', 'lost', 'completed'] };
    } else if (req.query.followUp === 'today') {
      filter.nextFollowUpAt = { $gte: now, $lte: endOfToday };
    } else if (req.query.followUp === 'upcoming') {
      filter.nextFollowUpAt = { $gt: endOfToday };
    } else if (req.query.followUp === 'due') {
      filter.nextFollowUpAt = { $lte: endOfToday };
      filter.status = filter.status || { $nin: ['won', 'lost', 'completed'] };
    }

    const list = await Lead.find(filter)
      .sort({ nextFollowUpAt: 1, updatedAt: -1 })
      .populate('assignedTo', 'name email')
      .limit(500);
    // The list view never renders the follow-up log array — strip it to keep
    // the payload lean. The full log is still available on GET /leads/:id.
    const cleaned = list.map((l) => {
      const o = l.toObject();
      delete o.followUps;
      return o;
    });
    return ok(res, cleaned);
  })
);

router.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const filter = scopeFilter(req);
    const now = new Date();
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);

    const [total, byStatus, overdue, today, upcoming] = await Promise.all([
      Lead.countDocuments(filter),
      Lead.aggregate([
        { $match: filter },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Lead.countDocuments({ ...filter, nextFollowUpAt: { $lt: now }, status: { $nin: ['won', 'lost', 'completed'] } }),
      Lead.countDocuments({ ...filter, nextFollowUpAt: { $gte: now, $lte: endOfToday } }),
      Lead.countDocuments({ ...filter, nextFollowUpAt: { $gt: endOfToday } }),
    ]);

    const statusMap = byStatus.reduce((acc, s) => ({ ...acc, [s._id]: s.count }), {});
    return ok(res, { total, byStatus: statusMap, overdue, today, upcoming });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { name, company, email, phone, source, priority, notes, assignedTo } = req.body;
    if (!name) return fail(res, 400, 'name required');
    // Proper flow: a new lead always starts as 'new' (model default). status,
    // value and nextFollowUpAt are NOT set at creation — they're managed later
    // via the update + "mark called" flows. So we neither accept nor return them.
    const lead = await Lead.create({
      name,
      company,
      email,
      phone,
      source,
      priority,
      notes,
      // Only set assignedTo when it's a real user id.
      assignedTo: isValidObjectId(assignedTo) ? assignedTo : undefined,
      organization: req.user.organization,
      createdBy: req.user._id,
    });
    // Trim default/empty fields from the create response only — the GET
    // list/detail responses keep these so the leads screen still works.
    const obj = lead.toObject();
    delete obj.status;
    delete obj.value;
    delete obj.statusTags;
    delete obj.followUps;
    delete obj.nextFollowUpAt;
    return created(res, obj);
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const lead = await Lead.findOne({ _id: req.params.id, ...scopeFilter(req) })
      .populate('assignedTo', 'name email');
    if (!lead) return fail(res, 404, 'Lead not found');
    // Return the lead plus a parsed `logs` array (followUps stays for the web UI).
    const obj = lead.toObject();
    obj.logs = buildLogs(lead.followUps);
    return ok(res, obj);
  })
);

// Full lead detail in one call: the lead (with its follow-up logs), plus the
// meetings related to it — linked either via sourceLead or via a client whose
// phone matches the lead's phone.
router.get(
  '/:id/details',
  asyncHandler(async (req, res) => {
    const lead = await Lead.findOne({ _id: req.params.id, ...scopeFilter(req) })
      .populate('assignedTo', 'name email');
    if (!lead) return fail(res, 404, 'Lead not found');

    // Meetings are scoped by organization, or by organizer when there's no org.
    const meetingScope = req.user.organization
      ? { organization: req.user.organization }
      : { organizer: req.user._id };

    const or = [{ sourceLead: lead._id }];
    const phone = (lead.phone || '').replace(/\D/g, '');
    if (phone) {
      const clients = await Client.find({ ...scopeFilter(req), phone: new RegExp(phone, 'i') }).select('_id');
      if (clients.length) or.push({ client: { $in: clients.map((c) => c._id) } });
    }

    const meetings = await Meeting.find({ ...meetingScope, $or: or })
      .sort({ startTime: -1 })
      .populate('client', 'name company phone')
      .populate('location', 'name address');

    // Activity logs in the clean { kind, text, at, createdBy, _id } shape.
    const logs = buildLogs(lead.followUps);

    // Strip the raw followUps array off the lead object — logs replaces it.
    const leadObj = lead.toObject();
    delete leadObj.followUps;

    return ok(res, {
      lead: leadObj,
      logs,
      meetings,
    });
  })
);

// ─── Single activity endpoint ────────────────────────────────────────────────
// One POST for every lead interaction. `kind` decides the behaviour:
//   call / email / meeting → logs a completed contact (moves new → contacted)
//   note                   → logs a free note
//   follow_up              → schedules the next follow-up (sets nextFollowUpAt)
//   convert                → marks the lead 'won'
//   not_interested         → marks the lead 'lost'
router.post(
  '/:id/activity',
  asyncHandler(async (req, res) => {
    const { kind, note, scheduledAt, callOutcome } = req.body;
    if (!ACTIVITY_KINDS.includes(kind)) {
      return fail(res, 400, `kind must be one of: ${ACTIVITY_KINDS.join(', ')}`);
    }
    if (callOutcome !== undefined && !CALL_OUTCOMES.includes(callOutcome)) {
      return fail(res, 400, `callOutcome must be one of: ${CALL_OUTCOMES.join(', ')}`);
    }
    const cleanNote = (note || '').trim();

    const lead = await Lead.findOne({ _id: req.params.id, ...scopeFilter(req) });
    if (!lead) return fail(res, 404, 'Lead not found');

    const now = new Date();

    switch (kind) {
      case 'call':
      case 'email':
      case 'meeting': {
        if (!cleanNote && !callOutcome) return fail(res, 400, 'note or callOutcome required');
        lead.lastContactedAt = now;
        if (callOutcome) lead.lastCallOutcome = callOutcome;
        if (lead.status === 'new') lead.status = 'contacted';
        lead.followUps.push({ note: `[${kind}] ${cleanNote}`.trim(), doneAt: now, callOutcome, createdBy: req.user._id });
        if (scheduledAt) lead.nextFollowUpAt = new Date(scheduledAt);
        break;
      }
      case 'note': {
        if (!cleanNote) return fail(res, 400, 'note required');
        lead.followUps.push({ note: cleanNote, doneAt: now, createdBy: req.user._id });
        break;
      }
      case 'follow_up': {
        if (!scheduledAt) return fail(res, 400, 'scheduledAt required for follow_up');
        lead.followUps.push({ note: cleanNote || '[follow_up] scheduled', scheduledAt: new Date(scheduledAt), createdBy: req.user._id });
        lead.nextFollowUpAt = new Date(scheduledAt);
        break;
      }
      case 'convert': {
        lead.status = 'won';
        lead.followUps.push({ note: cleanNote || '[convert] Converted to client', doneAt: now, createdBy: req.user._id });
        break;
      }
      case 'not_interested': {
        lead.status = 'lost';
        lead.followUps.push({ note: cleanNote || '[not_interested] Marked not interested', doneAt: now, createdBy: req.user._id });
        break;
      }
    }

    await lead.save();
    return ok(res, lead);
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const allowed = ['name', 'company', 'email', 'phone', 'source', 'status', 'priority', 'value', 'notes', 'nextFollowUpAt', 'assignedTo'];
    const update = {};
    for (const k of allowed) if (req.body[k] !== undefined) update[k] = req.body[k];
    // Status must be one of the known values — reject anything else so the
    // pipeline stays consistent.
    if (update.status !== undefined && !LEAD_STATUSES.includes(update.status)) {
      return fail(res, 400, `status must be one of: ${LEAD_STATUSES.join(', ')}`);
    }
    if (update.assignedTo !== undefined && !isValidObjectId(update.assignedTo)) delete update.assignedTo;
    const lead = await Lead.findOneAndUpdate(
      { _id: req.params.id, ...scopeFilter(req) },
      update,
      { new: true }
    );
    if (!lead) return fail(res, 404, 'Lead not found');
    return ok(res, lead);
  })
);

router.post(
  '/:id/follow-up',
  asyncHandler(async (req, res) => {
    const { note, scheduledAt } = req.body;
    // A log entry must carry something — a note or a scheduled date.
    if ((!note || !note.trim()) && !scheduledAt) {
      return fail(res, 400, 'note or scheduledAt required');
    }
    const lead = await Lead.findOne({ _id: req.params.id, ...scopeFilter(req) });
    if (!lead) return fail(res, 404, 'Lead not found');
    lead.followUps.push({ note, scheduledAt, createdBy: req.user._id });
    if (scheduledAt) lead.nextFollowUpAt = scheduledAt;
    await lead.save();
    return ok(res, lead);
  })
);

router.post(
  '/:id/contacted',
  asyncHandler(async (req, res) => {
    const { note, nextFollowUpAt, contactedAt, callOutcome } = req.body;
    // A contact log must carry a note or a call outcome.
    if ((!note || !note.trim()) && !callOutcome) {
      return fail(res, 400, 'note or callOutcome required');
    }
    // Reject unknown call outcomes up front so a bad value can't 500 on save.
    if (callOutcome !== undefined && !CALL_OUTCOMES.includes(callOutcome)) {
      return fail(res, 400, `callOutcome must be one of: ${CALL_OUTCOMES.join(', ')}`);
    }
    const lead = await Lead.findOne({ _id: req.params.id, ...scopeFilter(req) });
    if (!lead) return fail(res, 404, 'Lead not found');
    const callTime = contactedAt ? new Date(contactedAt) : new Date();
    lead.lastContactedAt = callTime;
    if (callOutcome) lead.lastCallOutcome = callOutcome;
    if (lead.status === 'new') lead.status = 'contacted';
    lead.followUps.push({ note, doneAt: callTime, callOutcome, createdBy: req.user._id });
    // Only touch the scheduled follow-up when the caller actually sends one —
    // otherwise logging a contact would wipe an existing follow-up date.
    if (nextFollowUpAt !== undefined) lead.nextFollowUpAt = nextFollowUpAt || null;
    await lead.save();
    return ok(res, lead);
  })
);

// Toggle status tags (multi-select)
router.put(
  '/:id/status-tags',
  asyncHandler(async (req, res) => {
    const { statusTags } = req.body;
    if (!Array.isArray(statusTags)) return fail(res, 400, 'statusTags must be array');
    // Keep only recognised tags so a stray value can't poison the array.
    const cleanTags = [...new Set(statusTags.filter((t) => STATUS_TAGS.includes(t)))];
    const lead = await Lead.findOneAndUpdate(
      { _id: req.params.id, ...scopeFilter(req) },
      { statusTags: cleanTags },
      { new: true, runValidators: true }
    );
    if (!lead) return fail(res, 404, 'Lead not found');
    return ok(res, lead);
  })
);

router.post(
  '/:id/follow-up/:fid/done',
  asyncHandler(async (req, res) => {
    const lead = await Lead.findOne({ _id: req.params.id, ...scopeFilter(req) });
    if (!lead) return fail(res, 404, 'Lead not found');
    const fu = lead.followUps.id(req.params.fid);
    if (!fu) return fail(res, 404, 'Follow-up not found');
    fu.doneAt = new Date();
    await lead.save();
    return ok(res, lead);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const lead = await Lead.findOneAndDelete({ _id: req.params.id, ...scopeFilter(req) });
    if (!lead) return fail(res, 404, 'Lead not found');
    return ok(res, { id: req.params.id });
  })
);

module.exports = router;
