import * as React from 'react';
import {
  ArrowUpRight,
  Calculator,
  Copy,
  FileSpreadsheet,
  Lock,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiDelete, apiGet, apiPost, apiPut, toErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { useAuthStore, selectIsAdmin, selectIsReadOnly } from '@/store/auth.store';

export type SupplierCurrency = 'CNY' | 'USD' | 'EUR' | 'GBP';
export type MarkupMode = 'markup' | 'margin';
export type RoundingRule = 'cent' | '0.05' | '0.1' | 'int';

export interface SupplierPriceTier {
  moq: number;
  unitPrice: number;
  unit: string;
  note?: string;
}

export interface SupplierPriceEntry {
  id: string;
  productName: string;
  category: string;
  skuOrModel: string;
  size: string;
  materialAndCraft: string;
  supplierName: string;
  currency: SupplierCurrency;
  incoterm: string;
  taxIncluded: boolean;
  tiers: SupplierPriceTier[];
  sampleFee: string;
  leadTimeDays: string;
  quotedAt: string;
  sourceType: 'paste' | 'file' | 'manual';
  sourceFilename?: string;
  notes: string;
  archived: boolean;
  updatedAt: string;
}

interface CandidateDraft {
  productName: string;
  category: string;
  skuOrModel: string;
  size: string;
  materialAndCraft: string;
  supplierName: string;
  currency: SupplierCurrency;
  incoterm: string;
  taxIncluded: boolean;
  tiers: SupplierPriceTier[];
  sampleFee: string;
  leadTimeDays: string;
  quotedAt: string;
  notes: string;
}

const CURRENCY_SYMBOL: Record<SupplierCurrency, string> = {
  CNY: '¥',
  USD: '$',
  EUR: '€',
  GBP: '£',
};

const DEFAULT_RATE_FROM_CNY: Record<SupplierCurrency, number> = {
  CNY: 1,
  USD: 7.2,
  EUR: 7.8,
  GBP: 9.1,
};

const QUICK_PCTS = [15, 20, 25, 30, 35, 40] as const;

export function calculateCustomerPrice(params: {
  costUnitPrice: number;
  sourceCurrency: SupplierCurrency;
  targetCurrency: SupplierCurrency;
  exchangeRate: number;
  mode: MarkupMode;
  percent: number;
  rounding: RoundingRule;
}): {
  costInTarget: number;
  customerUnitPrice: number;
  profitPerUnit: number;
  actualMarginPct: number;
  actualMarkupPct: number;
} {
  const cost = Math.max(0, Number(params.costUnitPrice) || 0);
  const rate = Number(params.exchangeRate) > 0 ? Number(params.exchangeRate) : 1;
  const costInTarget = params.sourceCurrency === params.targetCurrency ? cost : cost / rate;

  const pct = Math.max(0, Number(params.percent) || 0);
  let raw = costInTarget;
  if (params.mode === 'margin') {
    const safePct = Math.min(95, pct);
    raw = safePct >= 100 ? costInTarget : costInTarget / (1 - safePct / 100);
  } else {
    raw = costInTarget * (1 + pct / 100);
  }

  let customerUnitPrice = Math.round(raw * 100) / 100;
  if (params.rounding === '0.05') customerUnitPrice = Math.ceil(raw * 20) / 20;
  else if (params.rounding === '0.1') customerUnitPrice = Math.ceil(raw * 10) / 10;
  else if (params.rounding === 'int') customerUnitPrice = Math.ceil(raw);
  customerUnitPrice = Math.round(customerUnitPrice * 100) / 100;

  const profitPerUnit = Math.round((customerUnitPrice - costInTarget) * 100) / 100;
  const actualMarginPct =
    customerUnitPrice > 0 ? Math.round(((customerUnitPrice - costInTarget) / customerUnitPrice) * 1000) / 10 : 0;
  const actualMarkupPct =
    costInTarget > 0 ? Math.round(((customerUnitPrice - costInTarget) / costInTarget) * 1000) / 10 : 0;

  return { costInTarget, customerUnitPrice, profitPerUnit, actualMarginPct, actualMarkupPct };
}

function emptyCandidate(): CandidateDraft {
  return {
    productName: '',
    category: '',
    skuOrModel: '',
    size: '',
    materialAndCraft: '',
    supplierName: '',
    currency: 'CNY',
    incoterm: '出厂不含税',
    taxIncluded: false,
    tiers: [{ moq: 500, unitPrice: 0, unit: 'pcs', note: '' }],
    sampleFee: '',
    leadTimeDays: '',
    quotedAt: new Date().toISOString().slice(0, 10),
    notes: '',
  };
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
}

export function SupplierPricingPanel({
  onPromotedToSku,
  contextHint,
}: {
  onPromotedToSku?: (sku: string) => void;
  contextHint?: string;
} = {}): React.JSX.Element {
  const readOnly = useAuthStore(selectIsReadOnly);
  const isAdmin = useAuthStore(selectIsAdmin);
  const [promotingId, setPromotingId] = React.useState<string | null>(null);

  // List & filters
  const [items, setItems] = React.useState<SupplierPriceEntry[]>([]);
  const [suppliers, setSuppliers] = React.useState<string[]>([]);
  const [categories, setCategories] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [supplierFilter, setSupplierFilter] = React.useState('__all__');
  const [categoryFilter, setCategoryFilter] = React.useState('__all__');
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());

  // Dual-mode live pricing calculator
  const [mode, setMode] = React.useState<MarkupMode>('markup');
  const [percent, setPercent] = React.useState<number>(30);
  const [targetCurrency, setTargetCurrency] = React.useState<SupplierCurrency>('USD');
  const [exchangeRate, setExchangeRate] = React.useState<number>(7.2);
  const [rounding, setRounding] = React.useState<RoundingRule>('cent');

  // AI ingest dialog
  const [aiDialogOpen, setAiDialogOpen] = React.useState(false);
  const [rawQuoteText, setRawQuoteText] = React.useState('');
  const [defaultSupplier, setDefaultSupplier] = React.useState('');
  const [uploadFile, setUploadFile] = React.useState<{ name: string; base64: string } | null>(null);
  const [parsing, setParsing] = React.useState(false);
  const [parseSummary, setParseSummary] = React.useState('');
  const [candidates, setCandidates] = React.useState<CandidateDraft[]>([]);
  const [savingBulk, setSavingBulk] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  // Manual create / edit dialog
  const [editDialogOpen, setEditDialogOpen] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [form, setForm] = React.useState<CandidateDraft>(emptyCandidate());
  const [savingEdit, setSavingEdit] = React.useState(false);

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = React.useState<SupplierPriceEntry | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const loadList = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{
        items: SupplierPriceEntry[];
        suppliers: string[];
        categories: string[];
        total: number;
      }>('/knowledge/supplier-pricing', {
        params: {
          search: search.trim() || undefined,
          supplier: supplierFilter === '__all__' ? undefined : supplierFilter,
          category: categoryFilter === '__all__' ? undefined : categoryFilter,
        },
      });
      setItems(res.items);
      setSuppliers(res.suppliers);
      setCategories(res.categories);
    } catch (e) {
      toast.error('加载供应商价格库失败', { description: toErrorMessage(e) });
    } finally {
      setLoading(false);
    }
  }, [search, supplierFilter, categoryFilter]);

  React.useEffect(() => {
    const timer = setTimeout(() => { void loadList(); }, 180);
    return () => clearTimeout(timer);
  }, [loadList]);

  const handleCurrencyChange = (next: SupplierCurrency) => {
    setTargetCurrency(next);
    setExchangeRate(DEFAULT_RATE_FROM_CNY[next]);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const buildCustomerQuoteText = (entries: SupplierPriceEntry[]) => {
    const sym = CURRENCY_SYMBOL[targetCurrency];
    const lines: string[] = [];
    for (const entry of entries) {
      const specs = [entry.size, entry.materialAndCraft].filter(Boolean).join(' | ');
      lines.push(`• ${entry.productName}${entry.skuOrModel ? ` (${entry.skuOrModel})` : ''}`);
      if (specs) lines.push(`  Specs: ${specs}`);
      const tierStr = entry.tiers
        .map((t) => {
          const calc = calculateCustomerPrice({
            costUnitPrice: t.unitPrice,
            sourceCurrency: entry.currency,
            targetCurrency,
            exchangeRate,
            mode,
            percent,
            rounding,
          });
          return `${t.moq.toLocaleString()} ${t.unit || 'pcs'}: ${sym}${calc.customerUnitPrice.toFixed(2)}/${t.unit || 'pc'}`;
        })
        .join('  |  ');
      if (tierStr) lines.push(`  Unit Price (${targetCurrency}): ${tierStr}`);
      if (entry.leadTimeDays) lines.push(`  Lead Time: ${entry.leadTimeDays}`);
      lines.push('');
    }
    return lines.join('\n').trim();
  };

  const copyQuoteForEntries = async (entries: SupplierPriceEntry[]) => {
    if (!entries.length) return;
    const text = buildCustomerQuoteText(entries);
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`已复制 ${entries.length} 款产品的客户报价表（已自动隐藏供应商与底价）`);
    } catch {
      toast.error('复制失败，请检查剪贴板权限');
    }
  };

  const handleFileUpload = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      const base64 = await readFileAsBase64(file);
      setUploadFile({ name: file.name, base64 });
      toast.success(`已选择报价文件：${file.name}`);
    } catch (e) {
      toast.error(toErrorMessage(e, '读取文件失败'));
    }
  };

  const handleParseWithAi = async () => {
    if (!rawQuoteText.trim() && !uploadFile) {
      toast.error('请先粘贴供应商报价文字，或上传 Excel / PDF / 报价截图');
      return;
    }
    setParsing(true);
    try {
      const res = await apiPost<{
        candidates: CandidateDraft[];
        summaryZh: string;
      }>('/knowledge/supplier-pricing/parse', {
        rawText: rawQuoteText.trim() || undefined,
        fileBase64: uploadFile?.base64,
        fileName: uploadFile?.name,
        defaultSupplierName: defaultSupplier.trim() || undefined,
      });
      setCandidates(res.candidates);
      setParseSummary(res.summaryZh);
      if (res.candidates.length === 0) {
        toast.warning('未识别到明确报价条目，请补充单价与起订量信息后重试');
      } else {
        toast.success(`已识别出 ${res.candidates.length} 条报价，请核对后点击入库`);
      }
    } catch (e) {
      toast.error('AI 拆解供应商报价失败', { description: toErrorMessage(e) });
    } finally {
      setParsing(false);
    }
  };

  const handleSaveParsedBulk = async () => {
    const valid = candidates.filter((c) => c.productName.trim() && c.tiers.length > 0);
    if (!valid.length) {
      toast.error('请至少保留一条含品名与价格阶梯的记录');
      return;
    }
    setSavingBulk(true);
    try {
      const created = await apiPost<SupplierPriceEntry[]>('/knowledge/supplier-pricing/bulk', {
        entries: valid.map((c) => ({
          ...c,
          sourceType: uploadFile ? 'file' : 'paste',
          sourceFilename: uploadFile?.name,
        })),
      });
      toast.success(`已将 ${created.length} 条供应商底价存入知识库价格体系`);
      setAiDialogOpen(false);
      setRawQuoteText('');
      setDefaultSupplier('');
      setUploadFile(null);
      setCandidates([]);
      setParseSummary('');
      void loadList();
    } catch (e) {
      toast.error('保存失败', { description: toErrorMessage(e) });
    } finally {
      setSavingBulk(false);
    }
  };

  const openCreateManual = () => {
    setEditingId(null);
    setForm(emptyCandidate());
    setEditDialogOpen(true);
  };

  const openEdit = (entry: SupplierPriceEntry) => {
    setEditingId(entry.id);
    setForm({
      productName: entry.productName,
      category: entry.category,
      skuOrModel: entry.skuOrModel,
      size: entry.size,
      materialAndCraft: entry.materialAndCraft,
      supplierName: entry.supplierName,
      currency: entry.currency,
      incoterm: entry.incoterm,
      taxIncluded: entry.taxIncluded,
      tiers: entry.tiers.length > 0 ? entry.tiers.map((t) => ({ ...t })) : [{ moq: 500, unitPrice: 0, unit: 'pcs', note: '' }],
      sampleFee: entry.sampleFee,
      leadTimeDays: entry.leadTimeDays,
      quotedAt: entry.quotedAt,
      notes: entry.notes,
    });
    setEditDialogOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!form.productName.trim()) {
      toast.error('请填写产品名称');
      return;
    }
    if (!form.tiers.length) {
      toast.error('请至少填写一档起订量与底价');
      return;
    }
    setSavingEdit(true);
    try {
      if (editingId) {
        await apiPut(`/knowledge/supplier-pricing/${editingId}`, form);
        toast.success('已更新供应商底价记录');
      } else {
        await apiPost('/knowledge/supplier-pricing/bulk', {
          entries: [{ ...form, sourceType: 'manual' }],
        });
        toast.success('已新增供应商底价记录');
      }
      setEditDialogOpen(false);
      void loadList();
    } catch (e) {
      toast.error('保存失败', { description: toErrorMessage(e) });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiDelete(`/knowledge/supplier-pricing/${deleteTarget.id}`);
      toast.success('已删除该条底价记录');
      setDeleteTarget(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(deleteTarget.id);
        return next;
      });
      void loadList();
    } catch (e) {
      toast.error('删除失败', { description: toErrorMessage(e) });
    } finally {
      setDeleting(false);
    }
  };

  const handlePromoteToSku = async (entry: SupplierPriceEntry) => {
    if (!isAdmin || promotingId) return;
    setPromotingId(entry.id);
    try {
      const res = await apiPost<{ productId: string; sku: string; name: string; tierCount: number }>(
        `/knowledge/supplier-pricing/${entry.id}/promote-sku`,
        {
          mode,
          percent,
          targetCurrency,
          exchangeRate,
          rounding,
        },
      );
      toast.success(`已转为标准产品 SKU：${res.sku}`, {
        description: `已按当前 ${mode === 'markup' ? `+${percent}% 成本加成` : `${percent}% 目标毛利`} 生成 ${res.tierCount} 档 ${targetCurrency} 客户阶梯价（未泄露供应商名）`,
      });
      onPromotedToSku?.(res.sku);
    } catch (e) {
      toast.error('转为标准 SKU 失败', { description: toErrorMessage(e) });
    } finally {
      setPromotingId(null);
    }
  };

  const exampleCalc = React.useMemo(
    () =>
      calculateCustomerPrice({
        costUnitPrice: 10,
        sourceCurrency: 'CNY',
        targetCurrency,
        exchangeRate,
        mode,
        percent,
        rounding,
      }),
    [targetCurrency, exchangeRate, mode, percent, rounding],
  );

  const selectedEntries = React.useMemo(
    () => items.filter((i) => selectedIds.has(i.id)),
    [items, selectedIds],
  );

  return (
    <div className="space-y-4">
      {contextHint ? (
        <div className="rounded-xl border border-primary/20 bg-primary/[0.035] px-4 py-2.5 text-xs text-foreground/85">
          {contextHint}
        </div>
      ) : null}
      {/* Live Dual-Mode Customer Pricing Calculator Card */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-primary" aria-hidden />
            <h2 className="text-sm font-semibold text-foreground">业务员加价试算器（实时换算下方全部底价）</h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground">
              <Lock className="h-3 w-3" aria-hidden />底价仅内部可见，绝不透给客户
            </span>
          </div>

          <div className="inline-flex rounded-lg border border-border bg-muted/35 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode('markup')}
              className={cn(
                'rounded-md px-3 py-1 font-medium transition-colors',
                mode === 'markup' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              成本加成（底价 × (1 + %)）
            </button>
            <button
              type="button"
              onClick={() => setMode('margin')}
              className={cn(
                'rounded-md px-3 py-1 font-medium transition-colors',
                mode === 'margin' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              毛利率倒算（底价 ÷ (1 - %)）
            </button>
          </div>
        </div>

        <div className="mt-3.5 flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted-foreground">
              {mode === 'markup' ? '上调百分比 (%)' : '目标毛利率 (%)'}
            </label>
            <div className="flex items-center gap-1.5">
              <Input
                type="number"
                min={0}
                max={mode === 'margin' ? 90 : 500}
                step={1}
                value={percent}
                onChange={(e) => setPercent(Math.max(0, Number(e.target.value) || 0))}
                className="h-8 w-20 text-xs font-semibold tabular-nums"
              />
              <div className="flex flex-wrap gap-1">
                {QUICK_PCTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPercent(p)}
                    className={cn(
                      'rounded-md border px-2 py-1 text-[11px] tabular-nums transition-colors',
                      percent === p
                        ? 'border-primary bg-primary/10 font-semibold text-primary'
                        : 'border-border bg-background text-muted-foreground hover:text-foreground',
                    )}
                  >
                    +{p}%
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted-foreground">报给客户币种</label>
            <Select value={targetCurrency} onValueChange={(v) => handleCurrencyChange(v as SupplierCurrency)}>
              <SelectTrigger className="h-8 w-24 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="USD">USD ($)</SelectItem>
                <SelectItem value="EUR">EUR (€)</SelectItem>
                <SelectItem value="GBP">GBP (£)</SelectItem>
                <SelectItem value="CNY">CNY (¥)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted-foreground">换算汇率（1 {targetCurrency} = ? 源币）</label>
            <Input
              type="number"
              min={0.01}
              step={0.05}
              value={exchangeRate}
              onChange={(e) => setExchangeRate(Math.max(0.01, Number(e.target.value) || 1))}
              className="h-8 w-24 text-xs tabular-nums"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted-foreground">取整方式</label>
            <Select value={rounding} onValueChange={(v) => setRounding(v as RoundingRule)}>
              <SelectTrigger className="h-8 w-28 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="cent">保留 2 位小数</SelectItem>
                <SelectItem value="0.05">向上凑 0.05</SelectItem>
                <SelectItem value="0.1">向上凑 0.10</SelectItem>
                <SelectItem value="int">向上取整</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="ml-auto rounded-lg border border-border/80 bg-surface/65 px-3 py-1.5 text-[11px] text-muted-foreground">
            试算示例：底价 <strong className="text-foreground">¥10.00</strong> → 客户价{' '}
            <strong className="text-primary">
              {CURRENCY_SYMBOL[targetCurrency]}
              {exampleCalc.customerUnitPrice.toFixed(2)}
            </strong>
            （实际毛利率 <strong className="text-foreground">{exampleCalc.actualMarginPct}%</strong>）
          </div>
        </div>
      </div>

      {/* Filter & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜品名、尺寸、材质工艺、供应商…"
              className="h-8 w-64 pl-8 text-xs"
            />
          </div>
          <Select value={supplierFilter} onValueChange={setSupplierFilter}>
            <SelectTrigger className="h-8 w-36 text-xs"><SelectValue placeholder="全部供应商" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">全部供应商</SelectItem>
              {suppliers.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="h-8 w-32 text-xs"><SelectValue placeholder="全部品类" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">全部品类</SelectItem>
              {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedEntries.length > 0 ? (
            <Button
              size="sm"
              variant="secondary"
              className="h-8 gap-1.5 text-xs"
              onClick={() => void copyQuoteForEntries(selectedEntries)}
            >
              <Copy className="h-3.5 w-3.5" />
              复制已选 {selectedEntries.length} 款客户报价表
            </Button>
          ) : null}
          {!readOnly ? (
            <>
              <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={openCreateManual}>
                <Plus className="h-3.5 w-3.5" />手动录入
              </Button>
              <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setAiDialogOpen(true)}>
                <Sparkles className="h-3.5 w-3.5" />AI 整理供应商报价入库
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {/* Supplier Price Ledger Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        {loading && items.length === 0 ? (
          <p className="px-6 py-12 text-center text-xs text-muted-foreground">正在加载价格库…</p>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <FileSpreadsheet className="mb-2.5 h-8 w-8 text-muted-foreground/60" aria-hidden />
            <p className="text-sm font-semibold text-foreground">还没有沉淀供应商报价记录</p>
            <p className="mt-1 max-w-md text-xs leading-6 text-muted-foreground">
              把工厂发来的微信报价、邮件或 Excel/PDF/截图报价单丢给 AI 一键整理入库，日积月累形成公司专属价格体系，报价时调一下百分比直接出客户价。
            </p>
            {!readOnly ? (
              <Button size="sm" className="mt-4 gap-1.5 text-xs" onClick={() => setAiDialogOpen(true)}>
                <Sparkles className="h-3.5 w-3.5" />立即整理第一份供应商报价
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-surface/70 text-[11px] font-semibold text-muted-foreground">
                  <th className="w-9 px-3 py-2.5">
                    <input
                      type="checkbox"
                      aria-label="全选"
                      checked={items.length > 0 && selectedIds.size === items.length}
                      onChange={(e) => setSelectedIds(e.target.checked ? new Set(items.map((i) => i.id)) : new Set())}
                    />
                  </th>
                  <th className="px-3 py-2.5">产品与规格工艺</th>
                  <th className="px-3 py-2.5">供应商 / 条款（内部）</th>
                  <th className="px-3 py-2.5">供应商底价（阶梯）</th>
                  <th className="px-3 py-2.5 text-primary">
                    试算客户价（{mode === 'markup' ? `+${percent}% 加成` : `${percent}% 毛利`} · {targetCurrency}）
                  </th>
                  <th className="px-3 py-2.5">打样与交期</th>
                  <th className="w-28 px-3 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {items.map((entry) => {
                  const srcSym = CURRENCY_SYMBOL[entry.currency];
                  const tgtSym = CURRENCY_SYMBOL[targetCurrency];
                  const checked = selectedIds.has(entry.id);
                  return (
                    <tr key={entry.id} className={cn('align-top transition-colors hover:bg-surface/45', checked && 'bg-primary/[0.03]')}>
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(entry.id)}
                          aria-label={`选择 ${entry.productName}`}
                        />
                      </td>
                      <td className="max-w-[270px] px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-foreground">{entry.productName}</span>
                          {entry.skuOrModel ? <Badge variant="outline" className="px-1.5 py-0 text-[10px]">{entry.skuOrModel}</Badge> : null}
                          {entry.category ? <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">{entry.category}</Badge> : null}
                        </div>
                        {entry.size ? <p className="mt-1 text-[11px] text-foreground/85">尺寸：{entry.size}</p> : null}
                        {entry.materialAndCraft ? (
                          <p className="mt-0.5 text-[11px] leading-5 text-muted-foreground">{entry.materialAndCraft}</p>
                        ) : null}
                        {entry.notes ? (
                          <p className="mt-1 text-[11px] text-muted-foreground/80">备注：{entry.notes}</p>
                        ) : null}
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-foreground">{entry.supplierName || '未填写供应商'}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {entry.incoterm || (entry.taxIncluded ? '含税' : '不含税')} · {entry.currency}
                        </p>
                        <p className="mt-0.5 text-[10.5px] tabular-nums text-muted-foreground">报价日：{entry.quotedAt}</p>
                      </td>
                      <td className="px-3 py-3">
                        <div className="space-y-1">
                          {entry.tiers.map((t, idx) => (
                            <div key={idx} className="flex items-center justify-between gap-2 whitespace-nowrap text-[11.5px] tabular-nums">
                              <span className="text-muted-foreground">{t.moq.toLocaleString()} {t.unit || 'pcs'}</span>
                              <span className="font-medium text-foreground">{srcSym}{t.unitPrice.toFixed(2)}</span>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="bg-primary/[0.025] px-3 py-3">
                        <div className="space-y-1">
                          {entry.tiers.map((t, idx) => {
                            const calc = calculateCustomerPrice({
                              costUnitPrice: t.unitPrice,
                              sourceCurrency: entry.currency,
                              targetCurrency,
                              exchangeRate,
                              mode,
                              percent,
                              rounding,
                            });
                            return (
                              <div key={idx} className="flex items-center justify-between gap-2 whitespace-nowrap text-[11.5px] tabular-nums">
                                <span className="font-semibold text-primary">
                                  {tgtSym}{calc.customerUnitPrice.toFixed(2)}
                                </span>
                                <span className="text-[10.5px] text-muted-foreground">
                                  毛利 {calc.actualMarginPct}%
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-[11px] text-muted-foreground">
                        {entry.sampleFee ? <p>打样：{entry.sampleFee}</p> : null}
                        {entry.leadTimeDays ? <p className="mt-0.5">交期：{entry.leadTimeDays}</p> : null}
                        {!entry.sampleFee && !entry.leadTimeDays ? '—' : null}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0"
                            title="复制该款客户英文报价"
                            onClick={() => void copyQuoteForEntries([entry])}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                          {isAdmin ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-1.5 text-[11px] text-primary hover:text-primary"
                              title="按当前加价比例沉淀为标准产品 SKU"
                              disabled={promotingId === entry.id}
                              onClick={() => void handlePromoteToSku(entry)}
                            >
                              <ArrowUpRight className="mr-0.5 h-3.5 w-3.5" />
                              转 SKU
                            </Button>
                          ) : null}
                          {!readOnly ? (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 w-7 p-0"
                                title="编辑"
                                onClick={() => openEdit(entry)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                                title="删除"
                                onClick={() => setDeleteTarget(entry)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* AI Parse & Ingest Dialog */}
      <Dialog open={aiDialogOpen} onOpenChange={setAiDialogOpen}>
        <DialogContent className="flex max-h-[88vh] max-w-4xl w-[94vw] flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-primary" />AI 整理供应商报价入库
            </DialogTitle>
          </DialogHeader>
          <DialogBody className="min-h-0 flex-1 space-y-4 overflow-y-auto text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="font-medium text-foreground">供应商名称（选填，原文若未写会自动补上）</label>
                <Input
                  value={defaultSupplier}
                  onChange={(e) => setDefaultSupplier(e.target.value)}
                  placeholder="例如：义乌宏达包装厂 / 东莞盛兴礼盒"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium text-foreground">上传供应商报价单（Excel / PDF / Word / 微信截图）</label>
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.csv,.pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
                    className="hidden"
                    onChange={(e) => void handleFileUpload(e.target.files)}
                  />
                  <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => fileInputRef.current?.click()}>
                    <Upload className="h-3.5 w-3.5" />{uploadFile ? '更换文件' : '选择报价文件'}
                  </Button>
                  {uploadFile ? (
                    <span className="truncate text-[11px] text-primary">{uploadFile.name}</span>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">选填，也可直接下方粘贴文字</span>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-medium text-foreground">直接粘贴供应商报价文字（微信 / 邮件 / 表格均可）</label>
              <Textarea
                value={rawQuoteText}
                onChange={(e) => setRawQuoteText(e.target.value)}
                rows={5}
                placeholder={'示例：\n大号磁吸礼盒 40x28x10cm 1200g灰板覆哑膜单色烫金：500个 14.5元，1000个 12.2元，3000个 10.8元，不含税出厂价，打样300元5天，大货18天。'}
                className="text-xs leading-relaxed"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-muted-foreground">
                AI 会把多款产品与起订量阶梯拆成结构化条目，核对无误后再确认入库。
              </p>
              <Button size="sm" className="h-8 gap-1.5 text-xs" loading={parsing} onClick={() => void handleParseWithAi()}>
                <Sparkles className="h-3.5 w-3.5" />AI 拆解报价
              </Button>
            </div>

            {candidates.length > 0 ? (
              <div className="space-y-2.5 rounded-xl border border-primary/25 bg-primary/[0.025] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-foreground">{parseSummary || `已拆解 ${candidates.length} 条记录，可直接微调后入库`}</p>
                </div>
                <div className="space-y-2.5">
                  {candidates.map((cand, idx) => (
                    <div key={idx} className="space-y-2 rounded-lg border border-border bg-card p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-1 flex-wrap items-center gap-2">
                          <Input
                            value={cand.productName}
                            onChange={(e) => setCandidates((prev) => prev.map((c, i) => (i === idx ? { ...c, productName: e.target.value } : c)))}
                            placeholder="产品名称"
                            className="h-7 min-w-[180px] flex-1 text-xs font-semibold"
                          />
                          <Input
                            value={cand.size}
                            onChange={(e) => setCandidates((prev) => prev.map((c, i) => (i === idx ? { ...c, size: e.target.value } : c)))}
                            placeholder="尺寸"
                            className="h-7 w-36 text-xs"
                          />
                          <Input
                            value={cand.supplierName}
                            onChange={(e) => setCandidates((prev) => prev.map((c, i) => (i === idx ? { ...c, supplierName: e.target.value } : c)))}
                            placeholder="供应商"
                            className="h-7 w-36 text-xs"
                          />
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-destructive"
                          onClick={() => setCandidates((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          移除
                        </Button>
                      </div>
                      <Input
                        value={cand.materialAndCraft}
                        onChange={(e) => setCandidates((prev) => prev.map((c, i) => (i === idx ? { ...c, materialAndCraft: e.target.value } : c)))}
                        placeholder="材质与工艺"
                        className="h-7 text-xs"
                      />
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-medium text-muted-foreground">阶梯底价（{cand.currency} · {cand.incoterm}）：</span>
                        {cand.tiers.map((t, ti) => (
                          <span key={ti} className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 tabular-nums">
                            {t.moq} {t.unit}: <strong>{CURRENCY_SYMBOL[cand.currency]}{t.unitPrice}</strong>
                          </span>
                        ))}
                        {cand.sampleFee ? <span className="text-muted-foreground">打样：{cand.sampleFee}</span> : null}
                        {cand.leadTimeDays ? <span className="text-muted-foreground">交期：{cand.leadTimeDays}</span> : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setAiDialogOpen(false)}>取消</Button>
            <Button
              size="sm"
              loading={savingBulk}
              disabled={candidates.length === 0}
              onClick={() => void handleSaveParsedBulk()}
            >
              确认存入价格库（{candidates.length} 条）
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manual Create / Edit Dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingId ? '编辑供应商底价记录' : '手动录入供应商底价'}</DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">产品名称 *</label>
                <Input value={form.productName} onChange={(e) => setForm({ ...form, productName: e.target.value })} placeholder="例如：抽绳亚麻礼袋" className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <label className="font-medium">供应商名称</label>
                <Input value={form.supplierName} onChange={(e) => setForm({ ...form, supplierName: e.target.value })} placeholder="例如：义乌宏达包装厂" className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <label className="font-medium">品类</label>
                <Input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="例如：包装袋 / 礼盒" className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <label className="font-medium">规格尺寸</label>
                <Input value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} placeholder="例如：19 x 27 cm" className="h-8 text-xs" />
              </div>
              <div className="col-span-2 space-y-1">
                <label className="font-medium">材质与工艺</label>
                <Input value={form.materialAndCraft} onChange={(e) => setForm({ ...form, materialAndCraft: e.target.value })} placeholder="例如：70%亚麻30%棉，单色丝印 Logo，配同色棉绳" className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <label className="font-medium">底价币种</label>
                <Select value={form.currency} onValueChange={(v) => setForm({ ...form, currency: v as SupplierCurrency })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CNY">CNY (¥ 人民币)</SelectItem>
                    <SelectItem value="USD">USD ($ 美元)</SelectItem>
                    <SelectItem value="EUR">EUR (€ 欧元)</SelectItem>
                    <SelectItem value="GBP">GBP (£ 英镑)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="font-medium">含税 / 交货条款</label>
                <Input value={form.incoterm} onChange={(e) => setForm({ ...form, incoterm: e.target.value })} placeholder="出厂不含税 / 出厂含税 / EXW" className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <label className="font-medium">打样费</label>
                <Input value={form.sampleFee} onChange={(e) => setForm({ ...form, sampleFee: e.target.value })} placeholder="例如：¥300/款" className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <label className="font-medium">交期说明</label>
                <Input value={form.leadTimeDays} onChange={(e) => setForm({ ...form, leadTimeDays: e.target.value })} placeholder="例如：打样 5 天，大货 18 天" className="h-8 text-xs" />
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-border bg-surface/40 p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold">起订量阶梯底价 *</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-[11px]"
                  onClick={() => setForm({ ...form, tiers: [...form.tiers, { moq: 1000, unitPrice: 0, unit: 'pcs', note: '' }] })}
                >
                  <Plus className="mr-1 h-3 w-3" />增加阶梯
                </Button>
              </div>
              {form.tiers.map((tier, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_1fr_5rem_auto] items-center gap-2">
                  <Input
                    type="number"
                    min={1}
                    value={tier.moq}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        tiers: form.tiers.map((t, i) => (i === idx ? { ...t, moq: Math.max(1, Number(e.target.value) || 1) } : t)),
                      })
                    }
                    placeholder="起订量"
                    className="h-8 text-xs"
                  />
                  <Input
                    type="number"
                    min={0}
                    step={0.01}
                    value={tier.unitPrice}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        tiers: form.tiers.map((t, i) => (i === idx ? { ...t, unitPrice: Math.max(0, Number(e.target.value) || 0) } : t)),
                      })
                    }
                    placeholder={`单价 (${form.currency})`}
                    className="h-8 text-xs"
                  />
                  <Input
                    value={tier.unit}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        tiers: form.tiers.map((t, i) => (i === idx ? { ...t, unit: e.target.value } : t)),
                      })
                    }
                    placeholder="单位"
                    className="h-8 text-xs"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 px-2 text-destructive"
                    disabled={form.tiers.length <= 1}
                    onClick={() => setForm({ ...form, tiers: form.tiers.filter((_, i) => i !== idx) })}
                  >
                    删
                  </Button>
                </div>
              ))}
            </div>

            <div className="space-y-1">
              <label className="font-medium">备注</label>
              <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="选填：有效期、模具费或特殊工艺备注" className="h-8 text-xs" />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setEditDialogOpen(false)}>取消</Button>
            <Button size="sm" loading={savingEdit} onClick={() => void handleSaveEdit()}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(v) => { if (!v) setDeleteTarget(null); }}
        title="确认删除该条供应商底价？"
        description={deleteTarget ? `将永久删除「${deleteTarget.productName}」（${deleteTarget.supplierName || '未填供应商'}）的底价记录。` : ''}
        confirmText="确认删除"
        loading={deleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
