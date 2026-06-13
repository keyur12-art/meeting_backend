const router = require('express').Router();
const asyncHandler = require('express-async-handler');
const crypto = require('crypto');
const { isValidObjectId } = require('mongoose');
const Payment = require('../collections/Payment');
const Plan = require('../collections/Plan');
const User = require('../collections/User');
const { authRequired, requireRole } = require('../middleware/auth');
const { ok, created, fail } = require('../utilities/response');
const { queuePlan } = require('../utilities/subscription');

// Lazy-load razorpay so server doesn't crash if package isn't installed yet
let Razorpay = null;
let razorpay = null;
try {
  Razorpay = require('razorpay');
  if (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) {
    razorpay = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });
    console.log('✓ Razorpay initialized');
  } else {
    console.warn('⚠ Razorpay keys not set in .env (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET)');
  }
} catch (e) {
  console.warn('⚠ Razorpay package not installed. Run: npm install razorpay');
}

const DURATION_DAYS = { monthly: 30, quarterly: 90, yearly: 365, one_time: 365 };

// Limit a payment lookup to the caller. Admins can touch any payment; everyone
// else is scoped to their org (or their own records when they have no org).
function paymentScope(req) {
  if (req.user.role === 'admin') return {};
  if (req.user.organization) return { organization: req.user.organization };
  return { createdBy: req.user._id };
}

// Public config endpoint (no auth needed — just tells frontend if Razorpay is configured)
router.get('/config', (req, res) => {
  return ok(res, {
    razorpayConfigured: !!razorpay,
    demoMode: !razorpay,
  });
});

// ─── Razorpay webhook (optional) ─────────────────────────────────────────────
// Public (no JWT) — authenticated by the X-Razorpay-Signature header which is an
// HMAC-SHA256 of the raw body using RAZORPAY_WEBHOOK_SECRET. Handles the
// 'payment.captured' event as a server-to-server fallback in case the browser
// never reaches /verify (user closed the tab, network drop, etc).
router.post('/webhook', asyncHandler(async (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  // Webhook is an optional feature. If no secret is configured it's simply
  // turned off — acknowledge with 200 (so Razorpay won't retry) instead of a 500.
  if (!secret) return ok(res, { received: true, configured: false, note: 'Webhook not configured — skipped' });

  const signature = req.headers['x-razorpay-signature'];
  const expected = crypto
    .createHmac('sha256', secret)
    .update(req.rawBody || Buffer.from(JSON.stringify(req.body)))
    .digest('hex');
  if (!signature || signature !== expected) {
    return fail(res, 400, 'Invalid webhook signature');
  }

  const event = req.body?.event;
  // Only act on a successful capture; ack everything else so Razorpay stops retrying.
  if (event === 'payment.captured' || event === 'order.paid') {
    const entity = req.body?.payload?.payment?.entity || req.body?.payload?.order?.entity || {};
    const orderId = entity.order_id || entity.id;
    if (orderId) {
      const payment = await Payment.findOne({ transactionRef: orderId }).populate('plan');
      if (payment && payment.status !== 'paid') {
        payment.status = 'paid';
        payment.paidAt = new Date();
        payment.payerNote = `Razorpay webhook: ${entity.id || event}`;
        await payment.save();
        if (payment.createdBy) {
          const user = await User.findById(payment.createdBy);
          if (user) { queuePlan(user, payment.plan); await user.save(); }
        }
      }
    }
  }

  // Always 200 so Razorpay marks the webhook delivered.
  return ok(res, { received: true });
}));

router.use(authRequired);

router.get('/', asyncHandler(async (req, res) => {
  const filter = {};
  const isAdmin = req.user.role === 'admin';
  if (!isAdmin) {
    if (req.user.organization) filter.organization = req.user.organization;
    else filter.createdBy = req.user._id;
  }
  if (req.query.status) filter.status = req.query.status;
  if (req.query.client) filter.client = req.query.client;
  if (req.query.mine === 'true') filter.createdBy = req.user._id;
  const list = await Payment.find(filter)
    .populate('client', 'name company')
    .populate('meeting', 'title startTime')
    .populate('plan', 'name price duration durationDays')
    .populate('createdBy', 'name email')
    .sort({ createdAt: -1 })
    .limit(500);
  return ok(res, list);
}));

