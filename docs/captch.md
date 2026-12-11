# 界面截图

本仓库实拍，按功能分组。所有图都放在 [`screenshots/`](screenshots/)。

## 一、首次启动与登录

**首次启动创建管理员**（空库启动后浏览器自动进入 `/setup`）

![首次启动创建管理员](screenshots/setup-wizard.png)

**登录页（桌面）**：左侧是公共共享目录入口，右侧是账号登录。

![登录页桌面](screenshots/login-panels-desktop.png)

**登录页（窄屏）**

![登录页窄屏](screenshots/login-panels-mobile.png)

## 二、公共共享目录（不登录也能看）

| 匿名访客视角 | 登录用户视角 |
|---|---|
| ![匿名访客](screenshots/shared-public-anonymous.png) | ![登录用户](screenshots/shared-public-signed-in.png) |

可见范围按目录逐个设，三种账号看到的目录数就不一样。同样三个目录：`产品资料` 公开所有人、`团队文档` 仅登录用户、`财务归档` 只指定给李静。

**游客（未登录）：只有「产品资料」**

![游客只看到公开的一个目录](screenshots/shared-visibility-anonymous.png)

**王海（普通登录用户）：多出「团队文档」**

![登录用户看到公开与仅登录用户两个目录](screenshots/shared-visibility-users.png)

**李静（被指定的账号）：三个都能看到**

![指定用户看到全部三个目录](screenshots/shared-visibility-restricted.png)

看不到的目录不会灰显或加锁，而是直接不出现；直接访问它的地址，匿名访客与不在名单里的登录用户都得到 404，与目录不存在没有区别。

## 三、管理后台 · 共享目录

管理员在这里挂载宿主目录、设只读/读写、按用户组或账号分配权限。

![管理后台共享目录](screenshots/shared-admin-panel.png)

权限抽屉分两步。第 1 步填目录信息，用表格勾游客与登录用户的权限：

![权限抽屉第 1 步](screenshots/shared-drawer-step1.png)

第 2 步摊开最终生效的权限，自动补齐的项写明原因：

![权限抽屉第 2 步](screenshots/shared-drawer-step2.png)

## 四、文件预览

同一套预览器同时服务「我的云盘」和共享目录。

### 表格

| xlsx（搜索框、公式栏、页签） | csv |
|---|---|
| ![xlsx 预览](screenshots/preview/sheet-xlsx.png) | ![csv 预览](screenshots/preview/sheet-csv.png) |

### 文档与代码

| Markdown（渲染） | 纯文本（保留换行） |
|---|---|
| ![Markdown 预览](screenshots/preview/markdown.png) | ![纯文本预览](screenshots/preview/text.png) |

| 代码（行号与高亮） | HTML（渲染） |
|---|---|
| ![代码预览](screenshots/preview/code.png) | ![HTML 预览](screenshots/preview/html.png) |

| Word（docx） | PowerPoint（pptx） |
|---|---|
| ![docx 预览](screenshots/preview/docx.png) | ![pptx 预览](screenshots/preview/pptx.png) |

### 数据与打包

| JSON（撑满窗口，可格式化/校验） | ZIP（按需展开，可预览内部文件） |
|---|---|
| ![JSON 预览](screenshots/preview/json.png) | ![ZIP 预览](screenshots/preview/zip.png) |

### 图片与影音

| 图片（jpg/png，可编辑） | 视频（铺满、可播放） |
|---|---|
| ![图片预览](screenshots/preview/image.jpg) | ![视频预览](screenshots/preview/video.jpg) |

音频在底部弹出迷你播放器，带波形、进度与播放列表：

![音频播放器](screenshots/preview/audio.png)

## 说明

- 表格、文档、ZIP、影音截图取自本仓库的预览修复验证，文件名是测试用样例。
- 管理后台与共享目录的截图取自本仓库编译出的二进制，测试实例挂载了一个宿主机目录「产品资料」。
- 截图会随界面更新而过时，以实际运行为准。
