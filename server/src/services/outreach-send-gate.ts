import { extractContextGapWarnings, inspectBodyFactAudit, type automatedReviewIssue } from './agent/knowledge-send-gate';
import { evaluateOutreachDraftQuality } from './agent/outreach-quality';
import type { FactAuditFailureCategory, FactAuditStage } from './agent/knowledge-types';
import { splitSignatureText } from './letter-signature';
import type { resolveProjectSalesProfile } from './project-profile';

const FACT_AUDIT_FAILURE_CATEGORY_LABELS: Record<FactAuditFailureCategory, string> = {
  model_call_failed: '模型调用失败',
  output_parse_failed: '输出格式解析失败',
  quote_mismatch: '引用偏移未匹配',
  unsupported_claims: '正文主张缺少依据',
  verifier_disabled: '核验服务未启用',
  evidence_unavailable: '知识依据不可用',
};

const FACT_AUDIT_STAGE_LABELS: Record<FactAuditStage, string> = {
  precheck: '前置检查',
  round0_check: '首轮逐项核验',
  round0_rewrite: '无依据主张重写',
  round1_check: '重写后二轮核验',
  sentence_check: '句级拆分核验',
};

export function inferDraftAuditFailure(review?: {
  status?: string;
  issues?: { code?: string; message?: string }[];
  factAudit?: {
    mode?: string;
    checks?: { status?: string; reason?: string }[];
    failureCategory?: FactAuditFailureCategory;
    failureCode?: string;
    failureStage?: FactAuditStage;
    failureDetail?: string;
  };
} | null): {
  failureCategory?: FactAuditFailureCategory;
  failureCategoryLabel?: string;
  failureCode?: string;
  failureStage?: FactAuditStage;
  failureStageLabel?: string;
  failureDetail?: string;
} {
  if (!review) return {};
  const fa = review.factAudit;
  if (fa?.failureCategory) {
    return {
      failureCategory: fa.failureCategory,
      failureCategoryLabel: FACT_AUDIT_FAILURE_CATEGORY_LABELS[fa.failureCategory],
      ...(fa.failureCode ? { failureCode: fa.failureCode } : {}),
      ...(fa.failureStage ? { failureStage: fa.failureStage, failureStageLabel: FACT_AUDIT_STAGE_LABELS[fa.failureStage] } : {}),
      ...(fa.failureDetail ? { failureDetail: fa.failureDetail } : {}),
    };
  }
  const issues = review.issues ?? [];
  const checks = fa?.checks ?? [];
  const failedChecks = checks.filter((c) => c.status !== 'supported' && c.status !== 'non_claim');
  const semanticMsg = issues.find((i) => i.code === 'semantic_unverified')?.message ?? '';
  if (['retrieval_failed', 'index_stale', 'index_not_ready', 'conflict'].includes(String(review.status ?? ''))) {
    return {
      failureCategory: 'evidence_unavailable',
      failureCategoryLabel: FACT_AUDIT_FAILURE_CATEGORY_LABELS.evidence_unavailable,
      failureCode: String(review.status).toUpperCase(),
      failureDetail: semanticMsg || '知识依据状态异常',
    };
  }
  if (failedChecks.length > 0 && failedChecks.every((c) => /引用里没有能对上|引用片段未能全部精确匹配/.test(String(c.reason ?? '')))) {
    return {
      failureCategory: 'quote_mismatch',
      failureCategoryLabel: FACT_AUDIT_FAILURE_CATEGORY_LABELS.quote_mismatch,
      failureCode: 'QUOTE_OFFSET_MISMATCH',
      failureDetail: `${failedChecks.length} 处核验引用片段未能精确匹配本次授权证据`,
    };
  }
  if (/语义核验服务未启用/.test(semanticMsg)) {
    return {
      failureCategory: 'verifier_disabled',
      failureCategoryLabel: FACT_AUDIT_FAILURE_CATEGORY_LABELS.verifier_disabled,
      failureCode: 'VERIFIER_DISABLED',
      failureDetail: semanticMsg,
    };
  }
  if (/JSON|格式|schema|输入.*上限/i.test(semanticMsg)) {
    return {
      failureCategory: 'output_parse_failed',
      failureCategoryLabel: FACT_AUDIT_FAILURE_CATEGORY_LABELS.output_parse_failed,
      failureDetail: semanticMsg,
    };
  }
  if (/经一次重写仍有无法支持的主张/.test(semanticMsg) || failedChecks.some((c) => c.status === 'unsupported' || c.status === 'contradicted')) {
    return {
      failureCategory: 'unsupported_claims',
      failureCategoryLabel: FACT_AUDIT_FAILURE_CATEGORY_LABELS.unsupported_claims,
      failureCode: 'UNSUPPORTED_AFTER_REWRITE',
      failureDetail: semanticMsg || '正文存在缺少依据或与证据冲突的主张',
    };
  }
  if (/暂时失败|超时|熔断|502|503|504/.test(semanticMsg) || fa?.mode === 'unavailable') {
    return {
      failureCategory: 'model_call_failed',
      failureCategoryLabel: FACT_AUDIT_FAILURE_CATEGORY_LABELS.model_call_failed,
      failureDetail: semanticMsg || '历史草稿未记录具体失败分层，需重新核验后定位',
    };
  }
  return {};
}

