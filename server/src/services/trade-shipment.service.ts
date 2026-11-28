import { createHash } from 'node:crypto';
import { Error as MongooseError, Types, type ClientSession } from 'mongoose';
import { Deal, Product } from '../models';
import type { ProductCarton } from '../models/Product';
import { ProformaInvoice, type ProformaInvoiceDocument } from '../models/ProformaInvoice';
import { TradeShipment, type ITradeShipment, type PackedLine, type ShipmentComplaint, type TradeShipmentDocument } from '../models/TradeShipment';
import type { AuthUser } from '../types/express';
import { isProjectManager, isReadOnly } from '../utils/access';
import { ApiError } from '../utils/ApiError';
import { estimateCartonLoading } from './carton-loading';
import { getCustomerCustomsEvidence } from './customs.service';
import { billingScope, requirePaymentReviewer } from './project-payment-profile.service';
import { findInvoiceForActor } from './proforma-invoice.service';

const DAY = 86_400_000;
const MAX_COMPLAINTS = 100;
type Schedule = Pick<ITradeShipment, 'origin' | 'destination' | 'vessel' | 'voyage' | 'inspectionReference'> & { etd: string; eta: string };
type Plan = Schedule & { sellerAddress: string; buyerAddress: string; packages: { line: number; carton: ProductCarton; hsCode?: string }[] };
type Complaint = Pick<ShipmentComplaint, 'category' | 'description' | 'evidence' | 'requestKey'>;
type ShipmentAction = { expectedVersion: number } & (
  | ({ action: 'schedule' } & Schedule)
  | { action: 'dispatch'; departedOn: string; reference: string; consumptionDays?: number }
  | { action: 'request_bill' }
  | { action: 'record_bill'; reference: string }
  | ({ action: 'complaint' } & Complaint)
  | { action: 'resolve_complaint'; complaintId: string; disposition: string; compensation?: { amountMinor: number; reference: string } }
  | { action: 'repeat_deal' }
);

function totals(lines: PackedLine[]) {
  const sum = (key: 'quantity' | 'cartons' | 'cbm' | 'grossKg' | 'netKg') =>
    Math.round(lines.reduce((value, line) => value + line[key], 0) * 1_000_000) / 1_000_000;
  return { quantity: sum('quantity'), cartons: sum('cartons'), cbm: sum('cbm'), grossKg: sum('grossKg'), netKg: sum('netKg') };
}

function scopeFor(invoice: ProformaInvoiceDocument) {
  return { organizationId: invoice.organizationId, projectId: invoice.projectId,
    accountId: invoice.accountId, dealId: invoice.dealId, invoiceId: invoice._id };
}

function scheduleFields(input: Schedule) {
  if (input.etd > input.eta) throw ApiError.badRequest('预计到港日期不能早于预计出运日期');
  if (Boolean(input.vessel) !== Boolean(input.voyage)) throw ApiError.badRequest('船名和航次需同时填写');
  return { origin: input.origin, destination: input.destination, vessel: input.vessel, voyage: input.voyage,
    etd: new Date(input.etd), eta: new Date(input.eta), inspectionReference: input.inspectionReference };
}

function shipmentDto(row: TradeShipmentDocument) {
  const { _id, sellerAddress, buyerAddress, lines, origin, destination, vessel, voyage, etd, eta, inspectionReference, dispatchedAt, dispatchReference,
    billRequestAt, billReleasedAt, billReference, complaints, restockIntervalDays, restockExpectedAt, restockDueAt, restockBasis, restockTaskId,
    seasonalPeakMonths, repeatDealId } = row;
  return { id: String(_id), revision: row.get('__v') as number, sellerAddress, buyerAddress, lines, totals: totals(lines),
    origin, destination, vessel, voyage, etd, eta, inspectionReference, dispatchedAt, dispatchReference,
    billRequestAt, billReleasedAt, billReference,
    complaints: complaints.map(item => ({ id: String(item._id), category: item.category, description: item.description,
      evidence: item.evidence, reportedAt: item.reportedAt, disposition: item.disposition, compensationMinor: item.compensationMinor,
      compensationReference: item.compensationReference, resolvedAt: item.resolvedAt })),
    restockIntervalDays, restockExpectedAt, restockDueAt, restockBasis, restockTaskId, seasonalPeakMonths, repeatDealId };
}

