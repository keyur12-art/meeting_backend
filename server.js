require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const swaggerUi = require('swagger-ui-express');
const swaggerJsdoc = require('swagger-jsdoc');

const connectDB = require('./db/db');
const errorHandler = require('./middleware/errorHandler');
const { startReminderScheduler } = require('./services/reminderScheduler');

const authRoutes = require('./routes/auth.routes');
const userRoutes = require('./routes/users.routes');
const meetingRoutes = require('./routes/meetings.routes');
const locationRoutes = require('./routes/locations.routes');
const clientRoutes = require('./routes/clients.routes');
const leadRoutes = require('./routes/leads.routes');
const followUpRoutes = require('./routes/followups.routes');
const leadOptionRoutes = require('./routes/leadOptions.routes');
const notificationRoutes = require('./routes/notifications.routes');
const adminRoutes = require('./routes/admin.routes');
const paymentRoutes = require('./routes/payments.routes');
const planRoutes = require('./routes/plans.routes');
const documentRoutes = require('./routes/documents.routes');
const reminderRoutes = require('./routes/reminders.routes');
const reportRoutes = require('./routes/reports.routes');

const app = express();

app.use(cors({ origin: '*', credentials: false }));
// Capture the raw request body so webhook handlers (e.g. Razorpay) can verify
// the HMAC signature against the exact bytes that were sent.
app.use(express.json({ limit: '5mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
app.use(morgan('dev'));

// Serve uploaded files (avatars, etc.)
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.get('/api/v1/health', (req, res) => {
  res.json({ data: { status: 'ok', time: new Date().toISOString() }, meta: {}, error: null });
});

const swaggerSpec = swaggerJsdoc({
  definition: {
    openapi: '3.0.0',
    info: { title: 'Meeting App API', version: '1.0.0', description: 'Meeting App REST API docs' },
    servers: [
      { url: '/api/v1', description: 'Same host as the docs (recommended)' },
      { url: 'http://localhost:5000/api/v1', description: 'Local' },
      { url: 'http://192.168.1.5:5000/api/v1', description: 'LAN' },
    ],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      },
      schemas: {
        // Every error response from the API uses this envelope shape.
        Error: {
          type: 'object',
          properties: {
            data: { type: 'object', nullable: true, example: null },
            meta: { type: 'object', example: {} },
            error: {
              type: 'object',
              properties: {
                message: { type: 'string', example: 'Invalid credentials' },
                details: { type: 'array', items: { type: 'string' }, nullable: true },
              },
            },
          },
        },
      },
      responses: {
        // Reusable error response so the { error: { message } } shape and a
        // sample message show up in the docs for every endpoint that uses it.
        Err: {
          description: 'Error — body is { data: null, meta: {}, error: { message } }',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
        },
      },
    },
    security: [{ bearerAuth: [] }],
    tags: [
      { name: 'Auth' }, { name: 'Meetings' },
      { name: 'Follow-up', description: 'Dedicated follow-up endpoints' },
      { name: 'Leads' },
      { name: 'Clients' }, { name: 'Notifications' }, { name: 'Admin' },
      { name: 'Users' },
      { name: 'Payments', description: 'Payments & Razorpay subscription checkout' },
      { name: 'Plans' }, { name: 'Reports' },
    ],
    paths: {
      '/auth/register': {
        post: { tags: ['Auth'], summary: 'Register user', security: [], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' }, email: { type: 'string' }, password: { type: 'string' }, phone: { type: 'string' }, organizationName: { type: 'string' } }, required: ['name','email','password'] } } } }, responses: { 200: { description: 'OK — returns token + user' }, 409: { description: 'Email already in use' } } },
      },
      '/auth/login': {
        post: { tags: ['Auth'], summary: 'User login', security: [], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { email: { type: 'string' }, password: { type: 'string' } }, required: ['email','password'] } } } }, responses: { 200: { description: 'OK' } } },
      },
      '/auth/admin/login': {
        post: { tags: ['Auth'], summary: 'Admin login', security: [], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { email: { type: 'string' }, password: { type: 'string' } }, required: ['email','password'] } } } }, responses: { 200: { description: 'OK' } } },
      },
      '/auth/me': {
        get: { tags: ['Auth'], summary: 'Get current user', responses: { 200: { description: 'OK' } } },
      },
      '/auth/logout': {
        post: { tags: ['Auth'], summary: 'Logout current user', responses: { 200: { description: 'OK' } } },
      },
      '/auth/forgot-password': {
        post: { tags: ['Auth'], summary: 'Request password-reset OTP (returns the OTP)', security: [], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { email: { type: 'string' } }, required: ['email'] } } } }, responses: { 200: { description: 'OK — returns { sent, otp }' }, 404: { description: 'No account found' } } },
      },
      '/auth/change-password': {
        post: { tags: ['Auth'], summary: 'Change password', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { currentPassword: { type: 'string' }, newPassword: { type: 'string' } }, required: ['currentPassword','newPassword'] } } } }, responses: { 200: { description: 'OK' } } },
      },
      '/auth/profile': {
        put: {
          tags: ['Auth'],
          summary: 'Update own profile (JSON or multipart with avatar file)',
          requestBody: {
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    phone: { type: 'string' },
                    avatar: { type: 'string', format: 'binary', description: 'Profile image (png/jpg/webp/gif, max 5MB)' },
                  },
                },
              },
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    phone: { type: 'string' },
                    avatarUrl: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: { 200: { description: 'OK — returns updated user' }, 401: { description: 'No token provided' } },
        },
      },
      '/auth/otp/verify': {
        post: { tags: ['Auth'], summary: 'Verify OTP (optional password resets it)', security: [], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { email: { type: 'string' }, otp: { type: 'string' }, password: { type: 'string', description: 'Optional. When provided, the OTP is consumed and this becomes the new password.' } }, required: ['email','otp'] } } } }, responses: { 200: { description: 'OK — { verified: true } (with password also: password updated)' }, 400: { description: 'Invalid/expired OTP' } } },
      },
      '/auth/resend-otp': {
        post: { tags: ['Auth'], summary: 'Resend password-reset OTP', security: [], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { email: { type: 'string' } }, required: ['email'] } } } }, responses: { 200: { description: 'OK — { sent: true, otp }' }, 404: { description: 'No account found' } } },
      },
      '/meetings': {
        get: { tags: ['Meetings'], summary: 'List meetings', parameters: [{ name: 'mine', in: 'query', schema: { type: 'boolean' } }, { name: 'status', in: 'query', schema: { type: 'string' } }, { name: 'from', in: 'query', schema: { type: 'string' } }, { name: 'to', in: 'query', schema: { type: 'string' } }, { name: 'client', in: 'query', schema: { type: 'string' } }, { name: 'clientPhone', in: 'query', schema: { type: 'string' } }, { name: 'titlePrefix', in: 'query', schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer' } }, { name: 'compact', in: 'query', schema: { type: 'boolean' } }, { name: 'includeChildren', in: 'query', schema: { type: 'boolean' } }], responses: { 200: { description: 'OK' } } },
        post: { tags: ['Meetings'], summary: 'Create meeting', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: {
          title: { type: 'string', example: 'Demo call with Mitali' },
          startTime: { type: 'string', format: 'date-time', description: 'Full date + time in ISO 8601 (UTC). Format: YYYY-MM-DDTHH:mm:ssZ. e.g. 2026-06-10T10:00:00Z = 10 Jun 2026, 3:30 PM IST.', example: '2026-06-10T10:00:00.000Z' },
          mode: { type: 'string', enum: ['online', 'offline'], description: 'online = video call, offline = in-person', example: 'online' },
          meetingLink: { type: 'string', description: 'Video link — used when mode = online', example: 'https://meet.google.com/abc-defg-hij' },
          meetingLocation: { type: 'string', description: 'Address — used when mode = offline', example: '4th floor, Acme Tower, Surat' },
          timezone: { type: 'string', example: 'Asia/Kolkata' },
          clientName: { type: 'string', example: 'Mitali' },
          clientPhone: { type: 'string', example: '7890987890' },
          company: { type: 'string', example: 'Acme Corp' },
          isFixed: { type: 'boolean', example: false },
          recurrenceRule: { type: 'string', example: 'FREQ=WEEKLY;COUNT=4' },
        }, required: ['title','startTime'] } } } }, responses: { 201: { description: 'Created' }, 400: { description: 'title and startTime required / Invalid startTime' } } },
      },
      '/meetings/today': {
        get: { tags: ['Meetings'], summary: 'Today meetings', responses: { 200: { description: 'OK' } } },
      },
      '/meetings/{id}': {
        get: { tags: ['Meetings'], summary: 'Get meeting', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } },
        put: { tags: ['Meetings'], summary: 'Update meeting', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { title: { type: 'string' }, description: { type: 'string' }, startTime: { type: 'string', format: 'date-time', example: '2026-06-10T11:00:00.000Z' }, timezone: { type: 'string' }, location: { type: 'string', description: 'Location id' }, client: { type: 'string', description: 'Client id' }, attendees: { type: 'array', items: { type: 'string', description: 'User id' } }, agenda: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, durationMin: { type: 'integer' }, notes: { type: 'string' } } } }, isFixed: { type: 'boolean' }, isUrgent: { type: 'boolean' }, recurrenceRule: { type: 'string', example: 'FREQ=WEEKLY;COUNT=4' }, status: { type: 'string', enum: ['scheduled','confirmed','in_progress','completed','rejected','cancelled'] }, outcomeScore: { type: 'integer', minimum: 1, maximum: 5 }, outcomeNotes: { type: 'string' } } } } } }, responses: { 200: { description: 'OK — returns updated meeting' }, 400: { description: 'Fixed meeting cannot be rescheduled' }, 403: { description: 'Not allowed to modify this meeting' }, 404: { description: 'Meeting not found' } } },
        delete: { tags: ['Meetings'], summary: 'Cancel meeting', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } },
      },
      '/clients': {
        get: { tags: ['Clients'], summary: 'List clients', parameters: [{ name: 'q', in: 'query', schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } },
        post: { tags: ['Clients'], summary: 'Create client', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' }, company: { type: 'string' }, email: { type: 'string' }, phone: { type: 'string' }, notes: { type: 'string' } }, required: ['name'] } } } }, responses: { 201: { description: 'Created' } } },
      },
      '/clients/{id}': {
        get: { tags: ['Clients'], summary: 'Get client', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } },
        put: { tags: ['Clients'], summary: 'Update client', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: {
          name: { type: 'string', example: 'Ram Patel' },
          company: { type: 'string', example: 'Acme Corp' },
          email: { type: 'string', example: 'ram@example.com' },
          phone: { type: 'string', example: '9876543210' },
          crmRef: { type: 'string', example: 'CRM-1024' },
          notes: { type: 'string', example: 'VIP client' },
          status: { type: 'string', enum: ['lead', 'client'], example: 'client' },
          customFields: { type: 'object', example: { industry: 'IT' } },
        } } } } }, responses: { 200: { description: 'OK — updated client' }, 400: { description: 'Invalid status' }, 404: { description: 'Client not found' } } },
        delete: { tags: ['Clients'], summary: 'Delete client', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } },
      },
      '/clients/{id}/meetings': {
        get: { tags: ['Clients'], summary: 'Client meeting history', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } },
      },
      '/follow-ups': {
        get: { tags: ['Follow-up'], summary: 'List follow-ups', parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending','completed','cancelled'] }, description: 'Filter by status' },
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Search title/contact/company/phone' },
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date-time' }, description: 'scheduledAt >= from' },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date-time' }, description: 'scheduledAt <= to' },
        ], responses: { 200: { description: 'OK — { items: [...], counts: { pending, completed, cancelled } }' } } },
        post: { tags: ['Follow-up'], summary: 'Create a follow-up', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: {
          title: { type: 'string', example: 'Follow up with John' },
          client: { type: 'string', description: 'Client id (optional)' },
          lead: { type: 'string', description: 'Lead id (optional)' },
          meeting: { type: 'string', description: 'Meeting id (optional)' },
          contactName: { type: 'string', example: 'John Doe' },
          contactPhone: { type: 'string', example: '9876543210' },
          company: { type: 'string', example: 'Acme Corp' },
          scheduledAt: { type: 'string', format: 'date-time', example: '2026-06-10T10:00:00.000Z' },
          mode: { type: 'string', enum: ['call','email','sms','meeting','whatsapp','online','offline','other'], example: 'call' },
          notes: { type: 'string', example: '' },
          status: { type: 'string', enum: ['pending','completed','cancelled'], example: 'pending' },
          assignedTo: { type: 'string', description: 'User id (optional)' },
        } } } } }, responses: { 201: { description: 'Created' }, 400: { description: 'Need a title or contact/client/lead' } } },
      },
      '/follow-ups/{id}': {
        get: { tags: ['Follow-up'], summary: 'Get a follow-up', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 404: { description: 'Follow-up not found' } } },
        patch: { tags: ['Follow-up'], summary: 'Update a follow-up (date/mode/notes/status/completedAt …)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: {
          title: { type: 'string' },
          contactName: { type: 'string' },
          contactPhone: { type: 'string' },
          company: { type: 'string' },
          scheduledAt: { type: 'string', format: 'date-time', example: '2026-06-11T09:00:00.000Z' },
          mode: { type: 'string', enum: ['call','email','sms','meeting','whatsapp','online','offline','other'] },
          notes: { type: 'string' },
          status: { type: 'string', enum: ['pending','completed','cancelled'] },
          completedAt: { type: 'string', format: 'date-time' },
          assignedTo: { type: 'string', description: 'User id' },
        } } } } }, responses: { 200: { description: 'OK — updated follow-up' }, 404: { description: 'Follow-up not found' } } },
        delete: { tags: ['Follow-up'], summary: 'Delete a follow-up', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 404: { description: 'Follow-up not found' } } },
      },
      '/follow-ups/{id}/logs': {
        post: { tags: ['Follow-up'], summary: 'Add an outcome log entry (Called/Emailed/Messaged/Met/Voicemail/Rescheduled/No response/Next meeting/Create meeting/Converted)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: {
          kind: { type: 'string', enum: ['called','emailed','messaged','met','voicemail','rescheduled','no_response','next_meeting','create_meeting','converted','note'], example: 'called' },
          text: { type: 'string', example: 'Spoke to client, will decide next week' },
          at: { type: 'string', format: 'date-time' },
        }, required: ['kind'] } } } }, responses: { 200: { description: 'OK — follow-up with the new log' }, 400: { description: 'Invalid kind' }, 404: { description: 'Follow-up not found' } } },
      },

      // ─────────────── Razorpay (only these 3 payment endpoints are exposed) ───────────────
      '/payments/order': {
        post: { tags: ['Payments'], summary: 'Razorpay: create a checkout order for a plan', description: 'Step 1 of Razorpay checkout. Returns the orderId + keyId to open the Razorpay popup on the frontend. Requires RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET in .env.', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { planId: { type: 'string', description: 'Plan id to purchase (a valid MongoDB ObjectId — get one from GET /plans)', example: '64f0c2a1e1b2c3d4e5f60718' } }, required: ['planId'] } } } }, responses: { 200: { description: 'OK — { orderId, amount, currency, keyId, paymentId, plan }' }, 400: { description: 'planId required / plan inactive' }, 404: { description: 'Plan not found' }, 500: { description: 'Razorpay not installed/configured' } } },
      },
      '/payments/verify': {
        post: { tags: ['Payments'], summary: 'Razorpay: verify payment signature → activate premium', description: 'Step 2 of Razorpay checkout. Send the 3 fields the Razorpay popup returns on success. The server HMAC-SHA256 verifies the signature and activates the user\'s subscription.', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: {
          razorpay_order_id: { type: 'string' },
          razorpay_payment_id: { type: 'string' },
          razorpay_signature: { type: 'string' },
        }, required: ['razorpay_order_id','razorpay_payment_id','razorpay_signature'] } } } }, responses: { 200: { description: 'OK — { success: true, payment }' }, 400: { description: 'Missing details / invalid signature' }, 404: { description: 'Payment record not found' }, 500: { description: 'Key secret not configured' } } },
      },
      '/payments/webhook': {
        post: { tags: ['Payments'], summary: 'Razorpay webhook (optional, server-to-server)', security: [], description: 'Called by Razorpay servers. Authenticated by the X-Razorpay-Signature header (HMAC-SHA256 of the raw body with RAZORPAY_WEBHOOK_SECRET). Handles payment.captured / order.paid as a fallback that activates the subscription even if the browser never reaches /verify. If RAZORPAY_WEBHOOK_SECRET is not set, the webhook is simply off and returns 200 (skipped).', parameters: [{ name: 'X-Razorpay-Signature', in: 'header', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { event: { type: 'string', example: 'payment.captured' }, payload: { type: 'object' } } } } } }, responses: { 200: { description: 'OK — { received: true } (or { received: true, configured: false } when the secret is not set)' }, 400: { description: 'Invalid webhook signature' } } },
      },

      '/leads': {
        get: { tags: ['Leads'], summary: 'List leads', parameters: [
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Search name/company/email/phone' },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['new','contacted','qualified','proposal','won','lost'] } },
          { name: 'callOutcome', in: 'query', schema: { type: 'string' } },
          { name: 'statusTag', in: 'query', schema: { type: 'string' } },
          { name: 'assignedTo', in: 'query', schema: { type: 'string', description: 'User id' } },
          { name: 'followUp', in: 'query', schema: { type: 'string', enum: ['overdue','today','upcoming','due'] } },
        ], responses: { 200: { description: 'OK' } } },
        post: { tags: ['Leads'], summary: 'Create lead', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string', example: 'John Doe' }, company: { type: 'string', example: 'Acme Corp' }, email: { type: 'string', example: 'john@example.com' }, phone: { type: 'string', example: '9876543210' }, source: { type: 'string', example: 'website' }, priority: { type: 'string', example: 'medium' }, notes: { type: 'string', example: '' }, assignedTo: { type: 'string', description: 'User id (optional)' } }, required: ['name'] } } } }, responses: { 200: { description: 'OK — new lead always starts as status "new"' } } },
      },
      '/leads/stats': {
        get: { tags: ['Leads'], summary: 'Lead stats (totals, by status, overdue/today/upcoming counts)', responses: { 200: { description: 'OK' } } },
      },
      '/leads/{id}': {
        get: { tags: ['Leads'], summary: 'Get lead', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 404: { description: 'Lead not found' } } },
        put: { tags: ['Leads'], summary: 'Update lead', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' }, company: { type: 'string' }, email: { type: 'string' }, phone: { type: 'string' }, source: { type: 'string' }, status: { type: 'string', enum: ['new','contacted','qualified','proposal','won','lost'] }, priority: { type: 'string' }, value: { type: 'number' }, notes: { type: 'string' }, nextFollowUpAt: { type: 'string', format: 'date-time' }, assignedTo: { type: 'string', description: 'User id' } } } } } }, responses: { 200: { description: 'OK' }, 404: { description: 'Lead not found' } } },
        delete: { tags: ['Leads'], summary: 'Delete lead', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 404: { description: 'Lead not found' } } },
      },
      '/leads/{id}/details': {
        get: { tags: ['Leads'], summary: 'Full lead detail — lead + follow-up logs + related meetings', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK — { lead, followUps, meetings }' }, 404: { description: 'Lead not found' } } },
      },
      '/leads/{id}/activity': {
        post: { tags: ['Leads'], summary: 'Single lead activity — call / email / meeting / note / follow_up / convert / not_interested', description: 'One POST for every lead interaction. `kind` decides the behaviour:\n- call / email / meeting → logs a completed contact (moves new → contacted)\n- note → logs a free note\n- follow_up → schedules the next follow-up (needs scheduledAt)\n- convert → marks the lead won\n- not_interested → marks the lead lost', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: {
          kind: { type: 'string', enum: ['call', 'email', 'meeting', 'note', 'follow_up', 'convert', 'not_interested'], example: 'call' },
          note: { type: 'string', example: 'Spoke to client, interested' },
          scheduledAt: { type: 'string', format: 'date-time', description: 'Required for kind=follow_up' },
          callOutcome: { type: 'string', enum: ['answered', 'no_answer', 'busy', 'callback', 'wrong_number'], description: 'Optional, for call/email/meeting' },
        }, required: ['kind'] } } } }, responses: { 200: { description: 'OK — updated lead' }, 400: { description: 'Invalid kind / missing fields' }, 404: { description: 'Lead not found' } } },
      },
      '/leads/{id}/status-tags': {
        put: { tags: ['Leads'], summary: 'Set status tags (multi-select)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { statusTags: { type: 'array', items: { type: 'string' } } }, required: ['statusTags'] } } } }, responses: { 200: { description: 'OK' }, 400: { description: 'statusTags must be array' }, 404: { description: 'Lead not found' } } },
      },
      '/users/fcm-token': {
        post: { tags: ['Users'], summary: 'Register an FCM device token for push notifications', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { token: { type: 'string', example: 'fcm_device_token_here' } }, required: ['token'] } } } }, responses: { 200: { description: 'OK — { registered: true }' }, 400: { description: 'token is required' } } },
        delete: { tags: ['Users'], summary: 'Remove an FCM device token (e.g. on logout)', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { token: { type: 'string', example: 'fcm_device_token_here' } }, required: ['token'] } } } }, responses: { 200: { description: 'OK — { removed: true }' }, 400: { description: 'token is required' } } },
      },
      '/notifications': {
        get: { tags: ['Notifications'], summary: 'List notifications', responses: { 200: { description: 'OK' } } },
      },
      '/notifications/{id}/read': {
        post: { tags: ['Notifications'], summary: 'Mark as read', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } },
      },
      '/admin/stats': {
        get: { tags: ['Admin'], summary: 'Admin stats', responses: { 200: { description: 'OK' } } },
      },
      '/admin/users': {
        get: { tags: ['Admin'], summary: 'List all users', responses: { 200: { description: 'OK' } } },
        post: { tags: ['Admin'], summary: 'Create user', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' }, email: { type: 'string' }, password: { type: 'string' }, role: { type: 'string' } }, required: ['name','email','password'] } } } }, responses: { 201: { description: 'Created' } } },
      },
      '/admin/users/{id}': {
        put: { tags: ['Admin'], summary: 'Update user', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object' } } } }, responses: { 200: { description: 'OK' } } },
        delete: { tags: ['Admin'], summary: 'Delete user', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } },
      },
      '/admin/organization': {
        get: { tags: ['Admin'], summary: 'Get organization', responses: { 200: { description: 'OK' } } },
        put: { tags: ['Admin'], summary: 'Update organization', requestBody: { content: { 'application/json': { schema: { type: 'object' } } } }, responses: { 200: { description: 'OK' } } },
      },
      '/admin/users/{id}/reset-password': {
        post: { tags: ['Admin'], summary: 'Reset a user password', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { newPassword: { type: 'string' } }, required: ['newPassword'] } } } }, responses: { 200: { description: 'OK' }, 404: { $ref: '#/components/responses/Err' } } },
      },
      '/admin/users/{id}/activate-subscription': {
        post: { tags: ['Admin'], summary: 'Manually activate a user subscription', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { planId: { type: 'string' }, durationDays: { type: 'integer' } } } } } }, responses: { 200: { description: 'OK' }, 404: { $ref: '#/components/responses/Err' } } },
      },
      '/admin/meetings': {
        get: { tags: ['Admin'], summary: 'List all meetings (platform-wide)', parameters: [{ name: 'status', in: 'query', schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } },
      },
      '/admin/meetings/{id}': {
        delete: { tags: ['Admin'], summary: 'Delete any meeting', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 404: { $ref: '#/components/responses/Err' } } },
      },

      // ─────────────── Plans ───────────────
      '/plans': {
        get: { tags: ['Plans'], summary: 'List all plans (admin)', responses: { 200: { description: 'OK' }, 401: { $ref: '#/components/responses/Err' } } },
        post: { tags: ['Plans'], summary: 'Create a plan (admin)', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string', example: 'Monthly' }, description: { type: 'string' }, price: { type: 'number', example: 999 }, currency: { type: 'string', example: 'INR' }, duration: { type: 'string', enum: ['monthly', 'quarterly', 'yearly', 'one_time'], example: 'monthly' }, durationDays: { type: 'integer' }, features: { type: 'array', items: { type: 'string' } }, isActive: { type: 'boolean', example: true } }, required: ['name', 'price'] } } } }, responses: { 200: { description: 'Created' }, 400: { $ref: '#/components/responses/Err' } } },
      },
      '/plans/public': {
        get: { tags: ['Plans'], summary: 'List active plans (public, no auth)', security: [], responses: { 200: { description: 'OK — active plans, sorted by price' } } },
      },
      '/plans/{id}': {
        put: { tags: ['Plans'], summary: 'Update a plan (admin)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, price: { type: 'number' }, currency: { type: 'string' }, duration: { type: 'string', enum: ['monthly', 'quarterly', 'yearly', 'one_time'] }, durationDays: { type: 'integer' }, features: { type: 'array', items: { type: 'string' } }, isActive: { type: 'boolean' } } } } } }, responses: { 200: { description: 'OK' }, 404: { $ref: '#/components/responses/Err' } } },
        delete: { tags: ['Plans'], summary: 'Delete a plan (admin)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 404: { $ref: '#/components/responses/Err' } } },
      },

      // ─────────────── Reports ───────────────
      '/reports/daily': {
        get: { tags: ['Reports'], summary: 'Daily report', parameters: [{ name: 'date', in: 'query', schema: { type: 'string', format: 'date' } }], responses: { 200: { description: 'OK' } } },
      },
      '/reports/weekly': {
        get: { tags: ['Reports'], summary: 'Weekly report', responses: { 200: { description: 'OK' } } },
      },
      '/reports/action-items': {
        get: { tags: ['Reports'], summary: 'Action items report', responses: { 200: { description: 'OK' } } },
      },
      '/reports/no-shows': {
        get: { tags: ['Reports'], summary: 'No-shows report', responses: { 200: { description: 'OK' } } },
      },

      // ─────────────── Lead PRIORITY options ───────────────
      '/lead-options/priority': {
        get: { tags: ['Leads'], summary: 'Get lead priorities', description: 'Returns the priority list — fixed defaults Low, Medium, High plus any you added.', responses: { 200: { description: 'OK — list of { _id, type: "priority", value }' } } },
        post: { tags: ['Leads'], summary: 'Add a lead priority', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { value: { type: 'string', example: 'Urgent' } }, required: ['value'] } } } }, responses: { 200: { description: 'Created (or existing if a duplicate)' }, 400: { $ref: '#/components/responses/Err' } } },
      },
      // ─────────────── Lead SOURCE options ───────────────
      '/lead-options/source': {
        get: { tags: ['Leads'], summary: 'Get lead sources', description: 'Returns the source list — fixed defaults Social, WhatsApp, Walk-in, Email, Exhibition, Referral, Other plus any you added.', responses: { 200: { description: 'OK — list of { _id, type: "source", value }' } } },
        post: { tags: ['Leads'], summary: 'Add a lead source', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { value: { type: 'string', example: 'LinkedIn' } }, required: ['value'] } } } }, responses: { 200: { description: 'Created (or existing if a duplicate)' }, 400: { $ref: '#/components/responses/Err' } } },
      },
      '/lead-options/priority/{id}': {
        put: { tags: ['Leads'], summary: 'Rename a priority', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] } } } }, responses: { 200: { description: 'OK' }, 404: { $ref: '#/components/responses/Err' } } },
        delete: { tags: ['Leads'], summary: 'Delete a priority', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 404: { $ref: '#/components/responses/Err' } } },
      },
      '/lead-options/source/{id}': {
        put: { tags: ['Leads'], summary: 'Rename a source', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] } } } }, responses: { 200: { description: 'OK' }, 404: { $ref: '#/components/responses/Err' } } },
        delete: { tags: ['Leads'], summary: 'Delete a source', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 404: { $ref: '#/components/responses/Err' } } },
      },
    },
  },
  apis: [],
});

app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/meetings', meetingRoutes);
app.use('/api/v1/locations', locationRoutes);
app.use('/api/v1/clients', clientRoutes);
app.use('/api/v1/leads', leadRoutes);
app.use('/api/v1/follow-ups', followUpRoutes);
app.use('/api/v1/lead-options', leadOptionRoutes);
app.use('/api/v1/notifications', notificationRoutes);
app.use('/api/v1/admin', adminRoutes);
app.use('/api/v1/payments', paymentRoutes);
app.use('/api/v1/plans', planRoutes);
app.use('/api/v1/documents', documentRoutes);
app.use('/api/v1/reminders', reminderRoutes);
app.use('/api/v1/reports', reportRoutes);

app.use((req, res) => {
  res.status(404).json({ data: null, meta: {}, error: { message: 'Route not found' } });
});

app.use(errorHandler);

const PORT = process.env.PORT || 5000;

connectDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
      startReminderScheduler();
    });
  })
  .catch((err) => {
    console.error('Failed to connect to MongoDB', err);
    process.exit(1);
  });
