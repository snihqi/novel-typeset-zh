import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatParagraphs, formatSegmented, restoreManuscript } from '../src/core/typeset';

const noHeader = { includeHeader: false };
const count = (s: string): number => Array.from(s.replace(/[\s　]/g, '')).length;

describe('0.8.6 回归：断行不丢字', () => {
  it('段落以开引号收尾：引号不能被吞，也不能原地空转', () => {
    const out = formatSegmented('　　他说：“', noHeader);
    assert.ok(out.includes('「'), `引号丢了：${JSON.stringify(out)}`);
    assert.equal(out, '　　他说：「\n');
  });

  it('段落以开括号收尾，且长到要折行', () => {
    const text = '　　' + '你'.repeat(40) + '（';
    const out = formatSegmented(text, noHeader);
    assert.equal(count(out), 41);
    assert.equal(formatSegmented(out, noHeader), out);
  });

  it('只有一个开引号的段落', () => {
    const out = formatSegmented('　　“', noHeader);
    assert.equal(count(out), 1);
    assert.equal(formatSegmented(out, noHeader), out);
  });

  it('行末开引号仍然推到下一行（有后文时）', () => {
    const text = '　　' + '你'.repeat(32) + '“他来了。”';
    const lines = formatSegmented(text, noHeader).trimEnd().split('\n');
    assert.equal(lines.length, 2);
    assert.ok(lines[1].startsWith('「他来了'));
  });
});

describe('0.8.6 回归：论坛标题全角化', () => {
  it('标题里的英文单词之间的空格转成全角空格', () => {
    const out = formatSegmented('第1章 Hello World\n　　正文。', noHeader);
    const title = out.split('\n')[0];
    assert.ok(!/[ -~]/.test(title), `标题里还有半角字符：${JSON.stringify(title)}`);
    assert.ok(title.includes('第１章　Ｈｅｌｌｏ　Ｗｏｒｌｄ'));
  });

  it('标题里的半角标点转成全角', () => {
    const out = formatSegmented('第1章 你好,world!\n　　正文。', noHeader);
    assert.ok(out.split('\n')[0].includes('你好，ｗｏｒｌｄ！'));
  });
});

describe('0.8.6 回归：不换行空格与零宽字符', () => {
  it('汉字间的 NBSP 当普通空格清掉，论坛稿里不残留半角空白', () => {
    const out = formatSegmented('　　你好 吗，好。', noHeader);
    assert.equal(out, '　　你好吗，好。\n');
    assert.equal(restoreManuscript('　　你好 吗', noHeader), '　　你好吗\n');
  });

  it('开头的 BOM 不影响章节标题识别', () => {
    const out = restoreManuscript('﻿第001章 开始\n正文。');
    assert.equal(out, '　　第001章 开始\n　　正文。\n');
  });

  it('零宽空格直接删掉', () => {
    assert.equal(restoreManuscript('你​好。'), '　　你好。\n');
  });
});

describe('0.8.6 回归：引号内侧的空格', () => {
  const cases = ['　　“ 你好 ”他说', '　　他说：“ 你好 ”', '　　（ 你好 ）', '　　“ 」'];
  for (const text of cases) {
    it(`P站与普通模式幂等：${JSON.stringify(text)}`, () => {
      const p = formatParagraphs(text);
      const r = restoreManuscript(text);
      assert.equal(formatParagraphs(p), p);
      assert.equal(restoreManuscript(r), r);
    });
  }

  it('引号里侧空格被清掉', () => {
    assert.equal(restoreManuscript('　　“ 你好 ”他说'), '　　“你好”他说\n');
  });
});

