// Minimal, dependency-free email sender using Gmail SMTP (smtp.gmail.com:465, TLS)
// Netlify environment variables:
//   GMAIL_USER          your Gmail address (the sender)
//   GMAIL_APP_PASSWORD  16-character Google "App password" (NOT your normal Gmail password)
const tls = require('tls');
const net = require('net');
const { sb } = require('./_supabase');

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const b64 = s => Buffer.from(String(s), 'utf8').toString('base64');
const encHeader = s => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`;

function smtpSend({ host, port, secure, user, pass, from, fromName, to, subject, html }) {
  return new Promise((resolve, reject) => {
    const sock = secure ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
    sock.setEncoding('utf8');
    sock.setTimeout(8000, () => { sock.destroy(); reject(new Error('Email server timeout')); });
    let buf = '';
    const recipients = [].concat(to).filter(Boolean);
    const message = [
      `From: ${encHeader(fromName || 'OBSESSKIN')} <${from}>`,
      `To: ${recipients.join(', ')}`,
      `Subject: ${encHeader(subject)}`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${Date.now()}.${Math.random().toString(36).slice(2)}@obsesskin>`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      b64(html).replace(/.{76}/g, '$&\r\n'),
      '.'
    ].join('\r\n');
    const steps = [
      [null, 220],
      ['EHLO obsesskin.netlify.app', 250],
      ['AUTH LOGIN', 334],
      [b64(user), 334],
      [b64(pass), 235],
      [`MAIL FROM:<${from}>`, 250],
      ...recipients.map(r => [`RCPT TO:<${r}>`, 250]),
      ['DATA', 354],
      [message, 250],
      ['QUIT', 221]
    ];
    let i = 0;
    const next = () => { i++; if (i >= steps.length) { sock.end(); return resolve(true); } sock.write(steps[i][0] + '\r\n'); };
    sock.on('data', d => {
      buf += d;
      const lines = buf.split('\r\n'); buf = lines.pop();
      for (const line of lines) {
        if (/^\d{3}-/.test(line)) continue; // multi-line reply continues
        const code = parseInt(line.slice(0, 3), 10);
        if (code !== steps[i][1]) { sock.destroy(); return reject(new Error('Email error: ' + line.slice(0, 200))); }
        next();
      }
    });
    sock.on('error', reject);
  });
}

async function mailSettings() {
  try {
    const r = await sb('admin_content?select=content&section=eq.settings&limit=1');
    const s = r.data?.[0]?.content?.obs_email_security_settings_v1;
    return s && typeof s === 'object' ? s : {};
  } catch { return {}; }
}

async function sendMail(to, subject, html) {
  const user = process.env.GMAIL_USER, pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  if (!user || !pass || !to) return { skipped: true };
  return smtpSend({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: process.env.SMTP_SECURE !== 'false',
    user, pass, from: user, fromName: 'OBSESSKIN', to, subject, html
  });
}

function layout(title, body) {
  return `<div style="font-family:Arial,sans-serif;background:#f8f2ef;padding:24px"><div style="max-width:560px;margin:auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e8ddd8">
<div style="background:#26182f;color:#f7e8df;padding:18px 22px;font-size:20px;letter-spacing:2px">OBSESSKIN<div style="font-size:11px;letter-spacing:3px;color:#d8b49b">THE SKIN SCIENCES</div></div>
<div style="padding:22px;color:#252039;font-size:14px;line-height:1.6"><h2 style="margin-top:0;color:#21152f">${esc(title)}</h2>${body}</div>
<div style="padding:14px 22px;background:#f8f2ef;color:#80645f;font-size:12px">Thank you for shopping with OBSESSKIN.</div></div></div>`;
}

