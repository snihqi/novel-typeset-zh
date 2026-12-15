import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSegmented,
  formatParagraphs,
  restoreManuscript,
  splitBlocks,
  countBody,
  centerLine,
  rightLine,
  displayWidth,
  formatChapterTitle,
  isChapterTitle,
  isEndingMarker,
  normalizeChapterTitles,
  normalizeEndingMark,
  normalizeQuoteStyle,
  segmentParagraph,
  toFullWidthPunctuation,
  toHalfWidthAscii,
} from '../src/core/typeset';

describe('排版助手：清洗', () => {
  it('半角标点仅在中文字旁转全角，数字与英文不动', () => {
    assert.equal(toFullWidthPunctuation('他说,你好.'), '他说，你好。');
    assert.equal(toFullWidthPunctuation('价格是 1.5 万'), '价格是 1.5 万');
    assert.equal(toFullWidthPunctuation('Hello, world'), 'Hello, world');
  });

  it('清洗：空格、多余空行、半角标点、直角引号', () => {
    const out = formatParagraphs('　  第一段 , 内容  \n\n\n\n  第二段「引号」');
    // P站模式统一成直角引号（网文排版惯例）
    assert.equal(out, '　　第一段，内容\n\n　　第二段「引号」\n');
  });

  it('引号可双向统一', () => {
    assert.equal(normalizeQuoteStyle('他说“走吧”', 'corner'), '他说「走吧」');
    assert.equal(normalizeQuoteStyle('他说「走吧」', 'curly'), '他说“走吧”');
  });
});

describe('排版助手：章节与断行', () => {
  it('识别章节标题', () => {
    assert.equal(isChapterTitle('第12章 风起'), true);
    assert.equal(isChapterTitle('（12）风起'), true);
    assert.equal(isChapterTitle('普通一句话'), false);
  });

  it('章节标题规范化', () => {
    assert.equal(normalizeChapterTitles('正文 第001章 开始'), '第001章 开始');
    assert.equal(normalizeChapterTitles('（12）风起'), '第12章 风起');
  });

  it('章节编号的前导零原样保留，不替作者改编号', () => {
    assert.equal(normalizeChapterTitles('正文 第01章 开始'), '第01章 开始');
    assert.equal(normalizeChapterTitles('第０１章 开始'), '第01章 开始');
    assert.equal(formatParagraphs('第01章 开始\n　　正文。'), '　　第01章 开始\n\n　　正文。\n');
    assert.equal(restoreManuscript('第001章 开始\n　　正文。'), '　　第001章 开始\n　　正文。\n');
    // 论坛模式全角化后仍是 ０１，不会被吃掉零
    const out = formatSegmented('第01章 开始\n　　正文。', { includeHeader: false });
    assert.ok(out.split('\n')[0].includes('第０１章'), `论坛标题编号被改了：${out}`);
  });

  it('按字数断行且不把标点甩到下一行行首', () => {
    const para = '一'.repeat(30) + '。' + '二'.repeat(10);
    const lines = segmentParagraph(para, 20, '　　');
    assert.ok(lines.length >= 3);
    assert.ok(lines[0].startsWith('　　'));
    assert.notEqual(lines[1][0], '。');
    assert.equal(lines.join(''), '　　' + para);
  });

  it('与参考实现逐字一致（35 字含缩进）', () => {
    const para = '翌日清晨，阳光斜斜地照入洞中，树影在洞壁上轻轻地摇舞。身畔空荡无人，只有一丝淡淡的幽香，缭绕鼻息。';
    const lines = segmentParagraph(para, 35, '　　');
    assert.deepEqual(lines, [
      '　　翌日清晨，阳光斜斜地照入洞中，树影在洞壁上轻轻地摇舞。身畔空荡无人，',
      '只有一丝淡淡的幽香，缭绕鼻息。',
    ]);
  });

  it('断行不丢字、行首不落句读标点、行末不留开引号', () => {
    const paras = [
      '许宣大喜，扭头望去，却见她俏立于碧树红花之间，白衣飘飘，清丽如仙，正回眸凝视着自己。',
      '他说：「大呼小叫地做什么，想让人逮着么？」然后转身就走，走了很久很久，一直到看不见为止。',
      '，。！？连续标点开头也要能安全断行，后面还有很多很多字用来凑够两行以上的长度。',
    ];
    for (const para of paras) {
      const lines = segmentParagraph(para, 34, '');
      assert.equal(lines.join(''), para, '断行不得丢字');
      for (const line of lines.slice(1)) {
        assert.ok(!/[，、。：；？！）］〕】｝』」〉》…]/.test(line[0]), `行首出现句读：${line[0]}`);
      }
      for (const line of lines.slice(0, -1)) {
        assert.ok(!/[［〔【｛『「〈《]/.test(line.slice(-1)), `行末出现开引号：${line.slice(-2)}`);
      }
    }
  });

  it('emoji 这类代理对不会被切坏', () => {
    const para = '😀'.repeat(40);
    const lines = segmentParagraph(para, 10, '');
    assert.equal(lines.join(''), para, '断行不得丢字、不得改字');
    for (const line of lines) {
      assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(line), `出现孤立代理项：${line}`);
    }
  });

  it('空段落不会炸', () => {
    assert.deepEqual(segmentParagraph('', 35, '　　'), ['']);
  });

  it('居中函数按全角宽度补齐', () => {
    // 「第二章」显示宽度 6，按 35 字（70 列）居中 → 16 个全角空格
    assert.equal(centerLine('第二章', 35), '　'.repeat(16) + '第二章');
  });
});

