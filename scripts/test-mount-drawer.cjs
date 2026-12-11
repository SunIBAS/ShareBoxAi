// 共享目录两步式抽屉的联动测试：node --test scripts/test-mount-drawer.cjs
// 不靠人眼：给 admin_panel.js 一个能解析 innerHTML 的迷你 DOM，真的走
// 「第 1 步勾选 -> 下一步 -> 第 2 步确认 -> 确认保存」这条路径，再读回结果。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const web = path.resolve(__dirname, '../cmd/sharebox/web');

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
        fire: function (type) {
            (this.listeners[type] || []).forEach((fn) => fn({}));
        },
    };
}

// 从一个标签的属性串里取属性值：只认双引号包起来的那种。
function attrIn(body, name) {
    const key = ` ${name}="`;
    const open = body.indexOf(key);
    if (open < 0) return '';
    const start = open + key.length;
    const end = body.indexOf('"', start);
    if (end < 0) return '';
    return body.slice(start, end);
}

// 只认这三种：input / select / button，以及带 id 的容器。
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
        el.attributes['data-subject-key'] = attr('data-subject-key');
        el.attributes['data-pick-id'] = attr('data-pick-id');
        el.attributes['data-pick-kind'] = attr('data-pick-kind');
        el.value = attr('value');

        if (tagName === 'select') {
            // 迷你 DOM 不建模 option 树，只按顺序收 value，够验「添加指定对象」。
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

async function environment() {
    const byId = new Map();
    const body = makeElement('mount-drawer-body', 'div');
    // 换掉 innerHTML 时，上一轮解析出来的 id 要一起失效：真浏览器里那些节点已经不在了，
    // 若仍查得到，「第 1 步还挂着吗」这类判断就会误判。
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

    // 抽屉壳与弹窗壳是页面里常驻的固定节点，先铺上。
    ['mount-drawer', 'mount-drawer-scrim', 'mount-drawer-title', 'mount-drawer-close',
        'mount-drawer-cancel', 'mount-drawer-save', 'mount-drawer-back',
        'modal-overlay', 'modal-title', 'modal-footer'].forEach((id) => {
        byId.set(id, makeElement(id, 'div'));
    });

    // 弹窗正文也要能解析：选人弹窗里的可选项就写在这块里，靠它验「点一下选中」。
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

    // 不在页面里的 id 一律当没有，别造空壳冒充存在。
    const getElementById = (id) => byId.get(id) || null;

    // 只认这轮抽屉真正用到的三种选择器。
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

    const created = [];
    const storage = new Map([['fd_language', 'zh-CN']]);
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

    load('js/admin_panel.js', 'state, openMountEditor, readMountDraft, computeMountGrants, mountFooterPrimary, mountFooterSecondary');

    const api = (name) => vm.runInContext(`AdminPanel.__test.${name}`, context);
    return {
        body,
        byId,
        created,
        modalItems: () => modalElements.filter((el) => el.getAttribute('data-pick-id')),
        state: api('state'),
        openMountEditor: api('openMountEditor'),
        readMountDraft: api('readMountDraft'),
        computeMountGrants: api('computeMountGrants'),
        mountFooterPrimary: api('mountFooterPrimary'),
        mountFooterSecondary: api('mountFooterSecondary'),
    };
}

function mountOf(overrides) {
    return {
        id: 'm1',
        name: '实验室资料',
        path: 'E:\\private_datasys',
        mode: 'rw',
        visibility: 'public',
        enabled: true,
        user_ids: [],
        write_groups: [],
        write_users: [],
        create_groups: [],
        create_users: [],
        ...overrides,
    };
}

const permsOf = (e, scope) => {
    const out = { see: false, upload: false, deletes: false };
    e.body.elements
        .filter((el) => el.getAttribute('data-perm-scope') === scope)
        .forEach((el) => {
            if (el.checked) out[el.getAttribute('data-perm-op')] = true;
        });
    return out;
};

const boxOf = (e, scope, op) => e.body.elements
    .find((el) => el.getAttribute('data-perm-scope') === scope && el.getAttribute('data-perm-op') === op);

const footer = (e, id) => e.byId.get(id).textContent;
const same = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected);