function itemsTable(items) {
  return `<table style="width:100%;border-collapse:collapse;margin:10px 0">${(items || []).map(i =>
    `<tr><td style="padding:6px 0;border-bottom:1px solid #eee">${esc(i.product_name_snapshot || i.name)} × ${esc(i.quantity)}</td><td style="text-align:right;border-bottom:1px solid #eee">Rs. ${Number(i.price || 0).toLocaleString('en-PK')}</td></tr>`).join('')}</table>`;
}

function orderSummary(o, items, { showContact } = {}) {
  return `<p><b>Tracking ID:</b> ${esc(o.tracking_id)}</p>${itemsTable(items)}
<p>Subtotal: Rs. ${Number(o.subtotal || 0).toLocaleString('en-PK')}<br>Delivery: Rs. ${Number(o.delivery_fee || 0).toLocaleString('en-PK')}<br><b>Total: Rs. ${Number(o.total || 0).toLocaleString('en-PK')}</b></p>
<p><b>Payment:</b> ${esc(String(o.payment_method || '').toUpperCase())} — ${esc(o.payment_status || '')}${o.transaction_reference ? '<br><b>Transaction ref:</b> ' + esc(o.transaction_reference) : ''}</p>
${showContact ? `<p><b>Customer:</b> ${esc(o.customer_name)}<br><b>Phone:</b> ${esc(o.phone)}<br><b>Email:</b> ${esc(o.email || '—')}<br><b>Address:</b> ${esc(o.address)}</p>` : ''}`;
}

// New order: details to the admin + confirmation to the customer.
async function notifyNewOrder(o, items) {
  const s = await mailSettings();
  const adminTo = s.adminEmail || process.env.ADMIN_NOTIFY_EMAIL || process.env.GMAIL_USER;
  const jobs = [];
  if (s.newOrder !== false && adminTo) {
    jobs.push(sendMail(adminTo, `🛍️ New order ${o.tracking_id} — Rs. ${Number(o.total).toLocaleString('en-PK')}`,
      layout('New order received', orderSummary(o, items, { showContact: true }))));
  }
  if (o.email) {
    jobs.push(sendMail(o.email, `Your OBSESSKIN order ${o.tracking_id} is confirmed`,
      layout(`Thank you, ${o.customer_name}!`, `<p>We have received your order. You can track it any time on our website with your Tracking ID (menu → Check Status).</p>${orderSummary(o, items)}<p>Estimated delivery: <b>${esc(o.expected_delivery_date || 'to be confirmed')}</b></p>`)));
  }
  const r = await Promise.allSettled(jobs);
  r.forEach(x => { if (x.status === 'rejected') console.warn('Email failed:', x.reason?.message); });
}

// Order update by admin: email the customer what changed.
async function notifyOrderUpdate(before, after) {
  if (!after?.email) return;
  const s = await mailSettings();
  const changes = [];
  const label = { order_status: 'Order status', payment_status: 'Payment', dispatch_date: 'Dispatched on', current_location: 'Current location', expected_delivery_date: 'Expected delivery', expected_delivery_time: 'Expected time', delivery_status: 'Delivery', tracking_note: 'Note' };
  Object.keys(label).forEach(k => { if ((before?.[k] || '') !== (after[k] || '') && after[k]) changes.push(`<li><b>${label[k]}:</b> ${esc(after[k])}</li>`); });
  if (!changes.length) return;
  const paymentOnly = changes.length === 1 && (before?.payment_status || '') !== (after.payment_status || '');
  if (paymentOnly && s.paymentVerified === false) return;
  const subject = paymentOnly && s.subject ? s.subject : `Update on your OBSESSKIN order ${after.tracking_id}`;
  try {
    await sendMail(after.email, subject, layout(`Hi ${after.customer_name}, your order has an update`,
      `<ul>${changes.join('')}</ul><p><b>Tracking ID:</b> ${esc(after.tracking_id)}</p><p>You can also check the latest status on our website (menu → Check Status).</p>`));
  } catch (e) { console.warn('Update email failed:', e.message); }
}

module.exports = { sendMail, notifyNewOrder, notifyOrderUpdate, smtpSend };
