/**
 * 文本层：字符级判断与清洗（纯函数、无依赖）
 *
 * 这里只放「跟具体排版方式无关」的东西：标点转换、引号统一、章节标题识别、
 * 按字数断行、居中补齐。三种排版方式都复用它，避免各写一套规则慢慢走偏。
 */

/** 段首缩进：两个全角空格（也是网文平台的通行写法） */
export const INDENT = '　　';

/** 分隔符的统一写法：正文里的 ※※※、***、--- 都归到这一种 */
export const SEPARATOR = '＊＊＊　　＊＊＊　　＊＊＊';

/**
 * 大分隔符（作者前言、后记、设定这些非正文内容的区隔）：论坛规则要求整整 35 个全角星号、顶格。
 * 原文里是半角 * 或者数量不对，论坛模式一律归到这一行。
 */
export function largeSeparator(charsPerLine: number = 35): string {
  return '＊'.repeat(charsPerLine);
}

/**
 * 论坛模式的每行字数：固定 35，不可改。
 *
 * 论坛按行读稿，每行多少字是那个圈子的既定规格（含段首两格缩进，正文实际 33 字），
 * 所以这里不留开关，也不做配置项。
 */
export const CHARS_PER_LINE = 35;

/** 题头各行的特征（作者／日期发表于／是否首发／是否AI辅助／字数） */
export const HEADER_LINE_PATTERNS: RegExp[] = [
  /^作者：/,
  // 必须紧跟「发表于」，中间不允许夹正文：/.*发表于/ 会把「2026/12/12 我发表于……」这类正文整行误删
  /^\d{4}[/-]\d{1,2}[/-]\d{1,2}\s*发表于[:：]?/,
  /^是否首发：/,
  /^是否AI辅助参与：/,
  /^字数：/,
];

/** 去掉题头后的正文 */
export function stripHeaderLines(text: string): string {
  return text
    .split('\n')
    .filter((line) => !HEADER_LINE_PATTERNS.some((re) => re.test(line.trim())))
    .join('\n');
}

const CJK = '\\u2E80-\\u9FFF\\u3400-\\u4DBF\\uF900-\\uFAFF';
const CJK_RE = new RegExp(`[${CJK}]`);

/** 行首禁则：不能出现在行首 */
const LINE_START_FORBIDDEN = new Set<string>([
  '，', '．', '、', '。', '：', '？', '！', '；',
  '）', '］', '｝', '〕', '〉', '》', '」', '』', '】', '”', '’', '…', '·', '～', '％', '%',
]);

/** 行尾禁则：不能出现在行末（开括号・开引号） */
const LINE_END_FORBIDDEN = new Set<string>([
  '（', '［', '｛', '〔', '〈', '《', '「', '『', '【', '“', '‘',
]);

const isCjk = (ch: string | undefined): boolean => ch !== undefined && CJK_RE.test(ch);

function nearestNonSpace(chars: string[], from: number, step: number): string | undefined {
  for (let i = from + step; i >= 0 && i < chars.length; i += step) {
    if (chars[i] !== ' ' && chars[i] !== '\t') {
      return chars[i];
    }
  }
  return undefined;
}

/** 是否为章节标题行 */
export function isChapterTitle(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 40) {
    return false;
  }
  return (
    /^(?:正文\s*)?第\s*[0-9０-９零〇一二三四五六七八九十百千两]+\s*[章节回部卷]/.test(trimmed) ||
    /^(?:正文\s*)?[（(]\s*[0-9０-９零〇一二三四五六七八九十百千两]+\s*[）)]/.test(trimmed)
  );
}

/** 收尾语外面可能包着的括号与空白：（待续）／【全文完】／[完] */
const ENDING_WRAP_RE = /^[（(\[【〔\s　]+|[）)\]】〕\s　]+$/g;

/** 部数：第一部完 / 第2部完 */
const PART_RE = '第[0-9０-９零〇一二三四五六七八九十两]+部完';

/** 去掉包裹后的收尾语本体 */
function endingCore(text: string): string {
  return text.trim().replace(ENDING_WRAP_RE, '');
}

