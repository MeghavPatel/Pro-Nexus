import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '..');

const { ProcessManager } = require(path.join(desktopRoot, 'dist', 'processManager.js'));

test('ProcessManager isolates owned PIDs and never kills external processes', async () => {
  const pm = new ProcessManager();
  const fakeExternalOllamaPid = 99999999;

  assert.equal(pm.isOwnedProcess(fakeExternalOllamaPid), false);
  const stoppedExternal = await pm.terminateOwnedProcess(fakeExternalOllamaPid);
  assert.equal(stoppedExternal, false);

  pm.registerOwnedProcess(424242);
  assert.equal(pm.isOwnedProcess(424242), true);
  assert.deepEqual(pm.getOwnedPids(), [424242]);

  pm.unregisterOwnedProcess(424242);
  assert.equal(pm.isOwnedProcess(424242), false);
});

test('Electron main.ts enforces clean quit on window close, companion:close, and sandbox: true', () => {
  const mainSrc = fs.readFileSync(path.join(desktopRoot, 'src', 'main.ts'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(desktopRoot, 'src', 'preload.ts'), 'utf8');

  // Window close must quit cleanly instead of opening Mini Mode
  const closeIdx = mainSrc.indexOf("mainWindow.on('close'");
  assert.ok(closeIdx !== -1, 'mainWindow close handler must exist');
  const closeBlock = mainSrc.slice(closeIdx, closeIdx + 500);
  assert.equal(closeBlock.includes('enterMiniMode()'), false, 'mainWindow close must never force Mini Mode');
  assert.ok(closeBlock.includes('app.quit()'), 'mainWindow close must quit cleanly');

  // Dynamic Island explicit close IPC handler must exist and hide companionWindow
  assert.ok(mainSrc.includes("ipcMain.on('companion:close'"), 'companion:close IPC handler must exist');
  assert.ok(preloadSrc.includes("ipcRenderer.send('companion:close')"), 'preload.ts must expose companion.close()');

  // Both Electron windows must keep sandbox: true and contextIsolation: true
  const sandboxMatches = mainSrc.match(/sandbox:\s*true/g) || [];
  assert.ok(sandboxMatches.length >= 2, 'Both mainWindow and companionWindow must keep sandbox: true');
  assert.ok(mainSrc.includes('isTrustedRendererFrame(event)'), 'IPC handlers must enforce trusted frame origin');

  // Single-instance guard and dynamic backend URL bridge must prevent port-8765 token mismatch
  assert.ok(mainSrc.includes('requestSingleInstanceLock()'), 'Electron must enforce single-instance lock');
  assert.ok(preloadSrc.includes("ipcRenderer.invoke('system:backend-url')"), 'preload.ts must expose getBackendUrl');
  const pmSrc = fs.readFileSync(path.join(desktopRoot, 'src', 'processManager.ts'), 'utf8');
  assert.ok(pmSrc.includes('findAvailablePort('), 'ProcessManager must fall back to free port if 8765 is occupied');
  assert.ok(pmSrc.includes("'X-NEXUS-Token': sessionToken"), 'ProcessManager must verify token before settling readiness');
});
