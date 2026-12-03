# 报价写入版本保护

在原报价JSON结构与业务端点不变的前提下，单份GET返回强ETag `"quotation:<id>:<version>"`，浏览器从原DTO的version生成同值If-Match。编辑、状态、审批及删除在原权限校验之后核对版本，最后写入仍以该版本做原子条件。过期请求返回412/CONFLICT，不改任何内容、状态、审批或客户阶段；界面保留用户输入，不自动覆盖/重试。原子竞争中落败的带条件请求也返回412。

批量状态操作每个entry可带expectedVersion，任一过期整批事务回滚。旧请求未带版本时暂沿用原行为，保留既有自动调用及回退兼容；因此不能宣称旧浏览器、未升级脚本均已获得“基于打开时版本”的保护。正式发布前必须让团队刷新到新版，遗留客户端的强制版本策略仍是独立放行项。服务器原先的CAS只保护同时竞争，不保护旧页面延迟覆盖，这一边界必须如实说明。

不增加数据库或环境配置，不改变GlobalSite/OAuth冻结契约。只接受当前报价的一枚强ETag；弱ETag、通配符、多个标签及错误格式返回400。鉴权不会因版本号绕过。CORS只追加If-Match和ETag。实现、测试和隔离实际操作证据在本批交接中接续，不改原评分。

## 实现和真实验证 · 2026年11月30日

本批在 `feat/globalsite-quotation-concurrency` 实现。Web的报价工作台及客户报价弹窗均取“打开时的version”，而非保存前偷取最新版本；成功后记录新版本，失败保留表单。状态、审批、删除和批量入口同时接入。没有新页面、按钮或布局，使用原错误提示位置，中英文文案集中管理。新建报价不受写入版本限制；编辑时如果缺版本，当前Web直接拒绝提交，不猜测版本1。

先以真实HTTP复现旧页面覆盖，再修复，失败日志保留。根typecheck/build/lint通过，11条既有警告、0错误。147项去重检查通过：版本保护10、原workbench16、集成83、安全22、健康5、页签6、客户载荷/草稿5。新增版本契约单独冻结于 `server/tests/fixtures/quotation-preconditions-v1.json`，原外部冻结文件未改。包括两个账号先后保存和真实并发、批量任一过期全回滚、状态/审批/删除正反用例及跨项目/负责人越权。

在独立候选 **http://quote.localhost:18104/** 用两个真实浏览器页面同时打开同一报价：甲改标题并保存，乙拿旧版本保存被拦，乙的输入及未保存标记保留；刷新甲仍是甲的标题。没有通过自动覆盖、强制重试或给乙偷换新版本来“修复冲突”。首次toast观察超过原提示显示时长，后续在同次操作中捕获；最初用textContent查无文字的未保存圆点得到false，随后按实际ARIA标记核实为true，两份原始回执均保留，不计作业务失败或调整评分。

候选使用新合成库（见本地 `quote-lock-preview-latest.json`）和依赖锁核对一致的独立 `quote-lock1` 镜像；18094、18100和生产均未换制品/数据。只有规格Worker，无收信、发送或自动开发Worker。新→原 `closeout-html3` →新API分别读取同一新库，报价版本3、500件、USD1000一致，报价/草稿/任务内容摘要零差异。这是只读兼容回退演练，不是旧API也能执行版本保护的证明。旧API忽略If-Match，因此正式回退时必须暂停报价写入并协调客户端版本，禁止宣称无条件安全回退。

本地证据位于忽略目录 `tmp/upgrade-rehearsal/`：`quotation-concurrency-red.log`、`quotation-concurrency-before.log`（首次夹具启动错误）、`quote-lock-frozen-contract.log`、`quote-lock-browser-evidence.json`、`quote-lock-browser-evidence-initial.json`、`quote-lock-browser-conflict.png`、`quote-lock-compatibility.json`、`quote-lock-quality-*`及各回归日志。原来信AI13/15及其他未决项继续保留，综合71分和生产暂缓结论不变。
