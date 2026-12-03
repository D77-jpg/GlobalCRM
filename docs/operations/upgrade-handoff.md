# GlobalCRM 升级会话交接

## 当前状态（`/goal` 工程与实测阶段收口）：两批 7 项已批准 UI 全部落地，`ux-approved5` 真浏览器与真 DeepSeek 实测通过，保留人工/外部发布门槛

北京时间 2026 年 12 月 2 日凌晨，按用户授权完成全部两批已批准 UI（第一批 4 项 + 第二批 3 项）、3 个纯缺陷修复、后端 AI 表达防泄漏改造及隔离环境真 DeepSeek 实测；最新应用提交 `8957609714b98d46d585ee19bbde5d9741c15208`，隔离镜像 `globalcrm-rehearsal-server:ux-approved5`（`sha256:7a64b78bf0cb654dfc3368d2c9bcf13e16e5b8c5098ff406202ba7c9aa638a9f`），体验入口 `http://crm-preview.localhost:18138/`。完整八项证据见 [本批交付与真 DeepSeek 实测证据](ux-approved-and-deepseek-evidence.md)。

- **两批已批准 UI 全部落地（`ac8fd9b`、`bade954`、`9fe643c`、`832d95d`、`8957609`）**：① 客户页「下一步最佳行动建议」读取真实 RFQ（方案 B）；② 1280×720 弹窗打开时柯基自动靠右让位（方案 1）；③ 报价列表移除 50 条截断并接入服务端搜索/状态/审批筛选与 `<DataPagination>`（方案 1）；④ 发信弹窗报价草稿误文案修复；⑤ 跨客户相似历史成交独立折叠卡（方案 A）；⑥ 客户侧栏「长期偏好与冲突复核」卡含默认关闭的个人开关与冲突单选提交主管审核（方案 A）；⑦ AI 回答站内业务引用左键直达顶部工作页签（方案 1）；顺带修掉 `/channels` 标签页标题、RFQ 深链切页签竞态与 `/inbox` 外层地址栏同步 3 个纯缺陷。
- **门禁、真浏览器与演练全过**：根 `typecheck`/`lint`（0 错误，11 旧警告）/`build`、OpenAPI 契约冻结、前端 66/66 单测、后端 302 核心门禁 + 16 组全量非模型回归全部通过；真 Chromium（1280×720 与 390×844 0 溢出）覆盖全部 7 项新 UI 与柯基真 DeepSeek 237 字实答；`ux-approved5` 新→旧→新切换 **0 数据/索引/附件差异**，隔离库 119 集合/11,096 文档/736 索引恢复校验 **0 差异**。
- **真实 DeepSeek 实测（仅隔离容器按用户批准放开开发额度 `AI_DAILY_TOKEN_LIMIT=2000000`，生产未改）**：已封存语义边界续测 **6/6 通过**（2.09s，原 seal SHA-256 一致）；业务问答、报价 AI、可控对话、10,002 份报价下的跨客户相似历史成交（精准命中 `SIMILAR-LIVE-B1` 且诚实标示 80 行上限 `partial`）及客户记忆抽取（零自动写入）全部通过，真发信增量 0。三套回复策略因预览库未导入已批准知识卡（`knowledgedocuments=0`），通过三方案差异审查后在逐句事实核验处安全拦下（`REPLY_FACTS_NOT_VERIFIED`），待含真实知识卡的三品牌盲测环境完成最终签认。
- **安全与备份状态**：生产 4 容器（`globalcrm-web-1/server-1/worker-1/mongo-1`）完全未动、`healthy`、0 重启；隔离仅保留最小 3 容器；4 个早期旧分支只读核对完毕未删未并；`docs/design/` 原样未动；已生成并校验最新本地 Git bundle 备份（不公开 `git push`）。
- **诚实保留的剩余门槛（仍沿用 71 分基线、生产暂缓）**：① 3 品牌导入真实知识卡后的业务员盲测与同单签字（含三策略完整闭环）；② 真实外部渠道沙箱联调（SMTP/IMAP/WhatsApp）；③ 最终定稿版 24 小时连续稳态观察与异机恢复演练；④ 用户最终生产发布审批。

## 历史状态（2026-12-01 晚）：最小隔离环境已起，完成 AI 业务表达整改与 3 项待审界面效果图

北京时间 2026 年 12 月 1 日晚按用户指令恢复开发。生产 4 容器（`globalcrm-web-1/server-1/worker-1/mongo-1`）保持零重启、未改动；仅按最小化原则恢复 `b8aa64f/answer-query-scope1` 对应的 3 个隔离容器（`globalcrm-sales-work-mongo-1`、`globalcrm-unified-preview`、官方 `worker/5100` 健康检查的 `globalcrm-unified-worker`），均 `running/healthy`，其余 42 个历史测试容器维持停止（回执见本机 `tmp/upgrade-rehearsal/minimal-resume-state.json`）。

- **4 个早期本地分支核对闭环**：只读对照源码确认 `feat/globalsite-c5-oauth`、`feat/globalsite-customer-reply-display`、`feat/globalsite-customer-reply-mail`、`feat/globalsite-outreach-quality` 的功能与修复均已完整包含在当前分支中，无功能遗漏（未合并旧分支，也未删除）。
- **真实模型配额实查**：2026-12-01 UTC 当日仍为 75 次 / 494,529 tokens、预留 0、剩余 5,471 tokens（不提额、不清桶、不绕过，待 2026-12-02 00:00 UTC 即北京时间 08:00 跨日恢复后接续已封存的 6 条范围判断及三策略/报价/六类操作正式模型验收）。
- **本批后台代码提交 `2ddce93`**：在 `business-record-presentation.ts` 补齐报价（状态、审批、运输方式、明细核价）与客户（阶段、优先级）的中英业务词展示且不增加查询上下文 token 体积；在 `business-answer-plan.ts` 强化业务措辞简洁性指令，并加入内部协议标识（`crm-record:`/`crm-query:`/`returned_query_metadata`）确定性拦截以触发既有单次受控修复。
- **本批门禁验证**：根 `typecheck`、`lint`（11 旧警告 0 错误）、`build`、7 组测试独立严格类型检查、原集成契约快照校验全部通过；服务端 `business-ai` 192 / `integration` 83 / `security` 22 / `health` 5 共 **302 项不同检查全过（0 失败、0 跳过）**（本机日志 `tmp/upgrade-rehearsal/ai-presentation-gates.json`）。未改任何已认可前端页面或生产；尚未构建含 `2ddce93` 的新隔离镜像，也未冒充正式模型质量已通过。仍沿用原 71 分、生产暂缓。
- **待确认界面效果图**：已生成交互式效果图评审板（含客户页行动建议 A/B、1280×720 柯基桌宠避让 1/2、报价列表超 50 条筛选分页 1/2，外加审稿弹窗“收件人取自原官网询盘”误文案确认），全部使用虚构数据，等用户拍板后再进入前端开发。

交给Antigravity接手时，先读[集中接手说明](antigravity-handoff.md)：已实现与未验事项、用户批准范围、原始依据、证据/备份位置及可直接复制的指令。下方为此前暂停记录与按新到旧的历史批次。

## 当前状态：按用户要求暂停开发，45个开发测试容器已停止

北京时间2026年12月1日18:38:59核对完成。用户要求暂停本轮开发并停止积累的CRM服务，目标状态保持paused。已按后台任务→网页/接口→数据库顺序停止7个明确隔离项目的45个运行容器：8个Worker、30个应用、7个Mongo。项目为globalcrm-sales-work、globalcrm-phase4-final8、globalcrm-phase4-final、globalcrm-model-check、globalcrm-upgrade-candidate、globalcrm-upgrade-dev、globalcrm-upgrade-stage，包含phase4-ui9附加预览。未删除卷、数据库、附件、镜像或代码；部分原--rm临时容器停止后由Docker自动移除，不能直接docker start这些已不存在的容器。

生产globalcrm-web-1/server-1/worker-1/mongo-1共4个容器保持原ID、启动时间和重启次数，最终均running/healthy；GlobalSite及模型等其他项目不在停止范围。原18138体验地址和其他本轮测试地址现已停止，不要继续向用户提供为在线入口。开发目标没有完成、没有恢复、没有正式发布；除本次用户要求的停容器和接续记录，不继续研发或新测试。

只含非敏感元数据的实际停止清单和结果：tmp/upgrade-rehearsal/development-container-pause.json；明确范围的停止脚本pause-development-containers.cjs，已经成功完成，不重复执行plan。恢复开发必须等用户明确要求；届时先读本节和下方最新b8aa64f/answer-query-scope1状态，使用原隔离配置和保留数据卷恢复必要服务及官方worker/5100健康检查，不自动重启所有历史版本。不要直接重跑要求旧基线/运行中容器的历史升级或非幂等业务夹具。最后应用/验收提交和私有备份仍见下节，全部未完项保留。

## 当前接续：AI时间线附带事实遗漏已修，原额度等待只影响模型验收

2026年12月1日，分支feat/globalsite-answer-query-scope，应用b8aa64fe1759bf83892230c1411bfc1fcf155592。18138/globalcrm-unified-preview、共库18132/globalcrm-customer-memory-api和globalcrm-unified-worker同镜像globalcrm-rehearsal-server:answer-query-scope1，IDafc1d7e5f084070119ad3d8d69d4a26d789ffafd77d7521dc1e6e51ebbf084dd。原cdlm_memory_preview_1796063726354及unified-uploads不变；Web逐文件摘要8ad0b3d37ebc28a1e8ad63a7e4c26db4f4e1323769fa2103f9f80f31e618c3ca，与认可B相同。生产和其他候选未动。下方所有旧指针均历史，不覆盖本节。[本批八项与完整剩余](answer-query-scope-evidence.md)。

发现时间线工具返回lastContactAt，但businessQueryEvidence拆分items后把它丢了；现通用保留列表外元数据，绑定queryId/returned_query_metadata，不复制items/customer、不冒充业务记录，生成和核查共享原值，原快照/权限重验/预算不变。旧新增两场景红测，修后回答47项及完整相关189项，集成83/安全22/健康5，共299不同检查skip0。根三检通过、11旧lint警告0错误；独立严格类型发现旧quotation-agent-context夹具漏displayName/未收窄联合类型，补齐后22项同断言复验及类型通过，不加计重复数。before/test-types首次日志保留，CI加入原报价组。

本批编译制品从空库cdlm_query_scope_1796118762978跑38迁移，真实Cookie/CSRF新增/修改跟进。最后联系2024-06-17T11:22:33.456Z，第一条却是2026建档；依据和回答引用取前者。PUT改2025-07-21T09:08:07.654Z后引用同步，移交后HTTP和工具404，恢复归属仍读新值。模型配置/调用、报价/外发0，不冒充正式模型/浏览器整链。恢复cdlm_query_scope_1796118805861，119集合/54文档/736索引摘要一致，同编译工具及回答引用复验后仍相同；归档/tmp/answer-query-scope-1796118805861.archive.gz在隔离Mongo。runtime/restore-receipt.json定位，临时任务已结束。

原候选预检在途/真实通道/模型预留0，Worker排空退出0，新→旧similar-coverage1→新，118集合/11084文档/735索引（排除迁移锁）四次摘要同，6附件差异0。官方Worker保持原worker服务/5100，三进程同版Dockerhealthy，实际核对2026-12-01T09:54:51.859Z；answer-query-scope-final-state.json、candidate-switch.json、image-pin.json及unified-preview.json/worker-ready.json为当前指针。本批切换回执区分builtAt/实际at，修正旧批次at覆盖问题；成功升级脚本不重复，历史脚本不得覆盖新版。

新封存六条范围判断，实际读取授权档案/RFQ目录后，连提示/格式和输出预算预计6144 tokens，原余5471，预检waiting_original_quota、调用0。answer-scope-official-{seal,json}（结果为answer-scope-official.json）仅本地，样本为开发者封存新回归，不是独立人工盲标。原额度75次/494529tokens/预留0，不提额/清桶/克隆/换账号；原脚本成功输出等待结果后不可直接原样重跑（输出/封存wx），后续须保留原封存与等待证据，额度恢复后另建接续执行文件，不改预期、不重复原已曝光样本冒充盲验。结构修复不能算正式模型判断已通过；其他研发继续，不因配额等到次日才做事。

原正式模型三策略/报价AI整链、多轮/六类操作、偏好多源冲突及复核、相似成交正式模型/独立复标/更多需求和大客户范围容量及尾延迟、待批客户建议/链接页签等UI、三品牌人工/真实渠道/试点、最终同版联合/长稳/生产等价规模与异机恢复、业务签认和单独生产批准全部保留。早会B已批准实装，不再等待；无本批新长稳，旧R8只属于旧制品。原71分/生产暂缓、完整目标active，不标complete/blocked。

本地应用/本批文档提交，完整Git bundle实际还原/fsck由answer-query-scope-code-backup.json定位，设计WIP独立逐文件备份。原始证据/配置/归档仅本地，不公开push、不批量git add docs/design。下方均为历史。

## 当前接续：多产品历史成交覆盖已整合，早会B保持

2026年12月1日，分支feat/globalsite-similar-coverage，应用32467397ec3f85a832ef473ddafb232db31aa50f。原18138/globalcrm-unified-preview、共库18132/globalcrm-customer-memory-api和globalcrm-unified-worker同镜像globalcrm-rehearsal-server:similar-coverage1，ID80c22abbc5b7e3a30b18d7b09ab9eaa917855ac854b1f8910562de6a2bc78f49。原cdlm_memory_preview_1796063726354、unified-uploads、B早会和全部Web保持，摘要8ad0b3d37ebc28a1e8ad63a7e4c26db4f4e1323769fa2103f9f80f31e618c3ca。生产和其他候选未动。[本批八项与完整限制](similar-coverage-evidence.md)。下方旧版本指针全部历史，不覆盖本节。

检索按需求分别取池、轮流合并去重，投影命中行保留原行号；原128词项/80行/24000字符/两次调用与权限重验不改。旧新增回归失败，新相似23项、完整来源附件/规格共39项、集成83/安全22/健康5，共149不同检查skip0；根门禁和独立测试严格类型通过，11旧lint警告0错误。初次类型/解析运行时/本机Origin失败记录保留，未放宽产品或验收要求。

已编译制品从空纯虚构库cdlm_similar_coverage_1796117279836跑38迁移，10001报价/50003商品行，1冷+10顺序+12四并发共23检索，较少的两种产品每次进入80行、原商业事实相同，业务存储摘要不变。冷550ms、顺序P95 619ms、并发P95 2856ms；全部明确为测试替身，不是正式模型或盲验。真实编译HTTP另验Cookie/CSRF和401/409/无模型如实不可用。恢复至cdlm_similar_coverage_1796117445186，119集合/10056文档/736索引摘要一致，同编译检索复验后仍相同；归档/tmp/similar-coverage-1796117445186.archive.gz在隔离Mongo。runtime/restore-receipt.json定位，临时运行已结束，无本批新长稳。

只读巡检发现旧候选Worker实际5001正常，但server服务继承API5000探测，Docker154次标红；本批启动改用原worker服务/5100，实际Docker三进程healthy。先预检在途/真实通道/模型预留0，Worker排空退出0，新→旧customer-brief-rfq1→新，118集合/11084文档/735索引（排除迁移锁）四次摘要同、6附件差异0。similar-coverage-candidate-switch.json、image-pin.json、final-state.json及unified-preview.json/worker-ready.json为当前指针。切换记录at继承制品构建时间，最终实查时间见final-state。成功的升级脚本不要重跑，旧B/RFQ启动脚本不用于最新候选；启动Worker必须用worker服务，不能退回继承API探测的server方式。

正式模型仍75次/494529tokens/预留0/余5471，本批未调用、不提额/清桶/克隆。原模型三策略/报价AI整链、多轮/六类操作、偏好多源冲突、相似成交正式模型独立复标/更多需求和大客户范围容量/完整尾延迟、待批客户建议UI和链接工作页签、三品牌人工/真实渠道/试点、最终同版联合/长稳/生产规模和异机恢复、业务签认及生产批准全部保留。旧R8的24小时只属于旧版，不归当前。沿用71分、生产暂缓，完整目标active，不标complete/blocked。

原始证据、账号和数据库归档仅本地，源码和本批文档本地提交，完整代码bundle实际还原/fsck由similar-coverage-code-backup.json定位。docs/design/原WIP仍未提交，原独立备份保留，不批量git add docs，不公开push。

## 当前接续：客户分析补读RFQ已验，已认可B界面保持

2026年12月1日。当前分支feat/globalsite-customer-brief-rfq，应用81340dc019692944100abee29855d5486f6194e4。原18138/globalcrm-unified-preview、共库18132/globalcrm-customer-memory-api及globalcrm-unified-worker同镜像globalcrm-rehearsal-server:customer-brief-rfq1，IDffe34f2a6b46498b5da6cd0ecba9cbc756765b653a576ce226a0486fd6000c14，库仍cdlm_memory_preview_1796063726354、附件unified-uploads。仅服务端改变，Web逐文件摘要8ad0b3d37ebc28a1e8ad63a7e4c26db4f4e1323769fa2103f9f80f31e618c3ca，与已认可B相同。早会全局true及个人选择保留，生产/其他候选不动。下面B旧镜像和旧状态为历史，不拿旧B检查脚本覆盖新版。

[本批八项、限制和操作](customer-brief-rfq-evidence.md)。发现原customerBrief只读档案expectedQuantity等，忽略已有RFQ却说数量未核实；复用原listAgentRfqs/readAgentRfq修正，不新建API/模型/配置。最近3单、每单3行、明确其余未展开，分单保留编号/状态/数量档等原值；内部价格不当预算，前后重验权限，不改档案。客户页面固定建议尚未改，继续先出效果图；不能把后端分析正确算作整页建议正确。

旧源码3个新增业务场景实际失败（首次脚本漏虚构env单独保留），修复后官网/RFQ共37、集成83/安全22/健康5，共147不同检查skip0。根typecheck/build/lint和测试单独严格类型检查通过，11旧警告0错误。源码81340dc已本地提交。原RFQ冻结快照和所有Web文件不动。

独立虚构库cdlm_customer_brief_1796111730573，使用原Cookie/CSRF、RFQ保存和助手消息API创建两笔不同需求731/1462、824，真实分析分别读取正确，单次HTTP127ms，确定性整理不算模型延迟/质量。浏览器专用子域customer-brief-check.localhost:18152，原柯基实际再次提问并显示两份原单；点引用按原行为打开新浏览器tab，编辑器产品/数量一致。会话/读取审计之外，报价12不变、开发信0、跟进0，2个AgentRun已完成、模型tokens0。新36/37临时浏览器页已关闭，原35交付页及其他用户页不动。

