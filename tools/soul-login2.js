// One-time YouTube login for the Soul Therapy uploader.
// Run:  node soul-login2.js
// On Google's page choose the "Soul Therapy" channel, not Ranked in Motion.
// It reads the newest client_secret_*.json in your Downloads folder,
// opens Google's sign-in page, and prints the value to save as a GitHub secret.
const fs = require('fs'), path = require('path'), http = require('http'), https = require('https'), os = require('os');
const { exec, spawnSync } = require('child_process');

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
// Find the newest file in Downloads that is a Google "installed" key, whatever its name.
const cands = fs.readdirSync(dl).filter(f => /\.(json|js)$/i.test(f)).map(f => path.join(dl, f))
  .filter(p => fs.statSync(p).size < 5000)
  .map(p => { try { const j = JSON.parse(fs.readFileSync(p, 'utf8')); return j.installed ? { p, j, t: fs.statSync(p).mtimeMs } : null; } catch { return null; } })
  .filter(Boolean).sort((a, b) => b.t - a.t);
if (!cands.length) { console.log('No Google key file found in ' + dl); process.exit(1); }
console.log('Using key file: ' + path.basename(cands[0].p));
const cfg = cands[0].j;
const c = cfg.installed || cfg.web;
const CHANNEL = 'UCC9-oMWUBuWpscXN7I5BR7Q'; // Soul Therapy
const PORT = 8765, REDIRECT = `http://127.0.0.1:${PORT}`;
const scope = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube'].join(' ');
const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
  client_id: c.client_id, redirect_uri: REDIRECT, response_type: 'code', scope,
  access_type: 'offline', prompt: 'select_account consent' });

let busy = false;
async function handle(req, res) {
  const code = new URL(req.url, REDIRECT).searchParams.get('code');
  if (!code || busy) { res.end('Waiting...'); return; }
  busy = true;
  const tok = await call('https://oauth2.googleapis.com/token', { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: c.client_id, client_secret: c.client_secret,
      redirect_uri: REDIRECT, grant_type: 'authorization_code' }) });
  if (!tok.refresh_token) { res.end('Failed: ' + JSON.stringify(tok)); console.log('Failed:', tok); process.exit(1); }
  // Make sure the right channel was picked, so videos never go to the other one.
  const ch = await call('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
    { headers: { Authorization: 'Bearer ' + tok.access_token } });
  const got = ch.items && ch.items[0];
  if (!got || got.id !== CHANNEL) {
    const name = got ? got.snippet.title : 'no channel';
    res.end('Wrong channel: ' + name + '. Run the script again and choose Soul Therapy.');
    console.log('\nWrong channel: ' + name + '. Run the script again and choose Soul Therapy.', ch.error ? ch.error.message : '');
    setTimeout(() => process.exit(1), 500);
    return;
  }
  res.end('Done! You can close this tab and go back to the black window.');
  console.log('\nChannel: ' + got.snippet.title);
  console.log('\n=== Add this GitHub secret ===\n');
  console.log('SOUL_THERAPY_REFRESH_TOKEN\n' + tok.refresh_token + '\n');
  const clip = spawnSync('clip', { input: tok.refresh_token });
  if (!clip.error && clip.status === 0) console.log('The value is already copied. Press Ctrl+V in the GitHub Secret box.');
  console.log('Do not share this value in chat.');
  setTimeout(() => process.exit(0), 500);
}
http.createServer((req, res) => handle(req, res).catch(e => {
  const msg = 'Could not reach Google (' + (e.code || e.message) + '). Run the script again.';
  res.end(msg); console.log('\n' + msg);
  setTimeout(() => process.exit(1), 500);
})).listen(PORT, () => {
  console.log('Opening Google sign-in in your browser...');
  exec(`start "" "${url}"`);
  console.log('If it did not open, copy this link into your browser:\n' + url);
});
