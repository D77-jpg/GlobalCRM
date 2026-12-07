<div align="center">

<a href="https://github.com/D77-jpg/GlobalCRM">
  <img src="assets/hero-banner.jpg" alt="GlobalCRM — AI-Native Local-First B2B Foreign Trade CRM" width="100%" />
</a>

<br />

<h1>GlobalCRM</h1>

<p>
  <strong>AI-Native, Local-First B2B Foreign Trade CRM Operating System</strong><br />
  面向跨境 B2B 外贸企业的本地优先全链路 AI CRM 操作系统<br />
  覆盖 <b>潜客发现 · 客户管理 · 邮件与全渠道沟通 · 产品核价与 RFQ 报价 · 样品履约 · 企业私有知识库 · 自动化开发</b>
</p>

<p>
  <a href="https://github.com/D77-jpg/GlobalCRM/stargazers"><img src="https://img.shields.io/github/stars/D77-jpg/GlobalCRM?style=for-the-badge&color=6B5BFF&labelColor=1F1738" alt="GitHub Stars" /></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/Release-v3.2.3-FF8A6B?style=for-the-badge&labelColor=1F1738" alt="Release v3.2.3" /></a>
  <a href="#-架构与数据主权"><img src="https://img.shields.io/badge/Local--First-Windows%20%2B%20Docker-10B981?style=for-the-badge&labelColor=1F1738" alt="Local-First" /></a>
  <a href="https://github.com/D77-jpg/GlobalCRM/discussions"><img src="https://img.shields.io/badge/Community-Discussions-38BDF8?style=for-the-badge&labelColor=1F1738" alt="Discussions" /></a>
</p>

<p>
  <a href="#-核心业务闭环">核心业务闭环</a> &nbsp;·&nbsp;
  <a href="#-六大产品支柱">六大产品支柱</a> &nbsp;·&nbsp;
  <a href="#-方案对比">方案对比</a> &nbsp;·&nbsp;
  <a href="#-架构与数据主权">架构与安全</a> &nbsp;·&nbsp;
  <a href="#-open-core-开源路线图">Open-Core 计划</a> &nbsp;·&nbsp;
  <a href="#-english-overview">English</a>
</p>

</div>

---

## 🎯 核心业务闭环

跨境 B2B 外贸不是“发几封开发信”或“翻译几条消息”，而是一条跨越数周乃至数月的长周期商业链路：**找客户 → 做背调 → 建档跟进 → 多渠道沟通 → 核价报价 → 寄样确认 → 成交履约 → 复购沉淀**。

**GlobalCRM** 致力于取代散落在 Excel、个人邮箱、海关网站、报价单文件夹与零散聊天软件中的割裂流程，为外贸企业提供一套**数据完全自主可控、AI 深度融入每个业务环节**的一体化 CRM 工作台：

```text
 线索发现与海关情报 ──▶ 客户 360° 档案与商机看板 ──▶ 邮件 / 社媒 / 询盘统一跟进
        ▲                                                      │
        │                                                      ▼
 企业私有知识库与 AI 规则护栏 ◀── 样品管理与出运履约 ◀── 产品库、供应商核价与 RFQ 报价
```

---

## 🧩 六大产品支柱

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>01 · 客户资产与商机管道（CRM Core）</h3>
      <p>完整的 B2B 客户 360° 档案、多联系人管理、分级标签、商机阶段看板（Deal Board）、全链路互动时间线、每日重点跟进简报（Daily Work）与私有附件留存——客户资产真正沉淀在公司，不随人员流动流失。</p>
    </td>
    <td width="50%" valign="top">
      <h3>02 · 潜客发现与海关贸易情报</h3>
      <p>内置搜索画像、公共线索池领退机制、Excel 批量导入与智能查重、目标买家官网自动背调，以及海关贸易数据导入查询与 AI 采购规律归因，帮助团队持续获取高质量精准买家。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>03 · 邮件中心、全渠道沟通与自动化开发</h3>
      <p>支持业务员个人邮箱 IMAP/SMTP 双向同步、域名 SPF/DKIM/DMARC 体检、邮箱预热控频与退订合规；整合独立隔离社媒沟通、平台询盘自动入池与买方时区自动化开发（回信自动停表、4 条业务硬红线防胡编）。</p>
    </td>
    <td width="50%" valign="top">
      <h3>04 · 产品目录、核价、RFQ 报价与履约</h3>
      <p>统一管理 SKU / MOQ / 阶梯价与供应商成本核价；提供双模式报价 / RFQ 工作台、多币种品牌 PDF 报价单导出、历史比价与版本追踪，并延伸至样品单管理与出运履约跟踪。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>05 · 企业私有离线 RAG 知识库</h3>
      <p>内嵌离线文档解析栈（PDF / Word / Excel / 扫描件 RapidOCR）与本地 <b>ONNX Embedding + Reranker + <code>sqlite-vec</code></b> 混合检索；配合品牌行业话术卡与审核发布机制，让 AI 辅助写作严格引用经核准的企业资料。</p>
    </td>
    <td width="50%" valign="top">
      <h3>06 · 本地优先部署、多租户安全与开放集成</h3>
      <p>同时支持零运维 <b>Windows 单机离线桌面端</b>（支持私有 R2 高速 OTA 更新）与 <b>Docker 多租户私有化部署</b>；内置组织/项目强隔离、AES-256-GCM 凭据加密，以及面向独立站的 OpenAPI v1 / HMAC Webhook / OIDC 协议。</p>
    </td>
  </tr>
