import * as vscode from 'vscode';
import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import { formatParagraphs, formatSegmented, restoreManuscript } from './core/typeset';
import { readTextFrom, resolveSourceUri, TypesetPanel } from './panel';
import { readSettings } from './settings';
import { TypesetSidebar } from './sidebar';

/**
 * 三种出口：
 * - segment：论坛模式（每行固定 35 字 + 标题居中 + 标头 + 收尾语）
 * - paragraph：P站模式（一段一行 + 缩进两格 + 段间空行）
 * - restore：普通模式（一段一行 + 缩进两格 + 段间不空行）
 */
type Mode = 'segment' | 'paragraph' | 'restore';

async function writeAndReveal(text: string, fileName: string): Promise<string | undefined> {
  const dir = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
  // 已经是本扩展产出的文件就别再套一层后缀（xxx.论坛模式.txt → 不要变成 xxx.论坛模式.排版.txt）
  const rawBase = path.basename(fileName, path.extname(fileName));
  const base = rawBase.replace(/\.(排版|论坛模式|P站模式|普通模式)$/, '') || rawBase || '未命名';
  const defaultUri = vscode.Uri.file(path.join(dir, `${base}.排版.txt`));

  const target = await vscode.window.showSaveDialog({
    defaultUri,
    filters: { 文本: ['txt'] },
    title: '保存排版结果',
  });
  if (!target) {
    return undefined;
  }

  // 失败时直接抛给调用方（面板会提示原因并把结果放进剪贴板），不在这里吞掉
  await fs.writeFile(target.fsPath, text, 'utf8');
  await vscode.env.clipboard.writeText(text);
  await vscode.commands.executeCommand('vscode.openWith', target, 'default', vscode.ViewColumn.Beside);
  return path.basename(target.fsPath);
}

interface TargetFile {
  text: string;
  fileName: string;
  dir: string;
}

async function readTarget(uri?: vscode.Uri): Promise<TargetFile | undefined> {
  if (uri) {
    // 不能用 fs.readFile：文件在编辑器里改过但没保存时，那样会排到旧内容
    const text = await readTextFrom(uri);
    if (!text) {
      void vscode.window.showWarningMessage(`读不到文件：${path.basename(uri.fsPath)}`);
      return undefined;
    }
    return {
      text,
      fileName: path.basename(uri.fsPath),
      dir: path.dirname(uri.fsPath),
    };
  }
  // 自定义编辑器（如「方格稿纸」）没有 activeTextEditor，得从标签页的 URI 取文档
  let tabUri = resolveSourceUri() ?? vscode.window.activeTextEditor?.document.uri;
  if (!tabUri) {
    // 兜底：直接让用户选文件，避免「明明开着却读不到」
    const picked = await vscode.window.showOpenDialog({
      canSelectMany: false,
      openLabel: '选择要处理的稿件',
      filters: { 稿件: ['txt', 'md'] },
    });
    tabUri = picked?.[0];
  }
  if (!tabUri) {
    return undefined;
  }
  try {
    const doc = await vscode.workspace.openTextDocument(tabUri);
    return {
      text: doc.getText(),
      fileName: path.basename(doc.fileName || tabUri.fsPath),
      dir: path.dirname(doc.fileName || tabUri.fsPath),
    };
  } catch {
    void vscode.window.showWarningMessage(`读不到文件：${path.basename(tabUri.fsPath)}`);
    return undefined;
  }
}

async function runOnFile(uri: vscode.Uri | undefined, mode: Mode): Promise<void> {
  const target = await readTarget(uri);
  if (!target) {
    return;
  }
  const chapter = path.basename(target.fileName, path.extname(target.fileName));

  // 标头/待续/完结只对「分段排版」有意义，另外两种出口一律不带；
  // 每行 35 字是论坛模式的固定规格，不再从设置里读
  let output: string;
  if (mode === 'segment') {
    output = formatSegmented(target.text, { ...readSettings(), quoteStyle: 'corner' });
  } else if (mode === 'paragraph') {
    output = formatParagraphs(target.text, { quoteStyle: 'corner' });
  } else {
    output = restoreManuscript(target.text, { quoteStyle: 'curly' });
  }

  const suffix =
    mode === 'segment' ? '.论坛模式.txt' : mode === 'paragraph' ? '.P站模式.txt' : '.普通模式.txt';
  const outPath = path.join(target.dir, `${chapter}${suffix}`);
  try {
    await fs.writeFile(outPath, output, 'utf8');
  } catch (error) {
    // 只读目录、同名文件被占用等：排版结果已经算出来了，至少复制到剪贴板别白干
    await vscode.env.clipboard.writeText(output);
    void vscode.window.showErrorMessage(
      `写不了 ${path.basename(outPath)}（${(error as Error).message}），排版结果已复制到剪贴板。`
    );
    return;
  }
  await vscode.env.clipboard.writeText(output);
  await vscode.commands.executeCommand(
    'vscode.openWith',
    vscode.Uri.file(outPath),
    'default',
    vscode.ViewColumn.Beside
  );

  const label =
    mode === 'segment'
      ? '论坛模式排版完成（原文 → 每行 35 字）'
      : mode === 'paragraph'
        ? 'P站模式排版完成（一段一行，缩进两格）'
        : '普通模式还原完成（手稿：缩进两格，段间不空行）';
  void vscode.window.showInformationMessage(
    `${label}：${path.basename(outPath)}，已复制到剪贴板`
  );
}

export function activate(context: vscode.ExtensionContext): void {
  const sidebar = new TypesetSidebar(context);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(TypesetSidebar.viewId, sidebar, {
      webviewOptions: { retainContextWhenHidden: true },
    }),

    // 切换文件时刷新侧栏里的「当前文件」
    vscode.window.tabGroups.onDidChangeTabs(() => sidebar.refresh()),

    vscode.commands.registerCommand('novelTypeset.openPanel', () => {
      TypesetPanel.show(context, (text, fileName) => writeAndReveal(text, fileName));
    }),

    vscode.commands.registerCommand('novelTypeset.typesetFile', async (uri?: vscode.Uri) =>
      runOnFile(uri, 'segment')
    ),

    vscode.commands.registerCommand('novelTypeset.typesetParagraphs', async (uri?: vscode.Uri) =>
      runOnFile(uri, 'paragraph')
    ),

    vscode.commands.registerCommand('novelTypeset.unformatFile', async (uri?: vscode.Uri) =>
      runOnFile(uri, 'restore')
    )
  );
}

export function deactivate(): void {
  TypesetPanel.disposeCurrent();
}
