import * as React from 'react';
import { Archive, ArrowRight, Building2, CircleHelp, Mail, Pencil, Plus, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { usePageTitle } from '@/hooks/use-ui';
import { ProjectLogo } from '@/components/projects/project-logo';
import { ProjectSalesTeams } from '@/components/projects/project-sales-teams';
import { useProjectStore } from '@/store/project.store';
import { useMetaStore } from '@/store/meta.store';
import { selectCanManageProjects, selectIsAdmin, useAuthStore } from '@/store/auth.store';
import { STORAGE_KEYS } from '@/constants';
import { writeStorage } from '@/lib/utils';
import { useI18n } from '@/i18n';
import type { Project, ProjectBrandProfile } from '@/types';

const slugify = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
type ProjectForm = Record<'name' | 'code' | 'slug' | 'industry' | 'companyName' | 'website' | 'moq' | 'senderName' | 'mailFrom' | 'mailProfileKey', string> & { logoImage: string; coverImage: string; mailTransport: 'mock' | 'smtp' };
const EMPTY_FORM: ProjectForm = { name: '', code: '', slug: '', industry: '', companyName: '', website: '', moq: '', senderName: '', mailFrom: '', mailProfileKey: '', logoImage: '', coverImage: '', mailTransport: 'mock' };

type BrandForm = Required<Pick<ProjectBrandProfile,
  'label' | 'identity' | 'offerSummary' | 'outreachFocus' | 'avoidTopics' | 'insightLabel' | 'insightExamples'
  | 'proofExamples' | 'ctaExamples' | 'subjectFocus' | 'signatureTitle'>> & { signatureLines: string };
const EMPTY_BRAND: BrandForm = {
  label: '', identity: '', offerSummary: '', outreachFocus: '', avoidTopics: '', insightLabel: '',
  insightExamples: '', proofExamples: '', ctaExamples: '', subjectFocus: '', signatureTitle: '', signatureLines: '',
};
function brandFormFrom(project: Project): BrandForm {
  const brand = project.brandProfile ?? {};
  return {
    label: brand.label ?? '', identity: brand.identity ?? '', offerSummary: brand.offerSummary ?? '',
    outreachFocus: brand.outreachFocus ?? '', avoidTopics: brand.avoidTopics ?? '',
    insightLabel: brand.insightLabel ?? '', insightExamples: brand.insightExamples ?? '',
    proofExamples: brand.proofExamples ?? '', ctaExamples: brand.ctaExamples ?? '',
    subjectFocus: brand.subjectFocus ?? '', signatureTitle: brand.signatureTitle ?? '',
    signatureLines: (brand.signatureLines ?? []).join('\n'),
  };
}

function BrandTextArea({
  id, label, value, onChange, rows = 2,
}: {
  id: string; label: string; value: string; rows?: number;
  onChange: (value: string) => void;
}): React.JSX.Element {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Textarea id={id} className="mt-1.5" rows={rows} value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

export function ProjectsPage(): React.JSX.Element {
  const { t } = useI18n();
  usePageTitle(t('projects.title'));
  const isAdmin = useAuthStore(selectIsAdmin);
  const canManage = useAuthStore(selectCanManageProjects);
  const items = useProjectStore((state) => state.items);
  const activeProject = useProjectStore((state) => state.activeProject);
  const createProject = useProjectStore((state) => state.createProject);
  const updateProject = useProjectStore((state) => state.updateProject);
  const deleteProject = useProjectStore((state) => state.deleteProject);
  const switchProject = useProjectStore((state) => state.switchProject);
  const [open, setOpen] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState<ProjectForm>(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = React.useState<Project | null>(null);
  const [deleteConfirm, setDeleteConfirm] = React.useState('');
  const [deleting, setDeleting] = React.useState(false);
  const [brandTarget, setBrandTarget] = React.useState<Project | null>(null);
  const [brandForm, setBrandForm] = React.useState<BrandForm>(EMPTY_BRAND);
  const [brandSaving, setBrandSaving] = React.useState(false);
  const [teamsOpen, setTeamsOpen] = React.useState(false);

  const openCreate = () => { setEditingId(null); setForm(EMPTY_FORM); setOpen(true); };
  const openEdit = (project: Project) => {
    setEditingId(project.id);
    setForm({ name: project.name, code: project.code, slug: project.slug, industry: project.industry ?? '',
      companyName: project.companyName, website: project.website ?? '', moq: project.moq ?? '',
      senderName: project.senderName ?? '', mailFrom: project.mailFrom ?? '', mailProfileKey: project.mailProfileKey,
      logoImage: project.logoImage ?? '', coverImage: project.coverImage ?? '', mailTransport: project.mailChannel === 'smtp' ? 'smtp' : 'mock' });
    setOpen(true);
  };

  const applyLogo = async (file?: File) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { toast.error('请选择 PNG / JPG / WebP 图片'); return; }
    if (file.size > 4 * 1024 ** 2) { toast.error('Logo 请小于 4MB'); return; }
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 512 / bitmap.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const logoImage = canvas.toDataURL('image/png');
      if (logoImage.length > 590000) { toast.error('Logo 文件仍偏大，请换一张更简单的图片'); return; }
      setForm((value) => ({ ...value, logoImage }));
    } catch {
      toast.error('图片读取失败，请换一张试试');
    }
  };

  const applyCover = async (file?: File) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { toast.error('请选择 PNG / JPG / WebP 图片'); return; }
    if (file.size > 8 * 1024 ** 2) { toast.error('图片请小于 8MB'); return; }
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1280 / bitmap.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      setForm((value) => ({ ...value, coverImage: canvas.toDataURL('image/jpeg', 0.82) }));
    } catch {
      toast.error('图片读取失败，请换一张试试');
    }
  };

  const openBrand = (project: Project) => {
    setBrandTarget(project);
    setBrandForm(brandFormFrom(project));
  };

  const saveBrand = async () => {
    if (!brandTarget) return;
    setBrandSaving(true);
    try {
      const brandProfile: ProjectBrandProfile = Object.fromEntries(
        Object.entries(brandForm).map(([key, value]) => [key, value.trim()]).filter(([, value]) => Boolean(value)),
      ) as ProjectBrandProfile;
      brandProfile.signatureLines = brandForm.signatureLines.split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 8);
      await updateProject(brandTarget.id, { brandProfile });
      toast.success(t('projects.brandSaved'));
      setBrandTarget(null);
    } catch (error) {
      toast.error(t('errors.generic'), { description: error instanceof Error ? error.message : '' });
    } finally { setBrandSaving(false); }
  };

  const submit = async () => {
    const slug = slugify(form.slug || form.name);
    if (!form.name.trim() || !form.companyName.trim() || (!editingId && (!form.code.trim() || !slug))) return;
    setSaving(true);
    try {
      if (editingId) {
        await updateProject(editingId, { name: form.name.trim(), industry: form.industry.trim(), companyName: form.companyName.trim(),
          website: form.website.trim(), moq: form.moq.trim(), senderName: form.senderName.trim(), mailFrom: form.mailFrom.trim(),
          mailProfileKey: slugify(form.mailProfileKey || form.slug), mailTransport: form.mailTransport, logoImage: form.logoImage, coverImage: form.coverImage });
        if (editingId === activeProject?.id) useMetaStore.getState().setMailChannel(form.mailTransport);
        toast.success('项目资料已更新');
      } else {
        const created = await createProject({ name: form.name.trim(), code: form.code.trim().toUpperCase(), slug,
          industry: form.industry.trim(), companyName: form.companyName.trim(), website: form.website.trim(), moq: form.moq.trim(),
          senderName: form.senderName.trim(), mailFrom: form.mailFrom.trim(), mailProfileKey: slugify(form.mailProfileKey || slug),
          mailTransport: form.mailTransport, logoImage: form.logoImage, coverImage: form.coverImage });
        toast.success('项目工作空间已创建', { description: `${form.name} 已与其他项目严格隔离` });
        localStorage.setItem(STORAGE_KEYS.activeProject, created.id);
        window.location.assign('/onboarding');
        return;
      }
      setForm(EMPTY_FORM);
      setEditingId(null);
      setOpen(false);
    } catch (error) {
      toast.error(editingId ? '项目资料更新失败' : '项目创建失败', {
        description: error instanceof Error ? error.message : '请稍后重试',
      });
    } finally { setSaving(false); }
  };

  const toggleArchive = async (id: string, archived: boolean) => {
    try {
      await updateProject(id, { status: archived ? 'active' : 'archived' });
      toast.success(archived ? '项目已恢复' : '项目已归档');
    } catch (error) {
      toast.error(archived ? '恢复项目失败' : '归档项目失败', {
        description: error instanceof Error ? error.message : '请稍后重试',
      });
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleteConfirm !== deleteTarget.name) return;
    setDeleting(true);
    try {
      await deleteProject(deleteTarget.id);
      toast.success('项目已删除', { description: `${deleteTarget.name} 及其数据已永久移除` });
      setDeleteTarget(null);
      setDeleteConfirm('');
    } catch (error) {
      toast.error('删除项目失败', { description: error instanceof Error ? error.message : '请稍后重试' });
    } finally { setDeleting(false); }
  };

  return (
    <div className="workspace-page">
      <PageHeader title={t('projects.title')} description={t('projects.subtitle')}
        actions={isAdmin ? <Button type="button" size="sm" onClick={openCreate}><Plus className="h-4 w-4" aria-hidden />{t('projects.new')}</Button> : undefined} />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {items.map((project, idx) => {
          const isCurrent = project.id === activeProject?.id;
          const bannerTone = idx % 3 === 0
            ? 'from-[#F4F2ED] via-[#FAF9F6] to-[#ECE9E2] text-[#181716] border-b border-border/75'
            : idx % 3 === 1
              ? 'from-[#181716] via-[#222120] to-[#131312] text-[#FAF9F7]'
              : 'from-[#EDEDEA] via-[#F6F5F2] to-[#E5E4DF] text-[#181716] border-b border-border/75';
          return (
          <Card key={project.id} className={'flex flex-col overflow-hidden transition-[border-color,box-shadow] ' + (project.status === 'archived' ? 'opacity-70' : isCurrent ? 'border-foreground/55 ring-1 ring-foreground/15' : 'hover:border-foreground/30')}>
            {project.coverImage ? (
              <div className="relative h-36 w-full overflow-hidden bg-muted">
                <img src={project.coverImage} alt={`${project.name} 封面`} className="h-full w-full object-cover" loading="lazy" />
              </div>
            ) : (
              <div className={`relative flex h-36 w-full flex-col justify-between bg-gradient-to-br p-5 ${bannerTone}`}>
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.18em] opacity-70">{project.code}</span>
                  <ProjectLogo project={project} size="sm" compact />
                </div>
                <div>
                  <p className="truncate text-lg font-bold tracking-[0.03em]">{project.name.toUpperCase()}</p>
                  <p className="mt-0.5 truncate text-[11px] opacity-70">{project.industry || project.companyName}</p>
                </div>
              </div>
            )}
            <CardHeader className="flex-row items-start justify-between gap-3 space-y-0 pb-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="min-w-0">
                  <CardTitle className="truncate text-base" title={project.name}>{project.name}</CardTitle>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">{project.code} · {project.industry || '未设置行业'}</p>
                </div>
              </div>
              <Badge variant="outline" className="shrink-0 gap-1.5">
                <span className={isCurrent && project.status !== 'archived' ? 'h-1.5 w-1.5 rounded-full bg-emerald-600' : 'h-1.5 w-1.5 rounded-full bg-muted-foreground/45'} aria-hidden />
                {project.status === 'archived' ? '已归档' : isCurrent ? '当前使用' : '可切换'}
              </Badge>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col justify-between space-y-3 pt-1 text-[0.8125rem]">
              <dl className="space-y-2 border-t border-border/70 pt-3 text-xs">
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="shrink-0 text-muted-foreground">公司主体</dt>
                  <dd className="min-w-0 truncate font-medium text-foreground" title={project.companyName}>{project.companyName}</dd>
                </div>
                {project.moq ? (
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="shrink-0 text-muted-foreground">默认 MOQ</dt>
                    <dd className="min-w-0 truncate font-medium tabular-nums text-foreground">{project.moq}</dd>
                  </div>
                ) : null}
                <div className="flex items-center justify-between gap-2">
                  <dt className="shrink-0 text-muted-foreground">发送模式</dt>
                  <dd className="flex items-center gap-1.5">
                    <Badge variant={project.mailChannel === 'smtp' ? 'outline' : 'muted'}>{project.mailChannel === 'smtp' ? '邮箱直发' : '模拟发送'}</Badge>
                    {project.isDefault ? <Badge variant="secondary">默认</Badge> : null}
                  </dd>
                </div>
              </dl>

              <div className="space-y-2 border-t border-border/75 pt-3">
                {project.status === 'active' && !isCurrent ? (
                  <Button type="button" size="sm" className="w-full" onClick={() => switchProject(project.id)}>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden />打开工作空间
                  </Button>
                ) : null}
                <div className="flex flex-wrap gap-1.5">
                  {isCurrent && canManage && project.status === 'active' && <Button type="button" size="sm" variant="outline"
                    onClick={() => setTeamsOpen(true)}>{t('sales.teams')}</Button>}
                  <Button type="button" variant="outline" size="sm" disabled={project.status !== 'active'} onClick={() => { writeStorage(STORAGE_KEYS.activeProject, project.id); window.location.assign('/projects/integrations'); }}>{t('integrations.title')}</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => openBrand(project)}><Sparkles className="h-3.5 w-3.5" aria-hidden />{t('projects.brandTitle')}</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => openEdit(project)}><Pencil className="h-3.5 w-3.5" aria-hidden />{t('common.edit')}</Button>
                  <Button type="button" variant="ghost" size="sm"
                    disabled={project.isDefault || (isCurrent && project.status === 'active')}
                    aria-describedby={`project-archive-help-${project.id}`}
                    onClick={() => void toggleArchive(project.id, project.status === 'archived')}>
                    {project.status === 'archived' ? <RotateCcw className="h-3.5 w-3.5" aria-hidden /> : <Archive className="h-3.5 w-3.5" aria-hidden />}
                    {project.status === 'archived' ? '恢复' : '归档'}
                  </Button>
                  {!project.isDefault && isAdmin ? <Button type="button" variant="ghost" size="sm" className="ml-auto text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => { setDeleteTarget(project); setDeleteConfirm(''); }} aria-label={`删除项目 ${project.name}`}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </Button> : null}
                </div>
                {project.isDefault || (isCurrent && project.status === 'active') ? (
                  <p id={`project-archive-help-${project.id}`} className="text-[11px] text-muted-foreground">
                    {project.isDefault ? '默认项目保留历史数据，不能归档。' : '当前使用中；切换到别的项目后可归档。'}
                  </p>
                ) : null}
              </div>
            </CardContent>
          </Card>
          );
        })}
      </div>

      <div role="note" className="callout-sage flex items-center gap-3">
        <CircleHelp className="h-4 w-4 shrink-0 text-foreground" aria-hidden />
        <span>
          <strong className="font-semibold text-foreground">项目隔离保护：</strong>
          项目切换只改变当前工作上下文；各品牌的客户档案、知识库、产品价格、报价单及发送策略严格隔离，互不混淆。
        </span>
      </div>

      {canManage && activeProject && teamsOpen && <ProjectSalesTeams key={activeProject.id} onClose={() => setTeamsOpen(false)} />}
      <Dialog open={open} onOpenChange={(next) => !saving && setOpen(next)}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Building2 className="h-4 w-4 text-primary" aria-hidden />{editingId ? '编辑项目资料' : '新建项目工作空间'}</DialogTitle><DialogDescription>公司资料用于邮件署名和项目展示。发件通道在这里切换，业务员个人邮箱仍需在用户管理中配置。</DialogDescription></DialogHeader>
          <DialogBody className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Label htmlFor="project-name">项目名称</Label><Input id="project-name" className="mt-1.5" value={form.name} onChange={(e) => { const name = e.target.value; setForm((v) => ({ ...v, name, companyName: v.companyName === v.name ? name : v.companyName })); }} placeholder="例如 Outdoor Gear" /></div>
            <div><Label htmlFor="project-code">项目代码</Label><Input id="project-code" className="mt-1.5" value={form.code} disabled={Boolean(editingId)} onChange={(e) => setForm((v) => ({ ...v, code: e.target.value }))} placeholder="OUTDOOR" /></div>
            <div><Label htmlFor="project-industry">行业</Label><Input id="project-industry" className="mt-1.5" value={form.industry} onChange={(e) => setForm((v) => ({ ...v, industry: e.target.value }))} placeholder="户外用品外贸" /></div>
            <div className="sm:col-span-2"><Label htmlFor="project-company">公司主体</Label><Input id="project-company" className="mt-1.5" value={form.companyName} onChange={(e) => setForm((v) => ({ ...v, companyName: e.target.value }))} placeholder="用于邮件签名和占位符" /></div>
            <div><Label htmlFor="project-website">公司网站</Label><Input id="project-website" className="mt-1.5" value={form.website} onChange={(e) => setForm((v) => ({ ...v, website: e.target.value }))} placeholder="https://example.com" /></div>
            <div><Label htmlFor="project-moq">默认 MOQ</Label><Input id="project-moq" className="mt-1.5" value={form.moq} onChange={(e) => setForm((v) => ({ ...v, moq: e.target.value }))} placeholder="100 pcs" /></div>
            <div><Label htmlFor="project-sender">发件人名称</Label><Input id="project-sender" className="mt-1.5" value={form.senderName} onChange={(e) => setForm((v) => ({ ...v, senderName: e.target.value }))} placeholder="Sales Team" /></div>
            <div><Label htmlFor="project-mail-from">发件地址显示</Label><Input id="project-mail-from" className="mt-1.5" value={form.mailFrom} onChange={(e) => setForm((v) => ({ ...v, mailFrom: e.target.value }))} placeholder="Sales <sales@example.com>" /></div>
            <div><Label htmlFor="project-slug">项目标识</Label><Input id="project-slug" className="mt-1.5" value={form.slug} disabled={Boolean(editingId)} onChange={(e) => setForm((v) => ({ ...v, slug: slugify(e.target.value) }))} placeholder={slugify(form.name) || 'outdoor-gear'} /></div>
            <div><Label htmlFor="project-profile">邮箱配置标识</Label><Input id="project-profile" className="mt-1.5" value={form.mailProfileKey} onChange={(e) => setForm((v) => ({ ...v, mailProfileKey: slugify(e.target.value) }))} placeholder={slugify(form.slug || form.name) || 'outdoor-gear'} /></div>
            <div className="sm:col-span-2 rounded-lg border bg-muted/20 p-3">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <Label htmlFor="project-mail-transport" className="flex items-center gap-2"><Mail className="h-4 w-4 text-primary" aria-hidden />真实发送（SMTP）</Label>
                  <p className="mt-1 text-xs text-muted-foreground">开启后开发信通过业务员的个人发件邮箱真实投递；关闭时只模拟发送，不会发出邮件。</p>
                </div>
                <Switch id="project-mail-transport" checked={form.mailTransport === 'smtp'} disabled={saving}
                  onCheckedChange={(checked) => setForm((value) => ({ ...value, mailTransport: checked ? 'smtp' : 'mock' }))}
                  aria-label="启用真实发送" />
              </div>
              <p className={`mt-2 text-xs ${form.mailTransport === 'smtp' ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}>
                {form.mailTransport === 'smtp'
                  ? '请确认该项目下需要发信的业务员都已在「用户管理」配置并验证个人发件邮箱。'
                  : '当前为模拟发送，草稿和统计照常记录，但不会真实投递。'}
              </p>
            </div>
            <div className="sm:col-span-2 space-y-2">
              <Label htmlFor="project-logo">项目 Logo（可选）</Label>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex h-16 w-32 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-white p-2">
                  {form.logoImage ? <img src={form.logoImage} alt="Logo 预览" className="max-h-full max-w-full object-contain" /> : <span className="text-[11px] text-muted-foreground">未上传</span>}
                </div>
                <Input id="project-logo" type="file" accept="image/png,image/jpeg,image/webp" className="max-w-[16rem]" onChange={(event) => { void applyLogo(event.target.files?.[0]); event.target.value = ''; }} />
                {form.logoImage ? <Button type="button" variant="ghost" size="sm" onClick={() => setForm((value) => ({ ...value, logoImage: '' }))}>移除 Logo</Button> : null}
              </div>
              <p className="text-xs text-muted-foreground">建议使用透明背景 PNG，自动压缩到 512px 宽。Logo 会显示在左侧栏品牌区、项目卡片和顶部项目切换器中；Genesis / IRONHUE 未上传时使用内置品牌 Logo。</p>
            </div>
            <div className="sm:col-span-2 space-y-2">
              <Label htmlFor="project-cover">封面图（可选）</Label>
              <div className="flex flex-wrap items-center gap-3">
                <div className="h-16 w-28 shrink-0 overflow-hidden rounded-md border bg-muted">
                  {form.coverImage ? <img src={form.coverImage} alt="封面预览" className="h-full w-full object-cover" /> : null}
                </div>
                <Input id="project-cover" type="file" accept="image/png,image/jpeg,image/webp" className="max-w-[16rem]" onChange={(event) => { void applyCover(event.target.files?.[0]); event.target.value = ''; }} />
                {form.coverImage ? <Button type="button" variant="ghost" size="sm" onClick={() => setForm((value) => ({ ...value, coverImage: '' }))}>移除封面</Button> : null}
              </div>
              <p className="text-xs text-muted-foreground">建议 16:9 横图，将同步用于项目卡片和今日工作客户主卡背景；会自动压缩到 1280px 宽保存。</p>
            </div>
            <p className="sm:col-span-2 -mt-2 text-xs text-muted-foreground">项目标识创建后不能改。邮箱配置代码用来对应项目邮箱，改之前先和管理员确认。</p>
          </DialogBody>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={saving}>取消</Button><Button type="button" loading={saving} disabled={!form.name.trim() || !form.companyName.trim() || (!editingId && !form.code.trim())} onClick={() => void submit()}>{editingId ? '保存修改' : '创建项目'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(brandTarget)} onOpenChange={(next) => { if (!brandSaving && !next) setBrandTarget(null); }}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-primary" aria-hidden />{t('projects.brandTitle')}{brandTarget ? ` · ${brandTarget.name}` : ''}</DialogTitle>
            <DialogDescription>{t('projects.brandHint')}</DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-3 sm:grid-cols-2">
            <BrandTextArea id="brand-label" label="行业称谓 / Label" value={brandForm.label} onChange={(v) => setBrandForm((f) => ({ ...f, label: v }))} />
            <BrandTextArea id="brand-signature-title" label={t('projects.signatureTitle')} value={brandForm.signatureTitle} onChange={(v) => setBrandForm((f) => ({ ...f, signatureTitle: v }))} />
            <BrandTextArea id="brand-identity" label={t('projects.brandIdentity')} value={brandForm.identity} onChange={(v) => setBrandForm((f) => ({ ...f, identity: v }))} rows={3} />
            <BrandTextArea id="brand-offer" label={t('projects.brandOffer')} value={brandForm.offerSummary} onChange={(v) => setBrandForm((f) => ({ ...f, offerSummary: v }))} rows={3} />
            <BrandTextArea id="brand-outreach" label={t('projects.brandOutreach')} value={brandForm.outreachFocus} onChange={(v) => setBrandForm((f) => ({ ...f, outreachFocus: v }))} rows={3} />
            <BrandTextArea id="brand-avoid" label={t('projects.brandAvoid')} value={brandForm.avoidTopics} onChange={(v) => setBrandForm((f) => ({ ...f, avoidTopics: v }))} rows={3} />
            <BrandTextArea id="brand-insight-label" label="洞察标题 / Insight label" value={brandForm.insightLabel} onChange={(v) => setBrandForm((f) => ({ ...f, insightLabel: v }))} />
            <BrandTextArea id="brand-subject" label={t('projects.brandSubject')} value={brandForm.subjectFocus} onChange={(v) => setBrandForm((f) => ({ ...f, subjectFocus: v }))} />
            <BrandTextArea id="brand-insights" label="洞察示例 / Insight examples" value={brandForm.insightExamples} onChange={(v) => setBrandForm((f) => ({ ...f, insightExamples: v }))} rows={3} />
            <BrandTextArea id="brand-proof" label={t('projects.brandProof')} value={brandForm.proofExamples} onChange={(v) => setBrandForm((f) => ({ ...f, proofExamples: v }))} rows={3} />
            <BrandTextArea id="brand-cta" label={t('projects.brandCta')} value={brandForm.ctaExamples} onChange={(v) => setBrandForm((f) => ({ ...f, ctaExamples: v }))} rows={3} />
            <BrandTextArea id="brand-signature-lines" label={t('projects.signatureLines')} value={brandForm.signatureLines} onChange={(v) => setBrandForm((f) => ({ ...f, signatureLines: v }))} rows={3} />
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setBrandTarget(null)} disabled={brandSaving}>{t('common.cancel')}</Button>
            <Button type="button" loading={brandSaving} onClick={() => void saveBrand()}>{t('projects.saveBrand')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleteTarget)} onOpenChange={(next) => { if (!deleting && !next) setDeleteTarget(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Trash2 className="h-4 w-4 text-destructive" aria-hidden />删除项目「{deleteTarget?.name}」？</DialogTitle>
            <DialogDescription>该项目下的客户、邮件、开发信、模板、报价、知识库、助手任务与统计数据会被永久删除，无法恢复。默认项目不能删除。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2">
            <Label htmlFor="delete-project-confirm">输入项目名称 <span className="font-semibold text-foreground">{deleteTarget?.name}</span> 以确认</Label>
            <Input id="delete-project-confirm" value={deleteConfirm} onChange={(event) => setDeleteConfirm(event.target.value)} autoComplete="off" placeholder={deleteTarget?.name} />
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={deleting} onClick={() => setDeleteTarget(null)}>取消</Button>
            <Button type="button" variant="destructive" loading={deleting} disabled={!deleteTarget || deleteConfirm !== deleteTarget.name} onClick={() => void confirmDelete()}>永久删除</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
