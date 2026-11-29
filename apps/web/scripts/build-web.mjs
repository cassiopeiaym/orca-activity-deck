import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const url = value => new URL(value, import.meta.url);
const distRoot = url('../dist/');
const publicDir = url('../dist/public/');
await mkdir(publicDir, { recursive: true });

const [desktopHtml, sharedStyle, webStyle] = await Promise.all([
  readFile(url('../../desktop/src/index.html'), 'utf8'),
  readFile(url('../../desktop/src/style.css'), 'utf8'),
  readFile(url('../src/web.css'), 'utf8')
]);

const cspTarget =
  "content=\"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'\"";
const webCsp =
  "content=\"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'\"";
if (!desktopHtml.includes(cspTarget)) {
  throw new Error('Expected desktop CSP meta tag in index.html');
}

const headerActionsTarget = '<div class="header-actions">';
if (!desktopHtml.includes(headerActionsTarget)) {
  throw new Error('Expected header-actions container in index.html');
}

const authPanelMarkup = `
    <section id="web-auth-panel" hidden aria-labelledby="web-auth-title">
      <h2 id="web-auth-title" data-i18n="web.loginTitle">Orca Activity Deck Sign In</h2>
      <p id="web-auth-mode" class="hint">Sign in with your Orca Activity Deck account.</p>
      <div class="segmented" role="group" aria-label="Language">
        <button type="button" class="seg-btn" data-web-lang="en" aria-pressed="true">English</button>
        <button type="button" class="seg-btn" data-web-lang="ko" aria-pressed="false">한국어</button>
      </div>
      <form id="web-login-form">
        <label for="web-username" data-i18n="web.username">Username</label>
        <input id="web-username" name="username" type="text" required autocomplete="username" maxlength="64" />
        <label for="web-password" data-i18n="web.password">Password</label>
        <input id="web-password" name="password" type="password" required autocomplete="current-password" maxlength="256" />
        <button id="web-login-submit" class="primary" type="submit" data-i18n="web.signIn">Sign In</button>
        <p id="web-login-feedback" class="hint" role="alert" aria-live="polite"></p>
      </form>
      <p class="web-auth-guide hint" data-i18n="web.guide">Connect over HTTPS to use the server’s Orca connection.</p>
    </section>
    <main hidden>`;

const webHtml = desktopHtml
  .replace(cspTarget, webCsp)
  .replace(
    headerActionsTarget,
    `${headerActionsTarget}\n        <div id="web-user-bar" hidden><span id="web-user-label"><span id="web-user-name"></span> · <span id="web-user-role"></span></span><button id="web-logout" type="button" data-i18n="web.signOut">Sign Out</button></div>`
  )
  .replace('<main>', authPanelMarkup)
  .replace('id="desktop-guide-note"', 'id="desktop-guide-note" hidden')
  .replace('id="web-guide-note" hidden', 'id="web-guide-note"')
  .replace('<script src="renderer.js"></script>', '<script src="client.js"></script>');

await Promise.all([
  writeFile(new URL('index.html', publicDir), webHtml),
  writeFile(new URL('style.css', publicDir), `${sharedStyle}\n${webStyle}`),
  build({
    entryPoints: [fileURLToPath(url('../src/client.ts'))],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome110',
    outfile: fileURLToPath(new URL('client.js', publicDir))
  }),
  build({
    entryPoints: [fileURLToPath(url('../src/cli.ts'))],
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    outfile: fileURLToPath(new URL('server.cjs', distRoot))
  })
]);