describe('0.8.6 回归：固定种子随机稿（不含空格），三种模式幂等、纯中文往返一致', () => {
  let seed = 20261215;
  const rnd = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const atoms = ['你', '好', '他', '说', '，', '。', '！', '“', '”', '「', '」', '（', '）', '…', '、', '😀'];

  it('1500 篇', () => {
    for (let n = 0; n < 1500; n++) {
      const paras: string[] = [];
      const np = 1 + Math.floor(rnd() * 4);
      for (let p = 0; p < np; p++) {
        let s = '';
        const len = Math.floor(rnd() * 90);
        for (let i = 0; i < len; i++) s += atoms[Math.floor(rnd() * atoms.length)];
        paras.push('　　' + s);
      }
      const raw = paras.join(rnd() < 0.5 ? '\n' : '\n\n');
      const seg = formatSegmented(raw, noHeader);
      const par = formatParagraphs(raw);
      const res = restoreManuscript(raw);
      const ctx = JSON.stringify(raw);
      assert.equal(formatSegmented(seg, noHeader), seg, `论坛不幂等：${ctx}`);
      assert.equal(formatParagraphs(par), par, `P站不幂等：${ctx}`);
      assert.equal(restoreManuscript(res), res, `普通不幂等：${ctx}`);
      assert.equal(formatSegmented(restoreManuscript(seg), noHeader), seg, `论坛→普通→论坛：${ctx}`);
      assert.equal(formatSegmented(formatParagraphs(seg), noHeader), seg, `论坛→P站→论坛：${ctx}`);
      // 不丢字：排版只允许调整空白，字数不变（引号转换一对一）
      assert.equal(count(seg), count(res), `丢字：${ctx}`);
    }
  });
});

describe('0.8.6 复核：英文语境里的空格不能被吃掉', () => {
  const english = [
    '　　the dogs’ bone is here.',
    '　　Wait … what?',
    '　　He said “ hello ” quietly.',
    '　　He said, “hello, world.”',
    '　　“Hello world” she said.',
  ];
  for (const text of english) {
    it(`普通与 P站都保留空格且幂等：${JSON.stringify(text)}`, () => {
      const r = restoreManuscript(text);
      const p = formatParagraphs(text);
      assert.equal(restoreManuscript(r), r);
      assert.equal(formatParagraphs(p), p);
      assert.ok(
        !/(dogs’bone|dogs』bone|said‘hello|said『hello|Wait…what|”she|」she|”quietly)/.test(r + p),
        `英文空格被吃了：${JSON.stringify({ r, p })}`
      );
    });
  }

  it('英文所有格、省略号、引号两侧的空格原样保留', () => {
    assert.equal(restoreManuscript('　　the dogs’ bone is here.'), '　　the dogs’ bone is here.\n');
    assert.equal(restoreManuscript('　　Wait … what?'), '　　Wait … what?\n');
    assert.equal(restoreManuscript('　　He said ‘ hello ’ and left.'), '　　He said ‘ hello ’ and left.\n');
    assert.equal(restoreManuscript('　　“Hello world” she said.'), '　　“Hello world” she said.\n');
  });

  it('中文一侧的引号/括号内侧空格照样清掉', () => {
    assert.equal(restoreManuscript('　　“ 你好 ”他说'), '　　“你好”他说\n');
    assert.equal(restoreManuscript('　　（ 你好 ）'), '　　（你好）\n');
    assert.equal(restoreManuscript('　　他笑了…… “ 真的吗？ ”'), '　　他笑了……“真的吗？”\n');
    assert.equal(formatParagraphs('　　他笑了…… “ 真的吗？ ”'), '　　他笑了……「真的吗？」\n');
  });
});

describe('0.8.6 复核：组合 emoji 的 ZWJ 不能被当成零宽垃圾删掉', () => {
  it('👨‍👩‍👧 排完还是同一个字形', () => {
    const family = ['👨', '👩', '👧'].join('\u200d');
    for (const out of [
      restoreManuscript(`　　${family} 一家人。`),
      formatParagraphs(`　　${family} 一家人。`),
      formatSegmented(`　　${family} 一家人。`, noHeader),
    ]) {
      assert.ok(out.includes(family), `ZWJ 被删了：${JSON.stringify(out)}`);
      assert.ok(!out.includes('👨👩👧'), `emoji 被拆开了：${JSON.stringify(out)}`);
    }
  });
});
