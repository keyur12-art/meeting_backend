const asyncHandler = require('express-async-handler');
const Meeting = require('../collections/Meeting');
const Reminder = require('../collections/Reminder');
const Notification = require('../collections/Notification');
const { isValidObjectId } = require('mongoose');
const { ok, created, fail } = require('../utilities/response');

function buildAttendeeIds(list = []) {
  return list
    .map((a) => (typeof a === 'string' ? { user: a } : a))
    .filter((a) => a && isValidObjectId(a.user));
}

// Parse an RRULE-like string ("FREQ=WEEKLY;COUNT=4" or "FREQ=MONTHLY;COUNT=3")
// into { freq, count }. Returns null when not a recognised recurrence.
function parseRecurrenceRule(rule) {
  if (!rule || typeof rule !== 'string') return null;
  const parts = rule.split(';').reduce((acc, part) => {
    const [k, v] = part.split('=');
    if (k && v) acc[k.trim().toUpperCase()] = v.trim().toUpperCase();
    return acc;
  }, {});
  const freq = parts.FREQ;
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY') return null;
  const max = freq === 'DAILY' ? 365 : 52;
  const count = Math.min(max, Math.max(1, parseInt(parts.COUNT, 10) || 1));
  return { freq, count };
}

// Returns a new Date advanced by `n` units of the given frequency from `base`.
function advanceDate(base, freq, n) {
  const d = new Date(base);
  if (freq === 'DAILY') d.setDate(d.getDate() + n);
  else if (freq === 'WEEKLY') d.setDate(d.getDate() + 7 * n);
  else if (freq === 'MONTHLY') d.setMonth(d.getMonth() + n);
  return d;
}

async function scheduleDefaultReminders(meeting) {
  const intervals = [
    { mins: 24 * 60, label: '1 day' },
    { mins: 60, label: '1 hour' },
    { mins: 10, label: '10 minutes' },
  ];

  // Recurring meetings get an additional 10-days-out reminder asking the user
  // to confirm the day. Skipped for one-time meetings.
  const isRecurring = !!meeting.recurrenceRule;
  if (isRecurring) {
    intervals.unshift({
      mins: 10 * 24 * 60,
      label: '10 days',
      customMessage: `"${meeting.title}" is 10 days away — confirm the day you want to keep it.`,
    });
  }

  const userIds = new Set([meeting.organizer.toString(), ...meeting.attendees.map((a) => a.user.toString())]);
  const jobs = [];
  for (const uid of userIds) {
    for (const i of intervals) {
      const at = new Date(new Date(meeting.startTime).getTime() - i.mins * 60 * 1000);
      if (at.getTime() > Date.now()) {
        jobs.push({
          meeting: meeting._id,
          user: uid,
          channel: 'in_app',
          scheduledAt: at,
          message: i.customMessage || `Reminder: "${meeting.title}" starts in ${i.label}.`,
        });
      }
    }
  }
  if (jobs.length) await Reminder.insertMany(jobs);
}

exports.list = asyncHandler(async (req, res) => {
  const { from, to, status, mine, client, clientPhone, titlePrefix, limit, compact, includeChildren } = req.query;
  const filter = {};
  // Always scope to the caller: by organization, or by organizer when there's
  // no org. Without this fallback an org-less user would get every meeting.
  if (req.user.organization) filter.organization = req.user.organization;
  else filter.organizer = req.user._id;
  if (status) filter.status = status;
  if (client) filter.client = client;
  // By default the list only returns the "primary" meeting of each recurring
  // series — child occurrences live under their parent's history. Callers
  // can opt-in with includeChildren=true (e.g. the dashboard, calendar).
  if (includeChildren !== 'true') {
    filter.parentMeeting = { $in: [null, undefined] };
  }
  if (from || to) {
    filter.startTime = {};
    if (from) filter.startTime.$gte = new Date(from);
    if (to) filter.startTime.$lte = new Date(to);
  }
  if (mine === 'true') {
    filter.$or = [{ organizer: req.user._id }, { 'attendees.user': req.user._id }];
  }
  if (titlePrefix) {
    const safe = String(titlePrefix).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.title = new RegExp(`^${safe}`, 'i');
  }

  // clientPhone is matched server-side via a denormalised lookup so callers
  // don't have to fetch all meetings and filter client-side.
  if (clientPhone) {
    const digits = String(clientPhone).replace(/\D/g, '');
    if (digits) {
      const Client = require('../collections/Client');
      const clientScope = req.user.organization
        ? { organization: req.user.organization }
        : { createdBy: req.user._id };
      const matchingClients = await Client.find({ ...clientScope, phone: new RegExp(digits.replace(/\D/g, ''), 'i') }).select('_id');
      const ids = matchingClients.map((c) => c._id);
      if (ids.length === 0) return ok(res, []);
      filter.client = ids.length === 1 ? ids[0] : { $in: ids };
    }
  }

  const lim = Math.min(500, Math.max(1, parseInt(limit, 10) || 500));
  const query = Meeting.find(filter)
    .populate('organizer', 'name email')
    .populate('location', 'name address latitude longitude')
    .populate('client', 'name company phone')
    .sort({ startTime: 1 })
    .limit(lim);
  // attendees.user populate adds an extra User lookup per meeting. The
  // dashboard/banner/list views never render attendee names, so skip it
  // unless the caller explicitly asks for the heavier payload.
  if (compact !== 'true') {
    query.populate('attendees.user', 'name email');
  }
  const meetings = await query;
  return ok(res, meetings);
});

