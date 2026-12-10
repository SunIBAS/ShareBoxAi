// Run with Node.js 20+: node --test scripts/test-web-search.cjs
// Covers the two promises the search box makes: "所有结果" really returns every
// hit (the drive text search is swept page by page instead of showing the
// server's first page), and Enter opens that same all-results view through its
// own /search route so a refresh or the back button keeps the results.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const web = path.resolve(__dirname, '../cmd/freedrive/web');

function readWeb(file) {
    return fs.readFileSync(path.join(web, file), 'utf8');
}

function contains(text, fragment, label) {
    assert.equal(text.includes(fragment), true, `${label || 'missing'}: ${fragment}`);
}

// A piece of filemanager.js, sliced between two markers so the test runs the
// real shipping code instead of a copy of it.
function sliceBetween(source, openMark, stopMark) {
    const at = source.indexOf(openMark);
    if (at < 0) throw new Error(`找不到片段起点: ${openMark}`);
    const end = source.indexOf(stopMark, at);
    if (end < 0) throw new Error(`找不到片段终点: ${stopMark}`);
    return source.slice(at, end);
}

// TypeScript spellings the shipping code uses; the browser gets them from the
// polyfill prelude, so the test has to supply the same shape.
const PRELUDE = `
if (typeof Array.isArray !== 'function') Array.isArray = function (v) { return v instanceof Array; };
if (typeof Promise.all !== 'function') {
    Promise.all = function (list) { return Promise.all_(list); };
    Promise.all_ = function (list) { return Promise.all(list.map((p) => Promise.resolve(p))); };
}
if (typeof Promise.allSettled !== 'function') {
    Promise.allSettled = function (list) {
        return Promise.all(list.map((p) => Promise.resolve(p).then(
            (value) => ({ status: 'fulfilled', value }),
            (reason) => ({ status: 'rejected', reason }),
        )));
    };
}
if (typeof Promise.resolve !== 'function') {
    Promise.resolve = function (value) { return new Promise((resolve) => resolve(value)); };
}
if (typeof Math.min !== 'function') Math.min = function (...a) { return a.reduce((m, x) => (x < m ? x : m)); };
if (typeof Math.max !== 'function') Math.max = function (...a) { return a.reduce((m, x) => (x > m ? x : m)); };
if (typeof Math.ceil !== 'function') Math.ceil = function (v) { const t = Math.trunc(v); return t === v ? t : t + (v > 0 ? 1 : 0); };
if (typeof Math.trunc !== 'function') Math.trunc = function (v) { return v < 0 ? -Math.min(-v) : Math.min(v); };
`;

// Runs just the two pagers against a fake API, so the assertions are about the
// paging arithmetic and the dedupe, not about the network.
async function pagerEnvironment(api) {
    const source = readWeb('js/filemanager.js');
    const code = PRELUDE
        + 'const SEARCH_PAGE_SIZE = 100;\n'
        + 'const SEARCH_MAX_PAGES = 100;\n'
        + 'const Pagers = (() => {\n'
        + sliceBetween(source, '    async function fetchAllDriveSearchFiles(query)', '    // A text search sweeps')
        + sliceBetween(source, '    async function fetchAllAdvancedSearchPages(params)', '    async function applyAdvancedSearch()')
        + '\n    return { fetchAllDriveSearchFiles, fetchAllAdvancedSearchPages };\n})();\n';

    const context = vm.createContext({ console, API: api, Set, Number });
    vm.runInContext(code, context, { filename: 'filemanager.search.js' });
    return vm.runInContext('Pagers', context);
}

function makeDrive(rows) {
    const calls = [];
    const api = {
        files: {
            list: async (params) => {
                calls.push(params);
                const page = Number(params.page || 1);
                const size = Number(params.page_size || 50);
                return { files: rows.slice((page - 1) * size, page * size), total: rows.length, page };
            },
        },
    };
    return { api, calls };
}

