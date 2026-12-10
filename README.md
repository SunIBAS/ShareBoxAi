<p align="center">
  <img src="docs/favicon.svg" width="96" alt="云盒标志" />
</p>

<h1 align="center">云盒</h1>

<p align="center">
  自托管网盘的中文修改版：一个可执行文件、内嵌 SQLite，文件直接留在自己的磁盘上；<br/>
  自带中文网页端与中文管理后台，只有网页这一种客户端。
</p>

## 这是什么

云盒可以跑在自己的电脑、服务器或 NAS 上。登录后能上传、整理、搜索、分享文件；管理员可以在后台管账号、用户组、存储占用和对外发布的目录。整套服务是一个编译好的可执行文件，数据库用内嵌的 SQLite，数据目录和配置文件都在本地，不需要外部数据库、缓存或反向代理。

本仓库基于 [abdullaabdullazade/freedrive](https://github.com/abdullaabdullazade/freedrive)（MIT 协议）修改，不是原项目的官方版本。原项目带英文界面、桌面端和安卓端；**本仓库只保留中文网页端**，桌面客户端、手机客户端、英文界面和英文说明都不包含在内。界面、权限模型和配置方式与上游有明显差异，下一节说明改了什么、为什么这么改。

## 主要功能

- **网盘本体**：文件与文件夹的上传、下载、移动、重命名、搜索；删除先进回收站，可还原或彻底删除；支持按账号共享与带令牌的分享链接；可选手机验证码（TOTP）和登录审批。
- **公共共享目录**：把宿主机上的某个目录发布进网盘，未登录访客也能在 `/public` 浏览、预览、下载，并能按用户组或指定账号分配上传、新建、删除权限。
- **中文管理后台**：仪表板、用户、用户组、存储、活动、安全、共享目录、设置都是整页视图；首次启动用 `/setup` 创建管理员。
- **用户组与权限**：账号的基础能力来自所属用户组，单个账号还可以额外追加；管理员始终拥有全部权限。
- **统一文件预览**：表格、文档、代码、HTML、JSON、图片、PDF、Word、PowerPoint、ZIP、视频、音频共用一套查看器，网盘和共享目录表现一致。
- **十套主题**：纯白、纯黑、偏灰、偏黄、暖橙、绿、紫、纸、石墨、靛夜，所有界面走同一套配色变量，logo 也跟着每套主题换一版配色。
- **让 AI 帮忙排配置**：后台每个页面都能导出一段带平台实时快照的中文提示词，把 AI 返回的 JSON 贴回来，先预演、再应用。

日常操作和配置字段的细节都放在 **[使用说明](docs/USAGE.md)**，这里只做概览。

## 和上游版本有什么不同

这些改动都是围绕「自己用、给身边的人用」来的：

- **匿名共享目录**：上游以账号和分享链接为主，把「服务器上的一个目录直接公开给访客」做成一等能力更省事，于是加了 `/public` 和共享目录管理。访客看到的是同一套界面，只是只剩共享入口。截图：[匿名访客视角](docs/screenshots/shared-public-anonymous.png)、[登录用户视角](docs/screenshots/shared-public-signed-in.png)。
- **首次启动建号**：上游要在启动前用环境变量准备管理员，忘了就得重来。现在空库启动后浏览器进入 `/setup`，第一个账号就是管理员，安装脚本不再询问邮箱和密码。截图：[首次启动创建管理员](docs/screenshots/setup-wizard.png)。
- **运行时配置文件**：端口、界面语言、共享目录都写进 `sharebox.json`，后台改完「保存并重启服务」原地生效，不用再记一堆环境变量。
- **默认中文、只留中文**：上游默认英文、可切多语言；这里界面只有简体中文，语言包也只保留中文一份，少掉一半维护量。
- **用户组与权限继承**：上游只有角色，权限分散在各处。改成「用户组 + 5 项能力」（上传、建文件夹、分享链接、永久删除、写共享目录），生效权限是组权限与账号额外权限的并集。
- **共享目录两档授权**：「可写入」能上传和删除，「仅可上传」只能上传和新建文件夹，名单外的人一律只读。权限抽屉分两步，第二步摊开最终结果，并说明哪些勾选被自动补齐、为什么补。截图：[第 1 步](docs/screenshots/shared-drawer-step1.png)、[第 2 步](docs/screenshots/shared-drawer-step2.png)。
- **文件预览修复与补齐**：xlsx / csv 的搜索框贴合工具栏，JSON 撑满预览窗，纯文本保留换行，并补齐 Word、PowerPoint、ZIP、音视频。更多见 [截图册 · 文件预览](docs/captch.md#四文件预览)。
- **界面重做**：设置与安全设置改成整页视图，存储空间改成概览加分类型卡片，工作区改成浅灰画布加悬浮白色工作卡。

![管理后台 · 共享目录](docs/screenshots/shared-admin-panel.png)

管理员在「管理后台 → 共享目录」里挂载宿主机目录、设只读或读写，再决定谁可以看、谁可以传。

## 快速开始

```bash
# 需要 Go 1.22 或更高版本
go build -o sharebox ./cmd/sharebox
./sharebox                 # Windows 下执行 .\sharebox.exe

# 浏览器打开，创建第一个管理员
# http://localhost:8080/setup
```

- 端口先取 `sharebox.json` 里的值；没有配置文件时读 `SHAREBOX_PORT`，默认 8080。
- Windows 双击 `build.bat` 一键打包，产物是 `build\云盒.zip`；`release\` 里是可直接双击运行的版本，默认端口 18086。
- 仓库带 `Dockerfile`，可以自行构建镜像；`docker-compose.yml` 目前仍指向上游镜像，用容器部署本仓库前要先改镜像地址。

release 包、从源码启动、配置项与共享目录怎么配，完整步骤见 **[使用说明](docs/USAGE.md)**。

## 目录结构

```
cmd/sharebox/            程序入口与内嵌网页（html / css / js / 中文语言包）
internal/api/             路由、请求处理器、鉴权与限流中间件
internal/service/         业务逻辑：账号、权限、文件、分享、用户组等
internal/repository/      SQLite 存取与数据库迁移
internal/publicshare/     共享目录的路径校验、索引与文件访问
internal/adminsettings/   后台设置、策略与定时备份
internal/config/          配置文件与环境变量
internal/domain/          数据模型
internal/storage/         文件内容的磁盘存取
internal/email/           邮件发送与邮件文案
docs/                     中文说明、改动档案与界面截图
scripts/                  安装 / 更新脚本与发布说明
build.bat                 Windows 一键打包
Dockerfile                容器镜像构建
```

`data/`、`release/`、`build/`、`sharebox.json` 是本机的运行产物，不进仓库。

## 文档

| 文档 | 内容 |
| --- | --- |
| [docs/USAGE.md](docs/USAGE.md) | 启动、首次建号、日常使用、共享目录、配置项与运维 |
| [docs/captch.md](docs/captch.md) | 全部界面截图，按功能分组 |
| [docs/CHANGES.md](docs/CHANGES.md) | 改动档案：按文件列出每一处改动、接口与设计取舍 |
| [docs/themes.md](docs/themes.md) | 主题与配色规范 |

## 安全边界

- 共享目录只能访问配置里的绝对路径，`..` 与符号链接逃逸由服务端拒绝。
- 私有文件下载走一次性、60 秒有效、绑定路径的票据，不把登录令牌放进网址。
- 匿名访客只能看到「公开所有人」的目录，其余对匿名请求返回 404，不暴露目录是否存在。
- 能力校验在服务端执行，前端隐藏按钮只是体验优化，绕过界面调接口同样会被拒绝。

## 致谢与许可

基于 [abdullaabdullazade/freedrive](https://github.com/abdullaabdullazade/freedrive) 修改，遵循 MIT 协议，见 [LICENSE](LICENSE)。原项目作者与贡献者的版权归其所有。
