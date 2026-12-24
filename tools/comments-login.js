// One-time YouTube login so the comment replier can answer comments on both channels.
// Run:  node comments-login.js
// Google's sign-in opens twice: choose Ranked in Motion once and Soul Therapy once, in any order.
// It reads the newest Google key file in your Downloads folder and copies ONE value,
// to be saved as the GitHub secret YT_COMMENT_TOKENS.
const fs = require('fs'), path = require('path'), http = require('http'), https = require('https'), os = require('os');
const { exec, spawnSync } = require('child_process');
const crypto = require('crypto');

const CHANNELS = {
  'UC-cV2JsG_OI7Ii1dbDbWbUw': { key: 'ranked', name: 'Ranked in Motion' },
  'UCC9-oMWUBuWpscXN7I5BR7Q': { key: 'soul', name: 'Soul Therapy' },
};
const SECRET_PAGE = 'https://github.com/pakszenterprises-design/data-viz-channel/settings/secrets/actions/new';
const PORT = 8765, REDIRECT = `http://127.0.0.1:${PORT}`;

// Plain HTTP/1.1 on a new connection each time, retried: some networks reset
// the HTTP/2 connection that Node's built-in fetch opens to Google.
function once(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? String(body) : null;
    const h = data ? { ...headers, 'Content-Length': Buffer.byteLength(data) } : headers;
    const req = https.request(url, { method, headers: h, agent: false, timeout: 20000 }, res => {
      let out = '';
      res.setEncoding('utf8');
      res.on('data', d => out += d);
      res.on('error', reject);
      res.on('end', () => { try { resolve(JSON.parse(out)); } catch (e) { reject(e); } });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(data);
  });
}
async function call(url, opts) {
  for (let i = 1; ; i++) {
    try { return await once(url, opts); } catch (e) {
      console.log(`Connection problem (${e.code || e.message}), try ${i} of 6`);
      if (i === 6) throw e;
      await new Promise(r => setTimeout(r, i * 1000));
    }
  }
}

const dl = path.join(os.homedir(), 'Downloads');
const cands = fs.readdirSync(dl).filter(f => /\.(json|js)$/i.test(f)).map(f => path.join(dl, f))
  .filter(p => fs.statSync(p).size < 5000)
  .map(p => { try { const j = JSON.parse(fs.readFileSync(p, 'utf8')); return j.installed ? { p, j, t: fs.statSync(p).mtimeMs } : null; } catch { return null; } })
  .filter(Boolean).sort((a, b) => b.t - a.t);
if (!cands.length) { console.log('No Google key file found in ' + dl); process.exit(1); }
console.log('Using key file: ' + path.basename(cands[0].p));
const c = cands[0].j.installed;
const state = crypto.randomBytes(16).toString('hex');
const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
  client_id: c.client_id, redirect_uri: REDIRECT, response_type: 'code', state,
  scope: 'https://www.googleapis.com/auth/youtube.force-ssl',
  access_type: 'offline', prompt: 'select_account consent' });

const tokens = {};
let busy = false;
const missing = () => Object.values(CHANNELS).filter(x => !tokens[x.key]).map(x => x.name).join(' and ');
const page = (title, text, link, label) => `<!doctype html><meta charset="utf-8"><body style="font:20px sans-serif;max-width:640px;margin:60px auto">
<h1>${title}</h1><p>${text}</p><p><a href="${link.replace(/&/g, '&amp;')}" style="display:inline-block;padding:14px 24px;background:#0a7d32;color:#fff;border-radius:8px;text-decoration:none">${label}</a></p>`;

async function handle(req, res) {
  const q = new URL(req.url, REDIRECT).searchParams;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const next = (title, text) => res.end(page(title, text, url, 'Sign in: ' + missing()));
  if (q.get('error') && q.get('state') === state) return next('Not finished', 'Google did not give permission. Press the button to try again.');
  if (!q.get('code') || q.get('state') !== state || busy) return res.end('Waiting...');
  busy = true;
  try {
    const tok = await call('https://oauth2.googleapis.com/token', { method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code: q.get('code'), client_id: c.client_id, client_secret: c.client_secret,
        redirect_uri: REDIRECT, grant_type: 'authorization_code' }) });
    if (!tok.refresh_token) return next('Not finished', 'Google said: ' + (tok.error || 'no login') + '. Try again.');
    if (!String(tok.scope).includes('youtube.force-ssl')) return next('Box not ticked', 'Please tick the YouTube permission box this time.');
    const ch = await call('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
      { headers: { Authorization: 'Bearer ' + tok.access_token } });
    const got = ch.items && ch.items[0], known = got && CHANNELS[got.id];
    if (!known) return next('Wrong channel', 'That login does not open one of the two channels. Choose ' + missing() + '.');
    tokens[known.key] = tok.refresh_token;
    console.log('OK: ' + known.name);
    if (missing()) return next(known.name + ' is done', 'One more: now choose <b>' + missing() + '</b>.');
    const value = JSON.stringify(tokens);
    const clip = spawnSync('clip', { input: value });
    const copied = !clip.error && clip.status === 0;
    if (!copied) console.log('\nCopy this whole line into GitHub (do not share it in chat):\n' + value + '\n');
    res.end(page('Done!', (copied ? 'The value is already copied.' : 'Copy the long line from the black window.') +
      ' On GitHub write the name <b>YT_COMMENT_TOKENS</b>, press Ctrl+V in the Secret box, then Add secret.', SECRET_PAGE, 'Open GitHub'));
    console.log('Done. GitHub: name YT_COMMENT_TOKENS, then Ctrl+V in the Secret box, then Add secret.\n' + SECRET_PAGE);
    setTimeout(() => process.exit(0), 1500);
  } finally { busy = false; }
}
http.createServer((req, res) => handle(req, res).catch(e => {
  res.end(page('Connection problem', 'Could not reach Google (' + (e.code || e.message) + ').', url, 'Try again'));
})).on('error', e => {
  console.log(e.code === 'EADDRINUSE' ? 'An old login window is still open. Close it and run this again.' : e.message);
  process.exit(1);
}).listen(PORT, '127.0.0.1', () => {
  console.log('Opening Google sign-in in your browser...');
  exec(`start "" "${url}"`);
  console.log('If it did not open, copy this link into your browser:\n' + url);
});
