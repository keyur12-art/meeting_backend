require('dotenv').config();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

const connectDB = require('../db/db');
const User = require('../collections/User');
const Organization = require('../collections/Organization');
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
const Plan = require('../collections/Plan');
const Payment = require('../collections/Payment');

const ADMIN_EMAIL = process.argv[2] || 'admin@test.com';

function daysFromNow(d, hour = 10, mins = 0) {
  const x = new Date();
  x.setDate(x.getDate() + d);
  x.setHours(hour, mins, 0, 0);
  return x;
}

// Offset from "now" in hours (can be negative for overdue items).
function hoursFromNow(h) {
  return new Date(Date.now() + h * 60 * 60 * 1000);
}

async function run() {
  await connectDB();
  const admin = await User.findOne({ email: ADMIN_EMAIL.toLowerCase() });
  if (!admin) {
    console.error(`Admin user ${ADMIN_EMAIL} not found. Register first via the app.`);
    process.exit(1);
  }
  if (!admin.organization) {
    console.error('Admin has no organization linked.');
    process.exit(1);
  }
  const orgId = admin.organization;
  console.log(`Seeding under org ${orgId} (admin: ${admin.email})`);

  console.log('Wiping existing demo data for this org...');
  await Promise.all([
    User.deleteMany({ organization: orgId, _id: { $ne: admin._id } }),
    Client.deleteMany({ organization: orgId }),
    Location.deleteMany({ organization: orgId }),
    Meeting.deleteMany({ organization: orgId }),
  ]);
  await Promise.all([
    Reminder.deleteMany({}),
    Notification.deleteMany({}),
    Document.deleteMany({ organization: orgId }),
    ActionItem.deleteMany({}),
  ]);
  // Newer modules — scoped to this org so other orgs' demo data is left alone.
  await Promise.all([
    Lead.deleteMany({ organization: orgId }),
    LeadOption.deleteMany({ organization: orgId }),
    FollowUp.deleteMany({ organization: orgId }),
    Plan.deleteMany({ organization: orgId }),
    Payment.deleteMany({ organization: orgId }),
  ]);

  console.log('Creating team users...');
  const teamData = [
    { name: 'Rahul Mehta', email: 'rahul@demo.com', role: 'user' },
    { name: 'Priya Sharma', email: 'priya@demo.com', role: 'user' },
    { name: 'Arjun Patel', email: 'arjun@demo.com', role: 'user' },
    { name: 'Sneha Iyer', email: 'sneha@demo.com', role: 'user' },
    { name: 'Vikram Singh', email: 'vikram@demo.com', role: 'user' },
  ];
  const passwordHash = await bcrypt.hash('demo1234', 10);
  const team = await User.insertMany(
    teamData.map((u) => ({ ...u, organization: orgId, passwordHash }))
  );
  const allUsers = [admin, ...team];
  console.log(`  → ${team.length} users (password for all: demo1234)`);

  console.log('Creating clients...');
  const clients = await Client.insertMany([
    { name: 'Aditya Verma', company: 'TechNova Solutions', email: 'aditya@technova.com', phone: '+91-9810000001', notes: 'CTO, interested in cloud migration', organization: orgId, createdBy: admin._id },
    { name: 'Neha Kapoor', company: 'Bright Retail Pvt Ltd', email: 'neha@brightretail.com', phone: '+91-9810000002', notes: 'Procurement head, repeat customer', organization: orgId, createdBy: admin._id },
    { name: 'Rohan Desai', company: 'FinEdge Capital', email: 'rohan@finedge.com', phone: '+91-9810000003', notes: 'Looking for fintech integration', organization: orgId, createdBy: admin._id },
    { name: 'Anjali Rao', company: 'GreenLeaf Logistics', email: 'anjali@greenleaf.com', phone: '+91-9810000004', notes: 'Q3 expansion plans', organization: orgId, createdBy: admin._id },
    { name: 'Karan Joshi', company: 'Pixel Studios', email: 'karan@pixelstudios.com', phone: '+91-9810000005', notes: 'Creative agency, brand redesign', organization: orgId, createdBy: admin._id },
  ]);
  console.log(`  → ${clients.length} clients`);

  console.log('Creating locations...');
  const locations = await Location.insertMany([
    { name: 'HQ Conference Room A', address: 'BKC, Mumbai, MH 400051', latitude: 19.0596, longitude: 72.8656, geofenceRadiusM: 50, savedBy: admin._id, organization: orgId },
    { name: 'TechNova Office', address: 'Whitefield, Bengaluru, KA 560066', latitude: 12.9698, longitude: 77.7500, geofenceRadiusM: 100, savedBy: admin._id, organization: orgId },
    { name: 'WeWork Connaught Place', address: 'Connaught Place, New Delhi, DL 110001', latitude: 28.6315, longitude: 77.2167, geofenceRadiusM: 100, savedBy: admin._id, organization: orgId },
    { name: 'Cafe Mocha (Powai)', address: 'Hiranandani Gardens, Mumbai, MH 400076', latitude: 19.1197, longitude: 72.9079, geofenceRadiusM: 30, savedBy: admin._id, organization: orgId },
    { name: 'GreenLeaf Warehouse', address: 'Sector 63, Noida, UP 201301', latitude: 28.6280, longitude: 77.3712, geofenceRadiusM: 150, savedBy: admin._id, organization: orgId },
  ]);
  console.log(`  → ${locations.length} locations`);

  console.log('Creating meetings...');
  const meetingsSpec = [
    {
      title: 'Q3 Strategy Review with TechNova',
      description: 'Quarterly review covering cloud migration roadmap and budget approval.',
      start: daysFromNow(-7, 10), end: daysFromNow(-7, 11, 30),
      status: 'completed', isUrgent: false, isFixed: true,
      client: 0, location: 1, organizer: admin._id,
      attendees: [{ u: 1, r: 'host', s: 'accepted' }, { u: 2, r: 'attendee', s: 'accepted' }, { u: 3, r: 'presenter', s: 'accepted' }],
      agenda: [{ title: 'Cloud migration update', durationMin: 20 }, { title: 'Budget approval', durationMin: 30 }, { title: 'Q&A', durationMin: 10 }],
      outcomeScore: 5, outcomeNotes: 'Budget approved. Migration to start in week 2.',
    },
    {
      title: 'Bright Retail — POS demo',
      description: 'Live demo of new POS integration.',
      start: daysFromNow(-5, 14), end: daysFromNow(-5, 15),
      status: 'completed', isUrgent: false, isFixed: false,
      client: 1, location: 0, organizer: admin._id,
      attendees: [{ u: 1, r: 'host', s: 'accepted' }, { u: 4, r: 'presenter', s: 'accepted' }],
      agenda: [{ title: 'Product walkthrough', durationMin: 30 }, { title: 'Pricing discussion', durationMin: 20 }],
      outcomeScore: 4, outcomeNotes: 'Demo went well. Awaiting decision next week.',
    },
    {
      title: 'Internal sprint planning',
      description: 'Sprint 14 planning and capacity allocation.',
      start: daysFromNow(-3, 11), end: daysFromNow(-3, 12),
      status: 'completed', isUrgent: false, isFixed: false,
      organizer: admin._id, location: 0,
      attendees: [{ u: 1, r: 'attendee', s: 'accepted' }, { u: 2, r: 'attendee', s: 'accepted' }, { u: 3, r: 'attendee', s: 'accepted' }, { u: 4, r: 'attendee', s: 'accepted' }, { u: 5, r: 'attendee', s: 'rejected', n: 'On leave' }],
      agenda: [{ title: 'Backlog grooming', durationMin: 30 }, { title: 'Capacity check', durationMin: 15 }, { title: 'Risks', durationMin: 15 }],
      outcomeScore: 4, outcomeNotes: 'Sprint goal locked. Story points: 42.',
    },
    {
      title: 'FinEdge intro call',
      description: 'Initial discovery call with FinEdge Capital CTO.',
      start: daysFromNow(-1, 16), end: daysFromNow(-1, 16, 30),
      status: 'rejected', isUrgent: false, isFixed: false,
      client: 2, organizer: admin._id,
      attendees: [{ u: 5, r: 'attendee', s: 'rejected', n: 'Conflict with another meeting' }],
      agenda: [{ title: 'Intros', durationMin: 10 }, { title: 'Needs assessment', durationMin: 20 }],
    },
    {
      title: 'Daily standup',
      description: 'Quick sync — blockers & priorities.',
      start: daysFromNow(0, 9, 30), end: daysFromNow(0, 9, 45),
      status: 'scheduled', isUrgent: false, isFixed: false,
      organizer: admin._id, location: 0,
      attendees: [{ u: 1, r: 'attendee', s: 'accepted' }, { u: 2, r: 'attendee', s: 'accepted' }, { u: 3, r: 'attendee', s: 'pending' }, { u: 4, r: 'attendee', s: 'accepted' }],
      agenda: [{ title: 'Yesterday', durationMin: 5 }, { title: 'Today', durationMin: 5 }, { title: 'Blockers', durationMin: 5 }],
    },
    {
      title: 'GreenLeaf Logistics — site visit',
      description: 'On-site warehouse audit and Q3 expansion discussion.',
      start: daysFromNow(0, 14), end: daysFromNow(0, 16),
      status: 'confirmed', isUrgent: true, isFixed: true,
      client: 3, location: 4, organizer: admin._id,
      attendees: [{ u: 1, r: 'host', s: 'accepted' }, { u: 5, r: 'attendee', s: 'accepted' }],
      agenda: [{ title: 'Warehouse walkthrough', durationMin: 45 }, { title: 'Expansion plan review', durationMin: 45 }, { title: 'Commercials', durationMin: 30 }],
    },
    {
      title: 'Pixel Studios — brand kickoff',
      description: 'Kickoff for the brand redesign engagement.',
      start: daysFromNow(1, 11), end: daysFromNow(1, 12),
      status: 'scheduled', isUrgent: false, isFixed: false,
      client: 4, location: 3, organizer: admin._id,
      attendees: [{ u: 4, r: 'host', s: 'pending' }, { u: 2, r: 'attendee', s: 'pending' }],
      agenda: [{ title: 'Goals', durationMin: 15 }, { title: 'Timeline', durationMin: 20 }, { title: 'Next steps', durationMin: 10 }],
    },
    {
      title: 'TechNova — migration sync',
      description: 'Weekly sync on cloud migration progress.',
      start: daysFromNow(2, 15), end: daysFromNow(2, 16),
      status: 'scheduled', isUrgent: false, isFixed: false,
      client: 0, location: 1, organizer: admin._id,
      attendees: [{ u: 1, r: 'host', s: 'accepted' }, { u: 3, r: 'presenter', s: 'accepted' }],
      agenda: [{ title: 'Week 1 status', durationMin: 20 }, { title: 'Risks/blockers', durationMin: 20 }, { title: 'Next milestones', durationMin: 20 }],
    },
    {
      title: 'Bright Retail — contract close',
      description: 'Final review of contract terms.',
      start: daysFromNow(3, 10), end: daysFromNow(3, 11),
      status: 'scheduled', isUrgent: true, isFixed: false,
      client: 1, location: 2, organizer: admin._id,
      attendees: [{ u: 5, r: 'host', s: 'pending' }, { u: 1, r: 'attendee', s: 'pending' }],
      agenda: [{ title: 'Contract walkthrough', durationMin: 30 }, { title: 'Signing logistics', durationMin: 15 }],
    },
    {
      title: 'Monthly all-hands',
      description: 'Company-wide updates and announcements.',
      start: daysFromNow(5, 16), end: daysFromNow(5, 17),
      status: 'scheduled', isUrgent: false, isFixed: false,
      organizer: admin._id, location: 0,
      attendees: team.map((u) => ({ u: team.indexOf(team.find(t => t._id.equals(u._id))) + 1, r: 'attendee', s: 'pending' })),
      agenda: [{ title: 'Wins this month', durationMin: 15 }, { title: 'Roadmap update', durationMin: 25 }, { title: 'Q&A', durationMin: 20 }],
    },
  ];

  const createdMeetings = [];
  for (const spec of meetingsSpec) {
    const m = await Meeting.create({
      title: spec.title,
      description: spec.description,
      startTime: spec.start,
      endTime: spec.end,
      status: spec.status,
      isUrgent: spec.isUrgent,
      isFixed: spec.isFixed,
      location: spec.location !== undefined ? locations[spec.location]._id : undefined,
      client: spec.client !== undefined ? clients[spec.client]._id : undefined,
      organizer: spec.organizer,
      organization: orgId,
      agenda: spec.agenda,
      outcomeScore: spec.outcomeScore,
      outcomeNotes: spec.outcomeNotes,
      completedAt: spec.status === 'completed' ? spec.end : undefined,
      attendees: spec.attendees.map((a) => ({
        user: allUsers[a.u]._id,
        role: a.r,
        rsvpStatus: a.s,
        rsvpNote: a.n,
      })),
    });
    createdMeetings.push(m);
  }
  console.log(`  → ${createdMeetings.length} meetings`);

  console.log('Creating reminders...');
  const intervals = [{ mins: 24 * 60, label: '1 day' }, { mins: 60, label: '1 hour' }, { mins: 10, label: '10 minutes' }];
  let reminderCount = 0;
  for (const m of createdMeetings) {
    if (m.status === 'rejected' || m.status === 'cancelled') continue;
    const userIds = new Set([m.organizer.toString(), ...m.attendees.map((a) => a.user.toString())]);
    for (const uid of userIds) {
      for (const i of intervals) {
        const at = new Date(m.startTime.getTime() - i.mins * 60 * 1000);
        const isPast = at.getTime() <= Date.now();
        await Reminder.create({
          meeting: m._id,
          user: uid,
          channel: 'in_app',
          scheduledAt: at,
          status: isPast ? 'sent' : 'pending',
          sentAt: isPast ? at : undefined,
          message: `Reminder: "${m.title}" starts in ${i.label}.`,
        });
        reminderCount++;
      }
    }
  }
  console.log(`  → ${reminderCount} reminders`);

  console.log('Creating action items...');
  const aiSpecs = [
    { m: 0, u: 1, desc: 'Send revised migration timeline to TechNova by EOD', due: daysFromNow(1, 18), status: 'open' },
    { m: 0, u: 2, desc: 'Confirm AWS budget allocation with finance', due: daysFromNow(2, 17), status: 'in_progress' },
    { m: 1, u: 4, desc: 'Share POS pricing sheet with Neha Kapoor', due: daysFromNow(-1, 17), status: 'completed' },
    { m: 1, u: 1, desc: 'Schedule follow-up demo for stakeholders', due: daysFromNow(4, 12), status: 'open' },
    { m: 2, u: 3, desc: 'Break down "Search v2" into stories', due: daysFromNow(0, 18), status: 'in_progress' },
    { m: 2, u: 2, desc: 'Investigate flaky CI tests on auth module', due: daysFromNow(-1, 12), status: 'open' },
    { m: 5, u: 5, desc: 'Draft warehouse expansion proposal', due: daysFromNow(3, 17), status: 'open' },
  ];
  let aiCount = 0;
  for (const a of aiSpecs) {
    await ActionItem.create({
      meeting: createdMeetings[a.m]._id,
      assignedTo: allUsers[a.u]._id,
      description: a.desc,
      dueDate: a.due,
      status: a.status,
      completedAt: a.status === 'completed' ? new Date() : undefined,
      createdBy: admin._id,
    });
    aiCount++;
  }
  console.log(`  → ${aiCount} action items`);

  console.log('Creating documents...');
  const docs = [
    {
      title: 'TechNova Q3 Strategy — MoM',
      type: 'mom',
      meeting: createdMeetings[0]._id,
      client: clients[0]._id,
      content: `# Minutes of Meeting\n\n**Date:** ${createdMeetings[0].startTime.toDateString()}\n\n**Attendees:** Anu (organizer), Rahul, Priya, Arjun, Aditya Verma (TechNova)\n\n**Decisions:**\n- Cloud migration to AWS approved\n- Budget: ₹85L approved for Phase 1\n- Timeline: 8 weeks starting next week\n\n**Action Items:**\n- [ ] Send revised migration timeline to TechNova by EOD (Rahul)\n- [ ] Confirm AWS budget allocation with finance (Priya)\n\n**Next Meeting:** Weekly sync starting next Tuesday`,
    },
    {
      title: 'Bright Retail POS — Agenda',
      type: 'agenda',
      meeting: createdMeetings[1]._id,
      client: clients[1]._id,
      content: `# Meeting Agenda — Bright Retail POS Demo\n\n1. Welcome and introductions — 5 min\n2. Product walkthrough — 30 min\n3. Q&A — 10 min\n4. Pricing discussion — 15 min`,
    },
    {
      title: 'Pixel Studios — Pre-Meeting Brief',
      type: 'brief',
      meeting: createdMeetings[6]._id,
      client: clients[4]._id,
      content: `# Pre-Meeting Brief — Pixel Studios Brand Redesign\n\n**Client:** Karan Joshi, Pixel Studios\n\n**Background:**\nPixel Studios is a 12-person creative agency based in Mumbai. They've been client for 2 years on smaller projects. This is their first major brand engagement with us.\n\n**Talking Points:**\n- Their current brand feels dated (last refresh 2019)\n- Budget range: ₹15-20L\n- Timeline: 10 weeks ideal, hard deadline 14 weeks (Q4 launch)\n\n**Risks:**\n- Karan has strong design opinions — be prepared\n- Internal stakeholders may push back on bold direction`,
    },
    {
      title: 'GreenLeaf — Follow-Up Email',
      type: 'follow_up',
      meeting: createdMeetings[5]._id,
      client: clients[3]._id,
      content: `# Follow-Up\n\nHi Anjali,\n\nThanks for hosting us at the Noida warehouse today. Quick summary of what we covered:\n\n- Current capacity: 12,000 sqft, target 22,000 by Q4\n- Tech stack upgrade needed for inventory mgmt\n- Commercials: we'll send a draft proposal by Friday\n\nNext step: I'll loop in our delivery lead and we'll get you a draft by Friday.\n\nBest regards,\nAnu`,
    },
    {
      title: 'Bright Retail — Proposal v2',
      type: 'proposal',
      meeting: createdMeetings[8]._id,
      client: clients[1]._id,
      content: `# Proposal — Bright Retail POS Integration\n\n**Client:** Bright Retail Pvt Ltd\n\n**Scope:**\n- Phase 1: POS hardware integration (4 weeks)\n- Phase 2: Inventory sync (3 weeks)\n- Phase 3: Loyalty program API (2 weeks)\n\n**Timeline:** 9 weeks total, starting mid-month\n\n**Pricing:**\n- Phase 1: ₹6L\n- Phase 2: ₹4.5L\n- Phase 3: ₹3L\n- Total: ₹13.5L (excluding taxes)`,
    },
    {
      title: 'Sprint 14 — Internal Notes',
      type: 'custom',
      meeting: createdMeetings[2]._id,
      content: `# Sprint 14 Notes\n\n**Goal:** Ship Search v2 + fix top 5 CI failures\n\n**Capacity:** 42 story points\n\n**Risks:**\n- Vikram on leave Tue-Thu\n- Dependency on infra team for Redis upgrade`,
    },
  ];
  for (const d of docs) {
    await Document.create({ ...d, organization: orgId, createdBy: admin._id });
  }
  console.log(`  → ${docs.length} documents`);

  // ─── Plans (admin panel → Plans tab; user panel → pricing/Plans page) ──────
  console.log('Creating plans...');
  const defaultPaymentSettings = {
    upiId: 'meetingapp@okhdfc',
    upiName: 'Meeting App',
    bankName: 'HDFC Bank',
    accountName: 'Meeting App Pvt Ltd',
    accountNumber: '50100123456789',
    ifsc: 'HDFC0000123',
    instructions: 'Pay via UPI / bank transfer and upload the screenshot. Access is granted once an admin approves the payment.',
  };
  const planSpecs = [
    { name: 'Starter', price: 0, duration: 'monthly', durationDays: 30, description: 'For individuals getting started', features: ['Up to 50 meetings / month', '1 user', 'In-app reminders', 'Basic reports'] },
    { name: 'Pro', price: 999, duration: 'monthly', durationDays: 30, description: 'For growing sales teams', features: ['Unlimited meetings', 'Up to 10 users', 'Leads & follow-ups', 'CSV export', 'Email reminders'] },
    { name: 'Business', price: 2499, duration: 'monthly', durationDays: 30, description: 'For established businesses', features: ['Everything in Pro', 'Unlimited users', 'Documents & proposals', 'Priority support', 'Custom branding'] },
    { name: 'Business (Yearly)', price: 24990, duration: 'yearly', durationDays: 365, description: 'Business plan billed yearly — 2 months free', features: ['Everything in Business', '2 months free', 'Annual billing'] },
  ];
  const plans = await Plan.insertMany(planSpecs.map((p) => ({
    ...p, currency: 'INR', isActive: true,
    paymentSettings: defaultPaymentSettings,
    organization: orgId, createdBy: admin._id,
  })));
  const proPlan = plans.find((p) => p.name === 'Pro');
  const bizPlan = plans.find((p) => p.name === 'Business');
  console.log(`  → ${plans.length} plans`);

  // ─── Payments (admin panel → Payments tab) ─────────────────────────────────
  // A mix of plan-purchase requests (some pending → admin can approve/reject)
  // and client invoices (paid / due / overdue).
  console.log('Creating payments...');
  const paymentSpecs = [
    { title: `Plan Purchase: ${proPlan.name}`, amount: proPlan.price, status: 'paid', method: 'upi', plan: proPlan._id, createdBy: team[1]._id, transactionRef: 'UPI-8842019', paidAt: daysFromNow(-12), payerNote: 'Paid via GPay' },
    { title: `Plan Purchase: ${bizPlan.name}`, amount: bizPlan.price, status: 'pending', method: 'upi', plan: bizPlan._id, createdBy: team[2]._id, transactionRef: 'UPI-9921773', payerNote: 'Uploaded payment screenshot, awaiting approval' },
    { title: `Plan Purchase: ${proPlan.name}`, amount: proPlan.price, status: 'pending', method: 'bank_transfer', plan: proPlan._id, createdBy: team[3]._id, transactionRef: 'NEFT-5523user', payerNote: 'Transferred from SBI a/c, ref attached' },
    { title: 'TechNova — Phase 1 invoice', amount: 850000, status: 'paid', method: 'bank_transfer', client: clients[0]._id, meeting: createdMeetings[0]._id, createdBy: admin._id, transactionRef: 'INV-2026-001', paidAt: daysFromNow(-4), notes: 'Cloud migration Phase 1 — 50% advance' },
    { title: 'Bright Retail — POS integration (advance)', amount: 300000, status: 'pending', method: 'other', client: clients[1]._id, createdBy: admin._id, dueDate: daysFromNow(6), notes: 'Awaiting PO confirmation', transactionRef: 'INV-2026-002' },
    { title: 'GreenLeaf — site audit fee', amount: 75000, status: 'pending', method: 'upi', client: clients[3]._id, createdBy: admin._id, dueDate: daysFromNow(-2), notes: 'Overdue — send reminder', transactionRef: 'INV-2026-003' },
    { title: 'Pixel Studios — brand kickoff retainer', amount: 200000, status: 'paid', method: 'upi', client: clients[4]._id, createdBy: admin._id, transactionRef: 'INV-2026-004', paidAt: daysFromNow(-1), notes: 'First retainer received' },
  ];
  for (const p of paymentSpecs) {
    await Payment.create({ currency: 'INR', ...p, organization: orgId });
  }
  console.log(`  → ${paymentSpecs.length} payments`);

  // ─── Lead options (source / priority dropdown values) ──────────────────────
  console.log('Creating lead options...');
  const sources = ['Website', 'Referral', 'Cold Call', 'LinkedIn', 'Walk-in', 'Trade Show'];
  const priorities = ['Low', 'Medium', 'High', 'Urgent'];
  await LeadOption.insertMany([
    ...sources.map((value) => ({ type: 'source', value, organization: orgId, createdBy: admin._id })),
    ...priorities.map((value) => ({ type: 'priority', value, organization: orgId, createdBy: admin._id })),
  ]);
  console.log(`  → ${sources.length + priorities.length} lead options`);

  // ─── Leads (user panel → Leads / Interested pool) ──────────────────────────
  console.log('Creating leads...');
  const leadSpecs = [
    { name: 'Manish Gupta', company: 'Zenith Textiles', email: 'manish@zenith.com', phone: '+91-9820011001', source: 'LinkedIn', priority: 'High', status: 'new', value: 120000, statusTags: ['pending'], nextFollowUpAt: hoursFromNow(20), assignedTo: 1, notes: 'Inbound from LinkedIn. Wants a demo of leads + reminders.',
      followUps: [{ note: '[note] First touch — sent intro deck', createdAt: hoursFromNow(-48) }] },
    { name: 'Ritika Shah', company: 'Aarav Exports', email: 'ritika@aaravexports.com', phone: '+91-9820011002', source: 'Referral', priority: 'Urgent', status: 'contacted', value: 250000, statusTags: ['contacted', 'interested'], lastContactedAt: hoursFromNow(-30), lastCallOutcome: 'answered', nextFollowUpAt: hoursFromNow(6), assignedTo: 2, notes: 'Referred by Aditya (TechNova). Hot lead.',
      followUps: [{ note: '[call] Spoke for 15 min, very interested', callOutcome: 'answered', doneAt: hoursFromNow(-30), createdAt: hoursFromNow(-30) }] },
    { name: 'Deepak Nair', company: 'Coastal Foods', email: 'deepak@coastalfoods.com', phone: '+91-9820011003', source: 'Cold Call', priority: 'Medium', status: 'qualified', value: 90000, statusTags: ['call_back'], lastContactedAt: hoursFromNow(-72), lastCallOutcome: 'callback', nextFollowUpAt: hoursFromNow(48), assignedTo: 3, notes: 'Budget confirmed, decision in 2 weeks.',
      followUps: [{ note: '[call] Asked to call back after their board meeting', callOutcome: 'callback', doneAt: hoursFromNow(-72), createdAt: hoursFromNow(-72) }] },
    { name: 'Sana Khan', company: 'Bloom Cosmetics', email: 'sana@bloom.com', phone: '+91-9820011004', source: 'Website', priority: 'High', status: 'proposal', value: 180000, statusTags: ['interested'], lastContactedAt: hoursFromNow(-20), nextFollowUpAt: hoursFromNow(72), assignedTo: 4, notes: 'Proposal v1 sent, awaiting feedback.',
      followUps: [{ note: '[email] Sent proposal v1', doneAt: hoursFromNow(-20), createdAt: hoursFromNow(-20) }] },
    { name: 'Harish Reddy', company: 'Vertex Infra', email: 'harish@vertex.com', phone: '+91-9820011005', source: 'Trade Show', priority: 'Medium', status: 'won', value: 320000, statusTags: ['success'], lastContactedAt: hoursFromNow(-120), assignedTo: 1, notes: 'Closed! Converting to client.',
      followUps: [{ note: '[note] Contract signed', doneAt: hoursFromNow(-120), createdAt: hoursFromNow(-120) }] },
    { name: 'Pooja Menon', company: 'Lotus Interiors', email: 'pooja@lotus.com', phone: '+91-9820011006', source: 'Walk-in', priority: 'Low', status: 'lost', value: 60000, statusTags: ['lost'], lastContactedAt: hoursFromNow(-200), lastCallOutcome: 'no_answer', assignedTo: 2, notes: 'Went with a competitor on price.',
      followUps: [{ note: '[call] No answer after 3 attempts', callOutcome: 'no_answer', doneAt: hoursFromNow(-200), createdAt: hoursFromNow(-200) }] },
    { name: 'Imran Sheikh', company: 'Skyline Realty', email: 'imran@skyline.com', phone: '+91-9820011007', source: 'Referral', priority: 'High', status: 'new', value: 140000, statusTags: ['pending'], nextFollowUpAt: hoursFromNow(-4), assignedTo: 3, notes: 'Follow-up overdue — call ASAP.',
      followUps: [] },
    { name: 'Kavya Pillai', company: 'BrightMind EdTech', email: 'kavya@brightmind.com', phone: '+91-9820011008', source: 'Website', priority: 'Medium', status: 'contacted', value: 110000, statusTags: ['contacted'], lastContactedAt: hoursFromNow(-50), lastCallOutcome: 'busy', nextFollowUpAt: hoursFromNow(28), assignedTo: 4, notes: 'Line was busy, retry tomorrow.',
      followUps: [{ note: '[call] Busy tone', callOutcome: 'busy', doneAt: hoursFromNow(-50), createdAt: hoursFromNow(-50) }] },
  ];
  const createdLeads = [];
  for (const spec of leadSpecs) {
    const lead = await Lead.create({
      name: spec.name, company: spec.company, email: spec.email, phone: spec.phone,
      source: spec.source, priority: spec.priority, status: spec.status, value: spec.value,
      notes: spec.notes, statusTags: spec.statusTags || [],
      nextFollowUpAt: spec.nextFollowUpAt, lastContactedAt: spec.lastContactedAt,
      lastCallOutcome: spec.lastCallOutcome,
      followUps: (spec.followUps || []).map((f) => ({ ...f, createdBy: admin._id })),
      assignedTo: allUsers[spec.assignedTo]._id,
      organization: orgId, createdBy: admin._id,
    });
    createdLeads.push(lead);
  }
  console.log(`  → ${createdLeads.length} leads`);

  // ─── Follow-ups (user panel → Follow-up page) ──────────────────────────────
  console.log('Creating follow-ups...');
  const fuSpecs = [
    { title: 'Call Ritika re: demo scheduling', lead: 1, contactName: 'Ritika Shah', contactPhone: '+91-9820011002', company: 'Aarav Exports', scheduledAt: hoursFromNow(6), mode: 'call', status: 'pending', notes: 'Hot lead — lock a demo slot.', assignedTo: 2,
      logs: [{ kind: 'called', text: 'Left voicemail, will retry', at: hoursFromNow(-2) }] },
    { title: 'Send proposal follow-up to Sana', lead: 3, contactName: 'Sana Khan', contactPhone: '+91-9820011004', company: 'Bloom Cosmetics', scheduledAt: hoursFromNow(72), mode: 'email', status: 'pending', notes: 'Check if she reviewed proposal v1.', assignedTo: 4, logs: [] },
    { title: 'Overdue: call Imran (Skyline)', lead: 6, contactName: 'Imran Sheikh', contactPhone: '+91-9820011007', company: 'Skyline Realty', scheduledAt: hoursFromNow(-4), mode: 'call', status: 'pending', notes: 'Past due — referral lead, prioritise.', assignedTo: 3, logs: [] },
    { title: 'Retry Kavya — line was busy', lead: 7, contactName: 'Kavya Pillai', contactPhone: '+91-9820011008', company: 'BrightMind EdTech', scheduledAt: hoursFromNow(28), mode: 'call', status: 'pending', assignedTo: 4, logs: [] },
    { title: 'TechNova migration check-in', client: 0, contactName: 'Aditya Verma', contactPhone: '+91-9810000001', company: 'TechNova Solutions', scheduledAt: hoursFromNow(-26), mode: 'meeting', status: 'completed', completedAt: hoursFromNow(-25), notes: 'Phase 1 on track.', assignedTo: 1,
      logs: [{ kind: 'met', text: 'Reviewed week-1 progress, no blockers', at: hoursFromNow(-25) }] },
    { title: 'Bright Retail pricing email', client: 1, contactName: 'Neha Kapoor', contactPhone: '+91-9810000002', company: 'Bright Retail Pvt Ltd', scheduledAt: hoursFromNow(-50), mode: 'email', status: 'completed', completedAt: hoursFromNow(-49), assignedTo: 2,
      logs: [{ kind: 'emailed', text: 'Sent pricing sheet', at: hoursFromNow(-49) }] },
    { title: 'Deepak (Coastal) callback after board meet', lead: 2, contactName: 'Deepak Nair', contactPhone: '+91-9820011003', company: 'Coastal Foods', scheduledAt: hoursFromNow(48), mode: 'call', status: 'pending', assignedTo: 3, logs: [] },
    { title: 'Pooja (Lotus) — closed lost', lead: 5, contactName: 'Pooja Menon', contactPhone: '+91-9820011006', company: 'Lotus Interiors', scheduledAt: hoursFromNow(-180), mode: 'call', status: 'cancelled', notes: 'Lead lost to competitor.', assignedTo: 2,
      logs: [{ kind: 'no_response', text: 'No response, marked lost', at: hoursFromNow(-180) }] },
  ];
  for (const f of fuSpecs) {
    await FollowUp.create({
      title: f.title,
      lead: f.lead !== undefined ? createdLeads[f.lead]._id : undefined,
      client: f.client !== undefined ? clients[f.client]._id : undefined,
      contactName: f.contactName, contactPhone: f.contactPhone, company: f.company,
      scheduledAt: f.scheduledAt, mode: f.mode, status: f.status,
      completedAt: f.completedAt, notes: f.notes,
      logs: (f.logs || []).map((l) => ({ ...l, createdBy: admin._id })),
      assignedTo: allUsers[f.assignedTo]._id,
      organization: orgId, createdBy: admin._id,
    });
  }
  console.log(`  → ${fuSpecs.length} follow-ups`);

  console.log('\n✅ Seed complete!\n');
  console.log('Summary:');
  console.log(`  Users:        ${1 + team.length} (1 admin + ${team.length} team)`);
  console.log(`  Clients:      ${clients.length}`);
  console.log(`  Locations:    ${locations.length}`);
  console.log(`  Meetings:     ${createdMeetings.length}`);
  console.log(`  Reminders:    ${reminderCount}`);
  console.log(`  Action items: ${aiCount}`);
  console.log(`  Documents:    ${docs.length}`);
  console.log(`  Plans:        ${plans.length}`);
  console.log(`  Payments:     ${paymentSpecs.length}`);
  console.log(`  Leads:        ${createdLeads.length}`);
  console.log(`  Follow-ups:   ${fuSpecs.length}`);
  console.log('\nTeam logins (password = demo1234):');
  team.forEach((u) => console.log(`  ${u.email}  (${u.role})`));

  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