test('所有结果：文本搜索把每一页都读回来，而不只是第一页', async () => {
    const rows = [];
    for (let i = 1; i <= 250; i += 1) rows.push({ id: `f${i}`, name: `server-${i}.mjs` });
    const { api, calls } = makeDrive(rows);
    const pagers = await pagerEnvironment(api);

    const got = await pagers.fetchAllDriveSearchFiles('server');
    assert.equal(got.length, 250, '250 条命中一条不少');
    assert.equal(calls.length, 3, '按 100 一页取回三页');
    // 服务端把 page_size 夹在 1..100，取 300 会悄悄回落成 50，所以必须问 100。
    assert.equal(calls.every((c) => Number(c.page_size) === 100), true, '每页都要 100 条');
    assert.equal(calls.map((c) => String(c.page)).join(','), '1,2,3', '按顺序取第 1/2/3 页');
});

test('所有结果：只有一页时不发多余的请求', async () => {
    const rows = [{ id: 'f1', name: 'server.mjs' }];
    const { api, calls } = makeDrive(rows);
    const pagers = await pagerEnvironment(api);

    const got = await pagers.fetchAllDriveSearchFiles('server');
    assert.equal(got.length, 1);
    assert.equal(calls.length, 1, '一页就够时只发一次');
});

test('所有结果：翻页时同一条命中不会被列两交', async () => {
    // 一边写一边翻页会让某一页重复回同一条，视图里不能出现两份。
    const rows = [];
    for (let i = 1; i <= 120; i += 1) rows.push({ id: `f${i}`, name: `server-${i}.mjs` });
    const calls = [];
    const api = {
        files: {
            list: async (params) => {
                calls.push(params);
                return { files: rows.slice(0, 100), total: 120, page: Number(params.page || 1) };
            },
        },
    };
    const pagers = await pagerEnvironment(api);

    const got = await pagers.fetchAllDriveSearchFiles('server');
    assert.equal(got.length, 100, '重复的页不会把同一个 id 列两交');
    assert.equal(got.filter((f) => f.id === 'f1').length, 1);
});

test('高级搜索也把剩余页读完，文件与目录分开去重', async () => {
    const fileRows = [];
    const folderRows = [];
    for (let i = 1; i <= 220; i += 1) fileRows.push({ id: `f${i}`, name: `server-${i}.mjs` });
    for (let i = 1; i <= 30; i += 1) folderRows.push({ id: `d${i}`, name: `server-${i}` });

    const calls = [];
    const api = {
        search: {
            advanced: async (params) => {
                calls.push(params);
                const page = Number(params.page || 1);
                const size = Number(params.page_size || 50);
                const from = (page - 1) * size;
                // 服务端把文件与目录合并计数，所以每页装的是两者拼接后的一片。
                const all = [
                    ...fileRows.map((f) => ({ kind: 'file', row: f })),
                    ...folderRows.map((f) => ({ kind: 'folder', row: f })),
                ].slice(from, from + size);
                return {
                    files: all.filter((x) => x.kind === 'file').map((x) => x.row),
                    folders: all.filter((x) => x.kind === 'folder').map((x) => x.row),
                    total: fileRows.length + folderRows.length,
                    page,
                };
            },
        },
    };
    const pagers = await pagerEnvironment(api);

    const got = await pagers.fetchAllAdvancedSearchPages({ page_size: '100' });
    assert.equal(got.files.length, 220, '文件一条不少');
    assert.equal(got.folders.length, 30, '目录一条不少');
    assert.equal(calls.length > 1, true, '不止读了第一页');
    assert.equal(calls.every((c) => Number(c.page_size) === 100), true);
    assert.equal(calls[0].page, undefined, '第一页沿用调用方的参数');
    assert.equal(calls[1].page, '2', '后续页显式带上页码');
});

test('回车走 /search 路由：结果页能刷新、能后退', async () => {
    const fm = readWeb('js/filemanager.js');
    contains(fm, 'App.navigate(`/search?q=${encodeURIComponent(q)}`', '回车进入 /search 路由');
    contains(fm, "replace: window.location.pathname === '/search',", '结果页上再搜不堆历史');
    contains(fm, 'loadSearch: quickSearch,', '路由处理能调到同一套取数逻辑');
    contains(fm, "if (route === '/search') {", '刷新时按路由恢复结果');

    const app = readWeb('js/app.js');
    contains(app, 'if (route === \'/search\') {', 'app 认得 /search');
    contains(app, 'FileManager.loadSearch(decodeURIComponent(q));', '按查询重跑搜索');
    // The interceptor's pattern is written with an escapped slash, so the
    // assertion looks for the shipped spelling rather than the prettier one.
    contains(app, '|security|open|search)(?:\\/|$)', '站内链接拦截也认 /search');
});

