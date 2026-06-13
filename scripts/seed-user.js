require('dotenv').config();
const mongoose = require('mongoose');

const connectDB = require('../db/db');
const User = require('../collections/User');
const Client = require('../collections/Client');
const Location = require('../collections/Location');
const Meeting = require('../collections/Meeting');
const Document = require('../collections/Document');
const ActionItem = require('../collections/ActionItem');
const Reminder = require('../collections/Reminder');
const Notification = require('../collections/Notification');
const Lead = require('../collections/Lead');
const LeadOption = require('../collections/LeadOption');
const FollowUp = require('../collections/FollowUp');
const Payment = require('../collections/Payment');

// Seeds demo data for ONE user (their personal user-panel view). Works for a
// user with no organization — everything is scoped to the user via
// createdBy / organizer / savedBy / user / assignedTo. Pass the email as arg.
const USER_EMAIL = process.argv[2] || 'tanuu@gmail.com';

function daysFromNow(d, hour = 10, mins = 0) {
  const x = new Date();
  x.setDate(x.getDate() + d);
  x.setHours(hour, mins, 0, 0);
  return x;
}
function hoursFromNow(h) {
  return new Date(Date.now() + h * 60 * 60 * 1000);
}

async function run() {
  await connectDB();
  const user = await User.findOne({ email: USER_EMAIL.toLowerCase() });
  if (!user) {
    console.error(`User ${USER_EMAIL} not found.`);
    process.exit(1);
  }
  const uid = user._id;
  const orgId = user.organization; // may be undefined — that's fine for a solo user
  console.log(`Seeding personal demo data for ${user.email} (org: ${orgId || 'none'})`);

  console.log('Wiping this user\'s existing demo data...');
  await Promise.all([
    Client.deleteMany({ createdBy: uid }),
    Location.deleteMany({ savedBy: uid }),
    Meeting.deleteMany({ organizer: uid }),
    Document.deleteMany({ createdBy: uid }),
    Lead.deleteMany({ createdBy: uid }),
    FollowUp.deleteMany({ createdBy: uid }),
    Payment.deleteMany({ createdBy: uid }),
    Reminder.deleteMany({ user: uid }),
    Notification.deleteMany({ user: uid }),
    ActionItem.deleteMany({ $or: [{ createdBy: uid }, { assignedTo: uid }] }),
  ]);

  const base = { organization: orgId, createdBy: uid };

  // ─── Clients ───────────────────────────────────────────────────────────────
  console.log('Creating clients...');
  const clients = await Client.insertMany([
    { name: 'Rajesh Khanna', company: 'Sunrise Traders', email: 'rajesh@sunrise.com', phone: '+91-9870000001', notes: 'Wholesale buyer, monthly orders', status: 'client', ...base },
    { name: 'Meera Joshi', company: 'Urban Decor', email: 'meera@urbandecor.com', phone: '+91-9870000002', notes: 'Interior design firm', status: 'client', ...base },
    { name: 'Sunil Patil', company: 'Patil & Sons', email: 'sunil@patilsons.com', phone: '+91-9870000003', notes: 'Hardware distributor', status: 'client', ...base },
    { name: 'Farah Ahmed', company: 'Glow Salon Chain', email: 'farah@glowsalon.com', phone: '+91-9870000004', notes: '6 outlets, expanding', status: 'client', ...base },
  ]);
  console.log(`  → ${clients.length} clients`);

  // ─── Locations ───────────────────────────────────────────────────────────────
  console.log('Creating locations...');
  const locations = await Location.insertMany([
    { name: 'My Office', address: 'FC Road, Pune, MH 411005', latitude: 18.5236, longitude: 73.8478, geofenceRadiusM: 50, savedBy: uid, organization: orgId },
    { name: 'Sunrise Traders Warehouse', address: 'MIDC, Bhosari, Pune, MH 411026', latitude: 18.6298, longitude: 73.8474, geofenceRadiusM: 100, savedBy: uid, organization: orgId },
    { name: 'Cafe Coffee Day (JM Road)', address: 'JM Road, Pune, MH 411004', latitude: 18.5215, longitude: 73.8410, geofenceRadiusM: 30, savedBy: uid, organization: orgId },
  ]);
  console.log(`  → ${locations.length} locations`);

  // ─── Meetings ───────────────────────────────────────────────────────────────
  console.log('Creating meetings...');
  const selfHost = [{ user: uid, role: 'host', rsvpStatus: 'accepted' }];
  const meetingsSpec = [
    { title: 'Sunrise Traders — monthly order review', description: 'Review last month\'s orders and plan next batch.', start: daysFromNow(-6, 11), end: daysFromNow(-6, 12), status: 'completed', client: 0, location: 1, outcomeScore: 5, outcomeNotes: 'Order confirmed, +15% volume.' },
    { title: 'Urban Decor — design proposal', description: 'Present design proposal for new showroom.', start: daysFromNow(-3, 15), end: daysFromNow(-3, 16), status: 'completed', client: 1, location: 0, outcomeScore: 4, outcomeNotes: 'Liked concept, awaiting budget sign-off.' },
    { title: 'Patil & Sons — pricing negotiation', description: 'Negotiate bulk pricing for Q3.', start: daysFromNow(0, 12), end: daysFromNow(0, 13), status: 'confirmed', isUrgent: true, client: 2, location: 2 },
    { title: 'Glow Salon — expansion discussion', description: 'Discuss supplies for 2 new outlets.', start: daysFromNow(1, 16), end: daysFromNow(1, 17), status: 'scheduled', client: 3, location: 0 },
    { title: 'Sunrise Traders — restock call', description: 'Quick call to confirm restock quantities.', start: daysFromNow(3, 10, 30), end: daysFromNow(3, 11), status: 'scheduled', client: 0 },
    { title: 'Urban Decor — site visit', description: 'Measure the new showroom space.', start: daysFromNow(5, 14), end: daysFromNow(5, 15, 30), status: 'scheduled', isFixed: true, client: 1, location: 0 },
  ];
  const createdMeetings = [];
  for (const s of meetingsSpec) {
    const m = await Meeting.create({
      title: s.title, description: s.description,
      startTime: s.start, endTime: s.end, status: s.status,
      isUrgent: !!s.isUrgent, isFixed: !!s.isFixed,
      location: s.location !== undefined ? locations[s.location]._id : undefined,
      client: s.client !== undefined ? clients[s.client]._id : undefined,
      organizer: uid, organization: orgId,
      attendees: selfHost,
      agenda: [{ title: 'Discussion', durationMin: 30 }, { title: 'Next steps', durationMin: 15 }],
      outcomeScore: s.outcomeScore, outcomeNotes: s.outcomeNotes,
      completedAt: s.status === 'completed' ? s.end : undefined,
    });
    createdMeetings.push(m);
  }
  console.log(`  → ${createdMeetings.length} meetings`);

  // ─── Reminders (for upcoming meetings) ───────────────────────────────────────
  console.log('Creating reminders...');
  const intervals = [{ mins: 24 * 60, label: '1 day' }, { mins: 60, label: '1 hour' }, { mins: 10, label: '10 minutes' }];
  let reminderCount = 0;
  for (const m of createdMeetings) {
    if (['rejected', 'cancelled', 'completed'].includes(m.status)) continue;
    for (const i of intervals) {
      const at = new Date(m.startTime.getTime() - i.mins * 60 * 1000);
      const isPast = at.getTime() <= Date.now();
      await Reminder.create({
        meeting: m._id, user: uid, channel: 'in_app', scheduledAt: at,
        status: isPast ? 'sent' : 'pending', sentAt: isPast ? at : undefined,
        message: `Reminder: "${m.title}" starts in ${i.label}.`,
      });
      reminderCount++;
    }
  }
  console.log(`  → ${reminderCount} reminders`);

  // ─── Action items ───────────────────────────────────────────────────────────
  console.log('Creating action items...');
  const aiSpecs = [
    { m: 0, desc: 'Send updated quotation to Sunrise Traders', due: daysFromNow(1, 18), status: 'open' },
    { m: 1, desc: 'Email design mockups to Urban Decor', due: daysFromNow(-1, 17), status: 'completed' },
    { m: 1, desc: 'Follow up on showroom budget approval', due: daysFromNow(2, 12), status: 'in_progress' },
    { m: 0, desc: 'Arrange delivery schedule with warehouse', due: daysFromNow(0, 17), status: 'open' },
  ];
  for (const a of aiSpecs) {
    await ActionItem.create({
      meeting: createdMeetings[a.m]._id, assignedTo: uid, description: a.desc,
      dueDate: a.due, status: a.status,
      completedAt: a.status === 'completed' ? new Date() : undefined, createdBy: uid,
    });
  }
  console.log(`  → ${aiSpecs.length} action items`);

  // ─── Documents ───────────────────────────────────────────────────────────────
  console.log('Creating documents...');
  const docs = [
    { title: 'Sunrise Traders — Order MoM', type: 'mom', meeting: createdMeetings[0]._id, client: clients[0]._id, content: '# Minutes\n\n- Confirmed +15% volume\n- Next delivery: next week\n- Payment: 30 days credit' },
    { title: 'Urban Decor — Design Proposal', type: 'proposal', meeting: createdMeetings[1]._id, client: clients[1]._id, content: '# Proposal — Showroom Design\n\n- Concept: modern minimal\n- Budget: Rs 8L\n- Timeline: 6 weeks' },
    { title: 'Patil & Sons — Pre-Meeting Brief', type: 'brief', meeting: createdMeetings[2]._id, client: clients[2]._id, content: '# Brief\n\n- Wants 10% bulk discount\n- Competitor quoted lower\n- Hold margin at 8% min' },
    { title: 'Glow Salon — Follow-up', type: 'follow_up', client: clients[3]._id, content: '# Follow-up\n\nHi Farah,\n\nThanks for the chat about your 2 new outlets. I\'ll send a supplies quote by Friday.' },
  ];
  for (const d of docs) await Document.create({ ...d, ...base });
  console.log(`  → ${docs.length} documents`);

  // ─── Lead options (best-effort; ignore dup-key on shared null-org index) ─────
  console.log('Creating lead options...');
  try {
    await LeadOption.insertMany([
      ...['Website', 'Referral', 'Cold Call', 'WhatsApp', 'Walk-in'].map((value) => ({ type: 'source', value, ...base })),
      ...['Low', 'Medium', 'High', 'Urgent'].map((value) => ({ type: 'priority', value, ...base })),
    ], { ordered: false });
  } catch (e) { /* duplicates from a shared null-org index are fine */ }
  console.log('  → lead options ensured');

  // ─── Leads ───────────────────────────────────────────────────────────────────
  console.log('Creating leads...');
  const leadSpecs = [
    { name: 'Amit Borse', company: 'Borse Electronics', phone: '+91-9871100001', source: 'Referral', priority: 'High', status: 'new', value: 80000, statusTags: ['pending'], nextFollowUpAt: hoursFromNow(18), notes: 'Wants a price list.' },
    { name: 'Sneha Kulkarni', company: 'Kulkarni Boutique', phone: '+91-9871100002', source: 'WhatsApp', priority: 'Urgent', status: 'contacted', value: 150000, statusTags: ['interested'], lastContactedAt: hoursFromNow(-24), lastCallOutcome: 'answered', nextFollowUpAt: hoursFromNow(5), notes: 'Very interested, send catalog.' },
    { name: 'Ganesh More', company: 'More Hardware', phone: '+91-9871100003', source: 'Cold Call', priority: 'Medium', status: 'qualified', value: 60000, statusTags: ['call_back'], lastCallOutcome: 'callback', nextFollowUpAt: hoursFromNow(40), notes: 'Decision next week.' },
    { name: 'Priyanka Shetty', company: 'Shetty Foods', phone: '+91-9871100004', source: 'Website', priority: 'High', status: 'proposal', value: 200000, statusTags: ['interested'], nextFollowUpAt: hoursFromNow(60), notes: 'Proposal sent.' },
    { name: 'Vinod Rane', company: 'Rane Motors', phone: '+91-9871100005', source: 'Walk-in', priority: 'Medium', status: 'won', value: 175000, statusTags: ['success'], notes: 'Deal closed!' },
    { name: 'Asha Pawar', company: 'Pawar Textiles', phone: '+91-9871100006', source: 'Referral', priority: 'High', status: 'new', value: 95000, statusTags: ['pending'], nextFollowUpAt: hoursFromNow(-3), notes: 'Overdue — call soon.' },
  ];
  const createdLeads = [];
  for (const s of leadSpecs) {
    const lead = await Lead.create({
      name: s.name, company: s.company, phone: s.phone, source: s.source,
      priority: s.priority, status: s.status, value: s.value, notes: s.notes,
      statusTags: s.statusTags || [], nextFollowUpAt: s.nextFollowUpAt,
      lastContactedAt: s.lastContactedAt, lastCallOutcome: s.lastCallOutcome,
      assignedTo: uid, ...base,
    });
    createdLeads.push(lead);
  }
  console.log(`  → ${createdLeads.length} leads`);

  // ─── Follow-ups ───────────────────────────────────────────────────────────────
  console.log('Creating follow-ups...');
  const fuSpecs = [
    { title: 'Call Sneha — send catalog', lead: 1, contactName: 'Sneha Kulkarni', contactPhone: '+91-9871100002', company: 'Kulkarni Boutique', scheduledAt: hoursFromNow(5), mode: 'call', status: 'pending' },
    { title: 'Overdue: call Asha (Pawar Textiles)', lead: 5, contactName: 'Asha Pawar', contactPhone: '+91-9871100006', company: 'Pawar Textiles', scheduledAt: hoursFromNow(-3), mode: 'call', status: 'pending' },
    { title: 'Email price list to Amit', lead: 0, contactName: 'Amit Borse', contactPhone: '+91-9871100001', company: 'Borse Electronics', scheduledAt: hoursFromNow(18), mode: 'email', status: 'pending' },
    { title: 'Ganesh callback after his decision', lead: 2, contactName: 'Ganesh More', contactPhone: '+91-9871100003', company: 'More Hardware', scheduledAt: hoursFromNow(40), mode: 'call', status: 'pending' },
    { title: 'Sunrise Traders delivery confirm', client: 0, contactName: 'Rajesh Khanna', contactPhone: '+91-9870000001', company: 'Sunrise Traders', scheduledAt: hoursFromNow(-30), mode: 'call', status: 'completed', completedAt: hoursFromNow(-29), logs: [{ kind: 'called', text: 'Confirmed delivery date', at: hoursFromNow(-29) }] },
    { title: 'Urban Decor budget follow-up', client: 1, contactName: 'Meera Joshi', contactPhone: '+91-9870000002', company: 'Urban Decor', scheduledAt: hoursFromNow(48), mode: 'email', status: 'pending' },
  ];
  for (const f of fuSpecs) {
    await FollowUp.create({
      title: f.title,
      lead: f.lead !== undefined ? createdLeads[f.lead]._id : undefined,
      client: f.client !== undefined ? clients[f.client]._id : undefined,
      contactName: f.contactName, contactPhone: f.contactPhone, company: f.company,
      scheduledAt: f.scheduledAt, mode: f.mode, status: f.status, completedAt: f.completedAt,
      logs: (f.logs || []).map((l) => ({ ...l, createdBy: uid })),
      assignedTo: uid, ...base,
    });
  }
  console.log(`  → ${fuSpecs.length} follow-ups`);

  // ─── Payments (client invoices) ──────────────────────────────────────────────
  console.log('Creating payments...');
  const paymentSpecs = [
    { title: 'Sunrise Traders — monthly invoice', amount: 145000, status: 'paid', method: 'bank_transfer', client: clients[0]._id, transactionRef: 'INV-T-001', paidAt: daysFromNow(-5), notes: 'Paid on time' },
    { title: 'Urban Decor — design advance', amount: 250000, status: 'pending', method: 'upi', client: clients[1]._id, dueDate: daysFromNow(5), notes: 'Awaiting budget sign-off', transactionRef: 'INV-T-002' },
    { title: 'Glow Salon — supplies invoice', amount: 68000, status: 'pending', method: 'other', client: clients[3]._id, dueDate: daysFromNow(-2), notes: 'Overdue', transactionRef: 'INV-T-003' },
  ];
  for (const p of paymentSpecs) await Payment.create({ currency: 'INR', ...p, ...base });
  console.log(`  → ${paymentSpecs.length} payments`);

  console.log('\n✅ Personal demo data seeded for', user.email);
  console.log('Summary:');
  console.log(`  Clients:      ${clients.length}`);
  console.log(`  Locations:    ${locations.length}`);
  console.log(`  Meetings:     ${createdMeetings.length}`);
  console.log(`  Reminders:    ${reminderCount}`);
  console.log(`  Action items: ${aiSpecs.length}`);
  console.log(`  Documents:    ${docs.length}`);
  console.log(`  Leads:        ${createdLeads.length}`);
  console.log(`  Follow-ups:   ${fuSpecs.length}`);
  console.log(`  Payments:     ${paymentSpecs.length}`);

  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
