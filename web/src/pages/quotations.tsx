import * as React from 'react';
import { quotationWriteHeaders, quotationWriteMessage } from '@/lib/quotation-version';
import { rfqWriteHeaders, rfqWriteMessage } from '@/lib/rfq-version';
import { useWorkspaceDirty, useWorkspacePage } from '@/components/workspace/workspace-context';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  Package,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiDelete, apiGet, apiPost, apiPut, toErrorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { formatDate, formatMoney, roundMoney } from '@/lib/format';
import { customerDetailPath, QUOTATION_CURRENCY_VALUES, QUOTATION_STATUS_LABEL } from '@/constants';
import { CustomerSearchSelect } from '@/components/customers/customer-search-select';
import { useDebouncedValue } from '@/hooks/use-debounce';
import { useSalesAccess } from '@/hooks/use-sales-access';
import { useProjectStore } from '@/store/project.store';
import { ProjectExchangeRateDialog } from '@/components/quotations/project-exchange-rate-dialog';
import { CartonLoadingDialog } from '@/components/quotations/carton-loading-dialog';
import { ProjectTradePackDialog } from '@/components/quotations/project-trade-pack-dialog';
import { ProjectBillingDialog } from '@/components/fulfillment/project-billing-dialog';
import { PageHeader } from '@/components/common/page-header';
import { DataPagination } from '@/components/common/data-pagination';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { HealthRing, MiniSparkline } from '@/components/common/charts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { usePageTitle } from '@/hooks/use-ui';
import { selectCanManageProjects, useAuthStore } from '@/store/auth.store';
import { useI18n } from '@/i18n';
import type {
  Customer,
  Paginated,
  Product,
  ProductHistoricalQuoteRef,
  Quotation,
  QuotationCurrency,
  QuotationExchangeRate,
  QuotationIncoterm,
  QuotationShippingMethod,
  QuotationStatus,
  QuotationSummaryDto,
  QuoteCheckResult,
  RfqDto,
  RfqLineDto,
  WorkbenchConfigDto,
} from '@/types';

const INCOTERMS: QuotationIncoterm[] = ['FOB', 'EXW', 'CIF', 'CFR', 'DDP', 'DDU', 'DAP'];
const SHIPPING_OPTIONS: { value: QuotationShippingMethod; label: string }[] = [
  { value: 'sea', label: '海运 Sea' },
  { value: 'air', label: '空运 Air' },
  { value: 'express', label: '快递 Express' },
  { value: 'rail', label: '铁路 Rail' },
  { value: 'other', label: '其他 Other' },
];
const APPROVAL_LABELS: Record<string, { label: string; tone: 'outline' | 'warning' | 'destructive' | 'secondary' }> = {
  none: { label: '无需审批', tone: 'secondary' },
  pending_approval: { label: '待主管审批', tone: 'warning' },
  approved: { label: '已核准', tone: 'outline' },
  rejected: { label: '审批驳回', tone: 'destructive' },
};

interface DraftItemRow {
  productId?: string;
  sku?: string;
  productName: string;
  model: string;
  colorSpec: string;
  moq: string;
  pricingStatus: 'approved' | 'pending';
  quantity: number;
  unitPrice: number;
  exchangeRateVersion?: string;
}

const EMPTY_ROW = (): DraftItemRow => ({
  productName: '',
  model: '',
  colorSpec: '',
  moq: '',
  pricingStatus: 'approved',
  quantity: 100,
  unitPrice: 0,
});

const EMPTY_RFQ_LINE = (): RfqLineDto => ({
  product: '',
  material: '',
  size: '',
  qty: '300/500/1000',
  logo: '',
  color: '',
  print: '',
  closure: '',
  insert: '',
  packaging: '',
  note: '',
  pricingStatus: 'pending',
});

