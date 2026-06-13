const DURATION_DAYS = { monthly: 30, quarterly: 90, yearly: 365, one_time: 365 };

function planDays(plan, fallbackDays) {
  return (plan && (plan.durationDays || DURATION_DAYS[plan.duration])) || fallbackDays || 30;
}

// Queue a plan onto the user's schedule. If a window is still in the future the
// new plan starts right after it (back-to-back); otherwise it starts now. So a
// user who buys 2 plans gets the first active now and the second starting when
// the first ends. Mutates `user` (caller must save). Returns { startsAt, endsAt }.
function queuePlan(user, plan, days) {
  const now = new Date();
  const d = days || planDays(plan);
  const schedule = user.planSchedule || [];

  // Start after the latest still-future window, else now.
  let startsAt = now;
  for (const s of schedule) {
    if (s.endsAt && new Date(s.endsAt) > startsAt) startsAt = new Date(s.endsAt);
  }
  const endsAt = new Date(startsAt.getTime() + d * 24 * 60 * 60 * 1000);

  schedule.push({ plan: (plan && plan._id) || plan, startsAt, endsAt });
  user.planSchedule = schedule;
  refreshSubscription(user);
  return { startsAt, endsAt };
}

// Recompute the currently-active plan + status from the schedule based on now.
// Call this on reads so a queued plan auto-activates when the previous expires.
function refreshSubscription(user) {
  const schedule = user.planSchedule || [];
  if (!schedule.length) return;
  const now = new Date();

  let overallEnd = null;
  let current = null;
  for (const s of schedule) {
    const sa = s.startsAt ? new Date(s.startsAt) : null;
    const ea = s.endsAt ? new Date(s.endsAt) : null;
    if (ea && (!overallEnd || ea > overallEnd)) overallEnd = ea;
    if (sa && ea && sa <= now && now < ea) current = s;
  }

  user.subscriptionEndsAt = overallEnd;
  if (current) {
    user.activePlan = current.plan;
    user.subscriptionStatus = 'active';
  } else if (overallEnd && now < overallEnd) {
    user.subscriptionStatus = 'active'; // guard for gaps (shouldn't occur — windows are back-to-back)
  } else {
    user.subscriptionStatus = 'expired';
    user.activePlan = undefined;
  }
}

module.exports = { queuePlan, refreshSubscription, planDays, DURATION_DAYS };
