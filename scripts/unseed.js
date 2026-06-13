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
const Plan = require('../collections/Plan');
const Payment = require('../collections/Payment');

const ADMIN_EMAIL = process.argv[2] || 'admin@test.com';

// Removes all the demo data created by scripts/seed.js for one org — leaving the
// admin user and the organization itself intact (a clean, empty org).
async function run() {
  await connectDB();
  const admin = await User.findOne({ email: ADMIN_EMAIL.toLowerCase() });
  if (!admin) {
    console.error(`Admin user ${ADMIN_EMAIL} not found.`);
    process.exit(1);
  }
  if (!admin.organization) {
    console.error('Admin has no organization linked.');
    process.exit(1);
  }
  const orgId = admin.organization;
  console.log(`Removing demo data for org ${orgId} (admin: ${admin.email})`);

  // Collect the org's meeting / user ids so we can clean up the collections that
  // aren't org-scoped in their schema (reminders, action items, notifications).
  const orgMeetingIds = (await Meeting.find({ organization: orgId }).select('_id')).map((m) => m._id);
  const teamUserIds = (await User.find({ organization: orgId, _id: { $ne: admin._id } }).select('_id')).map((u) => u._id);
  const seededUserIds = [admin._id, ...teamUserIds];

  const results = {};
  results.reminders = (await Reminder.deleteMany({ $or: [{ meeting: { $in: orgMeetingIds } }, { user: { $in: seededUserIds } }] })).deletedCount;
  results.notifications = (await Notification.deleteMany({ user: { $in: seededUserIds } })).deletedCount;
  results.actionItems = (await ActionItem.deleteMany({ $or: [{ meeting: { $in: orgMeetingIds } }, { assignedTo: { $in: seededUserIds } }, { createdBy: { $in: seededUserIds } }] })).deletedCount;

  results.payments = (await Payment.deleteMany({ organization: orgId })).deletedCount;
  results.plans = (await Plan.deleteMany({ organization: orgId })).deletedCount;
  results.followUps = (await FollowUp.deleteMany({ organization: orgId })).deletedCount;
  results.leadOptions = (await LeadOption.deleteMany({ organization: orgId })).deletedCount;
  results.leads = (await Lead.deleteMany({ organization: orgId })).deletedCount;
  results.documents = (await Document.deleteMany({ organization: orgId })).deletedCount;
  results.meetings = (await Meeting.deleteMany({ organization: orgId })).deletedCount;
  results.locations = (await Location.deleteMany({ organization: orgId })).deletedCount;
  results.clients = (await Client.deleteMany({ organization: orgId })).deletedCount;
  // Delete the seeded team users last (admin is preserved).
  results.teamUsers = (await User.deleteMany({ organization: orgId, _id: { $ne: admin._id } })).deletedCount;

  console.log('\n✅ Demo data removed.\n');
  console.log('Deleted:');
  for (const [k, v] of Object.entries(results)) console.log(`  ${k.padEnd(14)} ${v}`);
  console.log(`\nKept: admin user (${admin.email}) and the organization.`);

  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
