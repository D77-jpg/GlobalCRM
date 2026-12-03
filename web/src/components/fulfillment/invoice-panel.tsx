import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAsync } from '@/hooks/use-async';
import { useI18n } from '@/i18n';
import { apiGet, apiPost, toErrorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import type { Paginated, QuotationCurrency } from '@/types';
import { billingMoney, billingSelectClass, formValue, type Invoice, type Payment, type Profile } from './billing-data';
import { BillingField, BillingForm } from './billing-form';
import { ShipmentPanel } from './shipment-panel';

type ApprovedQuote = { id: string; quotationNo: string; title: string; version: number; currency: QuotationCurrency };
type QualifiedSample = { id: string; title: string; currency: QuotationCurrency; feeConfirmedAt?: string;
  creditMinimumQuantity?: number; creditedPiId?: string; versions: { confirmedAt?: string }[] };
const billing = '/fulfillment';

function CreateInvoice({ root, samplePath, refresh, close }: {
  root: string; samplePath: string; refresh: () => Promise<unknown>; close: () => void;
}) {
  const { t } = useI18n();
  const [quotePage, setQuotePage] = useState(1);
  const [quoteId, setQuoteId] = useState('');
  const quotes = useAsync(() => apiGet<Paginated<ApprovedQuote>>(root + '/invoice-quotes', { params: { page: quotePage, limit: 20 } }), [root, quotePage]);
  const config = useAsync(() => apiGet<Profile>(billing + '/payment-profile'), [root]);
  const samples = useAsync(() => apiGet<Paginated<QualifiedSample>>(samplePath, { params: { page: 1, limit: 100 } }), [samplePath]);
  const quote = quotes.data?.items.find(value => value.id === quoteId);
  const templates = config.data?.templates.filter(row => row.currency === quote?.currency) ?? [];
  const candidates = samples.data?.items.filter(row => row.currency === quote?.currency && row.feeConfirmedAt &&
    row.creditMinimumQuantity && !row.creditedPiId && row.versions.at(-1)?.confirmedAt) ?? [];
  return <BillingForm action={t('fulfillment.newInvoice')} onCancel={close} disabled={!quote || !templates.length} onSave={async fields => {
    if (!quote || !config.data) return;
    const choice = formValue(fields, 'sample');
    await apiPost(root + '/invoices', {
      quotationId: quote.id, quotationVersion: quote.version,
      templateKey: formValue(fields, 'template'), templateVersion: config.data.version,
      ...(choice === 'auto' ? {} : { sampleId: choice || null }),
    });
    await refresh();
    close();
  }}>
    {(quotes.loading || config.loading) && <p role="status">{t('common.loading')}</p>}
    {(quotes.error || config.error || samples.error) && <p role="alert" className="text-destructive">{quotes.error || config.error || samples.error}</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <BillingField label={t('fulfillment.quotes')}><select className={billingSelectClass} required value={quoteId} onChange={event => setQuoteId(event.target.value)}>
        <option value="">{t('account.unset')}</option>
        {quotes.data?.items.map(row => <option key={row.id} value={row.id}>{row.quotationNo} · {row.title}</option>)}
      </select></BillingField>
      <BillingField label={t('fulfillment.template')}><select key={quoteId} className={billingSelectClass} required name="template" disabled={!templates.length}>
        {templates.map(row => <option key={row.key} value={row.key}>{row.label}</option>)}
      </select></BillingField>
    </div>
    {quotes.data && !quotes.data.items.length && <p>{t('fulfillment.noQuotes')}</p>}
    {quote && !templates.length && <p>{t('fulfillment.noProfile')}</p>}
    {quotes.data && quotes.data.totalPages > 1 && <div className="flex gap-2">
      <Button type="button" variant="outline" className="min-h-11" disabled={!quotes.data.hasPrev} onClick={() => { setQuoteId(''); setQuotePage(quotePage - 1); }}>{t('account.previous')}</Button>
      <Button type="button" variant="outline" className="min-h-11" disabled={!quotes.data.hasNext} onClick={() => { setQuoteId(''); setQuotePage(quotePage + 1); }}>{t('account.next')}</Button>
    </div>}
    <BillingField label={t('fulfillment.sample')}><select key={quoteId} className={billingSelectClass} name="sample">
      <option value="auto">{t('fulfillment.autoCredit')}</option>
      <option value="">{t('fulfillment.noCredit')}</option>
      {candidates.map(sample => <option key={sample.id} value={sample.id}>{sample.title}</option>)}
    </select></BillingField>
  </BillingForm>;
}

function fileBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.readAsDataURL(file);
  });
}

