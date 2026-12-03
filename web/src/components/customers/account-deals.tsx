import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useWorkspacePage } from '@/components/workspace/workspace-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { QUOTATION_CURRENCY_VALUES } from '@/constants';
import { useAsync } from '@/hooks/use-async';
import { useI18n } from '@/i18n';
import { apiGet, apiPost, apiPut, toErrorMessage } from '@/lib/api';
import { createClientId } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import type { Paginated, QuotationCurrency } from '@/types';
import { SampleOrders } from './sample-orders';
import { InvoicePanel } from '@/components/fulfillment/invoice-panel';

const roles = ['procurement', 'design', 'decision_maker', 'freight', 'brand', 'other'] as const;
const stages = ['inquiry', 'quoting', 'negotiating', 'won', 'lost'] as const;
type Contact = {
  id: string; source: 'legacy_primary' | 'legacy_alternate' | 'manual';
  name?: string; email?: string; phone?: string; whatsapp?: string; title?: string; role?: typeof roles[number];
};
type Deal = {
  id: string; title: string; source: 'inquiry' | 'repeat_order' | 'globalsite' | 'legacy';
  contactId: string | null; stage: typeof stages[number] | null; expectedAmount: number | null;
  expectedUsd: number | null; currency: QuotationCurrency | null; expectedOrderDate: string | null; lossReason: string | null;
};
type Quote = { id: string; quotationNo: string; title: string };
const selectClass = 'min-h-11 w-full min-w-0 rounded-md border bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="min-w-0 space-y-1 text-sm"><span>{label}</span>{children}</label>;
}

function PageButtons({ data, onPage }: { data: Paginated<unknown> | null; onPage: (page: number) => void }) {
  const { t } = useI18n();
  if (!data || data.totalPages < 2) return null;
  return <div className="flex items-center gap-2">
    <Button type="button" variant="outline" className="min-h-11" disabled={!data.hasPrev} onClick={() => onPage(data.page - 1)}>{t('account.previous')}</Button>
    <span className="text-sm text-muted-foreground">{data.page} / {data.totalPages}</span>
    <Button type="button" variant="outline" className="min-h-11" disabled={!data.hasNext} onClick={() => onPage(data.page + 1)}>{t('account.next')}</Button>
  </div>;
}

function AccountForm({ children, onSave, onClose }: {
  children: ReactNode; onSave: (fields: FormData) => Promise<void>; onClose: () => void;
}) {
  const { t } = useI18n();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await onSave(fields);
      onClose();
    } catch (reason) {
      setError(toErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  }
  return <form onSubmit={event => void submit(event)} className="space-y-3 rounded-md border p-3">
    <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">{children}</fieldset>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex gap-2">
      <Button type="submit" className="min-h-11" loading={busy}>{t('common.save')}</Button>
      <Button type="button" className="min-h-11" variant="outline" disabled={busy} onClick={onClose}>{t('common.cancel')}</Button>
    </div>
  </form>;
}

function ContactEditor({ root, contact, onClose, reload }: {
  root: string; contact: Contact | null; onClose: () => void; reload: () => Promise<unknown>;
}) {
  const { t } = useI18n();
  return <AccountForm onClose={onClose} onSave={async fields => {
    const body = Object.fromEntries([...fields.entries()].filter(([, value]) => value !== ''));
    if (contact) await apiPut(root + '/contacts/' + contact.id, body);
    else await apiPost(root + '/contacts', body);
    await reload();
  }}>
    <Field label={t('account.name')}><Input name="name" maxLength={120} defaultValue={contact?.name} /></Field>
    <Field label={t('account.email')}><Input name="email" type="email" maxLength={200} defaultValue={contact?.email} /></Field>
    <Field label={t('account.position')}><Input name="title" maxLength={120} defaultValue={contact?.title} /></Field>
    <Field label={t('account.phone')}><Input name="phone" type="tel" maxLength={60} defaultValue={contact?.phone} /></Field>
    <Field label="WhatsApp"><Input name="whatsapp" maxLength={200} defaultValue={contact?.whatsapp} /></Field>
    <Field label={t('account.role')}><select name="role" className={selectClass} defaultValue={contact?.role || ''}>
      <option value="">{t('account.unset')}</option>
      {roles.map(role => <option key={role} value={role}>{t(`account.${role}`)}</option>)}
    </select></Field>
  </AccountForm>;
}

