const nodemailer = require('nodemailer');
const { Notification } = require('./models');

function isSmtpConfigured() {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

function isTwilioConfigured() {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM
  );
}

function normalizePhone(phone) {
  const cleaned = String(phone || '').trim().replace(/[\s-]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) return cleaned;
  if (/^\d{10}$/.test(cleaned)) return '+91' + cleaned;
  return '+' + cleaned;
}

async function sendEmailNotification({ adoptionId, to, subject, text }) {
  if (!to) return { status: 'skipped', provider: 'none' };

  if (!isSmtpConfigured()) {
    await Notification.create({
      adoption_id: adoptionId,
      channel: 'email',
      recipient: to,
      subject,
      message: text,
      status: 'logged',
      provider: 'local-log'
    });
    return { status: 'logged', provider: 'local-log' };
  }

  try {
    const port = Number(process.env.SMTP_PORT || 587);
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port,
      secure: port === 465,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      }
    });

    await transporter.sendMail({
      from: `"Pet Pulse" <${process.env.SMTP_USER}>`,
      to,
      subject,
      text,
      html: `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #f0e2d8;border-radius:12px;overflow:hidden;">
        <div style="background:#ff7a33;color:#fff;padding:16px 20px;font-size:20px;font-weight:700;">🐾 Pet Pulse</div>
        <div style="padding:20px;color:#222;line-height:1.6;">
          <h3 style="margin-top:0;color:#d9480f;">${String(subject || '').replace(/[<>&]/g, '')}</h3>
          <p style="white-space:pre-line;">${String(text || '').replace(/[<>&]/g, '')}</p>
        </div>
        <div style="background:#fff7f0;padding:12px 20px;font-size:12px;color:#666;">Pet Pulse Care &amp; Adoption • Helpline: +91 77150 71734</div>
      </div>`
    });

    await Notification.create({
      adoption_id: adoptionId,
      channel: 'email',
      recipient: to,
      subject,
      message: text,
      status: 'sent',
      provider: 'smtp'
    });
    return { status: 'sent', provider: 'smtp' };
  } catch (err) {
    await Notification.create({
      adoption_id: adoptionId,
      channel: 'email',
      recipient: to,
      subject,
      message: text,
      status: 'failed',
      provider: 'smtp',
      error: err.message
    });
    return { status: 'failed', provider: 'smtp', error: err.message };
  }
}

async function sendSmsNotification({ adoptionId, to, message }) {
  const formatted = normalizePhone(to);
  if (!formatted) return { status: 'skipped', provider: 'none' };

  if (!isTwilioConfigured()) {
    await Notification.create({
      adoption_id: adoptionId,
      channel: 'sms',
      recipient: formatted,
      subject: 'SMS Alert',
      message,
      status: 'logged',
      provider: 'local-log'
    });
    return { status: 'logged', provider: 'local-log' };
  }

  try {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    const auth = Buffer.from(`${sid}:${token}`).toString('base64');
    const body = new URLSearchParams({
      To: formatted,
      From: process.env.TWILIO_FROM,
      Body: message
    });

    const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(errText || `HTTP ${resp.status}`);
    }

    await Notification.create({
      adoption_id: adoptionId,
      channel: 'sms',
      recipient: formatted,
      subject: 'SMS Alert',
      message,
      status: 'sent',
      provider: 'twilio'
    });
    return { status: 'sent', provider: 'twilio' };
  } catch (err) {
    await Notification.create({
      adoption_id: adoptionId,
      channel: 'sms',
      recipient: formatted,
      subject: 'SMS Alert',
      message,
      status: 'failed',
      provider: 'twilio',
      error: err.message
    });
    return { status: 'failed', provider: 'twilio', error: err.message };
  }
}

