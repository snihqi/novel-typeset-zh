import { ENDING_OPTIONS, mountDropdown } from './dropdown';
import { clampAiRatio } from '../core/typeset';
interface VsCodeApi {
  postMessage: (message: unknown) => void;
  getState: () => unknown;
  setState: (state: unknown) => void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`缺少元素 #${id}`);
  }
  return el as T;
};

const fileNameEl = $<HTMLElement>('fileName');
const authorEl = $<HTMLInputElement>('author');
const siteEl = $<HTMLInputElement>('site');
const firstIssueEl = $<HTMLInputElement>('firstIssue');
const aiAssistedEl = $<HTMLInputElement>('aiAssisted');
const endingDrop = mountDropdown(
  $<HTMLElement>('ending'),
  ENDING_OPTIONS,
  'none',
  () => {}
);
const aiRatioEl = $<HTMLInputElement>('aiRatio');
const aiRatioWrap = $<HTMLElement>('aiRatioWrap');

function syncAiRatioVisibility(): void {
  const on = aiAssistedEl.checked;
  aiRatioWrap.classList.toggle('hidden', !on);
  aiRatioEl.disabled = !on;
}
const toastEl = $<HTMLElement>('toast');

let toastTimer: ReturnType<typeof setTimeout> | undefined;

function toast(message: string): void {
  toastEl.textContent = message;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.textContent = ''), 2200);
}

interface StatePayload {
  fileName: string;
  firstIssue: boolean;
  aiAssisted: boolean;
  ending: string;
  aiRatio: number;
  author: string;
  site: string;
}

function applyState(state: StatePayload): void {
  fileNameEl.textContent = state.fileName || '（未打开文件）';
  authorEl.value = state.author ?? '';
  siteEl.value = state.site ?? '';
  firstIssueEl.checked = state.firstIssue !== false;
  aiAssistedEl.checked = state.aiAssisted === true;
  endingDrop.setValue(state.ending ?? 'none');
  aiRatioEl.value = String(state.aiRatio ?? 100);
  syncAiRatioVisibility();
}

$('btn-format').addEventListener('click', () => vscode.postMessage({ type: 'run', mode: 'segment' }));
$('btn-paragraph').addEventListener('click', () => vscode.postMessage({ type: 'run', mode: 'paragraph' }));
$('btn-unformat').addEventListener('click', () => vscode.postMessage({ type: 'run', mode: 'restore' }));
$('btn-panel').addEventListener('click', () => vscode.postMessage({ type: 'openPanel' }));

$('btn-save').addEventListener('click', () => {
  vscode.postMessage({
    type: 'saveSettings',
    settings: {
      author: authorEl.value.trim(),
      site: siteEl.value.trim(),
      firstIssue: firstIssueEl.checked,
      aiAssisted: aiAssistedEl.checked,
      ending: endingDrop.value,
      aiRatio: Number(aiRatioEl.value) || 100,
    },
  });
});

window.addEventListener('message', (event: MessageEvent) => {
  const message = event.data as { type: string } & Partial<StatePayload>;
  switch (message.type) {
    case 'state':
      applyState(message as StatePayload);
      break;
    case 'saved':
      toast('设置已保存');
      break;
  }
});

vscode.postMessage({ type: 'ready' });

aiAssistedEl.addEventListener('change', () => {
  syncAiRatioVisibility();
});

aiRatioEl.addEventListener('change', () => {
  aiRatioEl.value = String(clampAiRatio(aiRatioEl.value));
});