test('所有结果：拿不到的页不会把整次搜索变成报错', async () => {
    const { api } = makeDrive([]);
    api.files.list = async (params) => {
        if (Number(params.page || 1) > 1) throw new Error('网络断了');
        return { files: [{ id: 'f1', name: 'server.mjs' }], total: 300, page: 1 };
    };
    const pagers = await pagerEnvironment(api);

    const got = await pagers.fetchAllDriveSearchFiles('server');
    assert.equal(got.length, 1, '取回的那页照常显示');
});

test('空结果说的是没匹配到，不是「用新建或上传添加文件」', async () => {
    const fm = readWeb('js/filemanager.js');
    contains(fm, 'currentPage === \'search\'', '按页面区分空态文案');
    contains(fm, '"Nothing matched your search."', '搜索空态用搜索的说法');
    const locale = readWeb('locales/zh-CN.js');
    contains(locale, '"Nothing matched your search."', '中文文案也补上了');
});

// A search hit sits away from its own folder, so a click has to derive the
// folder that holds it. The real path builders are sliced out of the shipping
// file so the assertions are about where a click really lands.
function folderJumpEnvironment() {
    const source = readWeb('js/filemanager.js');
    const code = `
const Tape = (() => {
let currentPage = 'search';
let mountFromPublicPage = false;
let searchDebounce = null;
function encodeURIComponent(value) { return String(value).split('/').join('%2F'); }
function decodeURIComponent(value) { return String(value).split('%2F').join('/'); }
// The shipping code reads the marker with the same helper the app uses, so the
// stub has to answer \`get('hl')\` the way the real query parser does.
function URLSearchParams(input) {
    const pairs = String(input || '').replace(/^[?#]/, '').split('&');
    const map = {};
    pairs.forEach((pair) => {
        if (!pair) return;
        const at = pair.indexOf('=');
        const key = at < 0 ? pair : pair.slice(0, at);
        const val = at < 0 ? '' : pair.slice(at + 1);
        map[key] = val;
    });
    this.get = (key) => (key in map ? map[key] : '');
}
const jumped = [];
const App = { navigate: (target) => { jumped.push(target); } };
function hideSearchDropdown() { jumped.push('hidden'); }
function clearTimeout(timer) {}
const state = { pathname: '/files/abc', search: '', rows: [] };
const scrolled = [];
const flashed = [];
function makeRow(id) {
    const classes = new Set();
    return {
        dataset: { id, itemId: undefined },
        classList: {
            add: (name) => { if (!classes.has(name)) { classes.add(name); flashed.push(name); } },
            contains: (name) => classes.has(name),
        },
        scrollIntoView: (opts) => { scrolled.push(opts); },
    };
}
const window = { get location() { return { pathname: state.pathname, search: state.search }; } };
const document = { querySelectorAll: () => state.rows };
function setRoute(pathname, search) { state.pathname = pathname; state.search = search; }
function setRows(rows) { state.rows = rows; }
` + sliceBetween(source, '    function folderNavPath(folderId)', '    function mimeOfName(name)')
        + `
return { folderPathOfSearchItem, highligtQueryFor, revealingFolderPath, openSearchItemFolder,
    revealHighligtedItem, jumped, scrolled, flashed, makeRow, setRoute, setRows,
    decodeURIComponent };
})();
`;
    const context = vm.createContext({ console });
    vm.runInContext(code, context, { filename: 'filemanager.folder.js' });
    return vm.runInContext('Tape', context);
}