完整恢复到cdlm_customer_brief_1796112129076，119集合/200文档/736索引摘要一致，恢复后同制品API再次分析与原回答逐字一致。归档/tmp/customer-brief-1796112129076.archive.gz在隔离Mongo。临时18152/18154已正常退出，无本批长稳/回归进程还在跑。customer-brief-rfq-runtime-inspection.json、browser.json、restore-receipt.json均为本地证据；private登录复用本人ACL的briefing-runtime-private-login.json，不输出/不入Git。

候选预检在途/真实通道/模型预留0、Worker排空退出0，实际新→旧briefing-ui1→新回退：118集合/11084文档/735索引（排除迁移锁）四次摘要相同、6附件差异0，Worker恢复。旧程序仍会重现本批RFQ遗漏，回退不是修复保持有效。customer-brief-rfq-candidate-switch.json、image-pin.json、final-state.json和unified-preview.json/worker-ready.json是当前指针；final-state实际核对时间08:09:10UTC。pin/继承的切换记录at代表制品构建时间，不拿它当演练完成时刻。

后续优先：固定客户建议与原RFQ来源范围/引用纳统一工作页签须先预览获批；正式模型三策略及报价AI全链、多轮/六类动作、偏好多源冲突、相似成交80候选/24k边界及尾延迟/独立复核继续。原正式模型上次75次/494529tokens/预留0、余5471，本批没调用，不提额/清桶/克隆。三品牌人工复标、真实渠道/试点、最终同版联合/长稳、生产等价规模/异机恢复、最终业务签认及生产授权均保留。旧R8的24小时只属于c4201f2，没有当前新长稳在跑。仍沿用上次71分、生产暂缓，完整目标active，不因为本批完成标complete或blocked。

源代码和文档本地提交，原始证据/账号/数据库归档只本地，customer-brief-rfq-code-backup.json定位完整Git bundle实际还原/fsck。docs/design/未提交WIP及原独立备份保持，不批量git add docs，不公开push。下方全部历史接续。

## 当前接续：早会 B 已接原体验入口，本批技术验收完成

2026年12月1日。用户已认可18146/option-b.html的柯基小角标与个人时间小弹窗，已实装，不再重复问批准。当前分支feat/globalsite-deal-briefing-ui，应用f361756120bf64c0935c2ad36b4b6399b54a0eea。18138/globalcrm-unified-preview、共库18132/globalcrm-customer-memory-api及globalcrm-unified-worker同镜像globalcrm-rehearsal-server:briefing-ui1，ID66dee7e8230820c6368982f28b2deff815f7d2f96e2b5c06c72514f2342464e1。合成库仍cdlm_memory_preview_1796063726354、附件unified-uploads。仅Web制品改变，后台仍83f8181；隔离全局DEAL_BRIEFING_ENABLED=true，个人启用计划0，没有代选时间。正式生产和其他候选未动。

[本批八项证据、失败、五步体验和原剩余](deal-briefing-ui-acceptance.md)。根typecheck/build/lint通过（11旧警告0错误），前端23+服务器integration83/security22/health5共133不同检查通过。正式模型入口在线，但本批早会不调用模型，不抵模型质量验收。

真实浏览器登录纯虚构独立库cdlm_briefing_ui_1796108299496：默认off/空字段、缺项拒绝/取消、07:06实际保存、官方Worker07:06:05.130生成（原30秒窗口）、一条归属建议、原聊天留稿、客户/报价原ID跳转、另一品牌off、viewer禁写与私有内容隔离、两页保存409保留输入、标读503保留内容/库仍未读，恢复后07:19:19.616真实标读。375px通过同源iframe完整应用验证：document和scrollWidth375，清单351，设置343，星期44×44，角标高44。不是失效viewport覆盖或实体手机验收。报价RUNTIME-11仅入口通过，排名夹具商品行0，不冒充报价整链。

本批所有临时API18148/18150和测试Worker已正常退出，不轮询旧PID。briefing-ui-final-state.json已只读复核三候选进程同版运行、API健康、个人计划0、测试生成5130ms、模型/发信0。briefing-ui-browser-progress.json及candidate-browser.json/截图只留本地。Cua交付tab35保留，原22/23/24/29/30/31等用户页未关闭；本批33/34临时页已关闭。设计18146继续保留，A不实施，不扩为桌宠自动避让或其他布局批准。

候选更新已先预检在途/真实通道/模型预留0，再排空Worker退出0；新→旧briefing2→新切换，118集合/11084文档/735索引（排除迁移锁）及6附件摘要差异0。briefing-ui-candidate-switch.json记录真实对账。独立虚构库恢复到cdlm_briefing_ui_1796110339080，119集合/185文档/736索引完整摘要相同，真实HTTP读取设置/业务内容/已读一致，重复标读保留原时间；归档/tmp/briefing-ui-1796110339080.archive.gz位于隔离Mongo。实时asOf在各自真实请求时间窗单独核验，不当存储字段强行比较。briefing-ui-restore-receipt.json passed，失败与脚本语法修正记录未删除。

早会技术体验本批完成，建议价值/采纳率/误报和真实业务签认未完成。原AI三策略/报价AI整链、多轮/六类操作、偏好多源冲突、相似成交容量、档案与RFQ范围等继续；原正式模型日额度上次75次/494529tokens、余5471，本批未调用，不提额/清桶/克隆。人工三品牌、真实渠道/试点、最终同版联合/长稳、生产规模及异机恢复、用户最终签认与生产授权均保留；原71分和生产暂缓保持。旧R8已24小时通过，仅属旧c4201f2，不能归新制品，也没有当前新长稳进程正在跑。

原始测试证据、账号与数据库归档只本地，不公开push；代码已本地提交，本批文档同步。完整Git bundle实际还原/fsck由briefing-ui-code-backup.json定位。docs/design/仍未提交，原回复四文件+早会三源及截图/观察共12文件已有briefing-design-backup.json独立校验备份，不批量git add docs。下方均为历史接续，不以旧状态覆盖本节。

## 最新接续：83f8181早会分钟调度修复，实际Worker/恢复通过，UI仍待先出图

当前分支feat/globalsite-deal-briefing-acceptance，应用83f81819ff431ca01438125fee9fd133f793ac6e。18138/globalcrm-unified-preview、globalcrm-unified-worker及共库18132/globalcrm-customer-memory-api已同globalcrm-rehearsal-server:briefing2，ID6c611e0fc9dec67fc6a4796b9b104c8ad7460b7a6eebe92f2122ebbd987981e3。只改下一次检查对齐整分钟，原值now+60秒会把前一扫描的:57继承到设定时刻之后；源回归旧代码失败57秒、新代码全部16项通过。根检查、测试单独严格类型检查及集成83/安全22/健康5/雷达6，共132不同检查通过，skip0。原UI、A方案、工作台、页签和桌宠的全部Web制品摘要相同，无界面变更。[本批八项、失败及剩余](deal-briefing-runtime-acceptance.md)。

实际验收从空库cdlm_briefing_runtime_1796104570406执行38迁移，纯虚构5个用户及12意向/12沉默报价等。两只官方Worker/API而非测试tick注入，原各最多10准确；新计划06:11:00在06:11:03.181生成，原30秒窗口不变。提前关闭0、当日去重、当前归属/已读/越权重验、真实重启补跑通过。恢复库cdlm_briefing_runtime_restore_1796104570406，119集合/170文档/736索引完整BSON/索引摘要相同；同镜像HTTP登录读取及恢复Worker不重复。模型配置/调用/外发0。临时18142/18144及两只测试Worker均正常退出，记录与备份本地留存。

不要重跑整个非幂等fixture：首次slug下划线、tenant嵌套组织字段的脚本断言错误保留；第二次真实时钟超时才修了代码。后续沿同库、已读和已转交状态接续，保存初次各10的证明，并按原引用和当前归属独立核对剩余ID，不靠少要求几条过关。first/slug/reference/clock四份failure.json保留，最终briefing-runtime-acceptance.json和timing.json passed，progress.json终态passed；PID非存活证明，任务确已退出。随机测试账号登录只本地briefing-runtime-private-login.json（Windows本人ACL），不输出/不入Git。

候选排空前检查在途任务、真实通道与模型预留均0，新→旧→新程序切换，118集合/11084文档/735索引（排除临时迁移锁）摘要相同，Worker退出0并已恢复。证据briefing-candidate-switch.json、briefing-runtime-image-pin.json、unified-preview.json、unified-worker-ready.json。原生产、R8、无关入口未动；早会DEAL_BRIEFING_ENABLED=false。原每日15人固定名单、A及模型额度保持75次/494529tokens/预留0/余5471；不把无模型的定时后台通过算作模型质量通过或新24小时长稳通过。新UI仍先多版效果图，早会界面/个人设置尚未批准，原71分和生产暂缓不变。

下一步继续早会界面预览评审、三策略正式模型/报价完整链和原未完AI/自然语言/偏好冲突/相似成交等；桌宠遮挡、错提示及RFQ档案判断先按既定UI约束处理。三品牌人工/真实渠道/团队试点、最终同版联合/长稳/生产规模/最终业务签认和生产授权不省略。docs/design/四个原WIP继续未提交、有原备份；本批本地代码bundle实际还原/fsck由briefing-runtime-code-backup.json定位，不公开push。下方均为历史接续。

## 最新接续：A已实装，当前候选d2f94cd，三策略模型验收未关项

用户明确回复“A”，批准18136/layout-a.html横排局部方案，不要重复问同图。应用分支feat/globalsite-reply-strategies-ui，功能d2b3e87、窄屏d2f94cd；父f28e402为早会后台。当前18138/globalcrm-unified-preview、globalcrm-unified-worker及共库18132/globalcrm-customer-memory-api都用globalcrm-rehearsal-server:unified2-ui2，ID6145900a6cfd352b40b0c9f0d53b995b51f619f0ea3305b485acd99dc945f466。库仍cdlm_memory_preview_1796063726354，附件仍独立unified-uploads。原生产、R8和无关候选未动。[八项结果、失败及完整剩余](reply-strategies-ui-acceptance.md)。

新MailReplyStrategies仅真实关联收件启用；原K/B/A藏于更多写法但挂载保留、隐藏时不抢快捷键。source/project/user/customer切换重建作用域并中止迟到请求，每方案编辑独立且仅内存。非敏感requestKey按作用域存session，断线只GET，明确拒绝不自动重POST。填稿先原风险检查，再服务端select重验来源/客户/知识/版本，传当前人工编辑到原SendLetterDialog，不发送。新文案集中zh/en，未加入静态示例。无可靠三方向时如实不可用。

根typecheck/build/lint通过，原11警告0错误，前端22、服务器162不同检查通过。首并行回归内存不足的日志保留，已只终止本轮两个失效测试树并逐组同断言重跑。Cua固定响应页实测切换留稿、确认、回调、风险/过期拦截、断线/刷新零重复生成；手机390/page384/正文240px。该页不是模型质量验收，也没有把固定数据注入候选。实际候选来信/新入口/旧写法切换通过。临时26/28技术页及窄屏27已关闭，tab29为1280px候选交付页；原22/23/24/25用户页保留。reply-ui-candidate-final.png为实际最终候选初始状态，不是三种模型结果截图。

升级先排空Worker且退出0，再停两API。迁移前117集合/11083文档/729索引完整恢复及6附件差异0；部署038后与兼容旧业务制品实际互退。最后CSS局部修复未变服务器，新/旧/恢复同库对账118集合/11084文档/735索引（排除迁移锁）完全相同。reply-ui-pre-upgrade-restore.json、reply-ui-upgrade.json、reply-ui-final-pin.json、reply-ui-final-switch.json和unified-worker-ready.json是当前证据；不能重跑旧仅API/无Worker/unified1脚本或直接拿不识038旧镜像回退。早会DEAL_BRIEFING_ENABLED=false，无代选时间/启用或新提醒UI；持久调度业务验收仍待。小合成库恢复不冒称生产规模/零停机或新24小时长稳。

模型当日75次/494529tokens/预留0，余5471，当前未再调用；不提额/清桶/克隆。下一步继续正式三策略生成/差异与事实核验/原审稿整链和原剩余AI、报价、多轮、六类操作、偏好冲突、相似成交；桌宠遮挡等UI先另出图，人工/真实渠道/最终同版联合和长稳/生产规模/用户放行都保留。原71分、生产暂缓及完整目标仍active。docs/design/继续未提交WIP且有reply-design-verified-backup.json保护；只本地提交和私有代码备份，不公开push。下方均为历史批次。

## 最新接续：报价人工/模拟整链已验，正式模型和UI批准仍待

当前仍feat/globalsite-unified-candidate，应用093f162、此前文档b32f336，无应用源码改动。[本批八项证据](quotation-workflow-acceptance.md)。18138/globalcrm-unified-preview及globalcrm-unified-worker仍同unified1、f30d85cffd158c55e4eeb9deb1d96c2138762fd6772141ee9a21a903a48ab98a；同cdlm_memory_preview_1796063726354，18132共享合成库。健康已确认，原生产/其他入口不变。

quote-flow.cjs新增一虚构客户及单项目审核员：RFQ/受控报价建议、销售批准403、主管4并发仅一报价、人工核价USD2670→提交/批准→99545字节PDF→人工正文绑定报价草稿→审核→官方Worker一封mock；再建草稿后改首价4.17→4.38/总额2775，旧稿审核和发送409，原正文保留、只有一封模拟投递。首脚本误期待200而原resend正确201，保存quote-flow-first-failure.json，续跑同订单/同邮件不重排，最终quote-flow.json passed。非AI正文/非浏览器建稿，不替代正式模型验收；模型运行92不变，额度75/494529/预留0，余5471，本日不再模型验收、不提额/清桶/克隆。quote-flow-final-read.cjs后续只读验证browser后仍一sent一draft、真实通道0。

Cua浏览器1/tab25为本批接续页，已取消编辑并恢复柯基，原tab22不动。真实原编辑器发送旧稿拦截并提示重新选择核准报价，后台复核未多发。1280×720下按钮中心被companion-pet命中，导致点击实际打开柯基；用原隐藏功能才完成验收。quote-flow-browser.json存坐标/命中/失败说明，**遮挡未修复，新交互先效果图获批**。审核器错误的通用“收件人取自原官网询盘”文字、客户页建议未读RFQ也继续登记，不冒称整链UI通过。

三策略原WIP静态设计18136进程267296本轮已确认存活，Cua tab23 A页签、tab24 B卡片已实际比较/切换/编辑保留/填审稿预览并保留deliverable；截图reply-strategy-design-a.png/b.png仅虚构数据。异步已问用户A/B/都不认，尚无答案，不接Web；后续别重复索要同图确认。docs/design/reply-strategy-preview四文件未提交，reply-design-verified-backup.json逐文件复制/hash通过，不要git add docs误入。后续需另准备桌宠弹窗避让的局部效果预览。

测试审核员本地登录quote-flow-reviewer-login.json已ACL限当前Windows用户，不能输出密码/截图；fixture/evidence仅本地。UI曾展开原预览含隔离退订链接，后续不输出完整邮件正文/链接，优先只取必要节点。无新源码故本批不重复跑同093f162已通过503检查；新的是实际HTTP/业务/浏览器证据。文档另提交和私有bundle由quote-workflow-code-backup.json定位并核对实际还原/fsck。

下一步继续原完整范围：同入口正式模型报价出稿/追问/改价旧稿/审核/队列、六类自然语言、三策略模型/编辑器/审批及获批UI；偏好多源合并冲突/独立复核、定时早会、相似成交容量/尾延迟/复标、AI范围/简洁/性能。报价查找/相似结果/遮挡/双语先出图；三品牌人工/真实渠道/试点、最终联合/匹配长稳/生产规模迁移回退、业务验收和生产批准保留。旧恢复11070文档在新夹具之前，不能称覆盖新增订单；有Worker后旧API-only演练门禁不可绕过。原71分/生产暂缓/总目标active。

## 最新接续：18138同版整合已接，继续完整业务流程

当前feat/globalsite-unified-candidate，从00fb715接续，应用093f16295adfdee6f79dc0aafc7f6033916e4d32。[本批八项证据与完整接续](unified-candidate-evidence.md)。可信业务类型及中英字段含义由注册读取工具提供，编号/状态展示不再让模型改业务含义；未知状态保留、歧义表头拒绝，原核查仍在。无Web/接口/迁移/依赖改动，旧快照不变。根三检、503不同场景、12构建加载、修改测试TS通过，11旧lint警告；全部失败及复验日志保留。

当前<http://crm-preview.localhost:18138/>，globalcrm-unified-preview/globalcrm-unified-worker同unified1，sha256:f30d85cffd158c55e4eeb9deb1d96c2138762fd6772141ee9a21a903a48ab98a；复用cdlm_memory_preview_1796063726354，与18132共享候选数据，非独立新库。934API/244Web/6解析/29Python包对应应用，unified-frozen.json；6附件独立unified-uploads。官方Worker当前运行，内部5001健康200，无宿主端口、mock/IMAPfalse；个人自动记忆仍关，旧唯一排队合成任务经原CSRF/version接口暂停，unified-paused-task.json。启动前所有外部通道/旧任务核对0，worker-ready/preflight留证；禁止误用旧18132脚本替换新入口。

Worker启动前新→旧RFQ后台+同Web→新，117集合/11070文档摘要一致；同库双API静默后原生恢复117集合/11070文档/729索引及6附件零差异，unified-switch.json和restore-receipt.json。当前Worker已运行，两历史演练脚本加workers=false门禁，不可直接重跑；下一轮必须全栈排空/静默。原生产/R8/其他候选不变，旧R8长稳不归新版。

新封存合成题正式DeepSeek6.996秒，采购需求编号/待核价/两产品数量正确、原报价1仍1、邮件/建议0。unified-live.json及seal/preflight保留；首次Node别名DNS失败确认session/run0后，同题用127网络/同Origin续跑，无换题。原额度75次/494529tokens/预留0，余5471，本日不再模型验收，不提额/清桶/克隆。非独立人员盲标，不证明整体AI或P95通过。Ego10导航/输入截图不响应已关闭；Cua浏览器1/tab22实际登录/搜索/并排/小精灵回读通过并保留，不是从浏览器新生成。密码只读取本机history-current-test-login.json，未输出。

