# GlobalCRM 已批准 UI 两批落地与真实 DeepSeek 实测交付证据（2026-12-01 / 02）

> 分支：`feat/globalsite-answer-query-scope` · 最新应用提交：`8957609714b98d46d585ee19bbde5d9741c15208`
> 隔离预演镜像：`globalcrm-rehearsal-server:ux-approved5`（`sha256:7a64b78bf0cb654dfc3368d2c9bcf13e16e5b8c5098ff406202ba7c9aa638a9f`）
> 隔离体验地址：`http://crm-preview.localhost:18138/`（仅最小 3 容器：`globalcrm-sales-work-mongo-1`、`globalcrm-unified-preview`、官方 `worker/5100` 健康检查的 `globalcrm-unified-worker`）
> 生产状态：**生产 4 容器（`globalcrm-web-1/server-1/worker-1/mongo-1`）完全未动，持续 `running/healthy`，0 重启。**

---

## 1. 目标范围与用户授权记录

本轮在用户明确发出「恢复开发」→「/goal 按推荐落地第一批 4 项 UI 与文案」→「放开隔离开发测试环境 DeepSeek 每日额度」→「按推荐排版落地第二批 3 项 UI」后依次完成：

1. **后端 AI 业务表达与防内部协议泄漏**（`2ddce93`）
   - `server/src/services/agent/business-record-presentation.ts`：补齐报价（状态、审批状态、运输方式、明细核价状态）、客户（阶段、优先级）与 RFQ 的中英业务词翻译，且不膨胀 `crm-query:*` 提示体积。
   - `server/src/services/agent/business-answer-plan.ts`：强化业务简洁措辞要求，并对 `crm-record:`、`crm-context:`、`crm-query:`、`crm-operation:`、`returned_query_metadata` 实施确定性拦截，命中即触发既有单次受控修复。
2. **第一批已批准 4 项界面/文案改动 + 3 个顺带纯缺陷修复**（`ac8fd9b`、`bade954`、`9fe643c`）
   - **客户页「下一步最佳行动建议」（方案 B）**：`web/src/components/customers/customer-action-hint.tsx` 真实读取 `GET /workbench/rfqs?customerId=...`，内联展示最新采购需求产品/数量档/状态及「打开这份采购需求」直达入口，支持加载/失败重试/已保存/空状态 4 种反馈。
   - **柯基桌宠弹窗自动让位（方案 1）**：`web/src/components/agent/agent-companion.tsx` 与 `agent-companion.css` 监听 CRM `Dialog`/`AlertDialog` 打开态，自动靠右收缩为贴边胶囊（不卸载早会组件、不重复拉数），弹窗关闭后平滑恢复。
   - **报价工作台「全部报价与审批」（方案 1）**：`web/src/pages/quotations.tsx` 移除原 50 条硬截断，接入服务端 `search`、`status`、`approvalStatus` 筛选、重置按钮与 `<DataPagination>` 分页，页签展示真实总数。
   - **发信弹窗误文案修复**：`web/src/components/letters/send-letter-dialog.tsx` 对普通已核准报价草稿改为 `t('inbox.quotationRecipient')`，不再误显「收件人取自原官网询盘。」。
   - **顺带修复 3 个真实隐蔽 Bug**：`/channels` 补齐 `usePageTitle(t('inbox.channels'))`；修复客户页深链打开 RFQ 后手动切换至「全部报价与审批」被异步刷新抢回 RFQ 页签的竞态（`bade954`）；修复工作区直接访问 `/inbox` 时外层浏览器地址栏未同步规范化为 `/mail` 的纯路由缺陷（`9fe643c`）。
3. **第二批已批准 3 项推荐 UI 落地**（`832d95d`、`8957609`）
   - **跨客户相似历史成交卡片（方案 A）**：`web/src/components/workbench/inbound-similar-deals.tsx` 挂载于 `InboundSpecifications` 规格弹窗下方，与原「同客户历史」严格隔离，按需调用 `POST /inbox/specifications/:kind/:id/similar-deals`，诚实区分 `partial`（80 行上限部分覆盖）、`ready`、`unavailable` 与空结果，附带内部核价免责声明及工作页签跳转报价。
   - **客户长期偏好与冲突复核（方案 A）**：`web/src/components/customers/customer-memory-review.tsx` 挂载于客户详情页右侧栏（默认「智能参谋」与「打样与未决台账」侧栏均不重复渲染），展示已核准长期偏好、默认关闭的个人自动整理开关（`GET/PUT /agent/customer-memory-automation`）、以及按字段分组的冲突单选复核卡（`GET /agent/customer-memory-jobs` 与 `POST .../proposals`，绝不自动覆盖，提交后进入主管审核）。
   - **AI 引用链接接入顶部工作页签（方案 1）**：`web/src/components/agent/agent-message-content.tsx` 与 `agent-panel.tsx` 对通过 `businessPath()` 白名单校验的站内业务链接，左键单击直接打开/复用 CRM 顶部业务工作页签，`Ctrl`/`Cmd`/中键保留原生新开浏览器标签页，外链与受限路由继续隔离。