describe('段落归一化：任何来路的文本都先还原成段落', () => {
  const para1 = '翌日清晨，阳光斜斜地照入洞中，树影在洞壁上轻轻地摇舞。身畔空荡无人，只有一丝淡淡的幽香，缭绕鼻息。';

  it('手打两格缩进的手稿：一行一段', () => {
    const blocks = splitBlocks(`　　${para1}\n　　第二段。`);
    assert.deepEqual(blocks.map((b) => b.kind), ['body', 'body']);
    assert.deepEqual(blocks.map((b) => b.text), [para1, '第二段。']);
  });

  it('硬折行的手稿：续行并回同一段', () => {
    const blocks = splitBlocks(`　　${para1.slice(0, 20)}\n${para1.slice(20)}\n　　第二段。`);
    assert.deepEqual(blocks.map((b) => b.text), [para1, '第二段。']);
  });

  it('段间空一行、段内不缩进：空行就是段落边界', () => {
    const blocks = splitBlocks(`${para1.slice(0, 20)}\n${para1.slice(20)}\n\n第二段。`);
    assert.deepEqual(blocks.map((b) => b.text), [para1, '第二段。']);
  });

  it('一行一段、没有缩进也没有空行：按句末标点分段', () => {
    const blocks = splitBlocks(`${para1}\n第二段。`);
    assert.deepEqual(blocks.map((b) => b.text), [para1, '第二段。']);
  });

  it('已排过版的稿子：居中标题、折行续行、分隔符都认得出', () => {
    const raw = [
      '　　　　　　　　　　　　第二章',
      '',
      '　　翌日清晨，阳光斜斜地照入洞中，树影在洞壁上轻轻地摇舞。身畔空荡无人，',
      '只有一丝淡淡的幽香，缭绕鼻息。',
      '',
      '＊＊＊　　＊＊＊　　＊＊＊',
      '',
      '　　苏里歌睫毛颤动。',
    ].join('\n');
    const blocks = splitBlocks(raw);
    assert.deepEqual(blocks.map((b) => b.kind), ['title', 'body', 'separator', 'body']);
    assert.equal(blocks[0].text, '第二章');
    assert.equal(blocks[1].text, para1);
  });

  it('标题下面的空行是留白，不能当成段落分隔', () => {
    const raw = '第01章\n\n“咚！”\n一声闷响。\n“谁要你管！”';
    const blocks = splitBlocks(raw);
    assert.deepEqual(blocks.map((b) => b.kind), ['title', 'body', 'body', 'body']);
    assert.equal(blocks[1].text, '“咚！”');
  });

  it('以日期开头但后面是正文的行，不能被当成题头删掉', () => {
    const raw = '2026/12/12 我发表于别处的一段话，不该被当成题头。';
    const blocks = splitBlocks(raw);
    assert.equal(blocks.length, 1);
    assert.equal(blocks[0].text, raw);
  });

  it('题头不属于正文，不会粘进第一段', () => {
    const raw = '作者：陆漫\n2026/12/10发表于：dsi\n是否首发：是\n是否AI辅助参与：否\n字数：12 字\n\n　　第一段。';
    assert.deepEqual(splitBlocks(raw).map((b) => b.text), ['第一段。']);
  });
});

describe('P站模式：缩进 + 空行 + 直角引号', () => {
  it('半角标点、弯引号、多余空行的手稿', () => {
    const out = formatParagraphs('他说,“走吧。”\n\n\n\n第二段，内容 。');
    assert.equal(out, '　　他说，「走吧。」\n\n　　第二段，内容。\n');
  });

  it('章节标题跟正文一样缩进两格；分隔符也缩进，但写法不改', () => {
    const out = formatParagraphs('第001章 风起\n　　第一段。\n※　※　※\n　　第二段。');
    const lines = out.trimEnd().split('\n');
    assert.equal(lines[0], '　　第001章 风起', '标题也要缩进，编号原样保留');
    assert.equal(lines[1], '');
    assert.equal(lines[2], '　　第一段。');
    assert.equal(lines[4], '　　※　※　※', '分隔符缩进两格，写法保持原样');
  });

  it('分隔符不转换：--- 就是 ---，★★★ 就是 ★★★', () => {
    for (const mark of ['---', '※　※　※', '★★★', '＊＊＊＊']) {
      const out = formatParagraphs(`　　第一段。\n${mark}\n　　第二段。`);
      assert.ok(out.split('\n').includes(`　　${mark}`), `${mark} 应缩进两格且原样保留`);
      assert.ok(!out.includes('＊＊＊　　＊＊＊　　＊＊＊'), `${mark} 不该被统一成论坛分隔符`);
    }
  });

  it('大分隔符（一长串 ＊）也原样保留、同样缩进两格', () => {
    const large = '＊'.repeat(35);
    const out = formatParagraphs(`　　第一段。\n${large}\n　　第二段。`);
    assert.ok(out.includes(`\n　　${large}\n`), '大分隔符只加缩进，一个字都不能改');
    assert.ok(!out.includes('＊　　＊'), '不能把小分隔符塞进来');
  });

  it('不折行：长段也保持一行', () => {
    const long = '一'.repeat(200) + '。';
    const out = formatParagraphs(long);
    assert.equal(out.trimEnd().split('\n').length, 1);
    assert.ok(out.startsWith('　　一'));
  });

  it('不加标头、不补收尾语（那是论坛模式的事）', () => {
    const out = formatParagraphs('　　第一段。', { author: 'A', site: 'S', ending: 'pending' });
    assert.equal(out, '　　第一段。\n');
  });

  it('已经是段落格式：再排一次不变（幂等）', () => {
    const once = formatParagraphs('　　第一段。\n\n　　第二段「引号」。');
    assert.equal(formatParagraphs(once), once);
  });
});

