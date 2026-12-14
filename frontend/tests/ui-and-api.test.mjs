import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');

const esbuild = require(require.resolve('esbuild', { paths: [frontendRoot] }));
const React = require(require.resolve('react', { paths: [frontendRoot] }));
const ReactDOMServer = require(require.resolve('react-dom/server', { paths: [frontendRoot] }));

async function importTsxModule(relativeSrcPath) {
  const entry = path.join(frontendRoot, relativeSrcPath);
  const outFile = path.join(
    __dirname,
    `.tmp-${path.basename(relativeSrcPath, path.extname(relativeSrcPath))}-${Date.now()}-${Math.random().toString(16).slice(2)}.mjs`
  );
  await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    format: 'esm',
    jsx: 'automatic',
    outfile: outFile,
    external: ['react', 'react-dom', 'react-dom/server', 'lucide-react', 'react/jsx-runtime'],
  });
  try {
    return await import(pathToFileURL(outFile).href);
  } finally {
    fs.rmSync(outFile, { force: true });
  }
}

test('GrokBlob renders idle, listening, and processing SVG states cleanly', async () => {
  const { GrokBlob } = await importTsxModule('src/components/companion/GrokBlob.tsx');

  const idleHtml = ReactDOMServer.renderToStaticMarkup(React.createElement(GrokBlob, { state: 'idle', size: 'sm' }));
  assert.ok(idleHtml.includes('<svg'), 'Idle GrokBlob must render SVG orb');
  assert.equal(idleHtml.includes('animate-grok-swirl'), false, 'Idle orb must not swirl unnecessarily');

  const listeningHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(GrokBlob, { state: 'listening', size: 'md' })
  );
  assert.ok(listeningHtml.includes('animate-grok-swirl'), 'Listening orb should activate cosmic swirl');

  const processingHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(GrokBlob, { state: 'processing', size: 'lg' })
  );
  assert.ok(processingHtml.includes('width="52"'), 'Large GrokBlob must render 52px container');
});

