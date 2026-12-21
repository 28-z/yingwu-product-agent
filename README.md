# 映物 Studio · 商品图 Agent

使用 Dify Chatflow API 的本地商品图创作工作台，提供图片上传、浏览器压缩、实时生成进度、图片墙和下载。

## 本地运行

需要 Node.js 22.13 或更新版本。

```sh
cd product-agent
npm install
npm run secret:set
npm run dev
```

`secret:set` 会以隐藏输入方式接收你自己的 Dify API Key，并在服务端加密保存。密钥、主密钥和本地生成记录不会提交到仓库。

启动后访问 http://127.0.0.1:5173 ，保持服务运行即可生成图片。

详细的使用说明、Dify 字段配置与本地验收记录见 [项目文档](product-agent/README.md)。

## v1 仓库内容

- [商品图工作台](product-agent/) 包含前端、本地 Node 服务、Dify 接入代码和示例图片。运行时需要自行配置对应的 Dify Chatflow 和密钥。
- [映物商品图技能](skills/yingwu-product-images/SKILL.md) 可独立使用。将整个 `skills/yingwu-product-images` 目录复制到 `~/.codex/skills/` 后，可用 `$yingwu-product-images` 调用。
- 此版本保留了尚未完成的云端路由与 Vercel 配置。`app/api/cloud/[...path]/route.ts` 和 `app/api/health/route.ts` 引用的 `@/server/cloud` 模块缺失，当前全量 TypeScript 检查未通过。下级文档中的验收记录对应更早的本地版本。