export function inspectOutreachDraftAudit(letter?: {
  status?: string;
  needsReview?: boolean;
  review?: { decision?: string } | null;
  knowledgeReview?: {
    status?: string;
    completeness?: string;
    issues?: { code?: string; message?: string }[];
    questions?: { status?: string }[];
    factAudit?: {
      mode?: string;
      checks?: { status?: string }[];
    };
  } | null;
} | null): { needsReverify: boolean; reason?: string; contextWarnings: { code: string; message: string }[] } {
  const contextWarnings = extractContextGapWarnings(letter?.knowledgeReview as Parameters<typeof extractContextGapWarnings>[0]);
  if (!letter || letter.status !== 'draft') return { needsReverify: false, contextWarnings };
  // Single source of truth shared with automated send gate: judges ONLY the facts/claims written in the body.
  const audit = inspectBodyFactAudit(
    letter.knowledgeReview as Parameters<typeof inspectBodyFactAudit>[0],
    {
      needsReview: letter.needsReview,
      approved: letter.review?.decision === 'approved',
    },
  );
  return {
    needsReverify: !audit.passed,
    ...(audit.reason ? { reason: audit.reason } : {}),
    contextWarnings: audit.contextWarnings,
  };
}

export function isVerificationBlockedReason(reason?: string | null): boolean {
  if (!reason) return false;
  if (/已回复|退订|退信|拒绝|已删除|归属已变化|不在可开发状态/.test(reason)) return false;
  return /核验|核对|依据审核|依据已变化|模拟校验|缺少依据|缺少对应依据|与公司资料不一致|需要修改|需要人工确认|尚未确认依据|内容需要确认|partial|unverif/i.test(reason);
}

export type OutreachSendGateCode =
  | 'missing_supplier_evidence'
  | 'offer_unauthorized'
  | 'offer_condition_unmet'
  | 'paragraph_too_long'
  | 'word_count'
  | 'cta_count'
  | 'body_changed'
  | 'stale_knowledge'
  | 'other_send_gate';

export interface OutreachSendGateDetail {
  code: OutreachSendGateCode;
  label: string;
  detail: string;
  guidance: string;
  wordCount?: number;
  paragraphCount?: number;
  maxParagraphWords?: number;
  canStripOffer?: boolean;
  canSplitParagraphs?: boolean;
  canRecheck?: boolean;
}

export interface OutreachDraftAuditDetail {
  completeness?: string;
  factAuditMode?: string;
  failureCategory?: string;
  failureCategoryLabel?: string;
  failureCode?: string;
  failureStage?: string;
  failureStageLabel?: string;
  failureDetail?: string;
  summary: string;
  checksTotal: number;
  checksFailed: number;
  failedChecks: { id: string; status: string; excerpt: string; reason: string }[];
  rebuiltAndFailedAgain?: boolean;
  previousError?: string;
}

