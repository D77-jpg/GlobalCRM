# 来信历史成交依据的实时核对

2026年11月30日，`feat/globalsite-similar-deals`。这是扩展相似成交前发现的数据有效性问题，尚未实现语义相似匹配，不把本批记作原相似成交目标完成。

旧规格预览会保存历史成交定位。之后报价撤回、版本/数量修改或转移到其他客户，旧预览仍可能显示原依据。现在每次读取就绪预览，以当前用户权限、组织、项目、本客户、accepted状态、原版本及实际产品/数量重新核对；失效依据从本次返回排除，不删除缓存、报价或已采纳RFQ，不用新版本悄悄替换旧依据。旧预览缺history时返回空数组。原DTO、页面、模型调用链、评分和数据库结构不变。

先保留红测，再修复。136项通过：来信规格10、原工作台16、集成83、安全22、健康5；根typecheck/build/lint通过，11条原有警告、0错误。真实HTTP场景覆盖accepted→draft、版本变化、旧脚本未推进版本却改数量、转移客户、无权同事和旧缓存兼容；读取不产生RFQ写入。没有引入语义推断或新增AI调用。

本批已在独立候选 http://quote.localhost:18116/ 完成实际网页验收：先显示有效的合成成交依据，随后通过原报价服务将同一合成报价从accepted撤回draft、版本升至2，关闭并重新打开规格详情后，当前规格仍可见，失效历史依据不再显示。第一次等待命中加载中而超时，原记录保留；以之后加载就绪的页面及截图确认结果，没有删除失败观察。应用冻结为7984cb2，运行API的2个变更文件和Web的242个文件已核对。

新→旧rfq-guard1→新API读取同一隔离库，业务摘要零差异，失效历史数量为0→1→0。旧API回退会再次显示失效依据，这是回退功能风险，不能用“数据可读”冒充此缺陷仍被修复。小型合成库恢复验证114个集合、148份文档、716个索引，内容和索引均零差异；不是生产规模演练。原18108、18106和既有体验入口未替换。私有代码bundle已验证并恢复核对。

证据只留本地忽略目录：history-current-red.log、history-current-final.log、history-current-workbench.log、history-current-integration.log、history-current-security.log、history-current-health.log及根检查日志；实际网页、兼容回退、恢复及制品核对分别见history-current-browser-evidence.json、history-current-compatibility.json、history-current-restore-receipt.json和history-current-frozen.json。无生产变更、公开推送或真实客户触达。后续相似成交仍要处理同义产品、代表性样本和授权范围；不能在原“本客户相同产品”说明下混入其他客户记录。