下一步在该入口继续报价出稿/改价旧稿保护/审核/队列、六类建议、三策略正式模型/编辑器/审批和先出图UI；偏好多源合并冲突/独立复核、定时早会、相似成交容量/尾延迟/复标、AI准确/简洁/范围/多轮/性能全部继续。客户页静态建议未读RFQ而称需求未登记，是本次新发现的实际范围问题，要修业务依据，不能只改话术。报价查找/相似卡/遮挡/双语先出图；三品牌人工/真实渠道/试点、最终联合/匹配长稳/生产规模迁移回退、业务验收/生产批准全部保留。原71分/生产暂缓/总目标active。

应用已提交、文档另提交，私有bundle由unified-code-backup.json定位并实际核对还原/fsck；前批00fb715备份已通过。??docs/design是未批准WIP，禁止git add docs误纳入。配置/证据/备份仅本地，不公开push。

## 最新接续：RFQ全文只读已接通，纠正术语并优先整合可体验候选

当前feat/globalsite-agent-rfq-read，从5bf806d接续，基础49b507a、最终ac0e8399664c1469176e05fd098571ba8ce95159。[八项记录](rfq-agent-read-evidence.md)。新增get_customer_rfqs目录与get_customer_rfq全文，组织/项目/客户/负责人限制、已关联报价需求仍可查、逐行源及原保存状态。业务编号精确等值/内部id均可，歧义拒绝；执行后AgentAction/readQueries由服务器改为实际id，缓存保留原调用key，后续编号改名重用不串单。无新UI/模型/迁移/依赖/外发权限。首版snapshot保留，agent-rfq-read-v2.json单独冻结。

最终根三检/372相关+83集成=455不同检查、12种构建加载和修改测试独立TS通过，11旧lint警告。首版旧数量13→15断言和HTTP201/夹具displayName问题已如实修正、日志保留；110复验/安全22/健康5不加计。模型首版0/2因把业务编号填入ObjectId字段而失败；不是换模型或猜值解决，服务增加精确业务编号并稳定绑定。v2启动HTTP TypeError预检确认样本session/run均0，等待就绪后复用原封存样本续跑，没有改样本或重复未知请求。

18132仍globalcrm-customer-memory-api/cdlm_memory_preview_1796063726354，无Web/常驻Worker、个人自动记忆关闭。当前rfq-agent2、sha256:364a34f4ee0bb05f206726847a07750fff2e087a67b2a614a97d8c500f06d635；932API/6解析/29原Python包核对应用。实际新→原answer-scope1→新摘要一致；原生恢复117集合/11054文档/729索引差异0，再恢复同镜像。rfq-agent-{frozen,switch,restore-receipt}.json留证，不冒称附件/生产规模/全版本或零停机。启停仅rfq-agent-candidate-v2.cjs start/rollback，已等待就绪；指针rfq-agent-preview.json。所有旧18132启停脚本历史，非幂等live样本不重跑。私有bundle由rfq-agent-code-backup.json定位，核对恢复/fsck，不公开推送。

真实DeepSeek两例4.892/5.401秒：两行产品/材质/尺寸/数量档/Logo/包装、目的地/条款准确，计划改数量后追问读新值，不混另一份报价；原基线报价1保持1，邮件/建议0。额度73次/477459tokens/预留0，对比100次/500000token上限仅余22541tokens，后续模型前须核实实际预算，不提额/清桶/造账号。首答将RFQ编号标成报价单号且有raw状态码/非必需信息，**完整业务表达仍未通过**。下一步用可靠的业务字段含义纠正需求/报价术语，然后优先将当前已批准Web和最新后台整成一个新可体验候选，实际用原小精灵走RFQ及跨模块流程；不能继续把分散API测试当最终界面验收。合成holdout均为开发者封存，非独立业务人员标注。

原R8采样240064/观察280380已自然结束，运行ee393ff5-0a9d-4288-b7e9-4a6732d1a9e9于12/1 12:13:28完成。原报告工具复核86400500ms、1441探测、最大gap62003ms、144批全对账差异0/144资源采样OOM0，3456客户/3456报价/2304询盘/1152模拟邮件、6912询盘请求；容器身份每批及终态均核对。final8r2-complete-verified.json及原jsonl留证，不再poll旧PID或重启该轮。最慢批询盘P95 2056ms，不能当所有性能指标通过；只覆盖旧c4201f2，新增统一候选仍须自己的联合/长稳。生产及18124/18126/18128/18130保持。

未批准docs/design/reply-strategy-preview/18136及既有WIP备份保持，尚未视觉验收，Ego space8/p1待按指南整理，原生CU曾因URL无法确认中止未绕过。完整其他原待办继续：AI准确/简洁/范围/多轮与性能，报价出稿/改价旧稿保护/审核/队列和六类自然语言建议完整浏览器体验，三策略正式模型/原编辑器审批及获批UI、偏好多源合并冲突/复核、定时早会、相似成交容量/尾延迟/复标，报价查找/相似结果/遮挡/全站双语先出图；三品牌人工、真实渠道、团队试点签认、统一最终版本联合/对应长稳/生产规模迁移回退、用户验收和单独生产批准。原71分/生产暂缓/总目标active。

## 最新接续：字段范围及调用耗时批次完成，继续补齐业务详情读取

当前feat/globalsite-answer-scope，从7c5a6aa接续，应用5e5420a1a49dcc3af7a5b00071c0ceeb109ef562。[八项证据及真实限制](answer-scope-evidence.md)。原字段缺失/null/空白不再混同，查询元数据说明只覆盖本次返回；生成与核查共用。OpenAI每次createTurn按固定scope记录耗时/数字用量及原requestId，无key/URL/输入/输出/任意格式名；sink失败不覆盖结果。无新UI、模型/迁移/配置/依赖。根三检、363相关+83集成=446不同检查、10种加载顺序及修改测试独立TS通过；focused138、安全22、健康5均重复不加计，11旧lint警告。

18132仅API/no Worker，cdlm_memory_preview_1796063726354，个人自动记忆关闭。当前answer-scope1、sha256:dae0693c31c0b57053f30b495c3fa29325e1bb5d1273e35567859d60abb05462；930API/6解析/原29包核对应用。新→原business-plan3→新摘要一致；停API后原生恢复117集合/11021文档/729索引差异0，再启动同镜像。answer-scope-{frozen,switch,restore-receipt}.json留证，不声明附件/生产规模/零停机。启停只能answer-scope-candidate.cjs start/rollback，指针answer-scope-preview.json；所有更早18132脚本均历史。HTTP非幂等夹具已成功不重跑。应用本地提交、文档另提交，bundle由answer-scope-code-backup.json定位并核对实际恢复/fsck，不公开推送。

正式DeepSeek新封存合成三例8.236/16.177/1.693秒、3个HTTP requestId对应12次阶段模型日志，报价/邮件/建议0。原额度65次/431548tokens/预留0，原默认日token上限500000，未提额/清桶，继续模型前先核实预算，不用克隆账号绕过。状态完成不等于业务达标：空值/空白/未返回事实行正确，资料更新后追问正确；正文仍重复/技术字样，已有需求问答仍用目录缺字段断言规格未记录。**下一步先盘点get_customer_operation_sources只有目录等实际工具能力，复用既有权限服务补齐RFQ/业务详情只读入口，不能继续以目录当全文或只加提示规则。**再验完整引用、简洁性、多轮与真实调用耗时。

原历史57/91秒只知发生在最后读取之后（读取16/19毫秒）；未改程序诊断回放8.015/5.336秒，没有复现长尾，不宣称已解决上游或原P95。新日志能区分routing/answer/check，新三例实际有额外工具轮次及一次重写，不能删核查来缩时。answer-scope-baseline.json是已知题诊断，answer-scope-live-seal.json和answer-scope-live.json是实现冻结后新合成题，均非独立业务人员复标。

11:54宿主确认R8采样240064/观察280380存活，1422探测、143写142已对账，最早12/1 12:13:28满24h，只覆盖c4201f2。生产及18124/18126/18128/18130保持。未批准的docs/design/reply-strategy-preview源/18136与旧WIP备份不动，尚未视觉验收；原Ego space8/p1待按指南整理，原生CU曾因URL无法确认中止，没有绕过。

仍保留全部原目标：报价小精灵正式模型/出稿/改价旧稿保护/审核/队列与自然语言六类建议完整浏览器体验；三策略正式模型/原编辑器审批及获批UI、偏好多源合并冲突/独立复核、定时早会、相似成交容量/尾延迟/复标；报价查找/相似结果/桌宠遮挡/全站双语先出图；三品牌人工、真实渠道、团队试点签认、统一最终版本联合/对应长稳/生产规模迁移回退、用户业务验收和单独生产批准。原71分/生产暂缓/目标active。

## 最新接续：模型格式及问答根因整改完成技术批次，质量问题继续

当前feat/globalsite-business-plan-fix，应用4878be11475c615232d0431b495d25153407974d。[八项证据](business-answer-plan-evidence.md)。修正Schema字段别名造成的矛盾约束、一维基础值列表、目录逐条来源与未知工具协议反馈；原权限/审批/限额/快照保持，无UI/模型/迁移/依赖变更。根三检/444不同检查通过，11旧lint警告，10加载顺序及修改测试独立TS通过。大回归361中1项首次夹具断言错误，修后四组130复验通过；原集成83，不能加计130。旧知识用例随机ID的999子串误判现查实际外项目ID/标题/条款。所有失败日志保留。

18132仍globalcrm-customer-memory-api及cdlm_memory_preview_1796063726354，无Web/常驻Worker、个人自动记忆关闭。business-plan3、sha256:a2925d866b63a0fad45c2c067056dcb7d0401e9987ad7b01301ed4abb53b317c；930API/6解析/原29Python包核对应用。实际新→原reply-strategies1→新，117集合/10981文档/729索引摘要一致；停API后原生恢复到新隔离库同摘要，再启动同镜像。business-plan-{frozen,switch,restore-receipt}.json定位，不声明附件、生产规模或零停机。本批当前指针business-plan-preview.json，启停必须business-plan-candidate.cjs start 3/rollback 3；省略版本会误用历史一版。所有更早18132启停指针均历史，非幂等HTTP夹具已成功不重跑。

正式DeepSeek deepseek-flash原额度未改，最终五例均completed、实际报价/邮件/业务建议0，53次/348139tokens/预留0。但人工审阅仍未通过：只读缺项解释无关字段/内部枚举、未查全部资料却作过满结论，缺字段把返回范围说成未填写；两例57.828/91.603秒。原两次失败与三版HTTP/结构诊断独立保留，不用5/5响应冒称AI验收或独立盲标。下一步先查业务来源范围表达及实际调用分段耗时，不能重复原题刷成功。

三业务回复的两版静态设计源在docs/design/reply-strategy-preview（未提交），18136设计页可打开但Ego截图失败；本轮原生computer-use因无法确认Windows浏览器当前URL中止，未输入或绕过，视觉验收未完成、用户未批准、禁止接Web。原Ego space8/p1尚需按其指南完成清理和保留；未提交设计源另做本地WIP备份。无需因此暂停后台。三策略正式模型/原编辑器/审批接入仍待做。

11:40宿主确认R8采样240064/观察280380存活；1408探测/141写141已对账，最早12/1 12:13:28满24h，只覆盖c4201f2。18124/18126/18128/18130与生产保持。本批私有bundle回执business-plan-code-backup.json，需核对恢复/fsck；证据和配置不公开推送。

其他完整原待办继续：内部AI准确/简洁/范围/多轮、报价小精灵出稿/改价旧稿保护/审核/队列正式模型及浏览器整链，六类自然语言建议、三策略、自动偏好多源合并冲突/复核、定时早会、相似成交容量/尾延迟/独立复标；报价查找/相似结果/桌宠遮挡/全站双语先出图；三品牌人工/真实渠道/团队试点签认，统一最终版本联合/对应长稳/生产规模迁移回退、用户业务验收及单独生产批准。原71分/生产暂缓/总目标active。

## 最新接续：三业务回复后台技术批次已验，正式模型/原页面整链继续

分支feat/globalsite-reply-strategies，从799cbd5接续，应用604b1f575028b5d936ccb5213f889f9a34b1d229。[八项记录/真实限制](reply-strategies-evidence.md)。新增tenant分析模型/迁移037、独立生成/回读/选择端点，完整来源共用，独立核查三对真正业务差异和逐段事实；加密绑定当前用户/来源，选择仅返回给人工编辑，不外发/写业务。原K/B/A、Web/布局、权限/限额和旧契约不改，原编辑器/审核/同卡UI尚未接，后者先出图。

最终根三检、10种CommonJS加载/新测试独立TS通过，11既有lint警告/0错误。大回归349通过、4附件漏解析环境首次失败；补已有真实Python/tokenizer后4项及最终17新场景（21复验）通过，再83原集成，436不同检查、skip=0。17项已含349，不加计21。初次Row.id虚拟类型和替身问句non_claim失败保留日志；没有放宽原事实门槛，正式模型自然问句可用性待验。31188为首轮失败终态；39376/75179、18428/14175均终态，勿再poll。

18132复用globalcrm-customer-memory-api及cdlm_memory_preview_1796063726354，无Web/常驻Worker，个人自动记忆关闭。reply-strategies1镜像sha256:c07fe41aea0db568dff9fac2a67f1f08011b8a3c12cdc66069da99fdd011152b；930API/6解析/原29Python包对应应用。实际Node22/037应用1次重跑0，两个结构schema可构造。HTTP夹具规格手动空字段，无模型提取；真实POST原额度429，failed/空方案，100次/388409tokens/预留0不变。没有成功正式模型策略，勿以临时Mongo的替身成功/真实GET选择代替正式模型。最早08:00新UTC日先查实际额度，不提额/清桶/造账号，不再读生产配置；也不能借规格/翻译等其他模型入口规避本条验收原限额。

实际新→旧行为兼容→新，切换摘要一致，旧API回复路径404/原16工具可读，新回读同failed记录。旧行为镜像sha256:69f55e4d6f1193baa26f6041f306f3d2ef85209d58c15c27011a24b89b036dd1，基于controlled-chat4只补037模型/迁移/registry六个编译文件，实际哈希确认其余920原文件不变；并非同程序关开关。恢复117集合/10806文档/729索引零差异，无附件/生产规模/零停机声明。reply-strategies-{http,restore-receipt,frozen,bridge-frozen}.json及同前缀日志留证。

当前指针reply-strategies-preview.json，启停reply-strategies-start.cjs，--bridge只回兼容旧；controlled-chat和更早启停脚本均历史，不能覆盖18132。HTTP夹具非幂等已成功不重跑，build已执行不重复同号。私有bundle由reply-strategies-code-backup.json定位，核对恢复/fsck。内部证据/配置/备份只本地，禁止公开推送。

04:54宿主确认原R8采样240064/观察280380仍存活，1002探测、100/144已对账，最早12/1 12:13:28满24h；仅覆盖c4201f2，不算本批。18124/18126/18128/18130与生产不变。总目标active，原71分和生产暂缓不变。

下一步优先正式模型/独立样本的三策略、自然语言操作及报价小精灵完整多轮/出稿/改价旧稿保护/审核/队列；等待原额度期间继续可执行后台，并准备基于现有页面的同卡三策略、报价50条/相似结果/桌宠遮挡等效果图，获批前不改UI。AI准确性/简洁性/结论范围、自动偏好多源合并/冲突/独立复核、定时早会，相似成交80候选/24k/容量/尾延迟/复标、全站双语，三品牌人工/真实渠道/试点，最终统一版本联合/对应长稳/生产规模迁移回退/用户验收和单独生产审批全部保留。

## 最新接续：自然语言业务建议技术批次已验，正式模型/完整体验继续

当前分支feat/globalsite-controlled-chat，从e318366接续；基础应用ab51d03，最终应用eeebaa9ef798a332c607432258e4513b3812b82f。[八项证据与全部未完范围](controlled-chat-evidence.md)。原UI/公开接口/旧快照不改，新增AI_CONTROLLED_CHAT_ENABLED默认false。三工具只读，服务端独立核对本条明确委托、当前来源/竞争来源/权限后才存原主管待审；原六种建议、事务、版本、幂等保持。全局原文搜索唯一客户，显式换客不重绑会话；不猜时区/完整历史。

第四版根三检/360项（277+83）、11既有lint警告/0错误、skip=0，8种默认关闭加载/新测试独立TS已通过；3种实际Node22启用加载为16工具。最终日志controlled-chat-*-v4.log，76018/63870、60814/33495均已终态，不再poll或重跑成功非幂等夹具。首轮夹具AgentTask导出和联合类型已修；前三版回执保留。私有候选不让主管越权，两提议入口一致409，须人核实成共享记录；内部reviewAccess不进入原DTO，不自动复制或公开原文。

18132复用cdlm_memory_preview_1796063726354，globalcrm-customer-memory-api，无Web/常驻Worker，个人自动偏好关闭。最终controlled-chat4、sha256:da54041132aa0de04180b793c9b0a5bc0d13efc3b5caf43e4af76077e0ea217e。实际HTTP来源/预览零业务写入，私有候选POST409、主管GET404；原100次/388409tokens/预留0未变，chat如实失败。正式模型/独立业务盲验/小精灵整链未通过，不以替身模型顶替。最早08:00新UTC日后先查真实配额，不提额/清桶/造模型账号，不再读生产密钥。

实际新→原未改memory-capacity1→同第四版，切换摘要一致；旧版手工提交的原RFQ建议获主管批准产1份草稿，新版回读和重复批准同结果，不冒充自然语言成功/全过程业务写入0。恢复116集合/10798文档/726索引零差异，未声明附件/生产规模/零停机；922API/6解析/原29Python包逐项核对应用，controlled-chat-{http,restore-receipt,frozen,node22-smoke-v4}.json定位。

当前指针controlled-chat-preview.json，启动controlled-chat-start.cjs，--old仅回未改memory-capacity1。HTTP非幂等夹具已成功不重跑；build-next.cjs 4已执行，不能重复同号。旧memory-capacity/customer-memory等启停历史，不覆盖当前服务。私有bundle以controlled-chat-code-backup.json定位，核对恢复/fsck；证据/配置/备份仅本地，禁止公开推送。

