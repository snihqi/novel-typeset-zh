/**
 * 段落归一化：把「任何格式」的文本还原成段落块
 *
 * 三种排版（分段 / 段落 / 还原）都从这里出发，所以出口只有一种形状：
 * 一个块就是一段完整的文字（不再有硬折行），或者一个章节标题、分隔符、收尾语。
 *
 * 判定「这行是不是上一段被折出来的续行」，按可靠性从高到低用三个信号：
 * 1. 段首缩进 —— 有缩进的行一律是新段落的开头（手打两格、或本扩展排过版的稿子）；
 * 2. 空行 —— 段间空一行的稿子，空行就是段落边界；
 * 3. 句末标点 —— 两个信号都没有时，看上一行是不是以句号/问号/闭引号收尾，
 *    收尾了就是新段落，没写完就是续行。
 */
import {
  HEADER_LINE_PATTERNS,
  classifySeparator,
  isChapterTitle,
  isEndingMarker,
  normalizeAsciiQuotes,
  normalizeChapterTitles,
  normalizeQuoteStyle,
  stripCjkAlnumSpaces,
  stripSpacesAroundPunctuation,
  stripSpacesBetweenCjk,
  toFullWidthPunctuation,
  toHalfWidthAscii,
} from './text';

export type BlockKind = 'title' | 'separator' | 'separator-large' | 'ending' | 'body';

/** 原稿某行的手动对齐：auto = 按现有规则自动识别（标题居中、正文靠左……） */
export type LineAlign = 'auto' | 'left' | 'center' | 'right';

export interface Block {
  /**
   * separator = 场景分隔符（原文照留，只有论坛模式出口才统一成 ＊＊＊　　＊＊＊　　＊＊＊）；
   * separator-large = 论坛用的大分隔符，任何模式都原样保留
   */
  kind: BlockKind;
  /** 段落正文（不含段首缩进、不含换行）或标题/分隔符/收尾语的文字 */
  text: string;
  /** 手动指定的对齐（论坛模式出口用）：原稿对应行标了才带，auto 不带 */
  align?: Exclude<LineAlign, 'auto'>;
}

/** 行首缩进：两个以上空格、制表符、全角空格（手打缩进多为两个全角空格） */
const INDENT_RE = /^[ \t　]{2,}/;

/** 句末标点：上一行以它收尾，说明这段已经写完 */
const TERMINAL_RE = /[。！？!?；;．.）)》」』”’】]$/;

/**
 * 去掉行尾空白（含全角空格），CRLF 归成 LF。
 * 网页复制来的稿子常带不换行空格、各种宽度的 Unicode 空格、零宽字符与 BOM：
 * 前者统一成普通空格（后面的清洗只认普通空格），后者直接删掉，
 * 否则它们会漏过空格清理，混进论坛稿里破坏 35 字对齐，或让行首的「第一章」认不出来。
 *
 * 只删零宽空格、词连接符与 BOM；ZWJ（U+200D）/ ZWNJ（U+200C）不能碰——
 * 组合 emoji（👨‍👩‍👧）和某些文字靠它拼接，删了会把一个字拆成好几个。
 */
function toLines(raw: string): string[] {
  return raw
    .replace(/[\u200b\u2060\ufeff]/g, '')
    .replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f]/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t　]+$/gm, '')
    .split('\n');
}

/**
 * 折行合并时两行之间该不该补一个空格
 *
 * 论坛模式按 35 字硬折行，断点正好落在空格上时那个空格会被吃掉（行尾/行首的空格不保留）。
 * 断点两侧都是「词内字符」（英文字母、数字，含全角）时，原本这里是空格隔开的两个词，
 * 合并回去必须补上，否则 `dark and` + `stormy` 会粘成 `andstormy`。
 * 汉字之间不补：中文本来就不靠空格分词。
 */
const WORD_EDGE = /[A-Za-z0-9Ａ-Ｚａ-ｚ０-９]/;

function joinSeparator(prevLine: string, nextLine: string): string {
  const prevChars = Array.from(prevLine);
  const nextChars = Array.from(nextLine);
  const a = prevChars[prevChars.length - 1] ?? '';
  const b = nextChars[0] ?? '';
  if (!WORD_EDGE.test(a) || !WORD_EDGE.test(b)) {
    return '';
  }
  // 全角词之间补全角空格（论坛稿原样），半角词之间补半角空格
  const fullWidth = /[Ａ-Ｚａ-ｚ０-９]/.test(a) || /[Ａ-Ｚａ-ｚ０-９]/.test(b);
  return fullWidth ? '　' : ' ';
}

/**
 * 切块：文本 → 块序列
 *
 * 不做任何标点转换，只负责「哪几行属于同一段」。转换交给 normalizeBlocks。
 */