describe('普通模式：手稿（缩进 + 无空行 + 弯引号）', () => {
  it('论坛稿 → 普通稿：合并断行、补缩进、去空行、换弯引号', () => {
    // 35 字一行：这段话会折成两行，还原时必须并回一段
    const segmented = formatSegmented(
      '　　第一段，很长很长很长很长很长很长很长很长很长很长很长很长很长很长的一句话「引号」。\n　　第二段。',
      { includeHeader: false }
    );
    assert.ok(segmented.trimEnd().split('\n').length > 2, '这段话应当折行');
    const back = restoreManuscript(segmented);
    const lines = back.trimEnd().split('\n');
    assert.equal(lines.length, 2, '一段一行');
    assert.ok(lines[0].startsWith('　　'), '段首缩进两格');
    assert.ok(!back.includes('\n\n'), '段间不空行');
    assert.ok(back.includes('“引号”'), '引号统一成弯引号');
    assert.ok(lines[0].endsWith('“引号”。'));
  });

  it('章节标题也缩进两格，不再居中', () => {
    const out = restoreManuscript(formatSegmented('第二章\n　　第一段。', { includeHeader: false }));
    assert.equal(out, '　　第二章\n　　第一段。\n');
  });

  it('分隔符缩进两格、写法原样（不统一成论坛那一种）', () => {
    const large = '＊'.repeat(35);
    const out = restoreManuscript(`　　※　※　※\n　　第一段。\n${large}\n　　第二段。\n---`);
    assert.equal(
      out,
      `　　※　※　※\n　　第一段。\n　　${large}\n　　第二段。\n　　---\n`
    );
  });

  it('题头被丢掉，不混进正文', () => {
    const out = formatSegmented('第一段。\n第二段。', { author: 'A', site: 'S', date: '2026/12/11' });
    assert.equal(restoreManuscript(out), '　　第一段。\n　　第二段。\n');
  });

  it('手稿进来再还原一次：样子不变（幂等）', () => {
    const once = restoreManuscript('　　第一段。\n\n　　第二段。');
    assert.equal(restoreManuscript(once), once);
  });
});

describe('三种排版：任何格式的输入收敛到同一个结果', () => {
  const para = '翌日清晨，阳光斜斜地照入洞中，树影在洞壁上轻轻地摇舞。身畔空荡无人，只有一丝淡淡的幽香，缭绕鼻息。';
  const shapes: Array<[string, string]> = [
    ['手打缩进 + 硬折行', `　　${para.slice(0, 18)}\n${para.slice(18)}\n　　第二段「引号」。`],
    ['无缩进 + 段间空行', `${para}\n\n第二段“引号”。`],
    ['一行一段、无空行无缩进', `${para}\n第二段“引号”。`],
    ['半角标点乱稿', `${para.replace(/，/g, ',')}\n\n第二段"引号"。`],
  ];

  for (const [name, raw] of shapes) {
    it(`段落排版：${name}`, () => {
      assert.equal(formatParagraphs(raw), formatParagraphs(shapes[0][1]), name);
    });
    it(`还原：${name}`, () => {
      assert.equal(restoreManuscript(raw), restoreManuscript(shapes[0][1]), name);
    });
    it(`分段排版（35 字）：${name}`, () => {
      assert.equal(
        formatSegmented(raw, { includeHeader: false }),
        formatSegmented(shapes[0][1], { includeHeader: false }),
        name
      );
    });
  }

  it('已排过版的分段稿喂回分段排版，结果不变（幂等）', () => {
    const once = formatSegmented(shapes[0][1], { includeHeader: false });
    assert.equal(formatSegmented(once, { includeHeader: false }), once);
  });
});