18124/18126/18128/18130、原R8/生产不改。04:25原R8状态973探测、97/144对账，最早12/1 12:13:28满24h；状态页不等于宿主存活证据，继续时须只读确认进程，只覆盖c4201f2。最新本轮进度报告仍原71分/5票8目标，非最新总开发完成率。

继续正式模型准确性/多轮/简洁性/结论范围，报价原小精灵出稿/改价旧稿保护/审核/队列全链、全局受控自然语言，三种有依据回复，自动偏好多源合并/冲突/独立复核及定时早会。相似成交80候选/24k/容量/尾延迟/复标、报价50条/相似结果/遮挡/双语先出图、三品牌人工/真实渠道/试点，最终统一版本联合/对应长稳/生产规模迁移回退/用户业务验收和生产审批全部保留。已认可布局接线不重复审批，新增UI/确认交互先出图；总目标active，生产暂缓。

## 最新接续：邮件大库扫描索引已交付，自动记忆整体继续

分支feat/globalsite-memory-capacity，应用72f99a22c5041f2813e97fd89ba932393ce837fb，从8c8c3e3接续。[八项证据和未完范围](customer-memory-capacity-evidence.md)。只补MailMessage的memory_mail_recent索引/036迁移，无UI/规则/模型变更。根三检/345项（262+83）通过、11既有lint警告、skip=0，5加载顺序/新测试独立类型检查通过；测试类型修正后容量单独终态通过，不能再加计一次。

临时Mongo单用户本人客户邮件容量：30000客户/30001来信，最近20条检查由30000降20，3轮558/370/403ms、82任务，旧记录更新/小ID晚提交均找到。不是多用户/混合归属/其他三源或生产拓扑容量。explain诊断超16MB不是应用分页错误；前后原始回执及失败日志memory-capacity-*保留。

18132仍globalcrm-customer-memory-api、cdlm_memory_preview_1796063726354，无Web/常驻Worker，当前个人自动设置关闭。新镜像memory-capacity1、sha256:bd655ec92721220415124185b928f52317f7e42074e2b0fa555fdd0936f3625e。036已应用重跑0项，实际Node22/HTTP原额度等待通过；100次/388409tokens/预留0未改，无新正式模型结果。918API/6解析/原29Python包逐项核对提交。

实际新→兼容旧→新、116集合/10742文档/726索引恢复差异0。兼容旧memory-capacity-bridge1/sha256:d14602c2fcb8d217eaa38b602312f99958477e26e10254b449ca8272c0113c98，基于c9c09e9旧程序仅补036迁移/registry两文件，保留035旧任务接口（不是404），切换时周期关闭。memory-capacity-{http,restore-receipt,frozen,bridge-frozen,code-backup}.json定位。

当前指针memory-capacity-preview.json，启停memory-capacity-start.cjs（--bridge仅回退）；旧customer-memory/memory-automation启停文件历史，不误用覆盖。已成功HTTP脚本含非幂等夹具，不重跑；只读原隔离配置，不再读生产。18124/18126/18128/18130及生产不改。

03:37原R8进程240064/280380已宿主只读确认存活，925探测、93/144已对账，最早12/1 12:13:28满24h，只覆盖c4201f2。8点新UTC日后先查实际原配额再做正式模型验证，不提额/清桶/造账号。

继续自动偏好正式模型/独立样本、合并冲突/其他容量、相关UI先出图；报价正式模型/多轮/出稿/改价/审核/队列、全局受控操作/三策略/早会、相似成交容量/尾延迟/复核、报价50条/相似卡/遮挡先出图、全站双语、三品牌人工/真实渠道/试点、最终统一联合/对应长稳/生产规模迁移回退/用户验收和生产批准全部保留。旧71分不是完成率，生产暂缓，总目标继续。

## 最新接续：自动偏好任务后台技术批次已提交，整体继续

分支feat/globalsite-memory-automation，应用c9c09e9f68d516942dace881e60c041f421fdc0e，从8e207ba接续。[本批八项证据](customer-memory-automation-evidence.md)。根三检/344项（214+47+83）通过、11既有lint警告，skip=0；新15项及旧7项已包含。对照保留上批原246项覆盖。五种构建后加载、新测试独立类型检查和实际Node22加载通过。测试和部署终态见memory-automation-*日志/回执，失败日志保留；不重复poll已终态session。

18132仍globalcrm-customer-memory-api，库cdlm_memory_preview_1796063726354，复用原库未另建全业务副本；新镜像memory-automation1、ID sha256:aa24cb096e5a600315fdd7be1d5c6bf70af3c751cf829c42ca9e8121b3a325ee。无Web/常驻Worker，仅单独记忆周期实测，个人设置已关闭。迁移035实跑并重跑0项，四源队列/候选/审核/权限/幂等/关闭/转交/未决/原额度等待已验证。原100次/388409tokens/预留0没改，模型未通过；8点新UTC日后先查实际配额，不绕过。18124/18126/18128/18130/R8/生产不改。

新旧不同程序切换、同数据回读及116集合/10736文档/725索引恢复零差异。兼容旧镜像memory-bridge1、sha256:fe5e9e9a21f78d6d2dc51df51b8993449e3bdfb0ec7a2fdead9ade95d697de43，仅在customer-memory3补035模型/迁移登记3文件，原应用文件不变，自动任务API真实404；并非同程序关开关。916API/6解析/原29Python包逐项核对提交，memory-automation-frozen.json与bridge-frozen.json定位。

实际启动使用memory-automation-start.cjs（--bridge仅回退），当前指针memory-automation-preview.json；旧customer-memory-start/build/preview均历史，不能误用覆盖。实际HTTP/migration/周期/回退脚本memory-automation-http.cjs非幂等夹具，已成功不要重跑；restore/freeze与私有bundle回执同前缀。只用当前已授权隔离配置，不再读生产。

继续自动记忆正式模型/独立业务盲样、合并/冲突体验和扫描容量，UI先出图；报价正式模型/多轮/出稿/改价旧稿/审核/队列、全局受控操作/三策略/定时早会、相似成交容量/尾延迟/复核、报价50条/相似卡/遮挡先出图、全站双语、三品牌人工/真实渠道/试点、最终统一版本联合/对应长稳/生产规模迁移回退/用户验收与生产批准全部保留。旧71分不是完成率，生产暂缓，总目标继续。

## 最新接续 · 偏好候选后台技术批次已提交，自动记忆整体继续

分支feat/globalsite-memory-extraction，应用d5473ef995216168de677103752b19f434f4817b，接续bdc380d。[本批八项证据](customer-memory-extraction-evidence.md)。329个不同检查（246+83）及根三检通过，11既有lint警告；新7场景与旧受控3项已含246。Node22三种CommonJS入口及本机已构建入口通过；CI增加新提炼用例及构建后加载检查，仅声明本机已执行，未推远程。最后检查/运行session54684/11464/76979均终态，不要再poll。

独立18132 http://127.0.0.1:18132 、globalcrm-customer-memory-api、库cdlm_memory_preview_1796063726354，仅API，无Web/Worker；镜像customer-memory3、ID sha256:bbc1dd60d1702f13f8eae25e33be41b3390b17b9cacf6da090877d54c43abda6。启动customer-memory-start.cjs --resume/--switch，--disabled为同代码关闭提炼。最终构建build-v3、smoke、http、restore、freeze均customer-memory-*。不要重跑clone（文件存在会拒绝）或用v1/v2制品替换；18124/18126、18128/18130、原R8及生产不变。克隆时只短暂停18128/18130，finally已恢复quotation-mail2/quotation-companion4。

新增source/types/extraction三个服务，模型只选完整句子编号；来源带归属和回复状态，支持workbench/mail/channel/followup，模型等待后重查ACL和指纹。原memory可选sourceKind/expectedSourceFingerprint与target_price_band；批准仍原主管事务，旧workbench指纹保留。私有邮箱不能借主管、镜像、生成跟进、待审批列表或记忆缓存泄露。新AI_MEMORY_EXTRACTION_ENABLED默认false、示例同步；当前仅18132显式true。没有新集合/索引/依赖，未改Web。

V1夹具seed两次失败，单独Node22探测定位source枚举被服务循环引用；拆到叶子模块修好，真实3种加载顺序通过。V2修加载，V3补消息归属/回复状态；v1/v2 pin/日志/HTTP/恢复回执保留，失败元数据customer-memory-v1-runtime-failure.json。首轮9/10另因累计HTTP命中原30/min，保留first-rate-limit日志，预算/供应商异常改直接在租户上下文测同服务，没改应用限流。新接口独立冻结customer-memory-extraction.json，原集成冻结不变。

最终真实HTTP以虚构共享来信原句手动提交目标价带建议，4次主管并发批准只存1条，14集合在同代码启用→关闭→重启用时摘要一致。原模型配额仍UTC11/30的100次/388409token/预留0，提炼返回429，不算模型生成通过。实际原生恢复114集合/10723文档/716索引差异0，无附件声明。908API/6解析/29Python包固定customer-memory-frozen.json；http/restore-receipt/smoke回执同前缀。本机代码/文档私有bundle定位customer-memory-code-backup.json，禁止公开推送。

下一步必须继续随新消息自动触发、周期业务键/租约重试、跨会话增量来源、同字段多来源合并/冲突、正式模型及独立盲样、原小精灵/审核UI先出图；当前所选源API不等于整项自动记忆。旧二进制不懂新字段：本批仅同代码功能关闭/恢复，完整兼容旧行为制品与版本切换尚未验，不能混报。私有来信未明确共享前不替业务员公开给主管；后续自动任务须还原组织上下文，不能在bypass下选错模型。

报价完整模型/追问/出稿/改价/审核/队列、全局自然语言、三种真实业务策略、定时早会、相似成交容量/尾延迟/复标、报价50条/相似卡/遮挡等先出图、全站双语、三品牌人工/真实渠道/试点、最终统一版本联合/对应长稳/生产规模迁移回退与用户业务验收和生产审批全部继续。原71分不是完成率，总目标active、生产暂缓。原R8进程240064/280380已宿主只读确认存活，02:46为874探测、88写87已对账，最早12/1 12:13:28满24h，只证明c4201f2，不覆盖本批。模型最早08:00新UTC日恢复，不提额/清桶/造新账号刷模型；先查旧夹具queued任务再开受控Worker。

## 最新接续 · 报价小精灵技术批次已提交，完整模型与业务链继续

分支feat/globalsite-quotation-companion，应用d81ed647dddc187f522191f3080701e77c3d4aaa，后台仍fc952fc。[本批八项证据](quotation-agent-companion-evidence.md)。最后增加新建会话返回/流事件的取消检查后，根三检和319个不同检查（236+83）通过，11既有lint警告。所有进程session22727/26025/90302均已终态，不要再poll。没有改原盲样、评分、权限、额度或布局。

18130 http://quote-check.localhost:18130/ 、globalcrm-quotation-companion、cdlm_quotation_preview_1796057382608，最终quotation-companion4、ID sha256:ea98bf8235caceaf231e2ce5445c58ff1d9acf7bb7a3fb7f09b4d166f98746a3，无Worker、独立6附件副本。18128同库API仍quotation-mail2；18124/18126/R8/生产不变。启动quotation-companion-start.cjs --resume/--upgrade，旧Web用--old；最终构建build-v4、回退rollback-v4、恢复restore-v4。不要用build-v2/v3或旧context启动脚本降级。

真实V4浏览器确认入口/assets/index-D6iGph8b.js：三对象输入分开、QA/QB切换和手选历史收起重开、任务QA1/QB0、并排聚焦、小屏/横屏；空白报价只有customerId，原EUR800×117.93保存报价保留。V3最初复验仍是旧V2，因为未保存合成表单阻止刷新；丢弃本轮空表单后确认新入口再验，不能把旧页现象归给新代码。Cua browser2/tab20保留为本批继续页，最后已markHandoff与browser-complete，视口已reset、浅色/中文恢复；其他18/19不动。最终截图quotation-companion-final-browser.jpg、证据quotation-companion-browser.json；V3几何及旧截图保留-v3或原名。

最终V4新→control旧Web→同V4的13集合摘要与HTTP报价零差异，原UTC11/30配额100次/388409token/预留0未变、无新模型请求或发信。静默18130及18128后原生恢复114集合/10699文档/716索引及6附件差异0，随后两容器恢复原固定版。回执quotation-companion-rollback.json/restore-receipt.json；902API/244Web/6解析/29Python包固定在quotation-companion-frozen.json，Web=d81ed64/API=fc952fc。旧control缺报价上下文，回退须暂停对应AI；这不是正式生产规模/拓扑/零停机验收。

原R8进程240064/280380已宿主只读确认存活；02:13为841探测、85写84已对账，最早北京时间12/1 12:13:28满24h，只证明c4201f2。模型最早08:00新UTC日恢复，不能提额/清桶/造副本；恢复后先查暂停旧HTTP queued夹具任务，再开严格限定本库的Worker跑正式模型、报价追问/出稿/改价/审核/队列整链。当前尚无本批正式模型业务通过。报价对话1280遮挡并排按钮和全站双语等仍须先出图，不能因技术适配通过记用户已接受。

下一步继续AI准确性/多轮/简洁性与结论范围、全局受控操作、三种真实业务回复策略、自动长期偏好/定时早会、相似成交大库/80候选/24k边界/尾延迟/独立复核；报价50条/相似卡/遮挡等先出图获批。三品牌人工复标/真实渠道/试点、统一最终候选联合/对应长稳/生产规模迁移回退/用户业务验收与生产审批保留。原71分是旧评分，非完成率，生产暂缓、总目标active。文档本机提交及私有bundle定位quotation-companion-code-backup.json；不公开推送。

## 历史过程 · 原小精灵报价适配V3开发，以最新接续为准

当前分支feat/globalsite-quotation-companion，基于b4aa07e；Web及新测试/约定尚未提交，不能丢弃。server/src未改，后台仍fc952fc。新增web/src/lib/agent-context.ts，报价类型/绑定名称/当前任务范围、每对象内存输入及切换等待保护已接，原桌宠/导航/样式不改。docs/quotation-agent-companion.md先登记，quotation-companion-context.test.ts现5场景。

18130独立http://quote-check.localhost:18130、globalcrm-quotation-companion，复用cdlm_quotation_preview_1796057382608但无Worker，独立quotation-companion-uploads六合成附件副本；18124/18126/18128/R8/生产不改。当前容器quotation-companion2、ID sha256:d1f667c285f91366e11a5b2ffad552cd6388ce3962f9b37f312930bd935c193b；回退control ID sha256:1b6e33e783e6160c741838df176e449ee9f1e35d0c00773efaceb8e934c0c32b，是已冻结ai-runtime1旧Web+同API+修正静态入口，不是失败的V1。新启动/构建/检查均quotation-companion-*，V3构建尚未写/执行。

V1发现静态/login目录301到/login/，原客户端过期会话只认/login引发循环，416个401/30个403/397个429；不是Ego工具失灵。已加静态redirect:false和auth.store的尾斜线保护，不调限流/不清锁；V2根三检/318通过，Cua真实登录成功。quotation-companion-login-loop.json保留安全计数，无正文/密钥。Ego空间6为本次代理新建，已关闭；Cua浏览器2/tab20保留，其他18/19等用户页不动。Cua最后browser-complete已发，viewport已reset，语言/主题已恢复中文浅色。

V2真实浏览器已验两报价切换/并排聚焦/输入隔离、任务只显示当前报价（QA1/QB0）、手选旧会话收起重开、QA任务暂停、375x812深色及812x375横屏面板不溢出。仅一次QB只读提问被原100次额度拦截，不算正式模型通过；报价未保存117.93→118.41→117.93仅改页面未保存，后续需DB核对报价无变化。quotation-companion-browser.json、mobile-dark/landscape-dark.jpg为V2证据。1280下展开聊天覆盖并排按钮，收起后可操作；属于原布局体验项，须先出图再改，未擅自挪动。原全站双语仍混中文，新报价文案已集中翻译。

V2最后实测发现新建空白单只清编辑器，URL仍带旧quotationId，小精灵仍认旧报价。现修web/src/pages/quotations.tsx：在工作区打开同客户独立新草稿页，保留旧报价页；非工作区清除旧ID。增第5场景，新草稿tabKey和上下文独立。最终根三检正在session99855（quotation-companion-v3-*日志）；319回归/集成正在session16105（quotation-companion-{regression,integration}.log），不能按预期报通过。接下来保留V2 pin/浏览器证据，再从quotation-companion-build-v2.cjs派生V3、部署仅18130，重验新建空白/返回旧报价/切换输入与任务/窄屏，并核对原限流和配额。

最终还需同栈新旧Web回退、暂停18130及18128后的整库/独立附件恢复、制品逐文件核对、代码/文档提交与私有备份。当前尚未写本批恢复/冻结/回退脚本。原24h仅c4201f2，不能归给本批；正式模型/浏览器完整报价草稿、全局受控操作/三策略/偏好/早会、相似成交容量/尾延迟/复标、报价50条/相似卡先出图、全站双语、三品牌人工/真实渠道/试点、最终联合/对应长稳/生产审批全部保留，原71分/生产暂缓/目标active。

## 最新接续 · 报价邮件后台本批通过，原桌宠与正式模型继续

当前feat/globalsite-quotation-mail，应用fc952fc4f1189b1d77209190ae8f2e4641ee3fda。[本批八项证据](quotation-agent-mail-evidence.md)。原根三检/314不同检查（231+83）通过，11既有lint警告；22报价场景已含其中。新报价草稿已复用原任务/客户分析/知识核查和quotationAttachment，不再保留未接通的人为拒绝。服务端sourceQuotationId绑定客户，核准/有效期门禁、精确逐行条件、改价/撤回/等待后失效和旧稿保留已技术验证，合成全流程正文保留当前价格、不混另一份币种。无新模型/索引/依赖/环境变量。

仍是18128独立API（globalcrm-quotation-context-api、cdlm_quotation_preview_1796057382608），无Web/Worker，当前镜像quotation-mail2、ID sha256:c9a3523ac29e1e37ae40f2c721a632dab7ffe0dc0b262c9857b203b31d0ec289；902API/6解析/29Python包核验，quotation-mail-frozen.json。启动/构建/HTTP/恢复/冻结均用quotation-mail-*.cjs，勿误用quotation-context-start把当前版本降回。HTTP真实Cookie/CSRF创建1个正确queued任务、重放同ID，新邮件0、原配额不变；API新→quotation-context2→新，13集合摘要零差异。114集合/10686文档/716索引恢复零差异，未做附件或生产规模声明。回执quotation-mail-http.json/quotation-mail-restore-receipt.json；私有bundle由quotation-mail-code-backup.json定位。旧只读版不理解新任务来源和条件事实，回退必须停止对应Agent任务处理，不能由旧Worker接着跑。

