/**
 * 客户管理页
 * ------------------------------------------------------------------
 * 组合：页头操作区 + 筛选栏 + 表格 + 分页 + 批量操作条 + 各类弹窗。
 * 数据与条件全部托管在 useCustomerStore，页面只负责「组装」与「交互反馈」。
 */
import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {useUiStore} from '@/store/ui.store';
import { toast } from 'sonner';
import { Download, FileSpreadsheet, Columns3, Table2, Trash2, UserPlus } from 'lucide-react';
import { CustomerKanban } from '@/components/customers/customer-kanban';
import { PageHeader } from '@/components/common/page-header';
import { DataPagination } from '@/components/common/data-pagination';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { CustomerTable } from '@/components/customers/customer-table';
import { CustomerPreviewPanel } from '@/components/customers/customer-preview-panel';
import { CustomerRecycleBin } from '@/components/customers/customer-recycle-bin';
import { AccountMigrationReview } from '@/components/customers/account-migration-review';
import { CustomerPublicPool } from '@/components/customers/customer-public-pool';
import { useSalesAccess } from '@/hooks/use-sales-access';
import { useAsync } from '@/hooks/use-async';
import { useProjectStore } from '@/store/project.store';
import type { CustomerQuickEditPatch } from '@/components/customers/customer-quick-edit';
import { CustomerFilters, type CustomerFilterValues } from '@/components/customers/customer-filters';
import { BulkActionsBar } from '@/components/customers/bulk-actions-bar';
import { OutreachSequenceDialog } from '@/components/customers/outreach-sequence-dialog';
import { DraftCleanupDialog } from '@/components/customers/draft-cleanup-dialog';
import {
  BulkActionDialog,
  type BulkActionKind,
  type BulkActionPayload,
} from '@/components/customers/bulk-action-dialog';
import { CustomerFormDialog } from '@/components/customers/customer-form-dialog';
import { ImportDialog } from '@/components/customers/import-dialog';
import { SendLetterDialog } from '@/components/letters/send-letter-dialog';
import { useCountries, useCustomerList, useIndustries, useOwners, useTags } from '@/hooks/use-queries';
import { usePageTitle } from '@/hooks/use-ui';
import { useMediaQuery } from '@/hooks/use-ui';
import { selectHasActiveFilters, useCustomerStore } from '@/store/customer.store';
import { selectIsAdmin, useAuthStore } from '@/store/auth.store';
import { apiGet, toErrorMessage } from '@/lib/api';
import { downloadFile, stampedFilename } from '@/lib/download';
import { cn } from '@/lib/utils';
import { useI18n } from '@/i18n';
import type { Customer, SendLetterResult } from '@/types';

