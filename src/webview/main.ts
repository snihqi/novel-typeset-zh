import {
  TypesetOptions,
  countBody,
  clampAiRatio,
  formatParagraphs,
  formatSegmented,
  restoreManuscript,
} from '../core/typeset';
import { ALIGN_OPTIONS, ENDING_OPTIONS, mountDropdown } from './dropdown';

type Mode = 'segment' | 'paragraph' | 'restore';
type AlignValue = 'auto' | 'left' | 'center' | 'right';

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
const gutterEl = $<HTMLElement>('source-gutter');
const alignDrop = mountDropdown(
  $<HTMLElement>('align-drop'),
  ALIGN_OPTIONS,
  'auto',
  (value) => applyAlign(value as AlignValue)
);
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

/**
 * 原稿每一行的手动对齐（只在论坛模式生效）：下标对应左侧第几行（按 \n 切）。
 * 不写进正文，只是面板里的行属性；复制 / 另存为只导出渲染后的文字。
 */
let alignments: AlignValue[] = ['auto'];
/** 上一次的原文行（用来在编辑后把已有的对齐标记挪到对应的新行上） */
let lastSourceValue = '';
/** 左侧当前光标所在行（0 起） */
let activeLine = 0;
/** 行号槽已经画了多少行：行数没变就只更新标记，不重建 DOM */
let gutterLineCount = -1;

function showToast(message: string, isError = false): void {
  toastEl.textContent = message;
  toastEl.classList.toggle('is-error', isError);
  toastEl.classList.add('is-visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2400);
}



const lineCountOf = (text: string): number => text.split('\n').length;

function ensureAlignments(count: number): void {
  while (alignments.length < count) {
    alignments.push('auto');
  }
  if (alignments.length > count) {
    alignments.length = count;
  }
}

function resetAlignments(): void {
  alignments = new Array<AlignValue>(lineCountOf(sourceEl.value)).fill('auto');
  activeLine = 0;
}

/** 光标位置在第几行（0 起） */
function lineIndexAt(text: string, pos: number): number {
  let line = 0;
  const end = Math.max(0, Math.min(pos, text.length));
  for (let i = 0; i < end; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

/** 当前选区覆盖哪些行：[起始行, 结束行]（选到行尾换行符不算下一行） */
function selectedLineRange(): [number, number] {
  const text = sourceEl.value;
  const start = lineIndexAt(text, sourceEl.selectionStart);
  const rawEnd = sourceEl.selectionEnd;
  const endPos = rawEnd > sourceEl.selectionStart && text[rawEnd - 1] === '\n' ? rawEnd - 1 : rawEnd;
  const end = lineIndexAt(text, endPos);
  return [start, Math.max(start, end)];
}

/**
 * 左侧内容变了以后，把已有的对齐标记挪到对应的新行：
 * 前后没动的行保留；改字、拆行 / 并行的标记尽量跟着走；大段替换时中间的新内容按「自动」处理。
 */
function syncAlignmentsAfterEdit(oldText: string, newText: string): void {
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');
  const oldAligns: AlignValue[] = oldLines.map((_, i) => alignments[i] ?? 'auto');
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix++;
  }
  const oldMid = oldLines.length - prefix - suffix;
  const newMid = newLines.length - prefix - suffix;
  const next: AlignValue[] = new Array<AlignValue>(newLines.length).fill('auto');
  for (let i = 0; i < prefix; i++) {
    next[i] = oldAligns[i];
  }
  for (let i = 0; i < suffix; i++) {
    next[newLines.length - 1 - i] = oldAligns[oldLines.length - 1 - i];
  }
  if (oldMid === newMid) {
    for (let i = 0; i < oldMid; i++) {
      next[prefix + i] = oldAligns[prefix + i];
    }
  } else if (oldMid === 1 && newMid > 1) {
    // 在一行里按回车拆成多行：内容还是那段字，标记留给第一行；整段粘贴替换则清掉
    const oldJoined = oldLines[prefix].replace(/\s+/g, '');
    const newJoined = newLines.slice(prefix, prefix + newMid).join('').replace(/\s+/g, '');
    if (oldJoined === newJoined) next[prefix] = oldAligns[prefix];
  } else if (newMid === 1 && oldMid > 1) {
    // 多行并成一行：取第一个显式标记；整段替换（内容对不上）则清掉
    const oldJoined = oldLines.slice(prefix, prefix + oldMid).join('').replace(/\s+/g, '');
    const newJoined = newLines[prefix].replace(/\s+/g, '');
    if (oldJoined === newJoined) {
      const explicit = oldAligns.slice(prefix, prefix + oldMid).find((a) => a !== 'auto');
      if (explicit) next[prefix] = explicit;
    }
  }
  alignments = next;
}

function syncAlignControl(): void {
  const [start, end] = selectedLineRange();
  const first = alignments[start] ?? 'auto';
  let common: AlignValue | null = first;
  for (let i = start + 1; i <= end; i++) {
    if ((alignments[i] ?? 'auto') !== first) {
      common = null;
      break;
    }
  }
  // 选中的多行状态不一致时，下拉显示空白，选一项就统一设成它
  alignDrop.setValue(common ?? 'mixed');
}

function setActiveLine(line: number): void {
  if (line !== activeLine) {
    gutterEl.children[activeLine]?.classList.remove('is-active');
    activeLine = line;
    gutterEl.children[activeLine]?.classList.add('is-active');
  }
  syncAlignControl();
}

function updateActiveLine(): void {
  setActiveLine(lineIndexAt(sourceEl.value, sourceEl.selectionStart));
}

/** 画左侧行号槽：行号 + 对齐标记（只有论坛模式显示标记，另两种模式不生效） */
function renderGutter(): void {
  const count = lineCountOf(sourceEl.value);
  ensureAlignments(count);
  if (gutterLineCount !== count) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
      const row = document.createElement('div');
      row.className = 'gutter-line';
      row.dataset.line = String(i);
      const num = document.createElement('span');
      num.className = 'gutter-num';
      num.textContent = String(i + 1);
      const badge = document.createElement('span');
      badge.className = 'gutter-badge';
      row.append(num, badge);
      frag.appendChild(row);
    }
    gutterEl.replaceChildren(frag);
    gutterLineCount = count;
  }
  const showMark = currentMode() === 'segment';
  activeLine = lineIndexAt(sourceEl.value, sourceEl.selectionStart);
  for (let i = 0; i < gutterEl.children.length; i++) {
    const row = gutterEl.children[i] as HTMLElement;
    const badge = row.lastElementChild as HTMLElement;
    const value = alignments[i] ?? 'auto';
    const label = value === 'center' ? '中' : value === 'right' ? '右' : value === 'left' ? '左' : '';
    badge.textContent = showMark ? label : '';
    badge.classList.toggle('is-set', showMark && label !== '');
    row.classList.toggle('is-active', i === activeLine);
    row.title = showMark
      ? `第 ${i + 1} 行（${value === 'auto' ? '自动' : value === 'center' ? '居中' : value === 'right' ? '靠右' : '靠左'}）`
      : `第 ${i + 1} 行`;
  }
  gutterEl.scrollTop = sourceEl.scrollTop;
  syncAlignControl();
}