下一步原Web适配：web/src/components/agent/agent-panel.tsx的routeContext只识别客户/邮件，web/src/types的AgentContext需增量quotation；保留用户已批准桌宠/页签/布局，不出新交互。现web/src/pages/quotations.tsx已用/quotations?quotationId=保存/打开报价，优先复用该深链，核对并排时当前焦点页签的有效location，不建立另一套全局选择状态。报价编辑器有已保存对象ID后精确绑定；不能把未保存内容当已保存来源，避免客户页/报价页签串对象。再走正式模型与浏览器的报价追问、待审/改价旧稿/审核/队列整链。后台Mock场景不是正式模型验收，18124/18126仍旧运行版本，不能冒称用户已能从原桌宠使用新报价能力。原UTC11/30日100次/388409token，08:00最早新日；不加额、清桶或克隆刷模型。

原R8采样240064/观察280380此前已宿主核实存活，01:16为784探测/79写78已对账，最早12:13:28满24小时，仅证明c4201f2；继续保留原进程。全局受控操作/三策略/自动偏好/定时早会、相似成交容量/尾延迟/独立复标、报价50条/相似卡先出图、全站双语、三品牌人工/真实渠道/试点、最终统一候选联合/对应长稳/迁移回退及生产审批全部继续。原71分/生产暂缓/总目标active，不报无依据百分比。

## 最新接续 · 报价只读后台本批通过，完整报价AI继续

当前分支feat/globalsite-quotation-agent，应用98c265467417bc6d8f1501c9eed5c2e70af932f0。[本批八项证据](quotation-agent-context-evidence.md)。根三检及309不同检查通过，11既有lint警告；V2独立错误码的类型登记已补齐。V1真实HTTP功能提示错误已修，最终HTTP及新→旧→新零差异。114集合/10666文档/716索引原生恢复零差异，无附件演练冒称。

独立18128仅API、无Worker/Web，容器globalcrm-quotation-context-api，库cdlm_quotation_preview_1796057382608，镜像quotation-context2、ID sha256:0eb1820bf124e945def7b4adcd86e9ac77c1fab895657b8081b49d6000a3194a。902API/6解析文件/29Python包已核验，quotation-context-frozen.json。最初解析路径核验失败，启动脚本已显式容器路径，修配置前回执保留，修后HTTP/恢复/回退重验通过。启动/构建/HTTP/恢复/冻结脚本均quotation-context-*，恢复后已回同一新版。只允许该侧车，不动18124、18126、原R8或生产。不要重跑clone，不用旧V1 pin重新部署。

私有bundle及恢复/fsck由quotation-context-code-backup.json定位。原副本保留UTC 11/30日100次/388409token，未造额度、未获得新正式模型答案；北京时间08:00前不能把限额分支当AI质量通过。原R8采样240064/观察280380已宿主只读确认存活，01:01为769探测/77已对账，最早12:13:28满24小时，仅证明c4201f2。

用户完成度汇报已说明主要业务首轮、15人工作台和页签完成，AI及最终整合未完；71是旧综合分，不是百分比。下一步报价专属邮件准备及改价/撤回后草稿保护，再接原桌宠；不得只读阶段冒称整个报价AI。全局受控操作/三策略/自动偏好/定时早会、相似成交容量/尾延迟、报价50条/相似卡先出图、全站双语、三品牌独立人工/真实渠道/试点、最终统一候选联合/对应长稳/迁移回退及生产审批全部继续。生产暂缓、总目标active。

## 历史过程 · 报价只读后台开发中，以上述最终记录为准

当前分支 `feat/globalsite-quotation-agent`，从a9969de接续；源码和新增测试/约定未提交，不能记完工。`docs/quotation-agent-context.md` 已先登记新quotation上下文，原三类型/既有租户字段保留，新快照独立。Web源码未改，18124/18126原运行版和生产不动；计划先完成后台精确绑定与失效检查，再补报价邮件和原桌宠适配，不把只读阶段当完整报价AI。

新增 `server/src/services/agent/quotation-context.ts` 复用原报价/客户服务；服务端固定会话客户锚点quotationCustomerId，不接客户端伪造值。AgentContextType/模型/验证新增quotation；会话权限/命名、每轮预读当前报价、Model等待后重验已接；整份与line来源分开，币种/报价/客户/版本绑定，跨报价结构化值自动显示真实来源。邮件委托阶段明确拒绝，未误降级客户开发信。无新模型/索引/迁移/依赖。

`quotation-agent-context.test.ts` 新17场景含真实Cookie/CSRF和独立 `snapshots/quotation-agent-context.json`；business-answer-plan补跨报价来源显示。最初13/14：测试前端Origin未在本测试CORS内，已改独立显式Origin，未弱化CSRF；再按既有422和原tenant插件organizationId字段修正新冻结文件，并明确断言返回组织等于当前组织。之后全套仅status.toolCount原12未更新，现对应新增第13个只读工具，原密钥泄漏断言保留。所有红测日志保留，不改原业务样本/评分。

最终根typecheck/build/lint已通过（11既有警告），源码最后改动在这次根构建前完成，之后只改测试预期/文档。最终全回归仍须检查：session33165，日志 `quotation-context-regression-verified.log` 与随后integration；不能按预期309项提前报通过。前两次失败在 `quotation-context-regression-first.log`/`quotation-context-regression-tool-count-fail.log`。root检查session5919已终态。单文件初测另有targeted/final日志。

已构建未部署镜像 `globalcrm-rehearsal-server:quotation-context1`，ID `sha256:f9eac49f14a9fb433b13bad4f769b49f2b87bda14e9b96397f9f794412abc777`；Node22.23.4断网只读验证新schema/模型/明细币种已过，pin `quotation-context-image-pin.json`、脚本 `quotation-context-build.cjs`。原18126仍ai-runtime1，不可用其运行结果冒充新后台。接下来拟做仅API验收侧车（18128已只读查空闲，仍应启动前复核），新库从当前合成库原100次配额完整复制、禁Worker；必要时仅短暂静默18126克隆并finally用ai-runtime-start.cjs --resume恢复，原18124用户当前使用、R8绝不动。尚未写clone/start/API/恢复/回退脚本，未创建该侧车，不根据端口或文件猜存活。

原正式模型配额UTC日11/30的100次/388409token，未加额/删桶/造新副本刷模型；预定副本仅原样备份做后端API/恢复，不能用其绕过额度。正式模型与真实浏览器/原UI接入、报价草稿仍待完成。继续全局受控操作/三策略/自动偏好/定时早会、相似成交大库/尾延迟、报价50条UI先出图、独立三品牌/真实渠道/试点、最终联合/匹配长稳/生产审批。原71分与目标active不变。R8最后00:38为746探测/75已对账，仍只覆盖c4201f2。

## 当前接续 · AI运行统计已修，继续报价上下文与原待办

分支 `feat/globalsite-ai-runtime`，应用 `6aa9925ae1fb2bfb26cd4e2f355763f7793b653d`，接续605aa11。[本批八项证据](ai-runtime-usage-evidence.md)。原71分/生产暂缓/总目标active，Web及所有未获批UI不动。

18126同入口/容器/合成库不换，镜像 `globalcrm-rehearsal-server:ai-runtime1`，ID `sha256:09181c46f8e5bb525e4543c9522e9c06fe5bdd08eca8792730f1fa80a86da56a`。900API/244Web/6解析文件、Linux JS/锁及29包Python核对，回执 `ai-runtime-frozen.json`。原R13 pin保留，新增 `ai-runtime-image-pin.json`；启动/切换/恢复/回退/冻结脚本为 `ai-runtime-*.cjs`，仍操作 `business-answer-preview-latest.json` 所指18126，不能再用旧R13启动脚本换回旧制品。

291个不同检查（208相关/安全/健康/模型/流式+83集成）及根三检通过，11既有lint警告。真实HTTP已证明失败仍记2读取、已知模型用量0；幂等回读同一失败消息、不重复读取。已知生成/重整/核查用量计入运行总计而不重复结算；晚期结算失败复用同一回复。底层账务写入不明需核对，未知模型用量不猜。测试4个新场景已含208中，不重复计数，原答案/阈值/评分均未改。

当前正式模型原配额仍UTC日2026-11-30的100次/388409token/预留0，最早北京时间08:00新日；本批只跑限额失败HTTP，没有新的模型质量通过。HTTP脚本登录资料只在内存中，既有POST成功码201，脚本初次错误预期200已按原契约纠正，应用未改。证据 `ai-runtime-http.json`/`ai-runtime-recent-runs.json`；不反复刷12组、不提高限额/删桶/重建副本。

恢复114集合/10636文档/716索引与6附件差异0，实际ai-runtime1→companion5→ai-runtime1，13集合摘要差异0、非草稿发送0。回执 `ai-runtime-restore-receipt.json`/`ai-runtime-rollback.json`，session27509已终态。companion5回退缺新AI保护/统计，暂停相应功能。私有bundle恢复回执由 `ai-runtime-code-backup.json` 定位，不公开推送。

下一步报价上下文：现AgentContextType/验证仅global/customer/mail，routeContext只识别客户/邮件；先确定兼容契约及绑定当前报价的后台，保留原桌宠布局。受控自然语言/三策略/自动长期偏好/定时早会、相似成交容量/尾延迟、报价50条及相似卡先出图、AI结论边界/正式模型/邮件全局追问、三品牌人工/真实渠道/试点、最终统一候选联合回归/匹配长稳/生产审批均保留。

用户刚询问整体完成度，已用大白话说明基础业务首轮/15人工作台/页签完成，AI仍部分，最终整体验收未完；不把71分当开发百分比，也不报无依据的85%。原R8采样240064/观察280380已宿主只读确认存活，00:17为725探测/73已对账，最早12:13:28满24h，仅覆盖c4201f2，不动进程。原18124用户正在使用，勿切换其页面或重启。

## 历史接续 · R13，以上述ai-runtime1为准

分支 `feat/globalsite-ai-answer`，应用 `c36b3ab32233ee58564f9e4d865071b92f523988`。[最新八项证据](business-answer-followup-evidence.md)。原71分/生产暂缓/总目标active，用户认可桌宠无需重问；本批Web不改。

18126 `http://ai-check.localhost:18126/`、`globalcrm-answer-browser`、库 `cdlm_answer_preview_1796052781184`，镜像 `globalcrm-rehearsal-server:business-answer13`，ID `sha256:4ac9aaf12b06594007368bab4d5e98951e0c7dbd21711b787ab63bb6f30e6221`。900API/244Web/6解析文件及Linux JS/29包Python已固定，回执 `business-answer-frozen.json`。18124/R8/生产不动。

根三检与287项（204相关/安全/健康/流式/模型+83集成）通过。首次宿主/测试基础设施失败日志保留，确认孤儿测试后仅清理其PID281328；Node直写日志+test-concurrency2最终完成，原内置性能标准未改。四个无核查器Mock收紧为失败断言，原权限/去重等保留。两套正式模型封存题目/答案/评分不变，R11字段12/12不冒充R13最终通过。

R12真实同题复现后安全码为BUSINESS_ANSWER_UNVERIFIED、读取0，定位模型沿用旧聊天却无本轮CRM证据。R13为同客户对话刷新上轮本地读取请求，重查原权限和版本、不复用旧快照，不重放外部网站/解析/异客/写操作。失败消息/运行和幂等回读如实记失败。真实R13同题已有客户/报价两笔成功读取，随后原限额拦截，仍未通过最终模型验收。证据 `business-answer-r13-reads.json`、`business-answer-r13-browser.json/.jpg`；CUA tab19 markHandoff，viewport已reset，最后browser-complete已发，tab18不动。

UTC日2026-11-30原配额100次/500000token已用100次/388409token、预留0，最早北京时间12月1日08:00新UTC日恢复。不能提额度/删桶/另建副本规避；先继续无模型后台工作。下一次复验针对已定位根因，不反复全刷12组。R13失败分支运行统计仍会丢计数，实际两读取以AgentAction为准，另列待修；回答重复/内部代码/超范围结论、邮件/全局追问和刷新预算体验也仍待验。

R13独立恢复114集合/10622文档/716索引、6附件差异0；实际R13→companion5→R13，13集合摘要差异0、非草稿发送0。回执 `business-answer-restore-receipt.json`/`business-answer-rollback.json`；session62998已终态，不再poll。companion5回退须暂停新AI能力。私有bundle恢复回执由 `business-answer-followup-code-backup.json` 定位，不公开推送。

继续报价上下文/受控自然语言、三策略回复、自动偏好/定时早会、相似成交大库/尾延迟；报价50条和相似卡UI先出图。三品牌人工/真实渠道/试点、最终联合回归/匹配长稳和生产审批保留。原R8运行号 `ee393ff5-0a9d-4288-b7e9-4a6732d1a9e9` 00:02为710探测/71已对账，最早12/1 12:13:28满24h，仅证明c4201f2，不动进程。

## 历史接续 · R11，以上述R13为准

分支 `feat/globalsite-ai-answer`，应用 `c93fc87c0ea268cd229ade5b9874b564a2e61fdd`。原71分、生产No-Go、总目标active。用户已认可柯基接入；只修后台，不重复问同一UI，18124、R8和生产不动。[本批八项证据及失败](business-answer-evidence.md)。

体验 `http://ai-check.localhost:18126/`，容器 `globalcrm-answer-browser`，合成库 `cdlm_answer_preview_1796052781184`。镜像 `globalcrm-rehearsal-server:business-answer11`，ID `sha256:9eab607f249bdd3219d9e7c324fc4d70f1b32dcb99cae13ed52966084968fe0e`。900API/244Web/6解析文件、29包Python及新增Linux JS依赖/锁文件已对照当前构建和应用固定，回执 `business-answer-frozen.json`；固定的是可追溯整改版，不是完工或发布。

根三检及281个不同检查通过（184相关/安全/健康+83集成+14模型协议/流式/配置，23计划测试已含184）。DeepSeek两组封存字段断言各6/6，但人工读答仍有重复、none/manual和结论超范围，模型核查放行不代表验收。R10原4/6失败、R11两组6/6及原始计划/核查已固定本机 `business-answer-{live,fresh}-r{10,11}-result.json`，不得改预期/reseal或借最好一次称全部通过。

R11真实网页首轮最近两份报价表通过、收起重开保留、390px DOM无溢出；真实追问一次“没有完成资料核对”，未通过。`business-answer-r11-browser.json`及`business-answer-r11-browser-failure.jpg`保留失败；`business-answer-r11-browser.jpg`是同一对话向上滚动后的首轮表格。手机截图接口有缩放留白，不能称该截图证明视觉合格；DOM数据另留。CUA已reset viewport，tab19 markDeliverable，browser-complete已发，tab18和其他用户页不动。Ego输入不送达已查，不循环。登录资料在 `history-current-test-login.json`，只入内存不输出密码。

下一步先补安全核查错误原因、定位多轮失败，不盲跑12组。原日100次/500000token未改，最终网页后96次/382435token/预留0，余量4次。不得删配额桶、提高额度或重建副本规避；先做不依赖模型的后台修复/回归。原测试库/R7额度耗尽证据保留；SHA和恢复脚本见证据，--rm后恢复原封存字节，不重新生成。

恢复114集合/10614文档/716索引及6附件差异0；实际R11→companion5→R11，13个业务/Agent集合摘要差异0、非草稿发送0。回执 `business-answer-restore-receipt.json`/`business-answer-rollback.json`，session31468已终态。companion5只有数据兼容、缺新问答能力，回退暂停受影响AI。实际LinuxNode22.23.4、Python29包保留；未读写server/.env/server/uploads。

所有旧待办继续：报价上下文/受控自然语言、三种有依据回复策略、自动偏好/定时早会、相似成交80候选/24k边界与尾延迟、报价50条可达性/相似卡UI先出图、三品牌人工/真实渠道/试点、最终联合回归/匹配长稳、生产单独审批。原R8运行号 `ee393ff5-0a9d-4288-b7e9-4a6732d1a9e9`，23:47为695探测/70已对账，最早12/1 12:13:28满24小时，仅覆盖c4201f2，不干扰进程。

## 历史接续 · R4时状态，以上述R11为准

当前分支feat/globalsite-ai-answer，从f5518d8继续，代码和package锁尚未提交；[本批发现、实际失败、当前方案和收尾](business-answer-evidence.md)。18124桌宠版不变。新18126仅独立合成库cdlm_answer_preview_1796048425633，globalcrm-answer-browser，域名http://ai-check.localhost:18126/，防止Cookie串到旧版。CUA重置后iab编号变为1，tab19已登录并留报价场景；原tab18和其他用户页不动，Ego失败不重试。

原六场景SHA8a531cce1f06a0fe25308c34190ec8e32d1430b0d917ec8193c9d6bf6fc3a542未改，R1=1/6、R2=4/6、R3=2/6，失败回复和每段核验均保留。R3已固定镜像bbd5b609f8e6254632cff4c3a66b3b3a4464408988d41c44575bafaef42a7b4d。正确内容/标题拦截、JSON抄写偏移、遗漏客户身份已定位；自由生成又混淆公司/联系人及自行补结论，不能用重复碰运气达标。

当前R4代码让AI选来源和字段，服务器取事实值并生成既有Markdown，解释仍核查；未知来源/原型路径/非标value拒绝，多个客户不能冒充一个。原SSE阶段、受控草稿、Mock和语言转换保留。161项相关回归已通过，但实际模型/浏览器/恢复/回退/冻结/提交/私有备份待补，不能称完成。business-answer-build-r4.cjs已准备，必须等最终根构建完再build；runtime3包含package与lock元数据。build后business-answer-start.cjs --upgrade仅换18126；每次--rm重建后运行business-answer-restore-seal.cjs恢复原封存文件（校验固定SHA），再business-answer-live.cjs run。之前结果先另存rN文件，不能覆盖失败。最终制品对照必须包含新Linux依赖；不能用旧根typecheck证明新代码。

原R8采样240064与观察280380已用宿主权限核实存活；22:34为622探测、63写/62已对账，最早12/1 12:13:28满24小时，只覆盖c4201f2。原71分/生产暂缓/全部旧待办保留，目标继续active。

## 当前接续：桌宠本批技术验收完成，继续AI回答与原遗留

