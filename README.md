<p align="center">
  <img src="src/main/resources/assets/blocklingo/icon.png" width="160" alt="BlockLingo icon">
</p>

<h1 align="center">BlockLingo</h1>

<p align="center">
  <strong>Streaming bilingual Minecraft chat on your trusted LAN.</strong>
</p>

<p align="center">
  <a href="https://github.com/tsukastore/BlockLingo/actions/workflows/release.yml"><img src="https://github.com/tsukastore/BlockLingo/actions/workflows/release.yml/badge.svg" alt="CI and Release"></a>
</p>

<p align="center">
  <strong>English</strong> · <a href="#简体中文">简体中文</a>
</p>

## English

BlockLingo is a client-side Fabric mod for Minecraft: Java Edition 26.2. It starts an authenticated LAN WebUI alongside the game, mirrors Minecraft chat in a bilingual interface, and streams translations from any OpenAI-compatible Chat Completions endpoint you choose.

> [!IMPORTANT]
> BlockLingo is client-only. It does not need to be installed on the Minecraft server. Its WebUI uses plain HTTP and is intended only for a trusted local network.

### Features

- Shows player chat and non-action-bar game messages in the WebUI, preserving the original text while the translation streams in.
- Translates incoming messages into your reading language.
- Translates ordinary outgoing chat from Minecraft or the WebUI before sending it; commands always bypass translation.
- Lets you disable translation so ordinary chat passes through unchanged.
- Supports a complete custom `/chat/completions` URL, a model name, and an optional Bearer API key.
- Discovers models from a compatible `/models` endpoint while always allowing manual model entry.
- Keeps up to 300 recent bilingual messages in local history and restores them after a page refresh.
- Works from phones, tablets, and computers on the same LAN through a token-protected WebUI.
- Restricts settings changes, model discovery, and connection tests to the computer running the mod; LAN devices receive a read-only settings view.

### Requirements

| Component | Version |
| --- | --- |
| Minecraft | 26.2 |
| Java | 25 |
| Fabric Loader | 0.19.3 or newer |
| Fabric API | 0.155.2+26.2 |
| Gradle Wrapper | 9.5.1 |
| Fabric Loom | 1.17.16 |
| Bundled Node.js | 24.18.0 |
| Bundled npm | 11.6.2 |

### Build

Use JDK 25:

```bash
./gradlew build
```

Gradle downloads the pinned Node.js and npm versions, installs the locked frontend dependencies, type-checks the TypeScript source, and bundles the browser script into the mod JAR. A system-wide Node.js installation is not required.

For focused WebUI work:

```bash
./gradlew typecheckWeb
./gradlew buildWeb
```

The TypeScript source lives in `src/client/web/`. Generated browser code is written to `build/generated/clientWeb/`; do not edit the generated `app.js`.

### CI and releases

`.github/workflows/release.yml` runs the complete Gradle build for pull requests and every push to `main`. On `main`, it creates `v<mod_version>` and publishes the runtime JAR when that release does not already exist. Bump `mod_version` in `gradle.properties` before publishing a new version; later commits with the same version continue to run CI without replacing an existing release.

### Install

1. Install Fabric Loader and Fabric API for Minecraft 26.2.
2. Copy `build/libs/blocklingo-0.1.0.jar` into the client instance's `mods` directory.
3. Start Minecraft. No server-side installation is required.

The packaged icon is declared in `fabric.mod.json` and appears in compatible mod-list interfaces such as Mod Menu.

### First-time setup

1. Start Minecraft and join a world or server. BlockLingo exposes the local WebUI at `http://localhost:8765/` by default.
2. Open that address on the computer running the mod. A loopback visit pairs automatically.
3. Open **调谐设置** (Tuning Settings) and enter a complete Chat Completions URL. Add an API key only if your provider requires one.
4. Fetch and select a model, or enter its ID manually. Then choose your reading language and outgoing target language.
5. Test the model connection and save the settings.
6. Use **复制配对地址** (Copy Pairing Address) to obtain the token-bearing LAN URL, then open it on another device on the same trusted network.

A valid endpoint is the complete URL that accepts the `POST` request:

```text
https://api.example.com/v1/chat/completions
```

BlockLingo sends `stream: true` and reads standard `data: {...}` / `data: [DONE]` events. A one-shot Chat Completions JSON response is also accepted as a compatibility fallback.

Model discovery is derived only from an endpoint ending in `/chat/completions`; BlockLingo replaces that suffix with `/models` and reads standard `data[].id` entries. Providers without a models endpoint remain usable through manual model entry.

Until a model is configured, the WebUI asks for setup and blocks browser-originated chat. Minecraft chat continues normally and is not intercepted.

### Local data and security

BlockLingo stores configuration and history only on the computer running the mod:

- `.minecraft/config/blocklingo.json` contains the endpoint, model, API key, languages, bind address, port, and access token.
- `.minecraft/config/blocklingo-history.json` contains up to 300 recent bilingual chat records.

On POSIX file systems, BlockLingo makes a best-effort attempt to restrict both files to the current user. Raw API keys and access tokens are never returned through public settings, Bootstrap, SSE, ordinary JSON responses, or logs.

The access token cannot be disabled. Rotating it disconnects existing event streams. Because the WebUI uses plain HTTP, do not forward its port or expose it directly to the public internet. Chat text is sent to the model provider you configure, so review that provider's privacy policy before use.

### License