// 弹窗按钮的点击是异步的（showModal 里 await 了 action），落草稿与重绘都在微任务之后。
const flush = () => new Promise((resolve) => setImmediate(resolve));

// 走一遍「点段落右上的添加按钮 -> 弹窗里点一条 -> 页脚点添加」。
async function addSubject(e, kind, id) {
    const act = kind === 'group' ? 'add-group' : 'add-user';
    (e.body.elements || []).find((el) => el.getAttribute('data-drawer-act') === act).fire('click');
    const item = (e.modalItems() || []).find((el) => el.getAttribute('data-pick-id') === id);
    if (!item) throw new Error(`弹窗里找不到 ${kind}:${id}`);
    item.fire('click');
    const btns = e.created.filter((b) => b.textContent === '添加');
    btns[btns.length - 1].fire('click');
    await flush();
}

// 片段切片：取两个标记之间的一段原文。
function segOf(html, openMark, stopMark) {
    const at = html.indexOf(openMark);
    if (at < 0) return '';
    const end = stopMark ? html.indexOf(stopMark, at) : -1;
    return end < 0 ? html.slice(at) : html.slice(at, end);
}

test('第 1 步把目录信息、游客与登录用户摊成勾选项', async () => {
    const e = await environment();
    e.state.groups = [{ id: 'g-fin', name: '财务组' }];
    e.state.users = [{ id: 'u2', username: 'danqing', group_id: 'g-fin' }];
    e.state.mountsDraft = [mountOf()];

    e.openMountEditor(-1);
    assert.equal(e.byId.get('md-name').value, '', '新建时名称是空的');
    assert.equal(Boolean(e.byId.get('md-guest-sect')), true, '游客那一块有独立容器');
    assert.equal(footer(e, 'mount-drawer-save'), '下一步：确认最终权限');
    assert.equal(footer(e, 'mount-drawer-cancel'), '取消');
    assert.equal(footer(e, 'mount-drawer-title').includes('第 1 步'), true);

    // 新建的默认起点：只给登录用户浏览，游客一项都不勾——挂载目录不会顺手公开。
    assert.equal(same(permsOf(e, 'guest'), { see: false, upload: false, deletes: false }), true);
    assert.equal(same(permsOf(e, 'default'), { see: true, upload: false, deletes: false }), true);
    const defaultGrants = e.computeMountGrants(e.readMountDraft());
    assert.equal(defaultGrants.seeLevel, 'users', '新建默认是“仅登录用户”');
    assert.equal(defaultGrants.mount.visibility, 'users');

    // 第 1 步不出现 ①②③ 式说明，也不暴露内部档位词。
    const html = e.body.innerHTML;
    assert.equal(html.includes('①'), false);
    assert.equal(html.includes('visibility'), false);
    assert.equal(html.includes('create_level'), false);
    assert.equal(html.includes('登录用户（自动包含游客权限）'), true, '明确写出继承关系');
});

test('勾删除自动带上传与浏览，取消浏览连带清掉上传与删除', async () => {
    const e = await environment();
    e.state.mountsDraft = [mountOf()];
    e.openMountEditor(-1);

    const del = boxOf(e, 'guest', 'deletes');
    del.checked = true;
    del.fire('change');
    assert.equal(boxOf(e, 'guest', 'upload').checked, true);
    assert.equal(boxOf(e, 'guest', 'see').checked, true);
    assert.equal(same(e.readMountDraft().guest, { see: true, upload: true, deletes: true }), true);

    // 取消「浏览」：上传与删除一并取消，草稿里也不留自相矛盾的值。
    const see = boxOf(e, 'guest', 'see');
    see.checked = false;
    see.fire('change');
    assert.equal(boxOf(e, 'guest', 'upload').checked, false);
    assert.equal(boxOf(e, 'guest', 'deletes').checked, false);
    assert.equal(same(e.readMountDraft().guest, { see: false, upload: false, deletes: false }), true);
});