async function notifyAdoptionEvent({ adoption, eventType = 'submitted' }) {
  const adoptionId = String(adoption._id);
  const petLabel = adoption.pet_name || 'your selected pet';
  const src = adoption.pet_source || {};
  const sourceNote = src.rescue_origin
    ? `\nSource: ${src.shelter_name ? src.shelter_name + ', ' : ''}${src.rescue_origin} (Through: ${src.rescued_through || 'Pet Pulse Rescue'}) • Govt Verification: ${src.govt_verified ? `Verified (${src.govt_authority}${src.govt_reg_no ? ' • ' + src.govt_reg_no : ''})` : 'Not Govt Verified'}`
    : '';

  let subject = `Pet Pulse: Adoption Request Received for ${petLabel}`;
  let userText = `Hi ${adoption.name}, thank you for submitting a pet adoption request for ${petLabel} on Pet Pulse! Our team will contact you soon on ${adoption.phone}.${sourceNote}`;
  let adminText = `New Pet Adoption Alert: ${adoption.name} (${adoption.phone}${adoption.email ? ', ' + adoption.email : ''}) has requested to adopt ${petLabel}.${sourceNote}`;

  if (eventType === 'approved') {
    subject = `Pet Pulse: Congratulations! Adoption Confirmed for ${petLabel}`;
    userText = `Congratulations ${adoption.name}! Your adoption for ${petLabel} has been confirmed on Pet Pulse. We will reach out on ${adoption.phone} with next steps.${sourceNote}`;
    adminText = `Adoption Confirmed: ${adoption.name} (${adoption.phone}) has adopted ${petLabel}.${sourceNote}`;
  } else if (eventType === 'rejected') {
    subject = `Pet Pulse: Update on Adoption Request for ${petLabel}`;
    userText = `Hi ${adoption.name}, thank you for your interest in ${petLabel}. Unfortunately this adoption request could not be approved right now.`;
    adminText = `Adoption Updated: Request by ${adoption.name} for ${petLabel} marked as rejected.`;
  }

  const emailRes = await sendEmailNotification({
    adoptionId,
    to: adoption.email,
    subject,
    text: userText
  });

  const smsRes = await sendSmsNotification({
    adoptionId,
    to: adoption.phone,
    message: userText
  });

  // Also notify admin email/phone if configured in .env
  if (process.env.ADMIN_EMAIL) {
    await sendEmailNotification({
      adoptionId,
      to: process.env.ADMIN_EMAIL,
      subject: `[Admin Alert] ${subject}`,
      text: adminText
    });
  }
  if (process.env.ADMIN_PHONE) {
    await sendSmsNotification({
      adoptionId,
      to: process.env.ADMIN_PHONE,
      message: adminText
    });
  }

  return {
    email: emailRes,
    sms: smsRes
  };
}

async function notifyEmergencyEvent({ emergency, eventType = 'reported' }) {
  const caseId = String(emergency._id);
  const caseLabel = emergency.case_no || 'EMG';
  const mapPart = emergency.map_link ? ` Map: ${emergency.map_link}` : '';

  let reporterMsg = `Pet Pulse Rescue Alert (${caseLabel}): Your emergency report for ${emergency.animal_type} at "${emergency.location}" is received. Our rescue team has been alerted. Helpline: 7715071734.`;
  let adminSubject = `URGENT Pet Rescue [${caseLabel}]: ${emergency.animal_type} (${emergency.severity})`;
  let adminMsg = `URGENT RESCUE ${caseLabel}: ${emergency.animal_type} (${emergency.severity}) at ${emergency.location}. Reporter: ${emergency.reporter_name} (${emergency.reporter_phone}).${mapPart}`;

  if (eventType === 'team_dispatched') {
    const team = emergency.assigned_team || 'Pet Pulse Rescue Team';
    reporterMsg = `Pet Pulse Update (${caseLabel}): ${team} has been dispatched to "${emergency.location}" for the ${emergency.animal_type}. Stay reachable on ${emergency.reporter_phone}.`;
    adminMsg = `Rescue Dispatched (${caseLabel}): ${team} assigned for ${emergency.animal_type} at ${emergency.location}.`;
  } else if (eventType === 'rescued' || eventType === 'treated') {
    reporterMsg = `Pet Pulse Good News (${caseLabel}): The ${emergency.animal_type} has been ${eventType}! Thank you ${emergency.reporter_name} for saving a life.`;
    adminMsg = `Rescue Update (${caseLabel}): Marked as ${eventType}.`;
  }

  const smsRes = await sendSmsNotification({
    adoptionId: caseId,
    to: emergency.reporter_phone,
    message: reporterMsg
  });

  const adminPhoneTarget = process.env.ADMIN_PHONE || '+917715071734';
  const adminSmsRes = await sendSmsNotification({
    adoptionId: caseId,
    to: adminPhoneTarget,
    message: adminMsg
  });

  if (process.env.ADMIN_EMAIL) {
    await sendEmailNotification({
      adoptionId: caseId,
      to: process.env.ADMIN_EMAIL,
      subject: adminSubject,
      text: adminMsg
    });
  }

  return {
    sms: smsRes,
    adminAlert: adminSmsRes
  };
}

module.exports = {
  isSmtpConfigured,
  isTwilioConfigured,
  sendEmailNotification,
  notifyAdoptionEvent,
  notifyEmergencyEvent
};