test('DynamicIsland renders standby pill and ActionLogView renders audit header', async () => {
  globalThis.window = {
    location: { hash: '' },
    nexusAPI: { companion: { onStateChange: () => () => {} } },
  };
  const { DynamicIsland } = await importTsxModule('src/components/companion/DynamicIsland.tsx');
  const { ActionLogView } = await importTsxModule('src/components/actions/ActionLogView.tsx');
  const { MemoryManager } = await importTsxModule('src/components/memory/MemoryManager.tsx');
  const { ProjectList } = await importTsxModule('src/components/projects/ProjectList.tsx');
  const { Header } = await importTsxModule('src/components/layout/Header.tsx');

  const islandHtml = ReactDOMServer.renderToStaticMarkup(React.createElement(DynamicIsland, {}));
  assert.ok(islandHtml.includes('NEXUS Background'), 'Collapsed DynamicIsland should display default status');
  assert.ok(islandHtml.includes('Click to expand'), 'Collapsed pill should advertise click/double-click action');

  const actionHtml = ReactDOMServer.renderToStaticMarkup(React.createElement(ActionLogView, {}));
  assert.ok(actionHtml.includes('Level 2 Action Log &amp; Allowlist'), 'ActionLogView should display header');
  assert.ok(actionHtml.includes('Prompt-Injection Guarded'), 'ActionLogView should display safety guarantee');
  assert.ok(actionHtml.includes('File Organization Batches (24h Verified Undo)'), 'ActionLogView should display 24h Undo card');
  assert.ok(actionHtml.includes('Scoped Desktop Windows'), 'ActionLogView should display Phase 4B UIA panel');

  const memoryHtml = ReactDOMServer.renderToStaticMarkup(React.createElement(MemoryManager, {}));
  assert.ok(memoryHtml.includes('What I Learned'), 'MemoryManager should render What I Learned tab');
  assert.ok(memoryHtml.includes('Hybrid ON'), 'MemoryManager should advertise hybrid search toggle');
  assert.ok(memoryHtml.includes('Sync Vectors'), 'MemoryManager should include explicit vector sync control');

  const projectHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(ProjectList, { onSelectProject: () => {}, onStartDiscovery: () => {} })
  );
  assert.ok(projectHtml.includes('Read-Only Project Folder Helper'), 'ProjectList should render Project Intelligence helper');
  assert.ok(
    projectHtml.includes('Developer Project Planner &amp; Option Advisor'),
    'ProjectList should render Developer Project Planner & Option Advisor'
  );

  const headerHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(Header, {
      onMinimize: () => {},
      onExit: () => {},
      onEnterMiniMode: () => {},
      isInfoPanelOpen: false,
      onToggleInfoPanel: () => {},
      providerStatus: null,
      catalog: [],
      selectedModel: 'gemma3:1b',
      autoRouting: true,
      onToggleAutoRouting: () => {},
      isBusy: false,
      confirmedRestrictedModels: {},
      onSelectModel: () => {},
    })
  );
  assert.ok(headerHtml.includes('Auto'), 'Header should display Auto routing toggle');
  assert.ok(headerHtml.includes('Projects'), 'Header should keep Projects tab');
  assert.equal(headerHtml.includes('>Research<'), false, 'Header should not clutter top nav with Research');
  assert.equal(headerHtml.includes('>Actions<'), false, 'Header should not clutter top nav with Actions');
  assert.equal(headerHtml.includes('>Memory<'), false, 'Header should not clutter top nav with Memory');

  const { SettingsView } = await importTsxModule('src/components/settings/SettingsView.tsx');
  const settingsHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(SettingsView, {
      metrics: {
        cpu_percent: 20,
        ram_used_gb: 9,
        ram_total_gb: 16,
        ram_available_gb: 7,
        ram_load_percent: 56,
        status: 'normal',
        active_tasks_count: 0,
        can_start_heavy_task: true,
        hardware_tier_label: 'Balanced (16 GB RAM)',
        timestamp: 0,
      },
      onExitApp: () => {},
    })
  );
  assert.ok(settingsHtml.includes('Local AI Speed Benchmarks (On-Demand)'), 'SettingsView should render Benchmarks card');
  assert.ok(settingsHtml.includes('AI Task Assignment'), 'SettingsView should render Task Assignment card');
  assert.ok(settingsHtml.includes('Mute CPU / RAM Resource Alerts in Chat'), 'SettingsView should render Mute Alerts switch');
});

test('api.ts attaches X-NEXUS-Token and enforces user_typed / shutdown headers', async () => {
  const calls = [];
  globalThis.window = {
    nexusAPI: {
      system: {
        getSessionToken: async () => 'test-secret-token-123',
      },
    },
  };
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      json: async () => ({ handled: true, mode: 'executed', reply: 'Opened Chrome.' }),
    };
  };

  const { api } = await importTsxModule('src/services/api.ts');

  const routed = await api.actions.route('open chrome', 'user_typed');
  assert.equal(routed.reply, 'Opened Chrome.');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:8765/api/actions/route');
  assert.equal(calls[0].init.headers.get('X-NEXUS-Token'), 'test-secret-token-123');
  assert.deepEqual(JSON.parse(calls[0].init.body), { message: 'open chrome', input_source: 'user_typed' });

  await api.system.shutdown();
  assert.equal(calls[1].url, 'http://127.0.0.1:8765/api/system/shutdown');
  assert.equal(calls[1].init.headers.get('X-NEXUS-Token'), 'test-secret-token-123');
  assert.equal(calls[1].init.headers.get('X-NEXUS-Confirm'), 'shutdown');

  await api.system.selfQuery('how much RAM is free?', 'user_typed');
  assert.equal(calls[2].url, 'http://127.0.0.1:8765/api/system/self-query');
  assert.equal(calls[2].init.headers.get('X-NEXUS-Token'), 'test-secret-token-123');
  assert.deepEqual(JSON.parse(calls[2].init.body), { message: 'how much RAM is free?', input_source: 'user_typed' });
});