test('下一步：游客多于登录用户时，确认页标出已自动修复与原因', async () => {
    const e = await environment();
    e.state.groups = [{ id: 'g-fin', name: '财务组' }];
    e.state.users = [{ id: 'u2', username: 'danqing', group_id: 'g-fin' }];
    e.state.mountsDraft = [mountOf()];
    e.openMountEditor(-1);
    e.byId.get('md-name').value = '实验室资料';
    e.byId.get('md-path').value = 'E:\\private_datasys';

    // 游客：浏览 + 上传；全体登录用户：只有浏览。
    const guestUpload = boxOf(e, 'guest', 'upload');
    guestUpload.checked = true;
    guestUpload.fire('change');

    e.mountFooterPrimary();
    assert.equal(footer(e, 'mount-drawer-save'), '确认保存');
    assert.equal(footer(e, 'mount-drawer-cancel'), '返回修改');
    assert.equal(footer(e, 'mount-drawer-title').includes('第 2 步'), true);

    const html = e.body.innerHTML;
    assert.equal(html.includes('已自动修复'), true);
    assert.equal(html.includes('登录用户默认继承游客权限'), true, '修复原因要写在确认页上');
    assert.equal(html.includes('上传 / 新建文件夹'), true, '列出生效后的具体操作');

    // 返回修改能回到第 1 步，且勾选保持原样。
    e.mountFooterSecondary();
    assert.equal(footer(e, 'mount-drawer-save'), '下一步：确认最终权限');
    assert.equal(boxOf(e, 'guest', 'upload').checked, true);
    assert.equal(boxOf(e, 'default', 'upload').checked, false, '第 1 步不偷改用户的勾选');
});

test('没有任何修复时，确认保存直接落草稿、不弹窗', async () => {
    const e = await environment();
    e.state.mountsDraft = [];
    e.openMountEditor(-1);
    e.byId.get('md-name').value = '新目录';
    e.byId.get('md-path').value = 'E:\\new';
    e.mountFooterPrimary();
    assert.equal(e.body.innerHTML.includes('没有需要自动修复的权限'), true);

    const before = e.created.length;
    e.mountFooterPrimary();
    assert.equal(e.created.length, before, '无修复时不创建弹窗按钮');
    assert.equal(e.byId.get('modal-title').textContent, '', '无修复时不弹窗');
    assert.equal(e.state.mountsDraft.length, 1);
    assert.equal(e.state.mountsDraft[0].name, '新目录');
    assert.equal(e.state.mountsDraft[0].mode, 'ro', '没人能写就是只读目录');
    assert.equal(e.state.systemDirty, true);
});

test('有修复时确认保存先弹说明，确认后才写入补齐后的权限', async () => {
    const e = await environment();
    e.state.mountsDraft = [mountOf()];
    e.openMountEditor(-1);
    e.byId.get('md-name').value = '带修复的目录';
    e.byId.get('md-path').value = 'E:\\fix';

    const guestUpload = boxOf(e, 'guest', 'upload');
    guestUpload.checked = true;
    guestUpload.fire('change');

    e.mountFooterPrimary();
    const before = e.created.length;
    e.mountFooterPrimary();

    assert.equal(e.byId.get('modal-title').textContent, '自动修复说明');
    const modalBody = e.byId.get('modal-body').innerHTML;
    assert.equal(modalBody.includes('默认 / 全体登录用户'), true);
    assert.equal(modalBody.includes('上传 / 新建文件夹'), true);
    assert.equal(modalBody.includes('登录用户默认继承游客权限'), true);

    const btns = e.created.slice(before);
    assert.equal(btns.length >= 2, true, '弹窗至少给出「返回修改」与「知道了，保存」');
    const saveBtn = btns[btns.length - 1];
    saveBtn.fire('click');

    assert.equal(e.state.mountsDraft.length, 2, '新建的是追加，不动已有那一条');
    const saved = e.state.mountsDraft[1];
    assert.equal(saved.name, '带修复的目录');
    assert.equal(saved.mode, 'rw');
    assert.equal(saved.create_level, 'visible', '游客能上传 => 所有能看到的人都能上传');
    assert.equal(saved.visibility, 'public');
});

