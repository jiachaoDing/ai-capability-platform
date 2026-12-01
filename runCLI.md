# Windows 本地开发

以下命令在 `D:\LibreChat` 的 PowerShell 中运行。启动 Docker Desktop 后，在独立的终端分别运行前端和后端。Node 版本见 `.nvmrc`，本机后端配置在 `.env.windows.local`。

## 1. 启动服务容器

| 服务                                   | 本机地址          | 用途                                                                            |
| -------------------------------------- | ----------------- | ------------------------------------------------------------------------------- |
| `librechat-windows-dev-mongodb-1`      | `127.0.0.1:27018` | 必需。MongoDB 单节点副本集 `rs0`，供后端存储数据及执行事务。                    |
| `librechat-windows-dev-mongodb-init-1` | 容器网络          | 启动时确认副本集配置并等待主节点就绪，执行成功后以 `Exited (0)` 结束。          |
| `librechat-windows-dev-meilisearch-1`  | `127.0.0.1:7700`  | 当前配置 `SEARCH=true`，开发搜索时随应用运行。                                  |
| `librechat-windows-dev-admin-panel-1`  | `127.0.0.1:3001`  | 按需运行，用于 Admin Panel。                                                    |
| `librechat-windows-dev-vectordb-1`     | 容器网络          | RAG 使用的 PostgreSQL/pgvector。当前 `RAG_API_URL` 为空，日常前后端开发可跳过。 |

MongoDB Compose 配置使用本机已有的 Docker 网络和数据卷。继续使用 `.env.windows.local` 中的 `LIBRECHAT_WINDOWS_MONGO_CONFIG_VOLUME` 和现有数据卷。

```powershell
docker compose --env-file .env.windows.local -f docker-compose.mongo-replica.windows.yml up -d --no-recreate mongodb mongodb-init
docker start librechat-windows-dev-meilisearch-1
```

MongoDB 的 Windows 连接配置为 `mongodb://127.0.0.1:27018/LibreChat?replicaSet=rs0&directConnection=true`。`directConnection=true` 让宿主机通过映射端口连接。副本集报告的成员地址 `mongodb:27017` 用于容器网络。

按需启动已有的管理面板容器。

```powershell
docker start librechat-windows-dev-admin-panel-1
```

核对容器和主节点状态。

```powershell
docker ps -a --filter label=com.docker.compose.project=librechat-windows-dev
docker exec librechat-windows-dev-mongodb-1 mongosh --quiet --eval 'const h = db.hello(); printjson({setName:h.setName,isWritablePrimary:h.isWritablePrimary});'
curl.exe --noproxy '*' http://127.0.0.1:7700/health
```

预期主节点返回 `setName: 'rs0'`、`isWritablePrimary: true`，Meilisearch 返回 `available`。MongoDB 的 Compose 文件只声明 `mongodb` 和 `mongodb-init`。如果 Compose 将同项目的其他容器列为 `orphan`，使用上面的命令分别管理这些容器并保留其数据卷。

## 2. 准备工作区构建产物

首次安装依赖，或切换分支后需要更新工作区产物时，在启动监听前执行。

```powershell
npm.cmd ci
npm.cmd run build:packages
```

已有依赖时可直接执行 `npm.cmd run build:packages`。只更新后端共享包时，按 `build:data-provider`、`build:data-schemas`、`build:api` 的顺序运行所需构建。构建脚本会清理各自的 `dist`，在停止相应监听后执行。

## 3. 后端自动重启

先根据要修改的源码，启动对应的构建监听。需要监听多个包时，每条命令各占一个终端。只改 `api/` 时可以跳过这一步。

| 源码目录                     | 自动构建命令                                                       |
| ---------------------------- | ------------------------------------------------------------------ |
| `packages/api/src`           | `npm.cmd run build:watch -w @librechat/api -- --no-clean`          |
| `packages/data-schemas/src`  | `npm.cmd run build:watch -w @librechat/data-schemas -- --no-clean` |
| `packages/data-provider/src` | `npm.cmd run build:watch -w librechat-data-provider -- --no-clean` |

首轮构建完成后，在后端终端运行以下命令。Nodemon 监听 Express 代码和后端共享包的构建产物。

```powershell
Remove-Item Env:HTTP_PROXY,Env:HTTPS_PROXY -ErrorAction SilentlyContinue
npm.cmd run backend:dev -- --exec 'node --env-file=.env.windows.local' `
  --ignore 'api/data/**' --watch api `
  --watch packages/api/dist --watch packages/data-schemas/dist --watch packages/data-provider/dist `
  --ext js,cjs,mjs,json --delay 1s
```

`api/server/index.js` 通过包的入口加载 `dist` 中的 JavaScript，因此只编辑 TypeScript 源码时，运行中的产物仍是上次构建的版本。项目默认的 Nodemon 配置还会忽略整个 `packages/`。启用上面的命令后，保存 `api/` 的 JavaScript 会触发 Nodemon 重启。保存 TypeScript 会先触发 `tsdown` 写入 `dist`，再触发 Nodemon 重启。`--no-clean` 保留独立生成的 OpenAPI 文件和类型声明。`data-provider` 的构建监听更新 JavaScript，类型声明可用 `npm.cmd exec -w librechat-data-provider -- tsc -p tsconfig.build.json` 更新。

修改 `.env.windows.local` 后重新启动后端终端里的命令。

## 4. 前端热更新

在前端终端运行以下命令，打开 `http://127.0.0.1:3090`。Vite 将 API 请求转发到 `127.0.0.1:3080`，保存 `client/src` 下的页面和组件会触发热更新。

```powershell
$env:HOST = '127.0.0.1'
$env:PORT = '3090'
$env:BACKEND_PORT = '3080'
npm.cmd run frontend:dev -- -- --strictPort
```

修改 `packages/client/src` 或 `packages/chat/src` 时，可在单独的终端分别执行 `npm.cmd run build:watch -w @librechat/client -- --no-clean` 或 `npm.cmd run build:watch -w @librechat/chat -- --no-clean`。如果重新构建共享包后 Vite 仍提供缓存的版本，使用 `npm.cmd run frontend:dev -- -- --strictPort --force` 重启前端。

## 5. 验证和停止

```powershell
curl.exe --noproxy '*' --fail http://127.0.0.1:3080/readyz
curl.exe --noproxy '*' --fail http://127.0.0.1:3090/api/config
Get-NetTCPConnection -LocalPort 3080,3090 -State Listen -ErrorAction SilentlyContinue
```

验证自动重启时，可以保存一次 `packages/api/src` 里的源码，查看构建监听的输出与随后出现的 Nodemon 重启日志，再访问 `/readyz`。验证前端热更新时，修改当前页面使用的组件并观察浏览器里对应的变化。

在对应终端按 `Ctrl+C` 停止前端、后端或构建监听。终端已关闭时，可用下面的命令定位 3080 的监听进程，并在确认命令行对应 LibreChat 后停止该 PID。

```powershell
Get-NetTCPConnection -LocalPort 3080 -State Listen | ForEach-Object {
  Get-CimInstance Win32_Process -Filter "ProcessId=$($_.OwningProcess)" |
    Select-Object ProcessId, CommandLine
}
# 将示例 PID 替换为上一步确认的进程 ID
# Stop-Process -Id 12345
```
