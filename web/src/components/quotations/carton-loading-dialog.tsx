import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAsync } from '@/hooks/use-async';
import { useDebouncedValue } from '@/hooks/use-debounce';
import { useI18n } from '@/i18n';
import { apiGet } from '@/lib/api';
import type { CartonLoadingEstimate, Product } from '@/types';

export function CartonLoadingDialog({ product, initialQuantity = 100 }: {
  product: Product;
  initialQuantity?: number;
}) {
  const { t, language } = useI18n();
  const field = useId();
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState(String(initialQuantity));
  const requested = useDebouncedValue(Number(quantity), 250);
  const valid = Number.isInteger(requested) && requested > 0 && requested <= 1_000_000_000;
  const result = useAsync(() => apiGet<CartonLoadingEstimate>('/products/' + product.id + '/loading-estimate', {
    params: { quantity: requested },
  }), [product.id, requested], { immediate: open && valid });
  const estimate = valid && result.data?.quantity === Number(quantity) ? result.data : null;
  const format = new Intl.NumberFormat(language === 'en' ? 'en' : 'zh-CN', { maximumFractionDigits: 6 });

  if (!product.carton || product.status !== 'active') return null;
  return <>
    <Button type="button" className="min-h-9" size="sm" variant="outline" onClick={() => {
      setQuantity(String(Math.max(1, Math.trunc(initialQuantity)))); setOpen(true);
    }}>{t('trade.estimate')}</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg" data-no-translate>
        <DialogHeader>
          <DialogTitle>{t('trade.estimate')} · {product.name}</DialogTitle>
          <DialogDescription>{t('trade.estimateHint')}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <label className="grid gap-1 text-sm" htmlFor={field}>{t('trade.quantity')}
            <Input id={field} value={quantity} type="number" min={1} max={1000000000} step={1}
              onChange={event => setQuantity(event.target.value)} />
          </label>
          {result.loading && <p role="status" className="text-sm text-muted-foreground">{t('common.loading')}</p>}
          {result.error && <p role="alert" className="text-sm text-destructive">{result.error}</p>}
          {estimate && !result.loading && <>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              {([
                ['cartonCount', estimate.cartons], ['partial', estimate.partialCartonPieces], ['volume', estimate.cbm],
                ['gross', estimate.grossKg], ['net', estimate.netKg],
              ] as const).map(([label, value]) => <div key={label} className="rounded-md border p-2">
                <dt className="text-muted-foreground">{t(`trade.${label}`)}</dt>
                <dd className="font-medium tabular-nums">{format.format(value)}</dd>
              </div>)}
            </dl>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead><tr>{(['container', 'capacity', 'remaining', 'excess'] as const).map(column => (
                  <th key={column} scope="col" className="px-2 py-1 font-medium">{t(`trade.${column}`)}</th>
                ))}</tr></thead>
                <tbody>{estimate.containers.map(container => <tr key={container.code} className="border-t">
                  <th scope="row" className="px-2 py-1 font-medium">{container.code}</th>
                  <td className="px-2 py-1">{format.format(container.usableCbm)}</td>
                  <td className="px-2 py-1">{format.format(container.remainingCartons)}</td>
                  <td className="px-2 py-1">{format.format(container.excessCartons)}</td>
                </tr>)}</tbody>
              </table>
            </div>
          </>}
        </DialogBody>
      </DialogContent>
    </Dialog>
  </>;
}