test('指定对象默认继承全体登录用户的权限', async () => {
    const e = await environment();
    e.state.groups = [{ id: 'g-fin', name: '财务组' }];
    e.state.users = [{ id: 'u2', username: 'danqing', group_id: 'g-fin' }];
    // 旧配置：登录用户能上传与删除，游客只能浏览。
    e.state.mountsDraft = [mountOf({ create_level: 'users', write_level: 'users' })];
    e.openMountEditor(0);

    assert.equal(same(permsOf(e, 'guest'), { see: true, upload: false, deletes: false }), true);
    assert.equal(same(permsOf(e, 'default'), { see: true, upload: true, deletes: true }), true);

    // 把指定账号加进来，再收窄到只剩浏览。账号从段落右上的「添加账号」进弹窗挑。
    await addSubject(e, 'user', 'u2');

    // 新加的账号一进列表就带着全体登录用户已有的三项权限：所见即所得。
    assert.equal(same(permsOf(e, 'user:u2'), { see: true, upload: true, deletes: true }), true);

    // 把它收窄到只剩浏览：进确认页时会被补回上传与删除，并说明原因。
    ['upload', 'deletes'].forEach((op) => {
        const box = boxOf(e, 'user:u2', op);
        box.checked = false;
        box.fire('change');
    });
    assert.equal(same(permsOf(e, 'user:u2'), { see: true, upload: false, deletes: false }), true);

    e.mountFooterPrimary();
    const html = e.body.innerHTML;
    assert.equal(html.includes('指定对象默认继承全体登录用户的权限'), true);
    assert.equal(html.includes('账号 · danqing'), true);
    const computed = e.computeMountGrants(e.readMountDraft());
    assert.equal(computed.mount.write_level, 'users', '全体登录用户都能删');
});

test('多个登录对象可以各自不同：一组只上传、另一组上传加删除', async () => {
    const e = await environment();
    e.state.groups = [{ id: 'g-fin', name: '财务组' }, { id: 'g-art', name: '设计组' }];
    e.state.users = [];
    e.state.mountsDraft = [mountOf()];
    e.openMountEditor(-1);
    e.byId.get('md-name').value = '投放素材';
    e.byId.get('md-path').value = 'E:\\pub';

    // 全体登录用户只给浏览，差异靠下面两个组各自勾。
    await addSubject(e, 'group', 'g-fin');
    await addSubject(e, 'group', 'g-art');

    // 财务组：只上传（勾上传会自动勾浏览，但不带删除）。
    const finUp = boxOf(e, 'group:g-fin', 'upload');
    finUp.checked = true;
    finUp.fire('change');
    // 设计组：上传 + 删除。
    const artDel = boxOf(e, 'group:g-art', 'deletes');
    artDel.checked = true;
    artDel.fire('change');

    assert.equal(same(permsOf(e, 'group:g-fin'), { see: true, upload: true, deletes: false }), true);
    assert.equal(same(permsOf(e, 'group:g-art'), { see: true, upload: true, deletes: true }), true);

    e.mountFooterPrimary();
    const html = e.body.innerHTML;
    assert.equal(html.includes('没有需要自动修复的权限'), true, '各自勾齐游客权限就不该有修复');
    assert.equal(html.includes('md-matrix'), true, '确认页用一张一览表把差异摆出来');

    const computed = e.computeMountGrants(e.readMountDraft());
    assert.equal(computed.floorWide, false, '全体登录用户只浏览时不是地板');
    assert.equal(computed.mount.mode, 'rw');
    assert.equal(computed.mount.create_level, 'granted');
    assert.equal(computed.mount.write_level, 'granted');
    assert.equal(same(computed.mount.create_groups.slice().sort(), ['g-art', 'g-fin']), true);
    assert.equal(same(computed.mount.write_groups, ['g-art']), true, '只有设计组能删');

    // 存进草稿后再打开，两个组的差异必须保住，不能被抹平。
    e.mountFooterPrimary();
    const saved = e.state.mountsDraft[1];
    e.openMountEditor(1);
    assert.equal(same(permsOf(e, 'group:g-fin'), { see: true, upload: true, deletes: false }), true);
    assert.equal(same(permsOf(e, 'group:g-art'), { see: true, upload: true, deletes: true }), true);
    assert.equal(saved.write_groups.length, 1);
});

