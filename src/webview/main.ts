import {
  TypesetOptions,
  countBody,
  clampAiRatio,
  formatParagraphs,
  formatSegmented,
  restoreManuscript,
} from '../core/typeset';
import { ENDING_OPTIONS, mountDropdown } from './dropdown';

type Mode = 'segment' | 'paragraph' | 'restore';

interface InitPayload {
  text: string;
  includeHeader: boolean;
  author: string;
  site: string;
  firstIssue: boolean;
  aiAssisted: boolean;
  ending: 'none' | 'pending' | 'complete';
  aiRatio: number;
}

interface VsCodeApi {
  postMessage: (message: unknown) => void;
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

const sourceEl = $<HTMLTextAreaElement>('source');
const resultEl = $<HTMLTextAreaElement>('result');
const modeInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="mode"]'));
const headerToggle = $<HTMLInputElement>('headerOn');
const firstIssueToggle = $<HTMLInputElement>('firstIssue');
const aiAssistedToggle = $<HTMLInputElement>('aiAssisted');
const endingDrop = mountDropdown(
  $<HTMLElement>('ending'),
  ENDING_OPTIONS,
  'none',
  () => runTypeset()
);
const aiRatioEl = $<HTMLInputElement>('aiRatio');
const aiRatioWrap = $<HTMLElement>('aiRatioWrap');

function syncAiRatioVisibility(): void {
  // 只有在「论坛模式」且勾了 AI 辅助时才出现；另外两种出口整个参数栏都隐藏
  const on = currentMode() === 'segment' && aiAssistedToggle.checked;
  aiRatioWrap.classList.toggle('hidden', !on);
  aiRatioEl.disabled = !on;
}
const authorEl = $<HTMLInputElement>('author');
const siteEl = $<HTMLInputElement>('site');
const statsEl = $<HTMLElement>('stats');
const toastEl = $<HTMLElement>('toast');

let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** 用户动过左侧内容没有：动过就别在重新打开面板时冲掉（面板会重新发 init） */
let sourceDirty = false;

function showToast(message: string, isError = false): void {
  toastEl.textContent = message;
  toastEl.classList.toggle('is-error', isError);
  toastEl.classList.add('is-visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2400);
}



function currentOptions(): TypesetOptions {
  // 段落排版与还原的样式是固定的（缩进两格、引号按各自风格），
  // 不看「分段排版」那一排开关——否则在分段里关掉缩进，会连带另两种也丢缩进
  const mode = currentMode();
  if (mode !== 'segment') {
    return { quoteStyle: mode === 'paragraph' ? 'corner' : 'curly' };
  }
  return {
    includeHeader: headerToggle.checked,
    author: authorEl.value.trim(),
    site: siteEl.value.trim(),
    firstIssue: firstIssueToggle.checked,
    aiAssisted: aiAssistedToggle.checked,
    ending: (endingDrop.value as 'none' | 'pending' | 'complete') ?? 'none',
    aiRatio: Number(aiRatioEl.value) || 100,
    // 网文发布用直角引号
    quoteStyle: 'corner',
  };
}

function currentMode(): Mode {
  return (modeInputs.find((el) => el.checked)?.value as Mode) ?? 'segment';
}

function renderTypeset(): string {
  const mode = currentMode();
  const options = currentOptions();
  if (mode === 'segment') {
    return formatSegmented(sourceEl.value, options);
  }
  if (mode === 'paragraph') {
    return formatParagraphs(sourceEl.value, options);
  }
  // 还原固定用弯引号与两格缩进：这是「回到手稿」的样子
  return restoreManuscript(sourceEl.value, options);
}

function runTypeset(): string {
  const output = renderTypeset();
  resultEl.value = output;
  const { chars, lines } = countBody(output);
  const from = Array.from(sourceEl.value.replace(/[\s　]/g, '')).length;
  // 只统计正文：与题头里的「字数：」保持同一口径
  statsEl.textContent = `输入 ${from} 字 → 正文 ${chars} 字 / ${lines} 行`;
  return output;
}

function syncModeUI(): void {
  const mode = currentMode();
  const isSegment = mode === 'segment';
  document.querySelectorAll<HTMLElement>('.only-segment').forEach((el) => {
    el.classList.toggle('hidden', !isSegment);
  });
  // 参数栏收起来后，AI 比例框的显隐要重新算一遍
  syncAiRatioVisibility();
  runTypeset();
}

function init(payload: InitPayload): void {
  // 面板被再次唤起时会重发 init：这时如果用户已经粘/改过左侧，保留他的内容，
  // 否则「不小心又点了一次命令」就会把刚粘进来的稿子冲掉
  if (!sourceDirty) {
    sourceEl.value = payload.text ?? '';
  }
  authorEl.value = payload.author ?? '';
  siteEl.value = payload.site ?? '';
  firstIssueToggle.checked = payload.firstIssue !== false;
  aiAssistedToggle.checked = payload.aiAssisted === true;
  endingDrop.setValue(payload.ending ?? 'none');
  aiRatioEl.value = String(payload.aiRatio ?? 100);
  syncAiRatioVisibility();
  headerToggle.checked = payload.includeHeader !== false;

  syncModeUI();
}

modeInputs.forEach((el) => el.addEventListener('change', () => syncModeUI()));
headerToggle.addEventListener('change', () => runTypeset());
[authorEl, siteEl].forEach((el) => el.addEventListener('input', () => runTypeset()));
firstIssueToggle.addEventListener('change', () => runTypeset());
aiAssistedToggle.addEventListener('change', () => {
  syncAiRatioVisibility();
  runTypeset();
});
aiRatioEl.addEventListener('change', () => {
  aiRatioEl.value = String(clampAiRatio(aiRatioEl.value));
  runTypeset();
});

$('btn-run').addEventListener('click', () => {
  runTypeset();
  showToast('已重新排版');
});

$('btn-copy').addEventListener('click', () => {
  const output = runTypeset();
  vscode.postMessage({ type: 'copy', text: output });
});

$('btn-save').addEventListener('click', () => {
  const output = runTypeset();
  vscode.postMessage({ type: 'save', text: output });
});

$('btn-load').addEventListener('click', () => {
  vscode.postMessage({ type: 'loadActive' });
});

sourceEl.addEventListener('input', () => {
  sourceDirty = true;
});

$('btn-clear').addEventListener('click', () => {
  sourceDirty = true;
  sourceEl.value = '';
  resultEl.value = '';
  statsEl.textContent = '';
  sourceEl.focus();
});

window.addEventListener('message', (event: MessageEvent) => {
  const message = event.data as { type: string } & Partial<InitPayload> & { message?: string };
  switch (message.type) {
    case 'init':
      init(message as InitPayload);
      break;
    case 'copied':
      showToast('已复制到剪贴板');
      break;
    case 'saved':
      showToast(`已保存：${message.message ?? ''}`);
      break;
    case 'loaded':
      // 用户主动点「读取当前文件」：读到的内容优先，并重新视为「干净的」
      sourceEl.value = message.text ?? '';
      sourceDirty = false;
      syncModeUI();
      if (message.text) {
        showToast('已读取当前文件');
      } else {
        showToast('没有读到内容，请先打开稿件', true);
      }
      break;
    case 'error':
      showToast(message.message ?? '操作失败', true);
      break;
  }
});

vscode.postMessage({ type: 'ready' });
