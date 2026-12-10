// Run with Node.js 20+: node --test scripts/test-web-promt.cjs
// Covers the two admin features that are hard to prove over HTTP: the promt the
// server snapshot is rendered into, and the apply-result panel. The end-to-end
// HTTP suites prove the server side; this file proves the text a user reads.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const web = path.resolve(__dirname, '../cmd/freedrive/web');

async function environment() {
    const storage = new Map([['fd_language', 'zh-CN']]);
    const fields = new Map();
    const context = vm.createContext({
        Intl, Date, AbortSignal, URLSearchParams, TextDecoder, console,
        localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
        navigator: { languages: ['zh-CN', 'en'] },
        document: {
            documentElement: {}, querySelectorAll: () => [], getElementById: key => fields.get(key),
            createElement: () => ({}), body: { appendChild: () => {} }, head: { appendChild: () => {} },
        },
        fetch: async () => ({ ok: true, json: async () => ({ language: 'zh-CN' }) }),
        window: { location: { origin: 'http://localhost' } },
    });
    function load(file, expose = '') {
        let code = fs.readFileSync(path.join(web, file), 'utf8');
        if (expose) {
            const index = code.lastIndexOf('    return {');
            code = code.slice(0, index) + code.slice(index).replace('    return {', `    return { __test: { ${expose} },`);
        }
        vm.runInContext(code, context, { filename: file });
    }
    load('locales/zh-CN.js'); load('js/i18n.js'); load('js/components.js');
    const i18n = vm.runInContext('I18n', context);
    await i18n.init();
    return { context, fields, load, i18n };
}

// The exact shape GET /api/v1/admin/config/snapshot returns — keys verified
// against a live server (the mount flag really is spelled `enabled`).
function snapshot() {
    return {
        capabilities: [
            { id: 'file.upload', label: '上传文件' },
            { id: 'folder.create', label: '新建文件夹' },
            { id: 'share.link', label: '创建分享链接' },
            { id: 'file.delete.permanent', label: '永久删除' },
            { id: 'mount.write', label: '共享目录写入' },
        ],
        groups: [
            { id: 'default-group', name: '默认用户组', description: '内置', permissions: ['上传文件', '新建文件夹'], user_count: 2 },
            { id: 'g-fin', name: '财务组', description: '只读财务资料', permissions: ['上传文件'], user_count: 1 },
        ],
        users: [
            { id: 'u1', email: 'admin@mail.com', username: 'admin', role: 'admin', group_id: 'default-group', group_name: '默认用户组', quota_gb: 10, suspended: false },
            { id: 'u2', email: 'audit@mail.com', username: 'audit', role: 'user', group_id: 'g-fin', group_name: '财务组', quota_gb: 20, suspended: true },
        ],
        invites: [{ id: 'i1', email: 'b@b.com', code: 'ABCD2345', group_id: '财务组', max_uses: 1, used_count: 0, quota_gb: 10 }],
        mounts: [
            { id: 'm1', name: '公共资料', path: 'D:\\资料', mode: 'ro', visibility: 'public', enabled: true, user_ids: [], write_groups: [], write_users: [], create_groups: [], create_users: [] },
            { id: 'm2', name: '团队共享', path: 'D:\\团队', mode: 'rw', visibility: 'restricted', enabled: true, user_ids: ['u2'], write_groups: ['g-fin'], write_users: [], create_groups: [], create_users: ['u1'] },
        ],
        port: 18086,
        language: 'zh-CN',
        config_path: 'E:\\app\\freedrive.json',
        settings: {
            general: { site_name: 'FreeDrive', language: 'zh-CN', default_quots_gb: 10, registration: 'invite' },
            storage: { trush_auto_empty: '30', versioning: true },
        },
        group_default_id: 'default-group',
        mode_read_only: 'ro',
        mode_read_write: 'rw',
        visibility_public: 'public',
        visibility_users: 'users',
        visibility_restricted: 'restricted',
    };
}

