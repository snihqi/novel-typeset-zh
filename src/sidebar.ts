import * as vscode from 'vscode';
import { clampAiRatio } from './core/typeset';
import * as path from 'node:path';
import { captureSourceUri } from './panel';
import { readSettings } from './settings';
import { DROPDOWN_CSS, newNonce, webviewHead } from './webviewShared';

/**
 * 左侧活动栏里的「小说排版」面板：
 * 窄栏布局，三个模式按钮 + 打开面板 + 常用设置，点一下就对当前文件执行，不用记快捷键。
 */
export class TypesetSidebar implements vscode.WebviewViewProvider {
  public static readonly viewId = 'novelTypeset.sidebar';

  private view: vscode.WebviewView | undefined;
  private disposables: vscode.Disposable[] = [];

  public constructor(private readonly context: vscode.ExtensionContext) {}

  public resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'dist')],
    };
    view.webview.html = this.buildHtml(view.webview);

    view.webview.onDidReceiveMessage(
      async (message: { type: string; mode?: string; settings?: Record<string, unknown> }) => {
        switch (message.type) {
          case 'ready':
            this.postState();
            break;
          case 'run':
            await vscode.commands.executeCommand(
              message.mode === 'restore'
                ? 'novelTypeset.unformatFile'
                : message.mode === 'paragraph'
                  ? 'novelTypeset.typesetParagraphs'
                  : 'novelTypeset.typesetFile'
            );
            this.postState();
            break;
          case 'openPanel':
            await vscode.commands.executeCommand('novelTypeset.openPanel');
            break;
          case 'saveSettings': {
            const cfg = vscode.workspace.getConfiguration('novelTypeset');
            const settings = message.settings ?? {};
            await cfg.update('author', String(settings.author ?? ''), vscode.ConfigurationTarget.Global);
            await cfg.update('site', String(settings.site ?? ''), vscode.ConfigurationTarget.Global);
            await cfg.update('firstIssue', Boolean(settings.firstIssue), vscode.ConfigurationTarget.Global);
            await cfg.update('ending', String(settings.ending ?? 'none'), vscode.ConfigurationTarget.Global);
            await cfg.update('aiAssisted', Boolean(settings.aiAssisted), vscode.ConfigurationTarget.Global);
            await cfg.update(
              'aiRatio',
              clampAiRatio(settings.aiRatio),
              vscode.ConfigurationTarget.Global
            );
            this.view?.webview.postMessage({ type: 'saved' });
            break;
          }
        }
      },
      null,
      this.disposables
    );

    view.onDidDispose(
      () => {
        this.view = undefined;
        while (this.disposables.length) {
          this.disposables.pop()?.dispose();
        }
      },
      null,
      this.disposables
    );
  }

  /** 面板可见时刷新「当前文件」信息 */
  public refresh(): void {
    if (this.view?.visible) {
      this.postState();
    }
  }

  private postState(): void {
    const uri = captureSourceUri();
    this.view?.webview.postMessage({
      type: 'state',
      fileName: uri ? path.basename(uri.fsPath) : '',
      ...readSettings(),
    });
  }

  private buildHtml(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'sidebar.js')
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
    margin: 0; padding: 10px 12px 14px;
    font-family: var(--vscode-font-family); font-size: var(--vscode-font-size, 13px);
    color: var(--vscode-foreground); background: transparent;
    display: flex; flex-direction: column; gap: 10px;
  }
  .file {
    padding: 6px 8px; border-radius: 3px; font-size: 12px;
    background: var(--vscode-input-background); color: var(--vscode-descriptionForeground);
    word-break: break-all;
  }
  .file b { color: var(--vscode-foreground); font-weight: 600; }
  button {
    width: 100%; font: inherit; cursor: pointer; padding: 8px 10px; border-radius: 3px;
    color: var(--vscode-button-foreground); background: var(--vscode-button-background);
    border: 1px solid transparent; text-align: left;
  }
  button:hover { background: var(--vscode-button-hoverBackground); }
  button.secondary {
    color: var(--vscode-button-secondaryForeground);
    background: var(--vscode-button-secondaryBackground);
  }
  button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
  button small { display: block; opacity: .78; font-size: 11px; margin-top: 2px; }
  .row { display: flex; flex-direction: column; gap: 4px; }
  .row label { font-size: 12px; color: var(--vscode-descriptionForeground); }
  input[type="text"] {
    width: 100%; font: inherit; padding: 4px 6px; border-radius: 3px;
    color: var(--vscode-input-foreground); background: var(--vscode-input-background);
    border: 1px solid var(--vscode-input-border, transparent);
  }
  .inline { display: flex; gap: 8px; align-items: center; }
  .inline > * { flex: 1; }
  .check { display: flex; gap: 6px; align-items: center; font-size: 12px; }
  .hint { font-size: 11px; color: var(--vscode-descriptionForeground); line-height: 1.5; }
  #toast { font-size: 12px; color: var(--vscode-notificationsInfoIcon-foreground, var(--vscode-descriptionForeground)); min-height: 16px; }
  ${DROPDOWN_CSS}
  .hidden { display: none !important; }
</style>
<title>小说排版</title>
</head>
<body>
  <div class="file">当前文件：<b id="fileName">（未打开文件）</b></div>

  <button id="btn-format">论坛模式</button>
  <button id="btn-paragraph" class="secondary">P站模式</button>
  <button id="btn-unformat" class="secondary">普通模式</button>
  <button id="btn-panel" class="secondary">打开排版面板<small>左右对照，三种模式都能预览</small></button>

  <div class="hint">下面的设置只对「论坛模式」生效。</div>
  <div class="row"><label>作者</label><input type="text" id="author" placeholder="作者名称" /></div>
  <div class="row"><label>首发站点</label><input type="text" id="site" placeholder="首发站点" /></div>
  <div class="inline">
    <div class="check"><input type="checkbox" id="firstIssue" /> 首发</div>
  </div>
  <div class="row"><label>AI 辅助</label>
    <span style="display:flex;gap:6px;align-items:center;">
      <input type="checkbox" id="aiAssisted" /> 参与
      <span id="aiRatioWrap" class="hidden"><input type="text" id="aiRatio" inputmode="numeric" maxlength="3" value="100" style="width:56px" /> %</span>
    </span>
  </div>
  <div class="row"><label>结尾</label><span id="ending"></span></div>
  <button id="btn-save" class="secondary">保存设置</button>
  <div class="hint">排版结果会自动复制到剪贴板，可直接粘贴发布。</div>
  <div id="toast"></div>

  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}