/**
 * 结尾标记：（待续）／【全文完】／（未完待续）这类单独一行的收束语。
 * 排版时与章节标题一样居中，不是正文段落。
 */
export function isEndingMarker(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 12) return false;
  return new RegExp(`^(?:待续|未完待续|未完|全文完|全[书書]完|${PART_RE}|完|完结|终)$`).test(endingCore(trimmed));
}

/**
 * 结尾标记的规范写法（论坛规则）：
 * 连载中 → （待续）；完结 → 【全文完】；分部完结 → 【第一部完】；只写「完」的 → 【完】。
 */
export function normalizeEndingMark(text: string): string {
  const core = endingCore(text);
  if (/待续/.test(core)) {
    return '（待续）';
  }
  if (/全[书書]完|全文完/.test(core)) {
    return '【全文完】';
  }
  if (new RegExp(`^${PART_RE}$`).test(core)) {
    return `【${core}】`;
  }
  if (/完|终/.test(core)) {
    return '【完】';
  }
  return text.trim();
}

/**
 * 章节标题的规范写法（论坛规则）：章节数与章节名之间空 1 格或 2 格，
 * 看字数单双，保证整行字符数为单数（35 字一行，单数才分得对称）。
 * 单数（章数+章名）→ 空 2 格；偶数 → 空 1 格。例：第一章　　风雨危现 / 第十四章　忘情合欢
 */
export function formatChapterTitle(text: string): string {
  const matched = text.match(/^(第[0-9０-９零〇一二三四五六七八九十百千两]+[章节回部卷])\s*(.*)$/);
  if (!matched) {
    return text;
  }
  const head = matched[1];
  const rest = matched[2].trim();
  if (rest === '') {
    return head;
  }
  const total = Array.from(head).length + Array.from(rest).length;
  const gaps = total % 2 === 1 ? 2 : 1;
  return head + '　'.repeat(gaps) + rest;
}

/**
 * 引号本身不算「中文语境」。
 * 直角引号「」落在 CJK 区段里、弯引号“”不在，要是不排除它，
 * 同一句英文排过一次（引号转成「」）后，逗号句号会被重新判成「中文旁」而转全角——
 * 排上一次一个样、再排一次又一个样（P站模式不幂等）。
 */
const QUOTE_CHARS = new Set(Array.from('「」『』'));
const isCjkContext = (ch: string | undefined): boolean =>
  ch !== undefined && isCjk(ch) && !QUOTE_CHARS.has(ch);

/** 半角标点转全角（仅紧邻中文时转换，数字与英文保持原样） */
export function toFullWidthPunctuation(text: string): string {
  const map: Record<string, string> = {
    ',': '，', '.': '。', '!': '！', '?': '？', ';': '；', ':': '：', '(': '（', ')': '）',
  };
  const chars = Array.from(text);
  const out: string[] = [];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const full = map[ch];
    if (full === undefined) {
      out.push(ch);
      continue;
    }
    const prev = nearestNonSpace(chars, i, -1);
    const next = nearestNonSpace(chars, i, 1);
    if (/[0-9A-Za-z]/.test(prev ?? '') && /[0-9A-Za-z]/.test(next ?? '')) {
      out.push(ch);
      continue;
    }
    out.push(isCjkContext(prev) || isCjkContext(next) ? full : ch);
  }
  return out.join('');
}

/** 半角标点、空白 → 全角（论坛规则：标点、空白、英文字母、数字都要全角） */
const HALF_TO_FULL: Record<string, string> = {
  ' ': '　', '\t': '　', '!': '！', '"': '＂', '#': '＃', '$': '＄', '%': '％', '&': '＆',
  "'": '＇', '(': '（', ')': '）', '*': '＊', '+': '＋', ',': '，', '-': '－', '.': '．',
  '/': '／', ':': '：', ';': '；', '<': '＜', '=': '＝', '>': '＞', '?': '？', '@': '＠',
  '[': '［', '\\': '＼', ']': '］', '^': '＾', '_': '＿', '`': '｀', '{': '｛', '|': '｜',
  '}': '｝', '~': '～',
};