test('点搜索结果跳到它所在的文件夹，而不是打开文件本身', async () => {
    const jumps = folderJumpEnvironment();
    const drive = (item) => jumps.folderPathOfSearchItem(item);

    // 我的云盘：文件命中靠 folder_id 回到父目录，目录命中直接进该目录。
    assert.equal(drive({ mime_type: 'text/plain', folder_id: 'abc' }), '/files/abc', '文件命中回到父目录');
    assert.equal(drive({ mime_type: 'folder', id: 'f1' }), '/files/f1', '目录命中进该目录');
    assert.equal(drive({ mime_type: 'text/plain', folder_id: null }), '/files', '根目录的文件回到我的云盘');
    assert.equal(drive(null), '/files', '没有命中时退回我的云盘');

    // 共享目录：命中没有 folder_id，父目录从 mount_path 的目录部分得来。
    assert.equal(
        drive({ is_mount_entry: true, mount_id: 'M1', mount_path: 'a/b/c.txt', mime_type: 'text/plain' }),
        '/mounts/M1?path=a%2Fb',
        '共享目录里的文件回到上一层'
    );
    assert.equal(
        drive({ is_mount_entry: true, mount_id: 'M1', mount_path: 'a/b', mime_type: 'folder' }),
        '/mounts/M1?path=a%2Fb',
        '共享目录里的目录进该目录'
    );
    assert.equal(
        drive({ is_mount_entry: true, mount_id: 'M1', mount_path: 'c.txt', mime_type: 'text/plain' }),
        '/mounts/M1',
        '共享目录根下的文件回到挂载点'
    );

    // 真正点击时先收起下拉，再跳转，且不会残留定时器把下拉又弹回来。
    jumps.jumped.length = 0;
    jumps.openSearchItemFolder({ mime_type: 'text/plain', folder_id: 'abc' });
    assert.equal(jumps.jumped.join('|'), 'hidden|/files/abc', '先收下拉再跳转');

    // 一条带 id 的文件命中还会把「就是这一条」写进 url.query，
    // 这样把链接发给别人，对方打开看到的也是同一个高亮。
    assert.equal(jumps.highligtQueryFor({ id: 'f1', mime_type: 'text/plain' }), 'hl=f1', '文件命中带上 hl 标记');
    assert.equal(jumps.highligtQueryFor({ id: 'd1', mime_type: 'folder' }), '', '目录命中自己就是终点，不需要标记');
    assert.equal(jumps.highligtQueryFor({}), '', '没有 id 就没有标记');
    assert.equal(
        jumps.revealingFolderPath({ id: 'f1', mime_type: 'text/plain', folder_id: 'abc' }),
        '/files/abc?hl=f1',
        '我的云盘里的命中把标记接在查询串上'
    );
    // 共享目录的命中本来就把 path 放在查询串里，标记只能用 & 接上去，
    // 否则 path 会被一个新的问号顶掉。这里不猜转义细节，只验「接得对、回得来」。
    const mountLink = jumps.revealingFolderPath({
        id: 'mount:M1:a/b/c.txt', is_mount_entry: true, mount_id: 'M1', mount_path: 'a/b/c.txt', mime_type: 'text/plain',
    });
    assert.equal(mountLink.startsWith('/mounts/M1?path=a%2Fb&hl='), true, '共享目录的命中用 & 接着 path，而不是再生一个问号');
    assert.equal(mountLink.split('?').length, 2, '整条链接只带一个问号');
    assert.equal(
        decodeURIComponent(mountLink.slice(mountLink.indexOf('&hl=') + 4)),
        'mount:M1:a/b/c.txt',
        '标记里放的是那一条的 id，并且能原样解回来'
    );

    jumps.jumped.length = 0;
    jumps.openSearchItemFolder({ id: 'f1', mime_type: 'text/plain', folder_id: 'abc' });
    assert.equal(jumps.jumped.join('|'), 'hidden|/files/abc?hl=f1', '跳转时把标记一起带走');
});

