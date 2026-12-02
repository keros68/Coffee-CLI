// Regression tests for terminal-path-links.ts: which tokens of a terminal line
// become path candidates, and how existence lookups are cached.
//
// Same harness as run-session-autoname-test.mjs: transpile the real source with
// the bundled `typescript` package and run it in a VM with stubbed imports.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const calls = [];
const onDisk = new Set(['src/a.ts', 'README.md']);
const commands = {
  resolveExistingPaths: async (cwd, candidates) => {
    calls.push(plain(candidates));
    return candidates.map(p => (onDisk.has(p) ? `${cwd}\\${p}` : null));
  },
};

const url = fileURLToPath(new URL('../src/lib/terminal-path-links.ts', import.meta.url));
const tree = ts.createSourceFile(url, readFileSync(url, 'utf8'), ts.ScriptTarget.Latest, true);
const source = tree.statements
  .filter(node => !ts.isImportDeclaration(node))
  .map(node => node.getText(tree).replace(/^export /, ''))
  .join('\n');
const lib = runInNewContext(
  ts.transpileModule(`${source}\n;({ findPathCandidates, resolvePathCandidates });`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText,
  { console, commands, Date },
);

// Arrays from the VM realm have their own prototype; copy them for deepEqual.
const plain = value => JSON.parse(JSON.stringify(value));
const paths = text => plain(lib.findPathCandidates(text).map(c => c.path));
const spans = text => plain(lib.findPathCandidates(text).map(c => text.slice(c.index, c.index + c.length)));
const resolve = async (dir, list) => plain(await lib.resolvePathCandidates(dir, list));

// ─── candidates ─────────────────────────────────────────────────────────────
assert.deepEqual(paths('Update(src/components/App.tsx)'), ['src/components/App.tsx'], 'tool call brackets');
assert.deepEqual(paths('see src/a.ts:42:7, then'), ['src/a.ts']);
assert.deepEqual(spans('see src/a.ts:42:7, then'), ['src/a.ts:42:7'], 'the line suffix is part of the link');
assert.deepEqual(paths('open `D:\\work\\论文\\草稿.md`。'), ['D:\\work\\论文\\草稿.md'], 'CJK path, backticks, CJK full stop');
assert.deepEqual(paths('写入了 README.md，并且'), ['README.md'], 'bare file name with an extension');
assert.deepEqual(paths('read @src/lib/x.ts'), ['src/lib/x.ts'], 'Claude Code @reference');
assert.deepEqual(paths('**notes/plan.md**'), ['notes/plan.md'], 'markdown bold');
assert.deepEqual(paths('│ src/a.ts │'), ['src/a.ts'], 'box drawing frame');
assert.deepEqual(paths('a.ts#L10-L20'), ['a.ts']);
assert.deepEqual(paths('https://example.com/a.ts'), [], 'URLs are left alone');
assert.deepEqual(paths('v3.6.6 at 12:30 -- --flag=a/b'), [], 'versions, times, flags');
assert.deepEqual(paths('TUI 和 desktop 的 / 区别'), [], 'a lone slash');
assert.deepEqual(paths('Coffee CLI_3.6.6_x64-setup.exe'), ['CLI_3.6.6_x64-setup.exe'], 'unquoted spaces without drive prefix split the path');
assert.ok(
  paths('• 安装包：D:/work/coffeecli-up/target/release/bundle/nsis/Coffee CLI_3.6.6_x64-setup.exe')
    .includes('D:/work/coffeecli-up/target/release/bundle/nsis/Coffee CLI_3.6.6_x64-setup.exe'),
  'drive-letter path with space and file extension is captured as a whole candidate',
);
assert.ok(
  paths('run "C:\\Program Files\\Git\\bin\\git.exe" now')
    .includes('C:\\Program Files\\Git\\bin\\git.exe'),
  'quoted path with spaces is captured as a whole candidate',
);
assert.ok(
  paths('• 更新 /06科技创新/十大进展/AGENTS.mdAGENTS.md 固化')
    .includes('/06科技创新/十大进展/AGENTS.md'),
  'glued doubled basename is split out as a candidate',
);
assert.ok(
  paths('14.pngE:/26工作/50孙吴项目/典型生态问题专项报告/Markdown版/图件/image13-crop-14.png）')
    .includes('E:/26工作/50孙吴项目/典型生态问题专项报告/Markdown版/图件/image13-crop-14.png'),
  'embedded drive-letter path glued after another filename is extracted',
);
assert.ok(
  paths('（/50孙吴项目/图件/image13-crop-14.pngE:/26工作/50孙吴项目/图件/image13-crop-14.png）')
    .includes('/50孙吴项目/图件/image13-crop-14.png'),
  'prefix before an embedded drive-letter path is also extracted',
);

// ─── lookups ────────────────────────────────────────────────────────────────
const cwd = 'D:\\p';
assert.deepEqual(await resolve(cwd, ['src/a.ts', 'nope.md']), ['D:\\p\\src/a.ts', null]);
assert.equal(calls.length, 1);
assert.deepEqual(await resolve(cwd, ['src/a.ts', 'nope.md']), ['D:\\p\\src/a.ts', null]);
assert.equal(calls.length, 1, 'cached hits and recent misses skip the backend');
await resolve('D:\\other', ['src/a.ts']);
assert.equal(calls.length, 2, 'the cache is per cwd');
assert.deepEqual(await resolve(cwd, ['README.md', 'README.md']), ['D:\\p\\README.md', 'D:\\p\\README.md']);
assert.deepEqual(calls.at(-1), ['README.md'], 'duplicates are looked up once');

commands.resolveExistingPaths = async () => { throw new Error('offline'); };
assert.deepEqual(await resolve(cwd, ['x/y.ts']), [null], 'a backend failure links nothing');

// File actions run after the complete click, not on mousedown. Closing the
// portal on mousedown can let the same gesture activate the xterm link below.
{
  const menuUrl = fileURLToPath(new URL('../src/components/center/TermContextMenu.tsx', import.meta.url));
  const menuTree = ts.createSourceFile(menuUrl, readFileSync(menuUrl, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let fileActionButton;
  function visitMenu(node) {
    if (ts.isJsxOpeningElement(node) && node.tagName.getText(menuTree) === 'button'
      && node.attributes.properties.some(attribute => ts.isJsxAttribute(attribute)
        && attribute.name.getText(menuTree) === 'title'
        && attribute.initializer?.getText(menuTree) === '{path}')) {
      fileActionButton = node;
    }
    ts.forEachChild(node, visitMenu);
  }
  visitMenu(menuTree);
  assert.ok(fileActionButton, 'file action button exists');
  const attributes = fileActionButton.attributes.properties
    .filter(ts.isJsxAttribute)
    .map(attribute => attribute.name.getText(menuTree));
  assert.ok(attributes.includes('onClick'), 'file actions use click');
  assert.ok(!attributes.includes('onMouseDown'), 'file actions never close the menu on mousedown');
  const click = fileActionButton.attributes.properties.find(attribute =>
    ts.isJsxAttribute(attribute) && attribute.name.getText(menuTree) === 'onClick');
  assert.match(click.getText(menuTree), /event\.stopPropagation\(\)/, 'the action cannot bubble into another open action');

  const explorerUrl = fileURLToPath(new URL('../src/components/left/Explorer.tsx', import.meta.url));
  const explorerTree = ts.createSourceFile(explorerUrl, readFileSync(explorerUrl, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let explorerMenu;
  function visitExplorer(node) {
    if (ts.isJsxOpeningElement(node) && node.tagName.getText(explorerTree) === 'div'
      && node.attributes.properties.some(attribute => ts.isJsxAttribute(attribute)
        && attribute.name.getText(explorerTree) === 'className'
        && attribute.initializer?.getText(explorerTree) === '"ctx-menu"')) {
      explorerMenu = node;
    }
    ts.forEachChild(node, visitExplorer);
  }
  visitExplorer(explorerTree);
  assert.ok(explorerMenu);
  const guard = explorerMenu.attributes.properties.find(attribute =>
    ts.isJsxAttribute(attribute) && attribute.name.getText(explorerTree) === 'onClick');
  assert.match(guard?.getText(explorerTree) ?? '', /event\.stopPropagation\(\)/,
    'workspace file-menu clicks cannot bubble to the file row');
}

// xterm forwards every mouse button to ILink.activate. Execute the actual
// production callbacks to prove only the primary button opens a link.
{
  const tierUrl = fileURLToPath(new URL('../src/components/center/TierTerminal.tsx', import.meta.url));
  const tierTree = ts.createSourceFile(tierUrl, readFileSync(tierUrl, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const activations = [];
  function visitTier(node) {
    if (ts.isPropertyAssignment(node) && node.name.getText(tierTree) === 'activate'
      && ts.isArrowFunction(node.initializer)) {
      activations.push(node.initializer);
    }
    ts.forEachChild(node, visitTier);
  }
  visitTier(tierTree);
  assert.equal(activations.length, 3, 'OSC 8, file-path, and URL activations are covered');

  const expectedTargets = [
    'https://example.com/osc8',
    'D:\\work\\coffeecli-up\\README.md',
    'https://example.com/plain',
  ];
  for (const [index, activation] of activations.entries()) {
    const opened = [];
    const activate = runInNewContext(
      ts.transpileModule(`(${activation.getText(tierTree)})`, {
        compilerOptions: { target: ts.ScriptTarget.ES2022 },
      }).outputText,
      {
        commands: { openUrl: target => { opened.push(target); return Promise.resolve(); } },
        parseOsc8Link: uri => ({ target: uri, localPath: null }),
        absolute: expectedTargets[1],
        raw: expectedTargets[2],
      },
    );
    activate({ button: 2 }, expectedTargets[0]);
    assert.equal(opened.length, 0, `activation ${index + 1} ignores the right button`);
    activate({ button: 1 }, expectedTargets[0]);
    assert.equal(opened.length, 0, `activation ${index + 1} ignores the middle button`);
    activate({ button: 0 }, expectedTargets[0]);
    assert.deepEqual(opened, [expectedTargets[index]], `activation ${index + 1} still opens on the primary button`);
  }
}

console.log('terminal path links, file-menu click ordering, and link mouse buttons: all tests passed');