/**
 * 论坛模式的全角化：字母、数字、标点、空白一并转全角（半角字符只占一格，整行会歪）。
 * 转完再清掉标点两侧多余的全角空格：(A B C, 123) → （Ａ　Ｂ　Ｃ，１２３）
 */
export function toFullWidthAll(text: string): string {
  let out = '';
  for (const ch of text) {
    out += /[A-Za-z0-9]/.test(ch) ? String.fromCharCode(ch.charCodeAt(0) + 0xfee0) : (HALF_TO_FULL[ch] ?? ch);
  }
  return out
    .replace(/[　]+([，。！？；：、）】》」』…])/g, '$1')
    .replace(/([，。！？；：、（【《「『])[　]+/g, '$1');
}

/** 整段式的英文：规则里明确「整段式的英文例外」，这种段落不转全角、按列宽折行 */
export function isWholeEnglishParagraph(text: string): boolean {
  return !CJK_RE.test(text) && /[A-Za-z]{2,}/.test(text);
}

/**
 * 论坛模式全角化的逆操作：全角字母、数字、全角空格还原成半角。
 *
 * 论坛模式为了 35 字对齐，把字母、数字、空白都转成了全角；从论坛稿转回普通／P站时
 * 必须还原，否则手稿里会留一地「Ｈｅｌｌｏ　２０２６」，既难读也难改。
 * 只还原这三类：全角标点（，。！？（））在中文里本来就该是全角，保留不动。
 */
export function toHalfWidthAscii(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    const isFullWidthAlnum =
      (code >= 0xff10 && code <= 0xff19) || // ０-９
      (code >= 0xff21 && code <= 0xff3a) || // Ａ-Ｚ
      (code >= 0xff41 && code <= 0xff5a); // ａ-ｚ
    if (code === 0x3000) {
      out += ' ';
    } else if (isFullWidthAlnum) {
      out += String.fromCharCode(code - 0xfee0);
    } else {
      out += ch;
    }
  }
  return out;
}

/** 去掉汉字之间的空格 */
export function stripSpacesBetweenCjk(text: string): string {
  return text.replace(new RegExp(`([${CJK}])[ \\t]+(?=[${CJK}])`, 'g'), '$1');
}

/** 只在中文里出现的全角标点：两侧的空格无条件清掉 */
const CN_PUNCT = new Set(Array.from('，。！？；：、（）【】《》〔〕'));

/** 中英共用的符号（两种引号、省略号）：只有另一侧是中文语境时才清空格，英文里要留着 */
const SHARED_PUNCT = new Set(Array.from('“”‘’「」『』…'));

/** 中文语境：汉字、全角标点、中文引号、省略号（判断空格该不该被清掉） */
const CJK_CONTEXT_RE = /[\u2E80-\u9FFF\u3400-\u4DBF\uF900-\uFAFF\uFF00-\uFFEF“”‘’…]/;

/**
 * 去掉中文标点两侧多余空格
 *
 * 中文里引号、括号内侧不兴留空格（`“ 你好 ”` → `“你好”`），论坛稿里空格还要占格子，必须清。
 * 但 `’` `‘` `“` `”` `…` 英文也用：`the dogs’ bone`、`Wait … what?`、`“Hello” she said.`
 * 里的空格是正常的，清掉就会粘成 `dogs’bone`。所以中英共用的符号只在另一侧是中文语境时才吃空格。
 */
export function stripSpacesAroundPunctuation(text: string): string {
  const chars = Array.from(text);
  const out: string[] = [];
  const isCjk = (ch: string | undefined): boolean => ch !== undefined && CJK_CONTEXT_RE.test(ch);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch !== ' ' && ch !== '\t') {
      out.push(ch);
      continue;
    }
    let j = i;
    while (j < chars.length && (chars[j] === ' ' || chars[j] === '\t')) {
      j++;
    }
    const prev = out.length > 0 ? out[out.length - 1] : undefined;
    const next = j < chars.length ? chars[j] : undefined;
    const eatAfter = prev !== undefined && (CN_PUNCT.has(prev) || (SHARED_PUNCT.has(prev) && isCjk(next)));
    const eatBefore = next !== undefined && (CN_PUNCT.has(next) || (SHARED_PUNCT.has(next) && isCjk(prev)));
    if (!eatAfter && !eatBefore) {
      out.push(...chars.slice(i, j));
    }
    i = j - 1;
  }
  return out.join('');
}

