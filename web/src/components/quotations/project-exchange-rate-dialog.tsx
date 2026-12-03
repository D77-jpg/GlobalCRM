import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiPut, toErrorMessage } from '@/lib/api';
import type { QuotationCurrency, QuotationExchangeRate } from '@/types';

import { QUOTATION_CURRENCY_VALUES } from '@/constants';
const foreignCurrencies = QUOTATION_CURRENCY_VALUES.slice(1);

function localTime(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function ProjectExchangeRateDialog({ rate, onSaved }: {
  rate: QuotationExchangeRate | null;
  onSaved: (rate: QuotationExchangeRate) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [validUntil, setValidUntil] = React.useState('');
  const [expectedVersion, setExpectedVersion] = React.useState<string | null>(null);
  const [rates, setRates] = React.useState<Partial<Record<QuotationCurrency, string>>>({});

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const updated = await apiPut<QuotationExchangeRate>('/quotations/exchange-rates', {
        expectedVersion,
        validUntil: new Date(validUntil).toISOString(),
        rates: Object.fromEntries(Object.entries(rates).filter(([, value]) => value.trim()).map(([currency, value]) => [currency, Number(value)])),
      });
      onSaved(updated);
      setOpen(false);
      toast.success('项目汇率已更新');
    } catch (error) {
      toast.error(toErrorMessage(error, '保存项目汇率失败'));
    } finally {
      setSaving(false);
    }
  }

  return <Dialog open={open} onOpenChange={next => {
    if (saving) return;
    if (next) {
      setRates(Object.fromEntries(Object.entries(rate?.rates ?? {}).map(([currency, value]) => [currency, String(value)])));
      setValidUntil(localTime(rate?.validUntil));
      setExpectedVersion(rate?.version ?? null);
    }
    setOpen(next);
  }}>
    <DialogTrigger asChild><Button variant="outline" size="sm">项目汇率</Button></DialogTrigger>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>项目汇率</DialogTitle>
        <DialogDescription>填写每一单位外币对应的美元金额。已保存的报价沿用原汇率版本。</DialogDescription>
      </DialogHeader>
      <form onSubmit={event => void save(event)}>
        <DialogBody className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="exchange-rate-expiry">有效至（本地时间）</Label>
            <Input id="exchange-rate-expiry" type="datetime-local" required value={validUntil} onChange={event => setValidUntil(event.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {foreignCurrencies.map(currency => <div key={currency} className="space-y-1">
              <Label htmlFor={`rate-${currency}`}>{currency} → USD</Label>
              <Input id={`rate-${currency}`} type="number" min={0.00000001} max={1_000_000} step="any" value={rates[currency] ?? ''}
                onChange={event => setRates(previous => ({ ...previous, [currency]: event.target.value }))} />
            </div>)}
          </div>
        </DialogBody>
        <DialogFooter><Button type="submit" loading={saving}>保存项目汇率</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
