import * as React from 'react';
import { Link, useBeforeUnload, useBlocker } from 'react-router-dom';
import { useWorkspaceDirty, useWorkspacePage } from '@/components/workspace/workspace-context';
import { CalendarDays, Check, CheckCircle2, Clock3, ClipboardList, History, Loader2, Mail, PlayCircle, RefreshCw, Search, Sparkles, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ErrorState, InlineLoader } from '@/components/common/empty-state';
import { useI18n } from '@/i18n';
import { apiGet, apiPatch, apiPost, toErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { initials, formatShortDateTime } from '@/lib/format';
import { customerDetailPath, LETTER_STATUS_LABEL } from '@/constants';
import { useAsync } from '@/hooks/use-async';
import { usePageTitle } from '@/hooks/use-ui';
import { useProjectStore } from '@/store/project.store';
import { useUiStore } from '@/store/ui.store';
import type { SalesWorkTask, SalesWorkList, SalesWorkDetail, SalesWorkCheck, SalesWorkStatus } from '@/types/sales-work';

type Draft={expectedVersion:number;note:string;checks:SalesWorkCheck[];nextAction:string;nextDay:string;analysisId?:string};
type Analysis={id:string;customerId:string;facts:{text:string}[];gaps:{text:string}[];recommendations:{text:string}[]};
const checks:SalesWorkCheck[]=['profile','signals','fit','approach'];
const draftOf=(task:SalesWorkTask):Draft=>({expectedVersion:task.version,note:task.note,checks:task.checks,nextAction:task.nextAction,nextDay:task.nextDay??'',...(task.analysisId?{analysisId:task.analysisId}:{})});

function WorkStatus({status}:{status:SalesWorkStatus}) {
  const {t}=useI18n();
  const Icon=status==='completed'?CheckCircle2:status==='in_progress'?PlayCircle:Clock3;
  return <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-xs font-medium',
    status==='completed'?'border-status-developed/20 bg-status-developed/10 text-status-developed':status==='in_progress'?'border-amber-500/20 bg-amber-500/10 text-amber-800 dark:text-amber-300':'border-border bg-surface text-muted-foreground')}>
    <Icon className="h-3.5 w-3.5" aria-hidden/>{t(status==='completed'?'daily.completed':status==='in_progress'?'daily.inProgress':'daily.pending')}
  </span>;
}

