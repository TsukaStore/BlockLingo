# BlockLingo Agent Guide

本文件适用于整个仓库。修改应保持范围小、行为明确，并优先沿用现有实现方式。

## 项目概况

- BlockLingo 是 Minecraft: Java Edition 26.2 的纯客户端 Fabric Mod；不要加入服务端安装要求或服务端专用逻辑。
- 构建目标为 Java 25，使用仓库内的 Gradle Wrapper 9.5.1、Fabric Loom 1.17.16、Fabric Loader 0.19.3 和 Fabric API 0.155.2+26.2。
- Mod 在游戏进程内启动局域网 HTTP/WebUI，将 Minecraft 聊天接入兼容 OpenAI Chat Completions 的流式翻译服务。
- WebUI 是直接打包进 JAR 的 HTML/CSS/JavaScript；源码使用 React 与严格 TypeScript，Gradle 通过锁定版本的 Node、pnpm、TypeScript 和 Vite 生成固定路径的生产资源，并用 Vitest 运行 Web 单元测试。Vite 服务仅用于开发预览；不要为 Mod 加入额外前端运行时服务。

## 目录职责

- `src/main/java/`：不依赖 Minecraft 客户端环境的纯 JVM 逻辑。可独立测试的解析、校验和转换逻辑优先放在这里。
- `src/client/java/dev/blocklingo/BlockLingoMod.java`：Fabric 客户端入口、事件注册和生命周期收尾。
- `src/client/java/dev/blocklingo/chat/`：聊天记录、历史仓库、收发流程和翻译任务编排。
- `src/client/java/dev/blocklingo/config/`：本地配置、规范化、敏感字段和原子持久化。
- `src/client/java/dev/blocklingo/llm/`：Chat Completions HTTP 客户端及流式响应处理。
- `src/client/java/dev/blocklingo/web/`：内嵌 HTTP API、静态资源路由、Token 鉴权和 SSE 广播。
- `src/client/web/`：WebUI React/TypeScript 源码、共享类型、API/SSE 适配与组件；入口为 `main.tsx`。
- `src/client/resources/blocklingo-web/`：Vite 的 HTML/CSS 静态源码；直接编辑这里的 `index.html` 和 `assets/style.css`。完整生产资源树由 `buildWeb` 写入 `build/generated/clientWeb/blocklingo-web/`，不要在源码目录保留或手改生成资源。
- `src/main/resources/fabric.mod.json`：Mod 元数据源；版本由 Gradle 从 `gradle.properties` 展开，不要硬编码展开后的版本。
- `src/test/java/`：JUnit Jupiter 测试，包路径应与生产代码对应。
- `src/test/web/`：Vitest WebUI 单元与组件渲染测试。

不要手改 `.gradle/`、`build/`、`run/`、`out/` 或其中复制、生成的资源和报告。不要把现有 `build/test-results` 当作当前源码的验证结果；每次相关改动后重新运行测试。Wrapper 升级应通过 Gradle Wrapper 任务完成，不要直接替换或编辑二进制 JAR。

## 架构约束

### Source Set 与线程

- `src/main` 不得引用 `net.minecraft.client` 或 `src/client` 中的类型；所有 Minecraft/Fabric 客户端交互留在 `src/client`。
- HTTP 请求、模型调用和历史写盘必须留在现有后台执行器，不能阻塞 Minecraft 的渲染或网络线程。
- 从后台线程访问 HUD、玩家、连接或发送聊天时，必须通过 `Minecraft.execute(...)` 切回客户端线程。
- 新增执行器时必须设置合理的上限，并在对应生命周期的 `close()` 中关闭。不要把当前有界翻译队列、SSE 客户端队列或数据大小限制改成无界。
- `ConfigStore.snapshot()` 返回副本；持久配置变更必须走 `ConfigStore.update()`。不要直接修改快照并假设它会保存。
- `ChatRecord` 会跨线程更新。变更 `translation`、`status` 或 `error` 后，要同步考虑历史 checkpoint 和对应 SSE 事件。

### 聊天行为

- 未配置或停用翻译时，Minecraft 原聊天应正常放行；配置完成后，普通聊天才被拦截并异步翻译发送。
- 命令必须继续绕过普通聊天翻译流程。
- 保留译后消息的 own-echo 去重，避免自己发出的译文再次作为入站消息处理。
- 发送前按 Unicode code point 检查 Minecraft 的 256 字符上限。
- 非 actionbar 的 GAME 消息可以进入处理流程；overlay/actionbar 消息不得进入翻译和历史。
- 所有失败路径都应让用户得到可理解的状态，同时不能让翻译异常终止游戏客户端。

### LLM 契约

- 配置值是可直接 `POST` 的完整 `/chat/completions` URL，不是 API base URL。
- 模型发现只从 `/chat/completions` 后缀派生 `/models`，并解析标准 `data[].id`。
- 更换 endpoint 时，不得在未明确提供新密钥的情况下复用旧 provider 的 API key。
- 不要跟随重定向把 `Authorization` 转发到其他地址。
- 保留请求体、上游响应、翻译输出、模型 ID 和模型数量限制。调整限制必须说明实际需求并补边界测试。
- 流式响应使用标准 `data: {...}` 与 `data: [DONE]`；一次性 Chat Completions JSON 只是兼容回退。

