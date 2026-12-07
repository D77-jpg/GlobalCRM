<div align="center">

<picture>
  <img src="assets/logo.svg" alt="GlobalCRM Logo" width="96" height="96" />
</picture>

# GlobalCRM

### AI-Powered B2B Trade & Outreach Operating System
**面向跨境 B2B 外贸团队的本地优先 AI 客户开发、全渠道沟通与成交操作系统**

<p>
  <a href="#english-overview">English</a> •
  <a href="#核心能力">中文介绍</a> •
  <a href="#v32-核心亮点">v3.2 亮点</a> •
  <a href="#open-core-开源路线图">Open-Core 开源计划</a> •
  <a href="#联系与合作">联系合作</a>
</p>

![Version](https://img.shields.io/badge/Version-v3.2.2-6B5BFF?style=flat-square)
![Platform](https://img.shields.io/badge/Platform-Windows%20Standalone%20%7C%20Docker-1F1738?style=flat-square)
![Architecture](https://img.shields.io/badge/Architecture-Local--First%20%2B%20Offline%20RAG-FF8A6B?style=flat-square)
![License](https://img.shields.io/badge/Model-Open--Core%20%2F%20Commercial-0EA5E9?style=flat-square)

> **一个会主动工作的 AI 销售伙伴。**  
> Built for real B2B export sales teams — unifying lead prospecting, timezone-aware autonomous outreach, bilingual email & WhatsApp workbench, local offline RAG knowledge base, and dual-mode RFQ quoting in a single private workspace.

</div>

---

## 为什么做 GlobalCRM？

跨境外贸业务员的日常工作往往支离破碎：找客户在表格里、发开发信在个人邮箱、聊单在 WhatsApp、问资料翻 PDF、做报价切 Excel、写英文靠零散的 AI 聊天框——**客户资产分散、跟进断层、AI 容易胡编价格与交期**。

**GlobalCRM** 把整条 B2B 成交链路收拢进一个**数据完全留在团队本地**的 AI 工作台，让 AI 真正按外贸业务规律替业务员持续开发客户，而关键成交与价格承诺始终由人工把关。

---

## v3.2 核心亮点

### 1. 全屏四视图「自动开发」实时驾驶舱
告别冰冷的后台任务列表，提供 **4 种可随时切换的实时运行视图**：
- **暖白 / 暗夜拓扑视图**：全链路 12 节点实时光缆流向监控（线索池 → 官网情报 → 知识库 → 自动写信 → 4 红线护栏 → 买方时区定时发信 → 回信监测 → CRM 台账），点击任意节点即刻定位对应客户队列。
- **3D 外贸办公大厅（Three.js）**：4 个 AI 岗位实时协作的可视化数字团队大厅。
- **NASA 3D 全球昼夜地球沙盘**：基于买方真实国家与 IANA 时区呈现全球开发航线与当地工作窗口。

> *（公开上线前此处将放入脱敏后的高清演示截图 / 动图）*

### 2. 买方时区自动排程 + 「仅 4 条红线」零卡死护栏
- **自动领客补位**：自动从高分有效邮箱线索池领客入队，支持 3 步递进式开发信跟进，客户一旦回信、退订或转人工立即自动停表。
- **精准买方工作日窗口**：按收件人国家/时区自动计算当地工作日发信时段（含夏令时处理），配合邮箱预热与域名限流保护发信信誉。
- **仅守 4 条业务红线**：只拦截「空正文/未替换占位符」「已回复/退订拒收」「跨客户串号」「未授权的价格/优惠/寄样承诺」；常规排版与瞬时波动后台静默自愈，拒绝无意义卡死。

### 3. 三栏双语邮件工作台 & 社媒多渠道协同
- **中英双语对照阅读与回复**：收发外文邮件自动提供中文对照与多策略 AI 回复草稿，支持同步滚动审校与一键回填。
- **社媒工作台（WhatsApp 等）**：内置侧边实时翻译与快捷话术协同，客户历史往来邮件、报价与社媒消息统一沉淀在同一客户档案下。

### 4. 本地离线 RAG 知识库 & 确定性事实约束
- 内置离线文档解析（PDF / Word / Excel / OCR）、本地 **ONNX Embedding + Reranker + `sqlite-vec`** 混合检索。
- AI 写信与回复优先引用经审核发布的企业资料与产品目录，避免脱离事实编造交期、认证或折扣。

### 5. Local-First 单机桌面端 + 多项目私有部署双形态
- **Windows 一键独立桌面端**：内置便携数据库、离线向量引擎、品牌卡片式自动更新与数据无缝保留，业务员双击即用，无需懂运维。
- **Docker 私有团队版**：支持多组织/多项目租户隔离、独立后台 Worker、版本化迁移与外部官网（Webhook / OIDC）集成。

---

## 核心能力全景

| 业务环节 | 核心能力 |
| :--- | :--- |
| **自动开发引擎** | 线索池自动领客、买方时区排程、3 步递进跟进、今日动态时间队列、4 红线护栏、回信自动停表 |
| **客户与潜客情报** | 客户 360° 档案、商机阶段看板、官网情报抓取、海关贸易数据归因、Excel 批量导入与查重 |
| **全渠道沟通** | IMAP/SMTP 双向邮件中心、中英双语 AI 副驾驶、WhatsApp 社媒工作台与实时翻译、平台询盘自动入池 |
| **产品与双模式报价** | 产品库 / SKU / MOQ / 阶梯价、RFQ 报价工作台、多币种品牌 PDF 报价单、历史比价核对 |
| **企业知识与合规** | 离线 OCR 与语义知识库、品牌行业话术卡、退订抑制名单、RFC 8058 合规头、邮箱预热控频 |
| **本地优先与安全** | 数据完全留存本机/自有服务器、全链路凭据加密、租户隔离与完整审计日志 |

---

## English Overview

**GlobalCRM** is a local-first, AI-powered B2B cross-border trade CRM and autonomous outreach OS designed for export sales teams.

- **Autonomous Outreach Cockpit (4 Live Views)**: Switch seamlessly between Light/Dark real-time pipeline topology, a 3D Trade Office collaboration stage, and a 3D Global Day/Night Earth visualizer showing buyer timezones and active trade routes.
- **Buyer-Timezone Scheduling & 4-Redline Guardrail**: Auto-pulls qualified leads, sends 3-step personalized sequences strictly within each buyer's local business hours, stops immediately on reply/unsubscribe, and protects brand trust with deterministic redlines.
- **Bilingual Mail Copilot & Omnichannel Social Workbench**: Side-by-side translation, AI-assisted reply drafting, and unified customer timelines across Email and WhatsApp.
- **Offline Local RAG Knowledge Base**: Built-in document/OCR parsing with local ONNX embeddings, reranking, and `sqlite-vec` hybrid retrieval — keeping proprietary product specs and pricing data 100% private.
- **Windows Standalone Desktop & Self-Hosted Docker**: Zero-dependency Windows installer for individual sales reps, plus multi-tenant Docker deployment for teams.

---

## Open-Core 开源路线图

GlobalCRM 的核心商业工作台目前处于闭源私有迭代阶段（面向内部与合作外贸团队使用）。与此同时，我们计划逐步将系统中**高度通用、独立解耦的基础能力**以开源组件形式回馈社区：

- [ ] **Buyer Timezone & Workday Window Scheduler**：面向跨境外贸的买方国家/IANA 时区与夏令时工作日发信窗口计算库（TypeScript）
- [ ] **B2B Reply & Unsubscribe Classifier**：邮件自动回复 / 退订 / 退信 / 真实商机意向规则与轻量识别工具
- [ ] **Electron Branded Card Updater**：美观的无边框卡片式 Windows 自动更新窗口模板（支持进度条、实时网速与 SHA-256 完整性校验）
- [ ] **Offline Document + ONNX Hybrid RAG Starter**：开箱即用的轻量级本地文档解析 + `sqlite-vec` 混合检索脚手架

> 如果你也关注 **AI + 跨境外贸 / B2B Sales / Local-First 桌面应用**，欢迎点一个右上角的 **Star ⭐** 追踪后续开源组件发布与版本动态！

---

## 联系与合作

- **问题反馈 / 功能建议**：欢迎直接在 [GitHub Issues](https://github.com/D77-jpg/GlobalCRM/issues) 或 Discussions 交流
- **版本演进记录**：查看 [CHANGELOG.md](CHANGELOG.md)
- **商务合作 / 定制试用**：可通过 GitHub 主页联系方式取得联系

<div align="center">
  <sub>Made with care for cross-border B2B sales teams · GlobalCRM © 2026</sub>
</div>