export function DailyWorkPage():React.JSX.Element {
  const {t}=useI18n();
  usePageTitle(t('daily.title'));
  const workspace = useWorkspacePage();
  const projectId=useProjectStore(s=>s.activeProject?.id);
  const openAnalysis=useUiStore(s=>s.openAgentCustomerAnalysis);
  const [view,setView]=React.useState<'today'|'overdue'|'completed'|'history'>('today');
  const [search,setSearch]=React.useState('');
  const [page,setPage]=React.useState(1);
  const [day,setDay]=React.useState('');
  const [selected,setSelected]=React.useState('');
  const [drafts,setDrafts]=React.useState<Record<string,Draft>>({});
  const [notice,setNotice]=React.useState('');
  const [actionError,setActionError]=React.useState('');
  const [busy,setBusy]=React.useState(false);
  const [deferring,setDeferring]=React.useState(false);
  const [ai,setAi]=React.useState<Record<string,{loading:boolean;result?:Analysis;error?:string}>>({});
  const scope=React.useRef(projectId);scope.current=projectId;
  const pendingRequests=React.useRef(new Map<string,{signature:string;requestKey:string}>());
  const preparations=React.useRef(new Map<string,Promise<unknown>>());
  const [query,setQuery]=React.useState('');
  React.useEffect(()=>{const timer=setTimeout(()=>{setQuery(search);setPage(1);},250);return()=>clearTimeout(timer);},[search]);
  React.useEffect(()=>{setSelected('');setNotice('');setActionError('');setPage(1);setDay('');},[projectId]);
  const headers={'x-project-id':projectId??''};
  const list=useAsync(async()=>{
    const requestedProject=projectId;
    if(!requestedProject)throw Error(t('daily.error'));
    if(!day){
      let preparation=preparations.current.get(requestedProject);
      if(!preparation){preparation=apiPost('/sales-work/prepare',{}, {headers}).catch(error=>{preparations.current.delete(requestedProject);throw error;});preparations.current.set(requestedProject,preparation);}
      await preparation;
    }
    const params=new URLSearchParams({view,page:String(page),search:query,...(day?{day}:{})});
    return {...await apiGet<SalesWorkList>('/sales-work?'+params,{headers}),projectId:requestedProject};
  },[projectId,view,page,query,day],{fallbackMessage:t('daily.error')});
  const data=list.data?.projectId===projectId?list.data:null;
  const reloadList=list.run;
  React.useEffect(()=>{
    const timer=setInterval(()=>{if(projectId&&!day&&!document.hidden&&!busy&&(!workspace||workspace.visible)){preparations.current.delete(projectId);void reloadList();}},45000);
    return()=>clearInterval(timer);
  },[projectId,day,busy,reloadList,workspace]);
  React.useEffect(()=>{
    if(data&&!data.items.some(row=>row.id===selected)){
      const next=data.items[0]?.id??'';
      setSelected(next);
      if(next){setNotice('');setActionError('');setDeferring(false);}
    }
  },[data,selected]);
  const detail=useAsync(async()=>{
    if(!selected||!projectId)return null;
    return {...await apiGet<SalesWorkDetail>('/sales-work/'+selected,{headers}),projectId};
  },[projectId,selected],{fallbackMessage:t('daily.error')});
  const info=detail.data?.projectId===projectId&&detail.data?.task.id===selected?detail.data:null;
  const selectedRow=data?.items.find(row=>row.id===selected);
  const reloadDetail=detail.run;
  React.useEffect(()=>{
    if(info&&selectedRow&&(info.task.version!==selectedRow.version||info.task.reviewRequired!==selectedRow.reviewRequired))void reloadDetail();
  },[info,selectedRow,reloadDetail]);
  const key=projectId+':'+selected;
  const draft=info?(drafts[key]??draftOf(info.task)):null;
  const dirty=Object.keys(drafts).length>0;
  useWorkspaceDirty(dirty||busy);
  const blocker=useBlocker(({currentLocation,nextLocation})=>dirty&&(currentLocation.pathname!==nextLocation.pathname||currentLocation.search!==nextLocation.search));
  React.useEffect(()=>{if(blocker.state==='blocked'){if(window.confirm(t('daily.leave')))blocker.proceed();else blocker.reset();}},[blocker,t]);
  useBeforeUnload(React.useCallback(event=>{if(dirty){event.preventDefault();event.returnValue='';}},[dirty]));
  const edit=(patch:Partial<Draft>)=>{
    if(!info||!draft)return;
    setNotice('');setActionError('');
    setDrafts(values=>({...values,[key]:{...(values[key]??draft),...patch}}));
  };
  const today=data?.day??'';
  async function save(action:'start'|'save'|'complete'|'defer') {
    if(!info||!draft||busy)return;
    if(action==='complete'&&!draft.note.trim()){setActionError(t('daily.completeHint'));return;}
    const originalProject=projectId,taskId=info.task.id;
    setBusy(true);setActionError('');setNotice('');
    try {
      const payload={...draft,nextDay:draft.nextDay||null,action};
      const signature=JSON.stringify(payload);
      let request=pendingRequests.current.get(key);
      if(!request||request.signature!==signature){request={signature,requestKey:crypto.randomUUID()};pendingRequests.current.set(key,request);}
      await apiPatch('/sales-work/'+taskId,{...payload,requestKey:request.requestKey},{headers});
      if(scope.current!==originalProject)return;
      setDrafts(values=>{const next={...values};delete next[key];return next;});
      pendingRequests.current.delete(key);
      setNotice(t(action==='complete'?'daily.done':action==='defer'?'daily.deferred':'daily.saved'));
      setDeferring(false);
      await Promise.all([list.run(),detail.run()]);
    }catch(error){if(scope.current===originalProject)setActionError(toErrorMessage(error,t('daily.error')));}
    finally{setBusy(false);}
  }
  async function research() {
    if(!info||ai[key]?.loading)return;
    const originalProject=projectId,customerId=info.task.customerId;
    setAi(values=>({...values,[key]:{loading:true}}));
    try {
      const result=await apiPost<Analysis>('/agent/customer-analyses',{customerId,idempotencyKey:crypto.randomUUID()},{headers,timeout:180000});
      if(result.customerId!==customerId)throw Error(t('daily.error'));
      if(scope.current===originalProject)setAi(values=>({...values,[key]:{loading:false,result}}));
    }catch(error){if(scope.current===originalProject)setAi(values=>({...values,[key]:{loading:false,error:toErrorMessage(error,t('daily.error'))}}));}
  }
  const panel='rounded-xl border border-border bg-card shadow-sm';
  const block='rounded-lg border border-border/80 bg-card p-3.5';
  const metrics=[{key:'daily.total',value:data?.stats.total,Icon:CalendarDays},{key:'daily.completed',value:data?.stats.completed,Icon:CheckCircle2},
    {key:'daily.inProgress',value:data?.stats.inProgress,Icon:PlayCircle},{key:'daily.pending',value:data?.stats.pending,Icon:Clock3}] as const;
  const currentAi=ai[key];
  return <div className="workspace-page min-w-0 space-y-5" data-testid="daily-work">
    {!workspace && <nav className="flex min-h-11 gap-5 border-b border-border text-sm" aria-label={t('daily.title')}>
      <span className="border-b-2 border-foreground px-1 py-3 font-semibold" aria-current="page">{t('daily.title')}</span>
      <Link className="px-1 py-3 text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" to="/?view=overview">{t('daily.overview')}</Link>
    </nav>}
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-semibold tracking-tight">{t('daily.title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{today} · {t('daily.subtitle')}</p></div>
      <div className="flex items-center gap-2">
        {workspace && <Button asChild variant="ghost" className="min-h-11"><Link to="/?view=overview">{t('daily.overview')}</Link></Button>}
        <label className="sr-only" htmlFor="work-day">{t('daily.nextDay')}</label>
        <Input id="work-day" type="date" className="h-11 w-40" value={day||today} onChange={event=>{setDay(event.target.value);setPage(1);}}/>
        {day?<Button variant="outline" className="min-h-11" onClick={()=>setDay('')}>{t('daily.resetDate')}</Button>:null}
        <Button variant="outline" className="min-h-11" loading={list.loading} onClick={()=>{if(projectId)preparations.current.delete(projectId);void list.run();}}><RefreshCw className="h-4 w-4" aria-hidden/>{t('daily.sync')}</Button>
      </div>
    </header>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {metrics.map(({key:label,value,Icon})=><div key={label} className={cn(panel,'flex min-h-20 items-center gap-3 px-4 py-3')}>
        <Icon className="h-6 w-6 shrink-0 text-muted-foreground" aria-hidden/><div><p className="text-sm text-muted-foreground">{t(label)}</p>
          <strong className="text-2xl font-semibold tabular-nums">{value??'—'}</strong></div></div>)}
    </div>
    {list.error?<ErrorState description={list.error} onRetry={()=>void list.run()}/>:null}
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <section className={cn(panel,'min-w-0 p-4 sm:p-5 xl:flex xl:h-[calc(100dvh-23rem)] xl:min-h-[32rem] xl:flex-col')} aria-label={t('daily.list')}>
        <h2 className="text-lg font-semibold">{t('daily.list')}</h2>
        <p className="mb-4 mt-1 text-xs leading-5 text-muted-foreground">{t('daily.syncHint')}</p>
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" aria-hidden/>
          <label htmlFor="work-search" className="sr-only">{t('daily.search')}</label><Input id="work-search" className="h-11 pl-9" value={search} placeholder={t('daily.search')} onChange={event=>setSearch(event.target.value)}/></div>
        <div className="my-3 flex flex-wrap gap-1.5" aria-label={t('daily.list')}>
          {(['today','overdue','completed','history'] as const).map(item=><Button key={item} variant={view===item?'default':'outline'} className="min-h-11 px-3" aria-pressed={view===item} onClick={()=>{setView(item);setPage(1);}}>
            {item==='history'?<History className="h-4 w-4" aria-hidden/>:null}{t(`daily.${item}`)}{item==='overdue'&&data?` (${data.stats.overdue})`:''}</Button>)}
        </div>
        {list.loading&&!data?<InlineLoader/>:null}
        <ul className="max-h-[34rem] space-y-1.5 overflow-y-auto pr-1 xl:min-h-0 xl:max-h-none xl:flex-1" aria-label={t('daily.list')}>
          {data?.items.map(row=><li key={row.id}><button type="button" aria-pressed={selected===row.id} onClick={()=>{setSelected(row.id);setActionError('');setNotice('');setDeferring(false);}}
            className={cn('flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring',selected===row.id?'border-amber-600/40 bg-amber-500/5':'border-transparent hover:border-border hover:bg-surface')}>
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-sm font-medium" aria-hidden>{initials(row.customer.company||row.customer.name)}</span>
            <span className="min-w-0 flex-1"><span className="mb-1 flex flex-wrap items-start justify-between gap-2"><strong className="break-words text-sm">{row.customer.company||row.customer.name}</strong><WorkStatus status={row.status}/></span>
              <span className="flex gap-1 text-sm leading-5"><ClipboardList className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden/>{row.sourceKind==='automation'?t('daily.researchTitle'):row.title}</span>
              <span className="mt-1 block text-xs leading-5 text-muted-foreground">{t('daily.reason')}：{row.sourceKind==='automation'?t('daily.sourceReason'):row.reason}</span>
              {row.plannedDay!==data.day?<span className="mt-1 block text-xs font-medium text-amber-800 dark:text-amber-300">{t('daily.scheduledFor',{day:row.plannedDay})}</span>:null}
              {row.reviewRequired?<span className="mt-1 block text-xs font-medium text-amber-800 dark:text-amber-300">{t('daily.review')}</span>:null}
            </span></button></li>)}
        </ul>
        {data&&!data.total?<p className="py-10 text-center text-sm leading-6 text-muted-foreground">{!query&&view==='today'?t('daily.waiting'):t('daily.noMatches')}</p>:null}
        {data&&data.total>data.limit?<div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
          <span>{t('daily.page',{page,total:data.total})}</span><div className="flex gap-2"><Button variant="outline" className="min-h-11" disabled={page===1} onClick={()=>setPage(p=>p-1)}>{t('daily.previous')}</Button><Button variant="outline" className="min-h-11" disabled={page*data.limit>=data.total} onClick={()=>setPage(p=>p+1)}>{t('daily.nextPage')}</Button></div></div>:null}
      </section>
      <section className={cn(panel,'min-w-0 space-y-3 p-4 sm:p-5 xl:flex xl:h-[calc(100dvh-23rem)] xl:min-h-[32rem] xl:flex-col')} aria-label={t('daily.notes')} aria-busy={detail.loading||busy}>
        {detail.error?<ErrorState description={detail.error} onRetry={()=>void detail.run()}/>:null}
        {actionError?<p role="alert" className="text-sm text-destructive">{actionError}</p>:null}
        {notice?<p role="status" className="flex items-center gap-2 text-sm text-status-developed"><Check className="h-4 w-4" aria-hidden/>{notice}</p>:null}
        {detail.loading&&!info?<InlineLoader/>:null}
        {!selected&&!list.loading?<p className="py-24 text-center text-sm text-muted-foreground">{t('daily.noSelection')}</p>:null}
        {info&&draft?<>
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h2 className="break-words text-xl font-semibold">{info.customer.company||info.customer.name}</h2><p className="mt-1 text-sm text-muted-foreground">{info.customer.name}</p></div>
            <Button variant="outline" className="min-h-11" loading={currentAi?.loading} disabled={info.task.status==='completed'} onClick={()=>void research()}><Sparkles className="h-4 w-4" aria-hidden/>{t('daily.ai')}</Button></div>
          <div className="space-y-3 xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:pr-2" data-testid="daily-detail-body">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2.5 text-sm"><span>{t('daily.todayTask')}：{info.task.sourceKind==='automation'?t('daily.researchTitle'):info.task.title}</span><WorkStatus status={info.task.status}/></div>
          {info.task.reviewRequired?<p role="status" className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-sm leading-6 text-amber-900 dark:text-amber-200"><strong>{t('daily.review')}</strong><br/>{t('daily.reviewHint')}</p>:null}
          {currentAi?.loading?<p role="status" className="flex items-center gap-2 rounded-lg border border-border bg-surface p-3 text-sm"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden/>{t('daily.aiRunning')}</p>:null}
          {currentAi?.error?<p role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">{currentAi.error}</p>:null}
          <div className={block}><h3 className="mb-1 flex items-center gap-2 text-sm font-semibold"><Users className="h-4 w-4" aria-hidden/>{t('daily.doToday')}</h3><p className="mb-3 text-xs leading-5 text-muted-foreground">{t('daily.instruction')}</p>
            <fieldset disabled={busy||info.task.status==='completed'}><legend className="sr-only">{t('daily.doToday')}</legend>{checks.map(check=><label key={check} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm leading-5"><input type="checkbox" className="h-4 w-4 shrink-0 accent-foreground" checked={draft.checks.includes(check)} onChange={event=>edit({checks:event.target.checked?[...draft.checks,check]:draft.checks.filter(c=>c!==check)})}/>{t(`daily.${check}`)}</label>)}</fieldset>
          </div>
          <div className={block}><h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Mail className="h-4 w-4" aria-hidden/>{t('daily.automation')}</h3>
            {info.automation.length?<ul className="space-y-2 text-xs leading-5 text-muted-foreground">{info.automation.map(letter=><li key={letter.id} className="flex flex-wrap items-center gap-x-2"><span>{formatShortDateTime(letter.at)}</span><span>{letter.step?t('daily.step',{step:letter.step}):'—'}</span><span>{LETTER_STATUS_LABEL[letter.status as keyof typeof LETTER_STATUS_LABEL]??letter.status}</span>{letter.channel==='mock'?<span className="rounded border border-amber-500/20 px-1.5 text-amber-800 dark:text-amber-300">{t('daily.mock')}</span>:null}</li>)}</ul>:<p className="text-xs leading-5 text-muted-foreground">{t('daily.autoWaiting')}</p>}
          </div>
          <div className={block}><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><label htmlFor="work-notes" className="text-sm font-semibold">{t('daily.notes')}</label><Button asChild variant="link" className="min-h-11 px-0"><Link to={customerDetailPath(info.task.customerId)}>{t('daily.customer')}</Link></Button></div>
            {info.customer.industry||info.customer.interestedProducts?<p className="mb-3 text-xs leading-5 text-muted-foreground">{[info.customer.industry,info.customer.interestedProducts].filter(Boolean).join(' · ')}</p>:null}
            {info.task.analysisId?<Button variant="ghost" className="mb-2 min-h-11" onClick={()=>openAnalysis(info.task.analysisId!,info.task.customerId)}>{t('daily.evidence')}</Button>:null}
            {currentAi?.result&&info.task.status!=='completed'?<div className="mb-3 rounded-lg border border-border bg-surface p-3 text-sm"><p className="mb-2 text-xs text-muted-foreground">{t('daily.aiReady')}</p>
              {currentAi.result.facts.slice(0,4).map((fact,index)=><p key={index} className="mb-1 text-xs leading-5">• {fact.text}</p>)}
              <div className="mt-2 flex flex-wrap gap-2"><Button variant="outline" className="min-h-11" onClick={()=>{const result=currentAi.result!;const text=[t('daily.facts'),...result.facts.map(f=>'• '+f.text),t('daily.gaps'),...result.gaps.map(f=>'• '+f.text),t('daily.recommendations'),...result.recommendations.map(f=>'• '+f.text)].join('\n');const note=(draft.note?draft.note+'\n\n':'')+text;if(note.length>5000){setActionError(t('daily.notesTooLong'));return;}edit({note,analysisId:result.id});}}>{t('daily.useAi')}</Button><Button variant="ghost" className="min-h-11" onClick={()=>openAnalysis(currentAi.result!.id,info.task.customerId)}>{t('daily.evidence')}</Button></div></div>:null}
            <Textarea id="work-notes" className="min-h-24 text-sm leading-6" maxLength={5000} disabled={busy||info.task.status==='completed'} value={draft.note} placeholder={t('daily.notesHint')} onChange={event=>edit({note:event.target.value})}/>
          </div>
          <div className={block}><h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><CalendarDays className="h-4 w-4" aria-hidden/>{t('daily.next')}</h3>
            <label className="sr-only" htmlFor="work-next-action">{t('daily.nextAction')}</label><Input id="work-next-action" className="mb-3 min-h-11" maxLength={1000} disabled={busy||info.task.status==='completed'} value={draft.nextAction} placeholder={t('daily.nextAction')} onChange={event=>edit({nextAction:event.target.value})}/>
            <label htmlFor="work-next-day" className="mr-3 text-xs text-muted-foreground">{t('daily.nextDay')}</label><Input id="work-next-day" type="date" className="inline-flex h-11 w-44" disabled={busy||info.task.status==='completed'} value={draft.nextDay} onChange={event=>edit({nextDay:event.target.value})}/>
          </div>
          </div>
          {info.task.status!=='completed'?<div className="flex flex-wrap gap-2 pt-1"><Button className="min-h-11" loading={busy} onClick={()=>void save('complete')}><Check className="h-4 w-4" aria-hidden/>{t('daily.complete')}</Button><Button variant="outline" className="min-h-11" disabled={busy} onClick={()=>void save('save')}>{t('daily.save')}</Button><Button variant="ghost" className="min-h-11" disabled={busy} onClick={()=>setDeferring(!deferring)}>{t('daily.defer')}</Button></div>:null}
          {deferring?<div className="rounded-lg border border-border bg-surface p-3"><p className="mb-3 text-sm leading-6">{t('daily.deferHint')}</p><Button variant="outline" className="min-h-11" disabled={busy} onClick={()=>void save('defer')}>{t('daily.deferConfirm')}</Button></div>:null}
          <p className="text-xs text-muted-foreground">{drafts[key]?t('daily.unsaved'):t('daily.savedAt',{time:formatShortDateTime(info.task.updatedAt)})}</p>
          <details className="max-h-40 shrink-0 overflow-y-auto border-t border-border pt-2"><summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium"><History className="h-4 w-4" aria-hidden/>{t('daily.taskHistory')}</summary>
            <ol className="space-y-3 pb-2 text-xs leading-5 text-muted-foreground">{info.task.history?.map((entry,index)=><li key={index}><p>{formatShortDateTime(entry.at)} · {t(({arranged:'daily.arranged',start:'daily.start',save:'daily.saveEvent',complete:'daily.completeEvent',defer:'daily.deferEvent'} as const)[entry.action])} · {entry.day}</p>{entry.note?<p className="mt-1 whitespace-pre-wrap break-words">{entry.note}</p>:null}</li>)}</ol>
          </details>
        </>:null}
      </section>
    </div>
  </div>;
}
