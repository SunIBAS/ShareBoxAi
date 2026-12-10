// Run with Node.js 20+: node --test scripts/test-web-signin.cjs
// Covers the visitor → sign-in entry that the anonymous shared directories page
// carries: the banner markup the browser shows, the route the visitor returns to
// after signing in, and the wiring that keeps the jump from reloading the page.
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

// The route the visitor returns to is kept in the session storage, which a
// private-mode browser may block outright, so the shim can also refuse writes.
function authContext(blockStorage = false) {
    const storage = new Map();
    const sessionStorage = {
        getItem: (key) => storage.get(key) || null,
        setItem: (key, value) => {
            if (blockStorage) throw new Error('storage blocked');
            storage.set(key, value);
        },
        removeItem: (key) => storage.delete(key),
    };
    const context = vm.createContext({ console, Error, String, Map, sessionStorage, localStorage: sessionStorage });
    let code = readWeb('js/auth.js');
    const index = code.lastIndexOf('    return {');
    code = code.slice(0, index) + code.slice(index).replace('    return {', '    return { __test: { takeReturnRoute },');
    vm.runInContext(code, context, { filename: 'auth.js' });
    return { context, storage };
}

test('a visitor route survives the sign-in screen and is consumed once', async () => {
    const { context, storage } = authContext();
    const auth = vm.runInContext('Auth', context);
    const take = vm.runInContext('Auth.__test.takeReturnRoute', context);
    auth.rememberReturnRoute('/shared-dirs/8fa1?path=x');
    assert.equal(storage.get('fd_post_login_route'), '/shared-dirs/8fa1?path=x', 'the route was stored');
    assert.equal(take(), '/shared-dirs/8fa1?path=x', 'the visitor comes back to the folder');
    assert.equal(storage.get('fd_post_login_route'), undefined, 'the route is used up');
    // Everyone else lands on the usual start page.
    assert.equal(take(), '/', 'a second sign-in goes to the root');
});

test('only same-origin in-app routes are remembered', async () => {
    const { context, storage } = authContext();
    const auth = vm.runInContext('Auth', context);
    const take = vm.runInContext('Auth.__test.takeReturnRoute', context);
    for (const bad of ['', 'https://evil.example/shared-dirs', '//evil.example', 'shared-dirs', '#/shared-dirs']) {
        auth.rememberReturnRoute(bad);
        assert.equal(storage.get('fd_post_login_route'), undefined, `rejected: ${bad || '(empty)'}`);
        assert.equal(take(), '/', `falls back to the root after: ${bad || '(empty)'}`);
    }
});

test('a browser that blocks storage still signs in normally', async () => {
    const { context } = authContext(true);
    const auth = vm.runInContext('Auth', context);
    const take = vm.runInContext('Auth.__test.takeReturnRoute', context);
    auth.rememberReturnRoute('/shared-dirs/8fa1');
    assert.equal(take(), '/', 'a blocked store falls back to the root instead of breaking the login');
});

test('the anonymous shared directories page carries the sign-in banner', async () => {
    const html = readWeb('index.html');
    contains(html, 'class="public-signin-banner"', 'banner wrapper');
    contains(html, 'id="public-signin-banner"', 'banner id');
    contains(html, 'id="public-signin-btn"', 'banner button');
    contains(html, 'role="status"', 'banner is announced');
    contains(html, 'data-i18n="Sign in"', 'button is translatable');
    // The banner sits inside the content area, above the file list.
    assert.equal(html.lastIndexOf('id="public-signin-banner"') < html.lastIndexOf('id="file-list-header"'), true, 'banner is above the file list');
});

test('the browser reveals the banner to visitors only', async () => {
    const css = readWeb('css/main.css');
    contains(css, '#app.anonymus .public-signin-banner', 'visible for visitors');
    contains(css, '.public-signin-banner { display: none; }', 'hidden by default');
    contains(css, '.public-signin-banner-btn', 'the button has its own style');
    contains(css, '.app.admin-mode .public-signin-banner', 'hidden in the admin panel');
});

test('the banner text has a Chinese translation', async () => {
    const locale = readWeb('locales/zh-CN.js');
    contains(locale, '"You are browsing the shared directories as a visitor."', 'banner text key');
});

test('the jump is wired without a full page reload', async () => {
    const app = readWeb('js/app.js');
    contains(app, "document.getElementById('public-signin-btn')?.addEventListener('click', enterSignInFromPublic)", 'banner button is bound');
    contains(app, "document.getElementById('nav-signin')?.addEventListener('click', enterSignInFromPublic)", 'sidebar entry is bound');
    contains(app, 'Auth.rememberReturnRoute?.(here)', 'the route is remembered before leaving');
    contains(app, 'showVisitorShell()', 'going back to a public route reveals the app again');
    const auth = readWeb('js/auth.js');
    contains(auth, 'const returnRoute = takeReturnRoute();', 'sign-in honours the remembered route');
});
