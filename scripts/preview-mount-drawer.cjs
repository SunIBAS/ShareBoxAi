// 生成共享目录抽屉的静态预览页，供人眼评审：node scripts/preview-mount-drawer.cjs
// 走的是真实代码路径：整文件执行 admin_panel.js，再调 openMountEditor / 页脚按钮，
// 取出第 1 步、第 2 步与列表页各自的 innerHTML 拼成一张对照页。
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const web = path.resolve(__dirname, '../cmd/freedrive/web');
const out = path.resolve(__dirname, '../.tmp/mount-drawer-preview.html');

function makeClassList() {
    const set = new Set();
    return {
        set,
        add: function (...names) { names.forEach((n) => set.add(n)); },
        remove: function (...names) { names.forEach((n) => set.delete(n)); },
        toggle: function (n, on) { if (on) set.add(n); else set.delete(n); },
        contains: (n) => set.has(n),
    };
}

function makeElement(id, tag) {
    return {
        id: id || '',
        tag: tag || '',
        attributes: {},
        classList: makeClassList(),
        listeners: {},
        textContent: '',
        innerHTML: '',
        value: '',
        checked: false,
        scrollTop: 0,
        selectedOptions: [],
        parentElement: null,
        appendChild: () => {},
        querySelectorAll: () => [],
        querySelector: () => null,
        remove: () => {},
        addEventListener: function (type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
        getAttribute: function (name) {
            if (name === 'id') return this.id;
            return this.attributes[name] || '';
        },
        fire: function (type) { (this.listeners[type] || []).forEach((fn) => fn({})); },
    };
}

function attrIn(body, name) {
    const key = ` ${name}="`;
    const open = body.indexOf(key);
    if (open < 0) return '';
    const start = open + key.length;
    const end = body.indexOf('"', start);
    if (end < 0) return '';
    return body.slice(start, end);
}

// 只认 input / select / button 与带 id 的容器，够画预览与点按钮。
function parseElements(html, sink) {
    const found = [];
    let pos = 0;
    while (true) {
        const lt = html.indexOf('<', pos);
        if (lt < 0) break;
        const gt = html.indexOf('>', lt);
        if (gt < 0) break;
        pos = gt + 1;
        const tag = html.slice(lt + 1, gt);
        if (tag.startsWith('/')) continue;
        const spaceIdx = tag.search(/\s/);
        const tagName = (spaceIdx < 0 ? tag : tag.slice(0, spaceIdx)).toLowerCase();
        const body = spaceIdx < 0 ? '' : tag.slice(spaceIdx);
        const attr = (name) => attrIn(body, name);
        const id = attr('id');
        const scope = attr('data-perm-scope');
        const act = attr('data-drawer-act');
        const pick = attr('data-pick-id');
        if (tagName !== 'input' && !id && !scope && !act && !pick) continue;
        const el = makeElement(id, tagName);
        el.attributes['class'] = attr('class');
        el.attributes['name'] = attr('name');
        el.attributes['type'] = attr('type');
        el.attributes['data-perm-scope'] = scope;
        el.attributes['data-perm-op'] = attr('data-perm-op');
        el.attributes['data-drawer-act'] = act;
        el.attributes['data-pick-id'] = pick;
        el.attributes['data-pick-kind'] = attr('data-pick-kind');
        el.attributes['data-subject-key'] = attr('data-subject-key');
        el.value = attr('value');
        if (tagName === 'select') {
            const opts = [];
            const optRe = /<option\s+value="([^"]*)"/g;
            let hit = optRe.exec(html);
            while (hit) {
                opts.push({ value: hit[1] });
                hit = optRe.exec(html);
            }
            el.selectedOptions = opts;
            el.value = opts.length ? opts[0].value : '';
        }
        el.checked = /(^|\s)checked(=|\s|$)/.test(body);
        attr('class').split(' ').filter(Boolean).forEach((c) => el.classList.add(c));
        found.push(el);
        if (sink && id) sink.set(id, el);
    }
    return found;
}