</table>

---

## ⚖️ 方案对比

| 能力维度 | 传统通用 CRM / 表格 | 零散外贸工具 + AI 聊天框 | **GlobalCRM** |
| :--- | :---: | :---: | :---: |
| 专为跨境 B2B 外贸打造（海关 / 时区 / RFQ / 样品） | ❌ 需大量二开 | ⚠️ 工具割裂 | **✅ 原生全链路一体** |
| 客户档案 + 邮件 + 社媒 + 报价统一时间线 | ⚠️ 同步困难 | ❌ 数据分散 | **✅ 统一 360° 客户视图** |
| 企业资料与报价体系完全本地离线 RAG | ❌ | ⚠️ 需上传公有云 | **✅ 本地 ONNX + `sqlite-vec`** |
| 确定性业务护栏（价格 / 交期 / 寄样 / 退订防失控） | ❌ | ❌ 易产生幻觉 | **✅ 政策护栏 + 4 条硬红线** |
| 私有化数据主权与零运维交付 | ❌ 强绑定云 SaaS | ❌ 账号分散 | **✅ 单机桌面端 + Docker 私有部署** |
| 独立站与外部系统集成（OpenAPI / Webhook / OIDC） | ⚠️ 高阶版付费 | ❌ | **✅ 内置完整标准协议** |

---

## 🏗️ 架构与数据主权

<div align="center">
  <img src="assets/showcase-architecture.jpg" alt="GlobalCRM Local-First Offline RAG, Desktop OS & Private Cloud Architecture" width="100%" />
</div>

<br />

- **Local-First 数据主权**：所有客户数据、往来邮件、企业产品文档、向量索引与商业报价默认存储于企业自有服务器或业务本机，不经过任何第三方 SaaS 中转。
- **双形态灵活交付**：
  - **Windows 独立单机版（Electron 35）**：单安装包内置便携数据库、离线 OCR 与本地语义检索引擎，零运维双击即用；支持单业务加密数据包拆分导入与私有 Cloudflare R2 高速在线更新。
  - **Docker 私有团队版**：支持多组织 / 多项目租户强隔离、独立后台 Worker、副本集事务迁移（`001`–`018`）与生产级备份恢复演练。
- **纵深安全设计**：全模型租户隔离插件、独立用途派生 **AES-256-GCM** 静态凭据加密、HttpOnly Cookie + Double-Submit CSRF、防 SSRF 附件与 Webhook 投递，以及全链路结构化审计日志。

<br />

<details>
<summary><b>📋 展开查看完整功能清单与技术栈（34 业务工作台页面 · 42 接口域）</b></summary>

<br />

| 业务域 | 已上线功能模块 |
| :--- | :--- |
| **CRM 核心** | 客户 360° 档案、多联系人、标签与优先级、商机看板（Deal Board）、活动时间线、每日跟进简报（Daily Work / Deal Briefing）、私有附件 |
| **潜客与情报** | 搜索画像、公共线索池领退、Excel 批量导入查重、目标官网自动调研、海关贸易数据导入检索与 AI 归因分析 |
| **邮件与合规** | IMAP/POP3/SMTP 双向同步、长线程去噪、中英对照审校、AI 回复辅助、模板与品牌签名、SPF/DKIM/DMARC 体检、邮箱预热、退订抑制名单 |
| **自动开发与社媒** | 买方国家/IANA 时区 3 步递进开发、可视化实时流程与 3D 视图、4 条硬红线护栏与回信停表、独立隔离社媒沟通与实时翻译、平台询盘自动解析 |
| **产品、报价与履约** | 产品库（SKU / MOQ / 阶梯价）、供应商成本核价、双模式报价 / RFQ 工作台、多币种品牌 PDF 报价单、历史比价、样品单与出运履约跟踪 |
| **知识库与 AI 治理** | 多模型 Provider（OpenAI 兼容 / DeepSeek / GLM 等）、离线 PDF/Word/Excel/RapidOCR 解析、ONNX + `sqlite-vec` 混合检索、品牌话术卡、版本核准 |
| **安全与开放生态** | 组织/项目双层租户隔离、RBAC 角色体系、OpenAPI v1（公开读 / 服务凭证 / 幂等询盘 / HMAC Webhook）、OAuth2 + PKCE / OIDC 身份提供端 |

**核心技术栈**：React 18 · TypeScript · Vite · Tailwind CSS · Radix UI · Three.js · Node.js `>= 22.12` · Express · Mongoose 8 · MongoDB 7/8 · Python 3.12 · RapidOCR · ONNX Runtime · `sqlite-vec` · Electron 35 · Docker Compose。