test('SettingsView derives hardware-scaled RAM presets without exceeding host RAM', async () => {
  const { deriveHardwareRamBounds, SettingsView } = await importTsxModule('src/components/settings/SettingsView.tsx');

  const bounds16 = deriveHardwareRamBounds(15.7);
  assert.equal(bounds16.maxRamGb, 12);
  assert.deepEqual(bounds16.presetsGb, [2, 4, 6, 8, 12]);
  assert.ok(bounds16.presetsGb.every((v) => v <= 15.7));

  const bounds64 = deriveHardwareRamBounds(64);
  assert.equal(bounds64.maxRamGb, 48);
  assert.ok(bounds64.presetsGb.includes(32));
  assert.ok(bounds64.presetsGb.includes(48));
  assert.ok(bounds64.presetsGb.every((v) => v <= 64));

  const settings16Html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(SettingsView, {
      metrics: {
        cpu_percent: 25,
        ram_used_gb: 6.2,
        ram_total_gb: 15.7,
        ram_available_gb: 9.5,
        ram_load_percent: 39,
        status: 'normal',
        active_tasks_count: 0,
        can_start_heavy_task: true,
        timestamp: 0,
      },
      onExitApp: () => {},
    })
  );
  assert.ok(settings16Html.includes('Max selectable: 12 GB'));
  assert.equal(settings16Html.includes('>32 GB<'), false);
  assert.ok(settings16Html.includes('Voice Intelligence'));
  assert.ok(settings16Html.includes('Push-to-Talk Only'));
  assert.ok(settings16Html.includes('Appearance &amp; Spatial Theme'));
  assert.ok(settings16Html.includes('Light Glass'));
  assert.ok(settings16Html.includes('Dark Mode'));

  const darkSettingsHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(SettingsView, {
      metrics: {
        cpu_percent: 25,
        ram_used_gb: 6.2,
        ram_total_gb: 15.7,
        ram_available_gb: 9.5,
        ram_load_percent: 39,
        status: 'normal',
        active_tasks_count: 0,
        can_start_heavy_task: true,
        timestamp: 0,
      },
      onExitApp: () => {},
      theme: 'dark',
    })
  );
  assert.ok(darkSettingsHtml.includes('aria-pressed="true"'));
});

test('GrokBlob speaking state, WAV encoder, and VoiceSettingsCard render cleanly', async () => {
  const { GrokBlob } = await importTsxModule('src/components/companion/GrokBlob.tsx');
  const { encodeMonoWav16k } = await importTsxModule('src/hooks/usePushToTalk.ts');
  const { VoiceSettingsCard } = await importTsxModule('src/components/settings/VoiceSettingsCard.tsx');

  const speakingHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(GrokBlob, { state: 'speaking', size: 'md' })
  );
  assert.ok(speakingHtml.includes('animate-grok-swirl'));
  assert.ok(speakingHtml.includes('bg-emerald-400/40'));

  const voiceHtml = ReactDOMServer.renderToStaticMarkup(React.createElement(VoiceSettingsCard, {}));
  assert.ok(voiceHtml.includes('Push-to-Talk Only'));
  assert.ok(voiceHtml.includes('Alt+Shift+V'));

  const wavBlob = encodeMonoWav16k([new Float32Array(4800)], 48000);
  const bytes = new Uint8Array(await wavBlob.arrayBuffer());
  assert.equal(wavBlob.type, 'audio/wav');
  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...bytes.slice(8, 12)), 'WAVE');
  // 4800 samples at 48kHz downsampled 3:1 -> 1600 samples * 2 bytes + 44 header = 3244 bytes
  assert.equal(bytes.length, 3244);
});