/**
 * 中英文/数字之间的空格（P站模式专用，按《中文文案排版指北》与 pangu.js 的边界规则）
 *
 * 只在 CJK 与「半角侧」直接相邻处加一个半角空格：
 * - CJK：汉字（含假名），不含全角标点（，。！？「」（）…）——全角标点旁不加空格
 * - 半角侧：字母、数字、% ° ℃ ℉（% 与度数不加在数字与符号之间，只加在它和中文之间）
 * 字母数字彼此相邻不动（10Gbps、3D、5G、MP3 保持原样），英文句子内部不动。
 * 「第01章」这类章节编号里的数字不拆（章节标题要整块认）。
 *
 * 另一侧：论坛与普通模式不要这些装饰空格（`stripCjkAlnumSpaces` 清掉），
 * 这样 论坛／普通 → P站 → 论坛／普通 转回去时不会把空格带出来。
 */
const SPACING_CJK_RANGES = '\\u3040-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff';
const SPACING_CJK_RE = new RegExp(`[${SPACING_CJK_RANGES}]`);
const SPACING_ANS_RE = /[A-Za-z0-9%°℃℉]/;

const isSpacingCjk = (ch: string | undefined): boolean =>
  ch !== undefined && SPACING_CJK_RE.test(ch);
const isSpacingAns = (ch: string | undefined): boolean =>
  ch !== undefined && SPACING_ANS_RE.test(ch);
const isSpacingBoundary = (a: string | undefined, b: string | undefined): boolean =>
  (isSpacingCjk(a) && isSpacingAns(b)) || (isSpacingAns(a) && isSpacingCjk(b));

const CHAPTER_NUM_RE = /[0-9０-９零〇一二三四五六七八九十百千两]/;
const CHAPTER_UNIT_SET = new Set(Array.from('章节回部卷'));

/** 给「第01章」「第十二回」这类编号里的字符编个号，同一个编号内的字符之间不加空格 */
function chapterTokenIds(chars: string[]): Int32Array {
  const ids = new Int32Array(chars.length);
  let next = 0;
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] !== '第') continue;
    let j = i + 1;
    while (j < chars.length && CHAPTER_NUM_RE.test(chars[j])) j++;
    if (j > i + 1 && j < chars.length && CHAPTER_UNIT_SET.has(chars[j])) {
      next++;
      for (let k = i; k <= j; k++) ids[k] = next;
      i = j;
    }
  }
  return ids;
}

/** P站模式出口：CJK 与半角字母、数字、%° 之间加一个半角空格（已有空格并成一个，可反复排） */
export function applyCjkAlnumSpacing(text: string): string {
  const chars = Array.from(text);
  const tokens = chapterTokenIds(chars);
  let out = '';
  let lastIdx = -1;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === ' ' || ch === '\t') {
      let j = i;
      while (j < chars.length && (chars[j] === ' ' || chars[j] === '\t')) j++;
      const right = chars[j];
      const sameToken =
        lastIdx >= 0 && j < chars.length && tokens[lastIdx] !== 0 && tokens[lastIdx] === tokens[j];
      if (lastIdx >= 0 && j < chars.length && !sameToken && isSpacingBoundary(chars[lastIdx], right)) {
        if (!out.endsWith(' ')) out += ' ';
      } else {
        out += chars.slice(i, j).join('');
      }
      i = j - 1;
      continue;
    }
    const sameToken = lastIdx >= 0 && tokens[lastIdx] !== 0 && tokens[lastIdx] === tokens[i];
    if (!sameToken && lastIdx >= 0 && isSpacingBoundary(chars[lastIdx], ch) && !out.endsWith(' ')) {
      out += ' ';
    }
    out += ch;
    lastIdx = i;
  }
  return out;
}