---

## 2. 自动化门禁与回归结果

| 门禁 / 套件 | 结果 | 关键指标 / 本地回执 |
| --- | --- | --- |
| 根 `npm run typecheck` | PASS | 0 错误（server + web） |
| 根 `npm run lint` | PASS | 0 错误（维持 11 条既有历史警告，0 新增） |
| 根 `npm run build` | PASS | `server` + `web` 全量构建通过 |
| OpenAPI 契约冻结校验 `scripts/check-integration-contract.cjs` | PASS | 原冻结 SHA 不变，121 引用，45 拒绝回归 |
| 后端核心门禁（`business-ai` 192 / `integration` 83 / `security` 22 / `health` 5） | PASS | 302 项不同检查全过（0 fail, 0 skip），`tmp/upgrade-rehearsal/ai-presentation-gates.json` |
| 后端 16 组全量非模型回归（含 `deal-briefing`/`reply-strategies`/`similar-deals`/`controlled-chat`/`controlled-sales`/`memory-automation`/`workbench`/`quotation-concurrency`/`rfq-concurrency`/`mail`/`credentials-ui`/`inquiries-ui`/`webhooks-ui`/`oauth`/`oauth-ui`/`observability`） | PASS | 16/16 全部通过（含修完 `/inbox` 路由后的 `test:inquiries-ui` 6.7–8.2s 一次过） |
| 前端单测 `node --test web/tests/*.test.cjs` | PASS | **66/66 全部通过**（含中英字典键严格一致校验与站内引用白名单测试） |

---

## 3. 真实 DeepSeek 模型实测结果（仅隔离环境放开开发配额，生产未改）

经用户明确批准，仅在隔离预演容器（`globalcrm-unified-preview`、`globalcrm-unified-worker`）通过既有环境变量设置 `AI_DAILY_RUN_LIMIT=500`、`AI_DAILY_TOKEN_LIMIT=2000000`（原库用量桶未清零、未删记录、生产环境未变动），实测结果如下：

1. **已封存语义边界续测**（`tmp/upgrade-rehearsal/answer-scope-official-continuation.json`，未覆盖原 `answer-scope-official-seal.json` 与原等待回执 `answer-scope-official.json`，SHA-256 逐字核对通过）：
   - **6/6 全部通过**（`s0`–`s5`，2,088 ms，2,828 tokens，预留归零，生产未动）。
2. **业务问答质量、报价 AI 上下文、可控对话目录**（`tmp/upgrade-rehearsal/live-deepseek-closures.json`）：
   - 业务问答（客户阶段+优先级+RFQ）：`201` / `5,265ms` / `298` 字，无协议泄漏、无原始枚举、无 `null` 字面量，含正确 RFQ 单号 -> **PASS**。
   - 报价 AI 上下文（`QT-20261201-004`）：`201` / `3,373ms`，含单号与币种，零泄漏 -> **PASS**。
   - 可控自然语言目录查询：`201` / `3,877ms` / `289` 字，零泄漏 -> **PASS**。
   - 真实发信增量 `0`（`sentLetters: 1 -> 1`），预留归零 `0`。
3. **跨客户相似历史成交与客户记忆抽取**（`tmp/upgrade-rehearsal/live-deepseek-inbound-suites-v2.json`，项目 `6b0d5f49a58bc61e00542f48`）：
   - **相似历史成交**：`200` / `4,990ms`，在 **10,002 份** 历史报价中精准命中 `SIMILAR-LIVE-B1`、排除 `SIMILAR-DISTRACTOR-B1`，并诚实返回 `status: "partial"`、`examinedItems: 80`、`limited: true` -> **PASS**。
   - **客户记忆抽取**：`200` / `5,893ms`，返回有效 `sources[0].fingerprint`，`scope: { memoriesWritten: 0, approvalsCreated: 0 }`（绝不未经审批自动写入）-> **PASS**。
