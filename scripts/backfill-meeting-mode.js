require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../db/db');
const Meeting = require('../collections/Meeting');

// One-time backfill: older meetings created by the web form encoded the meeting
// type / link / location inside `description` ("Type: Offline\nLocation: ...")
// but never populated the real mode / meetingLink / meetingLocation fields.
// This derives those fields from the description so admin/mode-based views are
// correct. Idempotent — only writes when a field actually changes.
function parseDesc(desc) {
  const out = {};
  if (!desc) return out;
  for (const line of desc.split(/\r?\n/)) {
    const t = line.trim();
    const lower = t.toLowerCase();
    if (lower.startsWith('type:')) {
      const v = t.slice(5).trim().toLowerCase();
      if (v === 'online' || v === 'offline') out.type = v;
    } else if (lower.startsWith('meeting link:')) {
      out.link = t.slice('meeting link:'.length).trim();
    } else if (lower.startsWith('location:')) {
      out.location = t.slice('location:'.length).trim();
    }
  }
  return out;
}

async function run() {
  await connectDB();
  const meetings = await Meeting.find({ description: /Type:/i });
  console.log(`Scanning ${meetings.length} meetings with an encoded "Type:" description...`);
  let updated = 0;
  for (const m of meetings) {
    const p = parseDesc(m.description);
    if (!p.type) continue;
    const set = {};
    if (m.mode !== p.type) set.mode = p.type;
    if (p.type === 'online') {
      if (p.link && m.meetingLink !== p.link) set.meetingLink = p.link;
      if (m.meetingLocation) set.meetingLocation = undefined;
    } else {
      if (p.location && m.meetingLocation !== p.location) set.meetingLocation = p.location;
      if (m.meetingLink) set.meetingLink = undefined;
    }
    if (Object.keys(set).length === 0) continue;
    await Meeting.updateOne({ _id: m._id }, { $set: set });
    updated++;
  }
  console.log(`✅ Backfilled ${updated} meeting(s).`);
  await mongoose.disconnect();
}

run().catch((err) => { console.error(err); process.exit(1); });