describe('论坛模式（每行 35 字）', () => {
  it('章节标题居中、段首两格缩进、段间空一行、行宽不超过设定值', () => {
    const raw = '第二章\n' + '一'.repeat(70) + '。\n' + '二'.repeat(20) + '。';
    const out = formatSegmented(raw, { quoteStyle: 'corner', includeHeader: false });
    const lines = out.trimEnd().split('\n');
    assert.ok(lines[0].endsWith('第二章'), '章节标题居中');
    assert.ok(lines[1].trimEnd() === '', '标题后空一行');
    assert.ok(lines[2].startsWith('　　'), '段首应缩进两格');
    const body = lines.slice(2);
    const gapIndex = body.indexOf('');
    assert.ok(gapIndex > 0, '两段之间应有空行');
    for (const line of lines) {
      assert.ok(line.length <= 35, `超宽行 ${line.length}`);
    }
  });

  it('每行固定 35 字：不可配置，硬塞参数也改不动', () => {
    const para = '一'.repeat(400) + '。';
    const out = formatSegmented(para, { includeHeader: false });
    // 一行 35 个全角字 = 70 列（段首缩进那两个全角空格也算在里面）
    for (const line of out.trimEnd().split('\n')) {
      assert.ok(displayWidth(line) <= 70, `超宽行 ${displayWidth(line)} 列`);
    }
    // TypesetOptions 里已经删掉 charsPerLine，传了也不生效
    const forced = formatSegmented(para, { includeHeader: false, charsPerLine: 20 } as never);
    assert.equal(forced, out);
  });

  it('缩进与段间空行是固定规格，没有开关', () => {
    // 这两个也是模式的规格，不是选项：TypesetOptions 里根本没有对应字段
    const out = formatSegmented('第一段内容。\n第二段内容。', { includeHeader: false });
    assert.ok(out.includes('\n\n'), '必须有段间空行');
    assert.ok(out.startsWith('　　第一段内容。'), '必须有段首缩进');
  });

  it('场景分隔符统一并居中：--- ※　※　※ ★★★ 都归成同一行', () => {
    for (const mark of ['---', '※　※　※', '★★★', '＊＊＊＊']) {
      const out = formatSegmented(`第一段。\n${mark}\n第二段。`, { includeHeader: false });
      const sep = out
        .split('\n')
        .find((line) => line.includes('＊＊＊　　＊＊＊　　＊＊＊'));
      assert.ok(sep, `${mark} 应被统一成场景分隔符`);
      assert.ok(sep.startsWith('　'), `${mark} 的分隔符应居中`);
    }
  });

  it('大分隔符原样保留：不统一、不居中（论坛规则里它表示大分隔）', () => {
    const large = '＊'.repeat(35);
    const out = formatSegmented(`第一段。\n${large}\n第二段。`, { includeHeader: false });
    assert.ok(out.split('\n').includes(large), '大分隔符必须逐字原样出现');
  });

  it('结尾标记居中：（待续）／（全文完）', () => {
    const out = formatSegmented('第一段。\n（待续）', { includeHeader: false });
    const lines = out.trimEnd().split('\n');
    const last = lines[lines.length - 1];
    assert.ok(last.trim() === '（待续）', last);
    assert.ok(last.startsWith('　'), '应居中补全角空格');
    assert.equal(isEndingMarker('（全文完）'), true);
    assert.equal(isEndingMarker('(待续)'), true);
    assert.equal(isEndingMarker('全文完'), true);
    assert.equal(isEndingMarker('正文里提到待续两个字'), false);
  });

  it('结尾标记按钮：自动补在末尾并计入字数', () => {
    const raw = '第一段。';
    const none = formatSegmented(raw, { includeHeader: false });
    const pending = formatSegmented(raw, { includeHeader: false, ending: 'pending' });
    const complete = formatSegmented(raw, { includeHeader: false, ending: 'complete' });
    assert.ok(!none.includes('（待续）'));
    assert.ok(pending.trimEnd().endsWith('（待续）'), pending);
    assert.ok(complete.trimEnd().endsWith('【全文完】'), complete);
    // 末尾已手动写了（待续）时不重复
    const dup = formatSegmented('第一段。\n（待续）', { includeHeader: false, ending: 'pending' });
    assert.equal(dup.split('（待续）').length - 1, 1, '不应出现两个（待续）');
  });

  it('英文字母与数字转全角（论坛按每字两格对齐）', () => {
    const out = formatSegmented('　　他说 Hello 2026，ABCabc 结束。', { includeHeader: false });
    assert.ok(out.includes('Ｈｅｌｌｏ'), out);
    assert.ok(out.includes('２０２６'), out);
    assert.ok(out.includes('ＡＢＣａｂｃ'), out);
    // 反例：不该留下半角字母数字
    assert.ok(!/[A-Za-z0-9]/.test(out), `仍有半角字符：${out}`);
  });

  it('转全角后仍然幂等、字数不变', () => {
    const raw = '　　第12章 Hello 2026 年，ABC 测试。';
    const once = formatSegmented(raw, { includeHeader: false });
    assert.equal(formatSegmented(once, { includeHeader: false }), once, '全角结果再排不应变化');
    assert.equal(countBody(once).chars, countBody(raw).chars, '转全角不改字数');
  });

  it('P站模式与普通模式不转全角（读起来要正常）', () => {
    const raw = '　　他说 Hello 2026。';
    assert.ok(formatParagraphs(raw).includes('Hello 2026'));
    assert.ok(restoreManuscript(raw).includes('Hello 2026'));
  });

  it('分隔符规范化', () => {
    const out = formatSegmented('第一段。\n※　※　※\n第二段。', { includeHeader: false });
    assert.ok(out.includes('＊＊＊　　＊＊＊　　＊＊＊'), out);
  });

  it('章节标题：章数与章名之间按单双数补 1 或 2 个全角空格', () => {
    // 示例来自排版规范：一章二字、十四章二字，总字数单双不同，空格数跟着变
    const cases: [string, string][] = [
      ['第一章 风雨危现', '第一章　　风雨危现'], // 3+4=7 奇 → 空 2 格
      ['第十四章 忘情合欢', '第十四章　忘情合欢'], // 4+4=8 偶 → 空 1 格
      ['第二十一章 圣邪之欢', '第二十一章　　圣邪之欢'], // 5+4=9 奇 → 空 2 格
    ];
    for (const [input, expected] of cases) {
      const out = formatSegmented(input, { includeHeader: false });
      const line = out.split('\n').find((l) => l.trim() !== '')!;
      assert.equal(line.trim(), expected, `${input} → ${line}`);
      // 整行总字数（含居中留白之外的字）是单数才能左右对称
      assert.equal(Array.from(expected).length % 2, 1, `${expected} 总字数应为单数`);
    }
    assert.equal(formatChapterTitle('第1章 开始'), '第1章　　开始'); // 3+2=5 奇 → 2 格
    assert.equal(formatChapterTitle('第一章'), '第一章');
  });

  it('章末与下一章标题之间空两行，其余空一行', () => {
    const out = formatSegmented('第一章 起\n正文。\n第二章 承\n正文。', { includeHeader: false });
    const lines = out.trimEnd().split('\n');
    const secondTitle = lines.findIndex((l) => l.includes('第二章'));
    assert.equal(lines[secondTitle - 1], '', '上一章收尾后应空两行');
    assert.equal(lines[secondTitle - 2], '', '上一章收尾后应空两行');
    assert.ok(lines[secondTitle - 3].includes('正文。'), lines[secondTitle - 3]);
    // 标题与它下面的正文之间只空一行
    assert.equal(lines[secondTitle + 1], '');
    assert.ok(lines[secondTitle + 2].includes('正文。'));
  });

  it('大分隔符归成 35 个全角星号、顶格', () => {
    for (const raw of ['＊'.repeat(35), '*'.repeat(35), '＊'.repeat(25), '－'.repeat(22)]) {
      const out = formatSegmented(`第一段。\n${raw}\n第二段。`, { includeHeader: false });
      assert.ok(out.split('\n').includes('＊'.repeat(35)), `${raw} 应归成 35 个全角星号`);
      assert.ok(!out.includes('＊　　＊'), '不能变成场景分隔符');
    }
  });

  it('完结标记按规范用【】：【全文完】【完】【第一部完】，连载用（待续）', () => {
    assert.equal(normalizeEndingMark('（全文完）'), '【全文完】');
    assert.equal(normalizeEndingMark('全文完'), '【全文完】');
    assert.equal(normalizeEndingMark('(待续)'), '（待续）');
    assert.equal(normalizeEndingMark('第一部完'), '【第一部完】');
    assert.equal(normalizeEndingMark('完'), '【完】');
    for (const raw of ['【全文完】', '第一部完', '（待续）']) {
      const out = formatSegmented(`第一段。\n${raw}`, { includeHeader: false });
      const last = out.trimEnd().split('\n').pop()!;
      assert.equal(last.trim(), normalizeEndingMark(raw), raw);
      assert.ok(last.startsWith('　'), '结尾标记应居中');
    }
    // 与上文空一行
    const out2 = formatSegmented('第一段。\n【全文完】', { includeHeader: false });
    const ls = out2.trimEnd().split('\n');
    assert.equal(ls[ls.length - 2], '');
  });

  it('标点、空白也转全角（规范里的例子：(A B C, 123) → （Ａ　Ｂ　Ｃ，１２３））', () => {
    const out = formatSegmented('如：(A B C, 123) 所示。', { includeHeader: false });
    assert.ok(out.includes('（Ａ　Ｂ　Ｃ，１２３）'), out);
    // 半角空格不再残留
    const lines = out.trimEnd().split('\n');
    for (const line of lines) {
      assert.ok(!/ /.test(line), `行内残留半角空格：${line}`);
      assert.ok(displayWidth(line) <= 70, `超宽 ${displayWidth(line)}：${line}`);
    }
  });

  it('整段式的英文例外：不转全角，按列宽（≈70 列）折行', () => {
    const eng = 'The quick brown fox jumps over the lazy dog. It was a dark and stormy night, and nothing happened at all.';
    const out = formatSegmented(eng, { includeHeader: false });
    assert.ok(/[A-Za-z]/.test(out), '整段英文应保持半角');
    const lines = out.trimEnd().split('\n');
    assert.ok(lines.length >= 2, '应折成多行');
    for (const line of lines) {
      assert.ok(displayWidth(line) <= 70, `超宽 ${displayWidth(line)}：${line}`);
    }
    // 单词不被拆开
    for (const word of ['quick', 'stormy', 'nothing', 'happened']) {
      assert.ok(lines.some((l) => l.includes(word)), `${word} 被拆开了：${out}`);
    }
  });

  it('英文单词与数字不被断行切开，行宽仍补满 35 字', () => {
    const out = formatSegmented('汉'.repeat(30) + 'HelloWorld。', { includeHeader: false });
    const lines = out.trimEnd().split('\n');
    assert.ok(lines.some((l) => l.includes('ＨｅｌｌｏＷｏｒｌｄ')), `单词被切开了：${out}`);
    // 中间行被推走一个词后要用全角空格补满 35 字；末行（最后一段）不必补满
    for (const line of lines.slice(0, -1)) {
      assert.equal(Array.from(line).length, 35, `行宽应为 35：${line}`);
    }
    assert.ok(lines.slice(0, -1).some((l) => l.includes('　　')), `推走单词后应补全角空格：${out}`);
    assert.ok(lines[lines.length - 1].startsWith('ＨｅｌｌｏＷｏｒｌｄ'), `整词应在下一行开头：${out}`);
    // 数字同理
    const out2 = formatSegmented('汉'.repeat(30) + '1234567890。', { includeHeader: false });
    assert.ok(out2.includes('１２３４５６７８９０'), `数字被切开了：${out2}`);
  });

  it('统计正文的字数与行数', () => {
    assert.deepEqual(countBody('一二三\n四五'), { chars: 5, lines: 2 });
  });

  it('正文统计与题头字数同一口径（不含题头）', () => {
    const out = formatSegmented('第一段。\n第二段。', {
      author: 'A', site: 'S', date: '2026/12/11', includeHeader: true, ending: 'pending',
    });
    const tail = out.match(/字数：(\d[\d,]*) 字/);
    assert.ok(tail, out);
    const headerChars = Number(tail[1].replace(/,/g, ''));
    const { chars } = countBody(out);
    assert.equal(chars, headerChars, '界面统计应等于题头字数');
    // 题头不计入：整份输出（含题头）的字符数一定大于正文
    assert.ok(Array.from(out.replace(/[\s　]/g, '')).length > chars);
  });
});

