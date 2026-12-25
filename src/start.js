// נקודת הכניסה של האפליקציה המקומית. מופעלת על ידי Hoshvon-Windows.bat ו-Hoshvon-Mac.command
import { spawn } from 'node:child_process';
import { createApp } from './app.js';

/** פתיחת כתובת בדפדפן ברירת המחדל */
function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32'
    ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

const { server, token } = createApp();
server.listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}/?t=${token}`;
  // אנגלית בכוונה: חלון הפקודות של Windows מציג עברית הפוך
  console.log('\n  Hoshvon is running. Keep this window open.');
  console.log('  If the browser did not open, copy this address into it:\n');
  console.log(`  ${url}\n`);
  console.log('  To quit, close this window.\n');
  if (!process.env.HOSHVON_NO_OPEN) openBrowser(url);
});