function InvoiceReceipts({ row, readOnly }: { row: Invoice; readOnly: boolean }) {
  const { t, language } = useI18n();
  const [upload, setUpload] = useState(false);
  const [page, setPage] = useState(1);
  const path = billing + '/invoices/' + row.id + '/payments';
  const payments = useAsync(() => apiGet<Paginated<Payment>>(path, { params: { page, limit: 10 } }), [path, page]);
  return <section className="space-y-2 rounded-md border p-3" aria-label={t('fulfillment.slips')}>
    {!readOnly && <Button type="button" variant="outline" className="min-h-11" onClick={() => setUpload(!upload)}>{t('fulfillment.submitSlip')}</Button>}
    {upload && <BillingForm action={t('fulfillment.submitSlip')} onCancel={() => setUpload(false)} onSave={async fields => {
      const file = fields.get('slip');
      if (!(file instanceof File) || !file.size || file.size > 8 * 1024 * 1024) throw new Error(t('fulfillment.slipFile'));
      await apiPost(path, { reference: formValue(fields, 'reference'), base64: await fileBase64(file) });
      if (page === 1) await payments.run();
      else setPage(1);
      setUpload(false);
    }}>
      <BillingField label={t('fulfillment.reference')}><Input name="reference" maxLength={100} className="min-h-11" required /></BillingField>
      <BillingField label={t('fulfillment.slipFile')}><Input name="slip" type="file" accept="application/pdf,image/jpeg,image/png" required className="min-h-11" /></BillingField>
    </BillingForm>}
    {payments.loading && <p role="status">{t('common.loading')}</p>}
    {payments.error && <p role="alert" className="text-destructive">{payments.error}</p>}
    {payments.data?.items.length === 0 && <p>{t('fulfillment.noReceipts')}</p>}
    {payments.data?.items.map(receipt => <div key={receipt.id} className="flex flex-wrap items-center gap-2 break-all border-t py-2">
      <p>{receipt.reference} · {t(`fulfillment.${receipt.status}`)}{receipt.netInvoiceMinor !== undefined ? ' · ' + billingMoney(receipt.netInvoiceMinor, row.currency, language) : ''}</p>
      <Button type="button" variant="outline" className="min-h-11" onClick={() => void downloadFile(
        billing + '/payments/' + receipt.id + '/slip', 'payment-slip',
      ).catch(reason => toast.error(toErrorMessage(reason)))}>{t('fulfillment.downloadSlip')}</Button>
      {receipt.reviewNote && <p className="w-full break-words text-muted-foreground">{receipt.reviewNote}</p>}
    </div>)}
    {payments.data && payments.data.totalPages > 1 && <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" className="min-h-11" disabled={!payments.data.hasPrev} onClick={() => setPage(page - 1)}>{t('account.previous')}</Button>
      <Button type="button" variant="outline" className="min-h-11" disabled={!payments.data.hasNext} onClick={() => setPage(page + 1)}>{t('account.next')}</Button>
    </div>}
  </section>;
}