应用9dfb48aec20a566582714e1d79aada36fc7f7351，分支feat/globalsite-ai-companion；[本批八项证据、失败和剩余](crm-ai-companion-evidence.md)。用户已批准18118柯基，真实隔离体验 http://work.localhost:18124/ ，CUA iab ID2/tab18留在Linden真实草稿对话，已markDeliverable并browser-complete。使用原GlobalCRM-Daily-Work-AI/deepseek-flash，不重配密钥；真实Northstar/Linden任务均awaiting_review，合计非草稿邮件0。原页面、导航、今日工作与页签不改，正式生产和其他候选不动。

最终companion5镜像sha256:7c2087a4c43595057bf23d158fc146341bfb780b49a18ce0009a93f5d815c40c，库cdlm_companion_preview_1796044138938；890API/244Web/6解析文件与构建和提交逐一核对，29包锁通过。根三检及255个不同检查通过，11既有lint警告。已修本轮引入的轮询清空循环；实际准备任务前后任务GET24、草稿GET26、429为0，原600/分钟未改。新会话问题不消失、重开滚到底部、拖动/键盘/隐藏及390小屏实际通过；该账号仅Genesis，未声称三品牌浏览器验收。

114集合/10412文档/716索引及6附件独立恢复零差异；实际新版→parser-runtime2→原固定新版，13个业务/Agent集合零差异。旧版有原AI缺陷，回退须暂停受影响AI；不要说功能等价。冻结/恢复/回退/请求计数回执均companion-*，应用私有bundle恢复/fsck通过，定位companion-code-backup.json。运行/检查session均结束，不再poll旧session。Ego空间5为代理创建的失败输入验证页，用户空间0和其他原页面不动。

下一步先修实际内部问答partial及核对后表头消失的问题，不降低核对或改样本；再补报价上下文、真正三业务策略、长期偏好和定时早会、相似成交大库/尾延迟/界面及原全部遗留。报价列表50条问题先出图审批。三品牌独立人工复标、真实渠道及试点签认仍无资料，不阻塞技术整改。原71分/生产暂缓不变；R8的c4201f2独立长稳21:58为586探测、59/144已对账，最早12/1 12:13:28满24小时，不覆盖桌宠新代码。

## 最新接续：附件镜像已冻结，桌宠具体交互已批准

当前feat/globalsite-parser-runtime、应用6cdf4846c72e6637cac05572b19a498068bf91e7。18122最终parser-runtime2、镜像sha256:b3dfb6a48932be3e01d9800a64e40e87234a7c383e05322b05ecf4d7507d9060，基础业务源码仍1ea52c1。完整29包requirements.lock、固定Python基础镜像和原OCR/分词器核验；`.cache`/`__pycache__`排除，普通核心镜像不变。[本批八项证据](parser-runtime-evidence.md)。

根三检、集成83/安全22/健康5/容器3通过，11既有lint警告不变。首次并发两个测试文件退出，定点35及原完整集成重跑83通过，未知根因/旧失败保留。首次镜像只锁直接依赖的遗漏已修，旧镜像/证据为parser-runtime1-*。最终镜像断网1GB/1CPU六格式及两项拒绝通过；正式deepseek-flash+候选Worker+Linux附件+HTTP三场景3/3（12:54:18 UTC，已知合成技术场景，非独立业务盲测）。脚本qty/rfqId误写按既有契约纠正，非应用改标准。

最终640件核价采纳、重复同单、刷新回读通过；114集合/10348文档/716索引与六合成附件恢复零差异。实际新附件镜像→原full-context3→固定新版，八业务集合、三规格及核价关联零差异；旧镜像没有解析器，回退需暂停新增附件分析。888API/242Web/6解析文件逐一核对，parser-runtime-frozen.json；私有bundle恢复/fsck通过，code-backups/6cdf4846c72e-Dbx9dS/receipt.json。原始证据均在忽略目录parser-runtime-*，18122独立parser-runtime-uploads；未公开推送，禁止server/.env/server/uploads及生产变更。

用户最新明确答复“认可，按这个继续开发”：批准18118 awesome-codex-pet风格柯基与其具体动态交互。下一批直接接现有真实AI，不重复索要同版批准。原型仍无真实AI，素材MIT来源见crm-desktop-pet-design.md；同一会话/权限/确认链，顶栏同入口，保留拖动/隐藏/当前对象/流式反馈，不改变原导航和页面。下面“桌宠待认可”均为历史。

现有“三版草稿”只是完整/简短/知识库版，三种不同业务策略仍未完成。相似成交80候选/24k边界、尾延迟/界面/独立复标，偏好/早会/全局AI和全部旧缺口继续；原71分/生产暂缓不变。R8 ee393ff5-0a9d-4288-b7e9-4a6732d1a9e9采样240064/观察280380保持运行，20:55为523探测、53写/52对账；最早12/1 12:13:28满24h，不覆盖新代码。本批终端均已终态，无需poll旧session。

## 最新接续：完整来信/附件语境与段落引用已验

当前feat/globalsite-similar-deals、接续bd01ae9，本批应用提交1ea52c138cfc1a60555c726ffb639c93ed97b55d。新增私有inbound-comparison-context服务，Worker共用附件解析并加密完整来源缓存；默认字段隐藏、绑定组织/项目/来源/预览/任务，不改旧DTO。相似模型带主题、正文、附件全文，缺失/超长拒绝静默截断；模型送前后复查权限及候选。取消请求区分confirmed/excluded/unclear，出处改为原文段落编号，未增加语种或样本特例。[本批八项验收](inbound-comparison-context-evidence.md)。

根typecheck/build通过，161项检查已通过（相关21、真实附件解析4、集成83、安全22、健康5、规格10、工作台16），lint保持11既有警告0错误。本机解析venv原Python基础路径失效，标准升级到同版本已安装3.12.14，固定依赖/OCR/tokenizer核验没改；真实解析4/4，失败日志保留。未读写server/.env/server/uploads。

正式模型最初12为11/12（取消未误选但状态不清），完善后曾12/12和新6/6；加主题后的复验新6又5/6，西语取消出处无效、无误选。三次定点均过，不称旧偶发根治。改原文编号后最终原12/12、新6/6，额外错误匹配0，证据similar-context-official-live.json和similar-context-fresh-official-live.json，finishedAt分别12:32:22及12:33:07 UTC。91389、11451等执行session均已终态，不再poll。旧5/6文件和原始诊断保留，不改样本/答案/出处标准；这些是合成技术场景，不是业务独立盲评。

独立18122最终测试容器globalcrm-context-browser、库cdlm_context_preview_1796041169277、镜像globalcrm-rehearsal-server:full-context3，ID sha256:e71462450cd27ae9f1e707f1c8559794f87a7a7d06745b32672a5b83f16fe8f0。实际新→旧similar-deals2→新、八集合零差异及私有密文保留已验证，独立恢复114集合/10292文档/716索引零差异，以similar-context-switches.jsonl、compatibility/restore最终回执为准；不能混成生产语料或正式拓扑验收。18122尚无Linux解析器：正文正式模型HTTP通过（候选上限partial），真实附件+正式模型联合在一次性本机HTTP/内存库和锁定Windows解析器验证，不能称18122附件运行环境齐备。原18120/其他体验入口及R8不改。

最终运行888个API构建文件及242个Web文件与当前构建和应用提交逐一核对，回执similar-context-frozen.json；私有bundle已恢复/fsck核对，定位similar-context-code-backup.json所指回执。所有脚本/模型输出/截图和凭据仅本地忽略目录，禁止推送公开仓库。桌宠18118仍只预览，报价列表50条问题需先出效果图认可。下一步先完善预发解析环境、大库覆盖及三种有依据回复的后台，继续偏好/早会/全局AI和全部旧问题；界面待确认不暂停后台。原71分、生产暂缓及人工/渠道/业务独立复标门槛保留。原R8运行号ee393ff5-0a9d-4288-b7e9-4a6732d1a9e9在20:32为500探测、50/144对账，采样240064和观察280380本机核实存活；最早12/1 12:13:28满24小时，不覆盖新代码。

## 最新接续：相似成交后台R2完成本批技术验证

当前feat/globalsite-similar-deals，新增独立POST /api/inbox/specifications/:kind/:id/similar-deals，旧history/界面不变。正式模型使用现有GlobalCRM-Daily-Work-AI、deepseek-flash，密钥未输出或重配。查询扩展→原生分词/排序→匿名候选关系判断，事实从原accepted报价读取；回查操作者/团队、源、版本、价格、移客和回收。新增接口单独冻结。根typecheck/build/lint与148项通过。[本批八项验收](inbound-similar-deals-evidence.md)。

独立18120、库cdlm_similar_preview_1796038394529、镜像globalcrm-rehearsal-server:similar-deals2，镜像ID sha256:1578f20ce91939c6ea237addd4da9603da86da28bceffd351955a3838d13596c。应用提交9e3f8a4cd74b106510821e33a8ff7e0920096021，构建目录全部886个文件及Web242文件与运行栈逐一核对，回执similar-deals-frozen.json；私有bundle已恢复/fsck核验，回执code-backups/9e3f8a4cd74b-BsHp1n/receipt.json。原技术场景第一版7/12，整改后12/12；新封存合成9/9，无多选。它们是泛行业技术样本，不能称三品牌独立业务盲测。一万条噪声目标3/3，5.344/7.896/6.004秒，但partial/candidate_limit明确保留，不宣称全历史覆盖；原12场景最高17.978秒，不混用Agent首字门槛。

在18120实际做R2→history-current1→原固定R2，旧路由缺新功能404、新版恢复；原规格指纹和八业务集合摘要相同。独立恢复114集合/10270文档/716索引零差异，纯合成、不含真实附件或正式拓扑。已有日志和红测均保留；首个启动连接失败后先确认同容器存活/health200，再继续，没有凭观察超时重启。

CUA本次运行重置后浏览器编号变为1（iab），2是MCP Apps，不能沿用旧编号；以库存为准。临时tab17已关闭，原tab16桌宠预览及用户其他页面不动。实际网页打开B1来信、规格640件正常，正常标已读；报价页显示全部50条且无分页/搜索，已加入待出图的旧UI缺口，不能说列表全功能通过。新接口尚无获批页面，不伪称浏览器已操作相似卡。证据和模型输出仅本地similar-deals-*，API Key/密码不出日志或Git。

下一步先补相似比较完整语境：当前只传已提取产品字段，未涵盖来信拒绝条件/用途细节/附件约束，不能把21个品名场景当成已遵守全部买家要求；加通用来源上下文及否定/替代限制验收，不为样本加特例、不据历史价自动出信。随后继续大库召回与尾延迟、同卡三策略的后台事实/审批链、长期偏好、早会和原所有缺口；报价列表只先出几版沿用原布局的局部效果图，认可前不改UI。桌宠具体交互仍待认可。原R8运行号ee393ff5-0a9d-4288-b7e9-4a6732d1a9e9在19:58为466探测、47/144对账；采样240064、观察280380本机进程已核实存活，最早12/1 12:13:28满24小时；不覆盖新代码。原71分、生产暂缓及所有人工/渠道/独立复标门槛保留。

## 最新接续：指定项目桌宠预览，历史依据验收已补齐

用户明确用https://github.com/legeling/awesome-codex-pet这种桌宠。三个自生成形象停止推进，不再询问旧形象选哪个。新动态预览http://design.localhost:18118/（CUA tab16）保留原今日工作和顶部页签，暂选目录中的柯基原作者MIT包作示范；可点击、拖动、隐藏，设计工具切换5种使用状态。已实际浏览器验证动画、输入、固定示例问答/确认、Escape、隐藏恢复及拖动边界，错误日志为空。仍是原型，没有真实AI或CRM写入，具体交互待认可，应用代码不改。[设计、授权来源及实现边界](crm-desktop-pet-design.md)。此前18112三个精灵预览仅为已被替代的历史，不继续推进。新18118独立loopback静态服务，连接/API禁用，未停止或更换其他服务。

历史依据修复7984cb2已经完成独立18116（CUA tab15）整合验收：有效成交显示后，通过原报价服务撤回合成报价，重开规格窗后规格仍可见、失效依据消失。初次定位等待加载超时留证，最终以ready页面确认。小型合成库114集合/148文档/716索引恢复零差异；新→旧→新业务摘要零差异，但历史条数0/1/0，旧API重现缺陷必须保留在回退风险。应用API2文件和Web242文件制品摘要已核对，私有bundle已验证恢复。用户可体验http://quote.localhost:18116/，原18108/18106等不换。后文“尚未部署/验收”由此节更正。[本批验收](inbound-history-current-evidence.md)。登录文件留忽略目录，不输出凭据，不重跑一次性设密脚本。

原冻结R8运行号ee393ff5-0a9d-4288-b7e9-4a6732d1a9e9继续；最近2026/11/30 19:18:28为426探测、43/144批已对账，满24小时最早12/1 12:13:28，不能算到新候选。原71分、生产暂缓、语义相似成交、同卡多策略、长期偏好、早会及真实跨模块AI等未完成项保留。不能因桌宠样式待确认暂停后台，也不能把合成留出集当业务独立复标。当前分支feat/globalsite-similar-deals，上一文档提交b10efe8；本批仅补文档，不改应用。

## 最新：小精灵形象及CRM效果预览已准备，仍未批准

三个透明形象已由内置imagegen生成并复制到本机忽略目录，配原认可CRM界面的六状态静态演示。入口http://design.localhost:18112/sprite-ink-idle.html；顶端切换浅色小光灵/纸翼信使/深色小墨灵，底端切换平时/问它/回答/办事/处理中。只做预览，无真实AI或业务写入，不能据“小精灵”倾向自行开发。外观与交互仍待用户认可，不把任何旧AI浮窗当已批准。原真实候选18108及生产不变。

CUA tab14保留精灵预览；被否决的tab11/12/13已关闭，真实候选tab9仍保留。素材、原生成文件定位、提示规格和截图见tmp/upgrade-rehearsal/sprite-review-20261130/design-notes.md；三个PNG在command-review-20261130/static/sprites，均未入Git。functions cell453已结束，不再wait；store里的crmSprite_*只供必要复用，勿打印base64。

历史依据修复已提交7984cb2，136项及根检查通过，私有bundle恢复核验回执code-backups/7984cb220ac6-s6QvUv/receipt.json。它尚待下一整合候选的浏览器/回退验收，语义相似成交仍未实现；不要遗漏或误标全部完成。继续全部原AI/业务缺口，精灵UI等待认可期间后台不暂停。

## 最新反馈与当前工作：小精灵方向；历史依据核对已修

用户再次否决assistant-review-20261130的全局浮窗方案，认为与原助手无区别且不好看，明确倾向“小精灵”。不能把此前任一AI方案视为批准，也不能直接实现精灵。下一步先用imagegen生成几种精灵形象，放入现有CRM效果图给用户看实际大小和使用状态，认可后才开发；这是CRM内组件，不能误用ChatGPT宠物服务。今日工作台及顶部页签原批准不变，生产不变。

当前feat/globalsite-similar-deals从063a9d1接续。扩展相似成交前，真实HTTP复现历史报价撤回/改动/移客后，缓存仍显示旧依据；已补读取时权限、项目、本客户、accepted状态、版本和数量核对。136项及根检查通过，无AI新调用或UI改动。[证据与仍待整合验收的边界](inbound-history-current-evidence.md)。本批尚未部署新候选或完成浏览器/回退验收，不能记最终完成；语义相似成交仍未实现。

精灵生成在functions运行cell453：三个透明背景形象（light/paper/ink），结果存crmSprite_light/crmSprite_paper/crmSprite_ink，生成工具会返回本地路径提示。不得输出base64。随后复制到忽略目录并制作只读原界面效果图；没有新AI界面应用代码。旧prototype仅供历史留存，CUA tab13需由新精灵预览替代或关闭，原真实候选tab9继续保留。

## 用户最新反馈：全局AI两版均否决，不能据此开发

用户明确否决18112的A浮层/B指令页签，认为普通且定位不对。需求是整个CRM随处可用的全局AI入口，业务员在任何页面能提问、也能便捷执行业务操作，结合正在看的内容。不要再叫“AI指令”或要求先进入独立AI页面。旧两版只留历史，不属于已批准UI；既有顶部业务页签及今日工作台批准不变。

下一次先重新展示从任意业务页面唤起、当前语境、就地回答/操作及结果回到业务的完整过程，不把换名字或换弹窗布局当整改。现有AI助手入口及当前页面为设计基础，不新增重复主导航，待认可后再实现。后台修复继续，当前新分支feat/globalsite-similar-deals尚未改应用代码；核对现有历史说明仅限本客户同产品，不能未改说明就塞入别的客户历史。任何扩展先守权限、已成交事实与现有显示语义。

## 最新：核价单多人编辑与转换事务已完成

当前feat/globalsite-rfq-concurrency，从d84491d接续。原updatedAt作打开时条件，保存/删除CAS且时间单调，转换先围栏、创建与关联共事务，复用原AI外部事务。147项、双网页冲突保留输入、680件唯一报价、114集合/143文档/716索引恢复与新旧读取通过。[细节及放行边界](rfq-write-preconditions.md)。

整合入口http://quote.localhost:18108/，rfq-guard1、globalcrm-rfqguard-browser，定位`tmp/upgrade-rehearsal/rfq-concurrency-preview-latest.json`。CUA tab9保留新报价，tab10纯测试输入还原后关闭。18106及其他候选不变；原布局不变，无迁移。旧客户端无条件兼容，旧API回退须暂停编辑/转换并协调全员刷新。

AI提交d84491d私有bundle已恢复核验，回执`code-backups/d84491dd7852-pAeAnx/receipt.json`。核价保护已提交551bfa1；运行镜像3个API文件及242个Web文件冻结回执为rfq-concurrency-frozen.json，私有bundle已恢复核验，回执`code-backups/551bfa135bc4-hHmVYe/receipt.json`。继续原AI响应、相似成交、三策略、偏好、早会和全局指令。原71分、真实渠道/人工、R8完整长稳及生产暂缓不变，不因长稳尚未满24小时停研发。

全局AI两版新效果图已基于原界面给用户：A快捷浮层、B独立业务页签，异步选择待回复，仅此AI界面待确认，不重复询问已认可顶部业务页签。只读预览http://design.localhost:18112/option-a.html及option-b.html，JPG和渲染源码在本地忽略目录command-review-20261130，尚无应用实现；CUA tab11/12保留。Ego截图桌面捕获超时，按限制未循环重试，实际用CUA默认1280窗口修正底部按钮和品牌换行后留图，原应用未改。原R8在18:35为383探测、38/144批已对账，第39批已写，继续进行。