exports.today = asyncHandler(async (req, res) => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  // Skip attendees.user populate — the dashboard list and the alert banner
  // don't render attendee names, so it was an extra User lookup per meeting
  // for nothing.
  const meetings = await Meeting.find({
    startTime: { $gte: start, $lte: end },
    $or: [{ organizer: req.user._id }, { 'attendees.user': req.user._id }],
  })
    .populate('organizer', 'name email')
    .populate('location', 'name address latitude longitude')
    .populate('client', 'name company')
    .sort({ startTime: 1 });
  return ok(res, meetings);
});

exports.get = asyncHandler(async (req, res) => {
  if (!isValidObjectId(req.params.id)) return fail(res, 404, 'Meeting not found');
  const m = await Meeting.findById(req.params.id)
    .populate('organizer', 'name email')
    .populate('attendees.user', 'name email')
    .populate('location')
    .populate('client');
  if (!m) return fail(res, 404, 'Meeting not found');

  const uid = req.user._id.toString();
  const isOrganizer = m.organizer && (m.organizer._id || m.organizer).toString() === uid;
  const isAttendee = (m.attendees || []).some((a) => a.user && (a.user._id || a.user).toString() === uid);
  const sameOrg = req.user.organization && m.organization &&
    m.organization.toString() === req.user.organization.toString();
  if (!isOrganizer && !isAttendee && !sameOrg) {
    return fail(res, 404, 'Meeting not found');
  }
  return ok(res, m);
});