function DealEditor({ root, deal, contacts, onClose, reload }: {
  root: string; deal: Deal | null; contacts: Contact[]; onClose: () => void; reload: () => Promise<unknown>;
}) {
  const { t } = useI18n();
  const [requestKey] = useState(createClientId);
  const [stage, setStage] = useState(deal?.stage || '');
  const [amount, setAmount] = useState(deal?.expectedAmount?.toString() ?? '');
  return <AccountForm onClose={onClose} onSave={async fields => {
    fields.delete('amount');
    const body = { ...Object.fromEntries([...fields.entries()].filter(([, value]) => value !== '')),
      contactId: fields.get('contactId') || null, ...(amount && { expectedAmount: Number(amount) }) };
    if (deal) await apiPut(root + '/deals/' + deal.id, body);
    else await apiPost(root + '/deals', { ...body, requestKey });
    await reload();
  }}>
    <Field label={t('account.title')}><Input name="title" required maxLength={200} defaultValue={deal?.title} /></Field>
    {!deal && <Field label={t('account.source')}><select name="source" className={selectClass}>
      <option value="inquiry">{t('account.inquiry')}</option>
      <option value="repeat_order">{t('account.repeat_order')}</option>
    </select></Field>}
    <Field label={t('account.contact')}><select name="contactId" className={selectClass} defaultValue={deal?.contactId ?? ''}>
      <option value="">{t('account.unset')}</option>
      {deal?.contactId && !contacts.some(contact => contact.id === deal.contactId) &&
        <option value={deal.contactId}>{t('account.legacy')}</option>}
      {contacts.map(contact => <option key={contact.id} value={contact.id}>{[contact.name, contact.email, contact.phone].filter(Boolean).join(' · ')}</option>)}
    </select></Field>
    <Field label={t('account.stage')}><select name="stage" className={selectClass} value={stage} onChange={event => setStage(event.target.value as typeof stage)}>
      <option value="">{t('account.unset')}</option>
      {stages.map(value => <option key={value} value={value}>{t(`account.${value}`)}</option>)}
    </select></Field>
    <Field label={t('account.amount')}><Input name="amount" type="number" min="0" max="1000000000000" step="0.01" value={amount} onChange={event => setAmount(event.target.value)} /></Field>
    <Field label={t('account.currency')}><select name="currency" className={selectClass} required={Boolean(amount)} disabled={!amount} defaultValue={deal?.currency ?? ''}>
      <option value="">{t('account.unset')}</option>
      {QUOTATION_CURRENCY_VALUES.map(currency => <option key={currency} value={currency}>{currency}</option>)}
    </select></Field>
    <Field label={t('account.orderDate')}><Input name="expectedOrderDate" type="date" defaultValue={deal?.expectedOrderDate?.slice(0, 10)} /></Field>
    {stage === 'lost' && <Field label={t('account.lossReason')}><Input name="lossReason" maxLength={500} defaultValue={deal?.lossReason ?? ''} /></Field>}
  </AccountForm>;
}

