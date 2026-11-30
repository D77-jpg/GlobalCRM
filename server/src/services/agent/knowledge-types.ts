export const KNOWLEDGE_CATEGORIES = ['company','product','trade','compliance','sales_rules','faq','reference'] as const;
export type KnowledgeCategory = typeof KNOWLEDGE_CATEGORIES[number];
export const POLICY_TOPICS = ['moq','lead_time','sample','price','shipping','payment','certification','trade_terms','capacity','other'] as const;
export type PolicyTopic = typeof POLICY_TOPICS[number];
import type {FactScope,FactContext,ConditionalEvidence} from './conditional-facts';
import type {OutreachPlaybookContext} from '../project-profile';
export interface CustomerWebsiteSnapshot {sourceId:string;url:string;text:string;sha256:string;collectedAt:string}
export interface CustomerFactProfile {name:string;company:string;country:string;industry:string;interestedProducts:string}
export interface KnowledgeTerm {
  publicationIndex?:number;scope?:FactScope;
  topic: PolicyTopic; value: string; conditions: string; unit?: string; currency?: string;
  min?: number; max?: number; mode: 'reference'|'confirmed'|'needs_confirmation';
}
export interface KnowledgeSource {
  /** Server-created binding for an explanation of one approved saved quote. */
  quotationBinding?: { etag: string };
  index?:{scores?:Record<string,number>;selection:'explicit'|'semantic';generation:string;model:string;modelName:string;revision:string;dimension:number;manifest:string;chunks:{id:string;contentHash:string;location:Record<string,unknown>;sourceRefs:Record<string,unknown>[]}[]};
  publication?:{contentHash:string;location:Record<string,unknown>;sourceRefs:Record<string,unknown>[]};
  sourceId: string; knowledgeId?: string; quotationId?: string; agreementId?:string; policyId?:string; customerId?:string; version: number; title: string;
  category: KnowledgeCategory; kind: 'knowledge'|'quotation'|'agreement'|'policy'; content: string; source: string;
  accessScope?: 'admins' | 'project';
  applicability: string; products: string[]; validFrom: string; validUntil?: string; terms: KnowledgeTerm[];
}
export interface KnowledgeIssue { code: string; message: string; sourceIds?: string[]; topic?: PolicyTopic }
export interface KnowledgeBundle {
  factContext?:FactContext;facts?:ConditionalEvidence[];
  retrieval?:{engine:'keyword'|'local_semantic';generation?:string;identity?:string;trace?:Record<string,unknown>};
  projectId: string; status: 'index_not_ready'|'index_stale'|'ready'|'no_match'|'retrieval_failed'|'expired'|'conflict';
  sources: KnowledgeSource[]; issues: KnowledgeIssue[]; topics: PolicyTopic[];
}
export type FactAuditFailureCategory =
  | 'model_call_failed'
  | 'output_parse_failed'
  | 'quote_mismatch'
  | 'unsupported_claims'
  | 'verifier_disabled'
  | 'evidence_unavailable';
export type FactAuditStage =
  | 'precheck'
  | 'round0_check'
  | 'round0_rewrite'
  | 'round1_check'
  | 'sentence_check';
export interface KnowledgeReview {
  factAudit?:{
    contract:'s4.1';
    mode:'semantic'|'deterministic'|'unavailable';
    attempts:number;
    checks:ClaimCheck[];
    facts:ConditionalEvidence[];
    failureCategory?:FactAuditFailureCategory;
    failureCode?:string;
    failureStage?:FactAuditStage;
    failureDetail?:string;
    fastPath?:boolean;
    fallbackApplied?:boolean;
    fallbackNote?:string;
    tierSummary?:{red:number;yellow:number;green:number;proofBlocksUsed:string[]};
  };
  version: 1; projectId: string; taskType: string; generatedAt: string;
  status: KnowledgeBundle['status']; completeness: 'complete'|'partial';
  sources: KnowledgeSource[]; claims: {text:string;sourceIds:string[];topic?:PolicyTopic}[];
  questions: {question:string;topic?:PolicyTopic;status:'answered'|'unanswered';sourceIds:string[]}[];
  issues: KnowledgeIssue[]; context: {
    writingVersion?:string;
    experimentId?:string;
    experimentArm?:'control'|'treatment';
    brandRevision?:number;
    customerTier?:'rich'|'sparse'|'generic_email'|'brand_role'|'procurement_role';
    customerWebsites?:CustomerWebsiteSnapshot[];
    customerProfile?:CustomerFactProfile;
    factContext?:FactContext;
    customerId?:string;
    mailId?:string;
    direction?:'inbound'|'outbound';
    request?:string;
    playbook?:OutreachPlaybookContext;
    outreachMemory?:{
      usedProofIds?:string[];
      usedProofTexts?:string[];
      usedCtas?:string[];
      usedDeliverables?:string[];
    };
    qualityReport?:{
      wordCount:number;
      paragraphCount:number;
      maxParagraphWords:number;
      avgSentenceWords:number;
      fleschKincaidGrade:number;
      questionCount:number;
      score:number;
      issues:{code:string;severity:'block'|'warn';message:string}[];
    };
  };
  bodyHash: string;
  /** Set only by a human approve action on the existing draft review page. */
  manualApprovedAt?: string;
  manualApprovedBy?: string;
}
export interface ClaimCheck {id:string;text:string;status:'supported'|'unsupported'|'contradicted'|'unverifiable'|'non_claim';sourceIds:string[];reason:string;quotes?:{sourceId:string;quote:string;start:number;end:number}[];/** 原段落序号：核验按句子做，重建时据此把同段句子合回一段 */block?:number}
export interface KnowledgeFreshness { checkedAt: string; changed: {sourceId:string;title:string;reason:string}[]; failed?:boolean }

