import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { QUOTATION_CURRENCY_VALUES } from '@/constants';
import { useAsync } from '@/hooks/use-async';
import { useI18n } from '@/i18n';
import { apiGet, apiPost, apiPut, toErrorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { createClientId } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import type { Paginated } from '@/types';
import {
  billingMoney, billingSelectClass, creditModes, formMinor, formValue, paymentMethods, paymentStates,
  type Invoice, type Payment, type Profile,
} from './billing-data';
import { BillingField, BillingForm } from './billing-form';
import { ShipmentPanel } from './shipment-panel';

const billing = '/fulfillment';

function ProfileEditor({ profile, reload }: { profile: Profile; reload: () => Promise<unknown> }) {
  const { t } = useI18n();
  const [templates, setTemplates] = useState(profile.templates);
  return <BillingForm onSave={async fields => {
    await apiPut(billing + '/payment-profile', {
      expectedVersion: profile.version, reviewerIds: fields.getAll('reviewer'),
      templates: templates.map((row, index) => ({
        key: row.key, label: formValue(fields, 'label-' + index), method: formValue(fields, 'method-' + index),
        currency: formValue(fields, 'currency-' + index), paymentInstructions: formValue(fields, 'instructions-' + index),
        sampleCreditMode: formValue(fields, 'credit-' + index), depositBps: formMinor(fields, 'deposit-' + index),
      })),
    });
    await reload();
    toast.success(t('common.save'));
  }}>
    <fieldset className="space-y-1 rounded-md border p-3">
      <legend className="px-1 font-medium">{t('fulfillment.reviewers')}</legend>
      <div className="grid gap-x-4 sm:grid-cols-2">
        {profile.users?.map(user => <label key={user.id} className="flex min-h-11 items-center gap-2">
          <input type="checkbox" name="reviewer" value={user.id} defaultChecked={profile.reviewerIds?.includes(user.id)} />
          <span className="break-words">{user.name}</span>
        </label>)}
      </div>
      <p className="text-sm text-muted-foreground">{t('fulfillment.separate')}</p>
    </fieldset>
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{t('fulfillment.templates')}</h3>
        <Button type="button" variant="outline" className="min-h-11" disabled={templates.length >= 30} onClick={() => {
          setTemplates([...templates, { key: createClientId(), label: '', method: 'bank_transfer',
            currency: 'USD', depositBps: 0, sampleCreditMode: 'before_split' }]);
        }}>{t('fulfillment.addTemplate')}</Button>
      </div>
      {templates.map((row, index) => <div key={row.key} className="space-y-3 rounded-md border p-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <BillingField label={t('fulfillment.templateLabel')}><Input className="min-h-11" name={'label-' + index} defaultValue={row.label} required maxLength={120} /></BillingField>
          <BillingField label={t('fulfillment.method')}><select className={billingSelectClass} name={'method-' + index} defaultValue={row.method}>
            {paymentMethods.map(method => <option key={method} value={method}>{t(`fulfillment.${method}`)}</option>)}
          </select></BillingField>
          <BillingField label={t('account.currency')}><select className={billingSelectClass} name={'currency-' + index} defaultValue={row.currency}>
            {QUOTATION_CURRENCY_VALUES.map(currency => <option key={currency}>{currency}</option>)}
          </select></BillingField>
          <BillingField label={t('fulfillment.depositRate')}><Input className="min-h-11" name={'deposit-' + index} type="number" required min={0} max={100} step={0.01} defaultValue={row.label ? row.depositBps / 100 : undefined} /></BillingField>
        </div>
        <BillingField label={t('fulfillment.creditMode')}><select className={billingSelectClass} name={'credit-' + index} required defaultValue={row.label ? row.sampleCreditMode : ''}>
          <option value="">{t('account.unset')}</option>
          {creditModes.map(mode => <option key={mode} value={mode}>{t(`fulfillment.${mode}`)}</option>)}
        </select></BillingField>
        <BillingField label={t('fulfillment.instructions')}><Textarea name={'instructions-' + index} rows={4} defaultValue={row.paymentInstructions} required maxLength={1200} /></BillingField>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => setTemplates(templates.filter(item => item.key !== row.key))}>{t('common.delete')}</Button>
      </div>)}
    </div>
  </BillingForm>;
}

