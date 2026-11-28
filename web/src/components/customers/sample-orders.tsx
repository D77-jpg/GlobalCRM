import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { QUOTATION_CURRENCY_VALUES } from '@/constants';
import { useAsync } from '@/hooks/use-async';
import { useI18n } from '@/i18n';
import { apiGet, apiPatch, apiPost, toErrorMessage } from '@/lib/api';
import { createClientId } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import type { Paginated, QuotationCurrency } from '@/types';

const carriers = { dhl: 'DHL Express', fedex: 'FedEx', ups: 'UPS' };
const shipmentStatuses = ['in_transit', 'exception', 'delivered'] as const;
const selectClass = 'min-h-11 w-full rounded-md border bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring';
type Version = {
  number: number; specifications: string; artworkVersion: string; confirmedAt?: string;
  confirmationReference?: string; reminderAt?: string; draftId?: string;
  shipment?: { carrier: keyof typeof carriers; trackingNumber: string;
    status: 'shipped' | typeof shipmentStatuses[number]; shippedAt: string; deliveredAt?: string; eventAt: string };
};
type Sample = {
  id: string; title: string; kind: 'custom' | 'preproduction'; revision: number; feeMinor: number;
  currency: QuotationCurrency; creditMinimumQuantity?: number; feeConfirmedAt?: string;
  creditedPiId?: string; reminderDueAt?: string; versions: Version[];
};
type Edit = { action: 'create' } | { action: 'revise' | 'ship' | 'tracking' | 'confirm' | 'fee'; sample: Sample };

