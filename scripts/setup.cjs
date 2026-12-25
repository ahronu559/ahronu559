// Installs the dependencies and the browser on first run, and again after an update.
// Messages are in English on purpose: the Windows console shows Hebrew reversed.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const marker = path.join(root, 'node_modules', '.hoshvon-installed');
const lock = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'package-lock.json'))).digest('hex');

if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === lock) process.exit(0);

function step(title, cmd, args, options = {}) {
  console.log(`\n  ${title}\n`);
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', ...options });
  if (r.error || r.status !== 0) {
    console.error(`\n  Failed: ${title}${r.error ? ` (${r.error.message})` : ''}`);
    process.exit(1);
  }
}

console.log('\n  First run: installing. This takes a few minutes and happens only once.');
step('Installing components...', 'npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], {
  shell: process.platform === 'win32', // npm is a .cmd file on Windows
  env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: 'true' }, // downloaded in the next step, with progress
});
const pkgPath = path.join(root, 'node_modules', 'puppeteer', 'package.json');
const cli = path.join(path.dirname(pkgPath), JSON.parse(fs.readFileSync(pkgPath, 'utf8')).bin);
step('Downloading the browser (about 150 MB)...', process.execPath, [cli, 'browsers', 'install', 'chrome']);
fs.writeFileSync(marker, lock);
console.log('\n  Installation finished.');
