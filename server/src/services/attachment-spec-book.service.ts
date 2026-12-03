import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Types } from 'mongoose';
import { AttachmentSpecDoc, type AttachmentSpecDocDocument } from '../models/AttachmentSpecDoc';
import type { AuthUser } from '../types/express';
import { requireProjectId } from '../utils/access';
import { ApiError } from '../utils/ApiError';
import { agentMailOrThrow } from './agent/mail-access';
import { resolveAgentProvider } from './agent/ai-settings.service';
import { translateLetter } from './agent/translation.service';
import { parserConfig, runParser } from './knowledge/parser-process';
import { getObject } from './storage.service';

const READABLE_EXTS = new Set(['pdf', 'png', 'jpg', 'jpeg', 'webp', 'docx', 'xlsx', 'txt', 'csv']);
const RENDERABLE_EXTS = new Set(['pdf', 'png', 'jpg', 'jpeg', 'webp']);
const TEMPLATE_VERSION = 'nadia-editorial-v1';

interface RenderedPageImage {
  page: number;
  width: number;
  height: number;
  dataUrl: string;
  fileName: string;
}

export interface SpecBookRow {
  kind: 'kv' | 'note' | 'quote' | 'table';
  keyEn?: string;
  valEn?: string;
  keyZh?: string;
  valZh?: string;
  headersEn?: string[];
  headersZh?: string[];
  rowsEn?: string[][];
  rowsZh?: string[][];
}

export interface SpecBookSection {
  page?: number;
  pageLabel: string;
  sectionEn?: string;
  sectionZh?: string;
  rows: SpecBookRow[];
  imageNoteZh?: string;
}

export interface SpecBookStructured {
  eyebrow: string;
  titleZh: string;
  titleEn: string;
  subtitle: string;
  sections: SpecBookSection[];
}

export interface AttachmentSpecBookDto {
  id: string;
  mailId: string;
  attachmentIds: string[];
  attachmentNames: string[];
  eyebrow: string;
  titleZh: string;
  titleEn: string;
  subtitle: string;
  pageCount: number;
  updatedAt: string;
  html?: string;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] ?? ch
  ));
}

function isSafeJpegDataUrl(url: string): boolean {
  return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url);
}

function toDto(doc: AttachmentSpecDocDocument, includeHtml = false): AttachmentSpecBookDto {
  return {
    id: String(doc._id),
    mailId: String(doc.mailId),
    attachmentIds: doc.attachmentIds,
    attachmentNames: doc.attachmentNames,
    eyebrow: doc.eyebrow,
    titleZh: doc.titleZh,
    titleEn: doc.titleEn,
    subtitle: doc.subtitle,
    pageCount: doc.pageCount,
    updatedAt: doc.updatedAt.toISOString(),
    ...(includeHtml ? { html: doc.html } : {}),
  };
}

function resolveRenderScript(): string {
  const candidates = [
    path.resolve(__dirname, '../../parsers/render_pages.py'),
    path.resolve(process.cwd(), 'parsers/render_pages.py'),
    path.resolve(process.cwd(), 'server/parsers/render_pages.py'),
  ];
  for (const c of candidates) {
    return c;
  }
  return candidates[0];
}