exports.create = asyncHandler(async (req, res) => {
  const {
    title,
    description,
    requirements,
    mode,
    meetingLink,
    meetingLocation,
    startTime,
    timezone,
    location,
    client,
    clientName,
    clientPhone,
    company,
    attendees,
    agenda,
    isFixed,
    isUrgent,
    recurrenceRule,
    occurrenceDates,
    source,
    sourceLead,
  } = req.body;
  if (!title || !startTime) return fail(res, 400, 'title and startTime required');

  // Normalise origin metadata. 'direct' is the safe default if nothing was sent.
  const validSource = ['direct', 'lead', 'client'].includes(source) ? source : 'direct';

  const baseStart = new Date(startTime);
  if (isNaN(baseStart.getTime())) return fail(res, 400, 'Invalid startTime');
  // Meetings no longer carry an explicit endTime in the API. Internally we
  // still derive a 30-minute span so recurring occurrences keep their spacing.
  const baseEnd = new Date(baseStart.getTime() + 30 * 60 * 1000);

  // Resolve the linked client. Either an explicit client id, or create a new
  // client contact from the name / phone / company sent with the meeting.
  // It's saved as status:'client' so the contact shows in the Clients list /
  // GET /clients right away (matching what the meeting stores).
  let clientId = client || undefined;
  if (!clientId && clientName) {
    const Client = require('../collections/Client');
    const contact = await Client.create({
      name: clientName,
      phone: clientPhone,
      company,
      status: 'client',
      organization: req.user.organization,
      createdBy: req.user._id,
    });
    clientId = contact._id;
  }

  // One active meeting per client at a time. If this meeting is linked to a
  // client who already has a meeting that isn't finished (completed) or
  // dropped (cancelled/rejected), block scheduling another until that one is
  // done. Recurring occurrences created within this same request are exempt —
  // this only looks at meetings that already existed.
  //
  // Follow-up meetings are also exempt: scheduling a follow-up is a deliberate
  // next step (and recurring series legitimately leave other occurrences
  // active), so they must always be allowed.
  const isFollowUp = /^follow[\s\-_]*up/i.test(String(title || ''));
  if (clientId && !isFollowUp) {
    const scope = req.user.organization
      ? { organization: req.user.organization }
      : { organizer: req.user._id };
    const activeExisting = await Meeting.findOne({
      ...scope,
      client: clientId,
      status: { $in: ['scheduled', 'confirmed', 'in_progress'] },
    }).select('_id');
    if (activeExisting) {
      return fail(
        res,
        409,
        'This client already has an active meeting. Complete it before scheduling a new one.'
      );
    }
  }

  const duration = baseEnd.getTime() - baseStart.getTime();
  const parsedRecurrence = parseRecurrenceRule(recurrenceRule);

  // Build the list of (start, end) pairs we want to create.
  // - If occurrenceDates is provided, use those explicit ISO strings.
  // - Else, if a recurrenceRule yields N>1, compute via advanceDate.
  // - Else, single meeting.
  let occurrencePairs;
  if (Array.isArray(occurrenceDates) && occurrenceDates.length > 0) {
    occurrencePairs = occurrenceDates
      .map((iso) => {
        const s = new Date(iso);
        if (isNaN(s.getTime())) return null;
        return { start: s, end: new Date(s.getTime() + duration) };
      })
      .filter(Boolean);
  } else if (parsedRecurrence && parsedRecurrence.count > 1) {
    occurrencePairs = [];
    for (let i = 0; i < parsedRecurrence.count; i++) {
      occurrencePairs.push({
        start: advanceDate(baseStart, parsedRecurrence.freq, i),
        end: advanceDate(baseEnd, parsedRecurrence.freq, i),
      });
    }
  } else {
    occurrencePairs = [{ start: baseStart, end: baseEnd }];
  }

  // The first entry becomes the "primary" meeting that we return.
  const primary = occurrencePairs[0];
  const extrasPairs = occurrencePairs.slice(1);

  const resolvedMode = mode === 'offline' ? 'offline' : 'online';
  const meeting = await Meeting.create({
    title,
    description,
    requirements,
    mode: resolvedMode,
    meetingLink: resolvedMode === 'online' ? meetingLink : undefined,
    meetingLocation: resolvedMode === 'offline' ? meetingLocation : undefined,
    startTime: primary.start,
    endTime: primary.end,
    timezone,
    location: location || undefined,
    client: clientId,
    organizer: req.user._id,
    organization: req.user.organization,
    attendees: buildAttendeeIds(attendees),
    agenda: agenda || [],
    isFixed: !!isFixed,
    isUrgent: !!isUrgent,
    recurrenceRule,
    source: validSource,
    sourceLead: validSource === 'lead' && sourceLead ? sourceLead : undefined,
  });

  await scheduleDefaultReminders(meeting);

  if (meeting.attendees.length) {
    await Notification.insertMany(
      meeting.attendees.map((a) => ({
        user: a.user,
        type: 'meeting_invite',
        title: `Invited: ${meeting.title}`,
        body: `You have a new meeting invitation`,
        payload: { meetingId: meeting._id },
      }))
    );
  }

  // Generate additional occurrences. Each occurrence is a standalone Meeting
  // with its own reminders & attendee invitations. They link back to the
  // primary via `parentMeeting` so the main list can hide them and the
  // primary's detail page can list them under "Meeting history".
  if (extrasPairs.length > 0) {
    const extras = extrasPairs.map((p) =>
      Meeting.create({
        title,
        description,
        requirements,
        mode: resolvedMode,
        meetingLink: resolvedMode === 'online' ? meetingLink : undefined,
        meetingLocation: resolvedMode === 'offline' ? meetingLocation : undefined,
        startTime: p.start,
        endTime: p.end,
        timezone,
        location: location || undefined,
        client: clientId,
        organizer: req.user._id,
        organization: req.user.organization,
        attendees: buildAttendeeIds(attendees),
        agenda: agenda || [],
        isFixed: !!isFixed,
        isUrgent: !!isUrgent,
        recurrenceRule,
        parentMeeting: meeting._id,
        source: validSource,
        sourceLead: validSource === 'lead' && sourceLead ? sourceLead : undefined,
      })
    );
    const occurrences = await Promise.all(extras);
    await Promise.all(occurrences.map((m) => scheduleDefaultReminders(m)));
    for (const m of occurrences) {
      if (m.attendees.length) {
        await Notification.insertMany(
          m.attendees.map((a) => ({
            user: a.user,
            type: 'meeting_invite',
            title: `Invited: ${m.title}`,
            body: `You have a new meeting invitation`,
            payload: { meetingId: m._id },
          }))
        );
      }
    }
  }

  return created(res, meeting);
});