async function catalogPacking(invoice: ProformaInvoiceDocument) {
  const ids = invoice.items.flatMap(row => row.productId ? [row.productId] : []);
  const skus = invoice.items.flatMap(row => !row.productId && row.sku ? [row.sku.toUpperCase()] : []);
  const products = await Product.find({
    organizationId: invoice.organizationId, projectId: invoice.projectId,
    $or: [{ _id: { $in: ids } }, { sku: { $in: skus } }],
  }).select('sku hsCode carton').lean();
  const byId = new Map(products.map(row => [String(row._id), row]));
  const bySku = new Map(products.map(row => [row.sku.toUpperCase(), row]));
  return invoice.items.map((item, index) => {
    const product = item.productId ? byId.get(String(item.productId)) : (item.sku ? bySku.get(item.sku.toUpperCase()) : undefined);
    return { line: index + 1, productName: item.productName, sku: item.sku ?? product?.sku,
      quantity: item.quantity, hsCode: product?.hsCode, carton: product?.carton ?? undefined };
  });
}

export async function getTradeShipment(invoiceId: string, actor: AuthUser) {
  const { row: invoice } = await findInvoiceForActor(invoiceId, actor, 'read');
  const row = await TradeShipment.findOne(scopeFor(invoice));
  const outstandingMinor = Math.max(0, invoice.payableMinor - invoice.paidMinor);
  return { shipment: row ? shipmentDto(row) : null, outstandingMinor,
    draft: row ? null : { lines: await catalogPacking(invoice), destination: invoice.destination } };
}

export async function createTradeShipment(invoiceId: string, actor: AuthUser, input: Plan) {
  if (isReadOnly(actor)) throw ApiError.forbidden();
  const { row: invoice } = await findInvoiceForActor(invoiceId, actor, 'sales');
  const scope = scopeFor(invoice);
  const overrides = new Map(input.packages.map(row => [row.line, row]));
  if (input.packages.length !== overrides.size || input.packages.some(value => value.line > invoice.items.length)) {
    throw ApiError.badRequest('箱规行须与 PI 商品行逐一对应');
  }
  const { packages: _packages, ...details } = input;
  const requestDigest = createHash('sha256').update(JSON.stringify([details, [...overrides.entries()].sort(([first], [second]) => first - second)])).digest('hex');
  const replay = async () => {
    const row = await TradeShipment.findOne(scope).select('+requestDigest');
    if (!row) return null;
    if (row.requestDigest !== requestDigest) throw ApiError.conflict('该 PI 已有出运记录，请使用原记录');
    return shipmentDto(row);
  };
  const existing = await replay();
  if (existing) return existing;
  const lines = (await catalogPacking(invoice)).map(row => {
    const override = overrides.get(row.line);
    const carton = override?.carton ?? row.carton;
    if (!carton || !Number.isSafeInteger(row.quantity) || row.quantity < 1 || row.quantity > 1_000_000_000 ||
        !Number.isSafeInteger(carton.pcsPerCarton) || carton.pcsPerCarton < 1 ||
        ![carton.lengthCm, carton.widthCm, carton.heightCm, carton.grossKg, carton.netKg].every(value => Number.isFinite(value) && value > 0) ||
        carton.grossKg < carton.netKg) {
      throw ApiError.conflict(`第 ${row.line} 行须核对装箱数据和整数件数`);
    }
    const estimate = estimateCartonLoading(carton, row.quantity);
    return { line: row.line, productName: row.productName, sku: row.sku, quantity: row.quantity, carton,
      hsCode: override?.hsCode ?? row.hsCode, packingSource: override ? 'verified' as const : 'catalog' as const,
      cartons: estimate.cartons, partialCartonPieces: estimate.partialCartonPieces, cbm: estimate.cbm,
      grossKg: estimate.grossKg, netKg: estimate.netKg };
  });
  if (!lines.length) throw ApiError.conflict('PI 没有商品明细');
  try {
    return shipmentDto(await TradeShipment.create({ ...scope, ...scheduleFields(input), lines,
      sellerAddress: input.sellerAddress, buyerAddress: input.buyerAddress, requestDigest, createdBy: actor.id }));
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    const row = await replay();
    if (!row) throw error;
    return row;
  }
}

