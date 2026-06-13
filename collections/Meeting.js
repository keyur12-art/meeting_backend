const mongoose = require('mongoose');

const AttendeeSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ['host', 'presenter', 'decision_maker', 'attendee'], default: 'attendee' },
    rsvpStatus: { type: String, enum: ['pending', 'accepted', 'rejected', 'tentative'], default: 'pending' },
    rsvpNote: { type: String },
    arrivedAt: { type: Date },
  },
  { _id: false }
);

const AgendaItemSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    durationMin: { type: Number, default: 5 },
    notes: { type: String },
  },
  { _id: false }
);

const MeetingSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String },
    requirements: { type: String },
    // Meeting mode — 'online' (video call) or 'offline' (in-person).
    mode: { type: String, enum: ['online', 'offline'], default: 'online' },
    meetingLink: { type: String },     // for online mode
    meetingLocation: { type: String }, // address for offline mode
    startTime: { type: Date, required: true, index: true },
    // endTime is no longer part of the public API (request or response). It is
    // still stored for internal duration/occurrence math, but stripped from
    // every JSON payload by the transform below.
    endTime: { type: Date },
    timezone: { type: String, default: 'UTC' },
    status: {
      type: String,
      enum: ['scheduled', 'confirmed', 'in_progress', 'completed', 'rejected', 'cancelled'],
      default: 'scheduled',
      index: true,
    },
    isFixed: { type: Boolean, default: false },
    isUrgent: { type: Boolean, default: false },
    recurrenceRule: { type: String },
    location: { type: mongoose.Schema.Types.ObjectId, ref: 'Location' },
    organizer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
    client: { type: mongoose.Schema.Types.ObjectId, ref: 'Client' },
    // For recurring meetings, the additional occurrences point back at the
    // first one. The "primary" meeting has no parentMeeting. Used to hide
    // child rows from the main meetings list and show them under the parent.
    parentMeeting: { type: mongoose.Schema.Types.ObjectId, ref: 'Meeting', index: true },
    // Where this meeting was created from. 'lead' = via /leads/:id flow,
    // 'client' = scheduled with an existing client, 'direct' = stand-alone.
    source: { type: String, enum: ['direct', 'lead', 'client'], default: 'direct' },
    sourceLead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead' },
    attendees: [AttendeeSchema],
    agenda: [AgendaItemSchema],
    outcomeScore: { type: Number, min: 1, max: 5 },
    outcomeNotes: { type: String },
    completedAt: { type: Date },
  },
  { timestamps: true }
);

// Only endTime is internal — it's derived on the client via meetingEnd(), so we
// keep it out of the API. description / isUrgent / attendees ARE part of the API
// contract the web client consumes (meeting type, link, location and agenda are
// encoded in `description`, the urgent badge reads `isUrgent`, and admin views
// list `attendees`), so they must NOT be stripped.
const HIDDEN_FIELDS = ['endTime'];

// startTime is stored in UTC. Expose a readable India-time (IST = UTC+5:30)
// copy alongside it so clients don't have to convert. e.g. "02 Jun 2026, 11:42 AM".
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

function transformMeeting(_doc, ret) {
  for (const field of HIDDEN_FIELDS) delete ret[field];
  // Add India-time copies of the timestamps (raw UTC fields stay as-is).
  if (ret.startTime) ret.startTimeIST = toIST(ret.startTime);
  if (ret.completedAt) ret.completedAtIST = toIST(ret.completedAt);
  return ret;
}
MeetingSchema.set('toJSON', { transform: transformMeeting });
MeetingSchema.set('toObject', { transform: transformMeeting });

MeetingSchema.index({ organizer: 1, startTime: 1 });
MeetingSchema.index({ 'attendees.user': 1, startTime: 1 });
// Most list queries filter by organization + sort by startTime; this index
// makes the dashboard / meetings / today queries fast as the org grows.
MeetingSchema.index({ organization: 1, startTime: -1 });
// /clients/:id/meetings fetches by client; without this index it was a
// collection scan that scaled with total meetings, not per-client.
MeetingSchema.index({ client: 1, startTime: -1 });

module.exports = mongoose.model('Meeting', MeetingSchema);
