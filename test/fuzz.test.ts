import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  displayWidth,
  formatParagraphs,
  formatSegmented,
  restoreManuscript,
} from '../src/core/typeset';

/**
 * 随机脏稿压力测试（固定种子，可复现）
 *
 * 抓的是「单测覆盖不到的组合」：CRLF、连续空行、大分隔符、emoji、中英混排、
 * 半角标点、题头行、章节标题各种写法混在一起时，排版引擎会不会崩、会不会漂。
 */

/** 固定种子的 LCG：测试必须每次跑出一模一样的序列 */
function makeRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

const FRAGMENTS = [
  '　　第一段，他说：“走吧。”',
  '第二段没缩进 , 半角标点 !',
  '',
  '',
  '第001章 风起',
  '（12）标题写法',
  '※　※　※',
  '---',
  '★★★',
  '＊'.repeat(35),
  '（待续）',
  '全文完',
  '　　他说「引号」和"直引号"。',
  "writer's block 与 don't 这类英文撇号",
  `　　一${'长'.repeat(60)}。`,
  'emoji 测试 😀😀😀 混在中文里。',
  '，。！？连续标点开头的行，后面还要有足够多的字来凑行宽试试',
  '　　作者：某人',
  '2026/12/12发表于：某站',
  '字数：999 字',
];

const SEPARATORS = ['\n', '\n\n', '\r\n'];

describe('随机脏稿：不崩、不漂、不超宽', () => {
  const random = makeRandom(20261214);
  const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)];

  const cases: string[] = [];
  for (let i = 0; i < 60; i++) {
    const count = 1 + Math.floor(random() * 10);
    cases.push(
      Array.from({ length: count }, () => pick(FRAGMENTS)).join(pick(SEPARATORS))
    );
  }

  it('论坛模式：行宽不超（含行首禁则拉回的最多两字余量）', () => {
    for (const raw of cases) {
      const out = formatSegmented(raw, { includeHeader: false });
      for (const line of out.trimEnd().split('\n')) {
        assert.ok(displayWidth(line) <= 74, `超宽 ${displayWidth(line)} 列：${line.slice(0, 20)}`);
      }
    }
  });

  it('三种出口各排两遍就稳定（收敛，不再漂）', () => {
    for (const raw of cases) {
      const seg = formatSegmented(raw, { includeHeader: false });
      const seg2 = formatSegmented(seg, { includeHeader: false });
      assert.equal(formatSegmented(seg2, { includeHeader: false }), seg2, '论坛模式不收敛');

      const par = formatParagraphs(raw);
      const par2 = formatParagraphs(par);
      assert.equal(formatParagraphs(par2), par2, 'P站模式不收敛');

      const res = restoreManuscript(raw);
      const res2 = restoreManuscript(res);
      assert.equal(restoreManuscript(res2), res2, '普通模式不收敛');
    }
  });

  it('论坛 ↔ 普通 往返不漂（第二圈起稳定）', () => {
    for (const raw of cases) {
      const seg = formatSegmented(raw, { includeHeader: false });
      const back = formatSegmented(restoreManuscript(seg), { includeHeader: false });
      const back2 = formatSegmented(restoreManuscript(back), { includeHeader: false });
      assert.equal(back2, back, '往返后仍在变');
    }
  });

  it('不切坏 emoji、不丢大分隔符', () => {
    for (const raw of cases) {
      for (const out of [
        formatSegmented(raw, { includeHeader: false }),
        formatParagraphs(raw),
        restoreManuscript(raw),
      ]) {
        assert.ok(
          !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(out),
          '输出里出现了孤立代理项（emoji 被切断）'
        );
      }
      if (raw.includes('＊'.repeat(35))) {
        assert.ok(
          formatSegmented(raw, { includeHeader: false }).includes('＊'.repeat(35)),
          '大分隔符被改写了'
        );
      }
    }
  });
});