## Web 与安全边界

以下均属于不可弱化的产品约束：

- API 只接受 loopback、site-local、link-local 或 IPv6 unique-local 客户端，并且所有 API 都需要访问口令。
- `PUT /api/settings`、`POST /api/test` 和 `POST /api/models` 只能从运行 Mod 的本机 loopback 访问。
- `PUT /api/preferences` 允许已认证的局域网客户端修改翻译模式与语言路线，但不得扩展到端点、模型、密钥、监听地址、端口或访问口令。
- 浏览器的 `POST`/`PUT` 必须保持 `application/json` 与同源检查。
- 访问口令比较保持常量时间；Cookie 保持 `HttpOnly`、`SameSite=Strict` 和当前作用域。
- 访问口令只能轮换，不能关闭。轮换后应断开现有 SSE 连接。
- 原始 `apiKey` 和 `accessToken` 绝不能进入公开设置、Bootstrap、SSE、普通 HTTP JSON、日志、测试 fixture 或文档。公开接口只返回 `apiKeyConfigured` / `accessTokenConfigured`；带口令的分享地址只能返回给 loopback 客户端。
- 保留 CSP、`nosniff`、禁止 framing、`no-referrer` 和 `no-store` 等响应头。不要用 `dangerouslySetInnerHTML` 或 `innerHTML` 拼接聊天或上游数据。
- 服务是可信局域网内的明文 HTTP，不要扩大为公网入口，也不要加入绕过 LAN 判断的兼容路径。

后端 API 或 SSE 事件名、字段、状态发生变化时，必须同步更新 `src/client/web/` 中的契约、规范化与事件路由。`SseHub` 会同时发送 named event 和 generic envelope，前端依赖去重逻辑；不要只修改其中一种格式。新增静态资源时，还要同步更新 `BlockLingoHttpServer.staticAsset()` 的白名单、Content-Type 和必要的 CSP。

## 持久化

- 配置和历史分别写入 Fabric config dir 下的 `blocklingo.json` 与 `blocklingo-history.json`。
- 保留临时文件写入后原子替换的流程；文件系统不支持原子移动时才使用现有降级路径。
- 在 POSIX 文件系统上继续 best-effort 限制为仅当前用户读写。
- 配置读写要避免泄露密钥；历史损坏或写入失败不能阻止客户端启动和聊天继续工作。
- 运行时的 `.minecraft/config/blocklingo*.json` 含本地状态和敏感信息，不得提交、复制进仓库或输出其真实内容。

## 代码风格

- Java 使用 UTF-8、4 空格、K&R 大括号和显式 import；沿用现有 `final` 类与短 Javadoc 风格。
- JSON 使用 Gson 的结构化 API，不手工拼接 JSON 文本。
- Gradle Groovy 文件沿用 tab 缩进，依赖和版本集中维护在 `gradle.properties` 或现有 dependency block。
- TypeScript 保持严格模式、2 空格、分号和显式的 wire 类型窄化；React 组件使用 PascalCase，Hook、函数、变量和非组件模块使用 camelCase。组件通过 props、回调和局部 Hook 装配，不引入全局事件总线。
- CSS 优先复用 `:root` token 和现有组件命名，保留语义 HTML、ARIA、键盘操作、移动端断点、粗指针适配及 `prefers-reduced-motion`。
- 仓库没有统一 formatter/linter；不要因局部任务产生全文件无关格式化。

## 验证

先确保 Gradle 使用 JDK 25；Java 17 无法配置当前 Loom，且 `options.release = 25`。

- 纯逻辑或单元测试改动：`./gradlew test`
- 仅检查 WebUI 类型：`./gradlew typecheckWeb`
- 仅运行 WebUI 测试：`./gradlew testWeb`
- 仅生成 WebUI 浏览器产物：`./gradlew buildWeb`
- Java、资源、元数据或交付前完整验证：`./gradlew build`
- 需要定向运行时：`./gradlew test --tests dev.blocklingo.llm.ModelCatalogTest`
- 涉及 Fabric 事件、线程切换、内嵌服务器、SSE、浏览器交互或鉴权：在具备图形环境时用 `./gradlew runClient` 做游戏内手工验证。

Web/安全改动至少核对 localhost 管理流程、带口令的局域网发言与受限偏好设置流程、SSE 重连、设置轮换口令后的断流，以及桌面和移动宽度。`build` 成功只证明资源已打包，不能替代这些运行时检查。

## Agent 操作要求

- 涉及登录态、系统钥匙串、已认证 CLI 或复用本机凭据的命令，必须申请提权并在沙盒外运行。
- 不输出访问令牌、API key、Cookie 或本地运行配置中的真实敏感值。
- 没有明确要求时，不发布、不上传、不创建 PR，也不改动仓库外的游戏实例或用户配置。