async function main() {
    const byId = new Map();
    const body = makeElement('mount-drawer-body', 'div');
    let parsedIds = [];
    Object.defineProperty(body, 'innerHTML', {
        get: function () { return this._html || ''; },
        set: function (html) {
            parsedIds.forEach((id) => byId.delete(id));
            this._html = html;
            this.elements = parseElements(html, byId);
            parsedIds = this.elements.map((el) => el.id).filter(Boolean);
        },
    });
    byId.set('mount-drawer-body', body);

    ['mount-drawer', 'mount-drawer-scrim', 'mount-drawer-title', 'mount-drawer-close',
        'mount-drawer-cancel', 'mount-drawer-save', 'mount-drawer-back',
        'modal-overlay', 'modal-title', 'modal-footer'].forEach((id) => {
        byId.set(id, makeElement(id, 'div'));
    });

    // 弹窗正文也要能解析：选人弹窗里的可选项写在它里面。
    const modalBody = makeElement('modal-body', 'div');
    let modalElements = [];
    Object.defineProperty(modalBody, 'innerHTML', {
        get: function () { return this._html || ''; },
        set: function (html) {
            this._html = html;
            modalElements = parseElements(html, byId);
        },
    });
    byId.set('modal-body', modalBody);

    // 弹窗里那几条可选项（正文与抽屉正文的带 id 节点混在同一个 sink 里，要只取有 data-pick-id 的）。
    const modalItems = () => modalElements.filter((el) => el.getAttribute('data-pick-id'));

    // 不在页面里的 id 就当没有，真浏览器里那些节点确实已经不在了。
    const getElementById = (id) => byId.get(id) || null;

    const querySelectorAll = (sel) => {
        if (sel === 'input[data-perm-scope]') {
            return (body.elements || []).filter((el) => el.tag === 'input' && el.getAttribute('data-perm-scope'));
        }
        if (sel === '[data-drawer-act]') {
            return (body.elements || []).filter((el) => el.getAttribute('data-drawer-act'));
        }
        if (sel === '[data-pick-id]') {
            return modalElements.filter((el) => el.getAttribute('data-pick-id'));
        }
        return [];
    };

    const storage = new Map([['fd_language', 'zh-CN']]);
    const created = [];
    const context = vm.createContext({
        setInterval, setImmediate, setTimeout,
        Intl, Date, AbortSignal, URLSearchParams, TextDecoder, console,
        localStorage: { getItem: (k) => storage.get(k) || null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) },
        navigator: { languages: ['zh-CN', 'en'] },
        document: {
            documentElement: {},
            querySelectorAll,
            getElementById,
            createElement: (tag) => {
                const el = makeElement('', tag || 'div');
                created.push(el);
                return el;
            },
            body: { appendChild: () => {} },
            head: { appendChild: () => {} },
        },
        fetch: async () => ({ ok: true, json: async () => ({ language: 'zh-CN' }) }),
        window: { location: { origin: 'http://localhost' } },
    });

    function load(file, expose = '') {
        let code = fs.readFileSync(path.join(web, file), 'utf8');
        if (expose) {
            const idx = code.lastIndexOf('    return {');
            code = code.slice(0, idx) + code.slice(idx).replace('    return {', `    return { __test: { ${expose} },`);
        }
        vm.runInContext(code, context, { filename: file });
    }

    load('locales/zh-CN.js');
    load('js/i18n.js');
    load('js/components.js');
    const i18n = vm.runInContext('I18n', context);
    await i18n.init();

    load('js/admin_panel.js', 'state, openMountEditor, renderSharesCompact, mountFooterPrimary, mountFooterSecondary, mountConfirmSave');

    const state = vm.runInContext('AdminPanel.__test.state', context);
    state.groups = [
        { id: 'g-default', name: '默认用户组', permissions: [] },
        { id: 'g-fin', name: '财务组', permissions: [] },
        { id: 'g-art', name: '设计组', permissions: [] },
    ];
    state.users = [
        { id: 'u1', username: 'admin', email: 'admin@mail.com', role: 'admin', group_id: 'g-default' },
        { id: 'u2', username: 'danqing', email: 'danqing@mail.com', role: 'user', group_id: 'g-fin' },
        { id: 'u3', username: 'lisi', email: 'lisi@mail.com', role: 'user', group_id: 'g-fin' },
    ];
    state.mountsDraft = [
        {
            id: 'm1', name: '实验室资料', path: 'E:\\private_datasys', mode: 'rw', visibility: 'public', enabled: true,
            user_ids: [], write_groups: ['g-fin'], write_users: [], create_groups: ['g-fin'], create_users: [],
            create_level: 'granted', write_level: 'granted',
        },
        {
            id: 'm2', name: '公开只读', path: 'D:\\public', mode: 'ro', visibility: 'public', enabled: true,
            user_ids: [], write_groups: [], write_users: [], create_groups: [], create_users: [],
            create_level: 'none', write_level: 'none',
        },
        {
            // 「全体登录用户」吃了上传与删除（create_level / write_level 都落在 users），
            // 下面财务组只拿到上传 —— 这就是被地板盖住的典型配置。
            id: 'm3', name: '团队共享盘', path: 'F:\\team', mode: 'rw', visibility: 'public', enabled: true,
            user_ids: [], create_groups: ['g-fin'], write_groups: [], create_users: [], write_users: [],
            create_level: 'users', write_level: 'users',
        },
    ];
    state.systemConfig = { port: 19011, config_path: 'E:\\servers\\file-driver\\freedrive.json' };

    const openMountEditor = vm.runInContext('AdminPanel.__test.openMountEditor', context);
    const mountFooterPrimary = vm.runInContext('AdminPanel.__test.mountFooterPrimary', context);
    const mountFooterSecondary = vm.runInContext('AdminPanel.__test.mountFooterSecondary', context);
    const renderSharesCompact = vm.runInContext('AdminPanel.__test.renderSharesCompact', context);
    const mountConfirmSave = vm.runInContext('AdminPanel.__test.mountConfirmSave', context);

    const box = (scope, op) => (body.elements || [])
        .find((el) => el.getAttribute('data-perm-scope') === scope && el.getAttribute('data-perm-op') === op);
    const tick = (scope, op) => {
        const el = box(scope, op);
        if (!el) return;
        el.checked = true;
        el.fire('change');
    };
    // 预览取的是 innerHTML 字符串，改 .checked 不会重写它，所以抓完快照再就地补 checked。
    const markTick = (html, scope, op) => {
        const mark = `data-perm-scope="${scope}" data-perm-op="${op}"`;
        return html.split(mark + ' >').join(mark + ' checked>');
    };

    // ① 新建：空白起点。
    openMountEditor(-1);
    const step1New = body.innerHTML;

    // ② 点段落右上的「＋ 添加用户组」：弹窗里自己挑一条。
    const flush = () => new Promise((resolve) => setImmediate(resolve));
    const clickHead = (act) => (body.elements || [])
        .find((el) => el.getAttribute('data-drawer-act') === act)
        .fire('click');
    const addSubject = async (kind, id) => {
        clickHead(kind === 'group' ? 'add-group' : 'add-user');
        const item = modalItems().find((el) => el.getAttribute('data-pick-id') === id);
        if (!item) throw new Error(`弹窗里找不到 ${kind}:${id}`);
        item.fire('click');
        const btns = created.filter((b) => b.textContent === '添加');
        btns[btns.length - 1].fire('click');
        await flush();
    };
    openMountEditor(0);
    clickHead('add-group');
    const pickerTitle = byId.get('modal-title').textContent;
    const pickerBody = byId.get('modal-body').innerHTML;
    const pickerBtns = created.slice(-2).map((b) => ({ text: b.textContent, cls: b.className || 'btn btn-secondary' }));
    const pickerOn = !byId.get('modal-overlay').classList.contains('hidden');
    // 预览是取 innerHTML 的快照，选中态靠就地补一个 on 类（真页面里是 bindMountAddPicker 加上的）。
    const pickerBodyOn = pickerBody.replace(
        'class="md-pick" data-pick-kind="group" data-pick-id="g-art"',
        'class="md-pick on" data-pick-kind="group" data-pick-id="g-art"',
    );
    byId.get('modal-overlay').classList.add('hidden');

    // ③ 编辑已有目录，把游客抬到「浏览 + 上传」：全体登录用户没勾上传，进确认页就会看到自动补齐。
    openMountEditor(0);
    tick('guest', 'upload');
    mountFooterPrimary();
    const step2Fix = body.innerHTML;

    // ④ 点「确认保存」：有自动修复，先弹说明窗（这里把弹窗里的标题、正文、按钮都抓出来）。
    const before = created.length;
    await mountConfirmSave();
    const fixModalTitle = byId.get('modal-title').textContent;
    const fixModalBody = byId.get('modal-body').innerHTML;
    const modalButtons = created.slice(before).map((b) => ({
        text: b.textContent,
        cls: b.className || 'btn btn-secondary',
    }));
    const modalOn = !byId.get('modal-overlay').classList.contains('hidden');

    // 弹窗里点「返回修改」，回到第 1 步，勾选不被悄悄改动。
    const btns = created.slice(before);
    if (btns.length) btns[0].fire('click');
    const step1Back = body.innerHTML;

    // ⑤ 多份差异化配置：全体登录用户只浏览，财务组只上传，设计组上传 + 删除。
    const fillIdentity = (name, path) => {
        byId.get('md-name').value = name;
        byId.get('md-path').value = path;
    };
    openMountEditor(-1);
    fillIdentity('投放素材', 'E:\\pub');
    await addSubject('group', 'g-fin');
    await addSubject('group', 'g-art');
    await addSubject('user', 'u2');
    tick('group:g-fin', 'upload');
    tick('group:g-art', 'deletes');
    const step1Groups = markTick(markTick(markTick(body.innerHTML, 'group:g-fin', 'upload'), 'group:g-art', 'upload'), 'group:g-art', 'deletes');
    mountFooterPrimary();
    const step2Groups = body.innerHTML;

    // ⑥ 全体登录用户勾了上传和删除：这一行是地板，界面上就地给「改按组分配」。
    //    直接用一条 create_level / write_level 都落在「登录用户」的目录来渲染，
    //    免得靠模拟点击去改 DOM（预览页是取 innerHTML，改勾选不会重写这段字符串）。
    openMountEditor(2);
    const step1Floor = body.innerHTML;
    mountFooterPrimary();
    const step2Floor = body.innerHTML;

    // ⑦ 列表页。
    const table = renderSharesCompact();

    const html = `<!doctype html>
<html lang="zh-CN" data-fd-theme="white">
<head>
<meta charset="utf8">
<title>共享目录权限设置预览</title>
<link rel="stylesheet" href="../cmd/freedrive/web/css/variables.css">
<link rel="stylesheet" href="../cmd/freedrive/web/css/main.css">
<link rel="stylesheet" href="../cmd/freedrive/web/css/components.css">
<link rel="stylesheet" href="../cmd/freedrive/web/css/admin.css">
<link rel="stylesheet" href="../cmd/freedrive/web/css/themes.css">
<style>
body { margin: 0; padding: 0; background: var(--fd-bg,#f6f7f9); }
.pv-wrap { display: flex; flex-direction: column; gap: 20px; padding: 20px; }
.pv-block { display: flex; flex-direction: column; gap: 10px; }
.pv-title { font-size: 14px; font-weight: 650; color: var(--fd-text,#1b1c1f); }
.pv-note { font-size: 12px; color: var(--fd-text-muted,#6b7076); line-height: 1.6; }
.pv-stage { background: var(--fd-bg-elev,#fff); border: 1px solid var(--fd-border,#e2e5ea); border-radius: 16px; padding: 20px; display: flex; flex-direction: column; gap: 12px; }
.pv-wide { max-width: 1040px; }
/* 弹窗在真页面里是 fixed 遮罩，预览页要停在版心里，所以就地静态化。 */
.pv-stage .modal-overlay { position: static; background: transparent; z-index: auto; display: flex; justify-content: center; }
.pv-stage .modal-overlay.hidden { display: none; }
.pv-stage .modal { box-shadow: 0 8px 28px rgba(32,33,36,.16); border: 1px solid var(--fd-border,#e2e5ea); }
.pv-stage .modal-footer button { cursor: pointer; }
</style>
</head>
<body>
<div class="pv-wrap">

  <div class="pv-block">
    <div class="pv-title">第 1 段 — 步骤 1：基础信息 + 游客权限 + 登录用户权限（新建的空白起点）</div>
    <div class="pv-note">目录信息在最上面；游客与登录用户都用同一种小表：行是对象，列是三个操作项，格子里只有一个勾选框。登录用户那一段的标题右边就是「＋ 添加用户组」与「＋ 添加账号」两颗按钮 —— 抽屉里没有任何下拉，加对象都从这两颗按钮进。</div>
    <div class="pv-stage">${step1New}</div>
  </div>

  <div class="pv-block">
    <div class="pv-title">第 2 段 — 点「＋ 添加用户组」：弹窗里自己挑一条</div>
    <div class="pv-note">弹窗里只列还没加进来的用户组，每行带首字徽章、名字与「几位已知成员」。点一行即选中（描边变蓝），再点页脚「添加」才落到表里；点「取消」什么都不改。</div>
    <div class="pv-stage">
      <div class="modal-overlay ${pickerOn ? '' : 'hidden'}">
        <div class="modal">
          <div class="modal-header">
            <h3>${pickerTitle}</h3>
            <button type="button" class="btn-icon">✕</button>
          </div>
          <div class="modal-body">${pickerBodyOn || pickerBody}</div>
          <div class="modal-footer">
            ${pickerBtns.map((b) => `<button type="button" class="${b.cls}">${b.text}</button>`).join('')}
          </div>
        </div>
      </div>
    </div>
  </div>

  <div class="pv-block">
    <div class="pv-title">第 3 段 — 步骤 2：确认最终权限（把游客抬到「浏览 + 上传」后的样子）</div>
    <div class="pv-note">一张一览表：行是对象，列是三个操作项。被补齐的格子标「已自动修复」，上方逐条写清补了什么、为什么补。页脚换成了「返回修改 / 确认保存」。</div>
    <div class="pv-stage">${step2Fix}</div>
  </div>

  <div class="pv-block">
    <div class="pv-title">第 4 段 — 点「确认保存」：有自动修复时先弹说明窗</div>
    <div class="pv-note">弹窗逐条写清谁被补、补成了什么、为什么补；点「返回修改」不保存并回到步骤 1，点「知道了，保存」才写入草稿并关掉设置弹窗。若本次没有任何自动修复，则点「确认保存」直接保存关闭、不弹窗。</div>
    <div class="pv-stage">
      <div class="modal-overlay ${modalOn ? '' : 'hidden'}">
        <div class="modal">
          <div class="modal-header">
            <h3>${fixModalTitle}</h3>
            <button type="button" class="btn-icon">✕</button>
          </div>
          <div class="modal-body">${fixModalBody}</div>
          <div class="modal-footer">
            ${modalButtons.map((b) => `<button type="button" class="${b.cls || 'btn btn-secondary'}">${b.text}</button>`).join('')}
          </div>
        </div>
      </div>
    </div>
  </div>

  <div class="pv-block">
    <div class="pv-title">第 5 段 — 弹窗里点「返回修改」之后：仍是步骤 1，勾选照原样</div>
    <div class="pv-note">确认页与弹窗都不偷改勾选，补权限只发生在结算与保存时。</div>
    <div class="pv-stage">${step1Back}</div>
  </div>

  <div class="pv-block">
    <div class="pv-title">第 6 段 — 多个登录对象各拿各的权限：财务组只上传，设计组上传 + 删除</div>
    <div class="pv-note">「全体登录用户」这一行只勾浏览，剩下的差异由下面每一行自己勾。一行一个对象，纵向扫一遍就能看出谁多了什么。每个对象左侧有首字徽章（组与账号分色）与「几位成员 / 指定账号」的标签，最右一列是移除按钮。新加的对象会把游客与全体登录用户的权限先勾好，所见即所得。</div>
    <div class="pv-stage">${step1Groups}</div>
  </div>

  <div class="pv-block">
    <div class="pv-title">第 7 段 — 步骤 2：差异在这张表里一眼可见</div>
    <div class="pv-note">财务组只有「上传 / 新建文件夹」，设计组多一个「删除」。没有自动修复，因为两组都已覆盖游客权限。</div>
    <div class="pv-stage">${step2Groups}</div>
  </div>

  <div class="pv-block">
    <div class="pv-title">第 8 段 — 「全体登录用户」勾了上传或删除时：这一行是地板，界面上就地给收回入口</div>
    <div class="pv-note">它勾了的权限所有登录用户都会有，下面给某个组收窄也收不回去。点「改按组分配」把这一行收回成游客那一档，各组的差异才留得住。</div>
    <div class="pv-stage">${step1Floor}</div>
  </div>

  <div class="pv-block">
    <div class="pv-title">第 9 段 — 步骤 2：地板过宽时再说一次，并给出同一个入口</div>
    <div class="pv-note">表里能看出各对象被这一行盖住，所以提示放在表的正上方，不用回到步骤 1 才发现问题。</div>
    <div class="pv-stage">${step2Floor}</div>
  </div>

  <div class="pv-block">
    <div class="pv-title">第 10 段 — 共享目录列表页</div>
    <div class="pv-note">表格只说人话：谁能看到 / 谁能上传 / 谁能删除。细节都在「设置」弹窗里改。</div>
    <div class="pv-stage pv-wide">${table}</div>
  </div>

</div>
</body>
</html>
`;

    fs.writeFileSync(out, html, 'utf8');
    console.log('wrote ' + out);
}

main().catch((err) => {
    console.error(err?.stack || err?.message || err);
    process.exito(1);
});
