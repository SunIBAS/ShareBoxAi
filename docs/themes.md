# 主题与配色规范

这份文档说明云盒前端配色的规则：现在有哪些色、颜色怎么分层、改样式时必须遵守什么、新增主题按什么步骤做、怎么验证。目标是让"下一套主题"不用重新试错。

## 一、颜色的唯一来源

所有颜色都来自 `cmd/sharebox/web/css/themes.css` 里每个主题块定义的 CSS 变量，其余样式表（`main.css`、`components.css`、`drive-clone.css`、`admin.css`）里的写死颜色都算技术债，需要在 `themes.css` 里覆盖。

### token 清单

| token | 用途 |
| --- | --- |
| `--fd-bg` | 页面最底层的底色（登录页、弹窗内容底） |
| `--fd-bg-soft` | 外壳画布：侧边栏、顶栏、外层背景 |
| `--fd-bg-elev` | 工作卡（`.content-frame`）、卡片（`.gd-card`）、输入框底 |
| `--fd-bg-elev-2` | 抬升面：悬浮卡、分类卡、芯片底、分段控件底、搜索框 |
| `--fd-text` | 正文与标题（对 `--fd-bg` / `--fd-bg-elev` 至少 4.5:1） |
| `--fd-text-muted` | 次要文字：说明、标注、路径、脚注（同样要求 4.5:1，深色下不要低于 7:1） |
| `--fd-border` | 一切分隔线与边框；不要用写死的 `#e8eaed`、`#dadce0`、`rgba(255,255,255,.1)` 之类 |
| `--fd-accent` | 主色：主按钮底、链接、选中态文字、强调数字 |
| `--fd-accent-dark` | 主色的深一档（浅色主题下用于需要更高对比的小字） |
| `--fd-accent-soft` | 主色的浅底：选中项背景、芯片选中底、提示条底 |
| `--fd-on-accent` | 压在主色上的前景色：浅色主题为白，深色主题为深墨（`#08090b`～`#0f0a13`） |
| `--fd-hover` | 行/项悬停底 |
| `--fd-selected` | 多选中的选中底（半透明，可叠在任意表面） |
| `--fd-shadow` / `--fd-shadow-sm` / `--fd-shadow-lg` | 三档投影；深色主题里加深、减少透明扩散 |
| `color-scheme` | `light` / `dark`，用于需要按明暗分支的规则 |

## 二、层级规则（从上到下）

1. 画布（侧栏 + 顶栏）用 `--fd-bg-soft`，两者之间**不留分割线**。
2. 工作区是一张 `.content-frame`：`--fd-bg-elev` 底、24px 圆角、1px `--fd-border`、`--fd-shadow`，四周留 10–18px。
3. 卡内再有卡片时用 `--fd-bg-elev-2`（比卡面亮/深一档），靠 `--fd-border` 与投影区分，不要靠更重的边框。
4. 输入框：`--fd-bg-elev` 底、1px `--fd-border`、10px 圆角、40px 高；聚焦时加 3px 光环（`--fd-accent-soft`）。
5. 按钮：主按钮 `--fd-accent` 底 + `--fd-on-accent` 字；次按钮透明底 + 1px `--fd-border` + `--fd-accent` 字；禁用态 `opacity: .45`。
6. 芯片（标签/名单项）：未选 `--fd-bg-elev-2` 底 + `--fd-text-muted` 字 + `--fd-border` 边；选中 `--fd-accent-soft` 底 + `--fd-accent` 字 + `--fd-accent` 边。
7. 文字三级：标题 `--fd-text`；正文 `--fd-text`；说明与脚注 `--fd-text-muted`。不要再引入第四级浅灰。

## 三、十套主题

浅色：`white`（默认）、`gray`、`warm`（偏黄）、`claude`（暖橙，来自 shadcn 的 Claude 预设）、`spotify`（绿）、`catppuccin`（紫）、`vintage`（琥珀纸）。
深色：`black`、`graphite`（石墨）、`midnight`（靛夜紫）。

深色三套在 `app.js` 里的 `DARK_THEMES` 注册（用于 `dark-mode` 类），浅色七套不在其中。`--fd-on-accent` 的兜底必须写在 `:root`（低特异性），否则会覆盖深色主题里定义的深墨色——这是踩过的坑。