</details>

<details>
<summary><b>📦 展开查看版本演进里程碑（v2.7 → v3.2）</b></summary>

<br />

| 版本 | 时间 | 核心里程碑 |
| :--- | :--- | :--- |
| **`v3.2`** | 2026-12 | 全新品牌视觉、买方时区自动化开发与 4 条红线零卡死机制、时间优先任务队列、卡片式更新器与 Cloudflare R2 私有高速更新通道 |
| **`v3.1`** | 2026-12 | Windows 单机全功能离线桌面端（内置便携库、OCR 与 ONNX 向量引擎）及社媒多渠道工作台上线 |
| **`v2.7`** | 2026-11 | 完整外贸 CRM 闭环：邮件 AI 副驾驶、本地离线 RAG、双模式 RFQ 报价与 PDF、海关贸易数据归因、单业务加密拆分部署、OpenAPI v1 / Webhook / OIDC |

完整记录见：[CHANGELOG.md](CHANGELOG.md)。

</details>

---

## 🌐 English Overview

**GlobalCRM** is an **AI-native, local-first B2B Foreign Trade CRM Operating System** purpose-built for cross-border export businesses.

Rather than piecing together spreadsheets, standalone email clients, customs portals, PDF folders, and generic AI chat tools, GlobalCRM unifies the entire export sales lifecycle under full data sovereignty:

- **End-to-End B2B CRM**: Customer 360° profiles, multi-contact management, visual deal pipelines, daily work briefings, and unified activity timelines.
- **Prospecting & Trade Intelligence**: Search profiles, shared lead pools, automated target-website research, and customs trade data attribution.
- **Compliant Omnichannel Communication**: Personal IMAP/SMTP sync with SPF/DKIM/DMARC checks, mailbox warmup, unsubscribe compliance, buyer-timezone autonomous outreach with 4 deterministic redlines, isolated social messaging, and platform inquiry parsing.
- **Quoting, Pricing & Fulfillment**: Product catalog (SKU/MOQ/tiered pricing), supplier cost verification, dual-mode RFQ quoting with branded multi-currency PDFs, sample orders, and shipment fulfillment tracking.
- **Offline Local RAG & Enterprise Security**: Built-in PDF/Word/Excel/RapidOCR parsing with local ONNX + `sqlite-vec` hybrid retrieval, multi-tenant organization/project isolation, AES-256-GCM credential encryption, and standard OpenAPI v1 / HMAC Webhooks / OIDC integrations.
- **Flexible Delivery**: Ships as both a zero-ops **Windows Standalone Desktop App (Electron 35)** with private Cloudflare R2 OTA updates and a **self-hosted Docker Compose** multi-tenant stack.

---

## 🚀 Open-Core 开源路线图

GlobalCRM 商业核心目前作为私有产品持续打磨；与此同时，我们计划陆续将系统中**高度通用、独立解耦的基础能力**开源回馈社区，欢迎通过 **Star ⭐** 与 **Discussions** 告诉我们你最希望先开源哪一项：

| 规划开源组件 | 解决的问题 | 状态 |
| :--- | :--- | :---: |
| **`buyer-timezone-scheduler`** | 跨境 B2B 买方国家 / IANA 时区与夏令时工作日排程库（TypeScript） | `Planned` |
| **`b2b-reply-guard`** | 外贸邮件回信 / 自动休假 / 退订 / 硬退信轻量确定性识别器 | `Planned` |
| **`electron-r2-private-updater`** | 无边框卡片式 Windows 更新窗口 + Cloudflare R2 口令鉴权 Worker 模板 | `Planned` |
| **`local-onnx-rag-starter`** | 离线文档 OCR + ONNX Embedding / Reranker + `sqlite-vec` 混合检索脚手架 | `Planned` |

---

## ⭐ Star History & 交流合作

<div align="center">
  <a href="https://star-history.com/#D77-jpg/GlobalCRM&Date">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=D77-jpg/GlobalCRM&type=Date&theme=dark" />
      <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=D77-jpg/GlobalCRM&type=Date" />
      <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=D77-jpg/GlobalCRM&type=Date" width="660" />
    </picture>
  </a>
</div>

<br />

<div align="center">
  <p>
    如果你关注 <b>跨境外贸数字化</b>、<b>AI-Native B2B CRM</b> 或 <b>Local-First 私有化软件</b>，<br />
    欢迎点亮右上角 <b>Star ⭐</b>，或在 <a href="https://github.com/D77-jpg/GlobalCRM/discussions"><b>Discussions</b></a> 交流需求、探讨开源组件或洽谈合作！
  </p>
  <p>
    <a href="https://github.com/D77-jpg/GlobalCRM/discussions">💬 社区讨论</a> &nbsp;·&nbsp;
    <a href="https://github.com/D77-jpg/GlobalCRM/issues">💡 建议反馈</a> &nbsp;·&nbsp;
    <a href="CHANGELOG.md">📜 更新日志</a>
  </p>
  <sub>GlobalCRM — AI-Native Local-First B2B Foreign Trade CRM © 2026</sub>
</div>
