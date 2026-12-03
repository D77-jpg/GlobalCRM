import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAsync } from '@/hooks/use-async';
import { useI18n } from '@/i18n';
import { apiGet, apiPatch, apiPost, toErrorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { createClientId } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import type { QuotationCurrency } from '@/types';
import { billingMoney, billingSelectClass, formMinor, formValue, type Profile } from './billing-data';
import { BillingField, BillingForm } from './billing-form';

const cartonFields = ['lengthCm', 'widthCm', 'heightCm', 'pcsPerCarton', 'grossKg', 'netKg'] as const;
const complaints = ['quality', 'damage', 'shortage', 'delay', 'other'] as const;
type Carton = Record<typeof cartonFields[number], number>;
type Line = { line: number; productName: string; quantity: number; carton?: Carton; hsCode?: string };
type Complaint = { id: string; category: typeof complaints[number]; description: string; evidence?: string; resolvedAt?: string;
  disposition?: string; compensationMinor?: number; compensationReference?: string };
type Schedule = { origin?: string; destination?: string; vessel?: string; voyage?: string; etd?: string; eta?: string; inspectionReference?: string };
type Shipment = Schedule & {
  id: string; revision: number; sellerAddress: string; buyerAddress: string; lines: Line[];
  totals: { quantity: number; cartons: number; cbm: number; grossKg: number; netKg: number };
  dispatchedAt?: string; billRequestAt?: string; billReleasedAt?: string; billReference?: string;
  complaints: Complaint[]; restockExpectedAt?: string; restockDueAt?: string; restockTaskId?: string;
  restockBasis?: 'verified_usage' | 'purchase_history'; seasonalPeakMonths: number[]; repeatDealId?: string;
};
type Detail = { shipment: Shipment | null; outstandingMinor: number; draft: { lines: Line[]; destination?: string } | null };
type Mode = 'schedule' | 'dispatch' | 'record_bill' | 'complaint' | 'resolve_complaint';

function ScheduleFields({ schedule }: { schedule: Schedule }) {
  const { t } = useI18n();
  return <div className="grid gap-3 sm:grid-cols-2">
    {(['origin', 'destination', 'vessel', 'voyage', 'etd', 'eta'] as const).map(field => {
      const date = field === 'etd' || field === 'eta';
      return <BillingField key={field} label={t(`shipping.${field}`)}><Input className="min-h-11" name={field}
        type={date ? 'date' : 'text'} required={date || field === 'origin' || field === 'destination'}
        defaultValue={date ? schedule[field]?.slice(0, 10) : schedule[field]} maxLength={date ? undefined : 120} /></BillingField>;
    })}
    <BillingField label={t('shipping.inspection')}><Input className="min-h-11" name="inspectionReference" maxLength={160}
      defaultValue={schedule.inspectionReference} /></BillingField>
  </div>;
}

function readSchedule(form: FormData) {
  return { origin: formValue(form, 'origin'), destination: formValue(form, 'destination'),
    etd: formValue(form, 'etd'), eta: formValue(form, 'eta'), vessel: formValue(form, 'vessel') || undefined,
    voyage: formValue(form, 'voyage') || undefined, inspectionReference: formValue(form, 'inspectionReference') || undefined };
}

function PackingFields({ line }: { line: Line }) {
  const { t } = useI18n();
  const [manual, setManual] = useState(!line.carton);
  const name = 'packing-' + line.line + '-';
  return <div className="space-y-2 rounded-md border p-3">
    <p className="break-words font-medium">{line.productName} · {line.quantity}</p>
    {line.carton && <label className="flex min-h-11 items-center gap-2">
      <input type="checkbox" checked={manual} onChange={event => setManual(event.target.checked)} />{t('shipping.override')}
    </label>}
    {manual ? <div className="grid gap-3 sm:grid-cols-3">
      <input type="hidden" name={name + 'manual'} value="1" />
      {cartonFields.map(field => {
        const weight = field === 'grossKg' || field === 'netKg';
        return <BillingField key={field} label={t(`trade.${field}`)}><Input className="min-h-11" type="number" required
          min={field === 'pcsPerCarton' ? 1 : weight ? 0.001 : 0.01}
          step={field === 'pcsPerCarton' ? 1 : weight ? 0.001 : 0.01}
          max={field === 'pcsPerCarton' ? 1_000_000 : weight ? 10_000 : 2_000}
          name={name + field} defaultValue={line.carton?.[field]} /></BillingField>;
      })}
      <BillingField label={t('trade.hsCode')}><Input className="min-h-11" name={name + 'hsCode'} pattern="[0-9]{6,10}" defaultValue={line.hsCode} /></BillingField>
    </div> : <p className="text-muted-foreground">{t('shipping.catalog')}</p>}
  </div>;
}

function NewShipmentForm({ path, draft, refresh }: { path: string; draft: NonNullable<Detail['draft']>; refresh: () => Promise<unknown> }) {
  const { t } = useI18n();
  return <BillingForm action={t('shipping.create')} onSave={async form => {
    const packages = draft.lines.flatMap(line => {
      const name = 'packing-' + line.line + '-';
      if (!form.has(name + 'manual')) return [];
      return [{ line: line.line, hsCode: formValue(form, name + 'hsCode') || undefined,
        carton: Object.fromEntries(cartonFields.map(field => [field, Number(formValue(form, name + field))])) }];
    });
    await apiPost(path, { ...readSchedule(form), sellerAddress: formValue(form, 'sellerAddress'),
      buyerAddress: formValue(form, 'buyerAddress'), packages });
    await refresh();
  }}>
    <div className="grid gap-3 sm:grid-cols-2">
      <BillingField label={t('shipping.sellerAddress')}><Input className="min-h-11" name="sellerAddress" required maxLength={300} /></BillingField>
      <BillingField label={t('shipping.buyerAddress')}><Input className="min-h-11" name="buyerAddress" required maxLength={300} /></BillingField>
    </div>
    <ScheduleFields schedule={{ destination: draft.destination }} />
    {draft.lines.map(line => <PackingFields key={line.line} line={line} />)}
  </BillingForm>;
}

function ShipmentActionForm({ path, detail, mode, complaint, canCompensate, close, refresh }: {
  path: string; detail: Shipment; mode: Mode; complaint?: Complaint; canCompensate: boolean;
  close: () => void; refresh: () => Promise<unknown>;
}) {
  const { t } = useI18n();
  const [requestKey] = useState(createClientId);
  const [compensation, setCompensation] = useState('');
  return <BillingForm onCancel={close} onSave={async form => {
    let fields: Record<string, unknown> = {};
    switch (mode) {
      case 'schedule': fields = readSchedule(form); break;
      case 'dispatch': fields = { departedOn: formValue(form, 'departedOn'), reference: formValue(form, 'reference'),
        consumptionDays: formValue(form, 'consumptionDays') ? Number(formValue(form, 'consumptionDays')) : undefined }; break;
      case 'record_bill': fields = { reference: formValue(form, 'reference') }; break;
      case 'complaint': fields = { requestKey, category: formValue(form, 'category'), description: formValue(form, 'description'),
        evidence: formValue(form, 'evidence') || undefined }; break;
      case 'resolve_complaint': fields = { complaintId: complaint?.id, disposition: formValue(form, 'disposition'),
        ...(compensation ? { compensation: { amountMinor: formMinor(form, 'compensation'), reference: formValue(form, 'reference') } } : {}) }; break;
    }
    await apiPatch(path, { action: mode, expectedVersion: detail.revision, ...fields });
    await refresh();
    close();
  }}>
    {mode === 'schedule' && <ScheduleFields schedule={detail} />}
    {mode === 'dispatch' && <div className="grid gap-3 sm:grid-cols-2">
      <BillingField label={t('shipping.actualDate')}><Input className="min-h-11" name="departedOn" type="date" required /></BillingField>
      <BillingField label={t('shipping.dispatchReference')}><Input className="min-h-11" name="reference" required maxLength={160} /></BillingField>
      <BillingField label={t('shipping.interval')}><Input className="min-h-11" name="consumptionDays" type="number" min={1} max={1095} /></BillingField>
    </div>}
    {mode === 'record_bill' && <BillingField label={t('shipping.billReference')}><Input className="min-h-11" name="reference" required maxLength={160} /></BillingField>}
    {mode === 'complaint' && <>
      <BillingField label={t('shipping.category')}><select className={billingSelectClass} name="category">
        {complaints.map(value => <option key={value} value={value}>{t(`shipping.${value}`)}</option>)}
      </select></BillingField>
      <BillingField label={t('shipping.description')}><Textarea name="description" required maxLength={2000} /></BillingField>
      <BillingField label={t('shipping.evidence')}><Input className="min-h-11" name="evidence" maxLength={200} /></BillingField>
    </>}
    {mode === 'resolve_complaint' && <>
      <BillingField label={t('shipping.disposition')}><Textarea name="disposition" required maxLength={2000} /></BillingField>
      {canCompensate && <BillingField label={t('shipping.compensation')}><Input className="min-h-11" name="compensation" type="number"
        min="0.01" max="1000000000000" step="0.01" value={compensation} onChange={event => setCompensation(event.target.value)} /></BillingField>}
      {compensation && <BillingField label={t('shipping.compensationReference')}><Input className="min-h-11" name="reference" required maxLength={160} /></BillingField>}
    </>}
  </BillingForm>;
}

export function ShipmentPanel({ invoiceId, currency, accountId, readOnly = false, financeOnly = false }: {
  invoiceId: string; currency: QuotationCurrency; accountId?: string; readOnly?: boolean; financeOnly?: boolean;
}) {
  const { t, language } = useI18n();
  const role = useAuthStore(state => state.user?.role);
  const [edit, setEdit] = useState<{ mode: Mode; complaint?: Complaint }>();
  const [busy, setBusy] = useState(false);
  const path = '/fulfillment/invoices/' + invoiceId + '/shipment';
  const request = useAsync(() => apiGet<Detail>(path), [path]);
  const profile = useAsync(() => apiGet<Profile>('/fulfillment/payment-profile'), [path], { immediate: !readOnly && !financeOnly });
  const detail = request.data?.shipment;
  const canCompensate = financeOnly || Boolean(profile.data?.canReview);
  const write = !readOnly && !financeOnly;
  const canManage = role === 'project_admin' || role === 'admin';
  const outstanding = request.data?.outstandingMinor ?? 0;
  async function act(action: 'request_bill' | 'repeat_deal') {
    if (!detail || busy) return;
    setBusy(true);
    try { await apiPatch(path, { action, expectedVersion: detail.revision }); await request.run(); }
    catch (reason) { toast.error(toErrorMessage(reason)); }
    finally { setBusy(false); }
  }
  const date = (value?: string) => value?.slice(0, 10);
  return <section className="min-w-0 space-y-3 rounded-md border p-3 text-sm" data-no-translate aria-label={t('shipping.title')}>
    {request.loading && <p role="status">{t('common.loading')}</p>}
    {request.error && <p role="alert" className="text-destructive">{request.error}</p>}
    {!detail && request.data?.draft && write && <NewShipmentForm path={path} draft={request.data.draft} refresh={request.run} />}
    {detail && <>
      <dl className="grid gap-2 sm:grid-cols-2">
        <div><dt>{t('shipping.etd')}</dt><dd>{date(detail.etd)}</dd></div>
        <div><dt>{t('shipping.eta')}</dt><dd>{date(detail.eta)}</dd></div>
        <div><dt>{t('trade.cartonCount')}</dt><dd>{detail.totals.cartons}</dd></div>
        <div><dt>{t('trade.volume')}</dt><dd>{detail.totals.cbm}</dd></div>
        <div><dt>{t('trade.gross')}</dt><dd>{detail.totals.grossKg}</dd></div>
        <div><dt>{t('trade.net')}</dt><dd>{detail.totals.netKg}</dd></div>
      </dl>
      <p className="break-words">{detail.origin} → {detail.destination}{detail.vessel ? ' · ' + detail.vessel + ' / ' + detail.voyage : ''}</p>
      {outstanding > 0 && <p className="font-medium text-destructive" role="status">{t('shipping.unpaid')} · {billingMoney(outstanding, currency, language)}</p>}
      {detail.billReleasedAt ? <p>{t('shipping.billReleased')} · {detail.billReference}</p>
        : detail.billRequestAt && <p>{t('shipping.billRequested')}</p>}
      <div className="flex flex-wrap gap-2">
        {(['ci', 'pl'] as const).flatMap(kind => (['pdf', 'xlsx'] as const).map(format =>
          <Button key={kind + format} type="button" variant="outline" className="min-h-11" onClick={() => void downloadFile(
            path + '/document', `${kind}.${format}`, { kind, format },
          ).catch(reason => toast.error(toErrorMessage(reason)))}>{t(`shipping.${kind}`)} {format.toUpperCase()}</Button>))}
      </div>
      {write && <div className="flex flex-wrap gap-2">
        {!detail.dispatchedAt ? <>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setEdit({ mode: 'schedule' })}>{t('shipping.schedule')}</Button>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setEdit({ mode: 'dispatch' })}>{t('shipping.dispatch')}</Button>
        </> : <>
          {!detail.billRequestAt && <Button type="button" variant="outline" className="min-h-11" disabled={outstanding > 0 || busy}
            onClick={() => void act('request_bill')}>{t('shipping.requestBill')}</Button>}
          {detail.billRequestAt && !detail.billReleasedAt && canManage && <Button type="button" variant="outline" className="min-h-11" disabled={outstanding > 0}
            onClick={() => setEdit({ mode: 'record_bill' })}>{t('shipping.recordBill')}</Button>}
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setEdit({ mode: 'complaint' })}>{t('shipping.report')}</Button>
          {!detail.repeatDealId && <Button type="button" variant="outline" className="min-h-11" disabled={busy}
            onClick={() => void act('repeat_deal')}>{t('shipping.repeat')}</Button>}
          {detail.repeatDealId && accountId && <Link className="inline-flex min-h-11 items-center text-primary underline"
            to={`/customers/${accountId}?deals=1&deal=${detail.repeatDealId}#account-deals`}>{t('shipping.openRepeat')}</Link>}
        </>}
      </div>}
      {detail.complaints.length > 0 && <section className="space-y-2 border-t pt-3" aria-label={t('shipping.complaints')}>
        {detail.complaints.map(complaint => <div key={complaint.id} className="space-y-1 break-words">
          <p>{t(`shipping.${complaint.category}`)} · {complaint.description}</p>
          {complaint.evidence && <p className="text-muted-foreground">{complaint.evidence}</p>}
          {complaint.disposition && <p>{complaint.disposition}</p>}
          {complaint.compensationMinor !== undefined && <p>{t('shipping.compensation')} {billingMoney(complaint.compensationMinor, currency, language)} · {complaint.compensationReference}</p>}
          {!complaint.resolvedAt && (write || canCompensate) && <Button type="button" variant="outline" className="min-h-11" onClick={() => setEdit({ mode: 'resolve_complaint', complaint })}>{t('shipping.resolve')}</Button>}
        </div>)}
      </section>}
      {edit && <div className="rounded-md border p-3"><ShipmentActionForm key={edit.mode + (edit.complaint?.id ?? '')} path={path}
        detail={detail} mode={edit.mode} complaint={edit.complaint} canCompensate={canCompensate}
        refresh={request.run} close={() => setEdit(undefined)} /></div>}
      {detail.restockExpectedAt && detail.restockBasis && <p>{t('shipping.restockExpected')} {date(detail.restockExpectedAt)} · {t(`shipping.${detail.restockBasis}`)}
        {' · '}{t('shipping.restockDue')} {date(detail.restockDueAt)}{detail.restockTaskId ? ' · ' + t('shipping.restockTask') : ''}</p>}
      {!!detail.seasonalPeakMonths.length && <p>{t('shipping.season')} {detail.seasonalPeakMonths.join(', ')}</p>}
    </>}
  </section>;
}
