import { copyFile, readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const url = value => new URL(value, import.meta.url);
const output = url('../app/build/generated/widgetAssets/widget/');
await mkdir(output, { recursive: true });

const [html, sharedStyle, mobileStyle] = await Promise.all([
  readFile(url('../../desktop/src/index.html'), 'utf8'),
  readFile(url('../../desktop/src/style.css'), 'utf8'),
  readFile(url('../web/style.css'), 'utf8')
]);
const modeSwitchBtn = '<button id="mode-switch" type="button" class="btn-ghost">원격 Orca 열기</button>';
const remoteFormEnd = '</form>';
if (!html.includes(modeSwitchBtn)) throw new Error('The shared mode switch is missing.');
const usbFormMarkup = `</form>
        <form id="usb-connect" class="connect-form" hidden>
          <label for="usb-port">USB 브리지 포트 (호스트 127.0.0.1)</label>
          <input id="usb-port" type="number" min="1024" max="65535" value="18765" required />
          <label for="usb-token">브리지 토큰 (선택 · 설정한 경우만)</label>
          <input id="usb-token" type="password" maxlength="256" autocomplete="off" spellcheck="false" placeholder="비워두면 토큰 없이 연결" />
          <div class="connect-actions">
            <button id="usb-submit" type="submit" class="primary">USB 브리지 연결</button>
          </div>
          <p id="usb-feedback" class="hint" role="status" aria-live="polite"></p>
        </form>`;
const mobileHtml = html
  .replace('id="desktop-guide-note"', 'id="desktop-guide-note" hidden')
  .replace('id="android-guide-note" hidden', 'id="android-guide-note"')
  .replace(modeSwitchBtn, `${modeSwitchBtn.replace('type="button"', 'type="button" hidden')}\n        <button id="usb-mode-switch" type="button" class="btn-ghost" hidden>USB 브리지</button>`)
  .replace(remoteFormEnd, usbFormMarkup);

await Promise.all([
  writeFile(new URL('index.html', output), mobileHtml),
  writeFile(new URL('style.css', output), sharedStyle + '\n' + mobileStyle),
  build({
    entryPoints: [fileURLToPath(url('../web/entry.ts'))],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome100',
    outfile: fileURLToPath(new URL('renderer.js', output))
  })
]);


const projectLicense = url('../../../LICENSE');
const licenseDirectory = new URL('../licenses/', output);
try {
  await mkdir(licenseDirectory, { recursive: true });
  await copyFile(projectLicense, new URL('Activity-Deck-LICENSE', licenseDirectory));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