theme 选择存在 `localStorage` 的 `fd_theeme`，`<head>` 里的小脚本在样式表之前落定 `data-fd-theme`，避免白闪；访客页同样生效。

## 四、覆盖既有样式表的铁律

`main.css` / `drive-clone.css` / `admin.css` 里大量规则是写死的颜色，而且很多带 `!important` 和更高特异性。覆盖时必须三条同时满足，否则会被静默压掉：

1. **加作用域提高特异性**：用 `html[data-fd-theme] .app …`，不是 `html[data-fd-theme] …`。
2. **双写属性**：既有规则可能用的是 `background`（简写），只覆盖 `background-color` 无效，两条都写。
3. **带 `!important`**：对方带就必须带。

举例（真实踩坑位）：

- `.app.admin-mode .admin-shell { background: var(--bg-primary, #ffffff) !important }` → 深色主题下整块管理后台是白壳，必须用 `html[data-fd-theme] .app.admin-mode .admin-shell` 覆盖。
- `.auth-share-panel` 是固定蓝色渐变 → 文字改灰后灰压蓝更难读；正确做法是把面板本身换成 `--fd-bg-elev-2`。
- `.content-frame` 在 `drive-clone.css` 里被置零（`margin: 0` 等）→ 圆角与间距要带 `.app` 与 `!important`。

## 五、写死颜色的黑名单（遇到就改）

`#ffffff` 作卡片底、`#f7f9fb` 作画布、`#e8eaed` / `#dadce0` / `#eceff3` 作边框、`#202124` / `#5f6368` 作文本色、`#1a73e8` 作主色、`rgba(255,255,255,.82)` 作任何文字（白底上等于不可见）、`rgba(255,255,255,.1)` 作深色主题边框（深底上等于没有）。

## 六、新增一套主题的步骤

1. 从色板（如 shadcn 预设页的 palette）取：background / card / popover / muted / border / primary / sidebar。取 `oklch(L C h)` 原值，同时给一个十六进制兜底（同属性写两遍：先 hex 再 `oklch()`）。
2. 映射：`--fd-bg`←background；`--fd-bg-soft`←sidebar（画布要压深一档）；`--fd-bg-elev`←card；`--fd-bg-elev-2`←popover 或 muted 的抬升版；`--fd-text`←foreground；`--fd-text-muted`←muted-foreground；`--fd-border`←border；`--fd-accent`←primary；`--fd-accent-dark`←深一档；`--fd-accent-soft`←primary 的 14% 透明；`--fd-hover`、`--fd-selected` 由 secondary / primary 派生。
3. 定 `color-scheme`；深色主题把它加进 `app.js` 的 `DARK_THEMES`，并给 `--fd-on-accent` 一个深墨值。
4. 在 `index.html` 的两处色卡（顶栏下拉与登录页角落）各加一项 `data-theme="<id>"`，并在 `<head>` 预加载脚本的白名单里加上它。
5. 在 `logo.css` 里给这套主题补一版 `--fd-logo-*`（不补就沿用默认青碧）；深色或高饱和主题至少校一遍 logo 描边在上面是否看得清。
6. 跑第七节的检查。

## 七、怎么验证（不靠肉眼）

在页面里读**实际渲染色**再算对比度，比截图可靠（截图通道在这台机器上经常超时）：

- 取元素：`getComputedStyle(el).getPropertyValue('background-color' / 'color' / 'border-color')`。
- 若父级背景是透明，往上找第一个 `alpha > 0.5` 的祖先（`parentElement`）。注意 `linear-gradient` / `conic-gradient` 取不到，会被误判成外层色——这类元素要么换成 token 实色，要么跳过。
- 深色主题会返回 `oklch(...)` 字面：按 `L` 折算灰度再算。
- 阈值：正文与被压表面 ≥ 4.5:1；小字与注释 ≥ 4.5:1（深色目标 7:1）；纯装饰可放宽，但不能承担信息。

要覆盖的页面清单（每套主题都跑一遍）：`/`（登录页）、`/public`（访客）、`/files`、`/home`、`/storage`、`/activity`、`/trash`、`/shared-dirs`、`/settings`、`/security`、`/admin/dashboard`、`/admin/users`、`/admin/groups`、`/admin/shares`、`/admin/settings`，以及弹窗（挂载设置）、用户抽屉、文件查看器（文本/表格/图片）与上传进度面板。

