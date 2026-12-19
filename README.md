<div align="center">

<img src="mail-view/public/brand/icon.svg" width="64" height="64" alt="z-mail" />

# z-mail

**基于 Cloudflare 全家桶的自托管邮箱服务**

二次开发自 [cloud-mail](https://github.com/maillab/cloud-mail)，UI 全面重设计，功能持续扩展

[![Version](https://img.shields.io/badge/Version-v3.6.21-6366f1)](https://github.com/vikHwan/xi-mail/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Stars](https://img.shields.io/github/stars/vikHwan/xi-mail?style=flat&color=6366f1)](https://github.com/vikHwan/xi-mail/stargazers)
[![Telegram](https://img.shields.io/badge/Telegram-@pk__oa-26A5E4?logo=telegram)](https://t.me/pk_oa)

[简体中文](README.md) | [繁體中文](README-zh-TW.md) | [English](README-en.md)

</div>

只需一个托管在 Cloudflare 的域名，即可免费部署一套支持多账户、多域名、层级权限的完整邮箱平台。运行在 Workers + D1 + KV + R2 之上，无服务器成本。

---

## 📸 预览

| 诗笺登录模板 | 浮岛导航 |
|:---:|:---:|
| ![诗笺登录模板](doc/images/template/Verse.png) | ![浮岛导航](doc/images/layout/FloatingIsland.png) |
| **域名管理** | **数据分析** |
| ![域名管理](doc/images/system-setting-domain.png) | ![数据分析](doc/images/analysis.png) |

更多界面截图见[在线预览](https://xi-mail-docs.azx.us/guide/preview)。

## ✨ 主要特性

- **邮件收发**：多邮箱管理、邮件搜索、写信回复与验证码提取；兼容 Resend、QueenSMTP、SendFlare 和 Cloudflare Email。
- **域名与过滤**：后台管理多个域名，支持发件人黑白名单和关键词过滤。
- **用户与权限**：角色分级、注册码注册、CSV 批量导入用户、邮箱转移、限时收件箱分享与会话管理。
- **第三方登录**：支持 NodeLoc、Telegram、Discord、GitHub、Google、LinuxDo，绑定已有邮箱后即可登录。
- **界面定制**：9 套登录模板、4 种导航布局，支持自定义主题色、多语言管理和邮件翻译。
- **灵活部署**：支持一体部署、独立前端、多 Worker 实例与收信子 Worker。
- **API 集成**：通过全局 API Token 查询邮件，方便接入其他工具。

---

## 📥 CSV 批量导入用户

管理员进入「用户列表」后点击「导入 CSV」，可下载模板并一次导入最多 200 个用户。

- 文件使用 UTF-8 CSV，首行固定为 `email,password,role`。
- `password` 留空时自动生成强密码，`role` 可填角色名称或 ID，留空使用默认角色。
- 重复邮箱、非法地址或弱密码只影响对应行，导入结果会列出成功与失败原因。
- 创建成功后可下载包含邮箱和密码的结果 CSV，请及时保存。

## 📬 子域名逐地址路由

当根域名继续使用其他邮箱服务商时，可以让 z-mail 只负责 `@mail.example.com` 这类子域名。Cloudflare 子域名不支持 Catch-all，因此 Worker 会在创建、导入或恢复邮箱时自动新增 literal Email Routing 规则，并在删除时移除本实例拥有的规则。

该能力由部署工具注入以下环境配置后自动启用；未配置时保持原有的 Catch-all 模式不变：

- `EMAIL_ROUTING_ZONES`：收件子域名到 Cloudflare Zone ID 的 JSON 映射。
- `EMAIL_ROUTING_WORKER`：路由目标 Worker 名称。
- `EMAIL_ROUTING_TOKEN`：Secret，需具备 Email Routing Rules 读写权限。

---

## 🧩 浏览器插件

配套 Chrome 插件可在浏览器中查看邮件、复制验证码和管理邮箱。

| 收件箱 | 阅读邮件 | 深色 · 切换邮箱 |
|:---:|:---:|:---:|
| ![插件收件箱](doc/images/plug-in/inbox.png) | ![插件阅读邮件](doc/images/plug-in/reader.png) | ![插件深色模式](doc/images/plug-in/mailbox-dropdown-dark.png) |

- 收件、已发送、写信与回复，列表可直接复制验证码
- 多邮箱切换、管理及新邮件提醒
- 支持悬浮窗口、浅色和深色外观

**安装**：下载[浏览器插件](doc/plug-in/chrome-plug.zip)并解压，在 `chrome://extensions` 开启「开发者模式」后加载解压目录，再填写自己的站点地址和账号登录。

需要 Chrome 120 及以上。

---

## 🚀 部署

[![部署到 Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2FvikHwan%2Fxi-mail)

查看 [在线部署文档](https://xi-mail-docs.azx.us/guide/deploy)，包含 Cloudflare 图形界面部署、命令行部署、首次初始化、域名收信配置和后续更新教程。

---

## 🛠️ 技术栈与结构

后端 Cloudflare Workers + Hono + Drizzle ORM + D1 / KV / R2；前端 Vue 3 + Vite + Element Plus + Pinia + TailwindCSS 4 + vue-i18n。

```
z-mail/
├── wrangler.toml      # Git 界面部署：构建命令已内置，控制台不用填 Path
├── mail-worker/       # 主 Worker：API、业务逻辑、鉴权、数据库迁移
├── mail-view/         # Vue 3 前端：布局、页面、登录模板、主题色、i18n
├── mail-worker-sub/   # 子 Worker 模板：仅收信 + API，附部署与接口文档
└── doc/images/        # 截图
```

---

## 💬 社区与支持

[GitHub](https://github.com/vikHwan/xi-mail) · [Telegram @pk_oa](https://t.me/pk_oa) · 上游项目 [maillab/cloud-mail](https://github.com/maillab/cloud-mail)

若本项目对你有帮助，欢迎捐赠 USDT 支持持续开发：

| 网络 | 地址 |
|------|------|
| BEP20 (BSC) | `0x555390f5c07cf76cc344f42612196e8669e3586b` |
| TRC20 (TRON) | `TVqK4thJCsaaWvp1Dah9F5CFZ1iqw75f4G` |

---

## 📄 许可证

[MIT License](LICENSE)。上游项目 [maillab/cloud-mail](https://github.com/maillab/cloud-mail) 同样采用 MIT 许可证，本项目保留其原始版权声明。
