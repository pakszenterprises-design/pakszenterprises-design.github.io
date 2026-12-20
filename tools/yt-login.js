// One-time YouTube login for the Ranked in Motion uploader.
// Run:  node yt-login.js
// It reads the newest client_secret_*.json in your Downloads folder,
// opens Google's sign-in page, and prints the 3 values to save as GitHub secrets.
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
const PORT = 8765, REDIRECT = `http://127.0.0.1:${PORT}`;
const scope = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube'].join(' ');
const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
  client_id: c.client_id, redirect_uri: REDIRECT, response_type: 'code', scope,
  access_type: 'offline', prompt: 'consent' });

http.createServer(async (req, res) => {
  const code = new URL(req.url, REDIRECT).searchParams.get('code');
  if (!code) { res.end('Waiting...'); return; }
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: c.client_id, client_secret: c.client_secret,
      redirect_uri: REDIRECT, grant_type: 'authorization_code' }) });
  const tok = await r.json();
  if (!tok.refresh_token) { res.end('Failed: ' + JSON.stringify(tok)); console.log('Failed:', tok); process.exit(1); }
  res.end('Done! You can close this tab and go back to the black window.');
  console.log('\n=== Add these 3 GitHub secrets ===\n');
  console.log('YT_CLIENT_ID\n' + c.client_id + '\n');
  console.log('YT_CLIENT_SECRET\n' + c.client_secret + '\n');
  console.log('YT_REFRESH_TOKEN\n' + tok.refresh_token + '\n');
  console.log('Do not share these values in chat.');
  setTimeout(() => process.exit(0), 500);
}).listen(PORT, () => {
  console.log('Opening Google sign-in in your browser...');
  exec(`start "" "${url}"`);
  console.log('If it did not open, copy this link into your browser:\n' + url);
});
