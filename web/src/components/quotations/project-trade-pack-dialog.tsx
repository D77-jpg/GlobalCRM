import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAsync } from '@/hooks/use-async';
import { useI18n } from '@/i18n';
import { apiGet, apiPut, toErrorMessage } from '@/lib/api';

const fields = ['product', 'material', 'size', 'qty', 'logo', 'color', 'print', 'closure', 'insert', 'packaging'] as const;
const profiles = ['packaging', 'fitness', 'homeDecor'] as const;
type TradePack = {
  requiredRfqFields: (typeof fields[number])[];
  minimumQuantity: number;
  sizeDimensions: number;
  packagingChecks: boolean;
  ownDomains: string[];
  customsMaterials: { label: string; terms: string[] }[];
};
type Response = { pack: TradePack & { version: number }; presets?: Record<typeof profiles[number], TradePack> };
type Draft = Omit<TradePack, 'ownDomains' | 'customsMaterials'> & { domains: string; materials: string };

function toDraft(pack: TradePack): Draft {
  return {
    requiredRfqFields: pack.requiredRfqFields,
    minimumQuantity: pack.minimumQuantity,
    sizeDimensions: pack.sizeDimensions,
    packagingChecks: pack.packagingChecks,
    domains: pack.ownDomains.join('\n'),
    materials: pack.customsMaterials.map(row => row.label + ' | ' + row.terms.join(', ')).join('\n'),
  };
}

export function ProjectTradePackDialog({ onSaved }: { onSaved: () => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [changes, setChanges] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const settings = useAsync(() => apiGet<Response>('/workbench/trade-pack'), [], { immediate: open });
  const draft = changes ?? (settings.data ? toDraft(settings.data.pack) : null);

  async function save() {
    if (!draft || !settings.data || busy) return;
    const { domains, materials, ...fields } = draft;
    setBusy(true);
    setError('');
    try {
      const rows = materials.split(/\r?\n/).filter(line => line.trim()).map(line => {
        const [label, words, extra] = line.split('|').map(section => section.trim());
        const terms = words?.split(/[,，]/).map(term => term.trim()).filter(Boolean) ?? [];
        if (!label || !terms.length || extra !== undefined) throw new Error(t('trade.packMaterialError'));
        return { label, terms };
      });
      await apiPut('/workbench/trade-pack', {
        ...fields, expectedVersion: settings.data.pack.version,
        ownDomains: domains.split(/\r?\n/).map(domain => domain.trim()).filter(Boolean),
        customsMaterials: rows,
      });
      setOpen(false);
      onSaved();
    } catch (failure) {
      setError(toErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Button type="button" className="min-h-9" variant="outline" onClick={() => {
      setChanges(null); setError(''); settings.setData(null); setOpen(true);
    }}>{t('trade.pack')}</Button>
    <Dialog open={open} onOpenChange={value => { if (!busy) setOpen(value); }}>
      <DialogContent className="max-w-xl" data-no-translate>
        <DialogHeader>
          <DialogTitle>{t('trade.pack')}</DialogTitle>
          {settings.data?.pack.version === 0 && <DialogDescription>{t('trade.packLegacy')}</DialogDescription>}
        </DialogHeader>
        <form className="contents" onSubmit={event => { event.preventDefault(); void save(); }}>
          <DialogBody className="max-h-[65vh] space-y-3 overflow-y-auto">
            {(error || settings.error) && <p role="alert" className="text-sm text-destructive">{error || settings.error}</p>}
            {settings.loading && <p role="status" className="text-sm text-muted-foreground">{t('common.loading')}</p>}
            {draft && !settings.loading && <>
              <div className="flex flex-wrap gap-2" aria-label={t('trade.packSelect')}>
                {profiles.map(profile => <Button type="button" key={profile} variant="outline" onClick={() => {
                  const preset = settings.data?.presets?.[profile];
                  if (preset) setChanges({ ...toDraft(preset), domains: draft.domains });
                }}>{t(`trade.${profile}`)}</Button>)}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="grid gap-1 text-sm">{t('trade.packMinimum')}
                  <Input type="number" min={1} step={1} value={draft.minimumQuantity} required
                    onChange={event => setChanges({ ...draft, minimumQuantity: Number(event.target.value) })} />
                </label>
                <label className="grid gap-1 text-sm">{t('trade.packDimensions')}
                  <Input type="number" min={0} max={3} step={1} value={draft.sizeDimensions} required
                    onChange={event => setChanges({ ...draft, sizeDimensions: Number(event.target.value) })} />
                </label>
              </div>
              <fieldset className="grid grid-cols-2 gap-2 rounded-md border p-2 sm:grid-cols-3">
                <legend className="px-1 text-sm">{t('trade.packFields')}</legend>
                {fields.map(field => <label key={field} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={draft.requiredRfqFields.includes(field)} disabled={field === 'product' || field === 'qty'}
                    onChange={event => setChanges({ ...draft, requiredRfqFields: event.target.checked
                      ? [...draft.requiredRfqFields, field] : draft.requiredRfqFields.filter(item => item !== field) })} />
                  {t(`trade.${field}`)}
                </label>)}
              </fieldset>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={draft.packagingChecks}
                  onChange={event => setChanges({ ...draft, packagingChecks: event.target.checked })} />
                {t('trade.packPackaging')}
              </label>
              <label className="grid gap-1 text-sm">{t('trade.packDomains')}
                <Textarea rows={3} value={draft.domains} onChange={event => setChanges({ ...draft, domains: event.target.value })} />
              </label>
              <label className="grid gap-1 text-sm">{t('trade.packMaterials')}
                <Textarea rows={4} value={draft.materials} onChange={event => setChanges({ ...draft, materials: event.target.value })} />
              </label>
            </>}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={!draft || settings.loading} loading={busy}>{t('common.save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}