describe('三种出口之间的往返', () => {
  const raw = [
    '第二章',
    '翌日清晨，阳光斜斜地照入洞中，树影在洞壁上轻轻地摇舞。身畔空荡无人，只有一丝淡淡的幽香，缭绕鼻息。',
    '许宣吃了一惊，翻身跳起，叫道：“白娘子！”奔出洞口，四下眺望。',
    '※　※　※',
    '苏里歌睫毛颤动，想要微笑，玉箸却倏然滑落脸颊，低声道：“我什么都不要，只要你平平安安地回来！”',
  ].join('\n');

  it('分段排版 → 还原 → 再分段：结果相同', () => {
    const once = formatSegmented(raw, { includeHeader: false });
    const twice = formatSegmented(restoreManuscript(once), { includeHeader: false });
    assert.equal(twice, once);
  });

  it('段落排版 → 还原 → 再段落：结果相同', () => {
    const once = formatParagraphs(raw);
    assert.equal(formatParagraphs(restoreManuscript(once)), once);
  });

  it('还原 → 段落排版 → 再还原：结果相同', () => {
    const once = restoreManuscript(raw);
    assert.equal(restoreManuscript(formatParagraphs(once)), once);
  });
});

describe('论坛稿转回普通 / P站：全角残留', () => {
  const mixed = [
    '第一章 风雨危现',
    '　　他叫 Hello，今年 2026 岁，用 (A B C, 123) 编号。',
    '　　第二段：英文单词 HelloWorld 和数字 1234567890 都不可切开，所以这段话特意写得很长很长很长很长很长。',
  ].join('\n');

  it('全角字母、数字、全角空格还原成半角，标点保持全角', () => {
    const forum = formatSegmented(mixed, { includeHeader: false });
    for (const out of [restoreManuscript(forum), formatParagraphs(forum)]) {
      assert.ok(!/[Ａ-Ｚａ-ｚ０-９]/.test(out), `残留全角字母数字：${out}`);
      assert.ok(!out.includes('　　Hello'), out);
      // 普通模式不留中英文之间的装饰空格；P站模式补回空格
      assert.ok(out.includes('他叫Hello，今年2026岁，用（A B C，123）编号。')
        || out.includes('他叫 Hello，今年 2026 岁，用（A B C，123）编号。'), out);
    }
    // 普通模式与论坛模式清掉手打的 CJK↔字母数字空格，P站模式保留并补齐
    const plain = restoreManuscript(forum);
    assert.ok(plain.includes('他叫Hello，今年2026岁，用（A B C，123）编号。'), plain);
    const par = formatParagraphs(forum);
    assert.ok(par.includes('他叫 Hello，今年 2026 岁，用（A B C，123）编号。'), par);
  });

  it('整段英文折行后、转回来单词不粘连', () => {
    const eng = '　　The quick brown fox jumps over the lazy dog. It was a dark and stormy night, and nothing happened at all.';
    const forum = formatSegmented(eng, { includeHeader: false });
    assert.ok(forum.includes('dark and\n'), `论坛里应在空格处折行：${forum}`);
    for (const out of [restoreManuscript(forum), formatParagraphs(forum)]) {
      assert.ok(out.includes('dark and stormy night'), `折行处丢了空格：${out}`);
      assert.ok(!/andstormy/.test(out), out);
    }
  });

  it('折行不会让续行以空格开头', () => {
    const forum = formatSegmented(mixed, { includeHeader: false });
    for (const line of forum.split('\n')) {
      // 居中的标题 / 分隔符 / 收尾语本来就用全角空格居中，只看正文行（满 35 字的那种）
      if (Array.from(line).length !== 35) {
        continue;
      }
      // 段首缩进正好两格；续行顶格——多出来的行首空格就是折行没清干净
      assert.ok(!/^　{3,}/.test(line), `正文行行首多了全角空格：${JSON.stringify(line)}`);
      if (line.startsWith('　')) {
        assert.ok(line.startsWith('　　') && line[2] !== '　' && line[2] !== ' ', `缩进异常：${JSON.stringify(line)}`);
      }
    }
  });

  it('纯中文稿：论坛 → 普通 / P站 → 论坛 结果一致', () => {
    const plain = [
      '第一章 风雨危现',
      '　　他走进屋子，看见桌上放着一封信，信封上没有署名，只有一枚暗红色的火漆印。他拆开信，信里只有一行字：明天午时，城西老槐树下见。',
      '---',
      '第二章 旧友重逢',
      '　　午时的城西静得出奇，老槐树的叶子一动不动。',
      '第一部完',
    ].join('\n');
    const forum = formatSegmented(plain, { includeHeader: false });
    assert.equal(formatSegmented(restoreManuscript(forum), { includeHeader: false }), forum);
    assert.equal(formatSegmented(formatParagraphs(forum), { includeHeader: false }), forum);
  });

  it('手稿里的全角字母数字，普通 / P站输出也还原成半角', () => {
    const out = restoreManuscript('　　他说：ＡＢＣ公司今年营收１２３４万。');
    assert.ok(out.includes('ABC公司今年营收1234万'), out);
    assert.equal(toHalfWidthAscii('Ｈｉ　２０２６，。'), 'Hi 2026，。');
  });
});