// One retrieved source points at one published entry; its provenance carries a
// ref per parser chunk (tens for a 10,000-character entry). The citation panel
// links to the document and a handful of chunk excerpts, so keep a bounded,
// de-duplicated slice. The unbounded list made an ordinary bundle 400 KB and
// tripped the 160 KB workflow step budget before any draft could be written.
export const MAX_PROVENANCE_REFS = 4;
export function boundedRefs(refs: Record<string, unknown>[] | undefined): Record<string, unknown>[] {
  const seen = new Set<string>(), kept: Record<string, unknown>[] = [];
  for (const ref of refs ?? []) {
    const key = [ref.documentId, ref.parsingRevisionId, ref.chunkId].some(value => value !== undefined)
      ? [ref.documentId, ref.parsingRevisionId, ref.chunkId].map(value => String(value ?? '')).join(':') : JSON.stringify(ref);
    if (seen.has(key)) continue;
    seen.add(key); kept.push(ref);
    if (kept.length >= MAX_PROVENANCE_REFS) break;
  }
  return kept;
}

// One source without ranking/provenance diagnostics. The model cites sourceId;
// the review panel keeps the full snapshot on the bundle.
export function knowledgeSourceForModel(source:KnowledgeSource){const {index:_index,publication:_publication,...rest}=source;return rest;}

// Administrator diagnostics are not facts for generation. Preserve the full selected
// publication/snapshot, but never send rejected candidate excerpts or ranking traces.
export function knowledgeForModel(bundle:KnowledgeBundle):KnowledgeBundle {
 const retrieval=bundle.retrieval;
 // Ranking diagnostics (per-chunk locations and provenance refs) stay internal:
 // they can be megabytes for long collected documents and are not facts.
 const sources=bundle.sources.map(({index:_diagnostics,publication:_provenance,...source})=>source);
 return {...bundle,sources,retrieval:retrieval?{engine:retrieval.engine,generation:retrieval.generation,identity:retrieval.identity}:undefined};
}

// The model only needs source text, but human review and the final verifier need
// exact chunk locations to open the original page/row. Keep locations and compact
// provenance, drop ranking traces and any other internal diagnostics.
export function knowledgeForAudit(bundle:KnowledgeBundle):KnowledgeBundle {
 const sources=bundle.sources.map(source=>({
  ...source,
  index:source.index?{...source.index,chunks:(source.index.chunks??[]).map(chunk=>({...chunk,sourceRefs:boundedRefs(chunk.sourceRefs)}))}:undefined,
  publication:source.publication?{...source.publication,sourceRefs:boundedRefs(source.publication.sourceRefs??[])}:undefined,
 }));
 return {...bundle,sources,retrieval:bundle.retrieval?{engine:bundle.retrieval.engine,generation:bundle.retrieval.generation,identity:bundle.retrieval.identity}:undefined};
}

// A chat turn can retrieve once up front and again through a read-only tool. The final
// verifier must see both sets of authorized evidence, otherwise a tool-only follow-up
// (or a follow-up that adds a second source) is checked against stale/empty evidence.
// Keep the source with the richest provenance/terms, and preserve the first request's
// fact context so a tool query cannot silently broaden the applicable conditions.
export function mergeKnowledgeBundles(bundles:(KnowledgeBundle|undefined)[]):KnowledgeBundle|undefined {
 const present=bundles.filter((bundle):bundle is KnowledgeBundle=>Boolean(bundle));
 if(!present.length)return undefined;
 const sources=new Map<string,KnowledgeSource>();
 for(const bundle of present)for(const source of bundle.sources){
  const existing=sources.get(source.sourceId);
  if(!existing){sources.set(source.sourceId,source);continue;}
  const score=(value:KnowledgeSource)=>(value.terms?.length??0)+(value.index?1:0)+(value.publication?1:0);
  if(score(source)>score(existing))sources.set(source.sourceId,source);
 }
 const issues=new Map<string,KnowledgeIssue>();
 for(const bundle of present)for(const issue of bundle.issues)issues.set(JSON.stringify([issue.code,issue.message,issue.sourceIds??[],issue.topic??'']),issue);
 const facts=new Map<string,ConditionalEvidence>();
 for(const bundle of present)for(const fact of bundle.facts??[])facts.set(fact.id,fact);
 const status:KnowledgeBundle['status']=present.some(bundle=>bundle.status==='conflict')?'conflict'
  :present.some(bundle=>bundle.status==='ready')?'ready'
  :present.some(bundle=>bundle.status==='no_match')?'no_match'
  :present[0].status;
 const base=present[0];
 return {...base,status,sources:[...sources.values()],topics:[...new Set(present.flatMap(bundle=>bundle.topics))],
  issues:[...issues.values()],facts:[...facts.values()],
  factContext:present.find(bundle=>bundle.factContext)?.factContext??base.factContext};
}