function Field({ title, children }: { title: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1 text-sm">{title}{children}</label>;
}

function Editor({ path, edit, close, reload }: {
  path: string; edit: Edit; close: () => void; reload: () => Promise<unknown>;
}) {
  const { t } = useI18n();
  const [requestKey] = useState(createClientId);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const current = edit.action !== 'create' ? edit.sample.versions.at(-1) : undefined;
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const value = (key: string) => String(values.get(key) ?? '').trim();
    setError('');
    setBusy(true);
    try {
      const specification = { specifications: value('specifications'), artworkVersion: value('artworkVersion') };
      if (edit.action === 'create') {
        const minimum = value('creditMinimumQuantity');
        await apiPost(path, {
          ...specification, title: value('title'), kind: value('kind'), currency: value('currency'),
          feeMinor: Math.round(Number(value('fee')) * 100), requestKey,
          ...(minimum ? { creditMinimumQuantity: Number(minimum) } : {}),
        });
      } else {
        const base = { action: edit.action, expectedVersion: edit.sample.revision };
        let fields;
        switch (edit.action) {
          case 'revise': fields = specification; break;
          case 'ship': fields = { carrier: value('carrier'), trackingNumber: value('trackingNumber'),
            shippedAt: new Date(value('shippedAt')).toISOString() }; break;
          case 'tracking': fields = { trackingNumber: current?.shipment?.trackingNumber, status: value('status'),
            eventAt: new Date(value('eventAt')).toISOString() }; break;
          case 'confirm':
          case 'fee': fields = { reference: value('reference') }; break;
        }
        await apiPatch(path + '/' + edit.sample.id, { ...base, ...fields });
      }
      await reload();
      close();
    } catch (reason) {
      setError(toErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  }
  return <form className="space-y-3 rounded-md border p-3" onSubmit={event => void save(event)}>
    <fieldset className="grid gap-3 sm:grid-cols-2" disabled={busy}>
      {edit.action === 'create' && <>
        <Field title={t('samples.name')}><Input className="min-h-11" name="title" required maxLength={160} /></Field>
        <Field title={t('samples.kind')}><select className={selectClass} name="kind">
          <option value="custom">{t('samples.custom')}</option><option value="preproduction">{t('samples.preproduction')}</option>
        </select></Field>
      </>}
      {(edit.action === 'create' || edit.action === 'revise') && <>
        <Field title={t('samples.specification')}><Textarea name="specifications" required rows={2} maxLength={2000} defaultValue={current?.specifications} /></Field>
        <Field title={t('samples.artwork')}><Input className="min-h-11" name="artworkVersion" required maxLength={160} /></Field>
      </>}
      {edit.action === 'create' && <>
        <Field title={t('samples.fee')}><Input className="min-h-11" name="fee" type="number" required min={0} max={1000000000} step="0.01" defaultValue="0" /></Field>
        <Field title={t('account.currency')}><select className={selectClass} name="currency" defaultValue="USD">
          {QUOTATION_CURRENCY_VALUES.map(currency => <option key={currency}>{currency}</option>)}
        </select></Field>
        <Field title={t('samples.creditMinimum')}><Input className="min-h-11" name="creditMinimumQuantity" type="number" min={1} max={1000000000} step={1} /></Field>
      </>}
      {edit.action === 'ship' && <>
        <Field title={t('samples.carrier')}><select className={selectClass} name="carrier">
          {Object.entries(carriers).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></Field>
        <Field title={t('samples.trackingNumber')}><Input className="min-h-11" name="trackingNumber" required pattern="[A-Za-z0-9]{4,40}" /></Field>
        <Field title={t('samples.shippedAt')}><Input className="min-h-11" name="shippedAt" type="datetime-local" required /></Field>
      </>}
      {edit.action === 'tracking' && <>
        <Field title={t('samples.trackingStatus')}><select className={selectClass} name="status">
          {shipmentStatuses.map(status => <option key={status} value={status}>{t(`samples.${status}`)}</option>)}
        </select></Field>
        <Field title={t('samples.eventAt')}><Input className="min-h-11" name="eventAt" type="datetime-local" required /></Field>
      </>}
      {(edit.action === 'confirm' || edit.action === 'fee') && <Field title={t(edit.action === 'fee' ? 'samples.feeReference' : 'samples.confirmation')}>
        <Input className="min-h-11" name="reference" maxLength={edit.action === 'fee' ? 160 : 200} required />
      </Field>}
    </fieldset>
    {error && <p className="text-destructive" role="alert">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" className="min-h-11" loading={busy}>{t('common.save')}</Button>
      <Button type="button" className="min-h-11" variant="outline" disabled={busy} onClick={close}>{t('common.cancel')}</Button>
    </div>
  </form>;
}

function VersionDetails({ version }: { version: Version }) {
  const { t } = useI18n();
  const shipment = version.shipment;
  return <div className="space-y-1">
    <p className="font-medium">v{version.number} · {version.artworkVersion} · {t(`samples.${version.confirmedAt ? 'confirmed' : shipment?.status ?? 'pending'}`)}</p>
    <p className="whitespace-pre-wrap">{version.specifications}</p>
    {shipment && <p>{carriers[shipment.carrier]} · {shipment.trackingNumber} · {new Date(shipment.eventAt).toLocaleString()}</p>}
    {version.confirmationReference && <p>{version.confirmationReference}</p>}
  </div>;
}

export function SampleOrders({ accountId, dealId, readOnly }: { accountId: string; dealId: string; readOnly: boolean }) {
  const { t, language } = useI18n();
  const role = useAuthStore(state => state.user?.role);
  const [page, setPage] = useState(1);
  const [edit, setEdit] = useState<Edit>();
  const path = `/accounts/${accountId}/deals/${dealId}/samples`;
  const orders = useAsync(() => apiGet<Paginated<Sample>>(path, { params: { page, limit: 10 } }), [path, page]);
  const editor = edit && <Editor key={edit.action === 'create' ? 'new' : edit.sample.id + ':' + edit.action}
    path={path} edit={edit} close={() => setEdit(undefined)} reload={orders.run} />;
  return <section className="min-w-0 space-y-3 border-t pt-3 text-sm" data-no-translate aria-label={t('samples.title')}>
    {!readOnly && <Button type="button" size="sm" className="min-h-11" onClick={() => setEdit({ action: 'create' })}>{t('samples.new')}</Button>}
    {edit?.action === 'create' && editor}
    {orders.loading && <p role="status">{t('common.loading')}</p>}
    {orders.error && <p role="alert" className="text-destructive">{orders.error}</p>}
    {orders.data?.items.length === 0 && <p>{t('samples.empty')}</p>}
    {orders.data?.items.map(sample => {
      const current = sample.versions.at(-1);
      if (!current) return null;
      const shipped = Boolean(current.shipment);
      const delivered = current.shipment?.status === 'delivered';
      const mayRevise = !sample.creditedPiId && (!shipped || delivered || current.shipment?.status === 'exception');
      const format = new Intl.NumberFormat(language, { style: 'currency', currency: sample.currency });
      const channel = sample.creditedPiId ? 'credited' : sample.feeConfirmedAt ? 'feePaid' : 'feeDue';
      return <article className="space-y-2 break-words rounded-md border p-3" key={sample.id}>
        <h4 className="font-semibold">{sample.title} · {t(`samples.${sample.kind}`)}</h4>
        <VersionDetails version={current} />
        <p>{t('samples.fee')} {format.format(sample.feeMinor / 100)}{sample.feeMinor > 0 ? ' · ' + t(`samples.${channel}`) : ''}</p>
        {sample.creditMinimumQuantity && <p>{t('samples.creditMinimum')} {sample.creditMinimumQuantity}</p>}
        {sample.reminderDueAt && !current.reminderAt && <p>{t('samples.reminderDue')} {new Date(sample.reminderDueAt).toLocaleString()}</p>}
        {current.reminderAt && <p>{t('samples.reminded')}</p>}
        {current.draftId && <a className="text-primary underline" href={`/customers/${accountId}#letters`}>{t('samples.reviewDraft')}</a>}
        {sample.versions.length > 1 && <details>
          <summary className="min-h-11 cursor-pointer py-3">{t('samples.history')}</summary>
          <div className="space-y-3">{sample.versions.slice(0, -1).reverse().map(version => <VersionDetails key={version.number} version={version} />)}</div>
        </details>}
        {!readOnly && <div className="flex flex-wrap gap-2">
          {mayRevise && <Button type="button" variant="outline" className="min-h-11" onClick={() => setEdit({ action: 'revise', sample })}>{t('samples.addVersion')}</Button>}
          {!shipped && <Button type="button" variant="outline" className="min-h-11" onClick={() => setEdit({ action: 'ship', sample })}>{t('samples.ship')}</Button>}
          {shipped && !delivered && <Button type="button" variant="outline" className="min-h-11" onClick={() => setEdit({ action: 'tracking', sample })}>{t('samples.tracking')}</Button>}
          {delivered && !current.confirmedAt && <Button type="button" variant="outline" className="min-h-11" onClick={() => setEdit({ action: 'confirm', sample })}>{t('samples.confirm')}</Button>}
          {(role === 'admin' || role === 'project_admin') && sample.feeMinor > 0 && !sample.feeConfirmedAt &&
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setEdit({ action: 'fee', sample })}>{t('samples.recordFee')}</Button>}
        </div>}
        {edit && edit.action !== 'create' && edit.sample.id === sample.id && editor}
      </article>;
    })}
    {orders.data && orders.data.totalPages > 1 && <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" className="min-h-11" disabled={!orders.data.hasPrev} onClick={() => { setEdit(undefined); setPage(page - 1); }}>{t('account.previous')}</Button>
      <span>{page} / {orders.data.totalPages}</span>
      <Button type="button" variant="outline" className="min-h-11" disabled={!orders.data.hasNext} onClick={() => { setEdit(undefined); setPage(page + 1); }}>{t('account.next')}</Button>
    </div>}
  </section>;
}
