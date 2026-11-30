import { app, BrowserWindow, ipcMain, session } from 'electron';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DemoAdapter, type ItemPort } from '../../../packages/core/src/index.ts';
import { OrcaReadAdapter } from '../../../packages/orca-adapter/src/index.ts';
import { pairingPath, RemoteSession } from './remote-session.ts';
import { validateChoice, validateList, validateRef, validateStatus } from './validation.ts';
import { parseLocale } from './i18n.ts';

const productName = 'Orca Activity Deck';
if (app.isPackaged) {
  // Use the installed profile name for storage even after the menu gets its display name.
  const profile = app.getPath('userData');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
}
app.prependOnceListener('will-finish-launching', () => app.setName(productName));

const demoFlag = '--orca-start-demo';
const remoteFlag = '--orca-start-remote';
const launchMode = process.argv.includes(demoFlag) ? 'demo' :
  process.argv.includes(remoteFlag) ? 'remote' : process.env.ORCA_WIDGET_MODE;
const resumeRemote = launchMode === undefined && (app.isPackaged || existsSync(pairingPath()));
const mode = launchMode === 'live' ? 'live' : launchMode === 'remote' || resumeRemote ? 'remote' : 'demo';
const liveMode = mode === 'live';
const remote = mode === 'remote' ? new RemoteSession() : undefined;
const localAdapter = mode === 'demo' ? new DemoAdapter() : new OrcaReadAdapter();
const getAdapter = (): ItemPort => remote ? remote.adapter : localAdapter;
const file = path.join(__dirname, 'index.html');
const trustedURL = pathToFileURL(file).href;
let window: BrowserWindow | null = null;
const localePath = path.join(app.getPath('userData'), 'language');
function savedLocale() {
  try {
    return parseLocale(readFileSync(localePath, 'utf8').trim());
  } catch {
    return undefined;
  }
}
function authorized(event: Electron.IpcMainInvokeEvent): void {
  if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || event.senderFrame.url !== trustedURL) throw Error('Unauthorized IPC sender');
}
function registerIpc(): void {
  let restoring: Promise<void> | undefined;
  ipcMain.handle('app:get-locale', (event, ...args: unknown[]) => {
    authorized(event);
    if (args.length) throw Error('Invalid request shape');
    return savedLocale();
  });
  ipcMain.handle('app:set-locale', (event, ...args: unknown[]) => {
    authorized(event);
    const locale = parseLocale(args[0]);
    if (args.length !== 1 || !locale) throw Error('Unsupported language preference');
    mkdirSync(path.dirname(localePath), { recursive: true });
    const temporary = `${localePath}.${randomUUID()}`;
    try {
      writeFileSync(temporary, locale, { encoding: 'utf8', flag: 'wx' });
      renameSync(temporary, localePath);
    } finally {
      rmSync(temporary, { force: true });
    }
  });
  ipcMain.handle('app:get-fullscreen', (event, ...args: unknown[]) => {
    authorized(event);
    if (args.length) throw Error('Invalid request shape');
    const target = window!;
    return target.isFullScreen() || process.platform === 'darwin' && target.isSimpleFullScreen();
  });
  ipcMain.handle('app:set-fullscreen', (event, ...args: unknown[]) => {
    authorized(event);
    if (args.length !== 1 || typeof args[0] !== 'boolean') throw Error('Invalid fullscreen state');
    const target = window!;
    if (process.platform === 'darwin' && !target.isFullScreen()) {
      target.setSimpleFullScreen(args[0]);
      return target.isSimpleFullScreen();
    }
    target.setFullScreen(args[0]);
  });
  ipcMain.handle('app:toggle-mode', (event, ...args: unknown[]) => {
    authorized(event);
    if (args.length) throw Error('Invalid request shape');
    const launchArgs = process.argv.slice(1).filter(arg => arg !== demoFlag && arg !== remoteFlag);
    app.relaunch({ args: [...launchArgs, mode === 'remote' ? demoFlag : remoteFlag] });
    app.quit();
  });
  ipcMain.handle('remote:status', async event => {
    authorized(event);
    if (!remote) throw new Error('원격 Orca 모드에서만 연결할 수 있습니다.');
    await (restoring ??= remote.restore());
    return remote.status();
  });
  ipcMain.handle('remote:pair', async (event, payload: unknown, endpointOverride?: unknown) => {
    authorized(event);
    if (!remote) throw new Error('원격 Orca 모드에서만 연결할 수 있습니다.');
    await (restoring ??= remote.restore());
    return remote.pair(payload, endpointOverride);
  });
  ipcMain.handle('remote:disconnect', async (event, ...args: unknown[]) => {
    authorized(event);
    if (args.length) throw Error('Invalid request shape');
    if (!remote) throw new Error('원격 Orca 모드에서만 연결을 해제할 수 있습니다.');
    await (restoring ??= remote.restore());
    remote.disconnect();
  });
  ipcMain.handle('demo:listBots', (event, ...args: unknown[]) => { authorized(event); if (args.length) throw Error('Invalid request shape'); return getAdapter().listBots(); });
  ipcMain.handle('demo:listItems', (event, payload: unknown) => { authorized(event); return getAdapter().listItems(validateList(payload)); });
  ipcMain.handle('demo:getItem', (event, payload: unknown) => { authorized(event); return getAdapter().getItem(validateRef(payload)); });
  ipcMain.handle('demo:submitChoice', (event, payload: unknown) => { authorized(event); return getAdapter().submitChoice(validateChoice(payload)); });
  ipcMain.handle('demo:changeItemStatus', (event, payload: unknown) => { authorized(event); return getAdapter().changeItemStatus(validateStatus(payload)); });
}
async function createWindow(): Promise<void> {
  const isMac = process.platform === 'darwin';
  window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: '#06080d',
    autoHideMenuBar: true,
    ...(isMac ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 14, y: 15 } } : {}),
    title: productName,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments: [`--orca-widget-mode=${mode}`],
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true
    }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const target = window;
  target.on('enter-full-screen', () => target.webContents.send('app:fullscreen-changed', true));
  target.on('leave-full-screen', () => target.webContents.send('app:fullscreen-changed', false));
  window.webContents.on('will-navigate', (event, url) => { if (url !== trustedURL) event.preventDefault(); });
  await window.loadFile(file);
  if (liveMode && process.env.ORCA_SMOKE_TEST === 'live') {
    try {
      const result = await window.webContents.executeJavaScript(`(async () => {
        const wait = async test => {
          for (let i = 0; i < 100; i++) {
            if (test()) return;
            await new Promise(resolve => setTimeout(resolve, 100));
          }
          throw Error('Live Orca UI did not load');
        };
        await wait(() => document.querySelector('[data-item-key]'));
        const count = document.querySelectorAll('[data-item-key]').length;
        const filter = document.getElementById('status-filter');
        filter.value = 'needs_you';
        filter.dispatchEvent(new Event('change'));
        await wait(() => !document.getElementById('loading').textContent && document.querySelector('[data-item-key]'));
        document.querySelector('[data-item-key]').click();
        await wait(() => document.querySelector('#detail .choice'));
        return {
          count,
          badge: document.getElementById('demo-badge').textContent,
          choices: document.querySelectorAll('#detail .choice').length,
          writeDisabled: !document.querySelector('#detail form')
        };
      })()`);
      if (!result.badge.includes('읽기 전용') || result.choices < 1 || !result.writeDisabled) {
        throw Error('Live Orca smoke assertion failed');
      }
      console.log('ELECTRON_LIVE_SMOKE_OK', JSON.stringify(result));
      app.quit();
    } catch (error) { console.error('ELECTRON_LIVE_SMOKE_FAILED', error); app.exit(1); }
  } else if (mode === 'demo' && process.env.ORCA_SMOKE_TEST === '1') {
    try {
      const result = await window.webContents.executeJavaScript(`(async () => {
        const wait = async test => { for (let i = 0; i < 60; i++) { if (test()) return; await new Promise(resolve => setTimeout(resolve, 100)); } throw Error('Timed out waiting for UI state'); };
        await wait(() => document.querySelectorAll('[data-item-key]').length === 6);
        if (document.documentElement.lang !== 'en') throw Error('Fresh profile must start in English');
        const menu = document.getElementById('command-menu');
        const menuToggle = document.getElementById('command-menu-toggle');
        if (menu.open || menu.contains(document.getElementById('view-deck-btn')) || menu.contains(document.getElementById('view-flow-btn'))) throw Error('Deck and Flow must stay outside the closed menu');
        menuToggle.click();
        if (!menu.open || document.getElementById('settings-open').getBoundingClientRect().height === 0) throw Error('Actions must appear in the menu');
        document.getElementById('settings-open').click();
        await wait(() => !document.getElementById('settings-panel').hidden);
        if (menu.open) throw Error('Menu did not close on action');
        document.getElementById('tab-btn-display').click();
        document.getElementById('lang-ko-btn').click();
        document.getElementById('tab-btn-diagnostics').click();
        if (document.documentElement.lang !== 'ko' || document.getElementById('tab-btn-diagnostics').textContent !== '진단 · 명령') throw Error('Korean preference did not survive a tab switch');
        document.getElementById('tab-btn-display').click();
        document.getElementById('lang-en-btn').click();
        document.getElementById('tab-btn-connection').click();
        const guide = document.getElementById('connection-guide');
        document.querySelector('#connection-guide summary').click();
        await wait(() => guide.open);
        const guideReady = guide.open && guide.textContent.includes('orca-ide pair') && !document.getElementById('desktop-guide-note').hidden && document.getElementById('android-guide-note').hidden;
        document.getElementById('settings-close').click();
        await wait(() => document.getElementById('settings-panel').hidden);
        const detailDialog = document.getElementById('detail-panel');
        const firstPad = document.querySelector('[data-item-key]');
        const firstPadKey = firstPad.dataset.itemKey;
        firstPad.focus();
        firstPad.click();
        const dialogFocused = detailDialog.open && detailDialog.contains(document.activeElement);
        document.getElementById('detail-close').click();
        const focusRestored = !detailDialog.open && document.activeElement.dataset.itemKey === firstPadKey;
        const initial = document.querySelectorAll('[data-item-key]').length;
        const bot = document.getElementById('bot-filter'); bot.value = 'bot-b'; bot.dispatchEvent(new Event('change'));
        await wait(() => document.querySelectorAll('[data-item-key]').length === 3);
        const filtered = document.querySelectorAll('[data-item-key]').length;
        const status = document.getElementById('status-filter'); status.value = 'needs_you'; status.dispatchEvent(new Event('change'));
        await wait(() => document.querySelectorAll('[data-item-key]').length === 1);
        document.querySelector('[data-item-key]').click();
        await wait(() => !!document.querySelector('input[name="choice"]'));
        if (document.getElementById('item-status-form')) throw Error('An open question should only show reply controls');
        document.querySelector('input[name="choice"]').click(); document.querySelector('#detail form button[type="submit"]').click();
        await wait(() => document.getElementById('notice').textContent.includes('Demo change confirmed') && document.querySelectorAll('[data-item-key]').length === 0);
        return { title: document.title, settingsBrand: document.getElementById('settings-eyebrow').textContent, badge: document.getElementById('demo-badge')?.textContent, guideReady, dialogFocused, focusRestored, initial, filtered, remaining: document.querySelectorAll('[data-item-key]').length, answered: document.getElementById('detail').textContent.includes('In progress'), api: typeof window.orcaDemo?.listBots };
      })()`);
      if (app.getName() !== productName || !result.title.startsWith(productName) || result.settingsBrand !== productName) {
        throw Error('Installed application branding does not match the displayed product name');
      }
      if (savedLocale() !== 'en') throw Error('Desktop language preference was not saved to the app profile');
      if (!result.badge?.includes('DEMO') || !result.guideReady || !result.dialogFocused || !result.focusRestored || result.initial !== 6 || result.filtered !== 3 || result.remaining !== 0 || !result.answered || result.api !== 'function') throw Error('Smoke assertion failed: ' + JSON.stringify(result));
      console.log('ELECTRON_SMOKE_OK', JSON.stringify(result));
      app.quit();
    } catch (error) { console.error('ELECTRON_SMOKE_FAILED', error); app.exit(1); }
  }
}
app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId('dev.orcawidget.desktop');
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  registerIpc();
  await createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) void createWindow(); });
}).catch(error => { console.error(error); app.exit(1); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