/** 论坛／普通模式清洗：去掉 CJK 与半角字母、数字、%° 之间的空格（P站加的那种，别带出手稿） */
export function stripCjkAlnumSpaces(text: string): string {
  const chars = Array.from(text);
  let out = '';
  let lastIdx = -1;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === ' ' || ch === '\t') {
      let j = i;
      while (j < chars.length && (chars[j] === ' ' || chars[j] === '\t')) j++;
      if (lastIdx >= 0 && j < chars.length && isSpacingBoundary(chars[lastIdx], chars[j])) {
        i = j - 1;
        continue;
      }
      out += chars.slice(i, j).join('');
      i = j - 1;
      continue;
    }
    out += ch;
    lastIdx = i;
  }
  return out;
}

/** 引号风格统一：corner = 「」『』，curly = “”‘’ */
export function normalizeQuoteStyle(text: string, style: 'curly' | 'corner'): string {
  const dict =
    style === 'corner'
      ? { '“': '「', '”': '」', '‘': '『', '’': '』' }
      : { '「': '“', '」': '”', '『': '‘', '』': '’' };
  return text.replace(/[“”‘’「」『』]/g, (ch) => dict[ch as keyof typeof dict] ?? ch);
}

/**
 * 半角直引号转中文引号：`"他说"` → `“他说”` →（再统一风格）`「他说」`
 *
 * 粘来的稿子常常是 ASCII 引号。按出现顺序配对（第一个开、第二个闭）；
 * 英文撇号（don't 里的 '）两侧都是字母，不动；
 * 整段没有汉字的（纯英文段落）整段不动，免得把英文原稿改坏。
 */
export function normalizeAsciiQuotes(text: string): string {
  if (!CJK_RE.test(text)) {
    return text;
  }
  const chars = Array.from(text);
  const out: string[] = [];
  let openDouble = true;
  let openSingle = true;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === '"') {
      out.push(openDouble ? '“' : '”');
      openDouble = !openDouble;
      continue;
    }
    if (ch === "'") {
      const prev = chars[i - 1] ?? '';
      const next = chars[i + 1] ?? '';
      if (/[0-9A-Za-z]/.test(prev) && /[0-9A-Za-z]/.test(next)) {
        out.push(ch);
        continue;
      }
      out.push(openSingle ? '‘' : '’');
      openSingle = !openSingle;
      continue;
    }
    out.push(ch);
  }
  return out.join('');
}

function fullWidthDigitsToHalf(text: string): string {
  return text.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
}

/**
 * 章节标题规范化：统一成 `第N章 标题` 的写法（去掉多余空格、全角数字转半角），
 * `（12）标题` → `第12章 标题`。
 * 编号原样保留：`第001章` 还是 `第001章`，前导零是作者自己的写法，不能替作者改。
 */
export function normalizeChapterTitles(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      const bracket = trimmed.match(/^(?:正文\s*)?[（(]\s*([0-9０-９零〇一二三四五六七八九十百千两]+)\s*[）)]\s*(.*)$/);
      if (bracket) {
        const rest = bracket[2]?.trim() ?? '';
        return `第${fullWidthDigitsToHalf(bracket[1])}章${rest ? ` ${rest}` : ''}`;
      }
      const matched = trimmed.match(/^(?:正文\s*)?第\s*([0-9０-９零〇一二三四五六七八九十百千两]+)\s*([章节回部卷])\s*(.*)$/);
      if (!matched) {
        return line;
      }
      const number = fullWidthDigitsToHalf(matched[1]);
      const title = matched[3]?.trim() ?? '';
      return `第${number}${matched[2]}${title ? ` ${title}` : ''}`;
    })
    .join('\n');
}

/** 分隔符可用的字符：※ ＊ * - — ~ ～ · ・ + ★ ☆ ◆ ◇ ● ○ ■ □ ▲ △ ▼ ▽ */
const SEPARATOR_MARK_RE = /[※＊*\-－—─~～·・+★☆◆◇●○■□▲△▼▽]/;

/**
 * 分隔符分类：
 * - `small`：※　※　※、***、---、★★★ 这类场景分隔符，统一成 `＊＊＊　　＊＊＊　　＊＊＊`
 * - `large`：一整行几十个 ＊ 的**大分隔符**（论坛排版规则里有它，原样保留，不动）
 * - `none`：不是分隔符
 */
export type SeparatorKind = 'none' | 'small' | 'large';