function ReceiptReview({ receipt, close, refresh }: { receipt: Payment; close: () => void; refresh: () => Promise<unknown> }) {
  const { t, language } = useI18n();
  const [decision, setDecision] = useState<'confirmed' | 'rejected'>('confirmed');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<string>(receipt.invoice?.currency ?? 'USD');
  const invoiceCurrency = receipt.invoice?.currency;
  return <BillingForm action={t('fulfillment.review')} onCancel={close} onSave={async fields => {
    const note = formValue(fields, 'note');
    const cost = formValue(fields, 'actualCost');
    const result = await apiPost<{ receipt: Payment; invoice: Invoice }>(billing + '/payments/' + receipt.id + '/review',
      decision === 'rejected' ? { decision, note } : {
        decision, currency, grossMinor: formMinor(fields, 'gross'), feeMinor: formMinor(fields, 'fee'),
        rateToInvoice: currency === invoiceCurrency ? '1' : formValue(fields, 'rate'), note: note || undefined,
        ...(cost ? { actualCost: { amountMinor: formMinor(fields, 'actualCost'), reference: formValue(fields, 'costReference') } } : {}),
      });
    await refresh();
    if (result.invoice.realizedMarginMinor != null) {
      toast.success(t('fulfillment.margin') + ' ' + billingMoney(result.invoice.realizedMarginMinor, result.invoice.currency, language));
    }
    close();
  }}>
    <BillingField label={t('fulfillment.outcome')}><select className={billingSelectClass} value={decision}
      onChange={event => setDecision(event.target.value as typeof decision)}>
      <option value="confirmed">{t('fulfillment.confirmed')}</option><option value="rejected">{t('fulfillment.rejected')}</option>
    </select></BillingField>
    {decision === 'confirmed' && <div className="grid gap-3 sm:grid-cols-2">
      <BillingField label={t('fulfillment.receivedCurrency')}><select className={billingSelectClass} value={currency} onChange={event => setCurrency(event.target.value)}>
        {QUOTATION_CURRENCY_VALUES.map(value => <option key={value}>{value}</option>)}
      </select></BillingField>
      <BillingField label={t('fulfillment.gross')}><Input className="min-h-11" name="gross" type="number" min="0.01" max="1000000000000" step="0.01" required /></BillingField>
      <BillingField label={t('fulfillment.fee')}><Input className="min-h-11" name="fee" type="number" min="0" max="1000000000000" step="0.01" required defaultValue="0" /></BillingField>
      {currency !== invoiceCurrency && <BillingField label={t('fulfillment.fx')}><Input className="min-h-11" name="rate" inputMode="decimal" required maxLength={16} /></BillingField>}
      <BillingField label={t('fulfillment.cost')}><Input className="min-h-11" name="actualCost" type="number" min="0" max="1000000000000" step="0.01" value={amount} onChange={event => setAmount(event.target.value)} /></BillingField>
      {amount && <BillingField label={t('fulfillment.costReference')}><Input className="min-h-11" name="costReference" maxLength={160} required /></BillingField>}
    </div>}
    <BillingField label={t('fulfillment.note')}><Textarea name="note" rows={2} maxLength={500} required={decision === 'rejected'} /></BillingField>
  </BillingForm>;
}

