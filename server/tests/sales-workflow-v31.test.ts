import test from 'node:test';
import assert from 'node:assert/strict';
import { isPredominantlyChinese, splitTextIntoParagraphs } from '../src/services/agent/translation.service';
import { renderEditorialSpecHtml } from '../src/services/attachment-spec-book.service';
import { computeCustomerUnitPrice } from '../src/services/supplier-pricing.service';

test('translation splitter preserves paragraphs and detects Chinese text', () => {
  assert.equal(isPredominantlyChinese('你好，这是中文邮件正文'), true);
  assert.equal(isPredominantlyChinese('Could you quote 680 units of linen pouches?'), false);

  const longEmail = [
    'Hi Team,',
    'Could you quote 680 units of Fern linen pouches for our autumn collection?',
    'The fabric we require is 70% linen / 30% cotton; please use sage green. Finished size is 19 x 27 cm.',
  ].join('\n\n');
  const paras = splitTextIntoParagraphs(longEmail);
  assert.equal(paras.length, 3);
  assert.equal(paras[0], 'Hi Team,');
  assert.match(paras[2], /19 x 27 cm/);
});

test('editorial spec book renderer produces Nadia-style bilingual HTML with strict XSS escaping', () => {
  const html = renderEditorialSpecHtml(
    {
      eyebrow: 'FICTIONAL BRAND · PACKAGING DETAIL',
      titleZh: '示例客户 包装设计明细 · 中英对照',
      titleEn: 'Packaging Design Detail',
      subtitle: '共 2 页｜左英文原文、右中文译文，逐条对齐',
      sections: [
        {
          page: 1,
          pageLabel: '第 1 页 / Page 1 · BOX 01A',
          sectionEn: 'Rigid Magnetic Gift Box: BOX 01A',
          sectionZh: '大号磁吸硬礼盒：BOX 01A',
          imageNoteZh: '点击左侧图片可放大核对结构尺寸。',
          rows: [
            {
              kind: 'kv',
              keyEn: 'Size',
              valEn: '40cm (L) x 28cm (W) x 10cm (H) <script>alert(1)</script>',
              keyZh: '尺寸',
              valZh: '40cm（长）× 28cm（宽）× 10cm（高）',
            },
          ],
        },
      ],
    },
    [
      {
        page: 1,
        width: 800,
        height: 600,
        dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==',
        fileName: 'brief.pdf',
      },
    ],
  );

  assert.match(html, /双语对照/);
  assert.match(html, /原页对照/);
  assert.match(html, /setFs\(-1\)/);
  assert.match(html, /zoomImg\(this\)/);
  assert.match(html, /Rigid Magnetic Gift Box: BOX 01A/);
  assert.match(html, /大号磁吸硬礼盒：BOX 01A/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
});

test('supplier pricing dual-mode calculator computes cost markup and gross margin accurately', () => {
  const markup = computeCustomerUnitPrice({
    costUnitPrice: 10,
    sourceCurrency: 'CNY',
    targetCurrency: 'USD',
    exchangeRate: 7.2,
    mode: 'markup',
    percent: 30,
    rounding: 'cent',
  });
  // 10 / 7.2 = 1.3889; * 1.30 = 1.8056 -> 1.81
  assert.equal(markup.customerUnitPrice, 1.81);
  assert.ok(markup.actualMarginPct >= 23 && markup.actualMarginPct <= 24);

  const margin = computeCustomerUnitPrice({
    costUnitPrice: 10,
    sourceCurrency: 'CNY',
    targetCurrency: 'USD',
    exchangeRate: 7.2,
    mode: 'margin',
    percent: 30,
    rounding: 'cent',
  });
  // 10 / 7.2 / 0.70 = 1.9841 -> 1.98
  assert.equal(margin.customerUnitPrice, 1.98);
  assert.ok(margin.actualMarginPct >= 29.5 && margin.actualMarginPct <= 30.5);

  const rounded05 = computeCustomerUnitPrice({
    costUnitPrice: 10,
    sourceCurrency: 'CNY',
    targetCurrency: 'CNY',
    exchangeRate: 1,
    mode: 'markup',
    percent: 23,
    rounding: '0.05',
  });
  assert.equal(rounded05.customerUnitPrice, 12.3);

  // Guard against division by zero on extreme margin inputs
  const extremeMargin = computeCustomerUnitPrice({
    costUnitPrice: 10,
    sourceCurrency: 'USD',
    targetCurrency: 'USD',
    exchangeRate: 1,
    mode: 'margin',
    percent: 120,
    rounding: 'cent',
  });
  assert.ok(Number.isFinite(extremeMargin.customerUnitPrice) && extremeMargin.customerUnitPrice > 0);
});