export function InvoicePanel({ accountId, dealId, readOnly }: { accountId: string; dealId: string; readOnly: boolean }) {
  const { t, language } = useI18n();
  const [issue, setIssue] = useState(false);
  const [openId, setOpenId] = useState('');
  const [shipmentId, setShipmentId] = useState('');
  const [page, setPage] = useState(1);
  const route = `/accounts/${accountId}/deals/${dealId}`;
  const root = billing + route;
  const invoices = useAsync(() => apiGet<Paginated<Invoice>>(root + '/invoices', { params: { page, limit: 10 } }), [root, page]);
  async function refresh() {
    if (page === 1) await invoices.run();
    else setPage(1);
  }
  return <section className="min-w-0 space-y-3 border-t pt-3" data-no-translate aria-label={t('fulfillment.invoices')}>
    {!readOnly && <Button type="button" className="min-h-11" onClick={() => setIssue(true)}>{t('fulfillment.newInvoice')}</Button>}
    {issue && <div className="rounded-md border p-3"><CreateInvoice root={root} samplePath={route + '/samples'} refresh={refresh} close={() => setIssue(false)} /></div>}
    {invoices.loading && <p role="status">{t('common.loading')}</p>}
    {invoices.error && <p role="alert" className="text-destructive">{invoices.error}</p>}
    {invoices.data?.items.length === 0 && <p>{t('fulfillment.none')}</p>}
    {invoices.data?.items.map(row => {
      const money = (value: number) => billingMoney(value, row.currency, language);
      const download = (kind: 'proforma' | 'contract') => void downloadFile(
        billing + '/invoices/' + row.id + '/pdf', row.invoiceNo + '.pdf', { kind },
      ).catch(reason => toast.error(toErrorMessage(reason)));
      return <div key={row.id} className="space-y-2 rounded-md border p-3">
        <p className="break-words font-semibold">{row.invoiceNo} · {row.title}</p>
        <dl className="grid gap-1 sm:grid-cols-2">
          <div><dt>{t('fulfillment.payable')}</dt><dd>{money(row.payableMinor)}</dd></div>
          <div><dt>{t('fulfillment.outstanding')}</dt><dd>{money(row.outstandingMinor)}</dd></div>
          <div><dt>{t('fulfillment.deposit')}</dt><dd>{money(row.depositPaidMinor)} / {money(row.depositDueMinor)}</dd></div>
          <div><dt>{t('fulfillment.balance')}</dt><dd>{money(row.balancePaidMinor)} / {money(row.balanceDueMinor)}</dd></div>
        </dl>
        {row.sampleCreditMinor > 0 && <p>{t('fulfillment.sample')} {money(row.sampleCreditMinor)}</p>}
        {row.excessMinor > 0 && <p>{t('fulfillment.excess')} {money(row.excessMinor)}</p>}
        {row.realizedMarginMinor !== undefined && <p>{t('fulfillment.margin')} {row.realizedMarginMinor === null ? t('fulfillment.marginPending') : money(row.realizedMarginMinor)}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="min-h-11" onClick={() => download('proforma')}>{t('fulfillment.downloadPi')}</Button>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => download('contract')}>{t('fulfillment.downloadContract')}</Button>
          <Button type="button" variant="outline" className="min-h-11" aria-expanded={openId === row.id}
            onClick={() => { setOpenId(openId === row.id ? '' : row.id); void invoices.run(); }}>{t('fulfillment.slips')}</Button>
          <Button type="button" variant="outline" className="min-h-11" aria-expanded={shipmentId === row.id}
            onClick={() => setShipmentId(shipmentId === row.id ? '' : row.id)}>{t('shipping.title')}</Button>
        </div>
        {openId === row.id && <InvoiceReceipts row={row} readOnly={readOnly} />}
        {shipmentId === row.id && <ShipmentPanel invoiceId={row.id} currency={row.currency} accountId={accountId} readOnly={readOnly} />}
      </div>;
    })}
    {invoices.data && invoices.data.totalPages > 1 && <div className="flex gap-2">
      <Button type="button" variant="outline" className="min-h-11" disabled={!invoices.data.hasPrev} onClick={() => setPage(page - 1)}>{t('account.previous')}</Button>
      <Button type="button" variant="outline" className="min-h-11" disabled={!invoices.data.hasNext} onClick={() => setPage(page + 1)}>{t('account.next')}</Button>
    </div>}
  </section>;
}