describe('标头（与参考实现一致）', () => {
  it('AI 参与时多一行参与比例，比例夹在 1-100', () => {
    const base = { author: 'A', site: 'S', date: '2026/12/10' };
    const yes = formatSegmented('正文。', { ...base, aiAssisted: true, aiRatio: 30 }).split('\n');
    assert.equal(yes[3], '是否AI辅助参与：是，参与比例：30%');
    assert.match(yes[4], /^字数：/, 'AI 声明只占一行');
    const over = formatSegmented('正文。', { ...base, aiAssisted: true, aiRatio: 999 }).split('\n');
    assert.equal(over[3], '是否AI辅助参与：是，参与比例：100%');
    const under = formatSegmented('正文。', { ...base, aiAssisted: true, aiRatio: 0 }).split('\n');
    assert.equal(under[3], '是否AI辅助参与：是，参与比例：1%');
    const nan = formatSegmented('正文。', { ...base, aiAssisted: true, aiRatio: Number.NaN }).split('\n');
    assert.equal(nan[3], '是否AI辅助参与：是，参与比例：100%');
  });

  it('作者 / 日期发表于 / 是否首发 / 是否AI辅助 / 字数，正文前留两个空行', () => {
    const out = formatSegmented('第三章\n正文内容。', {
      author: '陆漫',
      site: 'dsi',
      firstIssue: true,
      date: '2026/12/10',
    });
    const lines = out.split('\n');
    assert.equal(lines[0], '作者：陆漫');
    assert.equal(lines[1], '2026/12/10发表于：dsi');
    assert.equal(lines[2], '是否首发：是');
    assert.equal(lines[3], '是否AI辅助参与：否', '默认不参与');
    assert.match(lines[4], /^字数：\d[\d,]* 字$/);
    assert.equal(lines[5], '');
    assert.equal(lines[6], '');
    assert.ok(lines[7].endsWith('第三章'));
  });

  it('字数按正文非空白字符统计，且可关闭标头', () => {
    const out = formatSegmented('一二三', { date: '2026/12/10', includeHeader: true });
    assert.ok(out.includes('字数：3 字'), out);
    const noHeader = formatSegmented('一二三', { includeHeader: false });
    assert.ok(!noHeader.includes('作者：'), noHeader);
  });

  it('是否首发为否时输出「否」', () => {
    const out = formatSegmented('正文', { firstIssue: false, date: '2026/12/10' });
    assert.ok(out.includes('是否首发：否'));
  });
});

