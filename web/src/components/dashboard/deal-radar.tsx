import * as React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAsync } from '@/hooks/use-async';
import { useI18n } from '@/i18n';
import { apiGet, apiPut } from '@/lib/api';

type Feedback = 'accepted' | 'false_positive';
type RadarCard = {
  dealId: string; accountId: string; suggestionKey: string; title: string; buyer: string; score: number;
  reasons: { type: 'email' | 'whatsapp' | 'inquiry' | 'customs' | 'quoting' | 'negotiating'; count?: number; points: number; at?: string }[];
  quote?: { number: string; quietDays: number; usd: number };
  feedback: Feedback | null;
};
type Briefing = { canGiveFeedback: boolean; intent: RadarCard[]; silence: RadarCard[] };

export function DealRadar() {
  const { t, language } = useI18n();
  const { data, error, loading, run, setData } = useAsync(() => apiGet<Briefing>('/stats/deal-radar'));
  const [saving, setSaving] = React.useState<string | null>(null);
  const [saveError, setSaveError] = React.useState(false);
  const money = new Intl.NumberFormat(language === 'zh' ? 'zh-CN' : 'en-US', { style: 'currency', currency: 'USD', currencyDisplay: 'code' });

  async function giveFeedback(card: RadarCard, outcome: Feedback) {
    setSaving(card.suggestionKey);
    setSaveError(false);
    try {
      await apiPut('/stats/deal-radar/feedback', { dealId: card.dealId, suggestionKey: card.suggestionKey, outcome });
      const update = (rows: RadarCard[]) => rows.map(row => row.suggestionKey === card.suggestionKey ? { ...row, feedback: outcome } : row);
      setData(current => current && { ...current, intent: update(current.intent), silence: update(current.silence) });
    } catch {
      setSaveError(true);
    } finally {
      setSaving(null);
    }
  }

  return <section className="panel space-y-3 p-4" aria-labelledby="deal-radar-heading">
    <div className="flex items-center justify-between gap-2">
      <h2 id="deal-radar-heading" className="section-title">{t('radar.title')}</h2>
      <Button size="sm" variant="ghost" disabled={loading || saving !== null} onClick={() => { setSaveError(false); void run(); }}>{t('radar.reload')}</Button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{t('radar.unavailable')}</p>}
    {saveError && <p role="alert" className="text-sm text-destructive">{t('radar.feedbackError')}</p>}
    {loading && !data && <p role="status" className="text-sm text-muted-foreground">{t('radar.loading')}</p>}
    {data && !data.intent.length && !data.silence.length && <p className="text-sm text-muted-foreground">{t('radar.empty')}</p>}
    {data && <div className="grid gap-4 lg:grid-cols-2">
      {(['intent', 'silence'] as const).filter(kind => data[kind].length).map(kind => <div key={kind} className="min-w-0">
        <h3 className="text-sm font-medium">{t(`radar.${kind}`)}</h3>
        <ul className="mt-1 divide-y divide-border">
          {data[kind].map(card => <li key={card.suggestionKey} className="space-y-1.5 py-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
              <Link className="break-words text-sm font-medium hover:underline" to={`/customers/${card.accountId}?deal=${card.dealId}#account-deals`}>{card.title} · {card.buyer}</Link>
              {kind === 'intent' && <span className="text-xs font-medium tabular-nums">{t('radar.score', { value: card.score })}</span>}
            </div>
            {card.quote && <p className="text-xs tabular-nums text-muted-foreground">{t('radar.silenceDetail', {
              number: card.quote.number, amount: money.format(card.quote.usd), days: card.quote.quietDays,
            })}</p>}
            {kind === 'intent' && <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {card.reasons.map(reason => <li key={reason.type}>{reason.count ? t('radar.reasonDays', {
                label: t(`radar.${reason.type}`), count: reason.count, points: reason.points,
              }) : t('radar.reasonPoints', { label: t(`radar.${reason.type}`), points: reason.points })}</li>)}
            </ul>}
            <p className="text-xs text-muted-foreground">{t(kind === 'intent' ? 'radar.intentAction' : 'radar.silenceAction')}</p>
            {data.canGiveFeedback && <div className="flex flex-wrap gap-1.5">
              {(['accepted', 'false_positive'] as const).map(outcome => <Button key={outcome} size="sm"
                variant={card.feedback === outcome ? 'secondary' : 'outline'} aria-pressed={card.feedback === outcome}
                disabled={saving !== null || loading} onClick={() => void giveFeedback(card, outcome)}>{t(`radar.${outcome}`)}</Button>)}
            </div>}
          </li>)}
        </ul>
      </div>)}
    </div>}
  </section>;
}
