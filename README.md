<div align="center">

<a href="https://github.com/D77-jpg/GlobalCRM">
  <img src="assets/hero-banner.jpg" alt="GlobalCRM — AI-Native Local-First B2B Foreign Trade CRM" width="100%" />
</a>

<br />

<h1>GlobalCRM</h1>

<p>
  <strong>AI-Native, Local-First B2B Foreign Trade CRM Operating System</strong><br />
  面向跨境 B2B 外贸企业的本地优先全链路 AI CRM 操作系统<br />
  覆盖 <b>全渠道获客 · 线索深度背调 · 客户管理 · 邮件与社媒沟通 · 产品核价与 RFQ 报价 · 样品履约 · 私有知识库 · 全自动开发</b>
</p>

<p>
  <a href="https://github.com/D77-jpg/GlobalCRM/stargazers"><img src="https://img.shields.io/github/stars/D77-jpg/GlobalCRM?style=for-the-badge&color=6B5BFF&labelColor=1F1738" alt="GitHub Stars" /></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/release-v3.7.1-FF8A6B?style=for-the-badge&labelColor=1F1738" alt="Latest Release" /></a>
  <a href="https://github.com/D77-jpg/GlobalCRM/discussions"><img src="https://img.shields.io/badge/community-discussions-38BDF8?style=for-the-badge&labelColor=1F1738" alt="Discussions" /></a>
</p>

<p>
  <a href="#核心能力矩阵">核心能力矩阵</a> ·
  <a href="#架构与安全设计">架构与安全设计</a> ·
  <a href="#最新里程碑">最新里程碑</a> ·
  <a href="#english-overview">English Overview</a>
</p>

</div>

---

## 为什么做 GlobalCRM？

传统外贸 CRM 往往只是“录入表格的档案库”，而外贸业务员每天真正消耗精力的，是**找精准买家、查官网与采购人、写高质量个性化开发信、盯紧多轮跟进、在邮件与社媒间来回切换以及报价核价**。

**GlobalCRM** 是一套专为跨境 B2B 外贸团队打造的 **本地优先（Local-First）AI 外贸操作系统**：
- **核心数据掌握在自己手里**：Windows 单机全功能桌面端内置本机数据库、离线 OCR 文档解析与本地 ONNX 语义向量检索，不依赖第三方托管存储敏感客户与报价底价。
- **人机协同 + 100% 无人值守自动开发**：后台 4 条安全红线守护 3 轮个性化邮件触达与全自动自愈；前台「今日工作」作战台聚焦一线销售每日高价值客户推进、社媒破冰与成单转化。
- **零额外 API 费用的全渠道主动获客**：内置免费多渠道寻客雷达、展会/协会名录 AI 批量提取、免密钥官网候选探测、目标市场热力透视与获客渠道 ROI 复盘看板。

---

## 核心能力矩阵

| 模块 | 核心亮点 |
| :--- | :--- |
| **全渠道获客与线索池 2.0** | 免费多渠道寻客雷达（Google 高级语法 / Maps / LinkedIn X-Ray / 展会协会名录 / 近 7 天求购信号）、粘贴文本与公开名录网页 AI 批量提取、免密钥免费官网候选探测、单条一键 AI 深度背调卡、就地补录官网/邮箱、52WMB 海关活跃度解析与目标市场热力透视 |
| **每日工作作战台** | 聚焦业务员每日高意向推进：客户完整档案与采购规格一屏呈现、买家当地上班时间提示、WhatsApp / LinkedIn / Instagram / Facebook / 电话全渠道破冰话术与一键跳转发送、今日人工清单与跟进快录 |
| **无人值守自动开发** | 3 轮时区错峰个性化跟进、客户回复/退订/硬退信/授权失效 4 条安全红线守护、建连前异常与网络代理（含 Clash TUN）自动自愈、4 视图实时拓扑与 3D 全球时区地球仪 |
| **邮件中心 & 社媒直聊** | IMAP/POP3/SMTP 全链路收发、多语言双语对照审稿与 AI 辅助回复、硬退信自动识别拦截、桌面端嵌入式 WhatsApp / 社媒双栏实时翻译 |
| **产品核价、RFQ 与样品履约** | 多币种阶梯报价、RFQ 成本核价与 PDF 品牌化导出、样品打样寄送与签收跟进闭环 |
| **企业私有知识库（本地 RAG）** | 离线 PDF/Word/Excel/OCR 解析、本地 ONNX Embedding + `sqlite-vec` 混合向量检索、对外口径红线约束，确保 AI 写信与回复严格忠于企业真实资料 |
| **经营决策与渠道 ROI** | 8 段销售转化漏斗、获客渠道 ROI 归因复盘（按渠道横向对比回复率、报价数与成交金额）、Deal Radar 商机风险预警 |

---

## 架构与安全设计

<div align="center">
  <img src="assets/showcase-architecture.jpg" alt="GlobalCRM System Architecture" width="100%" />
</div>

- **本地优先桌面端（Electron + Portable MongoDB + Local ONNX）**：开箱即用、零环境配置，支持一键数据备份迁移与 ~31 MB 秒级增量热更新（SHA-256 完整性校验 + 双次启动失败自动回滚）。
- **企业级安全与合规**：多项目/多租户严格隔离、敏感凭证与密钥分级加密、外链与官网采集 SSRF 防护、邮件退订/硬退信黑名单全局拦截、个人中心头像与会话吊销保护。

---

## 最新里程碑

- **v3.7.x**：全渠道免费获客增长引擎（多渠道寻客雷达、名录/网页 AI 剪藏、免 Key 官网探测、市场热力透视、获客渠道 ROI 看板）+ 社媒破冰全渠道一键跳转。
- **v3.6.0**：客户线索池 2.0（全员一键 AI 深度背调、就地补录官网/邮箱、勾选精准批量补全）与发件箱硬退信风控精准化。
- **v3.5.x**：自动开发 100% 无人值守自愈引擎、个人中心与头像系统、左侧效率导航重构及团队内测全维度稳定性加固。

完整版本演进请见 [CHANGELOG.md](CHANGELOG.md)。

---

## English Overview

**GlobalCRM** is an **AI-Native, Local-First B2B Foreign Trade CRM Operating System** built for cross-border export teams.

- **Zero-API-Cost Multi-Channel Acquisition**: Built-in Acquisition Radar (Google advanced syntax, Google Maps, LinkedIn X-Ray, exhibitor/association directories, fresh buying signals), AI directory & webpage clipper, free candidate domain probing, country market heatmap, and Channel ROI attribution funnel.
- **Daily Sales Battle Deck**: Unified buyer dossier, live buyer working-hours indicator, one-click icebreaker scripts & jump links for WhatsApp, LinkedIn, Instagram, Facebook, and Phone, plus seamless RFQ quoting and sample tracking.
- **Self-Healing Autonomous Outreach**: Timezone-aware 3-step personalized email outreach protected by strict safety redlines, automatic transient recovery, and live multi-view telemetry.
- **Local-First Privacy & Offline RAG**: Ships as a zero-dependency Windows standalone desktop suite with embedded MongoDB, offline OCR/document parsing, local ONNX + `sqlite-vec` semantic search, and ~31 MB SHA-256 verified incremental hot-patches.

---

<div align="center">
  <sub>© 2026 GlobalCRM · Built for high-performing B2B export teams</sub>
</div>
