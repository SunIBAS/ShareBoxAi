<p align="center">
  <img src="docs/favicon.svg" width="78" alt="FreeDrive Logo" />
</p>

<h1 align="center">FreeDrive</h1>

<p align="center">
  <strong>Self-hosted cloud storage with a familiar Drive-like UX.</strong><br/>
  Single Go binary, embedded SQLite, disk-backed storage, admin panel, modern web UI, desktop sync client, and Android app.
</p>
<p align="center"><strong>Licensed under MIT</strong></p>

<p align="center">
  <a href="https://abdullaabdullazade.github.io/freedrive/"><img src="https://img.shields.io/badge/Website-freedrive-blue?style=flat-square" alt="Website"/></a>
  <a href="https://github.com/abdullaabdullazade/freedrive/releases"><img src="https://img.shields.io/github/v/release/abdullaabdullazade/freedrive?style=flat-square" alt="Release"/></a>
  <a href="https://github.com/abdullaabdullazade/freedrive/stargazers"><img src="https://img.shields.io/github/stars/abdullaabdullazade/freedrive?style=flat-square" alt="Stars"/></a>
  <a href="https://github.com/abdullaabdullazade/freedrive/blob/master/LICENSE"><img src="https://img.shields.io/github/license/abdullaabdullazade/freedrive?style=flat-square" alt="License"/></a>
  <a href="https://github.com/abdullaabdullazade/freedrive"><img src="https://img.shields.io/github/go-mod/go-version/abdullaabdullazade/freedrive?style=flat-square" alt="Go version"/></a>
  <a href="https://github.com/users/abdullaabdullazade/packages/container/freedrive"><img src="https://img.shields.io/badge/GHCR-ghcr.io%2Fabdullaabdullazade%2Ffreedrive-2496ED?style=flat-square&logo=docker&logoColor=white" alt="GHCR image"/></a>
</p>

<p align="center">
  <a href="https://github.com/abdullaabdullazade/freedrive/releases/latest"><strong>Download FreeDrive for Windows, macOS, Linux, and Android</strong></a>
</p>

---

## 本仓库说明（相对上游的改动）

操作层面的东西——怎么起服务、首次建号、共享目录怎么配、配置项与运维——都收在 **[docs/USAGE.md](docs/USAGE.md)**。下面几节是本 fork 相对上游的改动档案。

### 它来自哪个项目