describe('P站模式：中文与英文、数字之间加空格', () => {
  // 去掉段首缩进，正文块之间用空行分隔，方便逐字比对
  const body = (input: string): string => formatParagraphs(input)
    .trimEnd()
    .split('\n\n')
    .map((block) => block.split('\n').map((l) => l.replace(/^　　/, '')).join('\n'))
    .join('\n\n');

  it('中文与英文、数字、百分号之间加一个半角空格', () => {
    assert.equal(
      body('他拿出iPhone 15，花了5000元买了个3D眼镜，续航提升15%。'),
      '他拿出 iPhone 15，花了 5000 元买了个 3D 眼镜，续航提升 15%。',
    );
    assert.equal(body('A股大涨，step1完成。'), 'A 股大涨，step1 完成。');
  });

  it('日期里的数字与年月日分开', () => {
    assert.equal(body('2026年12月15日那天我买了iPhone。'), '2026 年 12 月 15 日那天我买了 iPhone。');
  });

  it('数字与单位、字母与字母之间不拆：10Gbps / 5G / 3D / 15% / 233°', () => {
    assert.equal(
      body('网速10Gbps，用5G，拍了3D照片，温度233°，电量15%。'),
      '网速 10Gbps，用 5G，拍了 3D 照片，温度 233°，电量 15%。',
    );
    assert.equal(body('他说iPhone 15 pro很好用。'), '他说 iPhone 15 pro 很好用。');
  });

  it('全角标点、引号、括号旁边不加空格', () => {
    assert.equal(body('他喊「hello」然后说（iPhone）不错。'), '他喊「hello」然后说（iPhone）不错。');
    assert.equal(body('你好，world。'), '你好，world。');
    assert.equal(toFullWidthPunctuation('你好,世界!'), '你好，世界！');
  });

  it('章节编号不拆：第01章 还是 第01章', () => {
    assert.equal(body('第01章iPhone丢了\n第01章 风起\n第００１章 风起\n第二回 相遇'), [
      '第01章 iPhone 丢了',
      '第01章 风起',
      '第001章 风起',
      '第二回 相遇',
    ].join('\n\n'));
    assert.ok(restoreManuscript('第01章 风起\n正文。').includes('第01章 风起'));
    assert.ok(formatSegmented('第01章 风起\n正文。', { includeHeader: false }).includes('第０１章'));
  });

  it('已经有空格不重复加；后面再排一次不变（幂等）', () => {
    const raw = '他拿出iPhone 15，花了 5000 元。';
    assert.equal(body(raw), '他拿出 iPhone 15，花了 5000 元。');
    const once = formatParagraphs(raw);
    assert.equal(formatParagraphs(once), once);
  });

  it('普通模式不加这些空格，只在转回来时清掉 P站留下的空格', () => {
    const raw = '他拿出iPhone 15，花了5000元。';
    assert.equal(restoreManuscript(raw), '　　他拿出iPhone 15，花了5000元。\n');
    assert.equal(restoreManuscript('他叫 Hello，今年 2026 岁，用 iPhone。'), '　　他叫Hello，今年2026岁，用iPhone。\n');
    assert.equal(restoreManuscript('他说 10 Gbps 和 3D。'), '　　他说10 Gbps和3D。\n');
    // 英文内部、标点两侧的空格不受影响
    assert.equal(restoreManuscript('He said hello to her, then left.'), '　　He said hello to her, then left.\n');
  });

  it('论坛 / 普通 → P站 → 论坛 / 普通：不把空格带出去', () => {
    const raw = '第01章 风起\n他拿出iPhone 15，花了5000元买了个3D眼镜，续航提升15%。\n2026年12月15日，他喊「hello」走了。';
    const forum = formatSegmented(raw, { includeHeader: false });
    const par = formatParagraphs(raw);
    // 论坛 → P站 → 论坛：结果还是原来那份论坛稿
    assert.equal(formatSegmented(par, { includeHeader: false }), forum);
    assert.ok(!forum.includes('iPhone 15'), '论坛模式全角化后不会带出半角空格');
    // 普通 → P站 → 普通：和没经过 P站一样
    assert.equal(restoreManuscript(par), restoreManuscript(raw));
    assert.equal(formatParagraphs(restoreManuscript(par)), par);
    // 论坛 → P站 → 普通：和论坛 → 普通一样，不多出空格
    assert.equal(restoreManuscript(formatParagraphs(forum)), restoreManuscript(forum));
    // 已经是 P站稿：再排一次不变
    assert.equal(formatParagraphs(par), par);
  });
});


