import { ApiError } from '../../utils/ApiError';
import { AgentProviderError } from './provider';

export function agentFailure(error: unknown): { code: string; message: string; retryable: boolean } {
  if(['ERR_MODULE_NOT_FOUND','MODULE_NOT_FOUND'].includes(String((error as {code?:string})?.code)))return {code:'AGENT_RUNTIME_DEPENDENCY',message:'本地服务未正确加载，无法继续检索。请管理员重新启动 CRM 服务后再准备，重复点击不会修复该问题。',retryable:false};
  const marker = error instanceof ApiError ? error.details?.find(item => item.field === 'agent')?.message : undefined;
  const code = error instanceof AgentProviderError ? error.code : marker
    ?? (error instanceof ApiError ? error.code : (error as { name?: string })?.name === 'ZodError' ? 'OPENAI_INVALID_STRUCTURED_OUTPUT' : 'AGENT_RUNTIME_ERROR');
  if(code==='TASK_INPUT_CHANGED')return {code,message:'准备期间资料发生变化，旧结果未继续交付。点击重新准备会重读权限和最新依据，已保存的原稿保留。',retryable:true};
  if(code==='TASK_WORKFLOW_LIMIT')return {code,message:'任务处理次数或累计时限已用完，已保存结果保留，请缩小范围后新建任务。',retryable:false};
  if(code==='AUTOMATION_REVOKED')return {code,message:'事件规则、客户归属或跟进时间已变化，本任务已停止，请核对后重新发起。',retryable:false};
  if(code==='MARKETING_BLOCKED')return {code,message:'客户已退订、拒绝或退信，已阻断营销草稿；其余客户继续处理。',retryable:false};
  if (code === 'TASK_BUDGET_EXCEEDED') return {code,message:'本任务的模型预算已用完。已完成结果保留，请缩小资料范围后新建任务。',retryable:false};
  if (code === 'RATE_LIMITED') return { code, message: '本日 Agent 使用额度已达上限，请稍后或调整额度后继续。', retryable: false };
  if (code === 'BUSINESS_ANSWER_PLAN_INVALID') return { code, message: '资料已经查询，但 AI 没能正确整理回答。本次没有提交业务操作，请缩小问题后重试。', retryable: true };
  if (code === 'QUOTATION_CONTEXT_READ_ONLY') return { code, message: '报价专属邮件准备尚未接通。当前可先核对已保存报价，或在原工作台人工处理。', retryable: false };
  if (code === 'QUOTATION_APPROVAL_REQUIRED') return { code, message: '当前报价尚未核准、已变更或过期。请先在报价页完成核准，再准备说明邮件。', retryable: false };
  if (['NOT_FOUND', 'FORBIDDEN', 'UNAUTHORIZED'].includes(code)) return { code, message: '客户、会话或账号权限已变化，请重新选择有权访问的客户。', retryable: false };
  if (code === 'PAYLOAD_TOO_LARGE') return { code, message: '本次资料超过处理上限，请减少范围后重试。', retryable: false };
  if (/NOT_CONFIGURED/.test(code)) return { code, message: 'AI 模型尚未配置，请先由管理员完成配置。', retryable: false };
  if (/INCOMPLETE|INVALID_STRUCTURED|UNVERIFIED_SOURCES/.test(code)) return { code, message: '模型返回的内容不完整、格式不合规或依据不足，请重试；未执行未确认的业务操作。', retryable: true };
  if (/TIMEOUT|ABORT/.test(code)) return { code, message: '模型请求超时，可以稍后重试；已完成的任务步骤会保留。', retryable: true };
  if (/CIRCUIT_OPEN/.test(code)) return { code, message: '上游 AI 服务连续失败已触发短暂熔断保护（约 30 秒后自动恢复），请稍后重试或切换其他 AI 服务。', retryable: true };
  if (/HTTP_401|HTTP_403/.test(code)) return { code, message: `上游 AI 服务鉴权失败（${code}），请检查模型 API Key 或本地代理账号登录态后重试。`, retryable: true };
  if (/HTTP_429/.test(code)) return { code, message: '上游 AI 服务触发限流（HTTP 429），请稍后重试或切换 AI 服务。', retryable: true };
  if (/HTTP_5\d\d/.test(code)) return { code, message: `上游 AI 服务返回异常（${code}），属于中转或模型侧临时故障，请稍后重试或切换 AI 服务。`, retryable: true };
  if (/UNREACHABLE/.test(code)) return { code, message: '无法连接上游 AI 服务（网络中断或代理异常），请检查网络后重试或切换 AI 服务。', retryable: true };
  if (code === 'CONFLICT') return {code,message:'草稿或业务记录状态已变化，请打开已有结果核对后重新发起任务。',retryable:false};
  if (code === 'VALIDATION_ERROR') return { code, message: '资料或建议未通过业务校验，请核对信息后继续。', retryable: false };
  return { code: code.slice(0, 80), message: 'Agent 暂时无法完成这一步，可以稍后重试；请查看任务中保留的已完成结果。', retryable: true };
}
