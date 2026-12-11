# 改动档案（相对原始版本）

本文按文件记录每一处改动、设计取舍与接口细节。想先看重点，回到 [README](../README.md)；操作步骤见 [USAGE.md](USAGE.md)。

## 本仓库说明（相对原始版本的改动）

操作层面的东西——怎么起服务、首次建号、共享目录怎么配、配置项与运维——都收在 **[USAGE.md](USAGE.md)**。下面几节是本仓库相对原始版本的改动档案。

### 它来自哪个项目

本仓库的代码取自开源项目 **[abdullaabdullazade/freedrive](https://github.com/abdullaabdullazade/freedrive)**（MIT License），在其之上增加了「匿名共享目录」「首次启动创建管理员」「运行时配置文件」「默认中文界面」「用户组与权限继承」五项能力，其余功能保持原始实现。

上游是一个单文件 Go 自托管网盘：一个二进制内嵌 Web 前端与 SQLite，文件存本地磁盘，带管理后台、用户私有空间、加密上传、桌面同步客户端和 Android 客户端。

### 为什么这么改（需求 → 实现）

| 需求 | 本仓库的实现 |
|---|---|
| 先能编译、能跑 | 纯 Go 单模块，`go build ./cmd/sharebox` 即可；`go vet`、`go test ./...` 全绿 |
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
| 统一品牌标识，且跟着主题换色 | 新 logo（云朵 + 文件夹 + 共享节点）以 SVG 落地：`favicon.svg` 是标签页图标，页面内用同一份内联 SVG；9 个颜色槽抽成 `--fd-logo-*` 变量，十套主题各配一套（默认主题即「默认青碧」） |

### 改动清单（按文件）

**新增**

| 文件 | 作用 |
|---|---|
| `internal/publicshare/config.go` | 运行时配置文件 `sharebox.json`（端口、语言、挂载列表）、可见范围归一化与校验、挂载可见性判断、按用户组/按用户的可写名单 |
| `internal/publicshare/fs.go` | 挂载目录的安全文件操作：路径解析、防 `..`/符号链接逃逸、列目录、打开、上传、建目录、删除 |
| `internal/appctl/appctl.go` | 重启信号：后台保存配置后触发进程原地重启 |
| `internal/api/handlers/setup_handler.go` | 首次启动状态查询与创建首个管理员（首个用户自动 `admin`） |
| `internal/api/handlers/public_share_handler.go` | 共享目录的列表/列文件/下载/上传/建目录/删除，同一套逻辑服务匿名访客与登录用户；按请求计算 `can_write`（支持按用户单独授权）；一次性下载票据 |
| `internal/api/handlers/system_handler.go` | 后台读取/保存运行时配置、重启服务、按路径保留挂载 ID |
| `cmd/sharebox/web/public.html`（已删除） | 旧的独立匿名共享页，现在 `/public` 直接由 `index.html` 以访客模式打开，不再有第二套界面 |
| `cmd/sharebox/web/setup.html` | 首次启动创建管理员页 |
| `cmd/sharebox/web/favicon.svg`、`docs/favicon.svg` | 新 logo 的独立 SVG（云朵 + 文件夹 + 共享节点），默认「青碧」配色，带深色圆角底板，供标签页使用 |
| `docs/logo.svg` | 同一标记的透明底版本：不画底板，画布裁到图形与投影范围，供 README 顶部使用，深浅两种页面底色下都不出方块 |
| `cmd/sharebox/web/css/logo.css` | logo 的 9 个颜色槽（`--fd-logo-cloud-1/2/3`、`--fd-logo-folder-1/2`、`--fd-logo-share-1/2`、`--fd-logo-ink`、`--fd-logo-node`）与十套主题的配色调色板；内联 SVG 的 `stop-color` / `fill` / `stroke` 全部由 `.fdm-*` 类取这些变量 |
| `internal/domain/group.go` | 用户组模型与 5 项能力定义（`file.upload`、`folder.create`、`share.link`、`file.delete.permanent`、`mount.write`）、权限归一化与合并规则、默认组 ID |
| `internal/repository/sqlite/group_repo.go` | 用户组 CRUD；删除组时把成员迁回默认组 |
| `internal/service/permissions.go` | 计算账号生效权限（组合组权限与用户额外权限） |
| `internal/api/handlers/group_handler.go` | `/api/v1/admin/groups` 增删改查接口 |
| `internal/api/handlers/admin_config_handler.go` | `GET /admin/config/snapshot`（平台实时快照：能力、用户组、账号、邀请、共享目录、设置、端口/语言/配置文件路径）与 `POST /admin/config/apply`（声明式 JSON 配置：预演 / 应用，按组 → 账号 → 邀请 → 挂载 → 设置的顺序执行，任一处出错整体不写入） |
| `scripts/test-web-signin.cjs` | 访客转登录的前端测试：回来地址的存取与一次性消费、站外/相对地址被拒、存储不可用时的回退、横幅标记与 CSS 规则、中文本地化键、以及 `app.js` / `auth.js` 的接线 |

**修改**

| 文件 | 改动 |
|---|---|
| `cmd/sharebox/main.go` | 去掉安装期建号与密码校验；把 `sharebox.json` 的端口/语言应用到配置；端口被占用时重试；监听重启信号并重新拉起进程；启动日志打印 `/public` 地址与配置文件路径 |
| `internal/config/config.go` | `Language` 字段；端口允许被运行时配置文件覆盖 |
| `internal/api/router.go` | 新增 `/setup`、`/public` 页面路由，`/api/v1/setup/*`、`/api/v1/public/mounts/*`、`/api/v1/mounts/*`、`/api/v1/shared/download`、`/api/v1/admin/system/*` 接口路由 |
| `internal/adminsettings/settings.go` | 新增 `ExplicitLanguage()` / 默认语言 `zh-CN`（原来默认英文） |
| `internal/adminsettings/language_test.go` | 断言默认语言为 `zh-CN` |
| `internal/repository/sqlite/migrations.go` | 迁移 V19：建 `user_groups`、插入含全部权限的「默认用户组」、`users` 增加 `group_id` / `extra_permissions` 并把已有用户归入默认组；迁移 V20：`invite_links` 增加 `group_id`（邀请链接携带用户组） |
| `internal/repository/sqlite/user_repo.go` | 读写用户所属组与额外权限；新账号自动进入默认组；新增 `GetByUsername`；邀请链接读写 `group_id` |
| `internal/domain/user.go`、`internal/repository/interfaces.go` | 用户增加 `GroupID` / `GroupName` / `ExtraPermissions` / `Permissions` 字段；新增 `GroupRepository` 接口 |
| `internal/api/middleware/auth.go` | 鉴权中间件解析生效权限，新增 `RequireCapability` 服务端强制校验；新增 `RequireMountWrite`，让「目录级授权」无需用户组 `mount.write` 即可上传/建目录/删除 |
| `internal/api/handlers/admin_handler.go`、`user_handler.go` | 建号/改号支持 `group_id` 与 `extra_permissions`；用户列表与 `/me` 返回组名与生效权限 |
| `internal/api/router.go`、`cmd/sharebox/main.go` | 接入用户组仓储；上传、建文件夹、建分享链接、永久删除、写挂载前校验对应能力 |
| `cmd/sharebox/web/index.html` | 登录页增加「公共共享目录」入口；侧边栏增加「公共共享」；管理后台增加「共享目录」导航；公共共享目录页增加访客转登录的常驻横幅（`#public-signin-banner` + `#public-signin-btn`） |
| `cmd/sharebox/web/js/admin_panel.js` | 新增「共享目录」段：挂载表格、两步式权限抽屉（基础信息 + 游客/登录用户操作项 → 确认最终权限并自动补齐游客权限）、端口与语言、保存并重启、复制公共链接、重启后等待服务恢复；新增「用户组」段与用户抽屉里的组选择、额外权限勾选；页头右侧新增「生成提示词」「根据 JSON 完成配置」两个按钮与对应弹窗（实时快照拼提示词、复制/下载、JSON 预演与应用的逐条结果） |
| `cmd/sharebox/web/js/api.js` | 新增 `systemConfig` / `saveSystemConfig` / `restartServer`；用户组 CRUD 与 `can()` 能力判断；新增 `configSnapshot` / `applyConfig` |
| `cmd/sharebox/web/css/admin.css` | 页头右侧按钮组 `.admin-header-right` / `.admin-header-btn` |
| `cmd/sharebox/web/js/app.js` | 按生效权限隐藏界面上无权使用的入口（上传、新建文件夹等）；访客页的「登录」横幅与侧边栏登录入口同走 `enterSignInFromPublic()`（存回来地址、切到登录页、聚焦账号框）；回退键在访客路由上重新显示访客界面（`showVisitorShell()`） |
| `cmd/sharebox/web/js/auth.js` | `rememberReturnRoute()` / `takeReturnRoute()`（`sessionStorage` 的 `fd_post_login_route`，只接受站内路径，一次性消费）；登录成功的唯一出口 `completeLogin()` 改用它决定落地路由，访客登录后回到原来的共享目录 |
| `cmd/sharebox/web/css/main.css` | 访客转登录横幅 `.public-signin-banner` / `-text` / `-btn`：仅 `#app.anonymus` 下 `display: flex`，管理后台模式隐藏 |
| `cmd/sharebox/web/js/bootstrap.js` | 库为空（还没有任何账号）时自动跳到 `/setup` |
| `cmd/sharebox/web/js/i18n.js` | 默认语言 `zh-CN` |
| `scripts/install.sh` | systemd 安装不再询问管理员邮箱/密码，改为提示打开 `/setup`；写入 `SHAREBOX_CONFIG` |
| `.env.example`、`docker-compose.yml` | 去掉必填的 `ADMIN_PASSWORD`；新增 `SHAREBOX_CONFIG`；compose 增加共享目录挂载示例 |
| `.gitignore` | 忽略运行时生成的 `/sharebox.json` 等 |
| `README.md` | 本说明 + 首次启动、共享目录、配置项、单文件构建章节 |
| `cmd/sharebox/web/index.html`、`setup.html`、`css/main.css`、`js/app.js` | 页面内五处 logo（登录页 48px、侧边栏 36px、顶栏 28px、初始化页 30px、加密分享页 26px）全部换成新 SVG；`index.html` 引入 `logo.css`，`setup.html` 内联同一套取色规则 |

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

1. **基础信息与权限** —— 目录信息（显示名称、系统路径、启用）在上；游客（未登录）也是一张同样的小表：一行「未登录的访客」，列是那三个操作项 `浏览 / 下载`、`上传 / 新建文件夹`、`删除`，**新建目录时三项都不勾**（先只对登录用户开放，要公开才勾），三项都不勾等于游客完全看不到这个目录。下面「登录用户（自动包含游客权限）」是一张**表格**：一行一个对象（先「默认 / 全体登录用户」，再每个用户组、每个指定账号），列同样是那三个操作项，勾选框就在格子里；对象名后面带「N 位成员」或「指定账号」的标签，账号与用户组分色徽章，移除按钮单独占最右一列。**各条目独立勾选、互不影响**，所以「财务组只上传、设计组上传加删除」就是这样配出来的。要加对象就点这一段落标题右边的两颗按钮——`＋ 添加用户组` 与 `＋ 添加账号`：点开是一个弹窗，只列还没加进来的那一类对象，点一行选中、再点页脚的「添加」才落到表里（点「取消」什么都不改）。抽屉里没有任何下拉，选项不会混在一起。没有互相禁用的灰区，勾选之间的关系当场就生效（勾「删除」自动带出「上传」与「浏览」，取消「浏览」会连带清掉另两项）。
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

旧的独立页面 `cmd/sharebox/web/public.html` 已删除：公共共享不再有第二套显示逻辑。

### 主题与控件外观

十套配色：`纯白`（默认）、`纯黑`、`偏灰`、`偏黄`，加上六套取自 [shadcn/ui](https://www.shadcn.io/theme) 预设色板的主题——`暖橙`（Claude，橙 on taupe）、`绿`（Spotify）、`紫`（Catppuccin，purpel on mauvue）、`纸`（Vintage Paper，amber on olive）、`石墨`（Graphite，深石墨配靛蓝）、`靛夜`（Midnight Bloom，深靛紫）。后六套直接沿用预设的 OKLCH 变量值（`oklch(L C h)`），并以十六进制 sRGB 作兜底：支持 OKLCH 的浏览器拿到原色，老浏览器也不会失去配色。颜色全部走 `cmd/sharebox/web/css/themes.css` 里的 token（`--fd-bg` / `--fd-bg-elev` / `--fd-text` / `--fd-text-muted` / `--fd-border` / `--fd-accent` …），正文与底色对比度都在 **4.5:1 以上**，次要文字与边框各占一级，所以深色主题下文件名、列表单元格、面包屑、面板标签都仍然清晰。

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

截图来自本仓库编译出的二进制。测试实例挂载了一个宿主机目录「产品资料」，内含 PDF、Markdown、PNG、JPG 四个文件。

**首次启动：创建管理员**

![首次启动创建管理员](screenshots/setup-wizard.png)

**登录页：左侧「公告共享目录」面板，右侧账号登录**

![登录页](screenshots/login-panels-desktop.png)

**管理后台 → 共享目录（列表页）**

![管理后台共享目录](screenshots/shared-admin-panel.png)

**两步式权限抽屉**

第 1 步：目录信息、游客权限、登录用户权限（表格式勾选）。

![权限抽屉第 1 步](screenshots/shared-drawer-step1.png)

第 2 步：摊开最终生效权限，自动补齐的项单独列出原因。

![权限抽屉第 2 步](screenshots/shared-drawer-step2.png)

**公共共享目录：未登录访客**

![匿名访客视角](screenshots/shared-public-anonymous.png)

**公共共享目录：已登录用户**

![登录用户视角](screenshots/shared-public-signed-in.png)

**同一批共享目录，三种账号看到的数量不同**

测试实例挂了三个目录：`产品资料`（公开所有人）、`团队文档`（仅登录用户）、`财务归档`（只指定给李静）。游客只看到 1 个，王海看到 2 个，李静看到 3 个。

![游客只看到公开的一个目录](screenshots/shared-visibility-anonymous.png)

![登录用户看到公开与仅登录用户两个目录](screenshots/shared-visibility-users.png)

![指定用户看到全部三个目录](screenshots/shared-visibility-restricted.png)

**窄屏下的登录页**

![窄屏登录页](screenshots/login-panels-mobile.png)

### 三步用起来

```bash
go build -trimpath -ldflags="-s -w" -o sharebox ./cmd/sharebox
./sharebox          # 默认 8080，可用 SHAREBOX_PORT 覆盖
```

1. 打开 `http://localhost:8080/setup` 创建管理员账号。
2. 管理后台 → 共享目录 → 添加目录：填显示名称与宿主系统路径；游客那行默认三项都不勾，想让未登录的人也能看再勾「浏览 / 下载」；再在「默认 / 全体登录用户」那一行勾它能做什么，需要更细就点段落右上的「＋ 添加用户组」或「＋ 添加账号」开弹窗挑对象、每个对象在自己的行上勾（想让各组不同就把「全体登录用户」留在只浏览）；点「下一步：确认最终权限」看那张表，若有补齐会标出来；点「确认保存」（有补齐先看弹窗说明）。最后点列表页的「保存共享目录」落盘。
3. 打开 `http://localhost:8080/public` 验证（换一个浏览器或无痕窗口即为匿名视角）：未登录时只看到「公共共享目录」这一页，登录后同一个入口出现在网盘侧边栏里。

### 没有改动的地方

- 网盘核心（`internal/service`、`internal/repository`、`/files/*`、`/folders/*`、`/shares/*`、`/crypto/*`、2FA、版本、评论审批）逐行保留上游实现。
- 桌面客户端（`desktop/`）与 Android 客户端（`mobile/`）没有改动，仍与上游服务器 API 兼容：本次新增的路由全部是新增，没有修改或删除任何已有接口的语义。
- 除用户组迁移（V19：新建 `user_groups`、`users` 加 `group_id`/`extra_permissions`；V20：`invite_links` 加 `group_id`）外，数据库既有表结构不变；挂载、端口、语言存于 `sharebox.json`，不写数据库。

### 与上游同步

- 上游仓库：<https://github.com/abdullaabdullazade/freedrive>（MIT License）。
- 本仓库同样以 MIT 发布，`LICENSE` 与上游一致。
- 从上游拉取更新时，冲突通常集中在：`cmd/sharebox/main.go`、`internal/api/router.go`、`internal/config/config.go`、`internal/adminsettings/settings.go`、`cmd/sharebox/web/index.html`、`cmd/sharebox/web/js/admin_panel.js`。
- 本仓库的提交基于上游 `master` 分支代码，之后再叠加上述改动。

---