test('全体登录用户是地板：给出改按组分配的入口，点一下收回成只浏览', async () => {
    const e = await environment();
    e.state.groups = [{ id: 'g-fin', name: '财务组' }];
    e.state.users = [];
    e.state.mountsDraft = [mountOf()];
    e.openMountEditor(-1);
    e.byId.get('md-name').value = '投放素材';
    e.byId.get('md-path').value = 'E:\\pub';

    // 全体登录用户勾上删除：这就是地板，所有登录用户都会拿到。
    const defDel = boxOf(e, 'default', 'deletes');
    defDel.checked = true;
    defDel.fire('change');
    assert.equal(e.byId.get('md-floar').classList.contains('hidden'), false, '第 1 步要点明这是地板');

    e.mountFooterPrimary();
    assert.equal(e.body.innerHTML.includes('差异被它盖住了'), true, '第 2 步再说一次为什么差异被抹平');
    const computed = e.computeMountGrants(e.readMountDraft());
    assert.equal(computed.floorWide, true);
    assert.equal(computed.mount.write_level, 'users');

    // 点「改按组分配」：全体登录用户收回成游客那一档，差异才留得住。
    e.mountFooterSecondary();
    e.body.elements.find((el) => el.getAttribute('data-drawer-act') === 'narrow-default').fire('click');
    assert.equal(same(permsOf(e, 'default'), { see: true, upload: false, deletes: false }), true);
    assert.equal(e.byId.get('md-floar').classList.contains('hidden'), true, '收回后地板提示消失');

    // 现在再把删除给财务组：只有财务组能删。
    await addSubject(e, 'group', 'g-fin');
    const finDel = boxOf(e, 'group:g-fin', 'deletes');
    finDel.checked = true;
    finDel.fire('change');

    const after = e.computeMountGrants(e.readMountDraft());
    assert.equal(after.floorWide, false);
    assert.equal(same(after.mount.write_groups, ['g-fin']), true);
    assert.equal(after.mount.write_level, 'granted');
});

// 取两个标记之间的一段原文：用来验「添加用户组 / 添加账号各在自己的块里」。
function segOf(html, openMark, stopMark) {
    const at = html.indexOf(openMark);
    if (at < 0) return '';
    const end = stopMark ? html.indexOf(stopMark, at) : -1;
    return end < 0 ? html.slice(at) : html.slice(at, end);
}

