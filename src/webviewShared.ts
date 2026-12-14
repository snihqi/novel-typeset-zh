import * as crypto from 'node:crypto';

/** 面板与侧边栏共用的 webview 页头：字符集 + 内容安全策略（只放行带 nonce 的脚本） */
export function webviewHead(nonce: string): string {
  return `<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />`;
}

export function newNonce(): string {
  return crypto.randomBytes(16).toString('base64');
}

/** 自绘下拉（webview/dropdown.ts）的样式，两个 webview 共用一份 */
export const DROPDOWN_CSS = `
  .ts-drop { position: relative; display: inline-block; }
  .ts-drop-btn {
    display: inline-flex; align-items: center; justify-content: space-between; gap: 6px;
    min-width: 84px; padding: 3px 8px; cursor: pointer;
    color: var(--vscode-foreground); background: var(--vscode-dropdown-background);
    border: 1px solid var(--vscode-dropdown-border, #5555); border-radius: 4px; font: inherit;
  }
  .ts-drop-btn::after {
    content: ''; flex: 0 0 auto; margin-left: 2px;
    border-left: 3.5px solid transparent; border-right: 3.5px solid transparent;
    border-top: 4.5px solid currentColor; opacity: .75;
  }
  .ts-drop-list {
    display: none; position: absolute; z-index: 40; top: calc(100% + 4px); left: 0; min-width: 100%;
    padding: 4px 0; background: var(--vscode-dropdown-background, #2b2b2b);
    border: 1px solid var(--vscode-dropdown-border, #5555); border-radius: 4px;
    box-shadow: 0 6px 18px #0006; white-space: nowrap;
  }
  .ts-drop.is-open .ts-drop-list { display: block; }
  .ts-drop-item {
    display: block; width: 100%; padding: 5px 12px; text-align: left; cursor: pointer;
    color: var(--vscode-foreground); background: transparent; border: 0; font: inherit;
  }
  .ts-drop-item:hover { background: var(--vscode-list-hoverBackground, #ffffff14); }
  .ts-drop-item.is-selected { color: var(--vscode-list-activeSelectionForeground, #fff);
    background: var(--vscode-list-activeSelectionBackground, #04395e); }`;
