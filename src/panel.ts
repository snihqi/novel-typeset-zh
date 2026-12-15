import * as vscode from 'vscode';
import * as path from 'node:path';
import { readSettings } from './settings';
import { DROPDOWN_CSS, newNonce, webviewHead } from './webviewShared';

const PANEL_TITLE = '小说排版';

/** 读一份文档：先用已打开的内存文档（含未保存修改），失败再读磁盘 */
export async function readTextFrom(uri: vscode.Uri): Promise<string> {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (open) {
    const t = open.getText();
    if (t) return t;
  }
  try {
    const doc = await vscode.workspace.openTextDocument(uri);
    const t = doc.getText();
    if (t) return t;
  } catch {
    /* 文件可能已删除，继续尝试磁盘 */
  }
  try {
    const raw = await vscode.workspace.fs.readFile(uri);
    return Buffer.from(raw).toString('utf8');
  } catch {
    return '';
  }
}

export class TypesetPanel {
  private static current: TypesetPanel | undefined;

  private readonly panel: vscode.WebviewPanel;
  private disposables: vscode.Disposable[] = [];
  /** 面板打开前的活动文件：用于「读取当前文件」（面板自己会抢走焦点） */
  private sourceUri: vscode.Uri | undefined;

  private constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly onSave: (text: string, fileName: string) => Promise<string | undefined>
  ) {
    this.panel = vscode.window.createWebviewPanel(
      'novelTypeset.panel',
      PANEL_TITLE,
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist')],
      }
    );
    this.panel.webview.html = this.buildHtml(this.panel.webview);
    this.sourceUri = resolveSourceUri();
    // 用户切换文件后同步来源，避免「读取当前文件」一直读旧文件
    vscode.window.tabGroups.onDidChangeTabs(
      () => {
        const uri = resolveSourceUri();
        if (uri) {
          this.sourceUri = uri;
        }
      },
      null,
      this.disposables
    );

    this.panel.webview.onDidReceiveMessage(
      async (message: { type: string; text?: string }) => {
        switch (message.type) {
          case 'ready':
            void this.postInit();
            break;
          case 'copy': {
            await vscode.env.clipboard.writeText(message.text ?? '');
            void this.panel.webview.postMessage({ type: 'copied' });
            break;
          }
          case 'save': {
            const fileName = this.sourceFileName();
            try {
              const saved = await this.onSave(message.text ?? '', fileName);
              void this.panel.webview.postMessage(
                saved ? { type: 'saved', message: saved } : { type: 'error', message: '已取消保存' }
              );
            } catch (error) {
              // 写盘失败（只读目录、磁盘满……）：结果已经算好，先放进剪贴板别白干，再明说原因
              await vscode.env.clipboard.writeText(message.text ?? '');
              void this.panel.webview.postMessage({
                type: 'error',
                message: `保存失败（${(error as Error).message}），结果已复制到剪贴板`,
              });
            }
            break;
          }
          case 'loadActive': {
            const text = await this.readSourceText();
            this.panel.webview.postMessage({ type: 'loaded', text });
            if (!text) {
              void vscode.window.showWarningMessage(
                '没读到当前文件：请先用 VS Code 打开稿件（或把内容直接粘到左侧），再点「读取当前文件」。'
              );
            }
            break;
          }
        }
      },
      null,
      this.disposables
    );

    this.panel.onDidDispose(
      () => {
        TypesetPanel.current = undefined;
        this.dispose();
      },
      null,
      this.disposables
    );
  }

  public static show(
    context: vscode.ExtensionContext,
    onSave: (text: string, fileName: string) => Promise<string | undefined>
  ): void {
    if (TypesetPanel.current) {
      TypesetPanel.current.panel.reveal(vscode.ViewColumn.Beside);
      void TypesetPanel.current.postInit();
      return;
    }
    TypesetPanel.current = new TypesetPanel(context, onSave);
  }

  public static disposeCurrent(): void {
    TypesetPanel.current?.panel.dispose();
    TypesetPanel.current = undefined;
  }

  private async postInit(): Promise<void> {
    if (!this.sourceUri) {
      this.sourceUri = resolveSourceUri();
    }
    const text = await this.readSourceText();
    this.panel.webview.postMessage({ type: 'init', text, ...readSettings() });
  }

  /** 读取当前稿件：每次现解析（不信任缓存），逐个候选尝试，全部失败时告知尝试过什么 */
  private async readSourceText(): Promise<string> {
    const tried: string[] = [];
    for (const uri of this.candidateUris()) {
      tried.push(path.basename(uri.fsPath));
      const text = await readTextFrom(uri);
      if (text) {
        this.sourceUri = uri; // 记住成功的那个
        return text;
      }
    }
    if (tried.length) {
      void vscode.window.showWarningMessage(
        `没读到当前文件（试过：${tried.join('、')}）。请在编辑器里点一下稿件标签页再试，或把内容直接粘到左侧。`
      );
    }
    return '';
  }

  /** 候选顺序：现扫标签页 → 缓存的来源 → 已在内存里的稿纸文档 */
  private candidateUris(): vscode.Uri[] {
    const list: vscode.Uri[] = [];
    const push = (uri?: vscode.Uri) => {
      if (uri && uri.scheme === 'file' && !list.some((x) => x.toString() === uri.toString())) {
        list.push(uri);
      }
    };
    push(resolveSourceUri());
    push(this.sourceUri);
    for (const doc of [...vscode.workspace.textDocuments].reverse()) {
      if (/\.(txt|md)$/i.test(doc.uri.fsPath)) push(doc.uri);
    }
    return list;
  }

  private sourceFileName(): string {
    const uri = this.candidateUris()[0] ?? vscode.window.activeTextEditor?.document.uri;
    return uri ? path.basename(uri.fsPath) : '未命名';
  }

  private dispose(): void {
    while (this.disposables.length) {
      this.disposables.pop()?.dispose();
    }
  }

  private buildHtml(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview.js')
    );
    const nonce = newNonce();

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
${webviewHead(nonce)}
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 12px 14px 14px;
    font-family: var(--vscode-font-family); font-size: var(--vscode-font-size, 13px);
    color: var(--vscode-foreground); background: var(--vscode-editor-background);
    display: flex; flex-direction: column; gap: 10px; height: 100vh;
  }
  .bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .bar label { display: inline-flex; align-items: center; gap: 4px; color: var(--vscode-descriptionForeground); }
  ${DROPDOWN_CSS}
  .ts-drop-btn:hover { background: var(--vscode-dropdown-listBackground, #ffffff14); }
  select, input[type="text"] {
    font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background);
    border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); border-radius: 3px;
    padding: 3px 6px;
  }
  input[type="text"] { width: 118px; }
  button {
    font: inherit; cursor: pointer; padding: 4px 12px; border-radius: 3px;
    color: var(--vscode-button-foreground); background: var(--vscode-button-background);
    border: 1px solid transparent;
  }
  button:hover { background: var(--vscode-button-hoverBackground); }
  button.secondary {
    color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground);
  }
  .panes { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 10px; min-height: 0; }
  .pane { display: flex; flex-direction: column; gap: 4px; min-height: 0; }
  .pane h2 { margin: 0; font-size: 12px; font-weight: 600; color: var(--vscode-descriptionForeground); }
  textarea {
    flex: 1; min-height: 0; resize: none; padding: 8px;
    font-family: var(--vscode-editor-font-family, monospace); font-size: 13px; line-height: 1.7;
    color: var(--vscode-editor-foreground); background: var(--vscode-editor-background);
    border: 1px solid var(--vscode-panel-border); border-radius: 3px;
  }
  #result { background: var(--vscode-textCodeBlock-background); }
  .pane-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 24px; }
  .align-bar { display: flex; align-items: center; gap: 4px; }
  .align-label { font-size: 11px; color: var(--vscode-descriptionForeground); }
  .align-bar .ts-drop-btn { min-width: 72px; padding: 1px 8px; font-size: 12px; line-height: 18px; }
  .align-bar .ts-drop-list { min-width: 0; }
  .editor {
    flex: 1; min-height: 0; display: flex; overflow: hidden; border-radius: 3px;
    border: 1px solid var(--vscode-panel-border); background: var(--vscode-editor-background);
  }
  .gutter {
    flex: 0 0 auto; width: 54px; overflow: hidden; padding-top: 8px; user-select: none;
    background: var(--vscode-textCodeBlock-background); border-right: 1px solid var(--vscode-panel-border);
    font-family: var(--vscode-editor-font-family, monospace); font-size: 12px; line-height: 21px;
    color: var(--vscode-descriptionForeground);
  }
  .gutter-line {
    height: 21px; display: flex; align-items: center; justify-content: space-between;
    padding: 0 4px 0 6px; cursor: pointer;
  }
  .gutter-line:hover { background: var(--vscode-list-hoverBackground); }
  .gutter-line.is-active { background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); }
  .gutter-num { opacity: .75; font-variant-numeric: tabular-nums; }
  .gutter-badge {
    display: inline-block; width: 15px; text-align: center; font-size: 10px; line-height: 14px;
    color: var(--vscode-badge-foreground); background: transparent; border-radius: 2px;
  }
  .gutter-badge.is-set { background: var(--vscode-badge-background); }
  .editor textarea {
    flex: 1; min-width: 0; height: 100%; padding: 8px; border: 0; border-radius: 0; overflow: auto;
    line-height: 21px; white-space: pre;
  }
  .footer { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
  #stats { color: var(--vscode-descriptionForeground); font-size: 12px; }
  .modes { gap: 14px; }
  .mode { gap: 6px; color: var(--vscode-foreground); cursor: pointer; }
  .mode input { cursor: pointer; }
  .hidden { display: none !important; }
  #toast {
    position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%) translateY(10px);
    padding: 7px 16px; border-radius: 4px; opacity: 0; pointer-events: none;
    background: var(--vscode-notifications-background, #333); color: var(--vscode-notifications-foreground, #fff);
    transition: opacity .18s ease, transform .18s ease; font-size: 12px;
  }
  #toast.is-visible { opacity: 1; transform: translateX(-50%) translateY(0); }
  #toast.is-error { background: var(--vscode-inputValidation-errorBackground, #7a1f1f); }