export function classifySendGateDetail(
  issueMessage: string,
  letter?: { contentText?: string; subject?: string; outreachStep?: number; knowledgeReview?: unknown } | null,
  signature?: ReturnType<typeof resolveProjectSalesProfile>['signature'],
  approvedOffers?: Parameters<typeof automatedReviewIssue>[2] extends infer O
    ? O extends { approvedOffers?: infer A } ? A : undefined
    : undefined,
): OutreachSendGateDetail {
  const rawBody = String(letter?.contentText ?? '');
  const cleanBody = signature && rawBody ? splitSignatureText(rawBody, signature).body : rawBody;
  const quality = cleanBody
    ? evaluateOutreachDraftQuality({
      bodyText: cleanBody,
      subject: letter?.subject,
      step: letter?.outreachStep ?? 1,
      approvedOffers,
      review: letter?.knowledgeReview as Parameters<typeof evaluateOutreachDraftQuality>[0]['review'],
    })
    : undefined;

  if (/首封缺少已发布的我方能力依据/.test(issueMessage)) {
    return {
      code: 'missing_supplier_evidence',
      label: '首封缺少公司能力介绍',
      detail: '首封开发信至少需要包含 1 句已确认的公司产能、认证或产品优势介绍',
      guidance: '请点「重新生成」，系统会自动带入公司标准卖点；如项目尚未录入，请先补充公司介绍资料。',
      canRecheck: true,
    };
  }
  if (/寄样\/色卡|免费承诺|运费\/快递|未授权|授权条件不满足|未获授权|已关闭/.test(issueMessage)) {
    const conditionUnmet = /条件不满足|requiresEvidence|缺少依据/.test(issueMessage);
    const mentionsFree = /免费|包邮|运费|快递/.test(issueMessage);
    return {
      code: conditionUnmet ? 'offer_condition_unmet' : 'offer_unauthorized',
      label: mentionsFree
        ? '这封信提到了免费或运费承诺'
        : conditionUnmet
          ? '寄样/色卡提议缺少项目依据'
          : '这封信提到了寄样或未开放的优惠提议',
      detail: mentionsFree
        ? '这封信提到了免费/包邮/运费承诺，请删掉这项提议后再检查'
        : '这封信提到了寄样/色卡提议，请删掉这项提议或确认项目授权后再检查',
      guidance: '可直接点「删除提议后再检查」移除相关句子，或点「查看并修改」手动调整。',
      canStripOffer: true,
      canRecheck: true,
    };
  }
  if (/存在过长段落/.test(issueMessage)) {
    return {
      code: 'paragraph_too_long',
      label: quality
        ? `单个段落偏长（单段 ${quality.maxParagraphWords} 词，共 ${quality.paragraphCount} 段）`
        : '单个段落偏长',
      detail: '单段文字过长不利于客户手机阅读，建议拆分为 2–3 个短段',
      guidance: '可直接点「拆段后再检查」，系统会按句拆分且不改动任何内容。',
      wordCount: quality?.wordCount,
      paragraphCount: quality?.paragraphCount,
      maxParagraphWords: quality?.maxParagraphWords,
      canSplitParagraphs: true,
      canRecheck: true,
    };
  }
  if (/字数超界|正文过短|正文过长/.test(issueMessage)) {
    return {
      code: 'word_count',
      label: quality ? `正文字数超界（${quality.wordCount} 词）` : '正文字数超界',
      detail: issueMessage,
      guidance: '请精简或补充正文至对应步骤建议词数后点「重检」，或点「重新生成」。',
      wordCount: quality?.wordCount,
      paragraphCount: quality?.paragraphCount,
      canRecheck: true,
    };
  }
  if (/回复问题|CTA|提问负担/.test(issueMessage)) {
    return {
      code: 'cta_count',
      label: '回复提问不符合规则',
      detail: issueMessage,
      guidance: '第 1、2 封应保留 1 个轻量明确的回复问题；请调整后点「重检」或「重新生成」。',
      canRecheck: true,
    };
  }
  if (/bodyHash|正文核验指纹|发生变化/.test(issueMessage)) {
    return {
      code: 'body_changed',
      label: '正文在核对后发生修改',
      detail: issueMessage,
      guidance: '草稿修改后与原核对内容不一致，请点「重新生成」或在草稿页重新核对。',
      canRecheck: true,
    };
  }
  if (/依据已更新|过期|新鲜度/.test(issueMessage)) {
    return {
      code: 'stale_knowledge',
      label: '引用的知识依据已更新',
      detail: issueMessage,
      guidance: '草稿引用的知识条目在生成后有更新，请点「重新生成」按最新资料重新核对。',
      canRecheck: true,
    };
  }
  return {
    code: 'other_send_gate',
    label: '发送前待调整',
    detail: issueMessage,
    guidance: '请对照提示处理后点击「重检」或「重新生成」。',
    canRecheck: true,
  };
}

