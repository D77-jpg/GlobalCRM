import { useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAsync } from '@/hooks/use-async';
import { useI18n } from '@/i18n';
import { apiGet, apiPut, toErrorMessage } from '@/lib/api';
import { createClientId } from '@/lib/utils';

type Team = { id?: string; name: string; leadId: string; memberIds: string[] };
type Settings = { version: number; teams: Team[]; users: { id: string; name: string }[] };

export function ProjectSalesTeams({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const settings = useAsync(() => apiGet<Settings>('/projects/sales-teams'));
  const [teams, setTeams] = useState<(Team & { rowKey: string })[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (settings.data) setTeams(settings.data.teams.map(team => ({ ...team, rowKey: team.id ?? createClientId() })));
  }, [settings.data]);
  function edit(rowKey: string, patch: Partial<Team>) {
    setTeams(rows => rows.map(team => team.rowKey === rowKey ? { ...team, ...patch } : team));
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings.data) return;
    setBusy(true);
    setError('');
    try {
      const payload = teams.map(({ id, name, leadId, memberIds }) => ({ id, name, leadId, memberIds }));
      await apiPut('/projects/sales-teams', { version: settings.data.version, teams: payload });
      toast.success(t('sales.teamSaved'));
      onClose();
    } catch (reason) { setError(toErrorMessage(reason)); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="max-w-2xl">
      <DialogHeader>
        <DialogTitle>{t('sales.teams')}</DialogTitle>
        <DialogDescription>{t('sales.teamDescription')}</DialogDescription>
      </DialogHeader>
      <DialogBody className="max-h-[70vh] space-y-3 overflow-y-auto">
        {settings.loading && <p role="status">{t('common.loading')}</p>}
        {(settings.error || error) && <p role="alert" className="text-sm text-destructive">{settings.error || error}</p>}
        {settings.data && <form onSubmit={event => void save(event)} className="space-y-3">
          {settings.data.users.length === 0 && <p className="text-sm text-muted-foreground">{t('sales.noTeamUsers')}</p>}
          {teams.map(team => <fieldset key={team.rowKey} disabled={busy} className="space-y-3 rounded-md border p-3">
            <label className="block space-y-1 text-sm">{t('sales.teamName')}
              <Input required maxLength={80} value={team.name} onChange={event => edit(team.rowKey, { name: event.target.value })} />
            </label>
            <label className="block space-y-1 text-sm">{t('sales.teamLead')}
              <select required className="min-h-11 w-full rounded-md border bg-background px-2" value={team.leadId}
                onChange={event => edit(team.rowKey, { leadId: event.target.value, memberIds: team.memberIds.filter(id => id !== event.target.value) })}>
                <option value="">{t('account.unset')}</option>
                {settings.data?.users.map(user => <option key={user.id} value={user.id}>{user.name}</option>)}
              </select>
            </label>
            <fieldset className="space-y-1">
              <legend className="text-sm">{t('sales.teamMembers')}</legend>
              <div className="grid max-h-60 gap-x-3 overflow-y-auto sm:grid-cols-2">
                {settings.data?.users.filter(user => team.leadId !== user.id).map(user => <label key={user.id} className="flex min-h-11 items-center gap-2 break-words text-sm">
                  <input type="checkbox" checked={team.memberIds.includes(user.id)} onChange={event => edit(team.rowKey, {
                    memberIds: event.target.checked ? [...team.memberIds, user.id] : team.memberIds.filter(id => id !== user.id),
                  })} />
                  {user.name}
                </label>)}
              </div>
            </fieldset>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setTeams(rows => rows.filter(row => row.rowKey !== team.rowKey))}>{t('sales.removeTeam')}</Button>
          </fieldset>)}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="min-h-11" disabled={busy || !settings.data.users.length || teams.length >= 30}
              onClick={() => setTeams(rows => [...rows, { rowKey: createClientId(), name: '', leadId: '', memberIds: [] }])}>{t('sales.addTeam')}</Button>
            <Button type="submit" className="min-h-11" loading={busy}>{t('common.save')}</Button>
          </div>
        </form>}
      </DialogBody>
    </DialogContent>
  </Dialog>;
}