/** 大分隔符的门槛：满行那种（论坛里用的一长串 ＊） */
const LARGE_SEPARATOR_MIN = 20;

export function classifySeparator(line: string): SeparatorKind {
  const trimmed = line.trim();
  if (!trimmed) {
    return 'none';
  }
  let marks = 0;
  for (const ch of trimmed) {
    if (ch === ' ' || ch === '\t' || ch === '　') {
      continue;
    }
    if (!SEPARATOR_MARK_RE.test(ch)) {
      return 'none';
    }
    marks++;
  }
  if (marks >= LARGE_SEPARATOR_MIN) return 'large';
  if (marks >= 3) return 'small';
  return 'none';
}

/** 整行是否分隔符（小分隔符或大分隔符） */
function isSeparatorLine(line: string): boolean {
  return classifySeparator(line) !== 'none';
}

/**
 * 英文单词（字母/数字，含全角形式）和夹在字母数字之间的连接符，算作同一个「词」，
 * 断行时不许从词中间切开（论坛规则：英文名词、人名、单位、阿拉伯数字不可分在上下两行）。
 */
const WORD_CHAR_RE = /[A-Za-z0-9Ａ-Ｚａ-ｚ０-９]/;
const WORD_JOINER = '．，、－·／';

function isWordUnit(chars: string[], i: number): boolean {
  const ch = chars[i];
  if (ch === undefined) {
    return false;
  }
  if (WORD_CHAR_RE.test(ch)) {
    return true;
  }
  if (WORD_JOINER.includes(ch) && i > 0 && i + 1 < chars.length) {
    return WORD_CHAR_RE.test(chars[i - 1]) && WORD_CHAR_RE.test(chars[i + 1]);
  }
  return false;
}

/**
 * 按字数断行 —— 复刻参考实现的 doSplit 逻辑：
 * 1. 每行按字数硬切（段首缩进计入行宽）；
 * 2. 切口落在英文单词或数字中间时，把整个词推到下一行（空出来的位置补全角空格，仍是 35 字）；
 * 3. 行末若是开括号/开引号，推到下一行；
 * 4. 下一行行首若是句读/闭引号（最多两个），拉回本行末尾。
 */
export function segmentParagraph(
  paragraph: string,
  charsPerLine: number,
  indent: string = ''
): string[] {
  const width = Math.max(5, charsPerLine);
  if (paragraph === '') {
    return [paragraph];
  }
  // 分隔符行（＊＊＊…）整行保留，不参与断行
  if (isSeparatorLine(paragraph)) {
    return [paragraph];
  }

  const lines: string[] = [];
  const indentLen = Array.from(indent).length;
  // 按「字符」切而不是按 UTF-16 码元：emoji 这类代理对切一半会变成乱码
  let rest: string[] = Array.from(indent + paragraph);
  let guard = 0;

  while (rest.length > 0 && guard++ < 10000) {
    let cut = Math.min(width, rest.length);
    let pushedWord = false;
    // 词不让切开：切口两侧都是词内字符就往回退到词首
    if (cut < rest.length && isWordUnit(rest, cut - 1) && isWordUnit(rest, cut)) {
      let j = cut - 1;
      while (j > 0 && isWordUnit(rest, j - 1)) {
        j--;
      }
      const floor = lines.length === 0 ? indentLen : 0;
      if (j > floor && j < cut) {
        cut = j;
        pushedWord = true;
      }
    }
    let line: string[] = rest.slice(0, cut);
    let remain = rest.slice(cut);

    // 行尾禁则：开括号、开引号留到下一行（最多两个）。
    // 只在后面还有内容时才推：段落本身就以开引号收尾（`他说：“`）时没有「下一行」可去，
    // 硬推会让它单独成行，再被推回来，原地空转到 guard 耗尽并把这个字吞掉。
    // 同样，至少要给本行留一个字，否则整行被推空，下一轮又从同一处开始。
    if (remain.length > 0 && line.length > 1 && LINE_END_FORBIDDEN.has(line[line.length - 1])) {
      const take =
        line.length > 2 && LINE_END_FORBIDDEN.has(line[line.length - 2]) ? 2 : 1;
      remain = line.slice(-take).concat(remain);
      line = line.slice(0, line.length - take);
    }

    // 续行不留行首空白：断行正好断在空格上时，那个空格会跑到下一行行首，
    // 看上去像多缩了一格，而且它没有任何意义（行首的空格读不出来）
    while (remain.length > 0 && (remain[0] === ' ' || remain[0] === '　')) {
      remain.shift();
    }

    // 行首禁则：下一行开头的句读、闭引号拉回本行（最多两个）
    if (remain.length > 0 && LINE_START_FORBIDDEN.has(remain[0])) {
      const take = remain.length > 1 && LINE_START_FORBIDDEN.has(remain[1]) ? 2 : 1;
      line = line.concat(remain.slice(0, take));
      remain = remain.slice(take);
    }

    // 行尾空白不留（中文排版里行尾空格没意义，而且它是「排一次变一次」的根源：
    // 断行切在空格上时，行尾空格重排时会被 trim 掉，下一轮拼接就少一个空格）
    let text = line.join('').replace(/[ \t]+$/, '');
    // 为了不让词断开而少掉的格子，用全角空格补满，行宽还是 35 个字
    if (pushedWord && remain.length > 0) {
      const used = Array.from(text).length;
      if (used < width) {
        text += '　'.repeat(width - used);
      }
    }
    if (text !== '') {
      lines.push(text);
    }
    rest = remain;
  }

  return lines;
}