async function planRestock(row: TradeShipmentDocument, asOf: Date, suppliedDays?: number) {
  const { organizationId, projectId, accountId } = row;
  const evidence = await getCustomerCustomsEvidence(projectId, String(accountId));
  row.seasonalPeakMonths = evidence?.signals.seasonalPeakMonths ?? [];
  let interval = suppliedDays;
  if (!interval) {
    const sku = row.lines.flatMap(line => line.sku ? [line.sku] : []);
    const previous = sku.length ? await TradeShipment.find({
      organizationId, projectId, accountId, _id: { $ne: row._id }, dispatchedAt: { $lt: asOf }, 'lines.sku': { $in: sku },
    }).select('dispatchedAt lines.sku lines.quantity').sort({ dispatchedAt: -1 }).limit(2).lean() : [];
    if (previous.length === 2 && previous[0].dispatchedAt && previous[1].dispatchedAt) {
      const priorQty = previous[1].lines.filter(line => line.sku && sku.includes(line.sku)).reduce((sum, line) => sum + line.quantity, 0);
      const currentQty = row.lines.filter(line => line.sku && sku.includes(line.sku)).reduce((sum, line) => sum + line.quantity, 0);
      const estimated = Math.round((+previous[0].dispatchedAt - +previous[1].dispatchedAt) / DAY * currentQty / priorQty);
      if (Number.isSafeInteger(estimated) && estimated >= 1 && estimated <= 1095) interval = estimated;
    }
  }
  if (!interval) return;
  row.restockIntervalDays = interval;
  row.restockBasis = suppliedDays ? 'verified_usage' : 'purchase_history';
  const estimate = new Date(+asOf + interval * DAY);
  const year = estimate.getUTCFullYear();
  const nearbyPeak = row.seasonalPeakMonths.flatMap(month => [year - 1, year].map(y => new Date(Date.UTC(y, month - 1, 1))))
    .filter(date => date > asOf && date <= estimate && +estimate - +date <= 30 * DAY)
    .sort((first, second) => +second - +first)[0];
  row.restockExpectedAt = !suppliedDays && nearbyPeak ? nearbyPeak : estimate;
  row.restockDueAt = new Date(Math.max(+asOf, +row.restockExpectedAt - 30 * DAY));
}

async function sealBill(row: TradeShipmentDocument, input: { action: 'request_bill' } | { action: 'record_bill'; reference: string }, actor: AuthUser) {
  if (!row.dispatchedAt) throw ApiError.conflict('须先记录实际出运');
  if (input.action === 'request_bill' && row.billRequestAt) return;
  if (input.action === 'record_bill' && !isProjectManager(actor)) throw ApiError.forbidden('仅项目管理员可登记提单放行回执');
  const check = await ProformaInvoice.findOne({ _id: row.invoiceId, organizationId: row.organizationId,
    projectId: row.projectId, accountId: row.accountId, dealId: row.dealId }).select('paidMinor payableMinor').lean();
  if (!check || check.paidMinor < check.payableMinor) throw ApiError.conflict('未确认收齐尾款，禁止申请或登记提单放行');
  const user = new Types.ObjectId(actor.id);
  if (input.action === 'request_bill') {
    row.billRequestAt = new Date();
    row.billRequestedBy = user;
  } else {
    if (!row.billRequestAt || row.billReleasedAt) throw ApiError.conflict('当前提单不处于待登记放行状态');
    row.billReleasedAt = new Date();
    row.billReleasedBy = user;
    row.billReference = input.reference;
  }
}

async function repeatDeal(row: TradeShipmentDocument, invoice: ProformaInvoiceDocument, actor: AuthUser, session: ClientSession) {
  if (!row.dispatchedAt) throw ApiError.conflict('完成实际出运后才能登记返单商机');
  if (row.repeatDealId) return;
  const scope = billingScope(actor);
  const original = await Deal.findOne({ ...scope, _id: row.dealId, accountId: row.accountId }).session(session).lean();
  if (!original) throw ApiError.notFound('原商机不存在或无权访问');
  const [created] = await Deal.create([{ ...scope, accountId: row.accountId, contactId: original.contactId,
    source: 'repeat_order', sourceKey: 'trade-shipment:' + row.id,
    title: ('返单 · ' + invoice.title).slice(0, 200), stage: 'inquiry', createdBy: actor.id,
  }], { session });
  row.repeatDealId = created._id;
}

