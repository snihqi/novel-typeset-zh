/**
 * 排版引擎（纯函数、无依赖）
 *
 * 三条出口，共用同一套「段落归一化」的地基（见 blocks.ts）：
 *
 * 1. formatSegmented  —— 论坛模式：每行固定 35 字（不可改）、章节标题与分隔符居中、可加标头与收尾语。
 *    缩进两格 + 段间空行是固定规格（论坛按行读稿，字数和标头也只在里生效）。
 * 2. formatParagraphs —— P站模式：一段一行、段首缩进两格、段间空一行、直角引号。
 *    按段落渲染的平台，贴过去最省事；标题也是普普通通的缩进两格。
 * 3. restoreManuscript —— 普通模式：一段一行、段首缩进两格、段间不空行、弯引号。
 *    回到写作时的手稿样子，方便继续改。
 *
 * 三者都接受「任何来路」的文本：手打缩进的手稿、已经排过版的稿子、
 * 粘来的半角标点乱稿，都会被先还原成段落再按目标样式输出。
 *
 * 标题与分隔符的位置规则不一样，别混：
 * - 论坛模式：标题居中（章数、章名之间按字数单双补 1/2 个全角空格），场景分隔符居中并统一成
 *   ＊＊＊　　＊＊＊　　＊＊＊；大分隔符（作者前言/后记那种）归成 35 个全角星号、顶格
 * - P站 / 普通模式：标题跟正文一样缩进两格；所有分隔符（小分隔符与大分隔符）
 *   都跟正文一样缩进两格、写法一个字都不改——原来什么样还是什么样
 */
import {
  CHARS_PER_LINE,
  INDENT,
  SEPARATOR,
  applyCjkAlnumSpacing,
  centerLine,
  formatChapterTitle,
  isWholeEnglishParagraph,
  largeSeparator,
  normalizeEndingMark,
  rightLine,
  segmentEnglishParagraph,
  segmentParagraph,
  toFullWidthAll,
  stripHeaderLines,
} from './text';
import { normalizeBlocks, type Block, type LineAlign } from './blocks';

export * from './text';
export * from './blocks';

export type EndingMark = 'none' | 'pending' | 'complete';

export const ENDING_TEXT: Record<Exclude<EndingMark, 'none'>, string> = {
  pending: '（待续）',
  complete: '【全文完】',
};

export interface TypesetOptions {
  /** 标头：作者 */
  author?: string;
  /** 标头：首发站点 */
  site?: string;
  /** 标头：是否首发 */
  firstIssue?: boolean;
  /** 结尾自动补的标记：无 / （待续） / 【全文完】；只影响论坛模式 */
  ending?: EndingMark;
  /** 标头：是否 AI 辅助参与 */
  aiAssisted?: boolean;
  /** 标头：AI 参与比例（1-100，仅 aiAssisted 为真时输出） */
  aiRatio?: number;
  /** 标头开关；只影响论坛模式 */
  includeHeader?: boolean;
  /** 标头日期（YYYY/M/D），不传则取当天 */
  date?: string;
  /** 引号风格：论坛/段落默认 corner（「」），普通模式默认 curly（“”） */
  quoteStyle?: 'curly' | 'corner';
  /**
   * 原稿每一行的手动对齐（只在论坛模式生效）：下标对应原稿第几行（按 \n 切），
   * 'auto' 或不传 = 按现有规则自动识别；'left' 强制当正文行；'center' / 'right' 强制居中 / 靠右
   */
  lineAlignments?: readonly LineAlign[];
}


/** 正文字数（与题头「字数：」同一口径：不含空白与全角空格，不含题头） */
export function countBody(text: string): { chars: number; lines: number } {
  const body = stripHeaderLines(text);
  const chars = Array.from(body.replace(/[\s　]/g, '')).length;
  const lines = body.split('\n').filter((line) => line.trim() !== '').length;
  return { chars, lines };
}

/** AI 参与比例：取整并夹在 1-100，非法值按 100 处理 */
export function clampAiRatio(value: unknown): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return 100;
  return Math.min(100, Math.max(1, n));
}

/** 今天：2026/12/10 这种格式（与参考实现一致） */
export function todayStamp(date = new Date()): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/**
 * 段落排版（P站模式）：任意文本 → 一段一行 + 段首缩进两格 + 段间空一行 + 直角引号
 *
 * 不折行、不加标头、不补收尾语。章节标题在这一种里不居中，跟正文一样缩进两格。
 * 分隔符也不改写、不统一写法，只按正文一样缩进两格。
 */
export function formatParagraphs(text: string, options: TypesetOptions = {}): string {
  const blocks = normalizeBlocks(text, options.quoteStyle ?? 'corner', 'paragraphs');
  if (blocks.length === 0) {
    return '';
  }
  const parts = blocks.map((block) => {
    // 分隔符原样保留；正文与标题按中文排版惯例在中英文、中文与数字之间加空格
    const spaced =
      block.kind === 'separator' || block.kind === 'separator-large'
        ? block.text
        : applyCjkAlnumSpacing(block.text);
    return INDENT + spaced;
  });
  return parts.join('\n\n') + '\n';
}