router.post('/', asyncHandler(async (req, res) => {
  const {
    title, amount, currency, status, method,
    meeting, client, plan, dueDate, notes,
    transactionRef, screenshotUrl, payerNote,
  } = req.body;
  if (!title || amount === undefined) return fail(res, 400, 'title and amount required');
  const p = await Payment.create({
    title, amount, currency, status, method,
    meeting: meeting || undefined,
    client: client || undefined,
    plan: plan || undefined,
    transactionRef: transactionRef || undefined,
    screenshotUrl: screenshotUrl || undefined,
    payerNote: payerNote || undefined,
    dueDate: dueDate || undefined,
    notes,
    organization: req.user.organization,
    createdBy: req.user._id,
  });
  return created(res, p);
}));

router.put('/:id', asyncHandler(async (req, res) => {
  // Fields a normal user may edit on their own/org payment.
  const userFields = [
    'title', 'amount', 'currency', 'method',
    'meeting', 'client', 'plan', 'dueDate', 'notes',
    'screenshotUrl', 'payerNote',
  ];
  // Payment-integrity fields — only an admin may change these. Otherwise a user
  // could flip their own pending payment to "paid" or forge an admin note.
  const adminFields = ['status', 'paidAt', 'transactionRef', 'adminNote'];
  const allowed = req.user.role === 'admin' ? [...userFields, ...adminFields] : userFields;
  const update = {};
  for (const k of allowed) if (req.body[k] !== undefined) update[k] = req.body[k];
  if (update.status === 'paid' && !update.paidAt) update.paidAt = new Date();
  const p = await Payment.findOneAndUpdate({ _id: req.params.id, ...paymentScope(req) }, update, { new: true })
    .populate('client', 'name company')
    .populate('meeting', 'title startTime')
    .populate('plan', 'name price duration durationDays');
  if (!p) return fail(res, 404, 'Payment not found');
  return ok(res, p);
}));

// Admin: approve a plan-purchase payment -> activate user's subscription
router.post('/:id/approve', requireRole('admin'), asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.id).populate('plan');
  if (!payment) return fail(res, 404, 'Payment not found');
  if (payment.status === 'paid') return fail(res, 400, 'Already approved');

  payment.status = 'paid';
  payment.paidAt = new Date();
  if (req.body.adminNote) payment.adminNote = req.body.adminNote;
  await payment.save();

  let subscriptionEndsAt;
  if (payment.createdBy) {
    const user = await User.findById(payment.createdBy);
    if (user) {
      // Queue the plan — starts now or after the user's current plan ends.
      ({ endsAt: subscriptionEndsAt } = queuePlan(user, payment.plan, req.body.durationDays));
      await user.save();
    }
  }

  return ok(res, { payment, subscriptionEndsAt });
}));

// Admin: reject
router.post('/:id/reject', requireRole('admin'), asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.id);
  if (!payment) return fail(res, 404, 'Payment not found');
  // An already-approved payment has its subscription queued/active — rejecting it
  // would leave the user subscribed while the ledger shows "rejected".
  if (payment.status === 'paid') return fail(res, 400, 'Cannot reject an already-approved payment');
  payment.status = 'rejected';
  if (req.body.adminNote) payment.adminNote = req.body.adminNote;
  await payment.save();
  return ok(res, payment);
}));

// ─── DEMO payment (used when Razorpay keys not configured) ────────────────
router.post('/demo-pay', asyncHandler(async (req, res) => {
  const { planId } = req.body;
  if (!planId || !isValidObjectId(planId)) return fail(res, 400, 'A valid planId is required');

  const plan = await Plan.findById(planId);
  if (!plan) return fail(res, 404, 'Plan not found');

  const payment = await Payment.create({
    title: `[DEMO] Plan Purchase: ${plan.name}`,
    amount: plan.price,
    currency: plan.currency || 'INR',
    status: 'paid',
    method: 'other',
    plan: plan._id,
    transactionRef: `DEMO_${Date.now()}`,
    paidAt: new Date(),
    payerNote: 'Demo payment — no real money charged',
    organization: req.user.organization,
    createdBy: req.user._id,
  });

  const user = await User.findById(req.user._id);
  if (!user) return fail(res, 404, 'User not found');
  const { endsAt: subscriptionEndsAt } = queuePlan(user, plan);
  await user.save();

  return ok(res, { success: true, payment, subscriptionEndsAt });
}));