export function buildDraftAuditDetail(
  letter: {
    updatedAt?: Date | string;
    knowledgeReview?: {
      status?: string;
      completeness?: string;
      issues?: { code?: string; message?: string }[];
      factAudit?: {
        mode?: string;
        checks?: { id?: string; text?: string; status?: string; reason?: string }[];
        failureCategory?: FactAuditFailureCategory;
        failureCode?: string;
        failureStage?: FactAuditStage;
        failureDetail?: string;
      };
    } | null;
  } | null | undefined,
  auditReason: string | undefined,
  errorHistory: { at: Date | string; message: string; resolvedReason?: string }[],
  enrollmentLastError?: string,
): OutreachDraftAuditDetail | undefined {
  if (!letter) return undefined;
  const review = letter.knowledgeReview;
  const checks = review?.factAudit?.checks ?? [];
  const rawFailed = checks.filter((c) => c.status !== 'supported' && c.status !== 'non_claim');
  const failedChecks = rawFailed.slice(0, 5).map((c, idx) => ({
    id: String(c.id ?? `s${idx}`),
    status: String(c.status ?? 'unverifiable'),
    excerpt: String(c.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 120),
    reason: String(c.reason || '未提供原因'),
  }));
  const failureInfo = inferDraftAuditFailure(review ?? undefined);
  const completeness = review?.completeness;
  const factAuditMode = review?.factAudit?.mode;

  let summary = '';
  if (failedChecks.length > 0) {
    const first = failedChecks[0]!;
    const statusText = first.status === 'contradicted'
      ? '与公司资料不一致'
      : first.status === 'unsupported'
        ? '缺少对应依据'
        : '需要人工确认';
    summary = `有 ${rawFailed.length} 处内容需要修改（${statusText}：“${first.excerpt}”${first.reason ? ` — ${first.reason}` : ''}）`;
  } else if (failureInfo.failureDetail) {
    summary = failureInfo.failureDetail;
  } else if (completeness === 'partial') {
    summary = '这封邮件有部分内容尚未确认依据，请检查后修改或重新生成';
  } else {
    summary = auditReason || '这封邮件有内容需要确认，请检查后再发送';
  }

  const priorMessages = errorHistory.map((item) => item.message).filter(Boolean);
  const previousDiffers = Boolean(
    (priorMessages.length > 0 && priorMessages[priorMessages.length - 1] !== summary)
    || (enrollmentLastError && enrollmentLastError !== summary && enrollmentLastError !== auditReason),
  );
  const rebuiltAndFailedAgain = errorHistory.length > 0 || previousDiffers;

  return {
    ...(completeness ? { completeness } : {}),
    ...(factAuditMode ? { factAuditMode } : {}),
    ...failureInfo,
    summary,
    checksTotal: checks.length,
    checksFailed: rawFailed.length,
    failedChecks,
    ...(rebuiltAndFailedAgain ? {
      rebuiltAndFailedAgain: true,
      ...(priorMessages.length > 0 ? { previousError: priorMessages[priorMessages.length - 1] } : {}),
    } : {}),
  };
}