export function QuotationsPage(): React.JSX.Element {
  const { t } = useI18n();
  const canConfigure = useAuthStore(selectCanManageProjects);
  const readOnly = useAuthStore(state => state.user?.role === 'viewer');
  const canApprove = useSalesAccess();
  const [params, setParams] = useSearchParams();
  const workspace = useWorkspacePage();
  const preselectedCustomerId = params.get('customerId') || '';

  const [tab, setTab] = React.useState<'builder' | 'rfq' | 'list'>(() => params.get('view') === 'rfq' ? 'rfq' : 'builder');
  const [config, setConfig] = React.useState<WorkbenchConfigDto | null>(null);
  const [projectRate, setProjectRate] = React.useState<QuotationExchangeRate | null>(null);
  const [lockedRate, setLockedRate] = React.useState<QuotationExchangeRate>();
  const [summary, setSummary] = React.useState<QuotationSummaryDto | null>(null);
  const [quotations, setQuotations] = React.useState<Quotation[]>([]);
  const [listSearch, setListSearch] = React.useState('');
  const listQuery = useDebouncedValue(listSearch.trim(), 250);
  const [listStatus, setListStatus] = React.useState<'all' | QuotationStatus>('all');
  const [listApproval, setListApproval] = React.useState<'all' | 'none' | 'pending_approval' | 'approved' | 'rejected'>('all');
  const [listPage, setListPage] = React.useState(1);
  const [listLimit, setListLimit] = React.useState(20);
  const [listTotal, setListTotal] = React.useState(0);
  const [listTotalPages, setListTotalPages] = React.useState(1);
  const [listLoading, setListLoading] = React.useState(false);
  const [listRefreshKey, setListRefreshKey] = React.useState(0);
  const [editingQuotation, setEditingQuotation] = React.useState<Quotation | null>(null);
  const [selectedCustomer, setSelectedCustomer] = React.useState<Customer | null>(null);
  const projectId = useProjectStore(state => state.activeProject?.id);
  const [bulkSelection, setBulkSelection] = React.useState<{ projectId?: string; ids: string[] }>({ ids: [] });
  const [bulkOpen, setBulkOpen] = React.useState(false);
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const pickedIds = bulkSelection.projectId === projectId ? bulkSelection.ids : [];
  const pickedQuotes = quotations.filter(quote => pickedIds.includes(quote.id));
  const [productResults, setProductResults] = React.useState<{ query: string; items: Product[] }>();
  const [productSearchFailed, setProductSearchFailed] = React.useState(false);
  const [selectedProducts, setSelectedProducts] = React.useState<Record<string, Product>>({});
  const [rfqs, setRfqs] = React.useState<RfqDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);

  async function markSelectedSent() {
    if (!pickedQuotes.length) return;
    setBulkBusy(true);
    try {
      const entries = pickedQuotes.map(quote => { quotationWriteHeaders(quote.id, quote.version); return { customerId: quote.customerId, quotationId: quote.id, expectedVersion: quote.version }; });
      await apiPost('/quotations/bulk/status', { status: 'sent', entries });
      setBulkSelection({ projectId, ids: [] });
      setBulkOpen(false);
      toast.success(t('sales.batchSentDone', { count: entries.length }));
      await loadAll();
    } catch (reason) {
      setBulkOpen(false);
      toast.error(quotationWriteMessage(reason));
    } finally { setBulkBusy(false); }
  }

  // Builder state
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editingVersion, setEditingVersion] = React.useState<number>();
  usePageTitle(editingId ? (quotations.find(item => item.id === editingId)?.quotationNo || editingQuotation?.quotationNo || '报价与 RFQ 工作台') : '报价与 RFQ 工作台');
  const [customerId, setCustomerId] = React.useState(preselectedCustomerId);
  const [productSearch, setProductSearch] = React.useState('');
  const productQuery = useDebouncedValue(productSearch.trim(), 250);
  const [title, setTitle] = React.useState('');
  const [currency, setCurrency] = React.useState<QuotationCurrency>('USD');
  const [incoterm, setIncoterm] = React.useState<QuotationIncoterm>('FOB');
  const [shippingMethod, setShippingMethod] = React.useState<QuotationShippingMethod>('sea');
  const [destinationPort, setDestinationPort] = React.useState('');
  const [estimatedFreight, setEstimatedFreight] = React.useState<number>(0);
  const [leadTime, setLeadTime] = React.useState('15–20 days');
  const [paymentTerms, setPaymentTerms] = React.useState('30% deposit, 70% before shipment');
  const [moq, setMoq] = React.useState('100 pcs');
  const [notes, setNotes] = React.useState('');
  const [status, setStatus] = React.useState<QuotationStatus>('draft');
  const [rows, setRows] = React.useState<DraftItemRow[]>([EMPTY_ROW()]);

  // Copilot state
  const [checking, setChecking] = React.useState(false);
  const [quoteCheckResult, setQuoteCheckResult] = React.useState<{ input: string; data: QuoteCheckResult } | null>(null);
  const [historyRefs, setHistoryRefs] = React.useState<ProductHistoricalQuoteRef[]>([]);

  // RFQ state
  const [rfqEditingId, setRfqEditingId] = React.useState<string | null>(null);
  const [rfqEditingUpdatedAt, setRfqEditingUpdatedAt] = React.useState<string>();
  const [rfqCustomerId, setRfqCustomerId] = React.useState(preselectedCustomerId);
  const [rfqTitle, setRfqTitle] = React.useState('');
  const [rfqDestination, setRfqDestination] = React.useState('');
  const [rfqIncoterm, setRfqIncoterm] = React.useState('FOB Xiamen');
  const [rfqNotes, setRfqNotes] = React.useState('');
  const [rfqLines, setRfqLines] = React.useState<RfqLineDto[]>([EMPTY_RFQ_LINE()]);
  const builderSignature = JSON.stringify([title||rows.some(row=>row.productName)?customerId:'',title,currency,incoterm,shippingMethod,destinationPort,estimatedFreight,leadTime,paymentTerms,moq,notes,status,rows.map(({exchangeRateVersion: _version,...row})=>row)]);
  const rfqSignature = JSON.stringify([rfqTitle||rfqLines.some(row=>row.product)?rfqCustomerId:'',rfqTitle,rfqDestination,rfqIncoterm,rfqNotes,rfqLines]);
  const [builderSaved, setBuilderSaved] = React.useState(builderSignature);
  const [rfqSaved, setRfqSaved] = React.useState(rfqSignature);
  const cleanBuilder = React.useRef(false), cleanRfq = React.useRef(false);
  React.useLayoutEffect(() => {
    if (cleanBuilder.current) { cleanBuilder.current=false; setBuilderSaved(builderSignature); }
    if (cleanRfq.current) { cleanRfq.current=false; setRfqSaved(rfqSignature); }
  }, [builderSignature, rfqSignature]);
  useWorkspaceDirty(builderSignature !== builderSaved || rfqSignature !== rfqSaved || saving);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, sum, rList, rate] = await Promise.all([
        apiGet<WorkbenchConfigDto>('/workbench/config'),
        apiGet<QuotationSummaryDto>('/quotations/summary'),
        apiGet<RfqDto[]>('/workbench/rfqs'),
        apiGet<QuotationExchangeRate | null>('/quotations/exchange-rates'),
      ]);
      setConfig(cfg);
      setSummary(sum);
      setRfqs(rList);
      setProjectRate(rate);
      setListRefreshKey((value) => value + 1);
    } catch (e) {
      toast.error(toErrorMessage(e, '报价工作台加载失败'));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    setListPage(1);
  }, [projectId, listQuery, listStatus, listApproval, listLimit]);

  React.useEffect(() => {
    const controller = new AbortController();
    setListLoading(true);
    void apiGet<Paginated<Quotation>>('/quotations', {
      params: {
        page: listPage,
        limit: listLimit,
        search: listQuery || undefined,
        status: listStatus !== 'all' ? listStatus : undefined,
        approvalStatus: listApproval !== 'all' ? listApproval : undefined,
      },
      signal: controller.signal,
    }).then((result) => {
      if (controller.signal.aborted) return;
      setQuotations(result.items);
      setListTotal(result.total);
      setListTotalPages(Math.max(1, result.totalPages));
    }).catch((error) => {
      if (!controller.signal.aborted) {
        toast.error(toErrorMessage(error, '报价单列表加载失败'));
      }
    }).finally(() => {
      if (!controller.signal.aborted) setListLoading(false);
    });
    return () => controller.abort();
  }, [projectId, listPage, listLimit, listQuery, listStatus, listApproval, listRefreshKey]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll, projectId]);

  React.useEffect(() => {
    if (tab !== 'builder') return;
    const request = new AbortController();
    setProductSearchFailed(false);
    setProductResults(undefined);
    void apiGet<Paginated<Product>>('/products', {
      params: { status: 'active', search: productQuery || undefined, limit: 30 },
      signal: request.signal,
    }).then(result => {
      if (!request.signal.aborted) setProductResults({ query: productQuery, items: result.items });
    }).catch(() => {
      if (!request.signal.aborted) setProductSearchFailed(true);
    });
    return () => request.abort();
  }, [productQuery, projectId, tab]);

  const filteredProducts = productResults?.query === productSearch.trim() ? productResults.items : [];

  React.useEffect(() => {
    const request = new AbortController();
    const ids = [...new Set(quotations.find(quote => quote.id === editingId)?.items.flatMap(item => item.productId ? [item.productId] : []))];
    void Promise.allSettled(ids.map(id => apiGet<Product>(`/products/${id}`, { signal: request.signal }))).then(results => {
      if (request.signal.aborted) return;
      const products = results.flatMap(result => result.status === 'fulfilled' && result.value.status === 'active' ? [result.value] : []);
      setSelectedProducts(previous => ({ ...previous, ...Object.fromEntries(products.map(product => [product.id, product])) }));
    });
    return () => request.abort();
  }, [editingId, projectId, quotations]);

  const productSubtotal = roundMoney(rows.reduce((sum, r) => sum + roundMoney((Number(r.quantity) || 0) * (Number(r.unitPrice) || 0)), 0));
  const grandTotal = roundMoney(productSubtotal + roundMoney(Number(estimatedFreight) || 0));

  const exchangeRate = editingId ? lockedRate
    : projectRate && Date.parse(projectRate.validUntil) > Date.now() ? projectRate : undefined;
  const tierPrice = (tier: Product['priceTiers'][number]): number | undefined => {
    if (tier.currency === currency) return tier.unitPrice;
    const source = tier.currency === 'USD' ? 1 : exchangeRate?.rates[tier.currency];
    const target = currency === 'USD' ? 1 : exchangeRate?.rates[currency];
    if (!source || !target) return undefined;
    return roundMoney(tier.unitPrice * source / target);
  };

  const usedRateVersion = rows.find(row => row.exchangeRateVersion)?.exchangeRateVersion;
  const quoteCheckInput = JSON.stringify([customerId, editingId, currency, exchangeRate?.version, rows]);
  const quoteCheck = quoteCheckResult?.input === quoteCheckInput ? quoteCheckResult.data : null;
  const canChangeCurrency = !editingId && !estimatedFreight && rows.every(row => !row.productId && !row.unitPrice);

  const addProductToQuote = (prod: Product) => {
    const tier = prod.priceTiers[0];
    const price = tier ? tierPrice(tier) : 0;
    if (price === undefined) {
      toast.error(`缺少 ${tier?.currency} 到 ${currency} 的锁定汇率`);
      return;
    }
    if (tier?.currency !== currency && usedRateVersion && usedRateVersion !== exchangeRate?.version) {
      toast.error('汇率已更新。请核对现有产品价格后再换算。');
      return;
    }
    setSelectedProducts(previous => ({ ...previous, [prod.id]: prod }));
    const qty = tier?.minQuantity ?? 100;
    const newRow: DraftItemRow = {
      productId: prod.id,
      sku: prod.sku,
      productName: prod.name,
      model: prod.specs.slice(0, 2).map((s) => `${s.name}:${s.value}`).join(' / '),
      colorSpec: '',
      moq: prod.moq || tier?.moq || '',
      pricingStatus: 'approved',
      quantity: qty,
      unitPrice: price,
      exchangeRateVersion: tier && tier.currency !== currency ? exchangeRate?.version : undefined,
    };
    setRows((prev) => {
      if (prev.length === 1 && !prev[0].productName.trim()) return [newRow];
      return [...prev, newRow];
    });
    if (prod.leadTime) setLeadTime(prod.leadTime);
    if (!title.trim()) setTitle(`${prod.name} Quotation`);
    void fetchHistoryForProduct(prod.sku || prod.name);
  };

  const fetchHistoryForProduct = async (q: string) => {
    if (!q.trim()) return;
    try {
      const refs = await apiGet<ProductHistoricalQuoteRef[]>('/quotations/history-by-product', { params: { q } });
      setHistoryRefs(refs);
    } catch {
      // non-fatal
    }
  };

  const updateRowQty = (idx: number, nextQty: number) => {
    const row = rows[idx];
    const product = row.productId ? selectedProducts[row.productId] : undefined;
    const tier = product?.priceTiers.find(t => nextQty >= t.minQuantity && (t.maxQuantity === undefined || nextQty <= t.maxQuantity));
    let nextPrice = row.unitPrice;
    let nextRateVersion = row.exchangeRateVersion;
    if (tier) {
      const price = tierPrice(tier);
      if (price === undefined || (tier.currency !== currency && usedRateVersion && usedRateVersion !== exchangeRate?.version)) {
        toast.error('无法用当前锁定汇率换算新数量档，请手动核价。');
      } else {
        nextPrice = price;
        nextRateVersion = tier.currency !== currency ? exchangeRate?.version : undefined;
      }
    }
    setRows(previous => previous.map((item, i) => i === idx ? { ...item, quantity: nextQty, unitPrice: nextPrice, exchangeRateVersion: nextRateVersion } : item));
  };

  const runLiveQuoteCheck = async () => {
    if (!customerId || selectedCustomer?.id !== customerId) {
      toast.error('请先选择报价客户');
      return;
    }
    const validItems = rows.filter((r) => r.productName.trim()).map((r) => ({
      name: r.sku || r.productName,
      quantity: Math.max(1, Math.round(Number(r.quantity) || 1)),
      unitPrice: Number(r.unitPrice) || 0,
    }));
    if (validItems.length === 0) {
      toast.error('请先添加至少一行产品');
      return;
    }
    setChecking(true);
    try {
      const [res, hist] = await Promise.all([
        apiPost<QuoteCheckResult>('/agent/quote-checks', {
          customerId, quotationId: editingId ?? undefined, currency, items: validItems,
          expectedExchangeRateVersion: usedRateVersion ?? exchangeRate?.version,
        }),
        apiGet<ProductHistoricalQuoteRef[]>('/quotations/history-by-product', { params: { q: validItems[0].name } }),
      ]);
      setQuoteCheckResult({ input: quoteCheckInput, data: res });
      setHistoryRefs(hist);
      toast.success('AI 报价体检完成');
    } catch (e) {
      toast.error(toErrorMessage(e, '报价核对失败'));
    } finally {
      setChecking(false);
    }
  };

  const saveQuotation = async () => {
    if (!customerId || selectedCustomer?.id !== customerId) { toast.error('请选择客户'); return; }
    if (!title.trim()) { toast.error('请填写报价标题'); return; }
    const cleanItems = rows.filter((r) => r.productName.trim()).map((r) => ({
      ...(r.productId ? { productId: r.productId } : {}),
      ...(r.sku ? { sku: r.sku } : {}),
      productName: r.productName.trim(),
      model: r.model.trim() || undefined,
      colorSpec: r.colorSpec.trim() || undefined,
      moq: r.moq.trim() || undefined,
      pricingStatus: r.pricingStatus,
      quantity: Number(r.quantity) || 1,
      unitPrice: Number(r.unitPrice) || 0,
    }));
    if (cleanItems.length === 0) { toast.error('至少需要一行有效产品'); return; }

    setSaving(true);
    try {
      const payload = {
        customerId,
        title: title.trim(),
        items: cleanItems,
        currency,
        expectedExchangeRateVersion: usedRateVersion,
        incoterm,
        shippingMethod,
        destinationPort: destinationPort.trim() || undefined,
        estimatedFreight: Number(estimatedFreight) || 0,
        leadTime: leadTime.trim() || undefined,
        paymentTerms: paymentTerms.trim() || undefined,
        moq: moq.trim() || undefined,
        notes: notes.trim() || undefined,
        status,
      };
      let saved: Quotation;
      if (editingId) {
        saved = await apiPut<Quotation>(`/customers/${customerId}/quotations/${editingId}`, payload, { headers: quotationWriteHeaders(editingId, editingVersion) });
        toast.success(`报价单 ${saved.quotationNo} 已更新`);
      } else {
        saved = await apiPost<Quotation>('/quotations', payload);
        setEditingId(saved.id);
        toast.success(`报价单 ${saved.quotationNo} 已创建`);
      }
      setLockedRate(saved.exchangeRate);
      setEditingVersion(saved.version);
      setEditingQuotation(saved);
      setRows(previous => previous.map(row => ({ ...row, exchangeRateVersion: undefined })));
      setBuilderSaved(builderSignature);
      if (workspace) setParams({ quotationId: saved.id }, { replace: true });
      await loadAll();
    } catch (e) {
      toast.error(quotationWriteMessage(e, '保存报价单失败'));
    } finally {
      setSaving(false);
    }
  };

  const loadQuotationToEditor = (q: Quotation, restoring = false) => {
    if (workspace && !restoring && editingId !== q.id) { workspace.open('/quotations?quotationId=' + q.id); return; }
    cleanBuilder.current = true;
    setEditingId(q.id);
    setEditingVersion(q.version);
    setEditingQuotation(q);
    setCustomerId(q.customerId);
    setTitle(q.title);
    setCurrency(q.currency);
    setLockedRate(q.exchangeRate);
    setQuoteCheckResult(null);
    setIncoterm(q.incoterm ?? 'FOB');
    setShippingMethod(q.shippingMethod ?? 'sea');
    setDestinationPort(q.destinationPort ?? '');
    setEstimatedFreight(q.estimatedFreight ?? 0);
    setLeadTime(q.leadTime ?? '');
    setPaymentTerms(q.paymentTerms ?? '');
    setMoq(q.moq ?? '');
    setNotes(q.notes ?? '');
    setStatus(q.status);
    setRows(q.items.map((it) => ({
      productId: it.productId,
      sku: it.sku,
      productName: it.productName,
      model: it.model ?? '',
      colorSpec: it.colorSpec ?? '',
      moq: it.moq ?? '',
      pricingStatus: it.pricingStatus ?? 'approved',
      quantity: it.quantity,
      unitPrice: it.unitPrice,
    })));
    setTab('builder');
    if (q.items[0]) void fetchHistoryForProduct(q.items[0].sku || q.items[0].productName);
  };
  const requestedQuotation = params.get('quotationId');
  const loadedQuotationId = React.useRef(editingId);loadedQuotationId.current=editingId;
  const restoreQuotation = React.useRef(loadQuotationToEditor); restoreQuotation.current = loadQuotationToEditor;
  React.useEffect(() => {
    if (!requestedQuotation || !/^[a-f\d]{24}$/i.test(requestedQuotation) || requestedQuotation === loadedQuotationId.current) return;
    let active = true;
    void apiGet<Quotation>('/quotations/' + requestedQuotation).then(quotation => {
      if (active) restoreQuotation.current(quotation, true);
    }).catch(error => { if (active) toast.error(toErrorMessage(error)); });
    return () => { active = false; };
  }, [requestedQuotation]);
  const requestedRfq = params.get('rfqId');
  const appliedRfqRef = React.useRef<string | null>(null);
  const userPickedTabRef = React.useRef(false);
  React.useEffect(() => {
    appliedRfqRef.current = null;
    userPickedTabRef.current = false;
  }, [requestedRfq]);
  React.useEffect(() => {
    if (!requestedRfq || loading || appliedRfqRef.current === requestedRfq || rfqEditingId === requestedRfq) return;
    const rfq = rfqs.find(item => item.id === requestedRfq);
    if (!rfq) return;
    appliedRfqRef.current = requestedRfq;
    cleanRfq.current = true;
    if (!userPickedTabRef.current) setTab('rfq');
    setRfqEditingId(rfq.id);setRfqEditingUpdatedAt(rfq.updatedAt);setRfqCustomerId(rfq.customerId);setRfqTitle(rfq.title);
    setRfqDestination(rfq.destination);setRfqIncoterm(rfq.incoterm);setRfqNotes(rfq.notes);setRfqLines(rfq.lines);
  }, [requestedRfq, loading, rfqs, rfqEditingId]);

  const submitApproval = async (id: string) => {
    try {
      const saved = await apiPost<Quotation>(`/quotations/${id}/submit-approval`, {}, { headers: quotationWriteHeaders(id, id===editingId?editingVersion:quotations.find(q=>q.id===id)?.version) });
      if(id===editingId){setEditingVersion(saved.version);setEditingQuotation(saved);}
      toast.success('已提交主管审批');
      await loadAll();
    } catch (e) {
      toast.error(quotationWriteMessage(e));
    }
  };

  const reviewApproval = async (id: string, decision: 'approved' | 'rejected') => {
    try {
      const saved = await apiPost<Quotation>(`/quotations/${id}/review-approval`, { decision }, { headers: quotationWriteHeaders(id, id===editingId?editingVersion:quotations.find(q=>q.id===id)?.version) });
      if(id===editingId){setEditingVersion(saved.version);setEditingQuotation(saved);}
      toast.success(decision === 'approved' ? '报价单已核准' : '报价单已驳回');
      await loadAll();
    } catch (e) {
      toast.error(quotationWriteMessage(e));
    }
  };

  const saveRfq = async () => {
    if (!rfqCustomerId || !rfqTitle.trim()) {
      toast.error('请选择客户并填写 RFQ 标题');
      return;
    }
    const validLines = rfqLines.filter((l) => l.product.trim());
    if (validLines.length === 0) {
      toast.error('请至少填写一行产品规格');
      return;
    }
    setSaving(true);
    try {
      if (rfqEditingId) {
        await apiPut(`/workbench/rfqs/${rfqEditingId}`, {
          title: rfqTitle,
          destination: rfqDestination,
          incoterm: rfqIncoterm,
          notes: rfqNotes,
          lines: validLines,
        }, { headers: rfqWriteHeaders(rfqEditingId, rfqEditingUpdatedAt) });
        toast.success('RFQ 核价单已更新');
      } else {
        await apiPost('/workbench/rfqs', {
          customerId: rfqCustomerId,
          title: rfqTitle,
          destination: rfqDestination,
          incoterm: rfqIncoterm,
          notes: rfqNotes,
          lines: validLines,
        });
        toast.success('RFQ 核价单已创建');
      }
      setRfqEditingId(null);
      setRfqEditingUpdatedAt(undefined);
      setRfqTitle('');
      setRfqLines([EMPTY_RFQ_LINE()]);
      cleanRfq.current = true;
      await loadAll();
    } catch (e) {
      toast.error(rfqWriteMessage(e, 'RFQ 保存失败'));
    } finally {
      setSaving(false);
    }
  };

  const convertRfq = async (rfq: RfqDto) => {
    try {
      if (rfq.quotationId) {
        loadQuotationToEditor(await apiGet<Quotation>(`/quotations/${rfq.quotationId}`));
        return;
      }
      const res = await apiPost<{ rfq: RfqDto; quotation: Quotation }>(`/workbench/rfqs/${rfq.id}/convert-quotation`, {}, { headers: rfqWriteHeaders(rfq.id, rfq.id === rfqEditingId ? rfqEditingUpdatedAt : rfq.updatedAt) });
      toast.success(`已转为报价单 ${res.quotation.quotationNo}`);
      await loadAll();
      loadQuotationToEditor(res.quotation);
    } catch (e) {
      toast.error(rfqWriteMessage(e, '转换失败'));
    }
  };

  const activeQuotation = editingId ? (quotations.find((q) => q.id === editingId) ?? (editingQuotation?.id === editingId ? editingQuotation : null)) : null;
  const hasListFilters = Boolean(listSearch.trim() || listStatus !== 'all' || listApproval !== 'all');

  return (
    <div className="workspace-page space-y-4">
      <PageHeader
        title="报价与 RFQ 工作台"
        description={config?.pricingMode === 'costing_approved'
          ? '当前项目为「非标定制 · 核算员审批核价」模式：优先在 RFQ 收集多数量档规格并导出核价表，回填批准单价后生成报价单。'
          : '当前项目为「标准目录 · 阶梯价与毛利测算」模式：左侧勾选产品自动带阶梯单价，右侧实时核验毛利率与历史报价。'}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="text-xs">
              {config?.pricingMode === 'costing_approved' ? '模式：非标 RFQ 核价' : '模式：目录阶梯价'}
            </Badge>
            {canConfigure && <ProjectExchangeRateDialog rate={projectRate} onSaved={setProjectRate} />}
            {canConfigure && projectId && <ProjectTradePackDialog key={projectId} onSaved={() => void loadAll()} />}
            {projectId && <ProjectBillingDialog key={'billing-' + projectId} />}
            <Button variant="ghost" size="sm" onClick={() => void loadAll()} loading={loading}>
              <RefreshCw className="h-3.5 w-3.5" />刷新
            </Button>
          </div>
        }
      />

      {Boolean(summary?.unconvertedCount) && <p className="text-xs text-muted-foreground">
        报价金额以美元汇总。{summary?.unconvertedCount} 份报价缺少锁定汇率，原币金额可在列表查看。
      </p>}

      {/* Unified Quotation & RFQ Telemetry Bar + Mode Switcher */}
      <div className="os-telemetry-strip">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="os-segmented" role="tablist" aria-label="报价工作台视图">
            {([
              ['builder', '创建报价'],
              ['rfq', `非标 RFQ 核价 (${rfqs.length})`],
              ['list', `全部报价与审批 (${summary?.total ?? listTotal})`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => { userPickedTabRef.current = true; setTab(key); }}
                className={`os-segmented-item text-xs ${tab === key ? 'os-segmented-item-active' : ''}`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center divide-x divide-border/70">
            <button type="button" onClick={() => setTab('list')} className="flex items-baseline gap-2 pr-4 text-left hover:opacity-80">
              <FileText className="h-3.5 w-3.5 self-center text-muted-foreground" aria-hidden />
              <span className="text-xs text-muted-foreground">草稿待报</span>
              <span className="text-lg font-bold tabular-nums tracking-tight text-foreground">{summary?.draft ?? 0}</span>
            </button>
            <button type="button" onClick={() => setTab('list')} className="flex items-baseline gap-2 px-4 text-left hover:opacity-80">
              <ReceiptText className="h-3.5 w-3.5 self-center text-muted-foreground" aria-hidden />
              <span className="text-xs text-muted-foreground">在谈报价</span>
              <span className="text-lg font-bold tabular-nums tracking-tight text-foreground">{(summary?.sent ?? 0) + (summary?.negotiating ?? 0)}</span>
              <span className="hidden text-[11px] text-muted-foreground 2xl:inline">({formatMoney(summary?.activePipelineAmount ?? 0, 'USD')})</span>
            </button>
            <button type="button" onClick={() => setTab('rfq')} className="flex items-baseline gap-2 px-4 text-left hover:opacity-80">
              <ShieldCheck className="h-3.5 w-3.5 self-center text-muted-foreground" aria-hidden />
              <span className="text-xs text-muted-foreground">待批 / RFQ</span>
              <span className="text-lg font-bold tabular-nums tracking-tight text-foreground">{summary?.pendingApproval ?? 0}<span className="text-xs font-normal text-muted-foreground">/{rfqs.length}</span></span>
            </button>
            <div className="flex items-center gap-2.5 pl-4">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden />
              <span className="text-xs text-muted-foreground">成交总额</span>
              <span className="text-base font-bold tabular-nums tracking-tight text-foreground">{formatMoney(summary?.acceptedAmount ?? 0, 'USD')}</span>
              <MiniSparkline values={[0, summary?.draft ?? 0, (summary?.sent ?? 0) + (summary?.negotiating ?? 0), summary?.accepted ?? 0]} className="hidden w-12 shrink-0 2xl:block" />
            </div>
          </div>
        </div>
      </div>

      {/* TAB 1: Standard 3-Column Quotation Builder (active from xl 1280px+) */}
      {tab === 'builder' ? (
        <div className="grid gap-4 xl:grid-cols-[248px_minmax(0,1fr)_296px] xl:items-stretch">
          {/* Left: Customer & Product Picker */}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-1">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">选择报价客户</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <CustomerSearchSelect value={customerId} onChange={setCustomerId} onResolved={setSelectedCustomer} autoSelect />
                {selectedCustomer ? (
                  <div className="space-y-1 rounded-md bg-muted/40 p-2.5">
                    <p className="font-semibold">{selectedCustomer.name}</p>
                    {selectedCustomer.company ? <p className="text-muted-foreground">{selectedCustomer.company}</p> : null}
                    <p className="text-muted-foreground">国家：{selectedCustomer.country || '未填'}</p>
                    <Link to={customerDetailPath(selectedCustomer.id)} className="inline-block pt-1 text-primary hover:underline">
                      查看客户档案 →
                    </Link>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-1.5 text-sm"><Package className="h-4 w-4 text-primary" />从产品库一键加入</CardTitle>
                <CardDescription className="text-xs">点击产品自动按阶梯价、MOQ 与交期填入明细</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <Input value={productSearch} onChange={(e) => setProductSearch(e.target.value)} placeholder="搜索 SKU / 名称…" maxLength={200} className="h-8 text-xs" />
                <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                  {filteredProducts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addProductToQuote(p)}
                      className="flex w-full items-center gap-2 rounded-md border border-border p-2 text-left text-xs transition-colors hover:border-primary hover:bg-muted/40"
                    >
                      {p.imageUrl ? (
                        <img src={p.imageUrl} alt={p.name} className="h-9 w-9 shrink-0 rounded object-cover" />
                      ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-muted text-muted-foreground">
                          <Package className="h-4 w-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{p.name}</p>
                        <p className="truncate font-mono text-[10px] text-muted-foreground">
                          {p.sku}{p.priceTiers[0] ? ` · ${p.priceTiers[0].currency} ${p.priceTiers[0].unitPrice}` : ''}
                        </p>
                      </div>
                      <Plus className="h-3.5 w-3.5 shrink-0 text-primary" />
                    </button>
                  ))}
                  {filteredProducts.length === 0 ? <p className="py-4 text-center text-xs text-muted-foreground">{productSearchFailed ? '产品查询失败' : productResults?.query === productSearch.trim() ? '暂无匹配产品' : '正在查询产品…'}</p> : null}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Middle: Foreign-Trade Quotation Editor */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-1.5 text-base">
                    <ReceiptText className="h-4 w-4 text-primary" />
                    {activeQuotation ? `编辑报价单 · ${activeQuotation.quotationNo}` : '新建外贸报价单'}
                  </CardTitle>
                  <CardDescription className="text-xs">支持 Incoterms、目的港、预估运费、待核价行标记与一键 PDF 导出</CardDescription>
                </div>
                {editingId ? (
                  <Button size="sm" variant="ghost" onClick={() => {
                    // A new draft is a different workspace object. Keep this
                    // saved quotation open and never leave its ID on a blank form.
                    if (workspace) { workspace.open('/quotations' + (customerId ? '?customerId=' + encodeURIComponent(customerId) : '')); return; }
                    setParams(previous => { const next = new URLSearchParams(previous); next.delete('quotationId'); return next; }, { replace: true });
                    setEditingId(null); setEditingVersion(undefined); setLockedRate(undefined); setTitle(''); setEstimatedFreight(0); setStatus('draft'); setRows([EMPTY_ROW()]); setQuoteCheckResult(null); setHistoryRefs([]);
                  }}>
                    新建空白单
                  </Button>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <Label>报价标题</Label>
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="如 Custom Velvet Pouches FOB Xiamen Quotation" className="mt-1" />
                </div>
                <div>
                  <Label>报价状态</Label>
                  <Select value={status} onValueChange={(v) => setStatus(v as QuotationStatus)}>
                    <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.entries(QUOTATION_STATUS_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
                <div>
                  <Label>币种</Label>
                  <Select value={currency} disabled={!canChangeCurrency} onValueChange={(v) => setCurrency(v as QuotationCurrency)}>
                    <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {QUOTATION_CURRENCY_VALUES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {exchangeRate ? `汇率版本 ${exchangeRate.version.slice(0, 8)} · 有效至 ${formatDate(exchangeRate.validUntil)}`
                      : '缺少有效项目汇率，跨币种报价待核对'}
                    {!canChangeCurrency && !editingId ? ' · 清空明细价格和运费后可更换币种' : ''}
                  </p>
                </div>
                <div>
                  <Label>贸易条款 (Incoterm)</Label>
                  <Select value={incoterm} onValueChange={(v) => setIncoterm(v as QuotationIncoterm)}>
                    <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {INCOTERMS.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>运输方式</Label>
                  <Select value={shippingMethod} onValueChange={(v) => setShippingMethod(v as QuotationShippingMethod)}>
                    <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {SHIPPING_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>目的港 / 目的地</Label>
                  <Input value={destinationPort} onChange={(e) => setDestinationPort(e.target.value)} placeholder="如 Los Angeles (LAX)" className="mt-1" />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-[8.5rem_9.5rem_minmax(0,1fr)]">
                <div>
                  <Label>预估运费 ({currency})</Label>
                  <Input type="number" min={0} step="0.01" value={estimatedFreight} onChange={(e) => setEstimatedFreight(Number(e.target.value) || 0)} className="mt-1" />
                </div>
                <div>
                  <Label>预计交期</Label>
                  <Input value={leadTime} onChange={(e) => setLeadTime(e.target.value)} placeholder="15–20 days" className="mt-1" />
                </div>
                <div>
                  <Label>付款条款</Label>
                  <Input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} placeholder="30% deposit, 70% before shipment" className="mt-1" />
                </div>
              </div>

              {/* Line Items Table */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">商品报价明细（{rows.length} 行）</span>
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setRows((prev) => [...prev, EMPTY_ROW()])}>
                    <Plus className="h-3 w-3" />添加行
                  </Button>
                </div>
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/50 text-[11px] text-muted-foreground">
                      <tr>
                        <th className="min-w-[9.5rem] whitespace-nowrap p-2">产品名称 / 规格</th>
                        <th className="w-24 min-w-[5.5rem] whitespace-nowrap p-2">数量</th>
                        <th className="w-28 min-w-[6.25rem] whitespace-nowrap p-2">单价 ({currency})</th>
                        <th className="w-24 whitespace-nowrap p-2">核价状态</th>
                        <th className="w-20 whitespace-nowrap p-2 text-right">小计</th>
                        <th className="w-9 p-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {rows.map((r, idx) => (
                        <tr key={idx}>
                          <td className="space-y-1 p-1.5">
                            <Input value={r.productName} onChange={(e) => setRows((p) => p.map((x, i) => i === idx ? { ...x, productName: e.target.value } : x))} placeholder="产品名称" className="h-7 text-xs" />
                            <Input value={r.model} onChange={(e) => setRows((p) => p.map((x, i) => i === idx ? { ...x, model: e.target.value } : x))} placeholder="规格/材质/颜色（选填）" className="h-6 text-[11px]" />
                            {r.productId && selectedProducts[r.productId]?.carton &&
                              <CartonLoadingDialog key={r.productId} product={selectedProducts[r.productId]} initialQuantity={r.quantity} />}
                          </td>
                          <td className="p-1.5">
                            <Input type="number" min={1} value={r.quantity} onChange={(e) => updateRowQty(idx, Number(e.target.value) || 0)} className="h-7 px-2 text-xs tabular-nums" />
                          </td>
                          <td className="p-1.5">
                            <Input type="number" min={0} step="0.01" value={r.unitPrice} onChange={(e) => setRows((p) => p.map((x, i) => i === idx ? { ...x, unitPrice: Number(e.target.value) || 0, exchangeRateVersion: undefined } : x))} className="h-7 px-2 text-xs tabular-nums" />
                          </td>
                          <td className="p-1.5">
                            <Select value={r.pricingStatus} onValueChange={(v) => setRows((p) => p.map((x, i) => i === idx ? { ...x, pricingStatus: v as 'approved' | 'pending' } : x))}>
                              <SelectTrigger className="h-7 text-[11px]"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="approved">已批准</SelectItem>
                                <SelectItem value="pending">待核价</SelectItem>
                              </SelectContent>
                            </Select>
                          </td>
                          <td className="p-1.5 text-right font-medium tabular-nums">
                            {formatMoney(roundMoney((Number(r.quantity) || 0) * (Number(r.unitPrice) || 0)), currency)}
                          </td>
                          <td className="p-1.5 text-center">
                            {rows.length > 1 ? (
                              <button type="button" onClick={() => setRows((p) => p.filter((_, i) => i !== idx))} className="text-muted-foreground hover:text-destructive">
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-[1fr_16rem]">
                <div>
                  <Label>报价备注</Label>
                  <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="如样品费说明、大货交期起算点、包装说明…" className="mt-1 text-xs" />
                </div>
                <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3">
                  <div className="flex justify-between text-muted-foreground">
                    <span>产品小计</span>
                    <span className="tabular-nums">{formatMoney(productSubtotal, currency)}</span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>预估运费</span>
                    <span className="tabular-nums">{formatMoney(Number(estimatedFreight) || 0, currency)}</span>
                  </div>
                  <div className="flex justify-between border-t border-border pt-1.5 text-sm font-bold">
                    <span>报价总额 ({incoterm})</span>
                    <span className="tabular-nums text-primary">{formatMoney(grandTotal, currency)}</span>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <Button loading={saving} onClick={() => void saveQuotation()}>
                  <CheckCircle2 className="h-4 w-4" />{editingId ? '保存更新' : '保存报价单'}
                </Button>
                {editingId ? (
                  <>
                    <Button variant="outline" onClick={() => void downloadFile(`/quotations/${editingId}/pdf`, `${activeQuotation?.quotationNo || 'quotation'}.pdf`)}>
                      <FileText className="h-4 w-4" />导出 PDF 报价单
                    </Button>
                    <Button variant="outline" onClick={() => void submitApproval(editingId)}>
                      <ShieldCheck className="h-4 w-4" />提交内部审批
                    </Button>
                    {canApprove && activeQuotation?.approvalStatus === 'pending_approval' ? (
                      <>
                        <Button size="sm" variant="outline" className="border-emerald-400 text-emerald-700" onClick={() => void reviewApproval(editingId, 'approved')}>核准</Button>
                        <Button size="sm" variant="outline" className="border-destructive text-destructive" onClick={() => void reviewApproval(editingId, 'rejected')}>驳回</Button>
                      </>
                    ) : null}
                  </>
                ) : null}
              </div>
            </CardContent>
          </Card>

          {/* Right: AI Pricing Copilot */}
          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="flex items-center gap-1.5 text-sm">
                    <Sparkles className="h-4 w-4 text-primary" />AI 报价体检副驾驶
                  </CardTitle>
                  <Button size="sm" variant="outline" className="h-7 text-xs" loading={checking} onClick={() => void runLiveQuoteCheck()}>
                    <Calculator className="h-3 w-3" />实时体检
                  </Button>
                </div>
                <CardDescription className="text-xs">核对目录阶梯价、MOQ、预计毛利率与历史底价</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                {config?.pricingMode === 'costing_approved' ? (
                  <div className="rounded-md border border-amber-300/60 bg-amber-50/50 p-2.5 text-[11px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                    当前为「非标定制 · 核算员核价」模式：价格请以核算员确认行为准；含「待核价」项时，AI 生成邮件不会自动汇总整单总价。
                  </div>
                ) : null}

                {!quoteCheck ? (
                  <div className="space-y-3">
                    <div className="flex items-center gap-3.5 rounded-lg border border-border/80 bg-surface/60 p-3">
                      <HealthRing
                        score={
                          [Boolean(customerId), Boolean(title.trim()), rows.some((r) => r.productName.trim()), Boolean(incoterm), Boolean(paymentTerms.trim())].filter(Boolean).length * 20
                        }
                        label="完整度"
                        size={64}
                        strokeWidth={5.5}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-foreground">制单前要素核对</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">点击右上角「实时体检」对照产品阶梯价校验</p>
                      </div>
                    </div>
                    <ul className="space-y-1.5 text-[11.5px]">
                      {[
                        ['报价客户已关联', Boolean(customerId)],
                        ['报价标题已填写', Boolean(title.trim())],
                        ['商品明细已录入', rows.some((r) => r.productName.trim())],
                        ['贸易与付款条款规范', Boolean(incoterm && paymentTerms.trim())],
                      ].map(([lbl, ok]) => (
                        <li key={String(lbl)} className="flex items-center justify-between text-muted-foreground">
                          <span className={ok ? 'text-foreground' : undefined}>{lbl}</span>
                          <span className={ok ? 'font-medium text-mint' : 'text-muted-foreground'}>{ok ? '✓ 已就绪' : '待完善'}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="rounded-md bg-muted/50 p-2 font-medium">
                      {quoteCheck.summary.message}
                      <span className="ml-2 text-[11px] text-muted-foreground">
                        (通过 {quoteCheck.summary.matched} · 提醒 {quoteCheck.summary.warnings} · 阻断 {quoteCheck.summary.blockers})
                      </span>
                    </div>
                    {quoteCheck.items.map((it, idx) => (
                      <div key={idx} className="space-y-1 rounded-md border border-border p-2">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-semibold">{it.requestedName}</span>
                          <Badge variant={it.status === 'matched' ? 'outline' : it.status === 'below_catalog' || it.status === 'price_mismatch' ? 'destructive' : 'warning'} className="text-[10px]">
                            {({
                              matched: '符合目录价',
                              below_catalog: '低于目录价',
                              price_mismatch: '价格不一致',
                              below_moq: '低于起订量',
                              unmatched: '未匹配目录产品',
                              pending: '待核价',
                            } as Record<string, string>)[it.status] ?? it.status}
                          </Badge>
                        </div>
                        {it.margin ? (
                          <p className={`text-[11px] font-medium ${it.margin.belowTarget ? 'text-destructive' : 'text-emerald-700 dark:text-emerald-300'}`}>
                            预计毛利率：{it.margin.marginPct}%（目标 ≥ {it.margin.targetMarginPct}% · 成本 {formatMoney(it.margin.unitCost, it.margin.currency)}）
                          </p>
                        ) : null}
                        <ul className="space-y-0.5 text-[11px] text-muted-foreground">
                          {it.messages.map((m, mi) => <li key={mi}>· {m}</li>)}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-1.5 text-sm">
                  <History className="h-4 w-4 text-primary" />同款历史报价参考
                </CardTitle>
                <CardDescription className="text-xs">本项目历史报价单记录（防乱报底价）</CardDescription>
              </CardHeader>
              <CardContent className="text-xs">
                {historyRefs.length === 0 ? (
                  <p className="text-muted-foreground">点击左侧产品或运行体检后，自动展示同款历史报价。</p>
                ) : (
                  <div className="divide-y divide-border">
                    {historyRefs.map((ref, i) => (
                      <div key={`${ref.quotationId}-${i}`} className="flex items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <p className="truncate font-medium">{ref.customerName}{ref.customerCountry ? ` (${ref.customerCountry})` : ''}</p>
                          <p className="text-[11px] text-muted-foreground">{formatDate(ref.createdAt)} · {ref.quantity} pcs</p>
                        </div>
                        <span className="shrink-0 font-semibold tabular-nums">{ref.currency} {ref.unitPrice}</span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}

      {/* TAB 2: Custom RFQ Costing Workbench */}
      {tab === 'rfq' ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{rfqEditingId ? '编辑非标 RFQ 核价单' : '新建非标定制 RFQ 核价单'}</CardTitle>
              <CardDescription className="text-xs">
                支持多数量档（如 300/500/1000）并行核价，自动校验小尺寸烫金、食品接触、美国纸袋反倾销税与纸袋+礼盒包装系统联动。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="grid gap-3 sm:grid-cols-4">
                <div>
                  <Label>客户</Label>
                  <CustomerSearchSelect value={rfqCustomerId} onChange={setRfqCustomerId} autoSelect />
                </div>
                <div>
                  <Label>RFQ 标题</Label>
                  <Input value={rfqTitle} onChange={(e) => setRfqTitle(e.target.value)} placeholder="如 Velvet Pouch + Magnetic Box" className="mt-1" />
                </div>
                <div>
                  <Label>目的地（用于提示反倾销风险）</Label>
                  <Input value={rfqDestination} onChange={(e) => setRfqDestination(e.target.value)} placeholder="如 USA / Los Angeles" className="mt-1" />
                </div>
                <div>
                  <Label>贸易条款</Label>
                  <Input value={rfqIncoterm} onChange={(e) => setRfqIncoterm(e.target.value)} placeholder="FOB Xiamen" className="mt-1" />
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/50 text-[11px] text-muted-foreground">
                    <tr>
                      <th className="p-2">产品/结构</th>
                      <th className="p-2">材质</th>
                      <th className="p-2">尺寸</th>
                      <th className="p-2">数量档</th>
                      <th className="p-2">Logo工艺</th>
                      <th className="p-2">颜色(PMS)</th>
                      <th className="p-2">核算单价</th>
                      <th className="p-2">状态</th>
                      <th className="w-8 p-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rfqLines.map((line, idx) => (
                      <tr key={idx}>
                        <td className="p-1"><Input value={line.product} onChange={(e) => setRfqLines((p) => p.map((x, i) => i === idx ? { ...x, product: e.target.value } : x))} placeholder="Velvet pouch" className="h-7 text-xs" /></td>
                        <td className="p-1"><Input value={line.material || ''} onChange={(e) => setRfqLines((p) => p.map((x, i) => i === idx ? { ...x, material: e.target.value } : x))} placeholder="Velvet" className="h-7 text-xs" /></td>
                        <td className="p-1"><Input value={line.size || ''} onChange={(e) => setRfqLines((p) => p.map((x, i) => i === idx ? { ...x, size: e.target.value } : x))} placeholder="10x12 cm" className="h-7 text-xs" /></td>
                        <td className="p-1"><Input value={line.qty} onChange={(e) => setRfqLines((p) => p.map((x, i) => i === idx ? { ...x, qty: e.target.value } : x))} placeholder="300/500/1000" className="h-7 text-xs" /></td>
                        <td className="p-1"><Input value={line.logo || ''} onChange={(e) => setRfqLines((p) => p.map((x, i) => i === idx ? { ...x, logo: e.target.value } : x))} placeholder="Gold foil" className="h-7 text-xs" /></td>
                        <td className="p-1"><Input value={line.color || ''} onChange={(e) => setRfqLines((p) => p.map((x, i) => i === idx ? { ...x, color: e.target.value } : x))} placeholder="Black / PMS" className="h-7 text-xs" /></td>
                        <td className="p-1"><Input type="number" min={0} step="0.01" value={line.approvedUnitPrice ?? ''} onChange={(e) => setRfqLines((p) => p.map((x, i) => i === idx ? { ...x, approvedUnitPrice: e.target.value ? Number(e.target.value) : undefined } : x))} placeholder="核价单价" className="h-7 w-20 text-xs" /></td>
                        <td className="p-1">
                          <Select value={line.pricingStatus ?? 'pending'} onValueChange={(v) => setRfqLines((p) => p.map((x, i) => i === idx ? { ...x, pricingStatus: v as 'pending' | 'approved' } : x))}>
                            <SelectTrigger className="h-7 w-20 text-[11px]"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="pending">待核价</SelectItem>
                              <SelectItem value="approved">已核价</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="p-1 text-center">
                          {rfqLines.length > 1 ? (
                            <button type="button" onClick={() => setRfqLines((p) => p.filter((_, i) => i !== idx))} className="text-muted-foreground hover:text-destructive">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => setRfqLines((p) => [...p, EMPTY_RFQ_LINE()])}>
                  <Plus className="h-3.5 w-3.5" />添加规格行
                </Button>
                <Button size="sm" loading={saving} onClick={() => void saveRfq()}>
                  <CheckCircle2 className="h-3.5 w-3.5" />{rfqEditingId ? '保存 RFQ 修改' : '保存 RFQ 核价单'}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">已有 RFQ 核价单（{rfqs.length}）</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              {rfqs.length === 0 ? <p className="text-muted-foreground">暂无 RFQ 核价单</p> : rfqs.map((r) => (
                <div key={r.id} className="space-y-2 rounded-lg border border-border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{r.rfqNo} · {r.title}</p>
                      <p className="text-[11px] text-muted-foreground">{r.customer?.company || r.customer?.name} · {r.destination || '未定目的地'}</p>
                    </div>
                    <Badge variant={r.evaluation.ready ? 'outline' : 'warning'} className="shrink-0 text-[10px]">
                      {t(`rfq.status.${r.status}`)}
                    </Badge>
                  </div>
                  <p className="text-[11px] font-medium text-foreground/90">{r.evaluation.statusText}</p>
                  {r.evaluation.issues.length > 0 ? (
                    <ul className="space-y-0.5 rounded bg-amber-50/70 p-2 text-[11px] text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                      {r.evaluation.issues.slice(0, 4).map((iss, i) => (
                        <li key={i} className="flex items-start gap-1"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />{iss}</li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => {
                      if (workspace && rfqEditingId !== r.id) { workspace.open('/quotations?view=rfq&rfqId=' + r.id); return; }
                      cleanRfq.current = true;
                      setRfqEditingId(r.id);
                      setRfqEditingUpdatedAt(r.updatedAt);
                      setRfqCustomerId(r.customerId);
                      setRfqTitle(r.title);
                      setRfqDestination(r.destination);
                      setRfqIncoterm(r.incoterm);
                      setRfqNotes(r.notes);
                      setRfqLines(r.lines);
                    }}>编辑</Button>
                    <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => void downloadFile(`/workbench/rfqs/${r.id}/costing-xlsx`, `${r.rfqNo}-costing.xlsx`).catch((e) => toast.error('导出核价表失败', { description: toErrorMessage(e) }))}>
                      <FileSpreadsheet className="h-3 w-3" />导核价表
                    </Button>
                    <Button size="sm" className="h-7 text-[11px]" onClick={() => void convertRfq(r)}>
                      <Download className="h-3 w-3" />{t(r.quotationId ? 'rfq.openQuotation' : 'rfq.convertQuotation')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto h-7 px-1.5 text-destructive"
                      aria-label={`删除核价单 ${r.rfqNo}`}
                      onClick={() => {
                        if (!window.confirm(`确定删除 RFQ 核价单「${r.rfqNo} · ${r.title}」吗？删除后无法恢复。`)) return;
                        void Promise.resolve().then(() => apiDelete(`/workbench/rfqs/${r.id}`, { headers: rfqWriteHeaders(r.id, r.id === rfqEditingId ? rfqEditingUpdatedAt : r.updatedAt) }))
                          .then(() => {
                            toast.success(`已删除核价单 ${r.rfqNo}`);
                            return loadAll();
                          })
                          .catch((e) => toast.error('删除核价单失败', { description: rfqWriteMessage(e) }));
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* TAB 3: All Quotations & Approval Queue */}
      {tab === 'list' ? (
        <Card>
          <CardContent className="p-0">
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2.5" data-testid="quotation-list-toolbar">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  type="search"
                  value={listSearch}
                  onChange={(event) => setListSearch(event.target.value)}
                  placeholder={t('quotations.listSearchPlaceholder')}
                  aria-label={t('quotations.listSearchAria')}
                  maxLength={120}
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <Select value={listStatus} onValueChange={(value) => setListStatus(value as 'all' | QuotationStatus)}>
                <SelectTrigger className="h-8 w-[140px] text-xs" aria-label={t('quotations.statusAll')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('quotations.statusAll')}</SelectItem>
                  {(Object.keys(QUOTATION_STATUS_LABEL) as QuotationStatus[]).map((code) => (
                    <SelectItem key={code} value={code}>{QUOTATION_STATUS_LABEL[code]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={listApproval} onValueChange={(value) => setListApproval(value as 'all' | 'none' | 'pending_approval' | 'approved' | 'rejected')}>
                <SelectTrigger className="h-8 w-[148px] text-xs" aria-label={t('quotations.approvalAll')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('quotations.approvalAll')}</SelectItem>
                  <SelectItem value="pending_approval">{APPROVAL_LABELS.pending_approval.label}</SelectItem>
                  <SelectItem value="approved">{APPROVAL_LABELS.approved.label}</SelectItem>
                  <SelectItem value="rejected">{APPROVAL_LABELS.rejected.label}</SelectItem>
                  <SelectItem value="none">{APPROVAL_LABELS.none.label}</SelectItem>
                </SelectContent>
              </Select>
              {hasListFilters ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-8 px-2.5 text-xs text-muted-foreground"
                  onClick={() => {
                    setListSearch('');
                    setListStatus('all');
                    setListApproval('all');
                    setListPage(1);
                  }}
                >
                  {t('quotations.resetFilters')}
                </Button>
              ) : null}
            </div>
            {!readOnly && pickedQuotes.length > 0 && <div className="border-b px-3 py-2">
              <Button type="button" variant="outline" className="min-h-11" onClick={() => setBulkOpen(true)}>{t('sales.batchSent')} ({pickedQuotes.length})</Button>
            </div>}
            {loading || listLoading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />加载中…</div>
            ) : quotations.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">{hasListFilters ? t('quotations.emptyFiltered') : '暂无报价单'}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                    <tr>
                      {!readOnly && <th className="w-10 p-2"><span className="sr-only">{t('sales.batchSent')}</span></th>}
                      <th className="p-3">报价单号 / 标题</th>
                      <th className="p-3">客户</th>
                      <th className="p-3">条款 / 目的港</th>
                      <th className="p-3 text-right">金额</th>
                      <th className="p-3">状态 / 审批</th>
                      <th className="p-3 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {quotations.map((q) => {
                      const ap = APPROVAL_LABELS[q.approvalStatus ?? 'none'] ?? APPROVAL_LABELS.none;
                      return (
                        <tr key={q.id} className="hover:bg-muted/30">
                          {!readOnly && <td className="p-2"><input type="checkbox" aria-label={t('sales.selectQuote', { number: q.quotationNo })}
                            className="size-4 cursor-pointer accent-primary" checked={pickedIds.includes(q.id)}
                            disabled={pickedIds.length >= 20 && !pickedIds.includes(q.id)}
                            onChange={event => setBulkSelection({
                              projectId, ids: event.target.checked ? [...pickedIds, q.id] : pickedIds.filter(id => id !== q.id),
                            })} /></td>}
                          <td className="p-3">
                            <p className="font-mono font-semibold">{q.quotationNo}</p>
                            <p className="text-muted-foreground">{q.title}</p>
                          </td>
                          <td className="p-3">
                            {q.customer ? (
                              <Link to={customerDetailPath(q.customerId)} className="font-medium hover:text-primary hover:underline">
                                {q.customer.company || q.customer.name}
                              </Link>
                            ) : <span className="text-muted-foreground">未知客户</span>}
                          </td>
                          <td className="p-3 text-muted-foreground">
                            {q.incoterm || '—'}{q.destinationPort ? ` · ${q.destinationPort}` : ''}
                          </td>
                          <td className="p-3 text-right font-semibold tabular-nums">
                            {formatMoney(q.grandTotal ?? q.totalAmount, q.currency)}
                          </td>
                          <td className="p-3">
                            <div className="flex flex-wrap gap-1">
                              <Badge variant="outline" className="text-[10px]">{QUOTATION_STATUS_LABEL[q.status]}</Badge>
                              {q.approvalStatus && q.approvalStatus !== 'none' ? (
                                <Badge variant={ap.tone} className="text-[10px]">{ap.label}</Badge>
                              ) : null}
                            </div>
                          </td>
                          <td className="p-3 text-right">
                            <div className="flex justify-end gap-1.5">
                              <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => loadQuotationToEditor(q)}>编辑</Button>
                              <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => void downloadFile(`/quotations/${q.id}/pdf`, `${q.quotationNo}.pdf`)}>PDF</Button>
                              {canApprove && q.approvalStatus === 'pending_approval' ? (
                                <>
                                  <Button size="sm" className="h-7 text-[11px]" onClick={() => void reviewApproval(q.id, 'approved')}>核准</Button>
                                  <Button size="sm" variant="outline" className="h-7 text-[11px] text-destructive" onClick={() => void reviewApproval(q.id, 'rejected')}>驳回</Button>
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
            <DataPagination
              page={listPage}
              limit={listLimit}
              total={listTotal}
              totalPages={listTotalPages}
              onPageChange={setListPage}
              onLimitChange={(next) => {
                setListLimit(next);
                setListPage(1);
              }}
              disabled={loading || listLoading}
              className="border-t border-border px-3 py-2.5"
            />
          </CardContent>
        </Card>
      ) : null}
      <ConfirmDialog open={bulkOpen && pickedQuotes.length > 0} onOpenChange={setBulkOpen}
        title={t('sales.batchSent')} description={t('sales.batchSentConfirm', { count: pickedQuotes.length })}
        confirmText={t('common.confirm')} cancelText={t('common.cancel')} loading={bulkBusy} onConfirm={markSelectedSent} />
    </div>
  );
}
