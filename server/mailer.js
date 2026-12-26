// Pengirim email (verifikasi akun).
// Isi SMTP_* di .env untuk mengirim email sungguhan (Gmail App Password, Brevo, Resend, dll).
// Jika SMTP_HOST kosong, email TIDAK dikirim: isinya dicetak di terminal server
// (mode pengembangan), supaya fitur tetap bisa dicoba tanpa layanan email.
import nodemailer from 'nodemailer';

const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;

const transporter = SMTP_HOST
  ? nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT) || 587,
      secure: Number(SMTP_PORT) === 465,
      auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined
    })
  : null;

export const APP_URL = (process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, '');

// Mencegah nama pengguna disisipi HTML di dalam email.
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

export async function sendVerificationEmail({ to, name, token }) {
  const link = `${APP_URL}/?verify=${encodeURIComponent(token)}`;
  const subject = 'Verifikasi email akun pakar VetCat Expert';
  const text =
    `Halo ${name},\n\n` +
    `Klik link berikut untuk memverifikasi email akun pakar VetCat Expert kamu:\n${link}\n\n` +
    `Link berlaku 24 jam dan hanya bisa dipakai sekali.\n` +
    `Jika kamu tidak merasa mendaftar, abaikan email ini.`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#1e293b">
      <h2 style="color:#0f766e">VetCat Expert</h2>
      <p>Halo <b>${escapeHtml(name)}</b>,</p>
      <p>Klik tombol di bawah untuk memverifikasi email akun pakar kamu.</p>
      <p><a href="${escapeHtml(link)}" style="display:inline-block;background:#0d9488;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Verifikasi Email</a></p>
      <p style="font-size:12px;color:#64748b">Link berlaku 24 jam dan hanya bisa dipakai sekali.<br>Jika kamu tidak merasa mendaftar, abaikan email ini.</p>
    </div>`;

  if (!transporter) {
    console.log('\n[EMAIL - mode pengembangan, tidak benar-benar dikirim]');
    console.log(`Kepada : ${to}\nSubjek : ${subject}\nLink   : ${link}\n`);
    return;
  }
  await transporter.sendMail({ from: MAIL_FROM || SMTP_USER, to, subject, text, html });
}