test('带 ?hl= 的链接落地后会把那一条滚动到眼前并闪烁', async () => {
    const jumps = folderJumpEnvironment();

    // 没有标记时什么也不做，普通浏览不会被莫名高亮。
    jumps.setRoute('/files/abc', '');
    jumps.setRows([jumps.makeRow('f1')]);
    jumps.revealHighligtedItem();
    assert.equal(jumps.flashed.length, 0, '没带标记就不高亮');

    // 带了标记但当前页面上没有这一条（还没翻到），也不能报错。
    jumps.setRoute('/files/abc', '?hl=zzz');
    jumps.setRows([jumps.makeRow('f1')]);
    jumps.revealHighligtedItem();
    assert.equal(jumps.flashed.length, 0, '找不到那一条就安静收场');

    // 正常情况：滚到眼前 + 打上高亮类名。
    jumps.setRoute('/files/abc', '?hl=f1');
    jumps.setRows([jumps.makeRow('f9'), jumps.makeRow('f1')]);
    jumps.revealHighligtedItem();
    assert.equal(jumps.flashed.join('|'), 'is-jump-target', '高亮的正是被标记的那一条');
    assert.equal(jumps.scrolled.length, 1, '只滚动一次');
    assert.equal(jumps.scrolled[0].block, 'center', '滚到视口中间');

    // 同一条链接再次进来（翻页、切筛选都会再进 renderItems）不再重复闪。
    jumps.revealHighligtedItem();
    assert.equal(jumps.flashed.length, 1, '同一链接只闪一次');
});

test('下拉结果只做跳转，结果页另有打开所在文件夹的入口', async () => {
    const fm = readWeb('js/filemanager.js');
    const rowHandler = sliceBetween(fm, '        dropdown.querySelectorAll(\'.gd-sr-row\')', '        dropdown.querySelector(\'.gd-sr-all\')');
    contains(rowHandler, 'openSearchItemFolder(f);', '下拉里的结果跳文件夹');
    assert.equal(rowHandler.includes('openFile('), false, '下拉里的结果不再打开文件');

    contains(fm, 'case \'open_folder\'', '右键菜单也认打开所在文件夹');
    contains(fm, 'setSortColLabel(\'.col-size\', I18n.t("Location"))', '结果页把大小列换成位置列');
    // 位置链带 ?hl= 标记，因此这里认 revealingFolderPath 而不是裸的路径函数。
    assert.equal(
        sliceBetween(fm, '        const locationCellHtml = ', '        row.innerHTML = ').includes('revealingFolderPath(item)'),
        true,
        '位置链本身就能跳到所在文件夹'
    );
    assert.equal(
        sliceBetween(fm, '        const cardSubHtml = ', '        card.innerHTML = ').includes('revealingFolderPath(item)'),
        true,
        '卡片视图的位置链也能跳'
    );
    assert.equal(
        sliceBetween(fm, '            case \'open_folder\':', '            case \'share\':').includes('revealingFolderPath(data)'),
        true,
        '右键「打开所在文件夹」走同一条带标记的路径'
    );

    const html = readWeb('index.html');
    contains(html, 'data-action="open_folder"', '右键菜单项写在页面里');

    // 结果页复制链接时给的必须是「带 ?hl= 的文件夹地址」，收到链接的人才会
    // 落到同一个文件夹并看到同一条在闪，而不是被送到文件查看器里。
    const linkCase = sliceBetween(fm, "            case 'get_link':", "            case 'request_approval':");
    contains(linkCase, "currentPage === 'search'", '结果页单独一套复制链接');
    contains(linkCase, 'revealingFolderPath(data)', '结果页复制的是带标记的文件夹地址');
    contains(linkCase, 'buildShareLink(data.id)', '其他页面仍旧复制文件链接');
    // 高级搜索已经从页面上撤掉，只留下取值用的 hidden 控件。
    contains(html, '<div class="hidden" id="search-filter-panel"', '筛选控件留在隐藏容器里');
    assert.equal(html.includes('adv-search-title'), false, '高级搜索面板从页面上消失');
    assert.equal(html.includes('id="search-options"'), false, '筛选入口按钮也一并撤掉');

    const locale = readWeb('locales/zh-CN.js');
    contains(locale, '"Open containing folder"', '右键菜单项有中文');
    contains(locale, '"Click a result to open its folder"', '下拉提示有中文');
});

