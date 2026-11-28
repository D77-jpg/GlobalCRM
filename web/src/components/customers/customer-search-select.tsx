import * as React from 'react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useDebouncedValue } from '@/hooks/use-debounce';
import { useI18n } from '@/i18n';
import { apiGet } from '@/lib/api';
import { useProjectStore } from '@/store/project.store';
import type { Customer, Paginated } from '@/types';

export function CustomerSearchSelect({ value, onChange, onResolved, optional, autoSelect }: {
  value: string;
  onChange: (value: string, customer?: Customer) => void;
  onResolved?: (customer: Customer | null) => void;
  optional?: boolean;
  autoSelect?: boolean;
}) {
  const { t } = useI18n();
  const projectId = useProjectStore(state => state.activeProject?.id);
  const [search, setSearch] = React.useState('');
  const query = useDebouncedValue(search.trim(), 250);
  const [result, setResult] = React.useState<{ projectId?: string; query: string; rows: Customer[] }>();
  const [selected, setSelected] = React.useState<{ projectId?: string; row: Customer }>();
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    const request = new AbortController();
    setBusy(true);
    setFailed(false);
    void apiGet<Paginated<Customer>>('/customers', { params: { search: query || undefined, limit: 30 }, signal: request.signal })
      .then(result => { if (!request.signal.aborted) setResult({ projectId, query, rows: result.items }); })
      .catch(() => { if (!request.signal.aborted) setFailed(true); })
      .finally(() => { if (!request.signal.aborted) setBusy(false); });
    return () => request.abort();
  }, [projectId, query]);

  const rows = result?.projectId === projectId && result?.query === search.trim() ? result.rows : undefined;
  const current = rows?.find(row => row.id === value)
    ?? (selected?.projectId === projectId && selected?.row.id === value ? selected.row : undefined);
  React.useEffect(() => {
    if (!value) {
      if (autoSelect && !search && rows?.[0]) {
        setSelected({ projectId, row: rows[0] });
        onChange(rows[0].id, rows[0]);
      }
      onResolved?.(null);
      return;
    }
    if (current) { onResolved?.(current); return; }
    onResolved?.(null);
    const request = new AbortController();
    void apiGet<Customer>(`/customers/${value}`, { signal: request.signal }).then(row => {
      if (!request.signal.aborted) setSelected({ projectId, row });
    }).catch(() => { if (!request.signal.aborted) onResolved?.(null); });
    return () => request.abort();
  }, [autoSelect, current, onChange, onResolved, projectId, rows, search, value]);

  const options = current && !rows?.some(row => row.id === current.id) ? [current, ...(rows ?? [])] : rows ?? [];
  return <div className="space-y-1.5">
    <Input aria-label={t('customers.searchPicker')} placeholder={t('customers.searchPicker')} value={search} maxLength={200} onChange={event => setSearch(event.target.value)} />
    <Select value={value || (optional ? '__none__' : '')} onValueChange={id => {
      const row = options.find(option => option.id === id);
      if (!row && id !== '__none__') return;
      setSelected(row ? { projectId, row } : undefined);
      onChange(id === '__none__' ? '' : id, row);
    }}>
      <SelectTrigger aria-label={t('customers.selectPicker')}><SelectValue placeholder={t('customers.selectPicker')} /></SelectTrigger>
      <SelectContent>
        {optional && <SelectItem value="__none__">{t('customers.noPickerSelection')}</SelectItem>}
        {options.map(row => <SelectItem key={row.id} value={row.id}>{row.company ? `${row.name} · ${row.company}` : row.name}</SelectItem>)}
      </SelectContent>
    </Select>
    {busy ? <p role="status" className="text-xs text-muted-foreground">{t('common.loading')}</p>
      : failed ? <p role="alert" className="text-xs text-destructive">{t('customers.searchPickerFailed')}</p>
        : query && rows?.length === 0 && <p role="status" className="text-xs text-muted-foreground">{t('customers.searchPickerEmpty')}</p>}
  </div>;
}