## 八、仍然欠着的

- 编辑器与查看器工具栏的部分图标还没有内联 SVG（目前只有 close/undo/redo/search/download/image/link/code/circle/chart/bold/italic/underline/title/arrow/account/campaign/edit 这批有兜底），其余会显示成小字标签。
- `docs/index.html`（项目落地页）是独立页面，没有接入这套 token。

## 九、Logo 配色

logo 是一个独立的 SVG 标记（云朵 + 前层文件夹 + 右侧共享节点，含人物连线）。它有两个形态：

- `cmd/sharebox/web/favicon.svg`：标签页用，颜色写死成默认「青碧」，带一块深色圆角底板，16px 下也能看出轮廓；`docs/favicon.svg` 是同一份副本。
- `docs/logo.svg`：README 顶部用，画的是同一个标记，但不画底板、画布裁到图形本身，白底和深色底都由页面决定。
- 页面内的内联 SVG：只写 `.fdm-*` 类，不写颜色，由 `cmd/sharebox/web/css/logo.css` 的 `--fd-logo-*` 变量取色，所以切主题时 logo 一起换。

九个颜色槽：`cloud-1/2/3`（云朵渐变起 / 中 / 止）、`folder-1/2`（前层文件夹）、`share-1/2`（右侧共享块）、`ink`（人物连线与描边）、`node`（人物节点圆底色，叠 28% 透明）。

| 主题 | 配色名 | 云朵 → 文件夹 → 共享块 | 描边 | 备注 |
| --- | --- | --- | --- | --- |
| `white`（默认） | 默认青碧 | 天蓝 → 浅青 / 宝蓝 → 青绿 / 翠绿 | 白 | 与 `favicon.svg` 完全一致，是基准色 |
| `black` | 夜航亮青 | 亮天蓝 → 蔚蓝 / 冰青 → 青绿 | 近白 | 底色很黑，整体提亮一档 |
| `gray` | 钛灰 | 蓝灰 → 深蓝灰 / 冷灰 → 石板灰 | 白 | 低饱和，和灰底同明度 |
| `warm` | 琥珀暖阳 | 蜜黄 → 琥珀 / 浅琥珀 → 焦糖 | 深墨 | 浅黄块上白描边不可读，翻成深墨 |
| `claude` | 陶土鼠尾草 | 陶土橙 → 赭石 / 杏色 → 陶红 / 鼠尾草绿 | 白 | 与主题的暖橙主色同源，共享块换绿做区分 |
| `spotify` | 极光青绿 | 薄荷绿 → 深青 / 青绿 → 湖蓝 / 青 → 深绿 | 白 | 和主题的绿主色同源 |
| `catppuccin` | 紫罗兰桃 | 淡紫 → 紫罗兰 / 桃粉 → 玫红 / 蜜橙 | 白 | 紫色主调，末尾用桃与橙收 |
| `vintage` | 古纸墨金 | 米金 → 古铜 / 旧纸 → 棕金 / 苔绿 | 米白 | 纸主题，共享块取旧书页边的苔绿 |
| `graphite` | 曜石单色 | 白 → 浅灰 / 白 → 银灰 / 浅灰 → 石板 | 深墨 | 明度阶梯的单色版本，描边翻成深墨 |
| `midnight` | 靛蓝珊瑚 | 淡靛 → 靛蓝 / 浅珊瑚 → 玫红 / 珊瑚 → 绯红 | 白 | 靛夜底上高饱和，小尺寸偏红是正常的 |

两条经验：

- 描边（`ink`）不是永远白色。浅色且亮的形状（`warm` 的琥珀、`graphite` 的银白）必须换成深墨，否则人物连线在形状上等于消失。
- 深色主题的云朵要提亮一档（`black`、`midnight`），否则边缘会融进页面底色。

验证方式：在页面里读 `getComputedStyle(某 stop).stopColor` 与 `getComputedStyle(.fdm-ink).stroke`，十套主题逐个对照上表；不要只看截图，缩放后小尺寸容易看走眼。
