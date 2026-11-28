import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n';
import { toErrorMessage } from '@/lib/api';

export function BillingField({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1 text-sm">{label}{children}</label>;
}

export function BillingForm({ children, onSave, onCancel, action, disabled = false }: {
  children: ReactNode; onSave: (values: FormData) => Promise<void>; onCancel?: () => void;
  action?: string; disabled?: boolean;
}) {
  const { t } = useI18n();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || disabled) return;
    const values = new FormData(event.currentTarget);
    setPending(true);
    setError('');
    try {
      await onSave(values);
    } catch (reason) {
      setError(toErrorMessage(reason));
    } finally {
      setPending(false);
    }
  }
  return <form className="space-y-3" onSubmit={event => void submit(event)}>
    <fieldset className="min-w-0 space-y-3" disabled={pending}>{children}</fieldset>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" loading={pending} disabled={disabled} className="min-h-11">{action ?? t('common.save')}</Button>
      {onCancel && <Button type="button" variant="outline" disabled={pending} className="min-h-11" onClick={onCancel}>{t('common.cancel')}</Button>}
    </div>
  </form>;
}
