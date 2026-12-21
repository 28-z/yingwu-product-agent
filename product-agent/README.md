# 映物 Studio · 商品图 Agent

本地商品图创作工作台。一个输入区 + Chat 对话流，不使用 Dify iframe。

## 启动与验收

```sh
cd product-agent
npm run dev
```

打开 http://127.0.0.1:5173 。`npm start` 也会启动同样的本地服务。需要 Node.js 22.13+；本机依赖与密钥已配置。首次在其他电脑运行时先 `npm install`，再 `npm run secret:set`，按隐藏输入提示填入 Dify 应用密钥。

1. 点击「试用文件夹里的商品照」，或点击「商品原图」上传 JPG、PNG、WebP、HEIC/HEIF 照片，也支持拖入。图像在浏览器里转换为 JPEG、处理方向并剥离元数据，按质量与尺寸逐级压缩至 **3,000,000 字节以内**；超过 60 MB 的原始文件会提示换图。HEIC 走浏览器原生解码，必要时动态加载 heic2any。
2. 点击「设置」，检查 7 种比例、3 种场景和 1–4 张数量。默认 1:1 / 两种都要 / 2 张。“两种都要”至少需要 2 张；3 张时商品展示 2 张、人机交互 1 张。
3. 可填写创作要求，点击「生成」。节点进度来自 Dify SSE；显示实际用时，不伪造百分比。复杂工作流可能超过 2 分钟，单场景最长等待 8 分钟。
4. 完成后检查图片墙，点图放大，点击每张「下载」。生成图片已下载到本地，不依赖 Dify 临时链接长期有效。
5. 刷新页面，确认同一浏览器能恢复记录和未完成任务。点击「基于这次继续创作」载入原图与参数，修改要求再生成；Dify conversation_id 按场景延续。「新创作」重置输入和会话上下文，旧结果仍留在聊天流。
6. 可用一张超过 3 MB 的手机照片验收压缩，查看上传后显示的文件大小。选空文件、非图像或无商品图片时，应显示具体错误，保留可重试入口。

## 接口与架构

- React / Vinext 前端：`app/page.tsx`、`app/globals.css`。
- 浏览器压缩：`lib/compress-image.ts`；手机 HEIC 转换按需加载。
- Node.js 后端：`server/index.mjs`，仅绑定 `127.0.0.1:8787`。
- 前端仅访问同源 `/api/*`，开发服务器代理到本地后端；不携带 Dify API Key。
- `POST /api/jobs` 接收压缩照片和参数，立即返回 job ID。后端执行 Dify 请求，`GET /api/jobs/:id/events` 推送进度。SSE 自动重连按 Last-Event-ID 补发，**重连不会重复提交付费生成**。
- 文件、对话和生成结果按 HttpOnly、SameSite=Strict 的本地会话 cookie 隔离；拒绝非本机 Host 与非同源 Origin。
- 本地记录、原图、生成图片保存于 `.data/`。关闭页面不会取消正在生成的任务；停止后端会中断任务，重启后会标记中断错误。
- 服务端只下载工作流实际返回的 HTTPS 图片地址，拒绝内网地址和非图像响应；单张下载限 30 MB。浏览器下载通过受会话保护的图片 ID 接口完成，不提供任意 URL 代理。

### Dify 实际配置

通过 `GET https://api.dify.ai/v1/parameters` 读取并确认：

| 输入字段 | 用途 |
| --- | --- |
| `product_image` | `type: image` + `transfer_method: local_file` + `upload_file_id` |
| `ratio` | 1:1、3:4、4:3、2:3、3:2、16:9、9:16 |
| `sence` | 注意原应用拼写；纯商品展示场景 / 人机交互场景 |
| `count` | 数字类型，页面约束 1–4 |

调用顺序：`POST /files/upload` → `POST /chat-messages`，`response_mode: streaming`。上传与对话使用相同 `user`。

**本应用的识图节点还需要 `files: [商品文件]` 对话附件。** 仅传 `inputs.product_image` 时，实测会返回“没有明确的商品主体”。因此后端同时设置这两个位置。

“两种都要”在后端拆成两个并行 Chatflow 请求，总数量按用户选择分配，每个场景保存独立 conversation_id。消费 `node_started`、`node_finished`、`message`、`message_file`、`message_end`、`workflow_finished` 和 `error`；解析最终图片 URL 并保存。失败或数量不足会明确提示，已成功的图片仍保留。

官方文档：
- [Chatflow API](https://docs.dify.ai/en/api-reference/guides/chatflow)
- [发送消息](https://docs.dify.ai/en/api-reference/chat-messages/send-chat-message)
- [上传文件](https://docs.dify.ai/en/api-reference/files/upload-file)
- [流式事件](https://docs.dify.ai/en/api-reference/guides/streaming)
- [应用参数](https://docs.dify.ai/en/api-reference/applications/get-app-parameters)

## 密钥保护

`npm run secret:set` 从终端隐藏输入读取密钥，用 **AES-256-GCM** 加密；密文保存于 `.secrets/dify.enc.json`，解密主密钥独立保存在 `.secrets/master.key`。目录权限 700，文件权限 600，均已 Git 忽略。也支持由服务端环境提供 `DIFY_API_KEY` 或 `DIFY_MASTER_KEY`。

密钥从不进入前端代码、浏览器存储、HTML 或网络请求；只在后端内存解密，并通过 HTTPS Bearer 发给 Dify。Vite 明确禁止访问 `.secrets/`、`.data/`、环境文件与 Git 元数据。

本地加密不能防止拥有这台电脑完整文件权限的人同时读取密文和主密钥。正式部署时应将主密钥放到平台 Secret Manager，增加用户登录、限流和额度限制。本项目按要求仅本地运行，未公开发布。

## 检查命令

```sh
npm run typecheck
npm run build
```

按要求未编写自动化测试。构建用于验证前端可编译；本项目的可运行入口为 `npm run dev` / `npm start`，包含独立的 Node 后端，不是一个可直接上传的静态页面。

## 本次实测结果（2026-12-02）

- 使用文件夹内奥妙商品照，经页面上传、压缩后提交真实 Dify 请求；1:1、两种都要、2 张。
- 成功返回两张 2048 × 2048 PNG，分别为商品展示与人机交互，约 4.10 MB / 4.04 MB；总耗时 276 秒（4 分 36 秒），包括一次图片传输超时后的恢复。
- 结果文件：`outputs/商品展示-实测.png`、`outputs/人机交互-实测.png`；运行摘要：`outputs/生成记录.json`。
- 在浏览器手动上传 36.01 MB 的 4000 × 3000 PNG 压力样图，压缩结果 2.51 MB。未将此压力样图发给 Dify。
- 页面手动验证：7 种比例可见、切换 9:16、单一场景选 1 张、切回两种场景自动恢复至少 2 张、图片放大、逐张下载、刷新恢复记录、手机宽度布局。
- 实际点击下载已保存到本机 Downloads。HEIC 解码分支已实现并编译通过，本文件夹没有 HEIC 原片，未做 HEIC 真机实测。
- `npm run typecheck` 与 `npm run build` 通过。明文密钥扫描无匹配；对密文、主密钥、私有记录的 HTTP 直访均返回 403。
