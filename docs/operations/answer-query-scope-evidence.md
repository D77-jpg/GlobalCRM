# 内部AI资料链：时间线最后联系时间遗漏整改

2026年12月1日，分支 `feat/globalsite-answer-query-scope`，应用 `b8aa64fe1759bf83892230c1411bfc1fcf155592`。本批为后台资料传递修复，沿用既有已认可界面和早会B；不等于AI整体或上线验收完成，沿用上次71分、生产暂缓。

## 1. 问题和结果

原时间线工具返回items和lastContactAt，给内部AI拆分每条事件依据时只保留items，丢失lastContactAt。即使原服务已经查到最后联系时间，回答层仍无法引用；也不能从第一条事件推算，因为第一条可能只是客户建档。

本批通用保留列表之外已返回的元数据，父来源绑定原queryId并标记returned_query_metadata，每条事件/报价/需求仍分别保留独立来源。不复制整份items或客户资料，不将元数据冒充另一份业务记录。生成和核查共享原服务值；原查询快照、权限和版本重验不变，具体约定见[实施约定](../business-answer-query-scope.md)。

## 2. 审查与回归

新增时间线与空结果两场景在旧代码上均失败，原因都是工具已经返回的信息不在回答依据中；修后回答计划/依据47项通过。完整Agent、回答结构/核查/修正、RFQ、报价上下文与受控对话共189项，集成83、安全22、健康5，共299个不同检查通过，skip0；47及报价22项复验不再重复加计数。

根typecheck/build/lint通过，原11条lint警告、0错误；相关七组测试独立严格类型检查通过。更广类型检查发现原报价夹具缺displayName和outputFormat联合类型未收窄，补齐实际展示名、显式类型收窄后原22项同断言复验通过。原失败日志保留；CI增加这组原报价检查及类型门禁，未声明远程执行。

日志为answer-query-scope-{root-typecheck,root-build,root-lint,business}.log、test-types-followup.log和{integration,security,health}-followup.log；before.log及首次test-types.log记录失败。未改旧API、契约、业务规则、模型、额度或评分。

## 3. 实际接口和编译后服务

从空纯虚构库 `cdlm_query_scope_1796118762978` 运行38迁移，用真正Cookie/CSRF和项目头新增客户及电话跟进，调用原注册时间线工具和回答引用渲染链。跟进发生在2024-06-17T11:22:33.456Z，列表第一条是2026年建档事件；本批父依据与回答引用准确保留前者，未取第一条事件冒充最后联系。

通过原PUT接口将跟进改为2025-07-21T09:08:07.654Z后，重新查询的快照和回答引用均更新。虚构客户移交后，原业务员注册工具读取及实际HTTP均404；恢复原归属后读取仍为修改后的正确时间。没有模型配置或调用、报价或邮件创建；只是确定性资料链验收，不冒充正式模型准确性或浏览器自然语言整链通过。

证据answer-query-scope-runtime.json和runtime.log，实际运行使用本批编译后镜像，而非只调源码纯函数。测试账号密码随机且未输出、不保存。测试进程已正常退出。

## 4. 原体验版整合与界面保持

[原18138体验入口](http://crm-preview.localhost:18138/)、共库18132与官方Worker均为 `globalcrm-rehearsal-server:answer-query-scope1`，ID `sha256:afc1d7e5f084070119ad3d8d69d4a26d789ffafd77d7521dc1e6e51ebbf084dd`。Web逐文件摘要 `8ad0b3d37ebc28a1e8ad63a7e4c26db4f4e1323769fa2103f9f80f31e618c3ca` 与已认可B相同，未动页面、布局、导航或旧交互。

2026-12-01T09:54:51.859Z实际只读核对：三容器同镜像、running/healthy，Worker沿原worker服务的5100健康接口200。早会与个人选择保留，没有替人开启。其余候选、团队业务和生产未动。指针为unified-preview.json、unified-worker-ready.json、answer-query-scope-image-pin.json及final-state.json。

## 5. 升级和回退

原候选预检在途、真实通道和模型预留0，Worker排空退出0。新→原similar-coverage1→新真实切换，118集合/11084文档/735索引（排除临时迁移锁）四次完整BSON/索引摘要相同；6附件摘要一致、差异0。旧程序恢复原能力，也重新存在本批最后联系信息遗漏，回退不是修复仍有效。

证据answer-query-scope-candidate-switch.json。此回执明确区分builtAt与实际演练完成at，未拿制品构建时间冒充结束时间。恢复后Worker仍使用原worker服务并检查Docker确实healthy，不回退为继承API错误端口的临时启动方式。

## 6. 数据恢复

独立虚构库完整归档 `/tmp/answer-query-scope-1796118805861.archive.gz`，恢复到 `cdlm_query_scope_1796118805861`。119集合/54文档/736索引完整摘要相同；恢复后同编译工具读取和回答引用与源库一致，再次摘要仍相同。

证据answer-query-scope-restore-receipt.json。本项没有附件、生产规模或异机恢复声明；6附件仅属于第5节原候选切换。临时检查已结束，无本批新长稳在运行；原R8旧24小时结果不归本制品。

## 7. 正式模型限制、人工验收和原剩余

另封存六条新的结论范围判断，读取实际授权客户/RFQ目录，准备使用原DeepSeek核查。连同原核查提示、格式和输出预留预计6144 tokens，原日额度余5471；预检明确waiting_original_quota、模型调用0，没有把未执行当失败答案或通过。原额度仍75次/494529 tokens/预留0，未提额、清桶、克隆或读取生产密钥。answer-scope-official-seal.json与official.json仅本地；样本为开发者封存的新回归，不是独立人员盲标，也不是完整聊天验收。

后续在原额度恢复后，保留这组封存题继续实测；不得改预期以适应模型回答。本批只证明资料不再被丢弃，AI最终是否正确使用这些资料尚未通过，不能改评分。人工可在原页面对照最后联系日期与实际跟进；不能用新建档日期代替真实联系日期。

原正式模型三策略/报价AI整链、多轮/六类操作、偏好多源冲突及复核、相似成交正式模型/独立复标/大客户范围和尾延迟、待批客户建议UI与链接工作页签、三品牌人工/真实渠道/试点、最终同版联合/长稳/生产等价规模及异机恢复、业务签认和单独生产批准全部保留。早会B已经批准并实装，不重新等待；未批UI不开发。

## 8. 本地提交、备份与交接

应用b8aa64f已本地提交，本批路线图、决策、总验收与交接同步。完整代码bundle实际还原/fsck由answer-query-scope-code-backup.json定位；未提交的设计WIP单独复制并逐文件校验，不批量git add docs，不公开push。原始运行证据、归档和配置仅本地。

从最新unified-preview.json接续。answer-query-scope-candidate-upgrade.cjs只对本批原similar-coverage1基线使用一次，成功后不重复执行；历史各批脚本不得覆盖新候选。完整目标仍在推进，本批技术完成不代表整轮完成。
