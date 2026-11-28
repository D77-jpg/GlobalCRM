import path from 'node:path';
import PDFDocument from 'pdfkit';
import * as XLSX from 'xlsx';
import type { IProformaInvoice } from '../models/ProformaInvoice';
import type { ITradeShipment } from '../models/TradeShipment';

const FONT = path.resolve(path.dirname(require.resolve('@embedpdf/fonts-sc')), '../fonts/NotoSansHans-Regular.otf');
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
type Kind = 'ci' | 'pl';
type Format = 'xlsx' | 'pdf';
type Cell = string | number;
type Totals = { quantity: number; cartons: number; grossKg: number; netKg: number; cbm: number };

function workSheet(title: string, details: Cell[][], header: string[], lines: Cell[][], summary: Cell[][], widths: number[]) {
  const metadata = ([label, value]: Cell[]) => [label, null, value];
  const paper = XLSX.utils.aoa_to_sheet([[title], [], ...details.map(metadata), [], header, ...lines, [], ...summary.map(metadata)]);
  paper['!cols'] = widths.map(width => ({ wch: width }));
  paper['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: header.length - 1 } }];
  const summaryStart = 5 + details.length + lines.length;
  for (const row of [...details.map((_, index) => index + 2), ...summary.map((_, index) => index + summaryStart)]) {
    paper['!merges'].push(
      { s: { r: row, c: 0 }, e: { r: row, c: 1 } },
      { s: { r: row, c: 2 }, e: { r: row, c: header.length - 1 } },
    );
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, paper, title.split(' / ')[0]);
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

async function pdf(title: string, details: Cell[][], header: string[], lines: Cell[][], summary: Cell[][], widths: number[], invoice: IProformaInvoice) {
  const margin = 35;
  const doc = new PDFDocument({ size: 'A4', margin, bufferPages: true,
    info: { Title: title, Author: invoice.seller } });
  const output = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.registerFont('Noto', FONT);
  doc.font('Noto');
  const width = doc.page.width - margin * 2;
  const ratio = width / widths.reduce((sum, size) => sum + size, 0);
  const sizes = widths.map(size => size * ratio);
  const bottom = () => doc.page.height - margin - 13;
  function line(cells: Cell[], shaded: boolean) {
    const y = doc.y;
    const size = shaded ? 8 : 9;
    doc.fontSize(size);
    const height = Math.max(...cells.map((cell, index) => doc.heightOfString(String(cell), { width: sizes[index] - 8 }))) + 10;
    if (shaded) doc.rect(margin, y, width, height).fill('#e6edf4');
    let x = margin + 4;
    doc.fillColor('#0f172a');
    cells.forEach((cell, index) => {
      doc.text(String(cell), x, y + 4, { width: sizes[index] - 8, align: typeof cell === 'number' ? 'right' : 'left' });
      x += sizes[index];
    });
    doc.y = y + height;
  }
  doc.fillColor('#0f172a').fontSize(19).text(title);
  doc.fillColor('#475569').fontSize(10).text(invoice.invoiceNo);
  doc.moveDown();
  for (const [label, value] of details) {
    doc.fillColor('#0f172a').fontSize(9).text(`${label}  ${value}`, margin, doc.y, { width });
  }
  doc.moveDown();
  if (doc.y > bottom() - 50) doc.addPage();
  line(header, true);
  for (const row of lines) {
    doc.fontSize(9);
    const height = Math.max(...row.map((value, index) => doc.heightOfString(String(value), { width: sizes[index] - 8 }))) + 10;
    if (doc.y + height > bottom()) { doc.addPage(); line(header, true); }
    line(row, false);
  }
  if (doc.y + summary.length * 15 + 90 > bottom()) doc.addPage();
  doc.moveDown();
  for (const [label, value] of summary) doc.fontSize(10).text(`${label}  ${value}`, margin, doc.y, { width });
  const signature = doc.y + 15;
  doc.strokeColor('#cbd5e1').rect(margin, signature, width, 64).stroke();
  doc.fontSize(9).text('授权签字及公章 / Authorized signature and stamp', margin + 8, signature + 8);
  const pages = doc.bufferedPageRange();
  for (let index = 0; index < pages.count; index++) {
    doc.switchToPage(pages.start + index);
    const saved = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.fillColor('#475569').fontSize(8).text(`${invoice.invoiceNo} · ${index + 1} / ${pages.count}`, margin,
      doc.page.height - 25, { width, align: 'right', lineBreak: false });
    doc.page.margins.bottom = saved;
  }
  doc.end();
  return output;
}

export async function exportTradeShipment(invoice: IProformaInvoice, shipment: ITradeShipment, totals: Totals, kind: Kind, format: Format) {
  const money = (amount: number) => invoice.currency + ' ' + (amount / 100).toFixed(2);
  const date = (value: Date) => value.toISOString().slice(0, 10);
  const details = [
    ['PI', invoice.invoiceNo], ['卖方 / Seller', invoice.seller + ' · ' + shipment.sellerAddress],
    ['买方 / Buyer', invoice.buyer + ' · ' + shipment.buyerAddress],
    ['贸易条款 / Incoterm', invoice.incoterm ?? ''], ['起运地 / Origin', shipment.origin],
    ['目的地 / Destination', shipment.destination], ['船名航次 / Vessel and voyage', [shipment.vessel, shipment.voyage].filter(Boolean).join(' / ')],
    ['ETD', date(shipment.etd)], ['ETA', date(shipment.eta)],
  ].filter(([, value]) => value);
  const commercial = kind === 'ci';
  const title = commercial ? 'Commercial Invoice / 商业发票' : 'Packing List / 装箱单';
  const header = commercial
    ? ['行 / Line', '商品 / Product', 'HS', '件数 / Qty', '单价 / Unit', '货值 / Amount']
    : ['行 / Line', '商品 / Product', '件数 / Qty', '每箱 / Pcs', '箱数 / Ctn', '尾箱 / Part', '外箱 cm', 'CBM', 'GW kg', 'NW kg'];
  const rows = shipment.lines.map(line => commercial
    ? [line.line, line.productName, line.hsCode ?? '', line.quantity, invoice.items[line.line - 1].unitPrice, invoice.items[line.line - 1].amountMinor / 100]
    : [line.line, line.productName, line.quantity, line.carton.pcsPerCarton, line.cartons, line.partialCartonPieces,
      [line.carton.lengthCm, line.carton.widthCm, line.carton.heightCm].join(' × '), line.cbm, line.grossKg, line.netKg]);
  const summary: Cell[][] = commercial
    ? [['商品货值 / Item subtotal', money(invoice.itemsMinor)], ['运费 / Freight', money(invoice.freightMinor)],
      ['样品费抵扣 / Sample fee credit', money(invoice.sampleCreditMinor)], ['PI 应收 / PI payable', money(invoice.payableMinor)]]
    : [['合计件数 / Pieces', totals.quantity], ['合计箱数 / Cartons', totals.cartons], ['总体积 / CBM', totals.cbm],
      ['总毛重 / Gross kg', totals.grossKg], ['总净重 / Net kg', totals.netKg]];
  const widths = commercial ? [9, 50, 17, 13, 15, 18] : [7, 35, 11, 11, 11, 11, 19, 13, 13, 13];
  const name = invoice.invoiceNo.replace(/[^A-Za-z0-9_-]/g, '_') + '-' + kind.toUpperCase() + '.' + format;
  return format === 'xlsx'
    ? { name, type: XLSX_TYPE, bytes: workSheet(title, details, header, rows, summary, widths) }
    : { name, type: 'application/pdf', bytes: await pdf(title, details, header, rows, summary, widths, invoice) };
}