async function renderPageImages(buffer: Buffer, ext: string, fileName: string): Promise<RenderedPageImage[]> {
  const pythonBin = process.env.KNOWLEDGE_PYTHON;
  if (!RENDERABLE_EXTS.has(ext) || !pythonBin) return [];
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gcrm-spec-render-'));
  const tmpFile = path.join(tmpDir, `source.${ext}`);
  try {
    await fs.writeFile(tmpFile, buffer);
    const script = resolveRenderScript();
    const stdout = await new Promise<string>((resolve) => {
      execFile(
        pythonBin,
        ['-I', script, '--input', tmpFile, '--ext', ext, '--max-pages', '16', '--max-width', '1040', '--quality', '75'],
        { windowsHide: true, timeout: 45_000, maxBuffer: 48 * 1024 * 1024 },
        (err, out) => {
          if (err && !out) {
            resolve('');
            return;
          }
          resolve(out || '');
        },
      );
    });
    if (!stdout.trim()) return [];
    const parsed = JSON.parse(stdout.trim()) as {
      ok?: boolean;
      pages?: { page: number; width: number; height: number; dataUrl: string }[];
    };
    if (!parsed.ok || !Array.isArray(parsed.pages)) return [];
    return parsed.pages
      .filter((p) => p && typeof p.dataUrl === 'string' && isSafeJpegDataUrl(p.dataUrl))
      .map((p) => ({
        page: Number(p.page) || 1,
        width: Number(p.width) || 0,
        height: Number(p.height) || 0,
        dataUrl: p.dataUrl,
        fileName,
      }));
  } catch {
    return [];
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

const SPEC_BOOK_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['eyebrow', 'titleZh', 'titleEn', 'subtitle', 'sections'],
  properties: {
    eyebrow: { type: 'string' },
    titleZh: { type: 'string' },
    titleEn: { type: 'string' },
    subtitle: { type: 'string' },
    sections: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['page', 'pageLabel', 'sectionEn', 'sectionZh', 'rows', 'imageNoteZh'],
        properties: {
          page: { type: 'number' },
          pageLabel: { type: 'string' },
          sectionEn: { type: 'string' },
          sectionZh: { type: 'string' },
          imageNoteZh: { type: 'string' },
          rows: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['kind', 'keyEn', 'valEn', 'keyZh', 'valZh'],
              properties: {
                kind: { type: 'string', enum: ['kv', 'note', 'quote'] },
                keyEn: { type: 'string' },
                valEn: { type: 'string' },
                keyZh: { type: 'string' },
                valZh: { type: 'string' },
              },
            },
          },
        },
      },
    },
  },
} as const;

function parseJsonLoose<T>(raw: string): T | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const s = cleaned.indexOf('{');
  const e = cleaned.lastIndexOf('}');
  if (s < 0 || e <= s) return null;
  try {
    return JSON.parse(cleaned.slice(s, e + 1)) as T;
  } catch {
    return null;
  }
}

async function structureWithAi(params: {
  mailSubject: string;
  senderLabel: string;
  fileSummaries: { fileName: string; page: number; text: string }[];
  totalPages: number;
}): Promise<SpecBookStructured | null> {
  const provider = await resolveAgentProvider();
  if (!provider.isAvailable() || provider.name === 'mock') return null;

  const combinedInput = params.fileSummaries
    .map((item) => `=== FILE: ${item.fileName} | PAGE ${item.page} ===\n${item.text}`)
    .join('\n\n')
    .slice(0, 28000);

  const instructions = [
    '你是资深外贸包装/产品工程规格整理专家。你需要把客户邮件附件（包装设计稿、Tech Pack、规格表、BOM、打样说明等）整理成极高可读性的「中英逐条对照规格明细」JSON，方便业务员审阅及直接发给国内供应商核价打样。',
    '整理规范：',
    '1. 按页码/款式分段（sections），每个款型或产品单独成段，如 "Rigid Magnetic Gift Box: BOX 01A" / "大号磁吸硬礼盒：BOX 01A"。',
    '2. 每段内的参数尽量拆成清晰的键值对（kind="kv"）：例如 Size/尺寸、Style/款式、Material/材质、Printing/Detailing/印刷与工艺、Colour/颜色、Quantity/数量、Insert/内托、Packaging/包装方式、Accessories/配件等；补充说明或段落用 kind="note"，设计理念/引用原话用 kind="quote"。',
    '3. 严禁遗漏原文中的任何数字、尺寸（cm/mm/inch）、克重（GSM）、Pantone 色号、工艺（烫金/UV/压纹/哑膜/磁吸/丝带等）、数量、测试/环保要求。',
    '4. 中文译文使用地道外贸与国内包装工厂术语（如 1200 GSM greyboard -> 1200g 灰板、matte-laminated -> 覆哑膜、debossed logo -> 压凹 Logo、MOQ -> 起订量），不要机器直译腔。',
    '5. imageNoteZh 写 1-2 句该页附图的中文看图提示（无图可留空字符串）。',
    '6. 严格按 JSON Schema 返回，不要输出 Markdown 代码块以外的文字。',
  ].join('\n');

  try {
    const turn = await provider.createTurn({
      instructions,
      input: [{
        role: 'user',
        content: [
          `邮件主题：${params.mailSubject || '（无主题）'}`,
          `发件人/客户：${params.senderLabel}`,
          `总页数/附件数：${params.totalPages}`,
          '【提取的附件内容】',
          combinedInput,
        ].join('\n\n'),
      }],
      tools: [],
      outputFormat: {
        type: 'json_schema',
        name: 'attachment_spec_book',
        strict: true,
        schema: SPEC_BOOK_JSON_SCHEMA as unknown as Record<string, unknown>,
      },
      context: { type: 'global' },
      userPrompt: '请整理为中英对照包装/产品规格明细 JSON',
      safetyIdentifier: 'attachment-spec-book',
    });

    const parsed = parseJsonLoose<SpecBookStructured>(turn.text);
    if (parsed && Array.isArray(parsed.sections) && parsed.sections.length > 0) {
      return parsed;
    }
  } catch {
    // Fallback to deterministic bilingual builder below
  }
  return null;
}

