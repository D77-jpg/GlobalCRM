# 整合体验版：业务名称修正与本批验收

2026年12月1日。分支feat/globalsite-unified-candidate，应用093f16295adfdee6f79dc0aafc7f6033916e4d32。本批不等于全系统最终验收，原71分、生产暂缓及总目标active保持。

## 1. 解决的实际问题

前批AI读对采购需求，却把编号叫成报价单号，显示内部状态；最新后台也没接到同一可体验界面。本批从可信业务字段含义修正名称，并把原认可Web、最新API及官方Worker接成同一入口。没有改Web布局或外观。

## 2. 实现和审查

business-record-presentation.ts按注册读取工具赋予采购需求/报价的业务类型和中英字段含义，不按原文、编号前缀或样本猜类型。生成和核查共用；语义每次查询存一份，不逐行重复。模型选择字段，服务器保留原值并展示已知编号/状态名称。原状态留在证据，未知状态不猜译，混合对象的歧义表头拒绝，仍走原一次修复和核查。未替换模型正文或绕过核验。

没有新接口、模型、迁移、依赖或外发权限，旧快照不变。新增三项覆盖错误标签、反向编号前缀、已关联报价需求、数量档、英文、未知状态及混合表头；原精确元数据断言追加明确语义字段，不放宽范围。

## 3. 检查和失败记录

根typecheck/build/lint通过，11旧lint警告/0错误；修改测试独立TS、12种构建后CommonJS加载通过。335相关、52补充原知识/三策略/核价/渠道、83原集成、22安全、5健康、6Web工作区，共503个不同检查，skip=0。54语义复验和4附件复验已经包含，不重复加计。

首轮4附件因运行器漏现有正式分词器路径失败，补齐已安装解析器/分词器后通过。第二轮335中1项精确元数据断言漏新增语义，按明确结构补断言后54语义组通过。直接语义命令曾漏测试占位JWT/管理员配置，回到隔离运行器后通过；未知状态首断言漏Markdown转义已修。首Docker构建将FROM摘要误作远程标签，改为核对摘要后的本地标签，未下载新镜像。日志保留，不降低门槛。

证据：unified-{typecheck,build}-v2.log、unified-lint.log、unified-regression[-v2].log，以及unified-{semantics-v2,attachments,complement,integration,security,health,workspace,commonjs,test-types-v2}.log。全为本机执行，非远程CI声明。

## 4. 正式模型实际效果

应用冻结后新建封存合成客户和两行RFQ，同客户另放不同需求/报价。原DeepSeek deepseek-flash一例6.996秒：采购需求编号、待核价、两产品及1180/2360、845数量与保存值一致；原报价1仍1，新增邮件/建议0。原额度75次/494529tokens/预留0，上限100次/500000，余5471；本日不再发起额外模型验收，不提额/清桶/克隆账号。

首次Node不解析.localhost别名，预检确认封存客户session/run均0后，用等价127网络、同Origin续跑原封存样本，没重造题或重复未知调用。unified-live-seal.json、unified-live-preflight.json、unified-live.json保留来源、回答、耗时。是开发者封存的新合成题，不是三品牌独立业务盲标，不证明完整AI质量或原P95通过。

## 5. 同一可体验入口和浏览器

入口：<http://crm-preview.localhost:18138/>。globalcrm-unified-preview与globalcrm-unified-worker共用unified1、sha256:f30d85cffd158c55e4eeb9deb1d96c2138762fd6772141ee9a21a903a48ab98a。复用cdlm_memory_preview_1796063726354，与18132共享候选数据，非另建完全隔离库。unified-uploads是独立6附件副本。934API/244Web/6解析/原29Python包逐项核对，unified-frozen.json。Web源码与已认可d81ed64无差异，入口仍index-D6iGph8b.js。

Ego空间10表单未发HTTP且导航/截图不响应，同页恢复后仍无可靠提交，未记成功。改用可正常操作的现有浏览器，真实表单登录、客户搜索/详情、页签保留、两页并排/回单页、小精灵按当前客户回读实际模型回答通过。浏览器1/tab22保留；失败Ego空间已关闭，其他原页未动。此次模型调用由HTTP发起，浏览器验的是回读，不混称浏览器新生成或完整报价/手机验收。Ego有更新，未安装。

人工体验：沿用本机history-current-test-login.json虚构账号；客户管理搜索Fictional Juniper，打开Fictional Juniper Buyer，点柯基查看已核对需求；切今日工作/客户页签并试并排。当日自动开发未启用时不虚构名单。密码不入文档，原预算不足时新提问不保证完成。

## 6. 回退、恢复及后台

Worker启动前实际新后台→上一版RFQ后台+同Web→同新镜像，117集合/11070文档摘要零差异，unified-switch.json。静默同库双API后原生恢复新库，117集合/11070文档/729索引差异0，6附件恢复差异0，unified-restore-receipt.json；随后恢复原API。不冒称生产规模/拓扑、零停机或最终全版本恢复。

启动后台前，启用邮箱/WhatsApp/Webhook/自动开发/Agent自动化/获客、待采集网站/询盘附件/待发Webhook/待执行Agent及邮件均0。昨天唯一排队合成Agent任务已用原Cookie/CSRF/version接口暂停、保留历史；个人自动记忆仍关闭。官方Worker强制mock邮件/IMAPfalse，同镜像和独立附件，无宿主端口，内部健康200；启动后额度仍75/494529/预留0。unified-preflight.json、unified-paused-task.json、unified-worker-{preflight,ready}.json留证。

当前Worker已运行，历史unified-rollback.cjs/unified-restore.cjs已加workers=false门禁，不可直接重跑；以后须一并排空/静默Worker与同库API。启动脚本unified-worker-start.cjs和unified-worker-entry.cjs仅用于该隔离栈，不可用于生产。对应最终制品联合/长稳尚未完成。

## 7. 提交和私有备份

应用已本地提交，文档另提交。unified-code-backup.json定位私有bundle实际还原/fsck回执，成功回执才算完成；前批00fb715 RFQ分支已实际备份还原。敏感配置/回答/证据只本地，不公开推送；不读写生产、server/.env或server/uploads，未批准docs/design/reply-strategy-preview保持未提交。

## 8. 完整接续和未完成项

优先在本入口做报价出稿/改价旧稿保护/审核/队列、六类自然语言和三策略正式模型/原编辑器/审批；预算不足的模型场景待验，其他工作继续。偏好多来源合并冲突/独立复核、定时早会、相似成交容量/尾延迟/复标、AI准确/简洁/多轮/范围/性能继续。新UI如三策略同卡、报价查找/相似结果、桌宠遮挡、双语先出图认可。

新发现：客户页静态推进建议只读档案采购字段，对已有完整RFQ仍显示采购品类和目标数量未登记。登记后续业务依据范围整改，不能用小精灵读对来冒充整页建议正确；本批未擅改界面。

三品牌人工、真实渠道、团队试点签认、最终统一联合/匹配长稳/生产规模迁移回退、业务验收及单独生产批准全部保留。旧R8一天长稳仅属c4201f2；本入口仍在整合验收，不是正式最终验收版，不报虚构完成率。