export function CustomersPage(): React.JSX.Element {
  usePageTitle('客户管理');
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const recycle = params.get('recycle');
  const recycleCustomerId = /^[a-f0-9]{24}$/.test(recycle ?? '') ? recycle! : undefined;

  // 严格分配制：负责人相关 UI（筛选 / 列 / 批量分配）仅管理员可见
  const isAdmin = useAuthStore(selectIsAdmin);
  const canManageCustomerData = useAuthStore(state => state.user?.role === 'admin' || state.user?.role === 'project_admin');
  const reviewProjectId = useProjectStore(state => state.activeProject?.id);
  const [reviewOpen, setReviewOpen] = React.useState(false);
  const [poolOpen, setPoolOpen] = React.useState<'pool' | 'reminders'>();
  const canReview = useSalesAccess();
  const poolStatus = useAsync(
    () => apiGet<{ projectId: string; available: boolean }>('/customers/public-pool/reminder-status'),
    [reviewProjectId, canReview], { immediate: canReview },
  );
  const poolHasReminder = poolStatus.data?.projectId === reviewProjectId && poolStatus.data?.available;
  function setRecycleOpen(open: boolean) {
    const next = new URLSearchParams(params);
    if (open) next.set('recycle', '1');
    else next.delete('recycle');
    setParams(next);
  }

  /* ---------------------------- store 订阅 ---------------------------- */

  const items = useCustomerStore((state) => state.items);
  const total = useCustomerStore((state) => state.total);
  const totalPages = useCustomerStore((state) => state.totalPages);
  const loading = useCustomerStore((state) => state.loading);
  const mutating = useCustomerStore((state) => state.mutating);
  const error = useCustomerStore((state) => state.error);
  const selectedIds = useCustomerStore((state) => state.selectedIds);
  const industries = useCustomerStore((state) => state.industries);
  const countries = useCustomerStore((state) => state.countries);
  const tags = useCustomerStore((state) => state.tags);
  const owners = useCustomerStore((state) => state.owners);

  const search = useCustomerStore((state) => state.search);
  const status = useCustomerStore((state) => state.status);
  const industry = useCustomerStore((state) => state.industry);
  const country = useCustomerStore((state) => state.country);
  const grade = useCustomerStore((state) => state.grade);
  const leadSource = useCustomerStore((state) => state.leadSource);
  const priority = useCustomerStore((state) => state.priority);
  const hasEmail = useCustomerStore((state) => state.hasEmail);
  const tag = useCustomerStore((state) => state.tag);
  const ownerId = useCustomerStore((state) => state.ownerId);
  const followUp = useCustomerStore((state) => state.followUp);
  const page = useCustomerStore((state) => state.page);
  const limit = useCustomerStore((state) => state.limit);
  const sortBy = useCustomerStore((state) => state.sortBy);
  const sortOrder = useCustomerStore((state) => state.sortOrder);

  const setFilters = useCustomerStore((state) => state.setFilters);
  const setPage = useCustomerStore((state) => state.setPage);
  const setLimit = useCustomerStore((state) => state.setLimit);
  const setSorting = useCustomerStore((state) => state.setSorting);
  const resetFilters = useCustomerStore((state) => state.resetFilters);
  const buildQuery = useCustomerStore((state) => state.buildQuery);
  const fetchList = useCustomerStore((state) => state.fetchList);
  const toggleSelect = useCustomerStore((state) => state.toggleSelect);
  const toggleSelectAll = useCustomerStore((state) => state.toggleSelectAll);
  const clearSelection = useCustomerStore((state) => state.clearSelection);
  const updateCustomer = useCustomerStore((state) => state.updateCustomer);
  const deleteCustomer = useCustomerStore((state) => state.deleteCustomer);
  const bulkDelete = useCustomerStore((state) => state.bulkDelete);
  const bulkAddTags = useCustomerStore((state) => state.bulkAddTags);
  const bulkRemoveTags = useCustomerStore((state) => state.bulkRemoveTags);
  const bulkAssignOwner = useCustomerStore((state) => state.bulkAssignOwner);
  const bulkSetFollowUp = useCustomerStore((state) => state.bulkSetFollowUp);

  const hasActiveFilters = useCustomerStore(selectHasActiveFilters);

  // 条件变化 → 自动拉数据
  useCustomerList();
  useIndustries();
  useCountries();
  useTags();
  useOwners();

  /* ---------------------------- 本地 UI 状态 ---------------------------- */

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Customer | null>(null);
  const [importOpen, setImportOpen] = React.useState(false);
  const [sendTarget, setSendTarget] = React.useState<Customer | null>(null);
  const [sendOpen, setSendOpen] = React.useState(false);
  const [deleting, setDeleting] = React.useState<Customer | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = React.useState(false);
  /** 当前打开的批量动作弹窗（标签 / 负责人 / 跟进时间）；null 表示未打开 */
  const [bulkKind, setBulkKind] = React.useState<BulkActionKind | null>(null);
  const [outreachOpen, setOutreachOpen] = React.useState(false);
  const [cleanupOpen, setCleanupOpen] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [quickSaving, setQuickSaving] = React.useState(false);
  const quickSavingRef = React.useRef(false);
  const [previewId, setPreviewId] = React.useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [viewMode, setViewMode] = React.useState<'table' | 'kanban'>('table');
  const canPreview = useMediaQuery('(min-width: 1280px)');

  // Keep the right-side quick view useful as the list, filter or page changes.
  React.useEffect(() => {
    setPreviewId((current) => {
      if (!items.length) return null;
      if (current && items.some((item) => item.id === current)) return current;
      return items[0]?.id ?? null;
    });
  }, [items]);

  const previewCustomer = React.useMemo(
    () => (previewId ? items.find((item) => item.id === previewId) ?? null : null),
    [items, previewId],
  );
  const showPreview = canPreview && previewOpen && previewCustomer !== null;

  /* ---------------------------- 派生数据 ---------------------------- */

  const filterValues = React.useMemo<CustomerFilterValues>(
    () => ({ search, status, industry, country, grade, leadSource, priority, hasEmail, tag, ownerId, followUp }),
    [search, status, industry, country, grade, leadSource, priority, hasEmail, tag, ownerId, followUp],
  );

  // 等级候选来自当前页数据（后端不提供聚合接口，够用且不额外请求）
  const grades = React.useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => {
      if (item.grade) set.add(item.grade);
    });
    return Array.from(set).sort();
  }, [items]);

  const selectedCustomers = React.useMemo(
    () => items.filter((item) => selectedIds.includes(item.id)),
    [items, selectedIds],
  );

  /* ---------------------------- 动作 ---------------------------- */

  const handleQuickEdit = React.useCallback(async (customer: Customer, patch: CustomerQuickEditPatch) => {
    if (quickSavingRef.current || useCustomerStore.getState().mutating) throw new Error('正在保存，请稍候再试');
    if ('ownerId' in patch && !isAdmin) throw new Error('只有管理员可以修改负责人');
    quickSavingRef.current = true;
    setQuickSaving(true);
    try {
      const saved = await updateCustomer(customer.id, patch);
      if (!saved) throw new Error('未能更新负责人，原记录未改动，请重试');
      const ownerLabel = patch.ownerId
        ? owners.find((owner) => owner.id === patch.ownerId)?.name ?? '所选负责人'
        : '未分配';
      toast.success(`已将「${customer.company || customer.name}」转交至「${ownerLabel}」`, {
        description: '如当前筛选了负责人，该行会自动从当前列表移出。',
      });
      // Status/owner changes can move a row out of the current filter or change its sort position.
      await fetchList();
    } finally {
      quickSavingRef.current = false;
      setQuickSaving(false);
    }
  }, [isAdmin, owners, updateCustomer, fetchList]);

  const openCreate = React.useCallback(() => {
    setEditing(null);
    setFormOpen(true);
  }, []);

  const openEdit = React.useCallback((customer: Customer) => {
    setEditing(customer);
    setFormOpen(true);
  }, []);

  const openSend = React.useCallback((customer: Customer) => {
    setSendTarget(customer);
    setSendOpen(true);
  }, []);

  const handleSent = React.useCallback(
    (result: SendLetterResult) => {
      // 发信后客户状态/开发信数可能变化，直接刷新列表即可
      void fetchList();
      if (result.customer) setSendTarget(result.customer);
    },
    [fetchList],
  );

  const handleExport = React.useCallback(async () => {
    setExporting(true);
    try {
      // 导出不受分页限制，只带筛选条件
      const { page: _page, limit: _limit, ...filters } = buildQuery();
      await downloadFile('/customers/export', stampedFilename('客户列表'), filters);
      toast.success('导出成功', { description: '文件已下载到浏览器默认目录' });
    } catch (caught) {
      toast.error('导出失败', { description: caught instanceof Error ? caught.message : String(caught) });
    } finally {
      setExporting(false);
    }
  }, [buildQuery]);

  const confirmDelete = React.useCallback(async () => {
    if (!deleting) return;
    try {
      const result = await deleteCustomer(deleting.id);
      if (result) toast.success(t('customers.archived'));
      setDeleting(null);
    } catch (caught) {
      toast.error('删除失败', { description: caught instanceof Error ? caught.message : String(caught) });
    }
  }, [deleting, deleteCustomer, t]);

  const confirmBulkDelete = React.useCallback(async () => {
    if (selectedIds.length === 0) return;
    const requested = selectedIds.length;
    try {
      const result = await bulkDelete(selectedIds);
      if (result) {
        const skipped = Math.max(0, (result.requested ?? requested) - result.deleted);
        if (skipped > 0) {
          toast.warning(t('customers.bulkArchivedWithSkipped', { count: result.deleted, skipped }));
        } else {
          toast.success(t('customers.bulkArchived', { count: result.deleted }));
        }
      }
      setBulkDeleteOpen(false);
    } catch (caught) {
      toast.error('批量删除客户失败', { description: toErrorMessage(caught, '请稍后重试') });
    }
  }, [selectedIds, bulkDelete, t]);

  // 标签 / 负责人 / 跟进时间：统一由 BulkActionDialog 确认后回调到这里
  const handleBulkAction = React.useCallback(
    async (kind: BulkActionKind, payload: BulkActionPayload) => {
      if (selectedIds.length === 0) return;
      const requested = selectedIds.length;
      const summarize = (verb: string, result: { matched: number; modified?: number; notFound?: number }) => {
        const modified = result.modified ?? result.matched;
        const unchanged = Math.max(0, result.matched - modified);
        const skipped = result.notFound ?? Math.max(0, requested - result.matched);
        const details: string[] = [];
        if (unchanged > 0) details.push(`${unchanged} 位本就符合无需改动`);
        if (skipped > 0) details.push(`${skipped} 位已跳过（无权限或已移除）`);
        if (skipped > 0) {
          toast.warning(`${verb}：更新 ${modified} 位，跳过 ${skipped} 位`, {
            description: details.join('；') || undefined,
          });
        } else {
          toast.success(`${verb}：已更新 ${modified} 位客户`, {
            description: details.join('；') || undefined,
          });
        }
      };
      try {
        if (kind === 'addTags' && payload.tags) {
          const result = await bulkAddTags(selectedIds, payload.tags);
          if (result) summarize(`批量添加标签（${payload.tags.join('、')}）`, result);
        } else if (kind === 'removeTags' && payload.tags) {
          const result = await bulkRemoveTags(selectedIds, payload.tags);
          if (result) summarize(`批量移除标签（${payload.tags.join('、')}）`, result);
        } else if (kind === 'assignOwner') {
          const result = await bulkAssignOwner(selectedIds, payload.ownerId ?? null);
          const ownerName = payload.ownerId
            ? owners.find((owner) => owner.id === payload.ownerId)?.name ?? '所选负责人'
            : '未分配';
          if (result) summarize(`批量分配负责人为「${ownerName}」`, result);
        } else if (kind === 'setFollowUp') {
          const result = await bulkSetFollowUp(selectedIds, payload.nextFollowUpAt ?? null);
          if (result) {
            summarize(
              payload.nextFollowUpAt ? `批量设置下次跟进（${payload.nextFollowUpAt}）` : '批量清除下次跟进时间',
              result,
            );
          }
        }
        setBulkKind(null);
      } catch (caught) {
        const title = kind === 'assignOwner'
          ? '批量分配负责人失败'
          : kind === 'setFollowUp'
            ? '批量设置跟进时间失败'
            : '批量更新标签失败';
        toast.error(title, { description: toErrorMessage(caught, '请稍后重试') });
      }
    },
    [selectedIds, owners, bulkAddTags, bulkRemoveTags, bulkAssignOwner, bulkSetFollowUp],
  );

  /* ---------------------------- 渲染 ---------------------------- */

  return (
    <div className="workspace-page">
      <div className={cn('min-w-0', showPreview && 'xl:grid xl:grid-cols-[minmax(0,1fr)_288px] xl:items-stretch xl:gap-4')}>
        <div className="min-w-0 space-y-4">
          <PageHeader
        title="客户管理"
        description={
          total > 0 ? (
            <>
              共 <span className="font-medium text-foreground tabular-nums">{total.toLocaleString('zh-CN')}</span> 位客户
              {hasActiveFilters ? '（已应用筛选条件）' : ''}
            </>
          ) : (
            '导入的名单默认先进「客户线索池」审核，通过后再成为客户；已核实过的名单也可以直接建客户'
          )
        }
        actions={
          <>
            <Button asChild variant="outline" size="sm"><Link to="/customers/deals">{t('account.board')}</Link></Button>
            <div className="os-segmented text-xs">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={cn('os-segmented-item inline-flex items-center gap-1.5 text-xs', viewMode === 'table' && 'os-segmented-item-active')}
              >
                <Table2 className="h-3.5 w-3.5" aria-hidden />表格
              </button>
              <button
                type="button"
                onClick={() => setViewMode('kanban')}
                className={cn('os-segmented-item inline-flex items-center gap-1.5 text-xs', viewMode === 'kanban' && 'os-segmented-item-active')}
              >
                <Columns3 className="h-3.5 w-3.5" aria-hidden />漏斗看板
              </button>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => setImportOpen(true)}>
              <FileSpreadsheet className="h-4 w-4" aria-hidden />
              导入 Excel
            </Button>
            {canManageCustomerData && <Button
              type="button"
              variant="outline"
              size="sm"
              loading={exporting}
              disabled={exporting || (total === 0 && !loading)}
              onClick={() => void handleExport()}
            >
              {!exporting ? <Download className="h-4 w-4" aria-hidden /> : null}
              导出 Excel
            </Button>}
            {canManageCustomerData && <Button variant="outline" size="sm" onClick={() => setRecycleOpen(true)}>
              <Trash2 className="h-4 w-4" aria-hidden />{t('customers.recycleBin')}
            </Button>}
            {canManageCustomerData && <Button variant="outline" size="sm" onClick={() => setReviewOpen(true)}>
              {t('account.reviewTitle')}
            </Button>}
            <Button variant="outline" size="sm" onClick={() => setPoolOpen('pool')}>{t('sales.pool')}</Button>
            {canReview && <Button variant={poolHasReminder ? 'secondary' : 'outline'} size="sm" onClick={() => setPoolOpen('reminders')}>
              {t(poolHasReminder ? 'sales.poolNeedsReview' : 'sales.poolReminders')}
            </Button>}
            <Button type="button" size="sm" onClick={openCreate}>
              <UserPlus className="h-4 w-4" aria-hidden />
              新建客户
            </Button>
          </>
        }
      />

      <CustomerFilters
        values={filterValues}
        industries={industries}
        countries={countries}
        grades={grades}
        tags={tags}
        owners={owners}
        showOwner={isAdmin}
        hasActiveFilters={hasActiveFilters}
        disabled={loading && items.length === 0}
        onChange={(patch) => setFilters(patch)}
        onReset={resetFilters}
      />

        <Card className="relative flex min-h-0 min-w-0 flex-col overflow-hidden">
          {viewMode === 'kanban' ? (
            <CustomerKanban
              customers={items}
              loading={loading}
              onStatusChange={async (customer, nextStatus) => {
                try {
                  await updateCustomer(customer.id, { status: nextStatus });
                  toast.success(`已将「${customer.company || customer.name}」推进至新阶段`);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : '阶段更新失败');
                }
              }}
              onCreate={openCreate}
            />
          ) : (
            <CustomerTable
              customers={items}
              loading={loading}
              error={error}
              selectedIds={selectedIds}
              sortBy={sortBy}
              sortOrder={sortOrder}
              hasFilters={hasActiveFilters}
              showOwner={isAdmin}
              owners={owners}
              quickEditDisabled={loading || mutating || quickSaving}
              onQuickEdit={handleQuickEdit}
              onSort={setSorting}
              onToggleSelect={toggleSelect}
              onToggleSelectAll={toggleSelectAll}
              onRetry={() => void fetchList()}
              onEdit={openEdit}
              onSend={openSend}
              onDelete={setDeleting}
              onCreate={openCreate}
              onImport={() => setImportOpen(true)}
              onResetFilters={resetFilters}
              previewId={previewOpen ? previewId : null}
              previewEnabled={canPreview}
              compactColumns={showPreview}
              onPreview={(customer) => {
                setPreviewId(customer.id);
                setPreviewOpen(true);
              }}
            />
          )}

          <DataPagination
            page={page}
            limit={limit}
            total={total}
            totalPages={totalPages}
            onPageChange={setPage}
            onLimitChange={setLimit}
            disabled={loading}
            extra={
              selectedIds.length > 0 ? (
                <span className="text-primary">
                  已选 <span className="font-medium tabular-nums">{selectedIds.length}</span> 项
                </span>
              ) : null
            }
          />
        </Card>
        </div>

        {showPreview && previewCustomer ? (
          <CustomerPreviewPanel
            customer={previewCustomer}
            onEdit={openEdit}
            onSend={openSend}
            onClose={() => setPreviewOpen(false)}
          />
        ) : null}
      </div>

      <BulkActionsBar
        onPrepareDrafts={()=>useUiStore.getState().openAgentBatch(selectedIds)}
        onBackfillSequences={() => setOutreachOpen(true)}
        onCleanupDrafts={() => setCleanupOpen(true)}
        selectedCount={selectedIds.length}
        busy={mutating || quickSaving}
        disabled={loading}
        canAssignOwner={isAdmin}
        onAssignOwner={() => setBulkKind('assignOwner')}
        onManageTags={() => setBulkKind('addTags')}
        onSetFollowUp={() => setBulkKind('setFollowUp')}
        onDelete={canManageCustomerData ? () => setBulkDeleteOpen(true) : undefined}
        onClear={clearSelection}
      />

      <BulkActionDialog
        open={bulkKind !== null}
        kind={bulkKind}
        selectedCount={selectedIds.length}
        tags={tags}
        owners={owners}
        busy={mutating || quickSaving}
        onOpenChange={(open) => {
          if (!open) setBulkKind(null);
        }}
        onKindChange={(kind) => setBulkKind(kind)}
        onConfirm={handleBulkAction}
      />

      {/* ---------------------------- 弹窗 ---------------------------- */}

      <CustomerFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
        customer={editing}
        industries={industries}
        owners={owners}
      />

      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />

      <OutreachSequenceDialog
        open={outreachOpen}
        customerIds={selectedIds}
        onOpenChange={setOutreachOpen}
        onCompleted={() => fetchList()}
      />

      <DraftCleanupDialog
        open={cleanupOpen}
        customerIds={selectedIds}
        onOpenChange={setCleanupOpen}
        onCompleted={() => void fetchList()}
      />

      <SendLetterDialog
        open={sendOpen}
        onOpenChange={(open) => {
          setSendOpen(open);
          if (!open) setSendTarget(null);
        }}
        customer={sendTarget}
        onSent={handleSent}
      />

      {canManageCustomerData && <CustomerRecycleBin open={recycle === '1' || Boolean(recycleCustomerId)} customerId={recycleCustomerId}
        onOpenChange={setRecycleOpen} onRestored={() => { if (recycleCustomerId) setRecycleOpen(false); void fetchList(); }} />}
      {canManageCustomerData && reviewOpen && <AccountMigrationReview key={reviewProjectId} onClose={() => setReviewOpen(false)} />}
      {poolOpen && (poolOpen === 'pool' || canReview) && <CustomerPublicPool key={reviewProjectId + ':' + poolOpen}
        reminders={poolOpen === 'reminders'} onClose={() => setPoolOpen(undefined)} onChanged={() => {
          void fetchList();
          if (canReview) void poolStatus.run();
        }} />}

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('customers.archive')}
        description={
          deleting
            ? t('customers.archiveConfirm', { name: deleting.name })
            : undefined
        }
        confirmText={t('customers.archive')}
        variant="destructive"
        loading={mutating}
        onConfirm={confirmDelete}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title={t('customers.bulkArchive', { count: selectedIds.length })}
        description={t('customers.bulkArchiveConfirm')}
        confirmText={t('customers.archive')}
        variant="destructive"
        loading={mutating}
        onConfirm={confirmBulkDelete}
      >
        {selectedCustomers.length > 0 ? (
          <ul className="space-y-1">
            {selectedCustomers.slice(0, 20).map((customer) => (
              <li key={customer.id} className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">{customer.name}</span>
                <span className="shrink-0 truncate text-muted-foreground">{customer.company || customer.email || '—'}</span>
              </li>
            ))}
            {selectedCustomers.length > 20 ? (
              <li className="pt-1 text-muted-foreground">…等共 {selectedCustomers.length} 位</li>
            ) : null}
          </ul>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