4. **三套业务回复策略真 DeepSeek 实测（诚实记录现象）**：
   - 在 `6b0d5f49a58bc61e00542f5b` 上耗时 `28.59s`，DeepSeek 生成了 3 方案并通过三对业务差异独立审查，但在逐句事实核验处安全拦下并返回 `status: "unavailable"` / `errorCode: "REPLY_FACTS_NOT_VERIFIED"`。
   - 根因核查：当前隔离预览库 `cdlm_memory_preview_1796063726354` 中 `knowledgedocuments = 0`、`agentknowledges = 0`（未导入已批准知识卡），系统按零幻觉护栏拒绝放行无知识卡支撑的商业承诺，属于预期安全拦截；后续在含真实已批准知识卡的三品牌盲测环境中仍需完成真实三策略生成与选定签字。
5. **真 Chromium 浏览器下柯基实答 DeepSeek**：
   - 在 `ux-approved5` 报价页打开柯基发送真实业务问题，返回 `237` 字干净中文业务答复，无协议泄漏、无原始枚举、零发信、页面 `0` 报错 -> **PASS**。

---

## 4. 真 Chromium 浏览器（1280×720 桌面 + 390×844 手机）验收

本地回执：`tmp/upgrade-rehearsal/ux-approved4-browser-verify.json` 与 `tmp/upgrade-rehearsal/ux-approved5-similar-deals-browser.json`（均 `status: "passed"`，`pageErrors: []`，`sentBefore === sentAfter === 1`）：

- `/inbox` 自动规范跳转 `/mail`，`/channels` 标签页标题正确显示「WhatsApp 与平台 · GlobalCRM」；
- 客户详情页「下一步最佳行动建议」准确展示已保存 RFQ（`RFQ-20261201-001`）并可一键跳进 RFQ 工作台；
- 客户详情页右侧栏直接呈现「客户长期偏好与冲突复核」卡片，个人自动整理复选框默认关闭；
- 1280×720 下打开发信弹窗，柯基自动收成贴右胶囊，`elementFromPoint` 命中测试证实右下角「发送开发信」按钮完全无遮挡，关弹窗后自动恢复；
- 报价工作台「全部报价与审批」展示真实总数，搜索/状态/审批筛选/重置与分页全部正常；
- `/mail?id=6b0d3d87ca20c9747d3290f6&direction=inbound` 打开「来信规格」弹窗，下方独立折叠区呈现「跨客户相似成交参考（内部核价用）」，点击查询成功展示免责横幅与结果；
- 390×844 手机视口下客户详情页与报价工作台横向溢出均为 `0 px`。

---

## 5. 切换回退、库备份恢复与本地代码备份

- **离线构建与新→旧→新零差异切换**（`tmp/upgrade-rehearsal/ux-approved5-candidate-switch.json`）：`ux-approved5`（`8957609`）与 `ux-approved4` 双向切换，Worker 正常排空退出 0，**数据库/索引差异 0、附件差异 0**，3 容器均 `healthy`。
- **隔离库备份恢复演练**（`tmp/upgrade-rehearsal/ux-approved2-restore-receipt.json`）：`119` 集合、`11,096` 文档、`736` 索引 `mongodump -> mongorestore` 全量比对 **0 差异**（演练后已删除临时库与原始 dump 文件，仅留 SHA-256 回执）。
- **4 个早期本地分支核对**：只读对照确认旧分支功能已全部在当前分支中，旧分支保留未删除未误并；`docs/design/` 原样未动；未执行公开 `git push`。

---

## 6. 诚实保留的剩余发布前门槛（不可由自动化测试替代）

**仍沿用原 71 分基线、生产暂缓，绝不拿自动化测试冒充最终业务签字**：

1. **三品牌（博源包装 / 启晨贸易 / 云峰户外）真实知识卡导入与业务员盲测复核、同单签字**（含在真实已批准知识卡下完成三套回复策略生成、编辑与审稿闭环确认）；
2. **真实外部渠道沙箱联调**（真实 SMTP/IMAP/WhatsApp/Webhook/OAuth 沙箱验证；隔离预演保持 `MAIL_TRANSPORT=mock`、`IMAP_ENABLED=false` 防误发）；
3. **最终定稿镜像的 24 小时连续稳态观察与异机灾备恢复演练**（旧 R8 24 小时仅属历史旧镜像，须在最终定稿版重跑）；
4. **生产发布最终人工审批**（目前生产 4 容器完全未动，须由用户最终明确拍板后才允许变更生产）。
