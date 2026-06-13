const cron = require('node-cron');
const Reminder = require('../collections/Reminder');
const Notification = require('../collections/Notification');
const Meeting = require('../collections/Meeting');

async function processDueReminders() {
  const due = await Reminder.find({
    status: 'pending',
    scheduledAt: { $lte: new Date() },
  }).limit(200);

  for (const r of due) {
    try {
      const meeting = await Meeting.findById(r.meeting);
      if (!meeting || ['cancelled', 'rejected'].includes(meeting.status)) {
        r.status = 'cancelled';
        await r.save();
        continue;
      }

      await Notification.create({
        user: r.user,
        type: 'reminder',
        title: `Reminder: ${meeting.title}`,
        body: r.message || `Your meeting "${meeting.title}" is coming up`,
        payload: { meetingId: r.meeting, reminderId: r._id, channel: r.channel },
      });

      r.status = 'sent';
      r.sentAt = new Date();
      r.attempts += 1;
      await r.save();
    } catch (err) {
      r.attempts += 1;
      r.status = r.attempts >= 3 ? 'failed' : 'pending';
      await r.save();
      console.error('Reminder failed', r._id, err.message);
    }
  }
}

function startReminderScheduler() {
  cron.schedule('* * * * *', () => {
    processDueReminders().catch((e) => console.error('Scheduler error', e));
  });
  console.log('Reminder scheduler started (every 1 min)');
}

module.exports = { startReminderScheduler, processDueReminders };