本仓库是开源项目 **[abdullaabdullazade/freedrive](https://github.com/abdullaabdullazade/freedrive)**（MIT License）的修改版（fork），在其之上增加了「匿名共享目录」「首次启动创建管理员」「运行时配置文件」「默认中文界面」「用户组与权限继承」五项能力，其余功能保持上游实现。

上游是一个单文件 Go 自托管网盘：一个二进制内嵌 Web 前端与 SQLite，文件存本地磁盘，带管理后台、用户私有空间、加密上传、桌面同步客户端和 Android 客户端。

### 为什么这么改（需求 → 实现）

| 需求 | 本仓库的实现 |
|---|---|
| 先能编译、能跑 | 纯 Go 单模块，`go build ./cmd/freedrive` 即可；`go vet`、`go test ./...` 全绿 |
| 未登录也能访问指定内容 | `/public` 与侧边栏「公共共享目录」（`/shared-dirs`）都用网盘同一套界面，未登录访客只看到这一页 + `/api/v1/public/mounts/*` 接口 |
| 共享目录里的文件要能像网盘文件一样预览 | `/public` 支持图片、视频、音频、PDF 与文本（含 markdown/JSON/代码）就地预览：点文件名或「预览」打开查看器，`?view=1` 让服务端以内联方式返回，非预览类型自动回退成下载 |
| 默认中文 | 服务启动即简体中文（`zh-CN`），登录页、`/setup`、`/public`、管理后台全部中文化 |
| 管理员指定哪些目录共享、只读还是读写、谁能写 | 管理后台 → 共享目录：每个挂载可设 `只读` / `读写`；读写目录还能按「用户组」或「具体用户」勾选可写入成员，管理员始终可写 |
| 单文件打包 + 在线改配置后重启 | `go build -trimpath -ldflags="-s -w"` 产出约 25 MB 单文件；后台改端口/语言/挂载后「保存并重启服务」原地生效 |
| 安装时不要填管理员账号 | 空库启动后浏览器进入 `/setup`，第一个账号即管理员，安装脚本不再问密码 |
| 挂载系统已有目录，而不是新建空间 | 填宿主路径（`D:\\共享资料`、`/srv/docs`），文件留在原处，不做复制 |
| 用户体系控制「谁能看到哪些数据」 | 私有空间按 `owner_id` 隔离（上游原有）；每个挂载再叠加 `公开所有人 / 仅登录用户 / 指定用户` 三档可见范围 |
| 用户组继承权限，管理员可给单个用户加权限 | 新增用户组（`user_groups`）与 5 项能力；生效权限 = 组权限 ∪ 用户额外权限，管理员角色隐含全部权限 |
| 新建用户时选的是「用户组」而不是「角色」 | 管理后台 → 用户 → 「新建用户」弹窗里的下拉是**用户组**（读取 `/admin/users` 同一份组列表，含每个组的权限条数），邀请链接把 `group_id` 一起带到注册流程（迁移 V20 给 `invite_links` 加 `group_id`），注册完成后新账号直接进该组；「角色」只在用户抽屉里作为单独字段保留 |
| 登录不只能填邮箱，用户名也行 | `POST /auth/login` 的 `email` 字段同时接受账号邮箱或用户名（也接受显式的 `username` / `identifier` 字段）；服务端按「含 `@` 走邮箱、否则先查用户名再回退邮箱」解析，两者都不区分大小写；界面登录框的标签改成「邮箱或用户名」 |
| 每页都能「生成提示词」让 AI 排方案 | 管理后台每个段落页头都有「生成提示词」：点开先读一份实时快照（`GET /admin/config/snapshot`：5 项能力、用户组、账号、邀请、共享目录与公共共享文件清单、服务器设置），拼成一段完整中文提示词，含平台现状、10 条硬规则（`指定用户` 至少要选一个账号、`只读` 不能带写名单、路径必须存在、名单上限 100 组 / 500 人、改挂载要重启…）、工作流程（AI 先问不超过 5 个必要问题、列出冲突、最后只给一个 `json` 代码块）与 JSON 字段说明；可一键复制或下载成 `.md` |
| 把 AI 给的 JSON 贴回来就能完成复杂操作 | 同一页头的「根据 JSON 完成配置」：贴入 JSON 后先「预演」只返回「会做什么、和平台哪里冲突」，不写任何数据；确认后「应用」按 `groups` → `users` → `invites` → `mounts` → `settings` 顺序执行，一次可建组、建号（不给密码就由服务器生成 12 位并只显示一次）、发邀请、加共享目录、改服务器设置；同一份 JSON 里的组/账号可以互相引用（先建组再把人放进该组）。任一处有问题就整体不写入，返回逐条中文原因 |
| 未登录访客随时能转成登录用户 | 公共共享目录页在列表上方常驻一条横幅：「你正以访客身份浏览公共共享目录，登录后可以进入自己的云盘」+「登录」按钮；点按钮（或侧边栏那个「登录」入口、横幅空白处）直接在应用内切到登录页，不刷新整页。当前所在地址（含 `/shared-dirs/{id}?path=…` 深链）先存进 `sessionStorage` 的 `fd_post_login_route`，登录成功后自动回到同一个目录，而不是落到根目录；回退键从登录页退回去也会重新显示访客界面 |

### 改动清单（按文件）

**新增**

| 文件 | 作用 |
|---|---|
| `internal/publicshare/config.go` | 运行时配置文件 `freedrive.json`（端口、语言、挂载列表）、可见范围归一化与校验、挂载可见性判断、按用户组/按用户的可写名单 |
| `internal/publicshare/fs.go` | 挂载目录的安全文件操作：路径解析、防 `..`/符号链接逃逸、列目录、打开、上传、建目录、删除 |
| `internal/appctl/appctl.go` | 重启信号：后台保存配置后触发进程原地重启 |
| `internal/api/handlers/setup_handler.go` | 首次启动状态查询与创建首个管理员（首个用户自动 `admin`） |
| `internal/api/handlers/public_share_handler.go` | 共享目录的列表/列文件/下载/上传/建目录/删除，同一套逻辑服务匿名访客与登录用户；按请求计算 `can_write`（支持按用户单独授权）；一次性下载票据 |
| `internal/api/handlers/system_handler.go` | 后台读取/保存运行时配置、重启服务、按路径保留挂载 ID |
| `cmd/freedrive/web/public.html`（已删除） | 旧的独立匿名共享页，现在 `/public` 直接由 `index.html` 以访客模式打开，不再有第二套界面 |
| `cmd/freedrive/web/setup.html` | 首次启动创建管理员页 |
| `internal/domain/group.go` | 用户组模型与 5 项能力定义（`file.upload`、`folder.create`、`share.link`、`file.delete.permanent`、`mount.write`）、权限归一化与合并规则、默认组 ID |
| `internal/repository/sqlite/group_repo.go` | 用户组 CRUD；删除组时把成员迁回默认组 |
| `internal/service/permissions.go` | 计算账号生效权限（组合组权限与用户额外权限） |
| `internal/api/handlers/group_handler.go` | `/api/v1/admin/groups` 增删改查接口 |
| `internal/api/handlers/admin_config_handler.go` | `GET /admin/config/snapshot`（平台实时快照：能力、用户组、账号、邀请、共享目录、设置、端口/语言/配置文件路径）与 `POST /admin/config/apply`（声明式 JSON 配置：预演 / 应用，按组 → 账号 → 邀请 → 挂载 → 设置的顺序执行，任一处出错整体不写入） |
| `scripts/test-web-signin.cjs` | 访客转登录的前端测试：回来地址的存取与一次性消费、站外/相对地址被拒、存储不可用时的回退、横幅标记与 CSS 规则、中文本地化键、以及 `app.js` / `auth.js` 的接线 |

**修改**

| 文件 | 改动 |
|---|---|
| `cmd/freedrive/main.go` | 去掉安装期建号与密码校验；把 `freedrive.json` 的端口/语言应用到配置；端口被占用时重试；监听重启信号并重新拉起进程；启动日志打印 `/public` 地址与配置文件路径 |
| `internal/config/config.go` | `Language` 字段；端口允许被运行时配置文件覆盖 |
| `internal/api/router.go` | 新增 `/setup`、`/public` 页面路由，`/api/v1/setup/*`、`/api/v1/public/mounts/*`、`/api/v1/mounts/*`、`/api/v1/shared/download`、`/api/v1/admin/system/*` 接口路由 |
| `internal/adminsettings/settings.go` | 新增 `ExplicitLanguage()` / 默认语言 `zh-CN`（原来默认英文） |
| `internal/adminsettings/language_test.go` | 断言默认语言为 `zh-CN` |
| `internal/repository/sqlite/migrations.go` | 迁移 V19：建 `user_groups`、插入含全部权限的「默认用户组」、`users` 增加 `group_id` / `extra_permissions` 并把已有用户归入默认组；迁移 V20：`invite_links` 增加 `group_id`（邀请链接携带用户组） |
| `internal/repository/sqlite/user_repo.go` | 读写用户所属组与额外权限；新账号自动进入默认组；新增 `GetByUsername`；邀请链接读写 `group_id` |
| `internal/domain/user.go`、`internal/repository/interfaces.go` | 用户增加 `GroupID` / `GroupName` / `ExtraPermissions` / `Permissions` 字段；新增 `GroupRepository` 接口 |
| `internal/api/middleware/auth.go` | 鉴权中间件解析生效权限，新增 `RequireCapability` 服务端强制校验；新增 `RequireMountWrite`，让「目录级授权」无需用户组 `mount.write` 即可上传/建目录/删除 |
| `internal/api/handlers/admin_handler.go`、`user_handler.go` | 建号/改号支持 `group_id` 与 `extra_permissions`；用户列表与 `/me` 返回组名与生效权限 |
| `internal/api/router.go`、`cmd/freedrive/main.go` | 接入用户组仓储；上传、建文件夹、建分享链接、永久删除、写挂载前校验对应能力 |
| `cmd/freedrive/web/index.html` | 登录页增加「公共共享目录」入口；侧边栏增加「公共共享」；管理后台增加「共享目录」导航；公共共享目录页增加访客转登录的常驻横幅（`#public-signin-banner` + `#public-signin-btn`） |
| `cmd/freedrive/web/js/admin_panel.js` | 新增「共享目录」段：挂载表格、两步式权限抽屉（基础信息 + 游客/登录用户操作项 → 确认最终权限并自动补齐游客权限）、端口与语言、保存并重启、复制公共链接、重启后等待服务恢复；新增「用户组」段与用户抽屉里的组选择、额外权限勾选；页头右侧新增「生成提示词」「根据 JSON 完成配置」两个按钮与对应弹窗（实时快照拼提示词、复制/下载、JSON 预演与应用的逐条结果） |
| `cmd/freedrive/web/js/api.js` | 新增 `systemConfig` / `saveSystemConfig` / `restartServer`；用户组 CRUD 与 `can()` 能力判断；新增 `configSnapshot` / `applyConfig` |
| `cmd/freedrive/web/css/admin.css` | 页头右侧按钮组 `.admin-header-right` / `.admin-header-btn` |
| `cmd/freedrive/web/js/app.js` | 按生效权限隐藏界面上无权使用的入口（上传、新建文件夹等）；访客页的「登录」横幅与侧边栏登录入口同走 `enterSignInFromPublic()`（存回来地址、切到登录页、聚焦账号框）；回退键在访客路由上重新显示访客界面（`showVisitorShell()`） |
| `cmd/freedrive/web/js/auth.js` | `rememberReturnRoute()` / `takeReturnRoute()`（`sessionStorage` 的 `fd_post_login_route`，只接受站内路径，一次性消费）；登录成功的唯一出口 `completeLogin()` 改用它决定落地路由，访客登录后回到原来的共享目录 |
| `cmd/freedrive/web/css/main.css` | 访客转登录横幅 `.public-signin-banner` / `-text` / `-btn`：仅 `#app.anonymus` 下 `display: flex`，管理后台模式隐藏 |
| `cmd/freedrive/web/js/bootstrap.js` | 库为空（还没有任何账号）时自动跳到 `/setup` |
| `cmd/freedrive/web/js/i18n.js` | 默认语言 `zh-CN` |
| `scripts/install.sh` | systemd 安装不再询问管理员邮箱/密码，改为提示打开 `/setup`；写入 `FREEDRIVE_CONFIG` |
| `.env.example`、`docker-compose.yml` | 去掉必填的 `ADMIN_PASSWORD`；新增 `FREEDRIVE_CONFIG`；compose 增加共享目录挂载示例 |
| `.gitignore` | 忽略运行时生成的 `/freedrive.json` 等 |
| `README.md` | 本说明 + 首次启动、共享目录、配置项、单文件构建章节 |

### 安全边界（本次改动相关）

- 挂载只能访问配置里的绝对路径：`..` 与符号链接逃逸由服务端 `resolve()` 拒绝，返回 403/404。
- 私有目录下载走**一次性、60 秒有效、绑定路径的下载票据**（`GET /api/v1/shared/download?ticket=`），所以私有文件仍是普通链接下载，不需要把 JWT 放进 URL；票据用过即失效。
- 匿名访客只能看到 `公开所有人` 的挂载；`仅登录用户` / `指定用户` 对匿名请求返回 **404**（不暴露目录是否存在）。
- `指定用户` 不选任何账号时保存会被拒绝（400），避免出现「谁都看不到」的配置。
- 用户私有空间隔离沿用上游：文件/文件夹带 `owner_id`，配额独立，共享只发生在显式授权上。
- 能力校验在服务端路由中间件执行（`RequireCapability` / `RequireMountWrite`），前端隐藏按钮只是体验优化，绕过界面直接调接口同样返回 `403 {"error":"permission denied: <capability>"}`。
- 共享目录的写权限是「目录级」的：管理员在选人弹窗里点名某个账号后，即使该账号所在用户组没有 `mount.write`，也只能在这一个目录里上传/建目录/删除，其他目录仍然只读。

### 用户组与权限继承

用户组是一份可复用的权限模板，用户默认继承所在组的**全部**权限；管理员还可以在用户身上额外勾选权限，实现「组内统一 + 个别人加开」。

**5 项能力**（括号内为接口报错时出现的能力名）

| 能力 | 允许的操作 |
|---|---|
| 上传文件 `file.upload` | 上传文件、创建断点续传会话 |
| 新建文件夹 `folder.create` | 创建文件夹 |
| 创建分享链接 `share.link` | 生成公开分享链接 |
| 永久删除 `file.delete.permanent` | 彻底删除文件/文件夹（回收站清空等） |
| 写入共享目录 `mount.write` | 在读写挂载目录里上传、建目录、删除；若该目录单独指定了可写用户/用户组，那些账号无需此项能力也能写 |

**生效规则**

1. `admin` 角色隐含全部 5 项能力，不受组限制。
2. 普通用户：生效权限 = 所属组权限 ∪ 该用户的额外权限（只增不减，去重后按固定顺序返回）。
3. 首次升级会由迁移 V19 自动创建「默认用户组」，它含全部 5 项权限，并把已有用户全部归入，因此升级后行为与之前一致。
4. 新账号自动进入 `default-group`；删除某个组时，其成员自动迁回默认组，不会出现「无组」用户。
5. 「默认用户组」不可删除；组里不认识的权限名保存时会被过滤掉。

**使用方式**

管理后台 → 用户组：新建组、勾选权限、查看成员数；用户列表的「用户组」列显示归属，点开用户抽屉可以改组，并额外勾选该用户独有的权限。

用户组页是一组一张卡：卡片头是组名输入框、`默认组` / `N 位成员` 徽章与删除按钮，下面是整宽的说明输入框，再下面是 5 项权限的芯片（点一下即切换，勾选的芯片用主色描边），底部「保存用户组」为页脚。默认组不可删除，删组时成员自动回到默认组。相关样式是 `themes.css` 里的 `.ad-*`（走主题 token，深浅主题都跟着走）。

### 共享目录：上传与删除分成两档

一个读写挂载有两种授权，可以叠加、也可以只给第一种：

| 字段 | 允许的操作 |
|---|---|
| `write_groups` / `write_users` | 上传、新建文件夹、删除（完全写） |
| `create_groups` / `create_users` | 只上传与新建文件夹，删除会被服务端拒绝 |

所以"甲组能删能传、乙组只能传、其余人只读、未登录也能看"是这样配的：挂载设为 `mode: rw`、`visibility: public`，甲组填进「可写入的用户组」，乙组填进「仅可上传的用户组（不能删除）」。写名单与上传名单都非空时，名单外的人（含未登录访客）一律只读；只要任一名单非空，匿名访客就不能写。

判定落在三处：`internal/publicshare/config.go` 的 `CanCreate` 与 `CanWrite`（`GrantsCreate` 先看完全写、再看上传名单）；`internal/api/middleware/auth.go` 的 `RequireMountCreate`（上传、建目录）与 `RequireMountDelete`（删除）；公开路由在 `internal/api/handlers/public_share_handler.go` 里用同一个 `canCreate` / `canWrite` 分别把关。挂载视图同时返回 `can_write` 与 `can_create`，前端据此显隐删除按钮与上传入口（`filemanager.js` 的 `mountCreateAllowed()`）。

后台界面在「管理后台 → 共享目录」：表格一行一条挂载，只显示名称、系统路径、谁能看到 / 谁能上传 / 谁能删除、启用开关与「设置 / 删除」。点「设置」或「添加目录」开一个**两步式**抽屉：

1. **基础信息与权限** —— 目录信息（显示名称、系统路径、启用）在上；游客（未登录）也是一张同样的小表：一行「未登录的访客」，列是那三个操作项 `浏览 / 下载`、`上传 / 新建文件夹`、`删除`，三项都不勾等于游客完全看不到这个目录。下面「登录用户（自动包含游客权限）」是一张**表格**：一行一个对象（先「默认 / 全体登录用户」，再每个用户组、每个指定账号），列同样是那三个操作项，勾选框就在格子里；对象名后面带「N 位成员」或「指定账号」的标签，账号与用户组分色徽章，移除按钮单独占最右一列。**各条目独立勾选、互不影响**，所以「财务组只上传、设计组上传加删除」就是这样配出来的。要加对象就点这一段落标题右边的两颗按钮——`＋ 添加用户组` 与 `＋ 添加账号`：点开是一个弹窗，只列还没加进来的那一类对象，点一行选中、再点页脚的「添加」才落到表里（点「取消」什么都不改）。抽屉里没有任何下拉，选项不会混在一起。没有互相禁用的灰区，勾选之间的关系当场就生效（勾「删除」自动带出「上传」与「浏览」，取消「浏览」会连带清掉另两项）。
2. **确认最终权限** —— 一张一览表：行是对象（游客、全体登录用户、每个用户组 / 指定账号），列是那三个操作项，只写最终能做什么；若某个登录用户 / 用户组 / 指定账号勾得比游客少（或比「全体登录用户」少），这里会自动补齐，表格上打「已自动修复」标，表上方逐条写清补了哪几项、为什么补。点「确认保存」后，若有自动修复会先弹一个说明窗，确认才写入草稿；没有修复就直接写入。

补权限的规则只有一条：**登录用户必须包含游客的全部权限**，指定对象又必须包含「全体登录用户」的权限；「能上传或删除的人必须先能浏览」是结构性从属，读取层就补上、不计入自动修复清单。

因此「全体登录用户」那一行是**地板**：它勾了上传或删除，所有登录用户都会拿到这两项，下面给某个组收窄也收不回去。界面上不藏这件事——第 1 步勾到上传或删除时，那一行下面立刻浮出一条说明与「改按组分配」按钮，点一下就把这一行收回成游客那一档；第 2 步的表上方会再说一次，并给同一个按钮。想让不同用户组拿到不同权限，就是「全体只浏览 + 各组自己勾」。

页脚仍是两步：`取消` / `下一步：确认最终权限`，之后变成 `返回修改` / `确认保存`；保存后先写进草稿，再点列表页的「保存共享目录」落盘。管理员对这些挂载永远可写，不受名单限制。


**接口**

- `GET /api/v1/admin/groups` → `{groups:[...], permissions:[...]}`
- `POST /api/v1/admin/groups`、`PATCH /api/v1/admin/groups/{id}`、`DELETE /api/v1/admin/groups/{id}`
- `POST /api/v1/admin/users`、`PATCH /api/v1/admin/users/{id}` 支持 `group_id` 与 `extra_permissions`
- `GET /api/v1/me` 额外返回 `group_id`、`group_name`、`extra_permissions`、`permissions`（生效权限）

### 共享目录也能在「我的云盘」里操作

管理员默认可写，被点名的用户组/用户也可写。对这些人来说，共享目录会作为伪文件夹直接出现在「我的云盘」根目录里，双击进入后就是普通网盘的操作体验：预览、下载、上传、新建文件夹、新建文档、永久删除；只读挂载对管理员仍可进入，但写入会被拦下并提示「该共享目录为只读」。

- 地址栏是 `/mounts/{id}?path=子目录`，`/mounts` 会跳回 `/files`，侧边栏没有独立入口。
- 共享目录里的文件是宿主磁盘上的明文，所以走 `/mounts/{id}/upload|mkdir|delete|ticket`，不复用每文件加密的 `/files/*`；下载先用一次性票据换 Blob，再交给同一个预览器。
- 分享、移动、重命名、加星标、拖放移动对共享目录条目不可用（菜单隐藏或给出提示），删除文案是「永久删除」。

### 公共共享目录：网盘里的一个入口

`/public` 和侧边栏的「公共共享目录」（`/shared-dirs`）是**同一套网盘界面**，区别只在访客身份：

- 侧边栏多了一个带「共享」徽标的独立入口（与 Home / My Drive 同级）。点进去先列出你有权看到的全部挂载目录，每行带 `只读` / `读写` / `指定成员可写` 徽标；再点目录就进入网盘同款的文件列表——列表/网格切换、图片缩略图、图片/视频/音频/PDF/文档/Sheets 查看器、下载、右键菜单，和在「我的云盘」里完全一致。
- 未登录访客打开 `/public`（或深链 `/shared-dirs/{id}?path=…`）时，`index.html` 以访客模式启动：只显示这一个入口和这一页，其它导航、搜索、新建/上传、设置、安全、账号菜单全部隐藏；侧边栏保留一个「登录」入口，列表上方另有一条常驻横幅（`#public-signin-banner`）写着「你正以访客身份浏览公共共享目录，登录后可以进入自己的云盘」并带「登录」按钮，点按钮或横幅空白处即切到登录页。
- 访客登录后会回到原处：点「登录」时先把当前地址（含 `?path=` 深链）存进 `sessionStorage` 的 `fd_post_login_route`，登录成功的唯一出口 `completeLogin()` 读出这个一次性值并 `replaceState` 过去，所以「看到某个共享目录里的文件 → 登录 → 还停在同一层目录」，而不是落到根目录；存下来的地址不合法（站外地址、相对地址）时回退到 `/`。
- 身份不同，能力各异，且服务端与界面一致：只读目录的查看器隐藏「保存」并把状态标成 `只读`，关闭时不再弹「未保存的更改」；只有 `can_write` 的目录才出现上传、新建文件夹和删除，绕过界面直接调接口仍返回 403。
- 选中文件时，`已选择 N 项` 与批量操作出现在底部浮出的胶囊条里（不占版面），所以点击后鼠标下的行不会跳位；胶囊尾部的 ✕ 取消选择，点空白处同样清空。
- 匿名读文件走 `/api/v1/public/mounts/{id}/…`；已登录访客读私有目录时先用一次性票据（`/api/v1/mounts/{id}/ticket` → `/api/v1/shared/download?ticket=`）。票只够一次请求，所以预览一律先整份取回、再换成本地临时地址，避免播放器拖进度时失效。

旧的独立页面 `cmd/freedrive/web/public.html` 已删除：公共共享不再有第二套显示逻辑。

### 主题与控件外观

十套配色：`纯白`（默认）、`纯黑`、`偏灰`、`偏黄`，加上六套取自 [shadcn/ui](https://www.shadcn.io/theme) 预设色板的主题——`暖橙`（Claude，橙 on taupe）、`绿`（Spotify）、`紫`（Catppuccin，purpel on mauvue）、`纸`（Vintage Paper，amber on olive）、`石墨`（Graphite，深石墨配靛蓝）、`靛夜`（Midnight Bloom，深靛紫）。后六套直接沿用预设的 OKLCH 变量值（`oklch(L C h)`），并以十六进制 sRGB 作兜底：支持 OKLCH 的浏览器拿到原色，老浏览器也不会失去配色。颜色全部走 `cmd/freedrive/web/css/themes.css` 里的 token（`--fd-bg` / `--fd-bg-elev` / `--fd-text` / `--fd-text-muted` / `--fd-border` / `--fd-accent` …），正文与底色对比度都在 **4.5:1 以上**，次要文字与边框各占一级，所以深色主题下文件名、列表单元格、面包屑、面板标签都仍然清晰。

- 切换入口：登录后顶栏调色盘图标（`#topbar-theme`），未登录时登录页右下角的色点；两者写同一个选择。
- 生效与持久：根元素 `data-fd-theme`，`<head>` 里的小脚本在样式表之前先按 `localStorage` 的 `fd_theeme` 设好，所以刷新不白闪；**未登录的访客同样沿用上次的选择**，而 `/public` 共享页访客视角也有顶栏入口（窄屏不隐藏）。
- 输入控件统一：`input`（除 checkbox/radio/range/color/file）、`select`、`textarea` 一律 40px 高、10px 圆角、跟随主题的边框与底、聚焦时 3px 光环、占位文字用次要色；原先散在各处的内联写死样式（如设置页）被这条规则覆盖。

### 工作区骨架与存储空间页

外壳按「浅冷灰画布 + 白色悬浮工作卡」分层：侧边栏与顶栏统一用 `--fd-bg-soft` 的浅冷灰、彼此之间不再有分割线；右侧内容包在一张 `24px` 圆角的纯白卡里（`.content-frame`，细边框 + 柔和投影，四周留 10-18px 间距），卡内是滚动区 `#content-area`，内距 20/24/28。

- `drive-clone.css` 里对 `.content-frame` 有一组置零规则，所以覆盖选择器带 `.app` 作用域并带 `!important`，否则圆角与间距会被压回 0。
- 存储空间页改成三段式：顶部模块条（标题 + 一句说明 + 「去文件列表」）→ 中段左 Hero（`存储概览` 徽章、大标题、说明、清理空间/管理文件）+ 右侧悬浮概览卡（占用百分比、环形、可用空间与文件总数指标、细分割线后的已用与配额）→ 底部「存储明细」四张网格卡（专属色图标徽章 + 分类名 + 文件数 + 迷你进度条 + 容量与占比，悬停高亮）。
- 环形图仍是 `conic-gradient` 实现、由 `--storage-deg` 驱动原有百分比动画，只把轨道与进度色改走主题 token；没有替换成 SVG 环，是为了不破坏既有动画与百分比逻辑。因此环的「圆角端点」和「多类型分段」这两点还没做。
- 分类数据仍来自 `API.myStorage()` 的 `breakdown` 与 `files.list` 的全量分页，接口与调用方式未变。

管理后台的段是整块重绘的（`root.innerHTML = …`），所以重绘前后会记住 `#content-area` 的 `scrollTop`。「共享目录 → 添加目录 / 设置」不走整段重绘：它只把抽屉身体重画（第 1 步 ↔ 第 2 步之间切页也只重画抽屉身体），列表页、上面的卡片与下面的服务器配置都不动，所以不会像整页刷新那样跳回顶部。抽屉里的勾选只改被联动的那几个输入框的 `checked`，不重绘整页，所以光标与滚动位置都不动；保存草稿后才整段重绘列表。

### 设置与安全设置改成整页视图

两个入口从顶栏挪到左侧边栏、「动态」上方（`/settings` 与 `/security`），点击后不再是弹窗，而是在主内容区整页渲染（`#fd-page-view`，含标题、副说明与底部按钮条），路由可直达也可刷新。保存/取消/关闭统一走 `closePageView()` 回到文件页；面板里原先写死的底色与文字色已改为主题 token，深色主题下不再是白块。

整页视图只在文件类页面出现：切到管理后台（`/admin/*`）时 `setLayoutMode()` 会先调用 `resetPageView()` 收掉整页视图与 `fd-page-open` 标记，否则从「设置」直接点「管理后台」会把设置页留在管理面板下面。

### 每个管理页都能「生成提示词」与「根据 JSON 完成配置」

页头右侧固定两个按钮，在仪表板、用户、用户组、存储、活动、安全、共享目录、设置八个段落里都在（页头由 `renderShell()` 统一产出，所以换段不换位置）：

- **生成提示词** — 先 `GET /admin/config/snapshot` 取一份实时快照（五项能力及中文名、每个用户组的权限与人数、账号表、待处理邀请、共享目录含「可写名单 / 可上传名单 / 指定用户」、`admin/settings` 的全部设置、端口与配置文件路径），再对每个可读挂载取一级文件清单（每目录最多 20 条），拼成一段完整中文提示词：平台现状 → 10 条硬规则 → 工作流程（AI 先问不超过 5 个必要问题、先列冲突、最后只输出一个 `json` 代码块）→ JSON 字段说明与完整示例。可一键复制，或下载成 `.md`。
- **根据 JSON 完成配置** — 贴入 AI 给的 JSON，先「预演（不写入）」：服务端只校验并把「会建什么、和平台哪里冲突」逐条返回，不落任何数据；确认后「应用」按 `groups` → `users` → `invites` → `mounts` → `settings` 顺序执行。任一处有错就整体不写入（HTTP 400 + 逐条中文原因）；`users` 没给密码时由服务端生成 12 位并只在响应里返回一次（界面黄框提示「离开本页后不再显示」）；同一份 JSON 里的组与账号可以互相引用，所以「先建组、再把人放进该组、再给这个组开写权限」可以一次贴完。

设计取舍：预演与应用是同一套代码（`dry_run` 只跳过写入），所以预演的结果和真正执行时看到的计划一致；挂载有改动时返回 `restart_required`，界面提示需要重启服务才生效，不从浏览器端触发重启。


### 界面截图（本仓库实拍）

这些截图来自本仓库编译出的二进制，演示环境含三个挂载：公共资料（公开所有人 / 只读）、团队共享（仅登录用户 / 读写）、财务（指定用户 / 只读）。

**首次启动：创建管理员**

![首次启动创建管理员](docs/screenshots/setup-wizard.png)

**管理后台 → 共享目录：两步式权限抽屉（第 1 步配置，第 2 步确认最终权限与自动修复）**

![共享目录权限抽屉：配置页与确认页](docs/preview-mount-drawer-top.png)

完整的十段对照（第 1 步、点「＋ 添加用户组」开出的选人弹窗、第 2 步自动修复、保存前的修复说明弹窗、返回修改、多个登录对象各拿各的权限、差异表、地板提示、地板下的第 2 步、列表页）见 [docs/preview-mount-drawer-full.png](docs/preview-mount-drawer-full.png)；附一段**多个登录用户配置**：`财务组` 只勾「上传 / 新建文件夹」，`设计组` 勾到「删除」，确认页的表格里两组差异一眼可见，落到配置就是 `create_groups: [财务组, 设计组]` 与 `write_groups: [设计组]`。这两张图都由 `node scripts/preview-mount-drawer.cjs` 生成预览页后再截图，不是手画。

**管理后台 → 共享目录（列表页）**

![管理后台共享目录](docs/screenshots/shared-admin-panel.png)

**旧版独立 `/public` 页（已废弃，现由网盘界面接管）**

![旧版匿名访问公共共享](docs/screenshots/shared-public-anonymous.png)

**旧版已登录访问 `/public`**

![旧版登录用户访问公共共享](docs/screenshots/shared-public-signed-in.png)

**登录页：左侧「公告共享目录」面板，未登录也能直接进 `/public`**

![登录页共享目录面板](docs/screenshots/login-panels-desktop.png)

窄屏时面板自动叠到登录框上方：

![窄屏下的登录页共享目录面板](docs/screenshots/login-panels-mobile.png)

### 三步用起来

```bash
go build -trimpath -ldflags="-s -w" -o freedrive ./cmd/freedrive
./freedrive          # 默认 8080，可用 FREEDRIVE_PORT 覆盖
```

1. 打开 `http://localhost:8080/setup` 创建管理员账号。
2. 管理后台 → 共享目录 → 添加目录：填显示名称与宿主系统路径；在游客那行勾游客（未登录）能做什么；再在「默认 / 全体登录用户」那一行勾它能做什么，需要更细就点段落右上的「＋ 添加用户组」或「＋ 添加账号」开弹窗挑对象、每个对象在自己的行上勾（想让各组不同就把「全体登录用户」留在只浏览）；点「下一步：确认最终权限」看那张表，若有补齐会标出来；点「确认保存」（有补齐先看弹窗说明）。最后点列表页的「保存共享目录」落盘。
3. 打开 `http://localhost:8080/public` 验证（换一个浏览器或无痕窗口即为匿名视角）：未登录时只看到「公共共享目录」这一页，登录后同一个入口出现在网盘侧边栏里。

### 没有改动的地方

- 网盘核心（`internal/service`、`internal/repository`、`/files/*`、`/folders/*`、`/shares/*`、`/crypto/*`、2FA、版本、评论审批）逐行保留上游实现。
- 桌面客户端（`desktop/`）与 Android 客户端（`mobile/`）没有改动，仍与上游服务器 API 兼容：本次新增的路由全部是新增，没有修改或删除任何已有接口的语义。
- 除用户组迁移（V19：新建 `user_groups`、`users` 加 `group_id`/`extra_permissions`；V20：`invite_links` 加 `group_id`）外，数据库既有表结构不变；挂载、端口、语言存于 `freedrive.json`，不写数据库。

### 与上游同步

- 上游仓库：<https://github.com/abdullaabdullazade/freedrive>（MIT License）。
- 本仓库同样以 MIT 发布，`LICENSE` 与上游一致。
- 从上游拉取更新时，冲突通常集中在：`cmd/freedrive/main.go`、`internal/api/router.go`、`internal/config/config.go`、`internal/adminsettings/settings.go`、`cmd/freedrive/web/index.html`、`cmd/freedrive/web/js/admin_panel.js`。
- 本仓库的提交基于上游 `master` 分支代码，之后再叠加上述改动。

---

## Table of Contents

- [本仓库说明（相对上游的改动）](#本仓库说明相对上游的改动)
- [Overview](#overview)
- [Screenshots](#screenshots)
- [Core Features](#core-features)
- [Admin Capabilities](#admin-capabilities)
- [Architecture](#architecture)
- [Security Model](#security-model)
- [Quick Start](#quick-start)
- [Production Install (systemd)](#production-install-systemd)
- [Configuration](#configuration)
- [API Reference](#api-reference)
- [Desktop Client](#desktop-client)
- [Mobile Client](#mobile-client)
- [Project Structure](#project-structure)
- [Deployment Options](#deployment-options)
- [Operations](#operations)
- [Star History](#star-history)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [Maintainer](#maintainer)
- [License](#license)

---

## Overview

FreeDrive is an open-source, self-hosted storage platform designed to feel instantly familiar for users coming from mainstream cloud drives.

What makes it practical:

- Single binary backend (`Go`) with embedded web assets
- Embedded SQLite database (no external DB required)
- Local disk storage backend
- Session-backed JWT access + rotating refresh-token authentication
- Optional email-based two-factor authentication (2FA)
- Optional authenticator-app (TOTP) 2FA with email fallback
- User profile settings and secure email change flow
- User and admin workspaces in one application
- Simple deployment with direct binary run or `systemd`

FreeDrive is ideal for:

- Developers wanting full ownership of files and auth
- Small teams needing private internal storage
- Self-hosting enthusiasts who want low operational overhead

---

## Screenshots

本仓库的界面截图都在上文《[界面截图（本仓库实拍）](#界面截图本仓库实拍)》章节：首次启动建号、管理后台的共享目录配置；其中两张 `/public` 截图拍于旧版独立页面，现在的 `/public` 直接是网盘界面。

上游项目自己的网盘 / 管理后台截图见 [上游仓库](https://github.com/abdullaabdullazade/freedrive#screenshots)。

---

## Core Features

The web UI supports English and Simplified Chinese, including the admin panel and the emails and push notifications the server sends. **In this fork Simplified Chinese (`zh-CN`) is the default**; administrators can switch the language in Settings → General → Default language, or set `FREEDRIVE_LANGUAGE` / `language` in `freedrive.json`. See [Chinese localization notes](docs/localization.zh-CN.md).

### 1. Drive-like File Management UX

- Folder-based navigation and root view
- Unified page headers across Home, My Drive, Recent, Starred, Shared with me, Trash, and other tabs
- Home Suggested files: list view with Name / Reason suggested / Owner / Location (parent folder name), or grid tiles
- List/grid view switching with Recent and Starred collections
- Owner column shows avatar + `me` for your own items, or avatar + owner name for others
- Global live search in the top bar on every page: type to see live sugjestions, press Enter (or 「所有结果」) to sweep the whole drive and every shared directory into a results page
- Serch results are signposts — clicking one jumps to the folder that holds it (`?hl=<id>` flashes the row once you land), and the results page itself carries a Location column plus 「打开所在文件夹」
- Context menus and keyboard shortcuts

### 2. Sidebar: My Drive & Computers

- **My Drive** — primary file space with an expandable sidebar folder tree (lazy-loaded folders, expand/collapse chevrons, path sync on navigation)
- **Computers** — separate sidebar section for desktop backup/sync (isolated from My Drive root folders); the [`desktop/`](desktop/) Tauri client registers here and syncs local folders; stable toolbar height when selecting items (no layout jump)
- Drive-style pill highlights on nav rows, with chevrons inside the active/hover area

### 3. File Lifecycle

- Upload files via web UI
- **New** menu — folder, file/folder upload, Document (`.txt`), Spreadsheet (`.csv`), Presentation (`.md` stub); Document/Spreadsheet/Presentation open in Docs or Sheets after create
- Download encrypted blob payloads with metadata headers
- Rename and move files between folders
- Soft delete to Trash (files and folders, including folder subtrees); Move to bin from mobile/web removes the item from My Drive listings — desktop Explorer catches up on the next My Drive poll (~20s)
- Restore from Trash (files and folders)
- Permanent delete (files and folders)
- Scheduled and admin trash purge removes old trashed **files** (blobs + rows) and **folders** (metadata rows)

### 4. In-browser editors & Open with

- **Docs** — Google Docs-style rich-text editor for `.txt`, `.md`, and `.html` (toolbar, page canvas, autosave)
- **Photos** — Google Photos-style image editor (top icon toolbar, crop/draw/rotate, Adjustments and Filters panels)
- **Sheets** — Google Sheets-style grid for `.xlsx`, `.xls`, and `.csv` (formula bar, sheet tabs, search); saves only changed cells so untouched formulas and formatting stay intact
- **PDF / video / audio / JSON** — dedicated viewers and players
- **Open with…** — context menu lists FreeDrive apps for the file type (recommended app highlighted); unsupported types offer download

### 5. Versioning Support

- File version records are kept when content is updated (can be disabled in admin settings)
- Configurable `keep_versions` retention per file
- List versions per file
- Restore an earlier version

### 6. User Profile & Security

- Profile settings modal (name, avatar photo)
- Forgot-password flow with SQLite-persisted reset tokens (survives server restart; single-use)
- **Cross-device encryption** — account key (UEK) and per-file keys sync via server; unlocks automatically when you sign in with your password
- **Device unlock cache** — web UI wraps the UEK with a per-browser device key (IndexedDB) so encryption stays active across page refreshes; cleared on logout
- **Recovery code** — emergency restore when the server loses account crypto metadata but file keys remain (e.g. after a data reset); also used when password is forgotten
- **Key rotation** — re-wrap account and file keys with a new password-derived key under Advanced (web: Security center → Encryption; desktop: Settings)
- Password reset can re-wrap the account key when crypto metadata is supplied
- Secure email change with confirmation link sent to the new address
- **Security center** (web profile menu) is the place to enroll an authenticator app: scan the QR (or enter the secret), confirm a code, then save the one-time backup codes. Email 2FA remains a separate toggle for codes sent by SMTP. The Settings modal keeps only profile fields (name, avatar, email)
- When admin enables global `require_2fa`, all users must complete a second factor at sign-in (authenticator app **or** email). If both are enabled, authenticator is preferred with **Send code by email** as fallback
- Desktop **0.1.8+** and current mobile builds verify TOTP / backup codes at login; authenticator enrollment stays web-only in v1
- **Logged-in devices** — the web Security center and desktop app list active web and desktop sessions with device name, IP address, and last activity; re-login from the same browser/app overwrites that device's session instead of creating a duplicate
- **Instant remote logout** — revoke one device or every other device; server middleware rejects the revoked session immediately

### 7. Sharing Model

- User-to-user sharing data model (`user_shares`) with role-based access control enforced on read/write mutations
- Share-link data model (`share_links`) with optional password, expiry, and download limits
- **Shared with me** sidebar view for inbound shares (Google Drive-style — no separate “Shared by me” tab)
- Outbound shares stay in **My Drive**; manage recipients in the Share dialog; shared items show a people icon in the file list
- Find items you shared via the results page chips: **Owner: Me** plus the Location chip, which filter the loaded result set in memory
- `GET /shares/by-me` API supports Share dialog, details panel, and search (not a separate nav view)
- Update share permission (`PATCH /shares/users/{id}`) and folder shares in shared listings

### 8. Comments & Approvals

- File comments with optional assignee (`assigned_to_email`) — visible in the details Activity tab
- Follow-ups (`GET /search` still accepts them): “Comments assigned to me only”, approval awaiting / requested filters
- Request approval from context menu or file details; approver can approve/reject in Activity tab
- `GET /approvals`, `POST /files/{id}/approvals`, `PATCH /approvals/{id}` workflow

### 9. Storage & Quota Awareness

- Per-user quota enforcement during uploads/content updates
- Server-wide capacity limit (`total_capacity_gb`) enforced from admin settings
- Used-bytes accounting on delete/restore/permanent-delete paths
- Disk usage endpoint for runtime visibility

### 10. Activity Logging

- File/folder actions are recorded in activity logs (visible in each user's Activity page)
- Login and failed-login events with client IP
- User endpoint: `GET /activity` (current user's full activity, including file names)
- Admin endpoint: `GET /admin/activity` returns **authentication events only** (`login` / `failed_login`) — not file uploads, deletes, or filenames

### 11. Embedded App Delivery

- Frontend is embedded with `go:embed`
- Single process serves API + SPA + static assets

---

## Admin Capabilities

Admin routes are role-protected and available under `/api/v1/admin/*`.

In the Drive UI, users with the `admin` role see a Security-style shield icon in the top bar (next to Security) on every tab; it opens the admin panel at `/admin/dashboard`. The icon is hidden in admin-panel mode and for non-admin accounts.

Admin chrome:

- Top bar title **Admin Panel**; the in-page header shows the active section name (Dashboard, Manage Users, Storage, …)
- Every admin page header carries two buttons on the right: **生成提示词** (compose an AI prompt from a live platform snapshot) and **根据 JSON 完成配置** (dry-run then apply a declarative JSON config)
- Sidebar matches Drive nav styling; **Back to Drive** at the bottom returns to `/#/files`
- Security nav icon matches the top-bar Security icon

### Prompt Generation & Declarative JSON Config

Both buttons live in `renderShell()`, so they are in the same place on all eight admin sections.

- **生成提示词** — `GET /admin/config/snapshot` returns the five capabalities with chinese labels, every user group (permissions + `user_count`), the account table, pending invites, every mount with its grant lists, all of `admin/settings`, plus port / language / config-file path; the frontend also lists the top level of each mount (≤20 entries per directory) and composes one chinese prompt: platform state → 10 hard rules → workflow (ask ≤5 questions, list conflicts first, then emit exactly one `json` block) → JSON field reference with a full example. Copy to clipboard or download as `.md`.
- **根据 JSON 完成配置** — `POST /admin/config/apply` accepts `{ config, dry_run? }` and walks `groups` → `users` → `invites` → `mounts` → `settings` in that order. Response is `{ ok, dry_run, plan, applied, errors, warnings, generated, restart_required }`; any `errors` ⇒ nothing is written and the status is 400. `dry_run: true` runs the same code path with writing skipped, so the plan a preview shows is exactly what an apply would do. Items inside one JSON may reference each other (create a group, then put a user in it by name). A `users` entry without `password` gets a server-generated 12-char password reported once under `generated`.

### User Management

- List users
- Create users (pick the **user group** the account joins — not a role)
- Update role, user group, extra permissions, quota, username, email, suspension, and per-user 2FA
- Delete users (with self-delete protection)
- Trigger password reset email flow
- Revoke user sessions / revoke all sessions
- Send 2FA reminder emails to users without 2FA enabled

### Invite System

- Create invite links with:
  - user group (the account joins this group on registration)
  - max uses
  - quota bytes
- List invites
- Invite usage tracking and expiration checks

### Operational Controls

- View aggregate stats (`total_users`, `total_used`, `total_quota`)
- View authentication activity (`login` / `failed_login` only — no per-file operations)
- Save/retrieve admin settings (persisted to `data/settings.json`)
- Run backup snapshot for admin settings
- Scheduled settings backup (daily / weekly / monthly)
- Storage tools: purge trash (files + folders), list/purge duplicate blobs, wipe all data (danger zone)
- Storage type breakdown across the instance (`images` / `videos` / `documents` / `audio` / `archives` / `other` by encrypted size); optional `?user_id=` for a single user
- Trash auto-empty scheduler (`storage.trash_auto_empty`: 7 / 30 / 90 days or never)

### Security & Access Policy

Admin settings are enforced at runtime (not UI-only):

- **IP blocklist / allowlist** — applied on login, register, refresh, reset-password, and 2FA verification
- **Require 2FA for all users** — forces authenticator or email verification at sign-in (no admin exemption)
- **Versioning** — enable/disable file versioning and set `keep_versions`
- **Total capacity** — server-wide storage cap blocks uploads and content updates when exceeded
- **Allowed file types** — extension whitelist in General settings; enable **Without limits** to accept any file type

Security panel also surfaces suspicious logins, active sessions, and session revocation.

### Email / SMTP

- SMTP test endpoint
- Password reset email dispatch
- Email change confirmation links
- Email 2FA sign-in codes
- Authenticator (TOTP) sign-in codes and backup codes
- 2FA reminder batch emails
- Configurable sender and TLS behavior

---

## Architecture

FreeDrive follows a clean layered structure:

- `api` layer: HTTP routes, handlers, middleware
- `service` layer: business logic (auth, file, folder)
- `repository` layer: persistence interfaces + SQLite implementations
- `storage` layer: disk blob IO

Runtime flow summary:

1. Request hits `chi` router
2. Global middleware stack executes (CORS, rate-limit, recover, logger)
3. Auth middleware validates the JWT and verifies its `sid` session against SQLite when required
4. Handler validates input and calls service/repo
5. Service applies policy (quota, ownership, versioning, capacity, activity, IP rules)
6. Response serialized as JSON

Admin settings are read from `data/settings.json` via the `adminsettings` package and applied consistently across handlers and services.

---

## Security Model

### Authentication

- Access token: JWT with a server-side session identifier (`sid`)
- Refresh token: random token, stored hashed with device metadata in the `sessions` table
- Refresh-token rotation keeps the same session and `sid`
- Every protected request verifies that the session still exists and has not been revoked
- Logout and remote device removal revoke the session immediately
- Active sessions record device type/name, user agent, IP address, creation time, and last activity
- Optional **email 2FA**: 6-digit code sent via SMTP after password verification
- Optional **authenticator (TOTP) 2FA**: Google Authenticator / Authy / 1Password; preferred when both methods are enabled, with email as fallback; one-time backup codes issued at enroll
- Global `require_2fa` admin setting forces 2FA for every account (satisfied by TOTP or email)

### Authorization

- Protected API group requires valid access token
- Admin routes use explicit admin-role middleware
- User-scoped operations enforce ownership checks in services

### Network Access Control

- IP blocklist and allowlist from admin settings
- Enforced on all public auth endpoints (login, register, refresh, reset-password, verify-2fa)
- Loopback addresses (`127.0.0.1`, `::1`) are always allowed

### Secrets

- `FREEDRIVE_JWT_SECRET` can be provided via env
- If omitted, it is generated and stored in `data/jwt_secret.key`

### Rate Limiting

Global limiter enabled in router:

- `100 req/sec`
- `burst 400`

### Storage Note

File payloads are encrypted client-side (AES-GCM) before upload. The server stores ciphertext blobs and **wrapped** encryption keys only — it never receives the user's raw account key (UEK) or per-file keys.

- **Web UI** — WebCrypto encrypts/decrypts in the browser; keys are wrapped with a password-derived key and synced via `/api/v1/crypto/*`
- **Desktop client** — same UEK + file-key model; auto-unlock on sign-in, UEK cached in OS keyring, pending file keys flushed when back online
- **Auto-unlock** — password at sign-in unlocks encryption; no separate unlock step in normal use
- **Recovery** — if account crypto metadata is missing on the server but wrapped file keys exist, the web Security center (Encryption) and desktop Settings prompt for a recovery code to restore access
- **Logout** — clears device-local encryption state (web IndexedDB + desktop keyring session)
- On plain HTTP (non-localhost), the web UI warns and may upload without browser-side encryption

If your threat model requires strict end-to-end guarantees, review key handling and server-side wrapped-key storage before production rollout.

---

## Quick Start

### Prerequisites

- Go (matching `go.mod` requirements)
- Linux/macOS/WSL recommended for local development

### Run Locally

```bash
go mod download
go run ./cmd/freedrive
```

Open:

- `http://localhost:8080/setup` — create the administrator account on first run
- `http://localhost:8080` — sign in afterwards
- `http://localhost:8080/public` — the public shared directories page (same drive UI, visitor mode)

No credentials are configured at install time. On a fresh database the app
prints `No admin account yet` and the browser is redirected to `/setup`, where
the first administrator (username, optional email, password) is created. The
old `FREEDRIVE_ADMIN_EMAIL` / `FREEDRIVE_ADMIN_PASSWORD` bootstrap variables are
no longer required and no longer create accounts automatically.

### Run Published Docker Image

Multi-architecture images are built by [GitHub Actions](.github/workflows/docker-publish.yml) on push to `master` and published to:

- **GHCR:** [`ghcr.io/abdullaabdullazade/freedrive`](https://github.com/users/abdullaabdullazade/packages/container/freedrive) — public, no login required

Tags: `latest`, `master`, `sha-<commit>`. Multi-arch: `linux/amd64`, `linux/arm64`.

```bash
docker pull ghcr.io/abdullaabdullazade/freedrive:latest
docker run -d \
  --name freedrive \
  -p 8080:8080 \
  -v freedrive-data:/app/data \
  -v /srv/public:/srv/public \
  ghcr.io/abdullaabdullazade/freedrive:latest
```

Then open `http://localhost:8080/setup` and create the administrator account.

The workflow can additionally publish to Docker Hub when repository secrets provide Docker Hub credentials, but GHCR is the canonical public image for this repository.

### Run With Docker Compose

`docker-compose.yml` pulls `ghcr.io/abdullaabdullazade/freedrive:latest`, runs a single `freedrive` service, and maps a host folder to `/app/data` through a bind mount.

Before the first start, copy `.env.example` to `.env` and adjust the published port if needed. The administrator account is created after startup at `/setup`, so no password belongs in the install step. Set `FREEDRIVE_DATA_PATH` when data should live outside the default `./data` directory.

```bash
docker compose pull
docker compose up -d
```

Open:

- `http://localhost:8080`

Runtime data (the `freedrive.db` database, encrypted `blobs/`, and `jwt_secret.key`) lives in the host folder you mapped to `/app/data`, so it survives container recreation and image updates.

### Automatic Updates (Watchtower, optional)

The default `docker-compose.yml` does not include Watchtower. If you want automatic updates, add a [Watchtower](https://containrrr.dev/watchtower/) container that periodically checks GHCR for a newer `latest` image and recreates the FreeDrive container:

- Run Watchtower with `--cleanup --label-enable --interval 3600` (hourly; `--cleanup` removes the old image after each update).
- Add the label `com.centurylinklabs.watchtower.enable=true` to the `freedrive` service so Watchtower only updates FreeDrive and leaves your other containers untouched.

### Synology: Update Without Losing Data

Important: your data is NOT deleted on update. The database (`freedrive.db`), the encrypted blobs (`blobs/`) and the `jwt_secret.key` all live in the folder you mapped to `/app/data`. They stay on the NAS.

What actually goes wrong: when you press "Update" or delete and recreate a single container in Container Manager, the GUI can drop the `/app/data` mapping (or you recreate it without re-selecting the exact same folder). The new container then starts on an empty `/app/data` inside its own writable layer, so the app shows no users and cannot read files — even though the real data is untouched in your folder. Do NOT rely on manual delete + recreate for updates.

**Step 0 — confirm your data is safe (SSH):**

```bash
ls -la /volume1/<your-path>/freedrive/data
# expected: freedrive.db, blobs/, jwt_secret.key
```

**Method A (recommended): run FreeDrive as a Project (compose) with a bind mount to your folder.**

The shipped `docker-compose.yml` already uses a host bind mount, so the mapping lives in the file and can never be dropped. Point it at a folder on your NAS:

```yaml
    volumes:
      - /volume1/<your-path>/freedrive/data:/app/data
```

Update from the Project view via pull + up (`docker compose pull && docker compose up -d`). Because the mapping lives in the file, every recreation reuses the exact same data folder.

**Method B (optional): add Watchtower for automatic updates — the mapping can never be lost.**

Watchtower clones the running container's full configuration (including your `/app/data` bind mount) before pulling the new image and recreating it, so the folder mapping is always preserved.

1. Add the label `com.centurylinklabs.watchtower.enable=true` to your `freedrive` container.
2. Run a Watchtower container (via Container Manager or a separate compose service) with `--cleanup --label-enable --interval 3600`.
3. Stop pressing "Update" in the GUI — Watchtower now updates FreeDrive on its own without touching your data.

**If you must recreate manually:** your data is safe in the folder; you only have to map that exact same folder back to `/app/data` when creating the new container. Then verify the container is reading it:

```bash
docker inspect --format '{{json .Mounts}}' freedrive
# the mount source must point to your /volume1/<your-path>/freedrive/data folder
```

**Verify you are actually running the new build (SSH):**

```bash
# digest the container is currently running
docker inspect --format '{{.Image}}' freedrive
# digest of the local latest image
docker inspect --format '{{index .RepoDigests 0}}' ghcr.io/abdullaabdullazade/freedrive:latest
```

After the app is updated, the browser fetches fresh frontend assets automatically (the server sends `ETag` + `Cache-Control: no-cache`); a hard refresh (Ctrl+F5) is only needed if you loaded a version built before this behavior existed.

---

## Production Install (systemd)

The repository includes `scripts/install.sh` for Linux host installation.

```bash
chmod +x scripts/install.sh
./scripts/install.sh
```

What it does:

- Downloads the latest release binary
- Installs binary to `/opt/freedrive/freedrive`
- Writes env file at `/etc/freedrive/freedrive.env` (no administrator password is written)
- Creates/starts `freedrive.service`

No credentials are asked during installation: open `http://<host>:8080/setup`
once the service is up and create the administrator account there.

To update an existing systemd installation to the latest release:

```bash
curl -fsSL https://abdullaabdullazade.github.io/freedrive/update.sh -o update.sh
chmod +x update.sh
./update.sh
```

The updater verifies the release checksum, keeps your existing data and `/etc/freedrive/freedrive.env`, backs up the current binary to `/opt/freedrive/freedrive.bak`, installs the new binary, and restarts `freedrive.service`.

Operational commands:

```bash
sudo systemctl status freedrive
sudo systemctl restart freedrive
sudo journalctl -u freedrive -f
```

Browser encryption note: uploads use WebCrypto when the browser allows it. Use `http://localhost:8080` or HTTPS for encrypted uploads; on plain HTTP server addresses, FreeDrive warns first and uploads without browser-side encryption.

Note: current systemd template runs service as `root`. For hardened production setups, consider a dedicated system user and tighter filesystem permissions.

---

## Configuration

Environment variables loaded by `internal/config/config.go`:

| Variable | Description | Default |
|---|---|---|
| `FREEDRIVE_PORT` | HTTP port (the config file overrides it) | `8080` |
| `FREEDRIVE_DATA_DIR` | Data directory (DB, blobs, keys) | `./data` |
| `FREEDRIVE_CONFIG` | Runtime config file (port + shared directories) | `./freedrive.json` |
| `FREEDRIVE_LANGUAGE` | Default UI language | `zh-CN` |
| `FREEDRIVE_JWT_SECRET` | JWT signing secret | auto-generated if empty |
| `FREEDRIVE_MAX_UPLOAD_MB` | Max upload size (MB) | `5120` |

---

## Public Shared Directories (匿名共享目录)

The administrator can publish host directories to everyone, including visitors
who are not signed in. Open **管理后台 → 共享目录** (`/admin/shares`) to:

- mount any system folder (for example `D:\共享资料` or `/srv/public`) instead of
  uploading a separate copy — files stay where they already are;
- configure it by **who can do what** in a two-step drawer:
  - **游客（未登录）** — also a one-row table, tick any of `浏览 / 下载`、`上传 / 新建文件夹`、`删除`;
    ticking nothing means visitors cannot see the directory at all;
  - **登录用户（自动包含游客权限）** — one **table**, one row per subject, the same three
    ticks as columns: the **默认 / 全体登录用户** row first, then every named group and
    every named account. **Every row is ticked on its own**, so "finance can upload only,
    design can upload and delete" is just two rows with different ticks (written to the
    config as two `create_groups` and one `write_groups`). Two buttons sit on the right of
    that section's title — `＋ 添加用户组` and `＋ 添加账号`: each opens a **dialog** listing only
    that kind of subject (one row per candidate, with its avatar tile and member count);
    pick a row, press **添加** in the dialog footer, and it appears in the table. The drawer
    has no dropdowns at all, so the two kinds of candidate can never get mixed;
  - the **默认 / 全体登录用户** row is a **floor**: whatever it carries is merged into
    every login subject, so a narrower named entry cannot take it back. The drawer says
    so where it happens — ticking upload/delete there reveals a note and a
    **「改按组分配」** button that resets that row to the visitor set;
  - the next step previews each subject's **final** permissions in one table and
    auto-completes any login subject that was ticked below the visitor set, marking it
    `已自动修复` and spelling out what was added and why; on save those fixes are
    confirmed in a dialog before they are written (`返回修改` still lets you go back);
- enable/disable a directory and copy the public URL.

Accounts keep their own private drive (own quota, own files, `owner_id`
isolation); mounted directories are the shared layer on top of it. Downloads of
a non-public directory stream through a single-use, 60-second download ticket,
so private shared files still download as plain links.

Visitors use `http://<host>:<port>/public`, which opens the drive app itself in
visitor mode: the sidebar keeps only one badge-marked entry (**公共共享目录**,
which is also reachable at `/shared-dirs`), and the directory list, file browser,
viewers, downloads and (on read-write mounts granted to them) uploads and
deletes are the ordinary drive components — no second UI exists. Deep links look
like `/shared-dirs/<mount-id>?path=<subfoulder>`.
The same
settings live in the runtime config file:

```json
{
  "port": 8080,
  "language": "zh-CN",
  "mounts": [
    { "name": "公共资料", "path": "D:\\共享资料", "mode": "rw", "enabled": true, "visibility": "public", "create_level": "visible", "write_level": "visible" },
    { "name": "内部文档", "path": "/srv/docs", "mode": "rw", "enabled": true, "visibility": "users", "create_level": "granted", "write_level": "granted",
      "create_groups": ["<group-id>"], "write_groups": ["<group-id>"] },
    { "name": "财务", "path": "/srv/finance", "mode": "ro", "enabled": true, "visibility": "restricted", "user_ids": ["<user-id>"] }
  ]
}
```

The config file can be edited from the admin UI or by hand. Port changes apply
after a restart. **保存并重启服务** in the admin UI saves the file and restarts
the process in place, so no terminal access is required.

### Single-file build

```bash
go build -trimpath -o freedrive ./cmd/freedrive
```

The result is one self-contained binary (frontend embedded, SQLite pure-Go) that
depends only on `freedrive.json` and its data directory at runtime.

### 双击打包：`build.bat` → `build\FreeDrive-<日期>.zip`

仓库根目录的 `build.bat` 双击就跑完整条发布流水线，五步各自打印一行进度：

1. **停旧进程** —— `taskkill /f /im freedrive.exe`。运行中的 exe 只能改名不能覆盖，所以先停。没有进程在跑时 taskkill 返回非零，属于正常情况，脚本不据此报错。
2. **打包前端** —— `cmd\freedrive\web\` 由 `//go:embed` 在内嵌时打进 exe，所以这一步是"让前端可被嵌入"：先确认 `web\index.html` 在，再把 `web\js\*.js` 逐个 `node --check`，语法错在这里就用一行中文点名是哪个文件，不必等一次完整编译失败。
3. **打包 go** —— `go build -trimpath -ldflags="-s -w" -o build\freedrive.exe .\cmd\freedrive`。`-s -w` 剥符号，产物约 25 MB（不剥约 31 MB）。
4. **整合资源** —— 把 exe、`scripts\START-release.txt` 复成的 `START.txt`、以及一份全新默认 `freedrive.json`（端口 18086 / `zh-CN` / 无挂载）放进暂存目 `build\pkg\`，再逐项回查是否都在。同一个 exe 同时替换 `release\freedrive.exe`，所以 `release\` 仍是可直接双击运行的那一份——但 `release\freedrive.json` 与 `release\data\` 一律不碰，里面是真实端口、挂载与文件库，绝不能进发布包。
5. **生成压缩包** —— `tar -a` 写成 `build\FreeDrive-<yyyy.mm.dd>.zip`，只含 `freedrive.exe`、`freedrive.json`、`START.txt` 三项。

脚本不再启动本地服务：编完按期发行物，需要跑的时候自己双击 `release\freedrive.exe`。前端（html / css / js / 语言包）已内嵌，所以产物是自包含单文件——把 zip 解到别的机器，双击 exe 就会在它自己的目录里生成 `data\`（数据库、blobs、密钥），首次打开 `/setup` 建管理员。端口被占用时改 `freedrive.json` 的 `port` 再启。

---

## API Reference

Base path: `/api/v1`

### Public Auth

- `POST /auth/register`
- `POST /auth/login` — `{ email, password }`；`email` 字段既可填账号邮箱也可填用户名（也可用 `username` / `identifier` 字段传用户名），含 `@` 按邮箱解析、否则先查用户名再回退查邮箱，都不区分大小写。返回 tokens，或在需要 2FA 时返回 `{ requires_2fa, challenge_id, method, methods_available, email_masked }`（`method` 为 `totp` 或 `email`）
- `POST /auth/verify-2fa` — complete login with `{ challenge_id, code }` (TOTP, backup code, or email code)
- `POST /auth/2fa/send-email` — switch a TOTP challenge to email and send a code (`{ challenge_id }`)
- `POST /auth/refresh`
- `POST /auth/logout`
- `POST /auth/forgot-password` — `{ email }` — sends reset link if account exists (requires SMTP); generic response either way
- `POST /auth/reset-password` — `{ token, email, new_password, crypto_update? }` — consumes SQLite-stored token (survives server restart); optional `crypto_update` re-wraps the account encryption key after password change
- `POST /auth/reset-password/crypto-info` — `{ token, email }` — returns wrapped account key metadata for password-reset flows that preserve file access
- `POST /auth/confirm-email` — confirm pending email change from link

### Protected (Authenticated)

- `GET /me` — current user profile (includes `email_2fa_enabled`, `totp_enabled`)
- `PATCH /me` — update username, avatar, or `email_2fa_enabled`
- `POST /me/totp/setup` — start authenticator enrollment (`secret`, `otpauth_url`, `qr`)
- `POST /me/totp/confirm` — `{ code }` — enable TOTP and return one-time `backup_codes`
- `POST /me/totp/disable` — `{ code }` or `{ password }` — disable authenticator
- `POST /me/email-change/request` — start secure email change (confirmation link to new address)
- `GET /me/email-change/status` — pending email change status
- `GET /me/storage`
- `GET /activity`
- `GET /disk-stats`
- `GET /auth/sessions` — list the current user's active devices; marks the current session
- `DELETE /auth/sessions/{id}` — remotely sign out one of the current user's devices
- `POST /auth/sessions/revoke-others` — sign out every device except the current session
- `GET /search` — advanced search (query + filters: type, owner, location, trash, starred, modified, approvals, follow-ups, …)
- `GET /approvals` — list approvals for current user (`?status=pending` optional)
- `PATCH /approvals/{id}` — `{ status: "approved" | "rejected" }` (approver only)

#### Encryption key sync

Password-wrapped account keys and per-file keys for cross-device decrypt. The server stores wrapped keys only; clients derive the UEK locally from the user's password.

- `GET /crypto/account` — account crypto metadata (`has_crypto`, `key_salt`, `wrapped_uek`, optional recovery wrap)
- `POST /crypto/account` — first-time setup (`key_salt`, `wrapped_uek`, optional `wrapped_uek_recovery`)
- `PUT /crypto/account` — update wraps after password change
- `GET /encryption-keys` — list file keys for current user (`?since=` for incremental sync)
- `POST /encryption-keys/bulk` — bulk import wrapped file keys after upload batches
- `GET /files/{id}/encryption-key` — wrapped key for one file
- `PUT /files/{id}/encryption-key` — store wrapped key for one file

#### Shares

User-to-user sharing and public links. Permissions: `viewer`/`commenter` → read; `editor` → write. Access is enforced on file/folder get, download, breadcrumb, and mutations.

- `GET /shares/with-me` — items shared with the current user (sidebar **Shared with me**)
- `GET /shares/by-me` — items the current user has shared (used by Share dialog and advanced search; no separate nav view)
- `POST /shares/users` — `{ file_id?, folder_id?, shared_with?, shared_email?, permission }`
- `PATCH /shares/users/{id}` — `{ permission }`
- `DELETE /shares/users/{id}`
- `GET /shares/links` — list share links created by the user
- `POST /shares/links` — `{ file_id?, folder_id?, permission, password?, expires_at?, max_downloads? }`
- `DELETE /shares/links/{id}`

#### Files

- `POST /files/upload`
- `GET /files`
- `GET /files/trash`
- `GET /files/{id}`
- `GET /files/{id}/comments`
- `POST /files/{id}/comments` — `{ content, parent_id?, assigned_to_email? }`
- `DELETE /files/{id}/comments/{commentId}`
- `POST /files/{id}/approvals` — `{ approver_id?, approver_email? }` (requires write access)
- `GET /files/{id}/download`
- `PATCH /files/{id}`
- `POST /files/{id}/content` — multipart replace encrypted blob (`file`, `name`, `mime_type`, `iv`, `original_size`); used by desktop sync and mobile text/image save
- `DELETE /files/{id}`
- `POST /files/{id}/restore`
- `DELETE /files/{id}/permanent`
- `GET /files/{id}/versions`
- `POST /files/{id}/versions/{version}/restore`

#### Resumable uploads (Cloudflare-safe)

For encrypted payloads **> 32 MiB**, clients open a session and send **8 MiB** chunks (avoids ~100 MB Cloudflare request limits). Smaller files still use multipart `/files/upload` or `/files/{id}/content`.

- `POST /uploads/sessions` — JSON `{ name, mime_type, iv, original_size, encrypted_size, folder_id?, file_id? }` → `{ id, received_bytes, encrypted_size, chunk_size_hint, expires_at }`
- `PUT /uploads/sessions/{id}` — raw body + `Content-Range: bytes start-end/total`; last chunk returns the `File` object
- `GET /uploads/sessions/{id}` — resume status (`received_bytes`)
- `DELETE /uploads/sessions/{id}` — abort and delete temp data

#### Folders

- `POST /folders` — create under `parent_id`; **idempotent** for the same live `(parent, name, owner)` (returns the existing folder). If a **trashed** folder already uses that name, it is renamed in the bin to free UNIQUE and a **new** live folder is created — never auto-restored into My Drive (so mobile/web Move to bin is not undone by desktop `create_or_resolve`)
- `GET /folders/root` — child folders + paginated files (`page_size`, `page_token`; response: `next_page_token`, `total_files`)
- `GET /folders/all`
- `GET /folders/trash`
- `GET /folders/{id}` — same pagination as root
- `PATCH /folders/{id}`
- `DELETE /folders/{id}`
- `POST /folders/{id}/restore`
- `DELETE /folders/{id}/permanent`
- `GET /folders/{id}/breadcrumb`

#### Computers

- `GET /computers`
- `GET /computers/{id}`
- `POST /computers/register`
- `POST /computers/{id}/heartbeat`

### Public (no auth)

- `GET /public/share/{token}` — share link metadata (`X-Share-Password` header if protected)
- `GET /public/share/{token}/download` — download file via share link (`X-Share-Password` header if protected)

### Admin (Requires `admin` role)

- `GET /admin/users`
- `POST /admin/users` — `{ email, username, password, group_id?, extra_permissions?, role? }`；直接建号不依赖注册模式（`registration` 为 `invite` 时也能建）
- `PATCH /admin/users/{id}`
- `DELETE /admin/users/{id}`
- `POST /admin/users/{id}/reset-password`
- `POST /admin/users/{id}/revoke-sessions`
- `POST /admin/users/send-2fa-reminder`
- `POST /admin/sessions/revoke-all`
- `GET /admin/stats`
- `POST /admin/invites` — `{ email, group_id?, max_uses?, quota_bytes?, message?, smtp_* }`；`group_id` 在注册时决定新账号属于哪个用户组（响应里回显 `group_id` / `group_name`）
- `POST /admin/invites/resend`
- `GET /admin/invites`
- `DELETE /admin/invites/{id}`
- `GET /admin/activity` — authentication events only (`login` / `failed_login`)
- `GET /admin/settings`
- `POST /admin/settings`
- `POST /admin/test-email`
- `POST /admin/backup/run`
- `GET /admin/backup/list`
- `GET /admin/backup/download/{filename}`
- `POST /admin/backup/restore`
- `DELETE /admin/backup/{filename}`
- `GET /admin/storage/breakdown` — instance-wide (or `?user_id=`) file-type size breakdown
- `POST /admin/storage/purge-trash?days=30` — permanently delete trashed files (blobs + rows) and folder rows older than N days; `days=0` purges all trash. Response: `{ removed_files, removed_folders, freed_bytes }`. Background auto-empty uses the `storage.trash_auto_empty` setting (7 / 30 / 90 / never).
- `GET /admin/storage/duplicates`
- `POST /admin/storage/duplicates/purge`
- `POST /admin/danger/wipe`
- `GET /admin/groups` — `{ groups, permissions }`；`permissions` 是五项能力的完整目录与中文名
- `POST /admin/groups` / `PATCH /admin/groups/{id}` / `DELETE /admin/groups/{id}` — 默认组不可删；删组时成员回到默认组
- `GET /admin/system/config` — `{ config_path, data_dir, port, language, mounts, site_url }`
- `POST /admin/system/config` — `{ port, mounts }`；返回 `restart_required`
- `POST /admin/system/restart`
- `GET /admin/config/snapshot` — 平台实时快照（能力目录、用户组、账号、邀请、共享目录、`admin/settings` 的设置、端口/语言/配置文件路径），用于拼「生成提示词」
- `POST /admin/config/apply` — `{ config, dry_run? }`；声明式配置，按 `groups` → `users` → `invites` → `mounts` → `settings` 的顺序执行，返回 `{ ok, dry_run, plan, applied, errors, warnings, generated, restart_required }`。`dry_run: true` 只校验并返回计划，不写任何数据；任一处有 `errors` 就整体不写入（HTTP 400）。`users` 里不给 `password` 时由服务器生成 12 位并放在 `generated`（只返回一次）；同一份 JSON 内的组/账号可互相引用

### Health

- `GET /health`

---

## Desktop Client

The upstream [`desktop/`](https://github.com/abdullaabdullazade/freedrive/tree/master/desktop) directory contains the **FreeDrive Desktop** sync app (Tauri 2 + React + Rust). It talks to the server over the same REST API as the web UI.

> **本仓库范围**：只包含服务端与 Web 前端（即本次修改涉及的代码）。上游的 `desktop/` 与 `mobile/` 客户端源码没有包含在这里，请到[上游仓库](https://github.com/abdullaabdullazade/freedrive)获取；本仓库的改动没有碰过客户端代码，也新增了与客户端无关的接口，现有客户端可以直接连接本仓库的服务器。

- Sign in, onboarding, folder sync, system tray, pause/resume (skips `.git`, `node_modules`, `.svn` during folder scan)
- **Single-instance** — launching a second copy focuses the existing window instead of starting another process
- **Computer sync folders** — folders you add (Documents, Downloads, etc.) upload copies to the cloud only; they are not shown inside FreeDrive My Drive root; deleting a local file soft-deletes it on the server (Explorer Delete / move out of the sync folder included); each scan **ensures remote subfolders** for local directories before uploads
- **Transient sync errors retry** — failed uploads (`error` in local state) are retried on the next scan; only permanent `rejected` items (e.g. disallowed type) stay skipped
- **Upload progress ring** — Home / Sync activity show a Drive-style circular progress around the ↑ icon while a file uploads (byte progress from chunked / multipart upload)
- **Delete catch-up** — periodic background verify (~5 min) and same-name cleanup before fresh uploads reduce orphaned or duplicate server files after missed watcher events
- **Cross-device decryption** — syncs password-wrapped account and file keys from the server; Explorer hydration decrypts files with the same keys as the web UI
- **Encryption status** — lock icon in top bar (unlocked/locked); Settings shows recovery restore when server account crypto is missing
- **Google Drive-style UI** — sidebar with SVG icons (Home, Sync activity, Notifications) and alert badge
- **Drive-like scrollbar** — transparent track, thin thumb only
- **Settings menu** — the main-window gear opens **Preferences**, **Error list**, **About**, **Help** (opens the GitHub repo), and **Quit**
- **Resizable and fullscreen windows** — main and Preferences windows can be resized, maximized, or used fullscreen
- **Preferences window** — separate window with **My computer** (sync folders, add/remove), **FreeDrive** (My Drive stream/mirror mode), and a single scrollable Settings page
- **Unified Settings page** — launch on login, start minimized (tray), diagnostics, encryption and keys, File Explorer integration, and server information are expanded in one view
- **Error list** — opens Sync activity filtered to failed items, with an All / Errors toggle
- **About dialog** — displays the desktop app version and connected server
- **Notifications** — alerts for sync errors, paused sync, and low storage (≥80% / ≥90%)
- **Profile menu** — server avatar from `GET /api/v1/me`, storage bar from `GET /api/v1/me/storage` (`{used} of {total} used`), Sign out
- **Sign out** — disconnects CfAPI and clears the contents of `%USERPROFILE%\FreeDrive\My Drive` (the folder itself remains for the next login)
- **Device identification** — login, 2FA verification, and refresh requests report the desktop hostname so the app appears clearly in the account's logged-in-device list
- **Authenticator 2FA (0.1.8+)** — sign-in accepts a TOTP code or backup code; when email 2FA is also available, **Send code by email** switches the challenge (enroll the app in web Security first)
- **Start minimized (0.1.9+)** — Preferences → Launch can hide the main window to the system tray on cold start (same as Close); tray / second instance still open the window
- **Non-blocking sign-in** — encryption unlock, sync restore, and Explorer (CfAPI) integration run in the background so the UI returns immediately after login
- **Silent background sync** — on restart, background verification shows progress on Home (`Syncing…` / `Processing N/M`) without flooding Sync activity; if initial sync was interrupted, startup resumes the full sync instead of verify-only
- **Queued changes during sync** — uploads and deletes that happen while initial sync or verify is running are queued and applied when that pass finishes
- **Duplicate download event safe (0.1.7+)** — Create/Write/Rename bursts for one browser download are serialized by canonical local path; only the current remote mapping may remove older same-name copies, preventing fresh uploads from trashing each other
- **Restore from Bin comes back to the PC** — restoring a file on the server (or uploading it from the web) downloads it into the sync folder, including when the restore happened while the desktop app was closed. Server deletes are only propagated for items this computer previously synced, so a restored file is never sent back to the Bin
- **Server restart safe (0.1.6+)** — full scans start only after `/health` and `/me` succeed; offline/5xx/session failures pause scanning, delayed delete journal entries cannot erase a newer remote mapping, and same-name cleanup runs only after a successful upload while preserving the new file
- **Parallel sync** — up to 6 concurrent uploads and 6 concurrent downloads (initial folder scan, pending queue, My Drive mirror polling)
- **Windows Explorer (CfAPI)** — after sign-in, with the app running in the tray, open `%USERPROFILE%\FreeDrive\My Drive` in File Explorer (Windows 10 1809+); **FreeDrive** is pinned in Explorer’s left nav with the app icon (CLSID NameSpace + SyncRootManager; stays on logout, removed on uninstall); provider connects in the background and reconnects automatically before opening the folder
- **Explorer status** — desktop app exposes integration state (connected / registered / finalized) for diagnostics
- **My Drive in Explorer** — `My Drive` subfolder with server folders/files; **Stream (default)** keeps cloud placeholders (download on open, upload on close, then free local space); **Mirror** keeps a full local copy; local edits upload on save, deletes sync to the server; remote changes polled every 20s (mirror downloads new/changed files); poll **removes** local placeholders after remote Move to bin so Explorer matches My Drive
- **Uninstall (NSIS)** — setup uninstaller stops the app, unregisters the CfAPI sync root, removes Explorer NameSpace/SyncRootManager pins, removes `%USERPROFILE%\FreeDrive\My Drive`, and deletes app data under `%APPDATA%\FreeDrive` (sync.db, auth — not the Tauri BUNDLEID folder); prefer NSIS over MSI for this cleanup
- Unified releases: a `vX.Y.Z` tag publishes server binaries, the Android APK,
  and Windows/Linux/macOS desktop packages to one GitHub Release. Legacy
  desktop-only `desktop-vX.Y.Z` tags remain supported.
- Release checklist and signing requirements: [`docs/releasing.md`](docs/releasing.md)
- See [`desktop/README.md`](desktop/README.md) for dev setup, Explorer troubleshooting, and [`docs/desktop-api.md`](docs/desktop-api.md) for API endpoints used by the client

Quick start (from repo root):

```bash
go run ./cmd/freedrive          # terminal 1 — server
cd desktop && npm install && npm run tauri dev   # terminal 2 — desktop
```

Build Windows installers (from `desktop/`, with MSVC env):

```cmd
scripts\dev.cmd build
```

Or:

```bash
cd desktop
npm install
npm run build:exe:clean
```

Build outputs:

- `desktop/src-tauri/target/release/freedrive-desktop.exe`
- `desktop/src-tauri/target/release/bundle/nsis/FreeDrive_<version>_x64-setup.exe` (only target — NSIS runs the My Drive / CfAPI + `%APPDATA%\FreeDrive` uninstall hooks)

To update an existing install, run the new `FreeDrive_*_x64-setup.exe` (in-place; no uninstall prompt). Or from `desktop/`: `npm run install:update`.

---

## Mobile Client

The upstream [`mobile/`](https://github.com/abdullaabdullazade/freedrive/tree/master/mobile) directory contains the **FreeDrive Mobile** Android app (Expo / React Native). It connects to the same REST API as the web UI and desktop client. (The client sources are not part of this fork — see the note in [Desktop Client](#desktop-client).)

- **Sign in** with server URL, email, password, and 2FA when enabled (authenticator / backup code, or email code; **Send code by email** when TOTP is preferred and email is available)
- **Drive-like dark UI** — bottom tabs (Home, Starred, Shared, Files) on portrait; pill search bar, list/grid toggle, sort chip
- **Landscape NavRail** — when width > height (phone rotate / tablet landscape): narrow left rail with menu ≡, Create, and vertically centered primary tabs; portrait (including tablet) keeps phone chrome; Create uses rail `+` in landscape and FAB in portrait
- **Navigation drawer** — hamburger opens a slide-in drawer (Recent, Bin, Settings, Help) with storage usage from `GET /api/v1/me/storage` (portrait and landscape)
- **Files stack** — Files tab nests My Drive home and Folder screens; Shared can open a folder under that stack
- **Files** — My Drive and Computers tabs, folder navigation, search by name, pull-to-refresh; large folders load in pages (`page_size` / `page_token`) with infinite scroll (`onEndReached`) so the first screen stays fast; grid view uses square tiles and more columns on wide screens
- **Create FAB** — on Files / Folder screens, actions nearest the `+` are Folder, then Upload, Spreadsheet, Document (camera stub reserved)
- **Encrypted upload** — multi-file picker → AES-GCM → cache file → upload; payloads **> 32 MiB** use resumable chunked `PUT /uploads/sessions/{id}` (8 MiB chunks, Cloudflare-safe); smaller files use native multipart `POST /files/upload` / content replace
- **New folder** — `POST /api/v1/folders` from the FAB dialog
- **New Document / Spreadsheet** — creates encrypted `Document.txt` / `Spreadsheet.xlsx`; Document opens in the text editor; Spreadsheet opens the in-app sheet grid
- **Branding** — app icon, splash, and SVG icons match the desktop FreeDrive logo and Material-style glyphs
- **User avatar** — circular profile photo from `GET /api/v1/me` (`avatar_url` data-URL), with initials fallback
- **Profile menu** — storage bar (`{used} of {total} used`) from `/me/storage`, native Manage storage, admin-panel access for administrators, and Sign out
- **Device identification** — sessions appear as `Mobile (…)` on the account Devices list
- **File actions** — open, share a decrypted copy, download, star/unstar, and **Move to bin** (soft-delete on the server; item appears in Bin / Trash; permanent delete from Bin). Desktop My Drive poll drops matching Explorer placeholders within ~20s; creating the same name again does not revive the trashed folder into My Drive
- **Cross-device decryption** — syncs password-wrapped account and file keys so encrypted files can be opened on Android
- **File preview** — images, video (`expo-video`), audio (`expo-audio`), plain text and source files, Markdown/JSON/YAML, spreadsheets (`.xlsx` / `.xls` / `.csv`), and PDFs through installed device viewers
- **Large media** — images/videos over **100 MiB** are not opened in-app (Save / Share / Cancel instead) to avoid OOM crashes; smaller files may decrypt via native AES-GCM on disk
- **Spreadsheet editor** — SheetJS grid with formula bar and sheet tabs; Edit / Save uploads via `POST /api/v1/files/{id}/content`
- **Image gallery** — swipe between photos in the same loaded list; background decrypt for neighbors; counter and image content pad above the Android system nav bar (same pattern as video)
- **Video gallery** — swipe between videos in the same loaded list (active player only; safe-area padding above the system nav bar)
- **Text / spreadsheet / PDF preview** — FilePreview editors also reserve bottom safe-area so controls and last lines are not covered by the system nav bar
- **Edit & save** — text Edit/Save, sheet Edit/Save, and image Rotate/Save re-encrypt and upload via the same native multipart path to `POST /api/v1/files/{id}/content`
- **Android downloads** — native `FreeDriveDownloads` module (Expo config plugin under `mobile/plugins/with-freedrive-downloads/`) writes into the shared Downloads collection via MediaStore; shows an ongoing “Downloading…” status notification, then a tappable “Download complete” notification that opens the file (Android 13+ may ask for notification permission)
- **Status notifications** — no persistent “app running” foreground notification; status-bar icons only for downloads and while video is playing
- **Offline files** — save encrypted files for offline access, browse them from the Offline screen, and remove local copies independently of cloud files
- See [`mobile/README.md`](mobile/README.md) for Expo Go setup and local APK build notes

Quick start:

```bash
go run ./cmd/freedrive          # terminal 1 — server
cd mobile && npm install && npm start   # terminal 2 — Expo
```

Build a release APK on Windows (canonical: `mobile\scripts\build-apk.ps1` → `mobile\dist\FreeDrive-1.0.0.apk`; do not build from long `Desktop\…` paths):

```bash
cd mobile && powershell -File scripts\build-apk.ps1
```

Requires a server that supports paginated `GET /folders/root` and `GET /folders/{id}` (see [API Reference](#api-reference)).
---

## Project Structure

```text
cmd/freedrive/
  main.go                 # app bootstrap
  web/                    # embedded frontend (HTML/CSS/JS)

internal/
  adminsettings/          # persisted admin policy (IP, 2FA, capacity, backup)
  api/
    router.go             # route graph + middleware wiring
    handlers/             # HTTP handlers
    middleware/           # auth, CORS, rate limit, client IP
  config/                 # env config + secret generation
  domain/                 # core entities
  email/                  # shared SMTP sender
  repository/             # interfaces
  repository/sqlite/      # sqlite repos + migrations
  service/                # business logic
  storage/                # local disk blob storage

scripts/
  install.sh              # systemd installation helper
  START-release.txt       # release 包里的使用说明（build.bat 复制成 release\START.txt 与包内 START.txt）
  test-mount-drawer.cjs   # 共享目录两步式抽屉的联动与权限折算测试（node --test）
  preview-mount-drawer.cjs # 生成 docs/preview-mount-drawer-*.png 用的静态预览页

build.bat                 # 双击 = 停旧进程 + 校验并内嵌前端 + 编 go + 整合资源 + 出 build\FreeDrive-<日期>.zip
build.old.bat             # 上一版脚本的备份（只管本机重启的那个版本）

docs/
  USAGE.md                # 使用说明：启动服务、首次建号、共享目录、配置与运维
  index.html              # project landing page
  screenshots/            # 本仓库实拍截图（setup-wizard、shared-admin-panel、shared-public-*）
  desktop-api.md          # REST endpoints used by the desktop client

desktop/                  # Tauri desktop sync client (上游提供，本仓库未包含其源码)
  src/                    # frontend UI
  src-tauri/              # native shell, sync engine, API client
  package.json
  README.md               # build & dev instructions

mobile/                   # Expo React Native Android client (上游提供，本仓库未包含其源码)
  src/                    # screens, navigation, API client, auth, crypto
  plugins/                # Expo config plugins (e.g. FreeDriveDownloads / MediaStore)
  assets/                 # app icon / splash (from FreeDrive logo)
  scripts/                # generate-assets.mjs, build-apk.ps1
  package.json
  README.md               # Expo Go + APK build instructions
```

---

## Deployment Options

Typical demo/production options:

- VPS (`Hetzner`, `DigitalOcean`, `AWS EC2`) with systemd
- Containerized self-managed deployment (custom Dockerfile)
- PaaS for demo environments (`Railway`, `Render`, `Fly.io`)

Recommended production baseline:

- Reverse proxy (`Caddy` or `Nginx`) with HTTPS
- Periodic backup for `FREEDRIVE_DATA_DIR`
- Strong admin password and rotated JWT secret policy
- Non-root runtime user when possible

---

## Operations

### Data You Should Back Up

At minimum:

- SQLite DB (`$FREEDRIVE_DATA_DIR/*.db`)
- Blob storage (`$FREEDRIVE_DATA_DIR` file hierarchy)
- JWT secret (`$FREEDRIVE_DATA_DIR/jwt_secret.key` if auto-generated)
- Admin settings snapshot (`data/settings.json` and optional backup output)

### Upgrading

1. Stop service
2. Replace binary
3. Start service
4. Check logs and health endpoint

```bash
sudo systemctl stop freedrive
# replace binary
sudo systemctl start freedrive
curl -s http://localhost:8080/api/v1/health
```

---

## Star History

[![Star History Chart](docs/star-history.svg)](https://www.star-history.com/?repos=abdullaabdullazade%2Ffreedrive&type=date&legend=top-left)

---

## Troubleshooting

### Service starts but UI fails

- Confirm process is running: `systemctl status freedrive`
- Check logs: `journalctl -u freedrive -f`
- Validate port mapping / firewall

### Login fails unexpectedly

- Verify JWT secret consistency across restarts
- Ensure system clock is correct
- Confirm refresh token table integrity
- Check whether your IP is blocked or not on the allowlist (Admin → Security)
- If **email** 2FA is required, confirm SMTP is configured and the code has not expired (10 minutes)
- If **authenticator** 2FA is required, enter the 6-digit app code or a one-time backup code from Security setup; use **Send code by email** only when that method is available

### Upload returns size/form errors

- Check `FREEDRIVE_MAX_UPLOAD_MB`
- Ensure reverse proxy request body limits are aligned
- Check admin `total_capacity_gb` if uploads fail with a capacity error

### Email / authenticator 2FA unavailable at sign-in

- Enroll an authenticator in web **Security** (QR + confirm), or enable email 2FA there
- Admin must configure SMTP under Admin → Settings → Email when email 2FA (or email fallback) is used
- Global `require_2fa` with neither TOTP nor SMTP configured returns an error asking users to enable 2FA in Security
- Backup codes are shown once at TOTP confirm — store them offline in case the phone is lost

### SMTP test/reset mail fails

- Re-check server/port/auth/TLS settings
- Verify sender domain policy (SPF/DKIM/relay restrictions)

---

## Contributing

Contributions are welcome.

Suggested workflow:

1. Fork repository
2. Create feature branch
3. Add/adjust tests where applicable
4. Submit focused PR with clear change summary

If you are proposing architecture-level changes, open an issue first for design alignment.

---

## Maintainer

FreeDrive is maintained by [Abdulla Abdullazade](https://github.com/abdullaabdullazade). Issues, releases, packages, and project documentation are managed through [`abdullaabdullazade/freedrive`](https://github.com/abdullaabdullazade/freedrive). Individual contributions remain attributed to their authors in the Git history.

---

## License

MIT License. See [LICENSE](LICENSE).
