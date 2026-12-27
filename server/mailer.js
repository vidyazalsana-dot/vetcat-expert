// Pengirim email (verifikasi akun) lewat API Brevo (https://www.brevo.com).
// Email dikirim lewat HTTPS, bukan SMTP, sehingga tetap bekerja di hosting yang
// memblokir port SMTP (misalnya paket gratis Render).
//
// Isi di .env (lokal) atau Environment (Render):
//   BREVO_API_KEY = API key dari Brevo (SMTP & API -> API Keys)
//   MAIL_FROM     = "VetCat Expert <alamat@gmail.com>", alamatnya harus sudah
//                   diverifikasi di Brevo (Senders, Domains & Dedicated IPs -> Senders)
//
// Jika BREVO_API_KEY kosong, email TIDAK dikirim: isinya dicetak di terminal/log server
// (mode pengembangan), supaya fitur tetap bisa dicoba tanpa layanan email.

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
// Tanda kutip dan spasi yang ikut tersalin ke kolom Environment Variables dibuang.
const unquote = v => String(v || '').trim().replace(/^(["'])(.*)\1$/, '$2').trim();
const BREVO_API_KEY = unquote(process.env.BREVO_API_KEY);
const MAIL_FROM = unquote(process.env.MAIL_FROM);

// Ciri key tanpa membuka isinya: awalan (jenis key) dan panjang, untuk membantu mencari salah key.
function describeKey(key) {
  const prefix = (key.match(/^[a-z]+-/) || [''])[0];
  if (prefix === 'xsmtpsib-') return 'ini SMTP key (xsmtpsib-), bukan API key: buat key di tab "API Keys" yang berawalan xkeysib-';
  if (prefix === 'xkeysib-') return `jenis API key benar (xkeysib-, ${key.length} karakter): key salah, terhapus, atau belum Redeploy`;
  return `awalan key tidak dikenal (${key.length} karakter): API key Brevo seharusnya berawalan xkeysib-`;
}

// Alamat aplikasi untuk link di email. Di Vercel, bila APP_URL kosong, dipakai alamat produksi
// yang diisi otomatis oleh Vercel (VERCEL_PROJECT_PRODUCTION_URL).
const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL;
export const APP_URL = (process.env.APP_URL || (vercelUrl ? `https://${vercelUrl}` : 'http://localhost:5173'))
  .replace(/\/+$/, '');

// "VetCat Expert <alamat@gmail.com>" -> { name: 'VetCat Expert', email: 'alamat@gmail.com' }
export function parseSender(value) {
  const v = String(value || '').trim();
  const m = v.match(/^(.*)<\s*([^<>\s]+@[^<>\s]+)\s*>$/);
  if (m) return { name: m[1].trim().replace(/^"|"$/g, '') || 'VetCat Expert', email: m[2] };
  if (/^[^\s@]+@[^\s@]+$/.test(v)) return { name: 'VetCat Expert', email: v };
  return null;
}

const sender = parseSender(MAIL_FROM);
if (BREVO_API_KEY && !sender) {
  console.warn('[email] MAIL_FROM belum diisi dengan benar, contoh: "VetCat Expert <alamat@gmail.com>"');
}

// Mencegah nama pengguna disisipi HTML di dalam email.
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

async function sendWithBrevo({ to, name, subject, text, html }) {
  if (!sender) throw new Error('MAIL_FROM tidak valid.');
  const res = await fetch(BREVO_URL, {
    method: 'POST',
    headers: { 'api-key': BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender,
      to: [{ email: to, name }],
      subject,
      textContent: text,
      htmlContent: html
    }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) {
    // Pesan dari Brevo hanya dicetak di log server (tanpa API key), tidak dikirim ke browser.
    const detail = await res.json().catch(() => ({}));
    const message = String(detail.message || '');
    let hint = '';
    if (/unrecognised IP/i.test(message)) {
      hint = ' [IP server Vercel berubah-ubah: matikan pemblokiran IP di Brevo -> Security -> Authorized IPs]';
    } else if (/not authorized for resource/i.test(message)) {
      hint = ' [API key belum diberi izin mengirim email transaksional: buat key dengan Full access]';
    } else if (res.status === 401) {
      hint = ` [${describeKey(BREVO_API_KEY)}]`;
    }
    throw new Error(`Brevo menolak email (HTTP ${res.status}): ${detail.code || ''} ${detail.message || ''}${hint}`.replace(/\s+/g, ' ').trim());
  }
}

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

  if (!BREVO_API_KEY) {
    console.log('\n[EMAIL - mode pengembangan, tidak benar-benar dikirim]');
    console.log(`Kepada : ${to}\nSubjek : ${subject}\nLink   : ${link}\n`);
    return;
  }
  await sendWithBrevo({ to, name, subject, text, html });
}