async function structureFallback(params: {
  mailSubject: string;
  senderLabel: string;
  fileSummaries: { fileName: string; page: number; text: string }[];
  totalPages: number;
}): Promise<SpecBookStructured> {
  const sections: SpecBookSection[] = [];
  for (const item of params.fileSummaries.slice(0, 20)) {
    let translated = '';
    try {
      const tr = await translateLetter({ body: item.text.slice(0, 3500) });
      translated = tr.body;
    } catch {
      translated = '（暂未自动翻译，请对照左侧原文核对）';
    }
    const srcLines = item.text.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
    const zhLines = translated.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
    const rows: SpecBookRow[] = srcLines.map((src, i) => ({
      kind: 'note',
      keyEn: '',
      valEn: src,
      keyZh: '',
      valZh: zhLines[i] || (i === 0 ? translated : ''),
    }));
    sections.push({
      page: item.page,
      pageLabel: `第 ${item.page} 页 / Page ${item.page} · ${item.fileName}`,
      sectionEn: item.fileName,
      sectionZh: `附件第 ${item.page} 页内容`,
      rows: rows.length > 0 ? rows : [{ kind: 'note', valEn: item.text, valZh: translated }],
      imageNoteZh: '可点击左侧原页图放大核对版式与标注细节。',
    });
  }
  const titleBase = params.senderLabel || params.mailSubject || '客户附件';
  return {
    eyebrow: `${titleBase.toUpperCase()} · SPECIFICATION DETAIL`,
    titleZh: `${titleBase} 规格明细 · 中英对照`,
    titleEn: params.mailSubject || 'Specification Detail',
    subtitle: `共 ${params.totalPages} 页｜左英文原文、右中文译文，逐条对齐`,
    sections,
  };
}

/**
 * Renders the standalone Nadia Kamara editorial bilingual HTML specification book:
 * - Warm paper (#FBF9F6) + burgundy accent (#7A2E3E)
 * - Sticky header with 「双语对照 / 原页对照」 switcher and A− / A+ font zoom
 * - Row-by-row aligned English / Chinese spec grid with hover highlight
 * - Embedded page images with click-to-zoom lightbox + print stylesheet
 * - 100% self-contained single HTML file safe to download & share with suppliers
 */