function DealQuotations({ root, dealId, readOnly }: { root: string; dealId: string; readOnly: boolean }) {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [availablePage, setAvailablePage] = useState(1);
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const path = root + '/deals/' + dealId + '/quotations';
  const linked = useAsync(() => apiGet<Paginated<Quote>>(path, { params: { page, limit: 10 } }), [path, page]);
  const available = useAsync(() => apiGet<Paginated<Quote>>(root + '/unlinked-quotations', {
    params: { page: availablePage, limit: 20 },
  }), [root, availablePage], { immediate: !readOnly });
  async function link() {
    setError('');
    setBusy(true);
    try {
      await apiPut(path + '/' + picked);
      setPicked('');
      await linked.run();
      if (availablePage > 1 && available.data?.items.length === 1) setAvailablePage(availablePage - 1);
      else await available.run();
    } catch (reason) {
      setError(toErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  }
  return <div className="space-y-2 border-t pt-3 text-sm">
    {(error || linked.error || available.error) && <p role="alert" className="text-destructive">{error || linked.error || available.error}</p>}
    {linked.loading ? <p role="status">{t('common.loading')}</p> : linked.data?.items.length === 0 && <p>{t('account.noQuotations')}</p>}
    {linked.data?.items.map(quote => <p key={quote.id} className="break-words">{quote.quotationNo} · {quote.title}</p>)}
    <PageButtons data={linked.data} onPage={setPage} />
    {!readOnly && (available.loading ? <p role="status">{t('common.loading')}</p> : available.data?.items.length ? <>
      <Field label={t('account.selectQuotation')}><select className={selectClass} value={picked} onChange={event => setPicked(event.target.value)}>
        <option value="">{t('account.unset')}</option>
        {available.data.items.map(quote => <option key={quote.id} value={quote.id}>{quote.quotationNo} · {quote.title}</option>)}
      </select></Field>
      <PageButtons data={available.data} onPage={next => { setPicked(''); setAvailablePage(next); }} />
      <Button type="button" className="min-h-11" disabled={!picked} loading={busy} onClick={() => void link()}>{t('account.linkQuotation')}</Button>
    </> : available.data && <p>{t('account.noUnlinkedQuotations')}</p>)}
  </div>;
}

export function AccountDeals({ accountId, dealId, editDeal }: { accountId: string; dealId?: string; editDeal?: boolean }) {
  const workspace = useWorkspacePage();
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const readOnly = useAuthStore(state => state.user?.role === 'viewer');
  const root = '/accounts/' + accountId;
  const [page, setPage] = useState(1);
  const [contactEditor, setContactEditor] = useState<Contact | null>();
  const [dealEditor, setDealEditor] = useState<Deal | null>();
  const [quoteDeal, setQuoteDeal] = useState<string>();
  const [sampleDeal, setSampleDeal] = useState<string>();
  const [invoiceDeal, setInvoiceDeal] = useState<string>();
  const contacts = useAsync(() => apiGet<Contact[]>(root + '/contacts'), [root]);
  const selectedId = /^[a-f0-9]{24}$/.test(dealId ?? '') ? dealId : undefined;
  const deals = useAsync(() => selectedId
    ? apiGet<Deal>(root + '/deals/' + selectedId).then(item => ({
      items: [item], total: 1, page: 1, limit: 1, totalPages: 1, hasPrev: false, hasNext: false,
    }))
    : apiGet<Paginated<Deal>>(root + '/deals', { params: { page, limit: 10 } }), [root, page, selectedId]);
  useEffect(() => {
    if (!selectedId || !deals.data?.items[0]) return;
    const root = workspace?.layer?.parentElement ?? document;
    root.querySelector('#account-deals')?.scrollIntoView({ block: 'start' });
  }, [selectedId, deals.data, workspace?.layer]);
  useEffect(() => {
    if (!editDeal || readOnly || !selectedId) return;
    const match = deals.data?.items.find(row => row.id === selectedId);
    if (match) setDealEditor(match);
  }, [deals.data, editDeal, readOnly, selectedId]);
  function clearBoardSelection() {
    const next = new URLSearchParams(params);
    next.delete('deal');
    next.delete('editDeal');
    setParams(next, { replace: true });
  }
  return <div id="account-deals" className="grid min-w-0 scroll-mt-4 items-start gap-4 lg:grid-cols-[minmax(230px,1fr)_minmax(0,2fr)]">
    <Card className="min-w-0">
      <CardHeader className="gap-2">
        <CardTitle>{t('account.contacts')}</CardTitle>
        {!readOnly && <Button type="button" className="min-h-11 self-start" variant="outline" onClick={() => setContactEditor(null)}>{t('account.addContact')}</Button>}
      </CardHeader>
      <CardContent className="space-y-3">
        {contacts.loading && <p role="status">{t('common.loading')}</p>}
        {contacts.error && <p role="alert" className="text-destructive">{contacts.error}</p>}
        {contactEditor !== undefined && <ContactEditor key={contactEditor?.id ?? 'new'} root={root} contact={contactEditor} reload={contacts.run} onClose={() => setContactEditor(undefined)} />}
        {contacts.data?.map(contact => <article key={contact.id} className="space-y-1 break-words rounded-md border p-3 text-sm">
          <h3 className="font-semibold">{contact.name || contact.email || contact.phone || contact.whatsapp}</h3>
          <p className="text-muted-foreground">{[t(`account.${contact.source}`), contact.role && t(`account.${contact.role}`), contact.title].filter(Boolean).join(' · ')}</p>
          {contact.email && contact.name && <p>{contact.email}</p>}
          {contact.name && [contact.phone, contact.whatsapp].filter(Boolean).map((value, index) => <p key={index}>{value}</p>)}
          {!readOnly && contact.source === 'manual' && <Button type="button" variant="outline" className="min-h-11" onClick={() => setContactEditor(contact)}>{t('common.edit')}</Button>}
        </article>)}
      </CardContent>
    </Card>
    <Card className="min-w-0">
      <CardHeader className="gap-2">
        <CardTitle>{t('account.deals')}</CardTitle>
        {selectedId && <Button type="button" className="min-h-11 self-start" variant="outline" onClick={clearBoardSelection}>{t('account.allDeals')}</Button>}
        {!readOnly && <Button type="button" className="min-h-11 self-start" onClick={() => setDealEditor(null)}>{t('account.newDeal')}</Button>}
      </CardHeader>
      <CardContent className="space-y-3">
        {deals.loading && <p role="status">{t('common.loading')}</p>}
        {deals.error && <p role="alert" className="text-destructive">{deals.error}</p>}
        {dealEditor !== undefined && <DealEditor key={dealEditor?.id ?? 'new'} root={root} deal={dealEditor} contacts={contacts.data ?? []} reload={deals.run} onClose={() => {
          setDealEditor(undefined);
          if (editDeal) {
            const next = new URLSearchParams(params);
            next.delete('editDeal');
            setParams(next, { replace: true });
          }
        }} />}
        {deals.data?.items.length === 0 && <p>{t('account.emptyDeals')}</p>}
        {deals.data?.items.map(deal => <article key={deal.id} className="space-y-2 break-words rounded-md border p-3 text-sm">
          <h3 className="font-semibold">{deal.title}</h3>
          <p className="text-muted-foreground">{[t(`account.${deal.source}`), deal.stage && t(`account.${deal.stage}`), contacts.data?.find(contact => contact.id === deal.contactId)?.name].filter(Boolean).join(' · ')}</p>
          {deal.expectedAmount !== null && <p>{deal.currency} {deal.expectedAmount}{deal.expectedUsd !== null && deal.currency !== 'USD' ? ` · USD ${deal.expectedUsd}` : ''}</p>}
          {deal.expectedOrderDate && <p>{deal.expectedOrderDate.slice(0, 10)}</p>}
          {deal.lossReason && <p>{deal.lossReason}</p>}
          <div className="flex flex-wrap gap-2">
            {!readOnly && <Button type="button" variant="outline" className="min-h-11" onClick={() => setDealEditor(deal)}>{t('common.edit')}</Button>}
            <Button type="button" variant="outline" className="min-h-11" aria-expanded={quoteDeal === deal.id}
              onClick={() => setQuoteDeal(quoteDeal === deal.id ? undefined : deal.id)}>{t('account.quotations')}</Button>
            <Button type="button" variant="outline" className="min-h-11" aria-expanded={sampleDeal === deal.id}
              onClick={() => setSampleDeal(sampleDeal === deal.id ? undefined : deal.id)}>{t('samples.title')}</Button>
            <Button type="button" variant="outline" className="min-h-11" aria-expanded={invoiceDeal === deal.id}
              onClick={() => setInvoiceDeal(invoiceDeal === deal.id ? undefined : deal.id)}>{t('fulfillment.invoices')}</Button>
          </div>
          {quoteDeal === deal.id && <DealQuotations root={root} dealId={deal.id} readOnly={readOnly} />}
          {sampleDeal === deal.id && <SampleOrders accountId={accountId} dealId={deal.id} readOnly={readOnly} />}
          {invoiceDeal === deal.id && <InvoicePanel accountId={accountId} dealId={deal.id} readOnly={readOnly} />}
        </article>)}
        <PageButtons data={deals.data} onPage={setPage} />
      </CardContent>
    </Card>
  </div>;
}