</style>
<title>小说排版</title>
</head>
<body>
  <div class="bar modes">
    <label class="mode"><input type="radio" name="mode" value="segment" checked /> 论坛模式</label>
    <label class="mode"><input type="radio" name="mode" value="paragraph" /> P站模式</label>
    <label class="mode"><input type="radio" name="mode" value="restore" /> 普通模式</label>
  </div>
  <div class="bar only-segment">
    <label>结尾 <span id="ending"></span></label>
    <label><input type="checkbox" id="headerOn" checked /> 标头</label>
    <input type="text" id="author" placeholder="作者" />
    <input type="text" id="site" placeholder="首发站点" />
    <label><input type="checkbox" id="firstIssue" checked /> 是否首发</label>
    <label><input type="checkbox" id="aiAssisted" /> AI 辅助</label>
    <label class="hidden" id="aiRatioWrap">比例 <input type="text" id="aiRatio" inputmode="numeric" maxlength="3" value="100" /> %</label>
  </div>

  <div class="panes">
    <div class="pane">
      <div class="pane-head">
        <h2>原文</h2>
        <div class="align-bar only-segment" id="align-bar">
          <span class="align-label">对齐</span>
          <span id="align-drop"></span>
        </div>
      </div>
      <div class="editor">
        <div class="gutter" id="source-gutter"></div>
        <textarea id="source" wrap="off" spellcheck="false" placeholder="把稿子粘进来，或点右侧「读取当前文件」"></textarea>
      </div>
    </div>
    <div class="pane">
      <div class="pane-head">
        <h2>排版</h2>
      </div>
      <textarea id="result" spellcheck="false" readonly></textarea>
    </div>
  </div>

  <div class="footer">
    <span id="stats"></span>
    <div class="bar">
      <button id="btn-load" class="secondary">读取当前文件</button>
      <button id="btn-clear" class="secondary">清空</button>
      <button id="btn-run" class="secondary">重新排版</button>
      <button id="btn-copy">复制结果</button>
      <button id="btn-save">另存为文件</button>
    </div>
  </div>

  <div id="toast"></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

