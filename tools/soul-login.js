// One-time YouTube login for the Soul Therapy uploader.
// Run:  node soul-login.js
// On Google's page choose the "Soul Therapy" channel, not Ranked in Motion.
// It reads the newest client_secret_*.json in your Downloads folder,
// opens Google's sign-in page, and prints the value to save as a GitHub secret.
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const { exec } = require('child_process');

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

http.createServer(async (req, res) => {
  const code = new URL(req.url, REDIRECT).searchParams.get('code');
  if (!code) { res.end('Waiting...'); return; }
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: c.client_id, client_secret: c.client_secret,
      redirect_uri: REDIRECT, grant_type: 'authorization_code' }) });
  const tok = await r.json();
  if (!tok.refresh_token) { res.end('Failed: ' + JSON.stringify(tok)); console.log('Failed:', tok); process.exit(1); }
  // Make sure the right channel was picked, so videos never go to the other one.
  const ch = await (await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
    { headers: { Authorization: 'Bearer ' + tok.access_token } })).json();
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
  console.log('Do not share this value in chat.');
  setTimeout(() => process.exit(0), 500);
}).listen(PORT, () => {
  console.log('Opening Google sign-in in your browser...');
  exec(`start "" "${url}"`);
  console.log('If it did not open, copy this link into your browser:\n' + url);
});