export function splitBlocks(raw: string, lineAligns?: readonly LineAlign[]): Block[] {
  // 题头（作者／发表于／是否首发／是否AI辅助／字数）不是正文，先摘掉。
  // 行下标要对上原稿（对齐标记按原稿第几行给），所以摘题头时把原行号一起带上
  const alignOf = (index: number): Exclude<LineAlign, 'auto'> | undefined => {
    const value = lineAligns?.[index];
    return value && value !== 'auto' ? value : undefined;
  };
  const entries: { line: string; index: number }[] = [];
  toLines(raw).forEach((line, index) => {
    if (!HEADER_LINE_PATTERNS.some((re) => re.test(line.trim()))) {
      entries.push({ line, index });
    }
  });
  const lines = entries.map((entry) => entry.line);

  /** 这一行是不是正文（排除空行、标题、分隔符、收尾语） */
  const isBodyLine = (line: string): boolean => {
    const text = line.trim();
    return (
      text !== '' &&
      classifySeparator(text) === 'none' &&
      !isChapterTitle(text) &&
      !isEndingMarker(text)
    );
  };

  // 缩进这个信号只在正文行上取：居中后的章节标题前面一堆全角空格，
  // 要是把它算进来，没缩进的稿子会误判成「有缩进」，整篇被并成一段
  const hasIndent = lines.some((line) => isBodyLine(line) && INDENT_RE.test(line));
  // 空行分段：段与段之间空一行的稿子，空行就是硬边界。
  // 只看「两边都是正文」的空行——标题下面、题头后面的空行是排版留白，
  // 要是把它算成段落分隔，整篇正文会被并成一大段。
  const hasBlankBetween = lines.some(
    (line, i) =>
      line.trim() === '' &&
      i > 0 &&
      i + 1 < lines.length &&
      isBodyLine(lines[i - 1]) &&
      isBodyLine(lines[i + 1])
  );

  const blocks: Block[] = [];
  let paragraph = '';
  let paragraphAlign: Exclude<LineAlign, 'auto'> | undefined;
  let prev = '';

  const push = (kind: BlockKind, text: string, align?: Exclude<LineAlign, 'auto'>) => {
    blocks.push(align ? { kind, text, align } : { kind, text });
  };
  const flush = () => {
    if (paragraph !== '') {
      push('body', paragraph, paragraphAlign);
      paragraph = '';
      paragraphAlign = undefined;
    }
  };

  for (let i = 0; i < entries.length; i++) {
    const { line, index } = entries[i];
    const text = line.trim();
    if (text === '') {
      flush();
      prev = '';
      continue;
    }
    const align = alignOf(index);
    switch (classifySeparator(text)) {
      case 'small':
        // 场景分隔符：这里只认出来单独成块，原文一个字都不改
        // （统一成 ＊＊＊　　＊＊＊　　＊＊＊ 是论坛模式出口的事，另两种模式要保留原样）
        flush();
        push('separator', text, align);
        prev = '';
        continue;
      case 'large':
        // 论坛用的大分隔符：原样保留，不做任何改写
        flush();
        push('separator-large', text, align);
        prev = '';
        continue;
      default:
        break;
    }
    // 收尾语要先于章节标题判定：「第一部完」「第一回完」既像标题（第…部/回）
    // 又是收尾语，按规则它该归到结尾标记，不能被当成「第一部 完」这种标题
    if (isEndingMarker(text)) {
      flush();
      push('ending', text, align);
      prev = '';
      continue;
    }
    if (isChapterTitle(text)) {
      flush();
      push('title', text, align);
      prev = '';
      continue;
    }
    // 手动标了「居中 / 靠右」的行一定是独立的一行（标题、署名、日期……），
    // 不能当成上一段的续行并进去——「一、雨夜」这类不规则标题本来就没有缩进
    if (align === 'center' || align === 'right') {
      flush();
      push('body', text, align);
      prev = '';
      continue;
    }
    // 有缩进 → 新的段落开头
    if (hasIndent && INDENT_RE.test(line)) {
      flush();
      paragraph = text;
      paragraphAlign = align;
      prev = text;
      continue;
    }
    if (paragraph === '') {
      paragraph = text;
      paragraphAlign = align;
      prev = text;
      continue;
    }
    // 已有段落：这行是续行，还是新的一段？
    const isContinuation = hasIndent || hasBlankBetween || !TERMINAL_RE.test(prev);
    if (isContinuation) {
      if (paragraphAlign === undefined) {
        // 整段取第一个标了对齐的行
        paragraphAlign = align;
      }
      paragraph += joinSeparator(prev, text) + text;
    } else {
      flush();
      paragraph = text;
      paragraphAlign = align;
    }
    prev = text;
  }
  flush();
  return blocks;
}

/**
 * 切块 + 清洗：标点全角化、空格清理、引号统一成指定风格。
 *
 * 三种排版都走这里，区别在 quoteStyle（分段/段落用直角引号，还原用弯引号），
 * 以及 P站（paragraphs）之外的两个模式会把中英文之间的装饰空格清掉：
 * P站出口加的空格不能带到手稿和论坛稿里去。
 */
export type NormalizeMode = 'segmented' | 'paragraphs' | 'manuscript';

export function normalizeBlocks(
  raw: string,
  quoteStyle: 'curly' | 'corner',
  mode: NormalizeMode,
  lineAligns?: readonly LineAlign[]
): Block[] {
  const out: Block[] = [];
  for (const block of splitBlocks(raw, lineAligns)) {
    if (block.kind === 'separator' || block.kind === 'separator-large') {
      // 分隔符一律原样透传：不统一写法、不补空格、不换引号。
      // 写法统一只发生在论坛模式的出口（P站与普通模式要求「原来什么样还是什么样」）。
      out.push(block.align ? { kind: block.kind, text: block.text, align: block.align } : block);
      continue;
    }
    // 论坛模式全角化的逆操作：先把全角 ASCII 与全角空格还原成半角，再按普通稿子的规则清洗
    let text = stripSpacesBetweenCjk(toHalfWidthAscii(block.text));
    text = toFullWidthPunctuation(text);
    text = stripSpacesAroundPunctuation(text);
    if (mode !== 'paragraphs') {
      text = stripCjkAlnumSpaces(text);
    }
    if (block.kind === 'title') {
      text = normalizeChapterTitles(text);
    }
    text = normalizeAsciiQuotes(text);
    text = normalizeQuoteStyle(text, quoteStyle).trim();
    // 清洗后可能只剩空白（比如整行只有一个空格），这种块没有意义
    if (text !== '') {
      out.push(block.align ? { kind: block.kind, text, align: block.align } : { kind: block.kind, text });
    }
  }
  return out;
}