function ProjectReceipts() {
  const { t, language } = useI18n();
  const userId = useAuthStore(state => state.user?.id);
  const [status, setStatus] = useState<typeof paymentStates[number]>('pending');
  const [page, setPage] = useState(1);
  const [reviewing, setReviewing] = useState('');
  const [shipping, setShipping] = useState('');
  const receipts = useAsync(() => apiGet<Paginated<Payment>>(billing + '/payments', { params: { status, page, limit: 20 } }), [status, page]);
  return <div className="space-y-3">
    <BillingField label={t('fulfillment.slips')}><select className={billingSelectClass} value={status} onChange={event => {
      setReviewing(''); setShipping(''); setPage(1); setStatus(event.target.value as typeof status);
    }}>
      {paymentStates.map(state => <option key={state} value={state}>{t(`fulfillment.${state}`)}</option>)}
    </select></BillingField>
    {receipts.loading && <p role="status">{t('common.loading')}</p>}
    {receipts.error && <p role="alert" className="text-destructive">{receipts.error}</p>}
    {receipts.data?.items.length === 0 && <p>{t('fulfillment.noReceipts')}</p>}
    {receipts.data?.items.map(receipt => <article key={receipt.id} className="space-y-2 rounded-md border p-3">
      <p className="break-all font-medium">{receipt.reference} · {receipt.invoice?.number}</p>
      {receipt.invoice && <p className="break-words">{receipt.invoice.buyer} · {t('fulfillment.outstanding')} {billingMoney(
        Math.max(0, receipt.invoice.payableMinor - receipt.invoice.paidMinor), receipt.invoice.currency, language,
      )}</p>}
      {receipt.grossMinor !== undefined && receipt.currency && <p>{t('fulfillment.gross')} {billingMoney(receipt.grossMinor, receipt.currency, language)}
        {' · '}{t('fulfillment.fee')} {billingMoney(receipt.feeMinor ?? 0, receipt.currency, language)}{' · '}{receipt.rateToInvoice}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="min-h-11" onClick={() => void downloadFile(
          billing + '/payments/' + receipt.id + '/slip', 'payment-slip',
        ).catch(reason => toast.error(toErrorMessage(reason)))}>{t('fulfillment.downloadSlip')}</Button>
        {status === 'pending' && receipt.submittedBy !== userId && receipt.invoice && <Button type="button" className="min-h-11"
          onClick={() => setReviewing(receipt.id)}>{t('fulfillment.review')}</Button>}
        {receipt.invoice && <Button type="button" variant="outline" className="min-h-11" aria-expanded={shipping === receipt.id}
          onClick={() => setShipping(shipping === receipt.id ? '' : receipt.id)}>{t('shipping.title')}</Button>}
      </div>
      {status === 'pending' && receipt.submittedBy === userId && <p className="text-muted-foreground">{t('fulfillment.separate')}</p>}
      {reviewing === receipt.id && <ReceiptReview receipt={receipt} close={() => setReviewing('')} refresh={async () => {
        if (page > 1 && receipts.data?.items.length === 1) setPage(page - 1);
        else await receipts.run();
      }} />}
      {shipping === receipt.id && receipt.invoice && <ShipmentPanel invoiceId={receipt.invoiceId} currency={receipt.invoice.currency} financeOnly />}
    </article>)}
    {receipts.data && receipts.data.totalPages > 1 && <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" className="min-h-11" disabled={!receipts.data.hasPrev} onClick={() => setPage(page - 1)}>{t('account.previous')}</Button>
      <Button type="button" variant="outline" className="min-h-11" disabled={!receipts.data.hasNext} onClick={() => setPage(page + 1)}>{t('account.next')}</Button>
    </div>}
  </div>;
}

export function ProjectBillingDialog() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<'setup' | 'slips'>();
  const profile = useAsync(() => apiGet<Profile>(billing + '/payment-profile'), [open], { immediate: open });
  const current = profile.data;
  const mode = section === 'setup' && current?.canManage ? 'setup'
    : section === 'slips' && current?.canReview ? 'slips' : current?.canReview ? 'slips' : 'setup';
  return <Dialog open={open} onOpenChange={setOpen}>
    <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>{t('fulfillment.workspace')}</Button>
    <DialogContent className="w-[calc(100vw_-_2rem)] max-w-3xl" data-no-translate>
      <DialogHeader>
        <DialogTitle>{t('fulfillment.workspace')}</DialogTitle>
        <DialogDescription>{t('fulfillment.separate')}</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-3">
        {profile.loading && <p role="status">{t('common.loading')}</p>}
        {profile.error && <p role="alert" className="text-destructive">{profile.error}</p>}
        {current?.canManage && current.canReview && <div className="flex flex-wrap gap-2">
          <Button type="button" variant={mode === 'setup' ? 'default' : 'outline'} className="min-h-11" onClick={() => setSection('setup')}>{t('fulfillment.setup')}</Button>
          <Button type="button" variant={mode === 'slips' ? 'default' : 'outline'} className="min-h-11" onClick={() => setSection('slips')}>{t('fulfillment.slips')}</Button>
        </div>}
        {current?.canManage && mode === 'setup' && <ProfileEditor key={current.version} profile={current} reload={profile.run} />}
        {current?.canReview && mode === 'slips' && <ProjectReceipts />}
        {current && !current.canManage && !current.canReview && <p>{t('fulfillment.noPermissions')}</p>}
      </DialogBody>
    </DialogContent>
  </Dialog>;
}