exports.update = asyncHandler(async (req, res) => {
  const allowed = [
    'title',
    'description',
    'requirements',
    'mode',
    'meetingLink',
    'meetingLocation',
    'startTime',
    'timezone',
    'location',
    'client',
    'attendees',
    'agenda',
    'isFixed',
    'isUrgent',
    'recurrenceRule',
    'status',
    'outcomeScore',
    'outcomeNotes',
  ];
  const update = {};
  for (const k of allowed) if (req.body[k] !== undefined) update[k] = req.body[k];
  if (update.attendees) update.attendees = buildAttendeeIds(update.attendees);
  // Drop ObjectId fields that aren't valid ids (e.g. empty string or Swagger's
  // default "string" placeholder) so they don't trigger a cast/validation 500.
  for (const k of ['location', 'client']) {
    if (update[k] !== undefined && !isValidObjectId(update[k])) delete update[k];
  }

  if (!isValidObjectId(req.params.id)) return fail(res, 404, 'Meeting not found');
  const m = await Meeting.findById(req.params.id);
  if (!m) return fail(res, 404, 'Meeting not found');
  const uid = req.user._id.toString();
  const isOrganizer = m.organizer.toString() === uid;
  const isAttendee = (m.attendees || []).some((a) => a.user.toString() === uid);
  const sameOrg = req.user.organization && m.organization &&
    m.organization.toString() === req.user.organization.toString();
  if (!isOrganizer && !isAttendee && !sameOrg) {
    return fail(res, 403, 'Not allowed to modify this meeting');
  }
  if (m.isFixed && update.startTime) {
    return fail(res, 400, 'Meeting is fixed - cannot reschedule');
  }
  Object.assign(m, update);
  // Keep the internal endTime aligned to a 30-minute span whenever the meeting
  // is rescheduled (endTime is never sent by clients anymore).
  if (update.startTime) {
    const s = new Date(update.startTime);
    if (!isNaN(s.getTime())) m.endTime = new Date(s.getTime() + 30 * 60 * 1000);
  }
  if (update.status === 'completed' && !m.completedAt) m.completedAt = new Date();
  await m.save();

  if (update.startTime) {
    await Reminder.deleteMany({ meeting: m._id, status: 'pending' });
    await scheduleDefaultReminders(m);
  }
  return ok(res, m);
});

exports.remove = asyncHandler(async (req, res) => {
  if (!isValidObjectId(req.params.id)) return fail(res, 404, 'Meeting not found');
  const m = await Meeting.findById(req.params.id);
  if (!m) return fail(res, 404, 'Meeting not found');
  const uid = req.user._id.toString();
  const isOrganizer = m.organizer.toString() === uid;
  const sameOrg = req.user.organization && m.organization &&
    m.organization.toString() === req.user.organization.toString();
  if (!isOrganizer && !sameOrg) return fail(res, 403, 'Not allowed to delete this meeting');
  await Reminder.deleteMany({ meeting: m._id });
  await Notification.deleteMany({ 'payload.meetingId': m._id });
  await Meeting.deleteOne({ _id: m._id });
  return ok(res, { id: m._id, deleted: true });
});

// All meetings in the same recurring series — i.e. the primary AND its
// children. `:id` may be either the primary or a child; we normalise to the
// primary's id then return everything that points at it (plus itself).
exports.occurrences = asyncHandler(async (req, res) => {
  if (!isValidObjectId(req.params.id)) return fail(res, 404, 'Meeting not found');
  const m = await Meeting.findById(req.params.id).select('parentMeeting organizer attendees organization');
  if (!m) return fail(res, 404, 'Meeting not found');

  // Same access rule as GET /meetings/:id — only the organizer, an attendee, or
  // a member of the meeting's org may view the series. Otherwise 404 (don't leak
  // that the meeting exists, and don't expose another tenant's client details).
  const uid = req.user._id.toString();
  const isOrganizer = m.organizer && m.organizer.toString() === uid;
  const isAttendee = (m.attendees || []).some((a) => a.user && a.user.toString() === uid);
  const sameOrg = req.user.organization && m.organization &&
    m.organization.toString() === req.user.organization.toString();
  if (!isOrganizer && !isAttendee && !sameOrg) {
    return fail(res, 404, 'Meeting not found');
  }

  const primaryId = m.parentMeeting || m._id;
  const list = await Meeting.find({
    $or: [{ _id: primaryId }, { parentMeeting: primaryId }],
  })
    .populate('client', 'name company')
    .sort({ startTime: 1 });
  return ok(res, list);
});