/**
 * 取「当前稿件」的 URI：先看标签页（含稿纸这类自定义编辑器），
 * 再退回已打开的文本文档（稿纸底层仍是 TextDocument），最后交给调用方兜底。
 */
export function resolveSourceUri(): vscode.Uri | undefined {
  const fromTabs = captureSourceUri();
  if (fromTabs) {
    return fromTabs;
  }
  const docs = [...vscode.workspace.textDocuments].reverse();
  return docs.find(
    (doc) => doc.uri.scheme === 'file' && /\.(txt|md)$/i.test(doc.uri.fsPath)
  )?.uri;
}

/** 找出除本面板之外、当前可见的文件标签（优先活动组） */
export function captureSourceUri(): vscode.Uri | undefined {
  const groups = [...vscode.window.tabGroups.all].sort(
    (a, b) => (a.isActive === b.isActive ? 0 : a.isActive ? -1 : 1)
  );
  for (const group of groups) {
    for (const tab of group.tabs) {
      if (tab.label === PANEL_TITLE) {
        continue;
      }
      const input = tab.input as { uri?: vscode.Uri } | undefined;
      // 只要稿件：图片、设置 JSON 之类的标签不能被当成「当前稿件」喂进排版
      if (input?.uri && input.uri.scheme === 'file' && /\.(txt|md)$/i.test(input.uri.fsPath)) {
        return input.uri;
      }
    }
  }
  const editor = vscode.window.activeTextEditor;
  return editor && editor.document.uri.scheme === 'file' ? editor.document.uri : undefined;
}