## 最新：材料范围及多语言件数独立验收

当前 `feat/globalsite-spec-grounding` 从 `ba1c376` 接续。证据与RFQ转换共用件数单位表，模型选完整原文成分/等级，算法修订使旧未采纳预览失效、已采纳RFQ不动。无界面布局、依赖或迁移。[140项检查、正式模型、网页与恢复回退](phase4-spec-grounding.md)。

原固定15/15，新封存10封合成技术留出集32/32，错填/多填0，先存推理再揭gold。业务独立复标未做。新18106镜像spec-grounding1、容器globalcrm-specground-browser，定位 `tmp/upgrade-rehearsal/spec-grounding-preview-latest.json`。CUA tab8保留；网页680件、70%亚麻/30%棉→选商机→采纳RFQ→刷新一致，0外发。114集合/142文档/716索引恢复零差异，新旧读取预览ready/stale/ready，RFQ不变。

下一步RFQ多人编辑：旧模型versionKey关闭、无内容version，updateRfq读后save、deleteRfq读后delete；不能把Quotation保护算到RFQ。继续AI响应、相似成交、三策略、偏好、早会、全局指令完整清单，新增界面先出图。原71分、真实渠道/人工与生产放行不变。

原R8采样240064/观察280380核实存活，18:15为363探测、36/144批对账。最早12月1日12:13:28满24小时，仅覆盖原c4201f2。原18104/18100/18094及生产未动。模型配置仅取已授权隔离库GlobalCRM-Daily-Work-AI，不输出或推送密钥。

## 最新：补齐当前Web的报价跨会话版本保护

从 `7c8a735` 继续，当前 `feat/globalsite-quotation-concurrency`。原来只有服务端CAS，乙的旧页面在甲保存后仍可覆盖；现用打开时version的If-Match，在原权限校验后检查并原子保存。编辑、状态、审批、删除、批量均接入，冲突412保留输入。新GET ETag、条件写入和正反HTTP用例已单独冻结；原GlobalSite契约不变，无迁移，无新界面布局。[本批协议、147项验证和真实双网页证据](quotation-write-preconditions.md)

新隔离入口 `http://quote.localhost:18104/`，镜像 `quote-lock1`、容器 `globalcrm-quote-lock-browser`、独立合成库与目录见 `tmp/upgrade-rehearsal/quote-lock-preview-latest.json`。两个浏览器页面验证甲保存、乙冲突且输入保留，甲刷新不变。原18100页签体验版、18094及生产均未换。新→旧→新API读取报价、草稿、任务摘要一致，0外发。

**边界必须保留：**旧请求不带版本暂兼容，不能说旧网页/脚本已有延迟覆盖保护。上线前须刷新全部团队客户端；旧API回退需暂停写入并协调前后端版本。此放行要求不能被“数据可读”代替。当前候选已接入的入口均带版本，缺版本不猜测；不自动覆盖或静默重试。

本轮原R8记录于17:55继续前进，343探测、34/144批对账；同一原运行号仍需完整终态，不覆盖新AI/页签/报价候选。下一步继续AI规格材料范围和西语数量归一及原功能缺口，全局AI新界面仍先出图。所有已揭封样本只作回归，不改原评分/答案。

RFQ自身旧模型的versionKey关闭，未见内容version；后续要独立核查多人编辑，不把本次Quotation保护算到RFQ。已保留浏览器tab6的18104候选，第二个并发测试页已丢弃其纯测试未保存输入并关闭；18100原用户体验页仍保留。

## 最新：顶部统一页签已经实现并隔离验收

应用已提交为 **`cd37669`**，工作树已检查干净。私有bundle已独立恢复并核对提交/树，回执 `tmp/upgrade-rehearsal/code-backups/cd37669afe73-96qvZ7/receipt.json`，bundle SHA-256 `14b60f0343db96a58bdf623eb797e19f73d8ab96f2fff058fc93d8eb6b922e25`。本地冻结网页逐文件摘要另见 `workspace-frozen-receipt.json`。17:42再次确认原采样240064/观察280380均存活。正式生产始终未变，没有公开推送。

当前分支 `feat/globalsite-business-tabs`，AI修复先提交 `68dd050` 且私有bundle恢复核验通过。用户已认可方案1效果图，本批应用实现可在 **http://work.localhost:18100/** 体验；用户尚未验收新应用，不能把设计批准当业务签认。原18094及生产不变。[本批说明、126项检查、实际业务、权限与回退证据](upgrade-business-tabs-evidence.md)

真实浏览器已打开今日工作+3客户+邮件+报价，切换保留邮件/任务笔记，关闭未保存邮件有提醒，存草稿/报价/任务并刷新回读通过；品牌位置隔离，临时转交后缓存页被拒绝且负责人已恢复。新→旧→新Web实际演练完成，最终恢复新制品；截图及原始回执只在 `tmp/upgrade-rehearsal/workspace-*`，新独立合成库 `cdlm_business_tabs_1796029822137`。浏览器保留 tab5 的页签体验版，原用户18094页未改。

本批无后端结构和接口变更。独立React root+公开MemoryRouter保活；跟进/附件/报价store按页面隔离，管理凭据页不缓存。只存安全位置元数据，正文和未保存表单不入浏览器持久存储，强制刷新只能恢复已保存内容。最多16页，隐藏页发送快捷键停用。原多用户同时改旧报价的覆盖风险未解决，不得声称本批同对象页签去重等于跨会话并发保护。

17:39北京时间原R8运行仍记录前进：327探测，33/144批已对账，客户/报价各792、询盘528、邮件264。沿原运行号继续，不覆盖新AI或页签制品。下一批先补报价并发保护与旧AI规格缺口，随后按完整路线图推进；全局AI新界面另出图，不重复询问本次已批准设计，不遗忘其他旧任务。原71分及生产暂缓不变。

## 最新接续：方案1已批准，AI正文修复完成本批验证

当前 `feat/globalsite-phase4-ai-closeout`，接续 `3259765`。用户最新明确选「方案1：顶部统一页签」，覆盖本轮已展示的统一页签及双页并排，下一批直接实现，不再要求同图确认；下面历史“页签仍待确认”已被本节取代。全局 AI Command 新界面另出图。18094已认可工作台不换制品，生产不动。

本批来信HTML-only、Unicode实体和普通通知误建议输单已修复。最终361项回归及根三检通过；独立模型HTML固定回归从7/15到13/15，多填1，材料范围和西语件数仍未达标，不能改金标。另3通知有效返回，普通通知保留阶段。实际浏览器HTML正文提取→采纳RFQ→编辑读回通过，0外发。[说明及证据定位](phase4-ai-input-repair.md)。原71分和未决项不变。

新隔离入口 `http://ai-review.localhost:18096/`，容器 `globalcrm-ai-closeout-browser`、镜像 `closeout-html3`，只有规格Worker，无收发信及自动开发Worker。浏览器保留AI体验页和原18094用户页。来源模型配置未改。恢复112集合34文档零差异，新→旧→新读取通过；旧版将新HTML规格标stale是兼容限制，不是数据丢失。

原R8长稳运行 `ee393ff5-0a9d-4288-b7e9-4a6732d1a9e9`，本轮核实采样240064/观察280380存活；16:48时28/144批已对账，最早12月1日12:13:28才满一天。继续查最新报告，禁止重启原栈。它不覆盖本批AI修复与后续页签。测试、模型回执及恢复脚本均在本地 `tmp/upgrade-rehearsal/closeout-*`，不得公开推送。

## 用户已确认本批体验 · 2026 年 11 月 30 日

用户最新回复「可以，批准了」，已接受今日工作台本批交付及当天固定同15人、失败不补位的规则。被确认的应用提交为 `e41f299`，入口 `http://localhost:18094/`。无需重复索要这一批的体验确认；不得据此认为生产发布、原Phase 4全阶段或其他UI方案已获批准。下一批仍先做业务页签与并排工作区的多版效果图。原AI缺口、长稳、真实渠道及人工签认保持原状态，继续按路线图推进。

## 最新交接：今日工作台已实现 · 11 月 30 日

用户已认可 **B「名单与详情同屏」**，并确认：自动开发与人工共用当天固定 15 人，失败当天不补位、次日安全重排。无需再问数量或是否固定。A 未选，C、业务页签及全局指令入口仍须设计确认，不改其他界面。下面“设计待确认/未修改界面”的历史描述已被本节取代。