async function resolveComplaint(row: TradeShipmentDocument, input: Extract<ShipmentAction, { action: 'resolve_complaint' }>, actor: AuthUser, session: ClientSession) {
  const complaint = row.complaints.find(entry => String(entry._id) === input.complaintId);
  if (!complaint || complaint.resolvedAt) throw ApiError.conflict('客诉已处理或不存在');
  if (input.compensation) {
    await requirePaymentReviewer(actor, session);
    complaint.compensationMinor = input.compensation.amountMinor;
    complaint.compensationReference = input.compensation.reference;
  }
  complaint.disposition = input.disposition;
  complaint.resolvedBy = new Types.ObjectId(actor.id);
  complaint.resolvedAt = new Date();
}

export async function updateTradeShipment(invoiceId: string, actor: AuthUser, input: ShipmentAction) {
  if (isReadOnly(actor)) throw ApiError.forbidden();
  const { row: invoice } = await findInvoiceForActor(invoiceId, actor, input.action === 'resolve_complaint' ? 'read' : 'sales');
  const row = await TradeShipment.findOne(scopeFor(invoice));
  if (!row) throw ApiError.notFound('出运记录不存在');
  if (input.action === 'repeat_deal' && row.repeatDealId || input.action === 'request_bill' && row.billRequestAt) return shipmentDto(row);
  const user = new Types.ObjectId(actor.id);
  const now = new Date();
  if (input.action === 'complaint') {
    const { expectedVersion: _version, ...report } = input;
    const requestDigest = createHash('sha256').update(JSON.stringify(report)).digest('hex');
    const replay = row.complaints.find(value => value.requestKey === input.requestKey);
    if (replay && replay.requestDigest === requestDigest && String(replay.reportedBy) === actor.id) return shipmentDto(row);
    if (replay) throw ApiError.conflict('客诉请求标识已用于其他记录');
    if (!row.dispatchedAt || row.complaints.length >= MAX_COMPLAINTS) throw ApiError.conflict('出运未完成或客诉已达上限');
    row.complaints.push({ _id: new Types.ObjectId(), requestKey: input.requestKey, requestDigest, category: input.category,
      description: input.description, evidence: input.evidence, reportedAt: now, reportedBy: user });
  }
  if (row.get('__v') !== input.expectedVersion) throw ApiError.conflict('出运记录已更新，请刷新');
  try {
    if (input.action === 'repeat_deal' || input.action === 'resolve_complaint') {
      const saved = await TradeShipment.db.transaction(async session => {
        const fresh = await TradeShipment.findOne({ _id: row._id, ...scopeFor(invoice) }).session(session);
        if (!fresh) throw ApiError.notFound('出运记录不存在');
        if (input.action === 'repeat_deal' && fresh.repeatDealId) return fresh;
        if (fresh.get('__v') !== input.expectedVersion) throw ApiError.conflict('出运记录已更新，请刷新');
        if (input.action === 'repeat_deal') await repeatDeal(fresh, invoice, actor, session);
        else await resolveComplaint(fresh, input, actor, session);
        return fresh.save({ session });
      });
      return shipmentDto(saved);
    }
    switch (input.action) {
      case 'schedule':
        if (row.dispatchedAt) throw ApiError.conflict('已实际出运，不能更改原船期');
        row.set(scheduleFields(input));
        break;
      case 'dispatch': {
        const departed = new Date(input.departedOn);
        if (row.dispatchedAt || departed > now) throw ApiError.conflict('出运已登记或出运日期在未来');
        row.dispatchedAt = departed;
        row.dispatchedBy = user;
        row.dispatchReference = input.reference;
        await planRestock(row, departed, input.consumptionDays);
        break;
      }
      case 'request_bill':
      case 'record_bill':
        await sealBill(row, input, actor);
        break;
      case 'complaint':
        break;
    }
    return shipmentDto(await row.save());
  } catch (error) {
    if (error instanceof MongooseError.VersionError) throw ApiError.conflict('出运记录已更新，请刷新');
    throw error;
  }
}

export async function sourceShipmentDocument(invoiceId: string, actor: AuthUser) {
  const { row: invoice } = await findInvoiceForActor(invoiceId, actor, 'read');
  const shipping = await TradeShipment.findOne(scopeFor(invoice)).lean();
  if (!shipping) throw ApiError.notFound('须先核实箱规与收发货信息');
  return { invoice, shipping, totals: totals(shipping.lines) };
}
