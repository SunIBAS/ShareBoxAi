<p align="center">
  <img src="docs/favicon.svg" width="78" alt="FreeDrive Logo" />
</p>

<h1 align="center">FreeDrive</h1>

<p align="center">
  自托管网盘：一个 Go 二进制、内嵌 SQLite、文件留在本机磁盘，带网页端、管理后台与桌面/安卓客户端。<br/>
  本仓库是中文修改版（fork），在 <a href="https://github.com/abdullaabdullazade/freedrive">abdullaabdullazade/freedrive</a>（MIT）之上做了下面的改动。
</p>

## 我改了什么

- **匿名共享目录**：管理员把宿主机的某个目录挂进网盘，未登录访客也能在 `/public` 浏览、预览、下载；每个目录可设「公开 / 仅登录用户 / 指定用户」，只读或读写。
- **首次启动建号**：空库启动后浏览器进入 `/setup`，第一个账号即管理员；安装脚本不再询问管理员邮箱和密码。
- **运行时配置文件**：`freedrive.json` 保存端口、语言和挂载列表，后台改完「保存并重启服务」原地生效，不用改环境变量。
- **默认中文 + 十套主题**：简体中文为默认界面；十套配色（纯白、纯黑、偏灰、偏黄、暖橙、绿、紫、纸、石墨、靛夜）走同一套 CSS token，输入框、下拉、多行框外观统一。
- **用户组与权限继承**：新增用户组与 5 项能力（上传、建文件夹、分享链接、永久删除、写共享目录）；生效权限 = 组权限 ∪ 用户额外权限，管理员始终全开。
- **共享目录两档授权**：「可写入」能上传和删除，「仅可上传」只能上传和新建文件夹；名单外的人一律只读。
- **后台生成提示词 / 根据 JSON 完成配置**：每个管理页都能导出一段带平台实时快照的中文提示词；把 AI 返回的 JSON 贴回来，先预演再应用，一次建组、建号、发邀请、加挂载、改设置。
- **文件预览修复与补齐**：xlsx/csv 的搜索框贴合工具栏，JSON 撑满预览窗，纯文本保留换行；表格、Markdown、代码、HTML、JSON、图片、PDF、Word、PowerPoint、ZIP、视频、音频用同一套查看器，网盘和共享目录表现一致。
- **界面重做**：设置与安全设置改成整页视图；存储空间页改成概览 + 分类卡片；工作区改成浅灰画布加悬浮白色工作卡。

## 快速开始

```bash
# 1. 编译（需要 Go 1.22+）
go build -o freedrive ./cmd/freedrive

# 2. 启动（默认端口 8080）
./freedrive

# 3. 浏览器打开，创建第一个管理员
#    http://localhost:8080/setup
```

Windows 用户可直接双击 `build.bat`，产出 `build/FreeDrive.zip`。完整步骤（release 包、Docker、systemd、配置项、共享目录怎么配）见 **[docs/USAGE.md](docs/USAGE.md)**。

## 截图

![管理后台 · 共享目录](docs/screenshots/shared-admin-panel.png)

更多界面（登录、公共共享、权限抽屉、各类文件预览）见 **[docs/captch.md](docs/captch.md)**。

## 文档

| 文档 | 内容 |
|---|---|
| [docs/USAGE.md](docs/USAGE.md) | 启动、首次建号、共享目录、配置项与运维 |
| [docs/captch.md](docs/captch.md) | 全部界面截图，按功能分组 |
| [docs/CHANGES.md](docs/CHANGES.md) | 改动档案：按文件列出每一处改动、接口与设计取舍 |
| [docs/themes.md](docs/themes.md) | 主题与配色规范（CSS token、覆盖规则） |
| [docs/UPSTREAM.md](docs/UPSTREAM.md) | 上游原始英文说明（存档，未随本仓库更新） |

## 安全边界

- 挂载只能访问配置里的绝对路径；`..` 与符号链接逃逸由服务端拒绝。
- 私有目录下载走一次性、60 秒有效、绑定路径的票据，不把 JWT 放进 URL。
- 匿名访客只能看到「公开所有人」的目录；其余对匿名请求返回 404，不暴露目录是否存在。
- 能力校验在服务端中间件执行，前端隐藏按钮只是体验优化，绕过界面调接口同样返回 403。

## 致谢与许可

基于 [abdullaabdullazade/freedrive](https://github.com/abdullaabdullazade/freedrive) 修改，遵循 MIT License，见 [LICENSE](LICENSE)。
