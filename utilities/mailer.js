// Lazy-load nodemailer so the server still boots if the package isn't installed.
let nodemailer = null;
try {
  nodemailer = require('nodemailer');
} catch (e) {
  // not installed — we fall back to console logging below
}

let transporter = null;
if (nodemailer && process.env.SMTP_HOST) {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: String(process.env.SMTP_SECURE) === 'true',
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
  });
  console.log('✓ SMTP mailer configured');
} else {
  console.warn('⚠ SMTP not configured — emails will be logged to the console (dev mode)');
}

const mailerReady = !!transporter;

async function sendMail({ to, subject, text, html }) {
  if (transporter) {
    const from = process.env.SMTP_FROM || 'no-reply@meetingapp.local';
    await transporter.sendMail({ from, to, subject, text, html });
    return { delivered: true };
  }
  // Dev fallback — print the email so OTP flows are testable without an SMTP server.
  console.log(
    `\n──── EMAIL (dev — not actually sent) ────\nTo: ${to}\nSubject: ${subject}\n\n${text || ''}\n─────────────────────────────────────────\n`
  );
  return { delivered: false };
}

module.exports = { sendMail, mailerReady };
