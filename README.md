<div align="center">

<picture>
  <img src="assets/logo.svg" alt="GlobalCRM Logo" width="104" height="104" />
</picture>

# GlobalCRM

### AI-Powered Local-First B2B Trade & Autonomous Outreach Operating System
**面向跨境 B2B 外贸团队的本地优先 AI 客户开发、全渠道沟通与成交操作系统**

<p>
  <a href="#系统全景架构">系统架构</a> •
  <a href="#九大核心实力">九大核心实力</a> •
  <a href="#完整功能矩阵">功能矩阵</a> •
  <a href="#安全与工程底座">安全与底座</a> •
  <a href="#english-overview">English</a> •
  <a href="#open-core-开源路线图">开源计划</a> •
  <a href="#交流与合作">联系合作</a>
</p>

![Version](https://img.shields.io/badge/Release-v3.2.2-6B5BFF?style=flat-square)
![Desktop](https://img.shields.io/badge/Desktop-Windows%20Standalone%20(Electron%2035)-1F1738?style=flat-square)
![Server](https://img.shields.io/badge/Deployment-Docker%20Multi--Tenant%20%7C%20Local--First-0EA5E9?style=flat-square)
![RAG](https://img.shields.io/badge/AI%20Knowledge-Offline%20ONNX%20%2B%20sqlite--vec-FF8A6B?style=flat-square)
![Protocol](https://img.shields.io/badge/Integration-OpenAPI%20v1%20%7C%20HMAC%20Webhook%20%7C%20OIDC-10B981?style=flat-square)

> **一个会主动工作的 AI 销售伙伴。**  
> Built from real-world export sales workflows — unifying 4-view autonomous outreach, buyer-timezone scheduling, bilingual Mail Copilot, WhatsApp live translation, customs intelligence, offline local RAG, dual-mode RFQ quoting, and enterprise security in one private workspace.

</div>

---

## 为什么打造 GlobalCRM？

传统跨境 B2B 外贸团队每天都在“多工具割裂”中消耗大量时间：线索在表格里、海关数据在第三方网站、开发信靠人工复制粘贴、WhatsApp 聊天靠切窗口翻译、产品参数翻 PDF、做报价切 Excel、用通用 AI 聊天框还经常编造错误价格与交期。

**GlobalCRM** 是一套历时深度打磨的 **全链路 B2B 外贸 AI 操作系统**：
- **让 AI 真正按外贸规律替业务员持续开发客户**（自动领客 → 官网调研 → 依据知识库写信 → 买方工作日时段发送 → 回信自动停表转人工）；
- **让业务员聚焦高价值谈单与成交**（双语邮件副驾驶、社媒实时翻译工作台、RFQ 报价与样品履约）；
- **让企业数据 100% 留在自己手里**（本地优先单机桌面端 + 私有 Docker 多租户部署 + 本地离线向量知识库）。

---

## 系统全景架构

```mermaid
flowchart LR
  subgraph IN["多源商机与情报输入"]
    P1["高分线索池<br/>Excel / 公共池"]
    P2["目标官网情报<br/>自动抓取分析"]
    P3["海关贸易数据<br/>采购归因分析"]
    P4["独立站 / 平台询盘<br/>API v1 / 阿里解析"]
  end

  subgraph CORE["Local-First AI 业务引擎 & 确定性护栏"]
    RAG["本地离线 RAG 知识库<br/>PDF/Word/Excel/OCR<br/>ONNX + sqlite-vec 混合检索"]
    GUARD["业务政策与 4 条硬红线护栏<br/>品牌话术卡 / 引用溯源 / 静默自愈"]
    SCHED["买方时区排程引擎<br/>国家/IANA 时区 + 邮箱预热控频"]
  end

  subgraph WORK["一线业务员全场景工作台"]
    W1["自动开发 4 视图驾驶舱<br/>暖白/暗夜拓扑 · 3D 办公厅 · 3D 地球"]
    W2["三栏双语邮件副驾驶<br/>IMAP/SMTP · 同步滚动 · 多策略草稿"]
    W3["社媒多渠道翻译台<br/>WhatsApp 独立隔离会话 + 实时互译"]
    W4["产品库 · 核价 · RFQ 报价 · 样品履约<br/>品牌 PDF 报价单 · 商机看板"]
  end

  subgraph INFRA["企业级部署与安全底座"]
    D1["Windows 单机离线桌面端<br/>内置便携库 + 卡片式 R2 私有 OTA"]
    D2["Docker 多租户私有部署<br/>组织/项目隔离 · 加密存储 · OIDC/Webhook"]
  end

  IN --> CORE --> WORK --> INFRA
```

---

## 九大核心实力

### 1. 全屏四视图「自动开发」实时驾驶舱（v3.2 旗舰体验）
把原本看不见的后台自动化流程，做成业务员一眼看懂的实时指挥台，支持 **4 套视图自由切换**：
- **暖白 / 暗夜全链路拓扑视图**：12 大核心节点（线索池、官网情报、知识库、智能领客、自动写信、4 红线护栏、买方时区定时发信、回信监测、邮箱直发、双语协同、CRM 台账）实时脉动与数据流可视化，点击任意节点即刻筛选下方对应客户队列。
- **3D 外贸办公大厅（Three.js）**：将领客、写信、风控、排程四大 AI 角色具象为实时协作的 3D 数字销售团队大厅。
- **NASA 3D 全球昼夜地球沙盘**：基于客户真实国家与 IANA 时区呈现全球光照昼夜线、买方分布热区与外贸开发航线。
- **时间优先的「进行中 / 今日动态」队列**：默认优先展示正在推进的客户并按发送/计划时间排序，配以醒目的时间胶囊（`今日 HH:mm 已发` / `今日 HH:mm 待发` / `预计 MM-DD HH:mm`），当天开发进度一目了然。

### 2. 买方时区自动排程 + 「仅 4 条红线」零卡死护栏
- **自动领客补位 & 3 步递进序列**：自动从高分有效邮箱线索池领客入队，按节拍推进第 1 / 2 / 3 封个性化开发信；**一旦监测到客户回信、退订或转人工，系统秒级自动停表**，绝不打扰已进入谈单阶段的客户。
- **买方本地工作日窗口**：自动识别客户国家与 IANA 时区（完整处理夏令时），只在买方当地时间工作日黄金时段发信，配合邮箱预热（Warmup）与同域名每日限流，保护企业邮箱域信誉。
- **仅守 4 条业务硬红线 + 后台静默自愈**：
  1. 空正文或未替换占位符；
  2. 客户已回复 / 退订 / 硬退信 / 拒收；
  3. 跨客户/跨邮箱串号冲突；
  4. 未经授权的价格承诺、折扣优惠或免费寄样承诺。
  - 其余段落过长、模型瞬时波动等非致命问题由后台自动静默修复与退避重试，彻底告别“动不动卡死等人点”的伪自动化。

### 3. 三栏双语邮件工作台 & AI 副驾驶（Mail Copilot）
- **双向同步与线程聚合**：支持个人业务邮箱独立加密接入（IMAP / POP3 / SMTP），自动聚合往来线程，长历史邮件自动裁剪引用噪音。
- **中英双语对照 + 同步滚动审校**：外文收信自动提供清晰中文对照；AI 写信与回信支持多场景策略选择（初次破冰、跟进追单、澄清规格、推进样品/报价等）、评分拆解与品牌固定签名防重复保留。
- **企业级发信合规**：内置域名 SPF / DKIM / DMARC 体检、RFC 8058 一键退订头、可见退订链接、退订与硬退信自动抑制名单、发送状态核实与失败安全重试。

### 4. 社媒多渠道工作台 & 侧边实时互译
- 桌面端内置独立隔离会话的 **社媒工作台（支持 WhatsApp 等主流外贸沟通渠道）**，不串号、不丢登录态。
- 提供 **侧边实时自动翻译与一键发送辅助**，业务员用中文思考即可秒级输出自然地道的外贸英文回复，并与 CRM 客户档案、邮件和报价记录打通。
- 同时支持 **阿里巴巴等平台询盘邮件自动解析入池**，避免多渠道询盘漏跟。

### 5. 潜客挖掘、官网自动调研 & 海关贸易情报
- **搜索画像与线索池管理**：支持按行业/国家/关键词沉淀线索池、公共池领客与退回、Excel 批量导入与智能查重。
- **目标官网自动抓取调研**：自动提炼潜在买家的核心产品线、定位与采购线索，为 AI 写信提供真实个性化切入点，告别千篇一律的模板群发。
- **海关贸易数据与 AI 归因**：支持海关贸易记录导入、多维检索、互动追踪与 AI 采购规律归因分析。
- **每日跟进工作流（Daily Work & Deal Briefing）**：聚焦「社媒破冰 / 找采购负责人 / 推进报价」等高价值人工动作，每日自动生成重点客户简报与商机提醒。

### 6. 本地离线 RAG 企业知识库 & 确定性事实约束
- **完全离线、零数据外泄**：内嵌离线文档解析栈（支持 PDF、Word、Excel 与扫描件 **RapidOCR** 识别）与本地 **ONNX Embedding + Reranker + `sqlite-vec` 混合检索**。
- **审核发布机制与引用溯源**：支持草稿修订与正式发布版本分离、品牌行业话术卡（Brand Playbook）导入导出、条件生效策略（MOQ / 交期 / 证书适用范围）；AI 生成草稿优先锚定已核准企业资料，杜绝编造交期、价格或认证资质。

### 7. 产品目录、供应商核价、双模式报价/RFQ & 样品履约
- **产品与核价体系**：完整管理产品 SKU、缩略图、MOQ、阶梯参考价与供应商成本核价面板。
- **双模式报价 / RFQ 工作台**：支持快速报价与规范 RFQ 报价流、历史比价、版本追踪与多币种品牌 **PDF 报价单**自动渲染（支持中文字体嵌入、草稿水印与 ETag 缓存）。
- **商机看板与样品履约**：可视化商机阶段看板（Deal Board）、样品单管理与出运履约记录，覆盖从开发信到成交出货的完整链路。

### 8. Windows 单机全功能桌面端 & 私有极速 OTA 更新
- **真正开箱即用的 Local-First 桌面端（Electron 35）**：单安装包内置便携 MongoDB、隔离 Python OCR 解析环境、本地 ONNX 语义模型与 Web/Server 全栈服务，业务员双击安装即用，零运维门槛。
- **全新品牌视觉与卡片式自动更新**：无边框紫色品牌卡片更新窗口，展示版本跃迁、更新亮点、渐变进度条、实时网速（MB/s）与 **SHA-256 强制完整性校验**；覆盖升级 100% 自动保留本机业务数据、知识库索引与社媒登录态。
- **私有高速分发通道**：支持基于 **Cloudflare R2 私有存储桶 + Worker 令牌鉴权** 的独立私有更新源，实现国内免代理高速更新，同时彻底隔离外网访问。
- **单业务加密拆分与本机部署工具链**：支持将多项目主库按业务线一键导出独立加密数据包，业务电脑一键导入即拥有完全隔离的独立工作空间。

### 9. 企业级多租户安全架构 & GlobalSite 开放生态协议
- **组织 / 项目双层租户强隔离**：全模型注入租户隔离插件，配合细粒度 RBAC 角色（平台运营 / 组织管理员 / 项目管理员 / 销售 / 只读）。
- **纵深安全防护**：邮箱授权码、AI Key 与渠道凭据均采用独立用途派生的 **AES-256-GCM** 静态加密；Web 端采用 HttpOnly Cookie + Double-Submit CSRF + 显式项目上下文头；私有附件全程鉴权流式访问。
- **完整对外生态集成协议（OpenAPI v1）**：
  - **公开只读接口**：仅暴露经运营审核公开的产品与企业资料，默认隔离内部价格策略与话术；
  - **自助服务凭证管理**：项目级 Scope 权限控制、宽限期无缝轮换与即时吊销；
  - **幂等询盘写入**：支持外部独立站询盘幂等落库、防 SSRF 私有附件安全拉取与待审回复草稿生成；
  - **签名 Webhook 推送**：原始报文 HMAC-SHA256 签名（±300s 防重放）、公网 HTTPS + DNS 固定防 SSRF、失败重试与审计；
  - **OAuth2 + PKCE S256 / OIDC 身份提供端**：标准协议实现与业务服务凭证彻底隔离。

---

## 完整功能矩阵

| 业务域 | 已上线核心模块 |
| :--- | :--- |
| **自动开发引擎** | 4 视图实时驾驶舱（暖白/暗夜拓扑、3D 办公厅、3D 地球）、线索池自动领客、买方时区排程、3 步递进序列、今日动态队列、4 红线护栏、回信自动停表 |
| **潜客与情报** | 搜索画像、公共池领退、目标官网自动调研、海关贸易数据导入与 AI 归因、Excel 批量导入与查重 |
| **客户与商机** | 客户 360° 档案、联系人、标签、优先级、活动时间线、商机阶段看板、每日重点工作简报（Daily Work / Deal Briefing）、私有附件管理 |
| **邮件与合规** | IMAP/POP3/SMTP 双向邮件中心、三栏双语 AI 副驾驶、同步滚动审校、定时发送、模板与占位符、品牌签名防重复、SPF/DKIM/DMARC 检查、邮箱预热、退订抑制名单 |
| **社媒与全渠道** | 独立隔离会话 WhatsApp 社媒工作台、侧边实时自动翻译与一键回填、阿里巴巴询盘邮件自动解析入池 |
| **产品与成交** | 产品库（SKU / MOQ / 阶梯价）、供应商成本核价、双模式报价 / RFQ 工作台、多币种品牌 PDF 报价单、历史比价、样品单与出运履约跟踪 |
| **企业知识与 AI** | 多 AI Provider 管理（OpenAI 兼容 / DeepSeek / GLM 等）、离线文档/OCR 解析、本地 ONNX + `sqlite-vec` 混合检索与 Reranker 精排、品牌行业话术卡、离线/在线写作质量评测 |
| **桌面与私有部署** | Windows 一键离线桌面端（Electron 35）、全新品牌 Logo 与卡片式 OTA 更新、Cloudflare R2 私有鉴权更新源、Docker Compose 生产编排、单业务加密拆分导入导出 |
| **组织与开放集成** | 组织/项目多租户隔离、RBAC 权限体系、套餐计量、OpenAPI v1 服务凭证/询盘/HMAC Webhook、OAuth2 + PKCE / OIDC 身份提供端 |

---

## 安全与工程底座

| 维度 | 技术架构与工程实践 |
| :--- | :--- |
| **前端工作台** | React 18 · TypeScript · Vite · Tailwind CSS · Radix UI · Zustand · Three.js（3D 办公厅 & 3D 全球地球） |
| **服务端与后台** | Node.js `>= 22.12` · Express · TypeScript · Mongoose 8 · Zod 4 · 独立后台 Worker 进程解耦 |
| **数据与本地检索** | MongoDB 7/8（副本集事务 + 版本化迁移 `001`–`018`）· Python 3.12 · RapidOCR · ONNX Runtime · `sqlite-vec` |
| **桌面分发与更新** | Electron 35 · 纯 JS `resedit` PE 图标/元数据写入 · Cloudflare R2 + Worker 私有令牌鉴权 OTA · SHA-256 强制校验 |
| **安全与治理** | 多租户插件强隔离 · AES-256-GCM 凭据加密 · HttpOnly Cookie + CSRF · SSRF 防护 · 结构化审计日志 · 自动化安全与契约回归门禁 |

---

## English Overview

**GlobalCRM** is a production-grade, **local-first AI B2B Trade & Autonomous Outreach Operating System** built for cross-border export sales teams.

- **4-View Full-Screen Outreach Cockpit**: Real-time Light/Dark pipeline topology, a 3D Trade Office collaboration stage (Three.js), and a 3D Global Day/Night Earth visualizer mapped to real buyer countries and IANA timezones.
- **Buyer-Timezone Automation with 4 Strict Redlines**: Auto-pulls qualified leads, sends 3-step personalized outreach strictly within each buyer's local business hours (DST-aware), stops immediately on reply or unsubscribe, and enforces 4 deterministic redlines while silently self-healing formatting or transient provider errors.
- **Bilingual Mail Copilot & Social Translation Workbench**: Three-pane IMAP/SMTP email client with synchronized bilingual review, strategy-based AI reply drafting, domain deliverability checks, plus an isolated WhatsApp social workbench with side-by-side live translation.
- **Offline Local RAG & Policy Grounding**: Bundles offline document/OCR parsing (PDF/Word/Excel/RapidOCR) with local ONNX embeddings, reranking, and `sqlite-vec` hybrid retrieval so proprietary specs and pricing never leave the team's infrastructure.
- **End-to-End Quoting & Trade Intelligence**: Product catalog, supplier cost checking, dual-mode RFQ quoting with branded PDF generation, sample & shipment fulfillment tracking, website research, and customs trade intelligence.
- **Dual Deployment (Windows Standalone + Multi-Tenant Docker)**: Zero-dependency Windows installer with a branded card-style OTA updater backed by private Cloudflare R2 + Worker token authentication, alongside multi-tenant Docker Compose deployment with OpenAPI v1, HMAC Webhooks, and OAuth2/OIDC support.

---

## 版本演进里程碑

- **`v3.2.2`（2026-12）**：时间优先的「进行中 / 今日动态」自动开发队列与时间胶囊、桌面 `.exe` 品牌图标与元数据写入、Cloudflare R2 私有高速更新通道落地。
- **`v3.2.1`（2026-12）**：全新 GlobalCRM AI 销售伙伴品牌视觉全端换装、无边框卡片式自动更新窗口、4 条红线零死锁与后台静默自愈、全站业务员交互去技术化。
- **`v3.2.0`（2026-12）**：全屏四视图自动开发驾驶舱（暖白/暗夜拓扑、3D 办公厅、NASA 3D 地球）、线索池自动领客补位、双语回复同步滚动升级。
- **`v3.1.0`（2026-12）**：Windows 单机全功能离线桌面端与社媒多渠道实时翻译工作台上线。
- **`v2.7.0`（2026-11）**：AI 邮件副驾驶、本地离线 RAG 知识库、双模式报价/RFQ、海关贸易数据归因、单业务加密拆分部署与对外 OpenAPI / Webhook / OIDC 生态完备。

完整产品演进记录见：[CHANGELOG.md](CHANGELOG.md)。

---

## Open-Core 开源路线图

GlobalCRM 的核心商业工作台目前作为私有产品持续迭代；与此同时，我们计划陆续将系统中**高度通用、独立解耦的基础组件**以开源形式回馈社区：

- [ ] **Buyer Timezone & Workday Scheduler**：面向跨境外贸的买方国家 / IANA 时区与夏令时工作日发信窗口计算库（TypeScript）
- [ ] **B2B Reply & Unsubscribe Classifier**：面向外贸开发信的回信 / 自动回复 / 退订 / 硬退信轻量识别引擎
- [ ] **Electron Branded Card Updater**：美观的无边框卡片式 Windows 自动更新器 + Cloudflare R2 私有鉴权 Worker 模板
- [ ] **Offline Document OCR + ONNX Hybrid RAG Starter**：开箱即用的本地离线文档解析 + `sqlite-vec` 混合检索脚手架

> 如果你也看好 **AI + 跨境外贸 / Local-First 桌面应用 / B2B 自动化销售**，欢迎点亮右上角 **Star ⭐** 关注后续开源组件发布与产品动态！

---

## 交流与合作

- **产品讨论与建议**：欢迎前往 [GitHub Discussions](https://github.com/D77-jpg/GlobalCRM/discussions) 或 [Issues](https://github.com/D77-jpg/GlobalCRM/issues) 交流外贸 AI 实践与需求
- **版本更新记录**：查看 [CHANGELOG.md](CHANGELOG.md)
- **商务合作 / 团队试用**：欢迎通过 GitHub 主页或 Discussions 留言联系

<div align="center">
  <sub>GlobalCRM — AI-Powered Local-First B2B Trade OS · Built with craft for export sales teams © 2026</sub>
</div>