describe('论坛模式：手动对齐（居中 / 靠右 / 靠左）', () => {
  const alignOf = (raw: string, marks: Record<number, 'auto' | 'left' | 'center' | 'right'>) =>
    formatSegmented(raw, {
      includeHeader: false,
      lineAlignments: raw.split('\n').map((_, i) => marks[i] ?? 'auto'),
    });
  const lineWith = (out: string, needle: string): string => {
    const line = out.split('\n').find((item) => item.includes(needle));
    assert.ok(line !== undefined, `找不到含「${needle}」的行：${out}`);
    return line;
  };

  it('不规则标题手动居中：序章、一、雨夜、5月20日、楔子', () => {
    const raw = [
      '序章',
      '　　他走进屋子。',
      '一、雨夜',
      '　　正文。',
      '5月20日',
      '　　正文二。',
      '楔子',
      '　　正文三。',
    ].join('\n');
    const out = alignOf(raw, { 0: 'center', 2: 'center', 4: 'center', 6: 'center' });
    assert.equal(lineWith(out, '序章'), centerLine('序章', 35));
    assert.equal(lineWith(out, '一、雨夜'), centerLine('一、雨夜', 35));
    assert.equal(lineWith(out, '５月２０日'), centerLine('５月２０日', 35));
    assert.equal(lineWith(out, '楔子'), centerLine('楔子', 35));
    // 居中的行单独成块，不会把下一段并进来
    assert.ok(out.includes('\n　　他走进屋子。\n'), out);
    assert.ok(out.includes('\n　　正文。\n'), out);
  });

  it('署名、日期靠右：左补空白到 35 字行尾', () => {
    const out = alignOf('　　正文。\n2026年12月15日', { 1: 'right' });
    assert.equal(lineWith(out, '２０２６年'), rightLine('２０２６年１２月１５日', 35));
    assert.ok(out.split('\n').includes('　　正文。'), '上一段不受影响');
  });

  it('已识别的章节标题手动靠左：取消居中，当正文行缩进两格', () => {
    const out = alignOf('第01章 风起\n　　正文。', { 0: 'left' });
    assert.equal(lineWith(out, '第０１章'), '　　第０１章　风起');
  });

  it('已识别的章节标题手动靠右：写法照旧，只换位置', () => {
    const out = alignOf('第01章 风起\n　　正文。', { 0: 'right' });
    assert.equal(lineWith(out, '第０１章'), rightLine('第０１章　风起', 35));
  });

  it('对齐标记按原稿行号对应：题头行不影响行号', () => {
    const raw = [
      '作者：某某',
      '2026/12/10发表于：某站',
      '是否首发：是',
      '是否AI辅助参与：否',
      '字数：12 字',
      '',
      '序章',
      '　　正文。',
    ].join('\n');
    const out = alignOf(raw, { 6: 'center' });
    assert.equal(lineWith(out, '序章'), centerLine('序章', 35));
    const wrong = alignOf(raw, { 5: 'center' });
    assert.equal(lineWith(wrong, '序章'), '　　序章', '标在空行上不生效');
  });

  it('正文段落里某一行标居中会单独成行，不被并进上一段', () => {
    const out = alignOf('　　第一段。\n这一行想居中\n　　第二段。', { 1: 'center' });
    assert.equal(lineWith(out, '这一行想居中'), centerLine('这一行想居中', 35));
    const lines = out.trimEnd().split('\n').filter((line) => line !== '');
    assert.deepEqual(lines, ['　　第一段。', centerLine('这一行想居中', 35), '　　第二段。']);
  });

  it('居中的正文行也按论坛规则全角化，长行折行后逐行居中', () => {
    const long = '一'.repeat(40) + '。';
    const out = alignOf(long, { 0: 'center' });
    const lines = out.trimEnd().split('\n');
    assert.equal(lines.length, 2);
    for (const line of lines) {
      assert.ok(displayWidth(line) <= 70, `每行不超过 35 全角字：${line}`);
      assert.ok(displayWidth(line) === 70 || line.startsWith('　'), `折满的一行或居中左补空格：${line}`);
    }
    assert.equal(lines.join('').replace(/[　 ]/g, ''), long, '折行不丢字');
  });

  it('P站模式与普通模式忽略手动对齐', () => {
    const raw = '序章\n　　正文。\n2026年12月15日';
    const marks = ['center', 'auto', 'right'] as const;
    assert.equal(formatParagraphs(raw, { lineAlignments: marks }), formatParagraphs(raw));
    assert.equal(restoreManuscript(raw, { lineAlignments: marks }), restoreManuscript(raw));
  });
});