// Mirrors what collectPromtContext() builds: the mount rows as the server sends
// them, with `enabled` already read by the panel.
async function promtText() {
    const e = await environment();
    e.load('js/admin_panel.js', 'buildPromtText');
    const buildPromtText = vm.runInContext('AdminPanel.__test.buildPromtText', e.context);
    const snap = snapshot();
    return buildPromtText({
        snap: snap,
        listings: [
            { mount: snap.mounts[0], entries: [{ name: '年报.pdf', is_dir: false }, { name: '合同', is_dir: true }], total: 2 },
            { mount: snap.mounts[1], entries: [], total: 0 },
        ],
        at: '2026-12-06T02:00:00.000Z',
    });
}

function contains(text, fragment) {
    assert.equal(text.includes(fragment), true, `missing: ${fragment}`);
}

test('the generated promt carries the live platform state', async () => {
    const text = await promtText();
    for (const heading of ['生成一份可直接应用的 JSON 配置', '一、平台现状', '二、平台规则', '三、工作流程', '四、JSON 格式']) contains(text, heading);
    // every capabality shows both its id and its chinese label
    for (const fragment of ['file.upload', '上传文件', 'mount.write', '共享目录写入']) contains(text, fragment);
    // the groups appear with their member count, the accounts with their group
    for (const fragment of ['默认用户组', '财务组', '| 2 |', 'admin@mail.com', 'audit@mail.com', '已停用']) contains(text, fragment);
    // an enabled mount must not be labelled as stopped
    assert.doesNotMatch(text, /公共资料（已停用）/);
});

test('the promt tells the AI the hard rules the server enforces', async () => {
    const text = await promtText();
    for (const rule of ['permissions', '用户名在平台内唯一', 'restricted', '必须至少给一个用户', '名称不超过 80 字', '1-65535', '100 个', '500 个', '整块']) contains(text, rule);
});

test('the promt lists the shared files so the AI can reason about folder access', async () => {
    const text = await promtText();
    for (const fragment of ['公共资料', '年报.pdf', '合同/', '团队共享']) contains(text, fragment);
    // the two grant levels are spelled out the same way the shares table does
    contains(text, '可上传：不允许（只读目录）');
    contains(text, '可删除：指定账号 1 个');
});

test('the promt ends with an applyable JSON schema', async () => {
    const text = await promtText();
    contains(text, '```json');
    for (const key of ['"groups"', '"users"', '"invites"', '"mounts"', '"settings"']) contains(text, key);
    for (const field of ['permissions', 'group', 'quota_gb', 'write_groups', 'create_users']) contains(text, field);
});

test('the apply result panel shows errors instead of pretending success', async () => {
    const e = await environment();
    e.load('js/admin_panel.js', 'jsonApplyResultHtml');
    const render = vm.runInContext('AdminPanel.__test.jsonApplyResultHtml', e.context);
    const withErrors = render({ ok: false, dry_run: true, plan: ['建组 财务组'], applied: [], errors: ['mounts[0] "财务": 未设置路径'], warnings: [], generated: {}, restart_required: false });
    contains(withErrors, '未设置路径');
    contains(withErrors, '1 处问题');
    assert.doesNotMatch(withErrors, /已应用/);
});

test('a dry run never claims it applied anything, and a generated password is shown once', async () => {
    const e = await environment();
    e.load('js/admin_panel.js', 'jsonApplyResultHtml');
    const render = vm.runInContext('AdminPanel.__test.jsonApplyResultHtml', e.context);
    const dry = render({ ok: true, dry_run: true, plan: ['建组 财务组'], applied: ['已建组 财务组'], errors: [], warnings: [], generated: {}, restart_required: true });
    contains(dry, '预演通过');
    contains(dry, '重启');
    assert.doesNotMatch(dry, /已应用/);
    const applied = render({ ok: true, dry_run: false, plan: ['建号 a@b.com'], applied: [], errors: [], warnings: [], generated: { 'a@b.com': 'Xyz1234567' }, restart_required: false });
    contains(applied, '已应用');
    contains(applied, 'Xyz1234567');
});
