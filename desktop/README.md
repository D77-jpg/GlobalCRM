# GlobalCRM Windows 桌面工作台

基于 Electron 内置官方 Chromium 浏览器，把现有 GlobalCRM 与官方 **WhatsApp Web / Instagram / LinkedIn** 放进同一个 Windows 软件窗口里：

- **独立持久登录**：WhatsApp、Instagram、LinkedIn 各自使用独立隔离目录（`persist:social-*`），与 CRM 登录态完全隔离；手机扫码登录一次，下次打开免重登。
- **WhatsApp 气泡实时中文翻译**：自动在收到的外语消息下方附一行中文译文，支持右上角一键开关；发送消息支持在右侧用中文输入，一键译成客户当地语言并填入输入框（由业务员本人按回车发送，绝不自动群发）。
- **右侧 CRM 销售助手实时联动**：切换聊天窗口时自动按手机号/账号匹配客户档案，显示自动开发第 1/2/3 封进度、报价单与关注卖点，聊完一键回写 CRM 跟进记录并可同步暂停自动开发信。

## 快速运行（Windows）

1. 双击本目录下的 `start-globalcrm-desktop.bat`（首次运行会自动安装依赖并打开桌面端，默认连接预览地址 `http://crm-preview.localhost:18138`）。
2. 如需连接正式域名，可在终端运行：
   ```powershell
   cd desktop
   node scripts/launch.cjs https://你的正式域名
   ```

## 打包 Windows `.exe` 安装包 / 免安装便携版

```powershell
cd desktop
npm install
npm run build:win
```

打包完成后可在 `desktop/release/` 目录找到：
- 安装包：`GlobalCRM 桌面工作台 Setup 1.0.0.exe`
- 绿色免安装版：`GlobalCRM 桌面工作台 1.0.0.exe`