// ─── Razorpay flow ─────────────────────────────────────────────────────────

// Create a Razorpay order for a plan purchase
router.post('/order', asyncHandler(async (req, res) => {
  if (!Razorpay) return fail(res, 500, 'Razorpay package not installed. Run: npm install razorpay');
  if (!razorpay) return fail(res, 500, 'Razorpay keys not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in .env');
  const { planId } = req.body;
  if (!planId || !isValidObjectId(planId)) return fail(res, 400, 'A valid planId is required');

  const plan = await Plan.findById(planId);
  if (!plan) return fail(res, 404, 'Plan not found');
  if (!plan.isActive) return fail(res, 400, 'Plan is not active');

  const amountPaise = Math.round(plan.price * 100);
  const receipt = `plan_${plan._id.toString().slice(-10)}_${Date.now().toString().slice(-8)}`;

  const order = await razorpay.orders.create({
    amount: amountPaise,
    currency: plan.currency || 'INR',
    receipt,
    notes: {
      planId: plan._id.toString(),
      planName: plan.name,
      userId: req.user._id.toString(),
    },
  });

  // Record the purchase as PENDING — do NOT mark it paid or activate the plan
  // here. Activation happens only after the payment is verified (/verify) or the
  // Razorpay webhook confirms capture. Otherwise anyone could get premium just by
  // creating an order without ever paying.
  const payment = await Payment.create({
    title: `Plan Purchase: ${plan.name}`,
    amount: plan.price,
    currency: plan.currency || 'INR',
    status: 'pending',
    method: 'card',
    plan: plan._id,
    transactionRef: order.id,
    organization: req.user.organization,
    createdBy: req.user._id,
  });

  return ok(res, {
    orderId: order.id,
    amount: order.amount,
    currency: order.currency,
    keyId: process.env.RAZORPAY_KEY_ID,
    paymentId: payment._id,
    plan: { _id: plan._id, name: plan.name, price: plan.price, duration: plan.duration },
  });
}));

// Verify Razorpay signature and activate subscription
router.post('/verify', asyncHandler(async (req, res) => {
  if (!process.env.RAZORPAY_KEY_SECRET) return fail(res, 500, 'Razorpay key secret not configured');
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return fail(res, 400, 'Missing Razorpay payment details');
  }

  // Verify signature
  const body = `${razorpay_order_id}|${razorpay_payment_id}`;
  const expectedSignature = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(body)
    .digest('hex');

  if (expectedSignature !== razorpay_signature) {
    return fail(res, 400, 'Invalid signature - payment verification failed');
  }

  // Find the payment record by order id.
  const payment = await Payment.findOne({ transactionRef: razorpay_order_id }).populate('plan');
  if (!payment) return fail(res, 404, 'Payment record not found');

  // Mark paid now that the signature is verified, then activate the plan — but
  // only once (idempotent), so a repeated /verify doesn't queue the plan twice.
  const alreadyPaid = payment.status === 'paid';
  payment.payerNote = `Razorpay Payment ID: ${razorpay_payment_id}`;
  if (!payment.paidAt) payment.paidAt = new Date();
  payment.status = 'paid';
  await payment.save();

  let subscriptionEndsAt;
  if (!alreadyPaid && payment.createdBy) {
    const user = await User.findById(payment.createdBy);
    if (user) {
      ({ endsAt: subscriptionEndsAt } = queuePlan(user, payment.plan));
      await user.save();
    }
  }

  return ok(res, { success: true, payment, subscriptionEndsAt });
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const deleted = await Payment.findOneAndDelete({ _id: req.params.id, ...paymentScope(req) });
  if (!deleted) return fail(res, 404, 'Payment not found');
  return ok(res, { id: req.params.id });
}));

module.exports = router;