[MIT](LICENSE)

---

<a id="简体中文"></a>

## 简体中文

BlockLingo 是面向 Minecraft: Java Edition 26.2 的纯客户端 Fabric Mod。它随游戏启动一个带访问口令的局域网 WebUI，把 Minecraft 聊天同步到双语界面，并通过你选择的 OpenAI Chat Completions 兼容端点流式翻译消息。

> [!IMPORTANT]
> BlockLingo 只需安装在客户端，Minecraft 服务器无需安装。WebUI 使用明文 HTTP，仅适用于可信的本地网络。

### 功能

- 在 WebUI 中显示玩家聊天和非动作栏游戏消息，始终保留原文，并流式补全译文。
- 将收到的其他语言翻译成你的阅读语言。
- 拦截从 Minecraft 聊天框或 WebUI 发出的普通聊天，翻译后再发送；命令始终绕过翻译。
- 可关闭翻译，让普通聊天原样通过。
- 支持完整的自定义 `/chat/completions` URL、模型名称和可选的 Bearer API 密钥。
- 可从兼容的 `/models` 接口获取模型列表，同时始终允许手动输入模型 ID。
- 在本地保存最多 300 条最近双语消息，页面刷新后可恢复。
- 同一局域网中的手机、平板和电脑可通过带口令的 WebUI 使用。
- 设置修改、模型发现和连接测试仅允许在运行 Mod 的电脑上进行；局域网设备只能查看只读设置。

### 环境要求

| 组件 | 版本 |
| --- | --- |
| Minecraft | 26.2 |
| Java | 25 |
| Fabric Loader | 0.19.3 或更高版本 |
| Fabric API | 0.155.2+26.2 |
| Gradle Wrapper | 9.5.1 |
| Fabric Loom | 1.17.16 |
| 内置 Node.js | 24.18.0 |
| 内置 npm | 11.6.2 |

### 构建

使用 JDK 25：

```bash
./gradlew build
```

Gradle 会下载固定版本的 Node.js 与 npm、安装锁定的前端依赖、检查 TypeScript，并把浏览器脚本打包进 Mod JAR；无需在系统中预先安装 Node.js。

只检查或构建 WebUI 时：

```bash
./gradlew typecheckWeb
./gradlew buildWeb
```

TypeScript 源码位于 `src/client/web/`。浏览器产物写入 `build/generated/clientWeb/`，不要直接编辑生成的 `app.js`。

### CI 与自动发版

`.github/workflows/release.yml` 会为 Pull Request 和每次推送到 `main` 的提交运行完整 Gradle 构建。`main` 中尚不存在对应 Release 时，流程会自动创建 `v<mod_version>` 并发布运行时 JAR。发布新版本前请先修改 `gradle.properties` 中的 `mod_version`；相同版本的后续提交仍会运行 CI，但不会覆盖已经存在的 Release。

### 安装

1. 为 Minecraft 26.2 安装 Fabric Loader 和 Fabric API。
2. 将 `build/libs/blocklingo-0.1.0.jar` 放入客户端实例的 `mods` 目录。
3. 启动 Minecraft；服务器端无需安装。

图标已通过 `fabric.mod.json` 打包配置，会显示在 Mod Menu 等兼容的 Mod 列表界面中。

### 首次设置

1. 启动 Minecraft 并进入世界或服务器。BlockLingo 默认在 `http://localhost:8765/` 提供本机 WebUI。
2. 在运行 Mod 的电脑上打开该地址；loopback 访问会自动完成配对。
3. 打开**调谐设置**，填写完整的 Chat Completions URL。仅在服务要求鉴权时填写 API 密钥。
4. 获取并选择模型，或手动填写模型 ID；随后选择阅读语言和发出目标语言。
5. 测试模型连接，成功后保存设置。
6. 使用**复制配对地址**取得带口令的局域网 URL，再从同一可信网络中的其他设备打开。

端点必须是可直接接收 `POST` 请求的完整地址：

```text
https://api.example.com/v1/chat/completions
```

BlockLingo 会发送 `stream: true`，并读取标准 `data: {...}` / `data: [DONE]` 事件。兼容端点若返回一次性 Chat Completions JSON，也能作为回退读取。

模型发现只会从以 `/chat/completions` 结尾的端点推导：BlockLingo 将该后缀替换为 `/models`，并读取标准 `data[].id`。没有模型列表接口的服务仍可通过手动输入模型 ID 使用。

在模型配置完成前，WebUI 会提示进行设置并阻止网页端发言；Minecraft 聊天仍会正常放行，不会被拦截。

### 本地数据与安全

BlockLingo 只在运行 Mod 的电脑上保存配置和历史：

- `.minecraft/config/blocklingo.json`：端点、模型、API 密钥、语言、监听地址、端口和访问口令。
- `.minecraft/config/blocklingo-history.json`：最多 300 条最近双语聊天记录。

在 POSIX 文件系统上，BlockLingo 会尽力把两个文件限制为仅当前用户可读写。原始 API 密钥和访问口令不会通过公开设置、Bootstrap、SSE、普通 JSON 响应或日志返回。

访问口令不能关闭。轮换口令会断开现有事件流。由于 WebUI 使用明文 HTTP，请勿进行公网端口转发，也不要直接暴露到互联网。聊天原文会发送给你配置的模型服务，使用前请查看该服务的隐私政策。

### 许可证

[MIT](LICENSE)
