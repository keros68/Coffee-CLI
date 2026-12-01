import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function loadTsModule(relPath, mocks = {}) {
  const fileUrl = new URL(relPath, import.meta.url);
  const source = fs.readFileSync(fileUrl, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const mod = { exports: {} };
  const ctx = vm.createContext({
    module: mod,
    exports: mod.exports,
    require: (spec) => {
      if (spec in mocks) return mocks[spec];
      throw new Error(`Unexpected import: ${spec}`);
    },
  });
  new vm.Script(compiled, { filename: fileUrl.pathname }).runInContext(ctx);
  return mod.exports;
}

const sessionGroups = loadTsModule('../src/lib/session-groups.ts', {
  '../tauri': {},
});

const {
  isWindowsLauncherTitle,
  shouldIgnoreTerminalTitle,
  resolveTabTitle,
} = loadTsModule('../src/lib/tab-title.ts', {
  '../tauri': {},
  '../store/app-state': {},
  './session-groups': sessionGroups,
});

// 1. Windows shell launcher titles are detected and ignored for AI CLI tabs.
assert.equal(isWindowsLauncherTitle('C:\\WINDOWS\\system32\\cmd.exe'), true);
assert.equal(isWindowsLauncherTitle('C:\\Windows\\System32\\cmd.exe - agy --dangerously-skip-permissions'), true);
assert.equal(isWindowsLauncherTitle('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'), true);
assert.equal(isWindowsLauncherTitle('C:\\Program Files\\PowerShell\\7\\pwsh.exe'), true);
assert.equal(isWindowsLauncherTitle('coffeecli'), false);
assert.equal(isWindowsLauncherTitle('Fix cmd.exe quoting bug'), false);
assert.equal(isWindowsLauncherTitle('cmd.exe quoting bug'), false);
assert.equal(isWindowsLauncherTitle('powershell.exe 弹窗问题'), false);

assert.equal(shouldIgnoreTerminalTitle('antigravity', 'C:\\WINDOWS\\system32\\cmd.exe'), true);
assert.equal(shouldIgnoreTerminalTitle('antigravity', ''), false);
assert.equal(shouldIgnoreTerminalTitle('muse', 'Anything'), true);
assert.equal(shouldIgnoreTerminalTitle('terminal', 'C:\\WINDOWS\\system32\\cmd.exe'), false);
assert.equal(shouldIgnoreTerminalTitle('claude', 'Fix tab highlight'), false);

// 2. Antigravity tab falls back to folder name instead of cmd.exe when unbound.
assert.equal(
  resolveTabTitle({
    tool: 'antigravity',
    baseTitle: 'coffeecli',
    toolTitle: 'C:\\WINDOWS\\system32\\cmd.exe - agy',
    savedSession: undefined,
    renamed: {},
    autoNamed: {},
    autoNameOn: true,
  }),
  'coffeecli',
);

// 3. Antigravity tab resolves manual rename > auto-name > native session title.
const agySession = {
  id: 'antigravity_native_abc',
  name: 'Highlight active conversation',
  tool: 'antigravity',
  cwd: 'D:\\work\\coffeecli',
  session_token: 'abc',
  saved_at: '1788710400000',
};

assert.equal(
  resolveTabTitle({
    tool: 'antigravity',
    baseTitle: 'coffeecli',
    toolTitle: 'C:\\WINDOWS\\system32\\cmd.exe',
    savedSession: agySession,
    renamed: {},
    autoNamed: {},
    autoNameOn: true,
  }),
  'coffeecli | Highlight active conversation',
);

assert.equal(
  resolveTabTitle({
    tool: 'antigravity',
    baseTitle: 'coffeecli',
    toolTitle: 'C:\\WINDOWS\\system32\\cmd.exe',
    savedSession: agySession,
    renamed: {},
    autoNamed: { 'antigravity:antigravity_native_abc': 'coffeecli｜高亮当前会话' },
    autoNameOn: true,
  }),
  'coffeecli｜高亮当前会话',
);

assert.equal(
  resolveTabTitle({
    tool: 'antigravity',
    baseTitle: 'coffeecli',
    toolTitle: 'C:\\WINDOWS\\system32\\cmd.exe',
    savedSession: agySession,
    renamed: { 'antigravity:antigravity_native_abc': '我的自定义标题' },
    autoNamed: { 'antigravity:antigravity_native_abc': 'coffeecli｜高亮当前会话' },
    autoNameOn: true,
  }),
  '我的自定义标题',
);

// 4. Generic placeholder session title does not replace a real project folder name
// unless an auto-name is present (keeping tab and sidebar in sync).
assert.equal(
  resolveTabTitle({
    tool: 'antigravity',
    baseTitle: 'coffeecli',
    toolTitle: 'C:\\WINDOWS\\system32\\cmd.exe',
    savedSession: { ...agySession, name: 'Antigravity Session' },
    renamed: {},
    autoNamed: {},
    autoNameOn: true,
  }),
  'coffeecli',
);

assert.equal(
  resolveTabTitle({
    tool: 'antigravity',
    baseTitle: 'coffeecli',
    toolTitle: 'C:\\WINDOWS\\system32\\cmd.exe',
    savedSession: { ...agySession, name: 'Antigravity Session' },
    renamed: {},
    autoNamed: { 'antigravity:antigravity_native_abc': 'coffeecli｜高亮当前会话' },
    autoNameOn: true,
  }),
  'coffeecli｜高亮当前会话',
);

// 5. Native OSC title tools keep their live title unless manually renamed.
assert.equal(
  resolveTabTitle({
    tool: 'claude',
    baseTitle: 'coffeecli',
    toolTitle: 'Live Claude Title',
    savedSession: { ...agySession, tool: 'claude', id: 'c1' },
    renamed: {},
    autoNamed: { 'claude:c1': 'coffeecli｜Auto Title' },
    autoNameOn: true,
  }),
  'Live Claude Title',
);

assert.equal(
  resolveTabTitle({
    tool: 'claude',
    baseTitle: 'coffeecli',
    toolTitle: 'Live Claude Title',
    savedSession: { ...agySession, tool: 'claude', id: 'c1' },
    renamed: { 'claude:c1': 'Manual Claude Title' },
    autoNamed: {},
    autoNameOn: true,
  }),
  'Manual Claude Title',
);

console.log('OK: tab-title launcher filtering and session title linking passed');
