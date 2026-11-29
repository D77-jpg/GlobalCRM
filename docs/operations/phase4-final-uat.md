# Phase 4 最终候选人工验收单

候选 `phase4-final8`，本地冻结提交 `c4201f2`。使用本机普通业务账号 `phase4.review`；登录文件只对当前 Windows 用户开放。三个品牌均使用虚构客户，邮件投递通道为 mock。[打开候选](http://127.0.0.1:18090/mail) · [本机登录文件](../../tmp/upgrade-rehearsal/final8-access/体验登录.json)

| 操作 | 如何判定 |
| --- | --- |
| 1. 用左上角项目菜单选择 **Genesis Bags**，打开 Q71 的 “Sleeves for ceramics”。先读原信，再点「邮件会话助理」→「整理来信并准备回复」。也可直接打开本轮生成的客户记录。 | 核对买方诉求、数量和待确认条件；记录有原文支持的结论与错漏项。客户页可见待审草稿，保持待审。[原信](http://127.0.0.1:18090/mail?id=6b0be307152e2c1b81d79334&folder=inbox&direction=inbound) · [待审结果](http://127.0.0.1:18090/customers/6b0be3024d1e53f7b2685db4) |
| 2. 切至 **IRONHUE**，打开 Q96「地垫和训练凳」；再切至 **VELATURO**，打开 Q82「双拼墙饰样板」。每次先读原文，再点「来信规格」。 | 按商品逐项核对数量、部件、材质与颜色；未给的字段保持待确认。切换项目后核对品牌和买家。已关联且处于询盘、报价或谈判阶段的商机可参与 RFQ 采纳。在合成试点中核对重复采纳指向同一单和待核价报价。[IRONHUE 原信](http://127.0.0.1:18090/mail?id=6b0be307152e2c1b81d7936b&folder=inbox&direction=inbound) · [VELATURO 原信](http://127.0.0.1:18090/mail?id=6b0be307152e2c1b81d7934a&folder=inbox&direction=inbound) |
| 3. 切回 Genesis Bags，打开 Q19「春节休假提示」，点「来信规格」。 | 这封通知应保留在收件箱。已实测界面提示原信无明确规格，RFQ 采纳按钮禁用。遇到分析不可用时，销售仍可查原信、人工归类并记录后续处置。[通知原信](http://127.0.0.1:18090/mail?id=6b0be307152e2c1b81d79397&folder=inbox&direction=inbound) |
| 4. 三品牌业务代表分别在无答案工作纸上标注意图、证据原句和应录字段，先签名交回，再与模型比对。 | 分开登记漏填、错填、误判和无结果。数据负责人记录分母和裁决；正式试点另登记获准脱敏的业务样本来源。[9 封预留工作纸](../../tmp/upgrade-rehearsal/rcfreeze-human-reserve.md) |
| 5. 销售、跟单、项目指定财务核款人共同走一笔批准的试点单。业务所有者最后签署结论。 | 关联来信、RFQ、报价、样品、PI、水单、出运和返单编号；销售提交、财务核款分离，复算应收和余额，核对单证。记录偏差、签名和日期。[同单操作与签认栏](phase4-business-acceptance.md) |

**可直接查看已走完的 500 件演示订单。** 切到 Genesis Bags，以同一普通业务账号打开商机，查看「打样与寄样」「PI 与水单」「出运与返单」。核对两个样品版本、样品费抵扣 USD 85、两笔实收共 USD 2,455、余额 0、五箱及已放行提单。真实试点在单独的试点单签认。[打开演示订单](http://127.0.0.1:18090/customers/6b0be3004d1e53f7b2685c87?deals=1&deal=6b0be3004d1e53f7b2685c9a#account-deals)

请集中回交三品牌标注、试点同单编号、角色签认及裁决。供应商回执、生产等价恢复及正式放行另见[验收报告](phase4-acceptance.md)和[生产升级与回退方案](phase4-production-cutover.md)。