/** 手动指定对齐时，块的内容写法：标题、分隔符、收尾语各按论坛既有规则转换，正文全角化 */
function alignedBlockText(block: Block, charsPerLine: number): string {
  switch (block.kind) {
    case 'title':
      return formatChapterTitle(toFullWidthAll(block.text));
    case 'separator':
      return SEPARATOR;
    case 'separator-large':
      return largeSeparator(charsPerLine);
    case 'ending':
      return normalizeEndingMark(block.text);
    default:
      return toFullWidthAll(block.text);
  }
}

/**
 * 分段排版（论坛模式）：任意文本 → 每行固定 35 字、章节标题与分隔符居中、可加标头与收尾语
 *
 * 缩进与段间空行是这个模式的固定规格，不做开关。
 * 正文里的英文字母、数字、标点、空白一律转全角（论坛按每字两格对齐，半角字符会让整段歪掉），
 * 整段式的英文是例外：不转全角，按列宽折行。
 */
export function formatSegmented(text: string, options: TypesetOptions = {}): string {
  // 每行 35 字是论坛模式的固定规格，不做配置项
  const charsPerLine = CHARS_PER_LINE;
  const blocks = normalizeBlocks(text, options.quoteStyle ?? 'corner', 'segmented', options.lineAlignments);

  const parts: { gap: number; text: string }[] = [];
  for (const block of blocks) {
    let rendered: string;
    if (block.align === 'left' && block.kind !== 'separator-large') {
      // 手动标了「靠左」：不管自动识别成什么，都按正文行排（两格缩进、35 字折行）
      rendered = isWholeEnglishParagraph(block.text)
        ? segmentEnglishParagraph(block.text, charsPerLine, INDENT).join('\n')
        : segmentParagraph(toFullWidthAll(block.text), charsPerLine, INDENT).join('\n');
    } else if (block.align === 'center' || block.align === 'right') {
      // 手动标了「居中 / 靠右」：内容写法照旧（标题、分隔符、收尾语各自的规则不变），只改位置
      const content = alignedBlockText(block, charsPerLine);
      const placed = segmentParagraph(content, charsPerLine).map((line) =>
        block.align === 'center' ? centerLine(line, charsPerLine) : rightLine(line, charsPerLine)
      );
      rendered = placed.join('\n');
    } else if (block.kind === 'separator-large') {
      // 作者的引言、后记这类非正文：用 35 个全角星号顶格隔开
      rendered = largeSeparator(charsPerLine);
    } else if (block.kind === 'separator') {
      // 只有论坛模式才统一写法：任何形式的场景分隔符都归成同一种并居中
      rendered = centerLine(SEPARATOR, charsPerLine);
    } else if (block.kind === 'title') {
      // 章数、章名之间按字数单双补 1 格或 2 格，整行字数保持单数
      rendered = centerLine(formatChapterTitle(toFullWidthAll(block.text)), charsPerLine);
    } else if (block.kind === 'ending') {
      rendered = centerLine(normalizeEndingMark(block.text), charsPerLine);
    } else if (isWholeEnglishParagraph(block.text)) {
      rendered = segmentEnglishParagraph(block.text, charsPerLine, INDENT).join('\n');
    } else {
      rendered = segmentParagraph(toFullWidthAll(block.text), charsPerLine, INDENT).join('\n');
    }
    // 连载：上一章的收尾与下一章标题之间空两行；其余块之间一律空一行
    const gap = block.kind === 'title' && parts.length > 0 ? 2 : 1;
    parts.push({ gap, text: rendered });
  }

  const mark = options.ending && options.ending !== 'none' ? ENDING_TEXT[options.ending] : undefined;
  if (mark) {
    const last = blocks[blocks.length - 1];
    const hasMark = last?.kind === 'ending' && normalizeEndingMark(last.text) === mark;
    if (!hasMark) {
      parts.push({ gap: 1, text: centerLine(mark, charsPerLine) });
    }
  }

  let body = '';
  parts.forEach((part, i) => {
    if (i > 0) {
      body += '\n'.repeat(part.gap + 1);
    }
    body += part.text;
  });
  body = body === '' ? '' : body + '\n';
  if (options.includeHeader === false) {
    return body;
  }

  // 字数 = 正文去掉换行与空格后的字符数（与界面统计同一口径）
  const chars = Array.from(body.replace(/[\s　]/g, '')).length;
  const aiLines = [
    options.aiAssisted
      ? `是否AI辅助参与：是，参与比例：${clampAiRatio(options.aiRatio)}%`
      : '是否AI辅助参与：否',
  ];
  const header = [
    `作者：${(options.author ?? '').trim() || ' '}`,
    `${options.date ?? todayStamp()}发表于：${(options.site ?? '').trim() || ' '}`,
    `是否首发：${options.firstIssue === false ? '否' : '是'}`,
    ...aiLines,
    `字数：${chars.toLocaleString('en-US')} 字`,
  ];
  // 标头与正文之间留两个空行
  return header.join('\n') + (body === '' ? '\n' : '\n\n\n' + body);
}

/**
 * 还原（普通模式）：任意文本 → 手稿样式
 *
 * 一段一行、段首缩进两格（章节标题和分隔符也缩进）、段间不空行、引号统一成弯引号（“”）。
 * 分隔符只缩进，不改写法。
 */
export function restoreManuscript(text: string, options: TypesetOptions = {}): string {
  const blocks = normalizeBlocks(text, options.quoteStyle ?? 'curly', 'manuscript');
  if (blocks.length === 0) {
    return '';
  }
  const lines = blocks.map((block) => INDENT + block.text);
  return lines.join('\n') + '\n';
}