/**
 * 整段英文的断行（规则里的例外：整段式的英文不转全角）：
 * 半角字符一个占一列，所以按「列」来折行——一行 35 个字 = 70 列，
 * 优先在空格处断行，单词不拆开；单个词比一整行还长才硬断。
 */
export function segmentEnglishParagraph(
  paragraph: string,
  charsPerLine: number,
  indent: string = ''
): string[] {
  const maxCols = Math.max(5, charsPerLine) * 2;
  const chars = Array.from(paragraph);
  const lines: string[] = [];
  let pos = 0;
  let guard = 0;
  while (pos < chars.length && guard++ < 10000) {
    const prefix = lines.length === 0 ? indent : '';
    const budget = maxCols - displayWidth(prefix);
    let used = 0;
    let i = pos;
    while (i < chars.length) {
      const w = displayWidth(chars[i]);
      if (used + w > budget) {
        break;
      }
      used += w;
      i++;
    }
    if (i === pos) {
      i = pos + 1;
    }
    // 切口落在单词中间就退回空格处，整个词挪到下一行
    if (i < chars.length && !/\s/.test(chars[i]) && !/\s/.test(chars[i - 1])) {
      let j = i;
      while (j > pos && !/\s/.test(chars[j - 1])) {
        j--;
      }
      if (j > pos) {
        i = j;
      }
    }
    const text = (prefix + chars.slice(pos, i).join('')).replace(/[ \t]+$/, '');
    if (text.trim() !== '') {
      lines.push(text);
    }
    pos = i;
    while (pos < chars.length && /\s/.test(chars[pos])) {
      pos++;
    }
  }
  return lines.length > 0 ? lines : [''];
}

/** 显示宽度：半角算 1，全角算 2（与参考实现的 len() 一致） */
export function displayWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += /[\x00-\xff]/.test(ch) ? 1 : 2;
  }
  return width;
}

/** 居中：按「一行 totalWidth 个全角字」的宽度补全角空格（复刻 stringAlign 的 center） */
export function centerLine(line: string, charsPerLine: number): string {
  const width = displayWidth(line);
  const diff = 2 * charsPerLine - width;
  if (diff <= 0) {
    return line;
  }
  const pad = '　'.repeat(Math.floor(diff / 4)) + (width % 4 === 0 ? ' ' : '');
  return pad + line;
}

/** 居右：左侧补空白到整行宽（行尾不留空） */
export function rightLine(line: string, charsPerLine: number): string {
  const width = displayWidth(line);
  const diff = 2 * charsPerLine - width;
  if (diff <= 0) {
    return line;
  }
  const pad = '　'.repeat(Math.floor(diff / 2)) + (diff % 2 === 1 ? ' ' : '');
  return pad + line;
}
