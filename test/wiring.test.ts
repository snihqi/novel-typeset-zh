import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

// npm test 在项目根目录跑，直接以当前目录为基准，避免用 import.meta（tsconfig 的 module 目标不允许）
const root = process.cwd();
const read = (relative: string): string => fs.readFileSync(path.join(root, relative), 'utf8');

/** 把 HTML 模板里出现的 id 全抓出来 */
function htmlIds(source: string): Set<string> {
  const ids = new Set<string>();
  for (const match of source.matchAll(/\bid="([^"]+)"/g)) {
    ids.add(match[1]);
  }
  return ids;
}

/** webview 脚本里 $('x') / $<T>('x') 引用到的元素 id */
function referencedIds(source: string): Set<string> {
  const ids = new Set<string>();
  for (const match of source.matchAll(/\$\s*(?:<[^>]*>)?\s*\(\s*'([^']+)'\s*\)/g)) {
    ids.add(match[1]);
  }
  return ids;
}

describe('排版面板：脚本引用的元素都在 HTML 里', () => {
  it('面板（左右对照）', () => {
    const ids = htmlIds(read('src/panel.ts'));
    const missing = [...referencedIds(read('src/webview/main.ts'))].filter((id) => !ids.has(id));
    assert.deepEqual(missing, [], `面板 HTML 缺少这些 id：${missing.join('、')}`);
  });

  it('侧边栏', () => {
    const ids = htmlIds(read('src/sidebar.ts'));
    const missing = [...referencedIds(read('src/webview/sidebar.ts'))].filter((id) => !ids.has(id));
    assert.deepEqual(missing, [], `侧边栏 HTML 缺少这些 id：${missing.join('、')}`);
  });

  it('面板的三种模式都有单选按钮，且参数栏只属于分段排版', () => {
    const html = read('src/panel.ts');
    for (const mode of ['segment', 'paragraph', 'restore']) {
      assert.ok(html.includes(`value="${mode}"`), `缺少模式 ${mode}`);
    }
    assert.match(html, /class="bar only-segment"/, '参数栏应带 only-segment');
  });
});

describe('命令：注册的与 package.json 声明的一致', () => {
  it('registerCommand 与 contributes.commands 对得上', () => {
    const registered = new Set<string>();
    for (const match of read('src/extension.ts').matchAll(/registerCommand\(\s*'([^']+)'/g)) {
      registered.add(match[1]);
    }
    const pkg = JSON.parse(read('package.json')) as {
      contributes: { commands: Array<{ command: string }> };
    };
    const declared = new Set(pkg.contributes.commands.map((item) => item.command));

    const onlyDeclared = [...declared].filter((id) => !registered.has(id));
    const onlyRegistered = [...registered].filter((id) => !declared.has(id));
    assert.deepEqual(onlyDeclared, [], `声明了但没实现：${onlyDeclared.join('、')}`);
    assert.deepEqual(onlyRegistered, [], `实现了但没声明：${onlyRegistered.join('、')}`);
  });

  it('三种排版各有一条命令', () => {
    const commands = (JSON.parse(read('package.json')) as {
      contributes: { commands: Array<{ command: string }> };
    }).contributes.commands.map((item) => item.command);
    for (const id of [
      'novelTypeset.typesetFile',
      'novelTypeset.typesetParagraphs',
      'novelTypeset.unformatFile',
    ]) {
      assert.ok(commands.includes(id), `缺少命令 ${id}`);
    }
  });
});