export function renderEditorialSpecHtml(
  structured: SpecBookStructured,
  pageImages: RenderedPageImage[],
): string {
  const imageByPage = new Map<number, RenderedPageImage>();
  for (const img of pageImages) {
    if (!imageByPage.has(img.page)) imageByPage.set(img.page, img);
  }
  const usedImagePages = new Set<number>();

  const bilingualRowsHtml: string[] = [];

  for (const sec of structured.sections) {
    const pageNum = typeof sec.page === 'number' && sec.page > 0 ? sec.page : undefined;
    if (sec.pageLabel) {
      bilingualRowsHtml.push(`    <div class="row pageband">${escapeHtml(sec.pageLabel)}</div>`);
    }
    if (sec.sectionEn || sec.sectionZh) {
      bilingualRowsHtml.push(
        `    <div class="row sec">\n` +
        `      <div class="col en">${escapeHtml(sec.sectionEn || sec.sectionZh)}</div>\n` +
        `      <div class="col zh">${escapeHtml(sec.sectionZh || sec.sectionEn)}</div>\n` +
        `    </div>`,
      );
    }

    for (const row of sec.rows || []) {
      if (row.kind === 'kv' && (row.keyEn || row.keyZh)) {
        bilingualRowsHtml.push(
          `    <div class="row">\n` +
          `      <div class="col en"><div class="k">${escapeHtml(row.keyEn)}</div><div class="v">${escapeHtml(row.valEn)}</div></div>\n` +
          `      <div class="col zh"><div class="k">${escapeHtml(row.keyZh)}</div><div class="v">${escapeHtml(row.valZh)}</div></div>\n` +
          `    </div>`,
        );
      } else if (row.kind === 'quote') {
        bilingualRowsHtml.push(
          `    <div class="row">\n` +
          `      <div class="col en"><div class="quote">${escapeHtml(row.valEn)}</div></div>\n` +
          `      <div class="col zh"><div class="quote">${escapeHtml(row.valZh)}</div></div>\n` +
          `    </div>`,
        );
      } else if (row.valEn || row.valZh) {
        bilingualRowsHtml.push(
          `    <div class="row">\n` +
          `      <div class="col en"><div class="note">${escapeHtml(row.valEn)}</div></div>\n` +
          `      <div class="col zh"><div class="note">${escapeHtml(row.valZh)}</div></div>\n` +
          `    </div>`,
        );
      }
    }

    if (pageNum && imageByPage.has(pageNum) && !usedImagePages.has(pageNum)) {
      const img = imageByPage.get(pageNum)!;
      usedImagePages.add(pageNum);
      bilingualRowsHtml.push(
        `    <div class="row imgrow">\n` +
        `      <div class="col en"><div class="imgcell"><img src="${img.dataUrl}" alt="${escapeHtml(sec.pageLabel || `Page ${pageNum}`)}" onclick="zoomImg(this)"><div class="cap">${escapeHtml(img.fileName)} · Page ${pageNum}（点击放大）</div></div></div>\n` +
        `      <div class="col zh"><div class="zhtitle">第 ${pageNum} 页原件附图参考</div><div class="note">${escapeHtml(sec.imageNoteZh || '点击左侧图片可全屏放大核对尺寸、工艺、颜色与结构标注。')}</div></div>\n` +
        `    </div>`,
      );
    }
  }

  // Append any remaining rendered pages not tied to a specific section
  for (const img of pageImages) {
    if (usedImagePages.has(img.page)) continue;
    bilingualRowsHtml.push(
      `    <div class="row pageband">第 ${img.page} 页 / Page ${img.page} · 原件附图</div>\n` +
      `    <div class="row imgrow">\n` +
      `      <div class="col en"><div class="imgcell"><img src="${img.dataUrl}" alt="Page ${img.page}" onclick="zoomImg(this)"><div class="cap">${escapeHtml(img.fileName)} · Page ${img.page}（点击放大）</div></div></div>\n` +
      `      <div class="col zh"><div class="zhtitle">原件视觉参考（第 ${img.page} 页）</div><div class="note">此页主要为图纸或视觉展示，点击左侧图片可放大查看细节。</div></div>\n` +
      `    </div>`,
    );
  }

  const sectionNoteByPage = new Map<number, string>();
  for (const sec of structured.sections) {
    if (sec.page && !sectionNoteByPage.has(sec.page)) {
      sectionNoteByPage.set(sec.page, [sec.sectionZh, sec.imageNoteZh].filter(Boolean).join(' · '));
    }
  }

  const pagesViewHtml = pageImages.length > 0
    ? pageImages
        .map(
          (img) =>
            `    <div class="pg">\n` +
            `      <div class="lbl">PAGE ${img.page} · ${escapeHtml(img.fileName)}</div>\n` +
            `      <img src="${img.dataUrl}" alt="Page ${img.page}" onclick="zoomImg(this)">\n` +
            `      <div class="zht">${escapeHtml(sectionNoteByPage.get(img.page) || `第 ${img.page} 页原页视图（点击图片可放大）`)}</div>\n` +
            `    </div>`,
        )
        .join('\n')
    : `    <div class="pg"><div class="zht">该附件为纯文本/表格文档，无原页视觉图像，请在「双语对照」视图浏览完整明细。</div></div>`;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(structured.titleZh)}</title>
