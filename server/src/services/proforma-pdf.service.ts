import path from 'node:path';
import PDFDocument from 'pdfkit';
import type { IProformaInvoice } from '../models/ProformaInvoice';

const FONT = path.resolve(path.dirname(require.resolve('@embedpdf/fonts-sc')), '../fonts/NotoSansHans-Regular.otf');
const margin = 44;

export async function renderProformaDocument(invoice: IProformaInvoice, kind: 'proforma' | 'contract') {
  const title = kind === 'contract' ? 'Sales Contract / 销售合同' : 'Pro Forma Invoice / 形式发票';
  const doc = new PDFDocument({ size: 'A4', margin, bufferPages: true,
    info: { Title: title, Author: invoice.seller, CreationDate: invoice.issuedAt, ModDate: invoice.issuedAt } });
  const output = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.registerFont('Noto', FONT);
  doc.font('Noto');
  const width = doc.page.width - 2 * margin;
  const ensure = (height: number) => {
    if (doc.y + height > doc.page.height - margin - 16) doc.addPage();
  };
  const money = (minor: number) => invoice.currency + ' ' + (minor / 100).toFixed(2);
  const text = (label: string, value?: string) => {
    if (value) doc.fillColor('#0f172a').fontSize(10).text(label + '  ' + value, margin, doc.y, { width });
  };
  const tableHeader = () => {
    const y = doc.y;
    doc.rect(margin, y, width, 23).fill('#e6edf4');
    doc.fillColor('#334155').fontSize(8);
    doc.text('商品 / Product', margin + 6, y + 6, { width: 245 });
    doc.text('数量 / Qty', margin + 253, y + 6, { width: 50, align: 'right' });
    doc.text('单价 / Unit price', margin + 309, y + 6, { width: 90, align: 'right' });
    doc.text('金额 / Amount', margin + 404, y + 6, { width: width - 411, align: 'right' });
    doc.y = y + 28;
  };

  doc.fillColor('#0f172a').fontSize(20).text(title);
  doc.fontSize(10).fillColor('#475569').text(invoice.invoiceNo + '   ·   ' + invoice.issuedAt.toISOString().slice(0, 10));
  doc.moveDown();
  text('卖方 / Seller', invoice.seller);
  text('买方 / Buyer', invoice.buyer);
  text('联系人 / Contact', invoice.contactName);
  text('核准报价 / Approved quote', invoice.quotationNo + ' v' + invoice.quotationVersion);
  text('贸易条款 / Incoterm', [invoice.incoterm, invoice.destination].filter(Boolean).join(' · '));
  text('运输与交期 / Shipping and lead time', [invoice.shippingMethod, invoice.leadTime].filter(Boolean).join(' · '));
  text('报价付款约定 / Quoted payment terms', invoice.paymentTerms);
  doc.moveDown();
  ensure(70);
  tableHeader();
  for (const item of invoice.items) {
    const name = [item.productName, item.sku, item.model, item.colorSpec].filter(Boolean).join(' · ');
    doc.fontSize(9);
    const height = Math.max(17, doc.heightOfString(name, { width: 242 }) + 6);
    if (doc.y + height > doc.page.height - margin - 16) { doc.addPage(); tableHeader(); }
    const y = doc.y;
    doc.fillColor('#0f172a').fontSize(9);
    doc.text(name, margin + 6, y, { width: 242 });
    doc.text(String(item.quantity), margin + 253, y, { width: 50, align: 'right' });
    doc.text(String(item.unitPrice), margin + 309, y, { width: 90, align: 'right' });
    doc.text(money(item.amountMinor), margin + 404, y, { width: width - 411, align: 'right' });
    doc.y = y + height;
  }
  ensure(130);
  doc.moveDown();
  text('商品小计 / Item subtotal', money(invoice.itemsMinor));
  text('运费 / Freight', money(invoice.freightMinor));
  if (invoice.sampleCreditMinor) text('样品费抵扣 / Sample fee credit', '- ' + money(invoice.sampleCreditMinor));
  text('应付总额 / Total payable', money(invoice.payableMinor));
  text('定金 / Deposit', money(invoice.depositDueMinor));
  text('尾款 / Balance', money(invoice.balanceDueMinor));
  doc.moveDown();
  ensure(55);
  text('收款方式 / Payment method', invoice.template.label);
  doc.fillColor('#334155').fontSize(9).text(invoice.template.paymentInstructions, margin, doc.y, { width });
  doc.moveDown();
  ensure(105);
  const signatureTop = doc.y + 10;
  for (const [index, label] of ['卖方签字及公章 / Seller signature and stamp', '买方签字 / Buyer signature'].entries()) {
    const x = margin + index * (width / 2 + 10);
    doc.strokeColor('#cbd5e1').rect(x, signatureTop, width / 2 - 10, 74).stroke();
    doc.fillColor('#334155').fontSize(9).text(label, x + 8, signatureTop + 8, { width: width / 2 - 26 });
  }
  const pages = doc.bufferedPageRange();
  for (let index = 0; index < pages.count; index += 1) {
    doc.switchToPage(pages.start + index);
    const bottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.fillColor('#475569').fontSize(8).text(invoice.invoiceNo + '   ·   ' + (index + 1) + ' / ' + pages.count,
      margin, doc.page.height - 27, { width, align: 'right', lineBreak: false });
    doc.page.margins.bottom = bottomMargin;
  }
  doc.end();
  return output;
}