当前分支 `feat/globalsite-daily-workbench`，基线 `f9836fe`。新入口 **[http://localhost:18094/](http://localhost:18094/)**，Compose `globalcrm-sales-work`、独立库 `cdlm_sales_work`，虚构客户、邮件 mock、活动关闭。正式模型 `GlobalCRM-Daily-Work-AI / deepseek-flash` 已从原隔离候选安全配置并实测。使用 localhost 防止 Cookie 串到旧 127.0.0.1:18092。旧候选与生产未改，没有公开推送。

普通销售首页为今日工作，原概览保留 `/?view=overview`，管理员首页及侧栏未改。新 tenant 模型、接口及迁移 034；Worker 和人工同步共用原子每日名单。真实失败留复核，容量拒绝不计失败；完成/下一笔任务事务化、延期保留 originDay、转交后旧负责人无权访问。原外部契约和快照不变。

固定名单、人工及原自动开发 38 项通过，集成 83 项通过；安全、健康、迁移及主流程同批通过。根 typecheck/build/lint 通过，11 条既有 lint 警告。首次全回归因启动目录错误导致一项契约文件相对路径失败，已从标准 server 脚本原样重跑 83 项通过，没有修改快照，失败日志保留。实际浏览器复验 15 人、复核提示及失败后继续保存、桌面双栏、手机无溢出且新按钮至少44px；此前正式模型/采用、延期/完成/历史、跨品牌及英文证据仍保留。

最终并发保护版新库标准恢复 **114 集合、128 文档、16 任务、24 历史事件，内容与索引零差异**。兼容回退保留 15 人名单、1 条复核及16任务，旧客户可读写，原库不变。读 `daily-data-restore-latest.json`、`daily-rollback-check-latest.json`，不要覆盖旧回执。回退必须识别034且保留固定名单；禁止删账本绕过原旧API的未知迁移拒绝。完整制品、操作清单和本地证据见[本批说明](upgrade-daily-work-evidence.md)。

原 R8 连续测试 `ee393ff5-0a9d-4288-b7e9-4a6732d1a9e9` 未重启/换镜像，不覆盖新工作台。读 `final8r2-soak-status.md`，最早12月1日12:13:28才可能完成，不拼旧窗口。原AI偶发错误、规格/性能门槛、三品牌人工盲评、真实渠道及业务签认继续保留，原71分不变。

## 最新接续要求与本轮状态 · 2026 年 11 月 30 日

**用户目前满意现有整体界面。今后任何 UI、布局或交互改动，先提供基于当前界面的几版高质量效果图，收到明确认可后才能开发。** 不得依据早前“自主推进”或下文的样板计划跳过本要求。原遗留问题继续处理，生产环境保持原状。三张设计 A/B/C 位于[路线图顶部](upgrade-roadmap.md)，均为待确认虚构预览，本轮未修改应用界面源文件。原 18092 预览已仅启动其既有容器，沿用 `phase4-ui13b` Web 与 R8 API，没有替换制品。浏览器保留任务空间 2 的候选首页给用户；再次操作前按浏览器技能重新接管，勿盲用旧句柄。

旧 R8 长稳 `797c3c48-f554-4c15-b52b-1104872cc7e1` 已按原报告器登记中断，48/144 批已写且已对账；不能沿用旧“进行中”印象。原日志保持不变。主机无已确认的对应重启或睡眠证据；Docker 在 11 月 30 日 10:06 左右重启，不能据此解释当天 00:30 的记录中断。

未更换原 R8 制品，11 月 30 日北京时间 **12:13:28** 在同一隔离栈重开完整一天测试：`ee393ff5-0a9d-4288-b7e9-4a6732d1a9e9`，主机进程 240064；最早 12 月 1 日 12:13:28 才可能完成。新观察器进程 280380，脚本 `tmp/upgrade-rehearsal/final8r2-observe.cjs`，[新状态页](../../tmp/upgrade-rehearsal/final8r2-soak-status.md)与 `final8r2-soak-terminal.json` 单独输出。先检查进程与新日志是否前进，再运行 `node scripts/rehearsal-soak-report.cjs ee393ff5-0a9d-4288-b7e9-4a6732d1a9e9`；不要重复启动或重置容器。该证据只属于原 R8 后端及 Web，不覆盖待确认的新设计。

后台优先核查 Q05 来信格式失败及已有模型输出兼容性证据。先前同输入恢复成功仅说明可恢复，不能证明首次错误已根治。原已揭封样本只能作诊断/固定回归，正式验收仍需独立样本。新每日安排、页签及全局指令没有宣称完成，旧功能缺口、人工作业和生产放行项均见路线图，不因等待界面确认而遗忘。

本轮三封已知问题来信各完成两次正式模型诊断，六次有效分析均无结构异常、没有发信或改客户状态，偶发失败未复现，仍保留为未解决。首次 Q05 用错诊断账号得到的两次 404 另留档、不算模型失败。详情和本地回执见[验收补充](phase4-acceptance.md)。当前只改项目文档，没有改应用源代码、部署制品或解析标准。

## 最新补充需求 · 2026 年 11 月 30 日

用户新增四项要求，详见[路线图顶部](upgrade-roadmap.md)。一，浏览器式业务页签，能同时打开三个客户、一封邮件、一份报价，支持两个页面并排和恢复工作位置。二，系统显示真实工作进展，任务、消息、保存、AI 执行与失败均有清晰反馈。三，优先为在用团队补上每个业务员的今日客户开发安排、客户研究、针对性人工开发、成果记录、延期及任务历史，衔接系统自动开发。四，全局 AI Command 指令入口，客户、邮件、报价和任务场景内也可直接调用。

第一批交付改为今日工作台与客户任务详情，界面样板同时展示页签、双栏和 AI 指令的整体布局。人工任务依据其研究或实际跟进成果完成，自动发信记录提供背景。名单先按名下客户、已分配线索、约定跟进和主管安排设计，每日数量与分配规则待业务确认。每页签和 AI 动作绑定所属品牌及具体对象，现有前端的全局项目上下文需要在隔离原型中验证。新需求目前已纳入规划，功能待实现；生产发布仍由用户明确审批。

## 下一轮安排 · 2026 年 11 月 30 日

此前用户要求规划开发并改善体验，新增需求已将首批范围改为今日工作台与客户任务详情。最新要求明确保留现有整体样子，因此先展示基于现有界面的几版效果图，明确认可后才开发可操作版本；其他页面也分别确认，不直接推广全站改版。整体执行顺序以[路线图顶部](upgrade-roadmap.md)为准。两份原报告的剩余任务继续保留在路线图和审计矩阵中。

北京时间 11 月 30 日 10:42，原 R8 报告器判为中断，最后记录停于当天 00:30，479 次就绪探测，48/144 批已写且已对账。此前六组日志也在 00:30 前后停止，原 R8 测试和观察进程已查不到，原因待核实。旧状态页的“进行中”已过时。本次按规划要求做只读核查及文档更新，后续先查中断原因，最终版本须完成自己的连续一天测试。

## 沟通习惯与本轮反馈

用户明确要求后续交流使用大白话。先直接回答问题，少用缩写、编号和专业词；必须提及时当场解释它对实际使用的影响。进度说明讲清楚做成了什么、还有什么问题，避免用测试数量和内部版本名代替业务结果。

用户认为本轮主要新增了业务功能，视觉感受与旧版接近，操作体验提升有限。本轮复评已将体验和视觉各记为 65。用户准备基于当前版本重新构思打磨方向，后续接续时应带上这项反馈。北京时间 11 月 29 日 23:22 核查有六组稳定性测试仍持续写记录，分别为当前 R8 和五个历史版本；当前 R8 于当天 16:32 开始，预计 11 月 30 日 16:32 满 24 小时。后台稳定性测试状态以原逐笔报告为准。

## 当前体验入口 · 11 月 29 日界面整改

最新同口径复评为 **71.0/100**，已写入[当前验收报告](phase4-acceptance.md)。本轮只读复查了桌面主要模块、原 PI、手机布局及语言切换。明确遗留为手机小控件、会话页标签沿用邮件标题、中英混排、原 AI 与功能缺口。上轮 R8 的 74 分作为历史记录保留。原长稳继续等待完整终态，业务复验和生产审批待完成。

18092 当前使用 `phase4-ui13b` Web 镜像和原独立预览 API，沿用 R8 候选数据和 Worker。上一个 Web 容器已停放在 `phase4-ui13-web-previous`。18090 对应原冻结 R8，见下方长稳窗口。消息中心默认进入邮件，工作区两个入口为邮件及 WhatsApp 与平台，官网询盘和草稿位于邮件文件夹，处理队列已按业务反馈撤下。其他业务同级。重复设置页已撤下。下次会话先查[业务反馈和本轮实测](phase4-acceptance.md)，业务复验等待用户。隔离部署脚本为 `tmp/upgrade-rehearsal/ui13b-preview.cjs`，本轮浏览器证据以 `ui13-` 开头。Q71 草稿重开沿用 `ui11-workflow.json` 的记录并已再次验证。

## Phase 4 当前交接 · 冻结候选 R8

本地分支 `feat/globalsite-phase4-final`，应用标签 `phase4-final-20261129-r8` 指向 `c4201f2`，独立候选 `phase4-final8` 使用 18090。先查[实时状态与逐分钟记录](../../tmp/upgrade-rehearsal/final8-soak-status.md)。原验收命令为 `node scripts/rehearsal-soak-report.cjs 797c3c48-f554-4c15-b52b-1104872cc7e1`。本机观察器将终态写入同目录 `final8-soak-terminal.json`。完整 24 小时、144 批均对账、容器身份稳定和原报告器所有断言通过后，方可登记该项通过。18088 的 R7 对照及此前四个窗口分别留存。

技术证据、74.0 分口径、已测与待签事项见[本版验收报告](phase4-acceptance.md)。36 封技术样本已揭封，后续只作固定回归。三品牌另有九封供业务独立标注。用户可直接使用[人工验收操作单](phase4-final-uat.md)；不在聊天或 Git 中传递凭证。

## 历史交接 · R6

**本轮上线裁决为 No-Go，复评 73.5/100，原始目标 5/8。** 本地附注标签 `phase4-rc-20261129-r6-reply1` 冻结在 `60163d5`。续接时先读[冻结验收结论与遗留问题](phase4-acceptance.md)、[业务签认及未使用的后备盲样](phase4-business-acceptance.md)和[生产切换与回退方案](phase4-production-cutover.md)。16:04 的四窗口已对账 61、65、9、5 批；逐一检查下列运行号、心跳和最终窗口接续日志。

渠道盘点已完成，生产侧 8 个已验证启用邮箱、1 个启用 WhatsApp、物流配置为空；业务侧目前没有供应商独立测试资产。保留供应商待验项，合成测试不连接正式渠道。本批 9 封规格集和 12 封陌生来信均已揭封，后续用作固定回归。12 封均已收妥，首次模型意图 9/12；非采购三封的 500／503、同键复测和诊断分别留档。两封西语通知的新请求重现 statusSuggestion 含契约外字段。后续技术验收应覆盖不同来源通知、严格结构校验和明确的人工接手提示，另封新样本复测。后备 9 封须先由业务人员独立标注。500 件订单已完成至客诉赔付、补货、返单和六份单证，正式人员签认仍为 0。

**接续 `60163d5 / phase4-r6-reply1`。** 18087 为修复版网页验收入口，18086 已有激活的官方模型。提交 `14628ac` 修复草稿重检和报价来源，`60163d5` 修复正文进入邮件编辑器。运行 `node scripts/rehearsal-soak-report.cjs <运行号>` 逐一核对 18081、18082、18084、18086 四条日志，依次为 `07c0bda2-f4c2-450c-9231-142d78c9f730`、`1ef1d53e-b880-4551-9a8f-cd366d948761`、`2a7d80a4-7c16-410f-aa18-ca881707b777`、`dfb61fb5-4d54-4904-ae89-5f27072423d5`。各自满 24 小时、144 批终态并保持容器身份后登记通过。

最终版后续 24 小时窗口由 11 月 29 日 15:23 启动的本机接续进程衔接，启动 PID 249464。先读 [接续日志](../../tmp/upgrade-rehearsal/phase4-r6-final-window.jsonl)。`waiting` 表示正在等原窗口。核对最终运行号、日志末尾和 `phase4-r6-final-soak-receipt.json` 的实际终态。接续脚本只处理 `model-check`。主机关机或出现 `stopped` 须按最后真实记录核查原因，分别保留中断窗口。

R5 和 R6 新盲样均已揭封，再用应计为已见集。候选已经过两次已存配置测试和正式模型真实浏览器验收。接续核对长稳终态、规格误提供应商名称和结构失败、Agent 跨窗口尾延迟，以及将来取得的代表性来信、供应商回执与销售／跟单／财务签认。完整 P0–P3 矩阵和量化口径在[验收报告](phase4-acceptance.md)。

从 `feat/globalsite-phase4-audit` 接续。开发端 18081 当前镜像为 `phase4-r4-spec2`，预发 18082 长稳镜像为 `phase4-rc3`。两份 PDF 原件在 `outputs/`，原始证据和测试程序在本机 `tmp/upgrade-rehearsal/`。先读[验收报告](phase4-acceptance.md)、[路线图](upgrade-roadmap.md)及[开发模型接入说明](upgrade-release.md)。根三检、来信到 640 件报价、回退重升和五份文档哈希已复验。

先执行 `node scripts/rehearsal-soak-report.cjs 1ef1d53e-b880-4551-9a8f-cd366d948761`。旧运行 `cc8dce2c-009c-4458-8bc5-f9700b024aa5` 已中断，两个运行分开计时。新窗口于 11 月 29 日 05:19:27 启动，采样 PID 261292，汇总观察 PID 265296。按运行号、最后心跳及宿主机进程核对；结束后按运行号保存 RC3 本身的结论。旧 `phase4-after-soak.cjs`、`phase4-web3-stage.cjs`、`phase4-final-report.cjs` 固定了历史运行与镜像，仅是旧批次回执工具。二版后端需自己的完整窗口和升退证据。

开发模型页当前使用 `GlobalCRM-Phase4-AI`（DeepSeek 官方 `deepseek-flash`），浏览器点击测试成功。旧 WorkBuddy 适配器 12 封中 7 次调用失败。官方服务二版 12/12 次成功，手抄 4/17；独立三版 `phase4-r4-spec3` 原集 7/17、新集 2/9。运行 `node tmp/upgrade-rehearsal/phase4-r4-deepseek-holdout.cjs spec3` 可复测原集，追加参数 `extra` 可复测新集。两组已评过，后续作为固定回归保存。新改动验收另封盲样。Agent/Copilot 各 20 次的正式模型结果见[验收报告](phase4-acceptance.md)。Agent 的买家回复走知识核验后首次显示最终结果，不能把进度事件算作正文；Copilot 检查正文预览前会执行确定性规则。

三版仅以独立容器和业务库验证。相比二版，修复了中文结构化品名吞入后续句子及模型证据归属失败。新库实测正式模型提取四字段、采纳、受控报价审批和外发 0，三版→二版→三版七集合回读一致。回执为 `phase4-official-candidate-order-1795931373768.json` 和 `phase4-official-order-rollback-1795931748323.json`。三版服务镜像清单为 `sha256:374c71bc12768dace4aef4285c1c3fd05df919490e057ce2b20372793c16ba92`。两个长稳窗口当前仍是原制品，三版常驻部署与自己的长稳待验。继续核查三种策略的业务差异、相似成交、长期偏好、定时推送，以及供应商、脱敏生产数据、异机拓扑和业务签认。

开发二版代码为 `12cab72`，私有 bundle 已在独立裸仓恢复，SHA-256 为 `a328f23d37ec7190d2f5d13d5b0c65e472a0d4e829510018e72a8b95f96b6778`。另行用该镜像完成三万客户级数据迁移与空库安装。开发长稳 `07c0bda2-f4c2-450c-9231-142d78c9f730`，运行 PID 253396，观察 PID 258760，于北京时间 11 月 29 日 05:56:22 启动。用同一汇总命令传入此运行号即可复核。先核查两个运行的环境、容器和最新心跳；各自出现完整终态后分别签认。客户、询盘、报价与定时邮件均按本次运行自己的业务键对账。

更新于 2026-11-29（UTC+8）。工作目录为 `D:/Trade/genesis/CRM/GlobalCRM`。项目所有者认可 P0-1，授权后续批次在隔离环境自主推进。助手兼任技术、运维及数据负责人，项目所有者负责最终业务验收及正式生产审批。重大架构变更、业务规则冲突、不可逆操作及正式生产发布须征求项目所有者确认。

## 工作入口

当前三版代码提交为 `ce7696c`，私有 bundle 的 SHA-256 为 `3ba3e6618dc641a63e15e6d7baec255c18a5123614abd74e5d96c421fa70ece3`。三版已另行完成大库兼容升级和空库 33 项迁移。历史六封中、英、西来信正式模型复测 25/25，独立样本保持首页的各自分母。正式模型、备份及恢复回执均在[本轮报告](phase4-acceptance.md)。

二版的 25 组 419 项回归清单和每组日志摘要在 `tmp/upgrade-rehearsal/phase4-r4-regression-receipt.json`。重跑真实语义检索时使用 `tmp/upgrade-rehearsal/p3-1-python/Scripts/python.exe`、`server/.cache/knowledge-parser/assets`、`server/.cache/knowledge-semantic/model` 和同目录的 `reranker`；固定测试的 Mongo 为 7.0.14。当前开发栈中运行完整长稳，另行诊断使用临时测试库。

RC3 应用交付提交为 `15c5df5`。独立裸仓已恢复同一提交和树，备份回执为 `tmp/upgrade-rehearsal/code-backups/15c5df53d394-W47Xyd/receipt.json`，bundle SHA-256 为 `76e55ffc98b046bf1bf2da8596e2824525117905198d1daec60aa7ffef6f743e`。后续扩展 SMTP 回写中断用例，按接收回执完成同一任务的人工确认；该次修改只涉及测试及记录。21 组的去重计数仍为 400。

- 发布准备提交 `984b5f3`，仓库基线 `b511798`，P0-1 提交 `6de6139`，P0-2 提交 `169872b`，P0-3 提交 `c1fb65c`，P0-4 提交 `70e47de`，P0-5 提交 `05230ae`。P0-6 提交 `3394735`。P0-7 提交 `6ec51a2`。P0-8 提交 `9bce3ac`。P0 联合技术验收记录保存在 `feat/globalsite-upgrade-p0-8`。
- 本机开发和预发布端口为 18081 和 18082。标准操作见 [发布手册](upgrade-release.md)。正式生产的流量、配置、任务和数据操作均需项目所有者当次明确授权。
- [路线图](upgrade-roadmap.md) 保留完整批次顺序与验收口径。[首轮准备证据](upgrade-prep-evidence.md) 记录基线制品与 Mongo 恢复。
- [P0-1 演练记录](upgrade-p0-1-evidence.md) 记录实际制品摘要、规模写入、协议、故障和回退证据。原始回执在 `tmp/upgrade-rehearsal/`。
- [P0-2 演练记录](upgrade-p0-2-evidence.md) 记录失联与回复判定、时间线事务回滚及回退证据。[架构决策](upgrade-decisions.md) 记录每批取舍。
- [P0-3 批次清单及证据](upgrade-p0-3-evidence.md) 记录个人邮箱已完成与待办项，回执在本地忽略目录。
- [P0-4 演练记录](upgrade-p0-4-evidence.md) 记录商业内控、客户回收站、重复询盘、附件对账和迁移 021 兼容回退。
- [P0-5 演练记录](upgrade-p0-5-evidence.md) 记录渠道归属、认领、媒体、稳定外部键、时间轴与迁移 022 兼容回退。
- [P0-6 演练记录](upgrade-p0-6-evidence.md) 记录汇率、财务复算、浏览器、迁移 023 和异常回退。
- [P0-7 演练记录](upgrade-p0-7-evidence.md) 记录 3 GiB 容量、在途 Worker 停机、混合负载、租户、退订、邮箱出站及兼容回退。
- [P0-8 演练记录](upgrade-p0-8-evidence.md) 记录请求追踪、脱敏、HTTP 压测、CI 命令实跑和兼容回退。
- [P0 联合验收记录](upgrade-p0-joint-evidence.md) 记录隔离的跨版本直升、16 个集合恢复、附件恢复及跨批回退。P0 联合验收提交 `3524326`。
- [P1-1 验收记录](upgrade-p1-1-evidence.md) 记录历史首笔商机规则、迁移 025、规模库核对、浏览器场景和回退接单。完成提交 `ffe55db`，分支 `feat/globalsite-upgrade-p1-1`。
- [P1-2 验收记录](upgrade-p1-2-evidence.md) 记录组长、报价和公海三角色场景，迁移 026 和回退证据。完成提交 `ce3bd73`，分支 `feat/globalsite-upgrade-p1-2`。
- [P1-3 验收记录](upgrade-p1-3-evidence.md) 记录统一收件、独立冻结接口、手机与桌面回复、迁移 027 和兼容回退。完成提交 `4fb8516`，分支 `feat/globalsite-upgrade-p1-3`。
- [P1-4 验收记录](upgrade-p1-4-evidence.md) 记录看板、连续跟进、调度拆分及全栈兼容回退。完成提交 `aa8e41a`，分支 `feat/globalsite-upgrade-p1-4`。
- [P1 联合验收](upgrade-p1-joint-evidence.md) 记录 P0 快照跨批迁移，以及两个联系人、两条询盘、一笔返单、三份报价和一条待审回复的联合验证。
- [P2-1 验收记录](upgrade-p2-1-evidence.md) 记录三个行业包、装柜计算、桌面与手机浏览器、21 个集合对账、恢复和回退。验收提交 `17b68ff`，分支 `feat/globalsite-upgrade-p2-1`。
- [P2-2 验收记录](upgrade-p2-2-evidence.md) 记录样品维护、签收、待办、邮件、抵扣事务、迁移 028 和兼容回退。验收提交 `fad7355`，分支 `feat/globalsite-upgrade-p2-2`。
- [P2-3 验收记录](upgrade-p2-3-evidence.md) 记录核准报价转 PI、样品抵扣、两人核款、单证、迁移 029、恢复与兼容回退。验收提交 `cafef7e`，分支 `feat/globalsite-upgrade-p2-3`。
- [P2-4 验收记录](upgrade-p2-4-evidence.md) 与 [P2 联合验收](upgrade-p2-joint-evidence.md) 记录出运、提单、赔付、补货、返单、网关故障和跨批恢复。验收提交 `ce7bb4b`，分支 `feat/globalsite-upgrade-p2-4`。
- [P3-1 验收记录](upgrade-p3-1-evidence.md) 记录三品牌的真实语义检索、报价依据、历史权限及 23 个集合对账。验收提交 `77aeaa2`，分支 `feat/globalsite-upgrade-p3-1`。
- [P3-2 验收记录](upgrade-p3-2-evidence.md) 记录真实 HTTP 分片、隔离网关压力、超时、断线、浏览器和 25 个集合对账。验收提交 `12263be`，分支 `feat/globalsite-upgrade-p3-2`。
- [P3-3 验收记录](upgrade-p3-3-evidence.md) 记录来信规格、实际 OCR、并发采纳、商机报价关联、迁移 031 恢复和兼容回退。验收提交 `2797a2f`，分支 `feat/globalsite-upgrade-p3-3`。
- [P3-4 验收记录](upgrade-p3-4-evidence.md) 记录主管审批、来源锁定、并发业务写入、买家偏好和迁移 032 兼容回退。验收提交 `2d15067`，分支 `feat/globalsite-upgrade-p3-4`。
- [P3-5 验收记录](upgrade-p3-5-evidence.md) 记录早会建议、意向依据、沉默报价、反馈、浏览器和迁移 033 回退。验收分支 `feat/globalsite-upgrade-p3-5`。
- [P3 联合验收](upgrade-p3-joint-evidence.md) 记录同一来信跨批流程、正式模型待测项、备份跨升、29 个集合对账和本机回退。
- 原始 PDF 位于 `outputs/`。内部材料、原始回执、日志、备份、临时凭据和演练文档限本地。公开远程仓库不接收这些内容。

## 本轮工作

- P0-1 生成的追踪、退订、旧待发邮件、潜客变量注入与跨午夜工作日已通过隔离测试。正式 SMTP 营销邮件须在放行前验证外部买家可用的 HTTPS 退订入口。
- 三项目合成规模数据、并发写入、实时询盘、计划邮件、Worker 回退及规模 Mongo 恢复已验证。预发布演练栈当前为 `p3-5-20261129`，兼容回退使用 `p3-5-bridge-20261129`，数据库已执行迁移 033。开发主栈沿用准备基线，独立恢复命名空间验证已完成。实际生产规模、正式预发布拓扑和历史人工复核容量待核验。
- 首次规模负载复现并发报价编号冲突，已加入自动编号唯一索引重试及真实 HTTP 回归。保留原轮异常，使用新独立回执重跑。

## 推进顺序

P0-2 至 P0-8 已完成本机各批隔离验收。P0-3 的 Sent 同步提交为 `da79e63`。P0 联合技术验收已通过。P1-1 从 P0 最新本地记录建立独立开发分支，按 Account 保留原客户 ID，追加 Contact 和 Deal。历史单笔明确报价规则已获项目所有者确认。P1-1 本机验收通过。P1-2 从该批提交分支，先核对销售组、客户交接及公海保护期口径，统一报价审批与正式输出门禁，再按路线图接续 P1-3 至 P3。

P1-2 本机验收通过。项目所有者确认 15 个自然日后提醒，主管确认入公海。P1-3 在 P1-2 提交基础上建分支，统一原有沟通来源和高频操作，先走通从询盘页附核准报价生成待审回复。

P1-3 本机技术验收通过。旧网页兼容组合仍执行报价版本审核门禁，定时回复由独立 Worker 接管。P1-4 从 P1-3 验收提交分支，依次落实全量商机看板、保存视图、连续跟进、键盘、移动单栏、中英词典及触达模块收敛。全阶段联合演练包含两位联系人、两条询盘、返单、报价审批与待审回复的端到端对账。个别试点销售签认归入正式放行。

P1-4 在 `feat/globalsite-upgrade-p1-4` 完成本机技术验收。已验证商机翻页与并发移动、视图、两位客户连续跟进、键盘、移动单栏和中英词典，以及 19 个集合对账、恢复和旧版全栈兼容。跟进写入沿用原入口。触达分离入队、节奏、发送检查和时区职责，保持原调度入口。

P1 联合技术验收通过。接续 P2-1，先核对商品库、报价工作台、RFQ 与项目配置中可复用的能力，再按两份原始报告落地项目行业包、箱规与算柜。P2-1 验收后依次推进打样、PI 与收款、出运与返单。

P2-2 本机技术验收通过。接续 P2-3，沿用核准报价版本门禁、商机范围及附件存储，接入样品费的既有抵扣事务。项目所有者确认按项目指定财务核款人，提交人与核款人分离。每份 PI 锁定项目收款模板中约定的抵扣口径。同一水单并发提交、并发核款、定尾款、手续费、结汇和回退是本批门禁。

P2-3 本机技术验收通过，接续 P2-4 与 P2 联合验收。在 P2-4 复用当前 PI 行和商品箱规生成 CI／PL。提单放行申请使用同一 PI 的已确认余额，登记船期、客诉、赔付和补货任务。P2 联合验收应复演一笔由真实三角色参与的合成订单和中途回退，再由试点业务人员签认正式放行。

P2-4、P2 联合及 P3-1 至 P3-5 本机验收通过。P3-2 的正式模型及真实知识负载首字仍待预发测量。P3-3 的自由文本和真实渠道代表样本仍待正式业务验收。P3-4 复用 AgentAction、RFQ 与跟进入口落实来源锁定、主管审批、幂等和买家记忆纠错。P3-5 采用已核验的买家活动和试点阈值，早会在工作台显示，正式试点校准待完成。

P3 联合本机技术验收通过。接续从 [发布手册](upgrade-release.md) 准备正式预发材料，核对独立域名、拓扑、脱敏规模、协议沙箱、实际 AI 运行时、长稳窗口、附件及索引恢复和试点名单。待生产等价证据和业务签认齐备后，由项目所有者单独批准正式生产窗口。