<style>
  :root{
    --fs: 16px;
    --paper: #FBF9F6;
    --card: #FFFFFF;
    --ink: #2B2622;
    --ink-soft: #6B6259;
    --line: #E7DFD5;
    --accent: #7A2E3E;
    --accent-soft: #F3E9EA;
    --band: #F1EBE4;
  }
  *{box-sizing:border-box;}
  html{font-size:var(--fs);}
  body{
    margin:0;background:var(--paper);color:var(--ink);
    font-family:"Microsoft YaHei","PingFang SC","Hiragino Sans GB",sans-serif;
    -webkit-font-smoothing:antialiased;
  }
  .wrap{max-width:1440px;margin:0 auto;padding:0 28px 80px;}
  header{
    position:sticky;top:0;z-index:20;
    background:rgba(251,249,246,.94);backdrop-filter:blur(10px);
    border-bottom:1px solid var(--line);
  }
  .hdr-inner{
    max-width:1440px;margin:0 auto;padding:18px 28px 14px;
    display:flex;align-items:flex-end;justify-content:space-between;gap:24px;flex-wrap:wrap;
  }
  .brandblock{min-width:280px;}
  .eyebrow{
    font-size:.7rem;letter-spacing:.18em;text-transform:uppercase;
    color:var(--accent);font-weight:600;margin-bottom:6px;
  }
  h1{font-family:Georgia,"Times New Roman",serif;font-size:1.5rem;font-weight:500;margin:0 0 4px;letter-spacing:.01em;}
  .sub{font-size:.78rem;color:var(--ink-soft);line-height:1.6;}
  .tools{display:flex;align-items:center;gap:10px;flex-wrap:wrap;}
  .tabs{display:flex;background:var(--band);border-radius:999px;padding:3px;}
  .tab{
    border:0;background:transparent;cursor:pointer;font-family:inherit;
    font-size:.82rem;color:var(--ink-soft);padding:7px 18px;border-radius:999px;transition:.18s;white-space:nowrap;
  }
  .tab.on{background:var(--card);color:var(--accent);font-weight:600;box-shadow:0 1px 3px rgba(0,0,0,.07);}
  .zoom{display:flex;gap:4px;}
  .zbtn{
    width:34px;height:34px;border:1px solid var(--line);background:var(--card);border-radius:9px;
    cursor:pointer;font-size:.85rem;color:var(--ink-soft);display:flex;align-items:center;justify-content:center;font-family:inherit;
  }
  .zbtn:hover{border-color:var(--accent);color:var(--accent);}
  .colhead{
    position:sticky;top:76px;z-index:15;display:grid;grid-template-columns:1fr 1fr;
    background:var(--paper);border-bottom:1px solid var(--line);margin-top:26px;
  }
  .colhead div{padding:9px 26px;font-size:.7rem;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-soft);font-weight:600;}
  .colhead div+div{border-left:1px solid var(--line);}
  .doc{display:grid;grid-template-columns:1fr 1fr;}
  .row{display:grid;grid-template-columns:1fr 1fr;grid-column:1/-1;transition:background .16s;}
  .row:hover{background:var(--accent-soft);}
  .col{padding:15px 26px;}
  .col.zh{border-left:1px solid var(--line);}
  .en{font-family:Georgia,"Times New Roman",serif;line-height:1.72;}
  .en .k{font-weight:700;font-size:.94rem;color:var(--ink);margin-bottom:3px;}
  .en .v{font-size:.94rem;color:var(--ink);white-space:pre-wrap;}
  .zh .k{font-weight:700;font-size:.92rem;color:var(--accent);margin-bottom:3px;}
  .zh .v{font-size:.9rem;line-height:1.8;color:#3E3730;white-space:pre-wrap;}
  .sec{background:var(--card);border-top:1px solid var(--line);border-bottom:1px solid var(--line);margin-top:22px;}
  .sec:hover{background:var(--card);}
  .sec .en{font-family:Georgia,serif;font-size:1.06rem;font-weight:600;letter-spacing:.01em;position:relative;padding-left:26px;}
  .sec .en:before{content:"";position:absolute;left:12px;top:50%;transform:translateY(-50%);width:3px;height:18px;background:var(--accent);border-radius:2px;}
  .sec .zh{font-size:1rem;font-weight:600;color:var(--accent);}
  .pageband{
    display:flex;align-items:center;gap:10px;padding:10px 26px;margin-top:34px;
    background:var(--band);border-radius:6px;font-size:.74rem;letter-spacing:.14em;
    text-transform:uppercase;color:var(--ink-soft);grid-column:1/-1;
  }
  .pageband:before{content:"";width:14px;height:1px;background:var(--accent);}
  .quote{font-family:Georgia,serif;font-style:italic;font-size:.97rem;line-height:1.85;border-left:3px solid var(--accent);padding:6px 0 6px 16px;margin:4px 0;color:#4A3F3A;white-space:pre-wrap;}
  .note{font-size:.86rem;color:var(--ink-soft);line-height:1.78;white-space:pre-wrap;}
  .imgrow .col.en{padding:22px 26px;}
  .imgcell{background:#fff;border:1px solid var(--line);border-radius:8px;padding:10px;box-shadow:0 2px 10px rgba(43,38,34,.05);}
  .imgcell img{width:100%;display:block;border-radius:4px;cursor:zoom-in;}
  .cap{font-family:Georgia,serif;font-size:.8rem;color:var(--ink-soft);padding:10px 4px 2px;letter-spacing:.02em;}
  .zhtitle{font-weight:700;color:var(--accent);margin-bottom:6px;font-size:.92rem;}
  #pages{display:none;}
  .pg{margin-top:28px;text-align:center;}
  .pg .lbl{font-size:.72rem;letter-spacing:.14em;text-transform:uppercase;color:var(--ink-soft);margin-bottom:10px;}
  .pg img{width:100%;max-width:860px;border:1px solid var(--line);border-radius:6px;box-shadow:0 4px 18px rgba(43,38,34,.08);background:#fff;cursor:zoom-in;}
  .pg .zht{max-width:860px;margin:10px auto 0;text-align:left;font-size:.84rem;color:var(--ink-soft);line-height:1.7;}
  .lb{position:fixed;inset:0;background:rgba(24,20,18,.9);z-index:60;display:none;align-items:center;justify-content:center;padding:32px;cursor:zoom-out;}
  .lb.on{display:flex;}
  .lb img{max-width:100%;max-height:100%;border-radius:4px;}
  @media (max-width:900px){
    .wrap{padding:0 16px 60px;}
    .hdr-inner{padding:14px 16px 10px;}
    h1{font-size:1.2rem;}
    .colhead{top:118px;}
    .colhead div,.col{padding-left:14px;padding-right:14px;}
    .doc,.row{grid-template-columns:1fr;}
    .col.zh{border-left:0;border-top:1px dashed var(--line);background:#FDFCFA;}
    .sec{margin-top:18px;}
    .sec .en:before{left:4px;}
    .sec .en{padding-left:16px;}
  }
  @media print{
    header,.tools,.colhead,.lb{display:none;}
    .row{page-break-inside:avoid;}
  }
</style>
</head>
<body>
<header>
  <div class="hdr-inner">
    <div class="brandblock">
      <div class="eyebrow">${escapeHtml(structured.eyebrow)}</div>
      <h1>${escapeHtml(structured.titleZh)}</h1>
      <div class="sub">${escapeHtml(structured.subtitle)}</div>
    </div>
    <div class="tools">
      <div class="tabs">
        <button class="tab on" onclick="setView('bilingual',this)">双语对照</button>
        <button class="tab" onclick="setView('pages',this)">原页对照</button>
      </div>
      <div class="zoom">
        <button class="zbtn" onclick="setFs(-1)" title="缩小字号">A−</button>
        <button class="zbtn" onclick="setFs(1)" title="放大字号">A+</button>
      </div>
    </div>
  </div>
</header>
<div class="wrap">
  <div class="colhead" id="colhead">
    <div>English · 原文</div>
    <div>中文译文</div>
  </div>
  <div class="doc" id="bilingual">
${bilingualRowsHtml.join('\n')}
  </div>
  <div id="pages">
${pagesViewHtml}
  </div>
</div>
<div class="lb" id="lb" onclick="this.classList.remove('on')"><img id="lbimg" alt="Zoomed preview"></div>
<script>
  var curFs = 16;
  function setFs(delta){ curFs = Math.max(12, Math.min(24, curFs + delta)); document.documentElement.style.setProperty('--fs', curFs + 'px'); }
  function setView(mode, btn){
    document.querySelectorAll('.tab').forEach(function(el){ el.classList.remove('on'); });
    if(btn) btn.classList.add('on');
    document.getElementById('bilingual').style.display = mode === 'bilingual' ? 'grid' : 'none';
    document.getElementById('colhead').style.display = mode === 'bilingual' ? 'grid' : 'none';
    document.getElementById('pages').style.display = mode === 'pages' ? 'block' : 'none';
  }
  function zoomImg(img){
    var lb = document.getElementById('lb');
    document.getElementById('lbimg').src = img.src;
    lb.classList.add('on');
  }
  document.addEventListener('keydown', function(e){ if(e.key === 'Escape'){ document.getElementById('lb').classList.remove('on'); } });
</script>
</body>
</html>`;
}

export async function listMailSpecBooks(mailId: string, actor: AuthUser): Promise<AttachmentSpecBookDto[]> {
  await agentMailOrThrow(mailId, actor, false);
  const projectId = requireProjectId(actor);
  const docs = await AttachmentSpecDoc.find({ projectId, mailId: new Types.ObjectId(mailId) })
    .select('-html')
    .sort({ updatedAt: -1 })
    .limit(10);
  return docs.map((d) => toDto(d, false));
}

export async function getMailSpecBook(mailId: string, specId: string, actor: AuthUser): Promise<AttachmentSpecBookDto> {
  await agentMailOrThrow(mailId, actor, false);
  const projectId = requireProjectId(actor);
  const doc = await AttachmentSpecDoc.findOne({
    _id: new Types.ObjectId(specId),
    projectId,
    mailId: new Types.ObjectId(mailId),
  });
  if (!doc) throw ApiError.notFound('未找到对应的中英对照规格书');
  return toDto(doc, true);
}

export async function generateMailSpecBook(
  input: { mailId: string; attachmentIds?: string[]; forceRegenerate?: boolean },
  actor: AuthUser,
): Promise<AttachmentSpecBookDto> {
  const message = await agentMailOrThrow(input.mailId, actor, true);
  const projectId = requireProjectId(actor);

  const wantedSet = input.attachmentIds && input.attachmentIds.length > 0 ? new Set(input.attachmentIds) : null;
  const chosen = message.attachments.filter((att) => {
    const id = String(att._id);
    if (wantedSet && !wantedSet.has(id)) return false;
    const fn = att.filename;
    if (!fn || path.basename(fn) !== fn || att.blocked || !att.size || att.size > parserConfig.maxBytes) return false;
    const ext = path.extname(fn).slice(1).toLowerCase();
    return READABLE_EXTS.has(ext);
  });

  if (chosen.length === 0) {
    throw ApiError.badRequest('该邮件没有可供整理的附件（支持 PDF / Word / Excel / 图片 / 文本）');
  }

  const loadedFiles: { id: string; name: string; ext: string; bytes: Buffer; sha: string }[] = [];
  for (const att of chosen.slice(0, 6)) {
    const fn = att.filename!;
    const ext = path.extname(fn).slice(1).toLowerCase();
    const bytes = await getObject(`mail/${String(message.projectId)}/${fn}`, parserConfig.maxBytes);
    const sha = createHash('sha256').update(bytes).digest('hex');
    loadedFiles.push({ id: String(att._id), name: att.name || fn, ext, bytes, sha });
  }

  const fingerprint = createHash('sha256')
    .update(JSON.stringify([TEMPLATE_VERSION, loadedFiles.map((f) => [f.id, f.name, f.sha])]))
    .digest('hex');

  if (!input.forceRegenerate) {
    const existing = await AttachmentSpecDoc.findOne({
      projectId,
      mailId: message._id,
      fingerprint,
    });
    if (existing) return toDto(existing, true);
  }

  const timeout = AbortSignal.timeout(90_000);
  const fileSummaries: { fileName: string; page: number; text: string }[] = [];
  const allPageImages: RenderedPageImage[] = [];
  let runningPage = 0;

  for (const file of loadedFiles) {
    const parsed = await runParser(file.bytes, file.ext, file.sha, timeout, async () => undefined);
    const rendered = await renderPageImages(file.bytes, file.ext, file.name);
    const pageOffset = runningPage;

    // Group chunks by original page number
    const byPage = new Map<number, string[]>();
    for (const chunk of parsed.chunks) {
      const p = typeof chunk.location.page === 'number' && chunk.location.page > 0 ? chunk.location.page : 1;
      const list = byPage.get(p) ?? [];
      list.push(chunk.content);
      byPage.set(p, list);
    }

    const maxLocalPage = Math.max(
      1,
      ...Array.from(byPage.keys()),
      ...rendered.map((r) => r.page),
    );

    for (let p = 1; p <= maxLocalPage; p += 1) {
      const text = (byPage.get(p) ?? []).join('\n').trim();
      if (text) {
        fileSummaries.push({ fileName: file.name, page: pageOffset + p, text: text.slice(0, 5000) });
      }
    }

    for (const img of rendered) {
      allPageImages.push({ ...img, page: pageOffset + img.page });
    }
    runningPage += maxLocalPage;
  }

  if (fileSummaries.length === 0 && allPageImages.length === 0) {
    throw ApiError.badRequest('未能从附件中提取到文字或图像内容，请核对附件原件');
  }

  const senderLabel = (message.fromName || message.from || '').replace(/<[^>]+>/g, '').trim();
  const totalPages = Math.max(1, runningPage);

  const structured =
    (await structureWithAi({
      mailSubject: message.subject || '',
      senderLabel,
      fileSummaries,
      totalPages,
    })) ??
    (await structureFallback({
      mailSubject: message.subject || '',
      senderLabel,
      fileSummaries,
      totalPages,
    }));

  const html = renderEditorialSpecHtml(structured, allPageImages);

  const saved = await AttachmentSpecDoc.findOneAndUpdate(
    { projectId, mailId: message._id, fingerprint },
    {
      $set: {
        organizationId: actor.organizationId ? new Types.ObjectId(actor.organizationId) : undefined,
        customerId: message.customerId ?? undefined,
        attachmentIds: loadedFiles.map((f) => f.id),
        attachmentNames: loadedFiles.map((f) => f.name),
        eyebrow: structured.eyebrow.slice(0, 200),
        titleZh: structured.titleZh.slice(0, 240),
        titleEn: (structured.titleEn || message.subject || '').slice(0, 240),
        subtitle: structured.subtitle.slice(0, 400),
        pageCount: totalPages,
        html,
        createdBy: new Types.ObjectId(actor.id),
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  return toDto(saved, true);
}