test('添加用户组 / 添加账号是段落右上的两颗按钮，点击开弹窗选人', async () => {
    const e = await environment();
    e.state.groups = [{ id: 'g-fin', name: '财务组' }];
    e.state.users = [{ id: 'u2', username: 'danqing', group_id: 'g-fin' }];
    e.state.mountsDraft = [mountOf()];
    e.openMountEditor(-1);

    let html = e.body.innerHTML;
    assert.equal(html.includes('md-utable'), true, '登录用户排成一张表');
    assert.equal(html.includes('data-subject-key="default"'), true, '全体登录用户是表里的第一行');
    // 段落里不再有任何下拉：添加只从段落右上的两颗按钮进。
    assert.equal(html.includes('md-add-select'), false, '抽屉里不再有下拉');
    assert.equal(html.includes('<select'), false, '整块第 1 步没有 select 元素');
    assert.equal(html.includes('data-drawer-act="add-group"'), true, '有「添加用户组」按钮');
    assert.equal(html.includes('data-drawer-act="add-user"'), true, '有「添加账号」按钮');
    // 两颗按钮在登录用户那一段的标题行里（在表格之前）。
    const headRow = segOf(html, 'md-sect-head-row', 'md-utable');
    assert.equal(headRow.includes('data-drawer-act="add-group"'), true, '按钮在段落头上');
    assert.equal(headRow.includes('data-drawer-act="add-user"'), true);

    // 点「添加用户组」：弹窗打开，里面只列用户组、不列账号。
    e.body.elements.find((el) => el.getAttribute('data-drawer-act') === 'add-group').fire('click');
    assert.equal(e.byId.get('modal-title').textContent, '添加用户组');
    assert.equal(e.byId.get('modal-overlay').classList.contains('hidden'), false, '弹窗已经打开');
    let items = e.modalItems();
    assert.equal(items.length, 1, '弹窗里只有那一个用户组');
    assert.equal(items[0].getAttribute('data-pick-id'), 'g-fin');
    assert.equal(items.some((el) => el.getAttribute('data-pick-kind') === 'user'), false, '组弹窗里没有账号');

    // 没点选就按「添加」：给提示、不加行。
    let btns = e.created.filter((b) => b.textContent === '添加');
    btns[btns.length - 1].fire('click');
    await flush();
    assert.equal(e.body.innerHTML.includes('data-subject-key="group:g-fin"'), false, '没选中的不落表');

    // 点选一条再按「添加」：落进表里，弹窗关掉。
    e.modalItems().find((el) => el.getAttribute('data-pick-id') === 'g-fin').fire('click');
    assert.equal(e.modalItems().find((el) => el.getAttribute('data-pick-id') === 'g-fin').classList.contains('on'), true, '选中的一条要标出来');
    btns = e.created.filter((b) => b.textContent === '添加');
    btns[btns.length - 1].fire('click');
    await flush();
    assert.equal(e.body.innerHTML.includes('data-subject-key="group:g-fin"'), true, '选中的落进表里');
    assert.equal(e.byId.get('modal-overlay').classList.contains('hidden'), true, '添加完弹窗要关掉');

    // 再点一次「添加用户组」：已经加的组不再出现在弹窗里。
    e.body.elements.find((el) => el.getAttribute('data-drawer-act') === 'add-group').fire('click');
    assert.equal(e.modalItems().length, 0, '已经加过的不再可选');

    // 账号弹窗只列账号。
    e.body.elements.find((el) => el.getAttribute('data-drawer-act') === 'add-user').fire('click');
    assert.equal(e.byId.get('modal-title').textContent, '添加账号');
    const userItems = e.modalItems();
    assert.equal(userItems.length, 1);
    assert.equal(userItems[0].getAttribute('data-pick-id'), 'u2');
    assert.equal(userItems[0].getAttribute('data-pick-kind'), 'user');

    // 加账号：表里多出一行，三个操作项各有自己的勾选框。
    await addSubject(e, 'user', 'u2');
    html = e.body.innerHTML;
    const row = segOf(html, 'data-subject-key="user:u2"', '</tr>');
    assert.equal(row.includes('md-subject-face is-user'), true, '账号徽章与组徽章分色');
    ['see', 'upload', 'deletes'].forEach((op) => {
        assert.equal(row.includes(`data-perm-scope="user:u2" data-perm-op="${op}"`), true, `行内有 ${op} 的勾选框`);
    });
});