/** 点行号槽：选中整行，方便再从下拉里选对齐方式 */
function selectLine(index: number): void {
  const lines = sourceEl.value.split('\n');
  const line = Math.max(0, Math.min(index, lines.length - 1));
  let start = 0;
  for (let i = 0; i < line; i++) {
    start += lines[i].length + 1;
  }
  sourceEl.focus();
  sourceEl.setSelectionRange(start, start + lines[line].length);
  setActiveLine(line);
}

function applyAlign(value: AlignValue): void {
  if (currentMode() !== 'segment') {
    return;
  }
  ensureAlignments(lineCountOf(sourceEl.value));
  const [start, end] = selectedLineRange();
  for (let i = start; i <= end; i++) {
    alignments[i] = value;
  }
  renderGutter();
  runTypeset();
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
    ensureAlignments(lineCountOf(sourceEl.value));
    return formatSegmented(sourceEl.value, { ...options, lineAlignments: alignments });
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
  renderGutter();
  runTypeset();
}

function init(payload: InitPayload): void {
  // 面板被再次唤起时会重发 init：这时如果用户已经粘/改过左侧，保留他的内容，
  // 否则「不小心又点了一次命令」就会把刚粘进来的稿子冲掉
  if (!sourceDirty) {
    const incoming = payload.text ?? '';
    // 同一份稿子再次唤起面板时保留已经标好的对齐；换了稿子才清空
    if (sourceEl.value !== incoming) {
      sourceEl.value = incoming;
      lastSourceValue = incoming;
      resetAlignments();
    }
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
  syncAlignmentsAfterEdit(lastSourceValue, sourceEl.value);
  lastSourceValue = sourceEl.value;
  renderGutter();
});

sourceEl.addEventListener('scroll', () => {
  gutterEl.scrollTop = sourceEl.scrollTop;
});

for (const eventName of ['keyup', 'mouseup', 'click', 'select', 'focus'] as const) {
  sourceEl.addEventListener(eventName, () => updateActiveLine());
}

gutterEl.addEventListener('click', (event) => {
  const row = (event.target as HTMLElement).closest<HTMLElement>('.gutter-line');
  if (!row) {
    return;
  }
  const index = Number(row.dataset.line);
  if (Number.isFinite(index)) {
    selectLine(index);
  }
});

$('btn-clear').addEventListener('click', () => {
  sourceDirty = true;
  sourceEl.value = '';
  lastSourceValue = '';
  resetAlignments();
  resultEl.value = '';
  statsEl.textContent = '';
  renderGutter();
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
      lastSourceValue = sourceEl.value;
      resetAlignments();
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
