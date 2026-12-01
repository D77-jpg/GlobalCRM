# 定时早会：后台实施约定

依据两份原报告的每日早会主动建议及P3-5范围。先完成后台，现有Web不改，新提醒/设置界面另出效果图认可。

- 独立个人设置，默认关闭；开启须本人明确给出HH:mm、有效IANA时区及星期列表。组织/项目/User权限来自当前Cookie会话和项目头，不接受服务凭证或请求指定他人。
- 不改变现有雷达的分值、30天依据窗、最多各10条意向/沉默建议和原反馈规则。定时调用同一服务，不另造评分或模型答案。
- Worker按当前账号/组织/项目/销售组权限恢复上下文，每当地自然日最多一份；配置版本和租约围栏约束提交。重启在当天计划时间后最多180分钟补跑，夏令时重复小时不重复；跨日不补旧提醒。无卡片仍保留一次已检查的空结果，不造建议。
- 计划精度是分钟。常规下次检查对齐下一整分钟，由原15秒Worker轮询处理；不能把上次扫描的秒数带到下一分钟，令设定时刻平白延后近一分钟。失败仍按原5分钟退避，租约、每日唯一和排序规则不变；高并发吞吐与实际延迟须另按实测记录，不能把定时器间隔当全负载时效保证。
- 两个tenant模型：个人计划与每日briefing。每日记录仅存原建议的dealId/kind/suggestionKey，最多20引用，不保存邮件正文、客户名称、金额或AI原文。读取时再用当前雷达重验，失效/无权来源不返回。关闭不删除旧记录，不触达客户、不改变客户或商机。
- 环境开关DEAL_BRIEFING_ENABLED默认false；示例和Compose同步。新迁移038只建新表索引，原表与旧快照保持。核心启动不依赖外部消息或模型服务。

新增CRM用户接口（不属于GlobalSite服务契约）：

| 端点 | 约定 |
| --- | --- |
| GET /api/deal-briefings/schedule | available/enabled/version；未配置localTime/timeZone为null、weekdays为空，version=0 |
| PUT /api/deal-briefings/schedule | expectedVersion必填；enabled=true时必填时间/时区/星期，无额外字段；并发版本冲突409；关闭保留旧记录 |
| GET /api/deal-briefings | 本人当前项目最新20条，当前有权且依据仍一致的intent/silence；readAt未读为null，不返回失效引用数或旧敏感内容 |
| POST /api/deal-briefings/:id/read | 本人标已读，幂等；他人/跨组织项目返回404 |

GET仍复核当前访问；写接口复用原Cookie/CSRF/Origin及只读角色禁写。独立冻结deal-briefings.json，真实HTTP覆盖默认关闭、显式开启、CSRF/外项目/他人、并发去重、重启补跑、来源/归属变化和已读幂等。测试还须覆盖DST、账号/组织/项目停用、调度中修改/关闭、数据库恢复和同制品API/Worker启动；无真实模型调用不作为AI业务质量通过。
