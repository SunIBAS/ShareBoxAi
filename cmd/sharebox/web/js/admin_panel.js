const AdminPanel = (() => {
    const UI_PREFS_KEY = 'fd_admin_ui_prefs_v1';
    const ALLOWED_TYPES_VERSION = 2;

    const DEFAULT_SETTINGS = {
        general: {
            site_name: 'ShareBox',
            site_url: window.location.origin,
            language: 'zh-CN',
            default_quota_gb: 10,
            registration: 'invite',
            max_upload_mb: 512,
            allowed_types_unlimited: true,
            allowed_types: [
                // Obrazy
                'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'tiff', 'tif', 'ico', 'heic', 'heif', 'avif', 'raw',
                // Dokumenty
                'pdf', 'doc', 'docx', 'odt', 'rtf', 'txt', 'md', 'tex', 'epub', 'mobi', 'pages',
                // Arkusze
                'xls', 'xlsx', 'ods', 'csv', 'tsv', 'numbers',
                // Prezentacje
                'ppt', 'pptx', 'odp', 'key',
                // Archiwa
                'zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'tgz', 'iso',
                // Audio
                'mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'wma', 'opus', 'aiff',
                // Wideo
                'mp4', 'mkv', 'mov', 'avi', 'wmv', 'flv', 'webm', 'm4v', 'mpg', 'mpeg', '3gp',
                // Kod / dane
                'html', 'css', 'js', 'ts', 'jsx', 'tsx', 'json', 'xml', 'yaml', 'yml',
                'py', 'java', 'c', 'cpp', 'h', 'cs', 'go', 'rb', 'php', 'sh', 'sql', 'rs', 'swift', 'kt',
                // Design
                'psd', 'ai', 'eps', 'xd', 'fig', 'sketch',
                // Fonty
                'ttf', 'otf', 'woff', 'woff2',
                // Instalatory / binaria
                'apk', 'exe', 'dmg', 'deb', 'rpm', 'msi', 'bin',
            ],
        },
        email: {
            smtp_server: '',
            smtp_port: 587,
            smtp_user: '',
            smtp_pass: '',
            from_address: '',
            from_name: 'ShareBox',
            tls: true,
        },
        storage: {
            data_directory: '/var/lib/sharebox/data',
            total_capacity_gb: 444.6,
            trash_auto_empty: '30',
            versioning: true,
            keep_versions: 20,
        },
        backup: {
            auto_backup: true,
            schedule: 'daily',
            time: '03:00',
            location: '/var/lib/sharebox/backups',
            history: [],
        },
        appearance: {
            theme: 'light',
            accent: '#7C5CFC',
            login_title: 'Sign in',
            login_subtitle: 'to continue to ShareBox',
        },
        security: {
            require_2fa: false,
            last_key_rotation: new Date(Date.now() - 1000 * 60 * 60 * 24 * 12).toISOString(),
            allowlist: [],
            blocklist: [],
        },
    };

    const state = {
        section: 'dashboard',
        stats: {},
        users: [],
        files: [],
        activities: [],
        disk: {},
        userMeta: {},
        userSelection: new Set(),
        usersSearch: '',
        usersFilter: 'all',
        usersPage: 1,
        usersPerPage: 25,
        usersMenuOpen: '',
        drawerUserId: '',
        drawerBreakdown: null,
        storageBreakdown: null,
        storageUserPage: 1,
        storageUserPerPage: 25,
        activityFilters: {
            users: [],
            action: 'all',
            from: '',
            to: '',
        },
        activityPage: 1,
        activityPerPage: 25,
        expandedActivity: new Set(),
        activityLive: false,
        liveTimer: null,
        listTab: 'allowlist',
        settingsTab: 'general',
        settings: clone(DEFAULT_SETTINGS),
        settingsDraft: clone(DEFAULT_SETTINGS),
        settingsDirty: false,
        settingsErrors: {},
        settingsSavedUntil: 0,
        groups: [],
        groupDraft: [],
        groupsDirty: false,
        systemConfig: null,
        mountsDraft: [],
        systemDirty: false,
        invites: [],
        backups: [],
        initialized: false,
        loading: false,
    };

    function clone(value) {
        return JSON.parse(JSON.stringify(value));
    }

    function esc(value) {
        return Components.escapeHtml(value || '');
    }

    // English keeps the original codes; other UI languages name every option in that language.
    const LANGUAGE_OPTION_NAMES = { en: 'English', 'zh-CN': 'Simplified Chinese', az: 'Azerbaijani', tr: 'Turkish', de: 'German' };
    function languageOptionLabel(code) {
        if (I18n.language === 'en') return I18n.languages[code] || code.toUpperCase();
        return code === 'zh-CN' ? I18n.languages[code] : I18n.t(LANGUAGE_OPTION_NAMES[code] || code);
    }

    function formatPurgeTrashResult(res, prefix = I18n.t("Purged")) {
        const files = res?.removed_files || 0;
        const folders = res?.removed_folders || 0;
        return I18n.t("{0} {1} file(s) and {2} folder(s)", { 0: prefix, 1: files, 2: folders });
    }

    function initials(name) {
        return Components.initials(name || 'U');
    }

    function nowISO() {
        return new Date().toISOString();
    }

    function asNumber(value, fallback = 0) {
        const n = Number(value);
        return Number.isFinite(n) ? n : fallback;
    }

    const QUOTA_OPTIONS_GB = [15, 256, 512, 1024, 2048, 5120];

    function quotaLabel(gb) {
        return gb >= 1024 ? `${gb / 1024} TB` : `${gb} GB`;
    }

    function quotaOptionsHtml(currentGb) {
        const sel = QUOTA_OPTIONS_GB.includes(Number(currentGb)) ? Number(currentGb) : 15;
        return QUOTA_OPTIONS_GB
            .map((gb) => `<option value="${gb}" ${gb === sel ? 'selected' : ''}>${quotaLabel(gb)}</option>`)
            .join('');
    }

    const MAX_UPLOAD_OPTIONS_MB = [
        { mb: 512 * 1024, label: '512 GB' },
        { mb: 1024 * 1024, label: '1 TB' },
        { mb: 4 * 1024 * 1024, label: '4 TB' },
        { mb: 7 * 1024 * 1024, label: '7 TB' },
        { mb: 10 * 1024 * 1024, label: '10 TB' },
    ];

    function maxUploadOptionsHtml(currentMb) {
        const values = MAX_UPLOAD_OPTIONS_MB.map((o) => o.mb);
        const sel = values.includes(Number(currentMb)) ? Number(currentMb) : values[0];
        return MAX_UPLOAD_OPTIONS_MB
            .map((o) => `<option value="${o.mb}" ${o.mb === sel ? 'selected' : ''}>${o.label}</option>`)
            .join('');
    }

    function promptQuota(title, currentGb) {
        return new Promise((resolve) => {
            Components.showModal(
                title,
                `<div class="gd-input-group"><label>${I18n.t("Storage quota")}</label><select id="quota-select" class="gd-input">${quotaOptionsHtml(currentGb)}</select></div>`,
                [
                    { text: I18n.t("Cancel"), action: () => resolve(null) },
                    { text: I18n.t('OK'), class: 'btn-primary', action: () => resolve(asNumber(document.getElementById('quota-select')?.value, null)) },
                ]
            );
        });
    }

    function getCurrentUser() {
        return API.getUser() || { id: '', username: I18n.t("Admin"), email: '', role: 'user' };
    }

    function roleLabel(role) {
        const r = String(role || 'user').toLowerCase();
        if (r === 'admin') return I18n.t("Admin");
        if (r === 'guest') return I18n.t("Guest");
        return I18n.t("User");
    }

    function roleClass(role) {
        const r = String(role || 'user').toLowerCase();
        if (r === 'admin') return 'role-admin';
        if (r === 'guest') return 'role-guest';
        return 'role-user';
    }

    function statusClass(status) {
        const s = String(status || 'active').toLowerCase();
        if (s === 'suspended') return 'status-suspended';
        if (s === 'invited') return 'status-invited';
        return 'status-active';
    }

    function formatPct(value, total) {
        const t = asNumber(total, 0);
        if (!t) return '0%';
        return `${Math.max(0, Math.min(100, (value / t) * 100)).toFixed(1)}%`;
    }

    function clampPage(total, page, perPage) {
        const pages = Math.max(1, Math.ceil(total / perPage));
        return Math.min(pages, Math.max(1, page));
    }

    function paginate(items, page, perPage) {
        const total = items.length;
        const safePage = clampPage(total, page, perPage);
        const start = (safePage - 1) * perPage;
        const end = Math.min(total, start + perPage);
        return {
            rows: items.slice(start, end),
            total,
            page: safePage,
            perPage,
            start,
            end,
            pages: Math.max(1, Math.ceil(total / perPage)),
        };
    }

    function renderPaginator(prefix, meta) {
        const pageButtons = [];
        const pages = meta.pages;
        const current = meta.page;
        const addPage = (n) => pageButtons.push(`<button class="admin-page-btn ${n === current ? 'active' : ''}" data-admin-action="${prefix}-goto-page" data-page="${n}">${n}</button>`);
        if (pages <= 7) {
            for (let i = 1; i <= pages; i += 1) addPage(i);
        } else {
            addPage(1);
            if (current > 3) pageButtons.push('<span class="admin-page-ellipsis">...</span>');
            for (let i = Math.max(2, current - 1); i <= Math.min(pages - 1, current + 1); i += 1) addPage(i);
            if (current < pages - 2) pageButtons.push('<span class="admin-page-ellipsis">...</span>');
            addPage(pages);
        }

        return `
            <div class="admin-table-pager">
                <div class="admin-table-count">${I18n.t("Showing {0}–{1} of {2} results", { 0: meta.total ? meta.start + 1 : 0, 1: meta.end, 2: meta.total })}</div>
                <div class="admin-table-controls">
                    <button class="admin-page-nav" data-admin-action="${prefix}-prev" ${meta.page <= 1 ? 'disabled' : ''}>‹</button>
                    ${pageButtons.join('')}
                    <button class="admin-page-nav" data-admin-action="${prefix}-next" ${meta.page >= meta.pages ? 'disabled' : ''}>›</button>
                    <select data-admin-action="${prefix}-per-page">
                        ${[25, 50, 100].map((n) => `<option value="${n}" ${meta.perPage === n ? 'selected' : ''}>${I18n.t("{2} / page", { 2: n })}</option>`).join('')}
                    </select>
                </div>
            </div>
        `;
    }

    function saveLocalUiState() {
        const prefs = {
            activityFilters: state.activityFilters,
            usersFilter: state.usersFilter,
            usersPerPage: state.usersPerPage,
            activityPerPage: state.activityPerPage,
        };
        localStorage.setItem(UI_PREFS_KEY, JSON.stringify(prefs));
    }

    function loadLocalUiState() {
        try {
            const raw = JSON.parse(localStorage.getItem(UI_PREFS_KEY) || '{}');
            if (raw.activityFilters && typeof raw.activityFilters === 'object') {
                state.activityFilters = { ...state.activityFilters, ...raw.activityFilters };
                const allowed = new Set(['all', 'login', 'failed_login']);
                if (!allowed.has(String(state.activityFilters.action || ''))) {
                    state.activityFilters.action = 'all';
                }
            }
            if (raw.usersFilter) state.usersFilter = raw.usersFilter;
            if (raw.usersPerPage) state.usersPerPage = asNumber(raw.usersPerPage, state.usersPerPage);
            if (raw.activityPerPage) state.activityPerPage = asNumber(raw.activityPerPage, state.activityPerPage);
        } catch {
            // ignore corrupt UI prefs
        }
    }

    async function fetchServerSettings() {
        const res = await fetch('/api/v1/admin/settings', {
            headers: { Authorization: `Bearer ${localStorage.getItem('fd_access_token') || ''}` },
        });
        if (!res.ok) return null;
        const data = await res.json().catch(() => null);
        if (!data || typeof data !== 'object' || Object.keys(data).length === 0) return null;
        return data;
    }

    function applyServerSettings(data) {
        state.settings = deepMerge(clone(DEFAULT_SETTINGS), data);
        state.settingsDraft = clone(state.settings);
        state.settingsDirty = false;
    }

    async function saveSettingsToServer(settings = state.settings) {
        const res = await fetch('/api/v1/admin/settings', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${localStorage.getItem('fd_access_token') || ''}`,
            },
            body: JSON.stringify(settings),
        });
        if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error(data.error || I18n.t("Settings save failed ({0})", { 0: res.status }));
        }
    }

    async function persistSettingsNow({ silent = false } = {}) {
        state.settings = clone(state.settingsDraft);
        state.settingsDirty = false;
        await saveSettingsToServer(state.settings);
        state.settingsSavedUntil = Date.now() + 3000;
        if (!silent) {
            Components.toast(I18n.t("Settings saved"), 'success', { duration: 3000 });
        }
    }

    function migrateAllowedTypes() {
        if (!state.settings.general) state.settings.general = {};
        const gen = state.settings.general;
        if (gen.allowed_types_version === ALLOWED_TYPES_VERSION) return false;
        gen.allowed_types = clone(DEFAULT_SETTINGS.general.allowed_types);
        gen.allowed_types_unlimited = true;
        gen.allowed_types_version = ALLOWED_TYPES_VERSION;
        state.settingsDraft = clone(state.settings);
        return true;
    }

    async function loadServerSettings() {
        const data = await fetchServerSettings().catch(() => null);
        if (data) {
            applyServerSettings(data);
        } else {
            state.settings = clone(DEFAULT_SETTINGS);
            state.settingsDraft = clone(DEFAULT_SETTINGS);
            state.settingsDirty = false;
        }
        if (migrateAllowedTypes()) {
            state.settingsDraft = clone(state.settings);
            await saveSettingsToServer(state.settings);
        }
    }

    function deepMerge(target, source) {
        const out = { ...target };
        Object.keys(source || {}).forEach((k) => {
            if (source[k] && typeof source[k] === 'object' && !Array.isArray(source[k])) {
                out[k] = deepMerge(target[k] || {}, source[k]);
            } else {
                out[k] = source[k];
            }
        });
        return out;
    }

    // User groups: a group owns a permission set, every member inherits all of
    // it, and an administrator can add permissions to a single user on top.
    const CAPABILITIES = ['file.upload', 'folder.create', 'share.link', 'file.delete.permanent', 'mount.write'];
    const CAPABILITY_LABELS = {
        'file.upload': '上传文件',
        'folder.create': '新建文件夹',
        'share.link': '创建分享链接',
        'file.delete.permanent': '永久删除',
        'mount.write': '共享目录写入',
    };

    function normalizeSection(section) {
        const s = String(section || 'dashboard').toLowerCase();
        if (['dashboard', 'users', 'groups', 'storage', 'activity', 'security', 'shares', 'settings'].includes(s)) return s;
        return 'dashboard';
    }

    function renderNoData(message = I18n.t("No data available")) {
        return `<div class="admin-no-data"><span class="admin-no-data-icon">ℹ</span><span>${esc(message)}</span></div>`;
    }

    function renderSkeletonRows(columns = 5, rows = 5) {
        return Array.from({ length: rows }).map(() => `
            <tr class="admin-skeleton-row">
                ${Array.from({ length: columns }).map(() => '<td><span class="admin-skeleton-line"></span></td>').join('')}
            </tr>
        `).join('');
    }

    function actionBadgeClass(action) {
        const a = String(action || '').toLowerCase().replace(/\s+/g, '_');
        if (a === 'upload' || a === 'uploaded') return 'action-upload';
        if (a === 'delete' || a === 'deleted') return 'action-delete';
        if (a === 'share' || a === 'shared') return 'action-share';
        if (a === 'download' || a === 'downloaded') return 'action-downloaded';
        if (a === 'login') return 'action-login';
        if (a === 'failed_login' || a === 'failed login') return 'action-failed-login';
        if (a === 'rename' || a === 'renamed' || a === 'move' || a === 'moved') return 'action-share';
        return 'action-login';
    }

    function renderSectionSkeleton(section) {
        if (section === 'storage' || section === 'users' || section === 'security' || section === 'activity') {
            return `
                <section class="admin-card table-card">
                    <div class="admin-table-wrap">
                        <table class="admin-table">
                            <tbody>${renderSkeletonRows(7, 6)}</tbody>
                        </table>
                    </div>
                </section>
            `;
        }
        return `
            <section class="admin-card">
                <div class="admin-skeleton-block"></div>
                <div class="admin-skeleton-block"></div>
                <div class="admin-skeleton-block"></div>
            </section>
        `;
    }

    function ensureUserMeta() {
        state.users.forEach((u) => {
            const userFiles = state.files.filter((f) => String(f.owner_id || f.user_id || '') === String(u.id));
            if (!state.userMeta[u.id]) {
                state.userMeta[u.id] = {
                    status: u.suspended ? 'suspended' : 'active',
                    last_active: u.last_login_at || u.updated_at || u.created_at || nowISO(),
                    twofa: Boolean(u.email_2fa_enabled) || Boolean(u.totp_enabled),
                    files_count: userFiles.length,
                    bandwidth_month: asNumber(state.userMeta[u.id]?.bandwidth_month, 0),
                };
            } else {
                state.userMeta[u.id].last_active = state.userMeta[u.id].last_active || u.last_login_at || u.updated_at || u.created_at || nowISO();
                state.userMeta[u.id].files_count = userFiles.length;
                state.userMeta[u.id].bandwidth_month = asNumber(state.userMeta[u.id].bandwidth_month, 0);
                state.userMeta[u.id].twofa = Boolean(u.email_2fa_enabled) || Boolean(u.totp_enabled);
            }
        });
    }

    async function hydrateData() {
        const [statsRes, usersRes, diskRes, activityRes, filesRes, invitesRes, backupsRes, breakdownRes, groupsRes] = await Promise.all([
            API.admin.stats().catch(() => ({})),
            API.admin.users().catch(() => ({ users: [] })),
            API.diskStats().catch(() => ({})),
            API.admin.activity(1, 300).catch(() => ({ activities: [] })),
            API.files.list({ page_size: '800' }).catch(() => ({ files: [] })),
            API.admin.invites().catch(() => ({ invites: [] })),
            API.admin.listBackups().catch(() => ({ backups: [] })),
            API.admin.storageBreakdown().catch(() => ({ breakdown: null })),
            API.admin.groups().catch(() => ({ groups: [] })),
        ]);

        state.stats = statsRes.stats || statsRes || {};
        state.users = Array.isArray(usersRes.users) ? usersRes.users : [];
        state.disk = diskRes || {};
        state.activities = Array.isArray(activityRes.activities) ? activityRes.activities : [];
        state.files = Array.isArray(filesRes.files) ? filesRes.files : [];
        state.invites = (Array.isArray(invitesRes.invites) ? invitesRes.invites : []).map(mapInviteRecord);
        state.backups = Array.isArray(backupsRes.backups) ? backupsRes.backups : [];
        state.storageBreakdown = breakdownRes?.breakdown || null;
        state.groups = Array.isArray(groupsRes.groups) ? groupsRes.groups : [];
        groupDraftFromServer();

        ensureUserMeta();
        saveLocalUiState();
    }

    function groupNameOf(groupId) {
        const id = String(groupId || '').trim();
        if (!id) return I18n.t("Default user group");
        const found = (state.groups || []).find((g) => g.id === id);
        return found?.name || id;
    }

    function mapInviteRecord(inv) {
        const maxUses = Number(inv?.max_uses || 1);
        const used = Number(inv?.used_count || 0);
        const quotaBytes = Number(inv?.quota_bytes || 0);
        return {
            id: inv?.id || '',
            email: inv?.email || '',
            role: inv?.role || 'user',
            group_id: inv?.group_id || '',
            quota: Math.max(1, Math.round(quotaBytes / 1073741824) || 10),
            message: '',
            code: inv?.code || '',
            status: maxUses > 0 && used >= maxUses ? 'used' : 'pending',
            created_at: inv?.created_at || nowISO(),
        };
    }


    const AdminFileIcons = {
        folder: '<svg viewBox="0 0 24 24" width="20" height="20" fill="#5f6368"><path d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>',
        image: '<svg viewBox="0 0 24 24" width="20" height="20" fill="#34a853"><path d="M21 19V5c0-1.1-.9-2-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2zM8.5 11.5A1.5 1.5 0 1 1 8.5 8a1.5 1.5 0 0 1 0 3.5zM5 18l3.5-4.5 2.5 3 3.5-4.5 4.5 6H5z"/></svg>',
        video: '<svg viewBox="0 0 24 24" width="20" height="20" fill="#ea4335"><path d="M17 10.5V7c0-1.1-.9-2-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10c1.1 0 2-.9 2-2v-3.5l4 4v-11l-4 4z"/></svg>',
        audio: '<svg viewBox="0 0 24 24" width="20" height="20" fill="#a142f4"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55a4 4 0 1 0 4 4V7h4V3h-6z"/></svg>',
        pdf: '<svg viewBox="0 0 24 24" width="20" height="20" fill="#ea4335"><path d="M14 2H6a2 2 0 0 0-2 2v16c0 1.1.9 2 2 2h12a2 2 0 0 0 2-2V8l-6-6z"/><path d="M14 3.5V9h5.5" fill="#fff"/><path d="M8 17h1v-1h1.2a1.8 1.8 0 1 0 0-3.6H8V17zm1-2v-1.6h1.1a.8.8 0 1 1 0 1.6H9zm3 2h2.2a1.9 1.9 0 0 0 0-3.8H12V17zm1-1v-1.8h1.1a.9.9 0 1 1 0 1.8H13zm4 1h1v-1.5h1.4v-1H18v-.6h1.7v-1H17V17z" fill="#fff"/></svg>',
        sheet: '<svg viewBox="0 0 24 24" width="20" height="20" fill="#34a853"><path d="M14 2H6a2 2 0 0 0-2 2v16c0 1.1.9 2 2 2h12a2 2 0 0 0 2-2V8l-6-6z"/><path d="M14 3.5V9h5.5" fill="#fff"/><path d="M8 11h8v2H8zm0 3h8v2H8zm0 3h5v2H8z" fill="#fff"/></svg>',
        text: '<svg viewBox="0 0 24 24" width="20" height="20" fill="#4285f4"><path d="M14 2H6a2 2 0 0 0-2 2v16c0 1.1.9 2 2 2h12a2 2 0 0 0 2-2V8l-6-6z"/><path d="M14 3.5V9h5.5" fill="#fff"/><path d="M8 12h8v1.6H8zm0 3h8v1.6H8zm0 3h5v1.6H8z" fill="#fff"/></svg>',
        document: '<svg viewBox="0 0 24 24" width="20" height="20" fill="#5f6368"><path d="M14 2H6a2 2 0 0 0-2 2v16c0 1.1.9 2 2 2h12a2 2 0 0 0 2-2V8l-6-6z"/><path d="M14 3.5V9h5.5" fill="#fff"/><path d="M8 12h8v1.6H8zm0 3h8v1.6H8zm0 3h5v1.6H8z" fill="#fff"/></svg>'
    };

    function adminGetFileIcon(mime, name) {
        mime = String(mime || '').toLowerCase();
        name = String(name || '').toLowerCase();
        if (mime.includes('folder')) return AdminFileIcons.folder;
        if (mime.includes('image/')) return AdminFileIcons.image;
        if (mime.includes('video/')) return AdminFileIcons.video;
        if (mime.includes('audio/')) return AdminFileIcons.audio;
        if (mime.includes('pdf')) return AdminFileIcons.pdf;
        if (mime.includes('sheet') || mime.includes('csv') || name.endsWith('.xlsx')) return AdminFileIcons.sheet;
        if (mime.includes('text') || mime.includes('markdown') || name.endsWith('.txt')) return AdminFileIcons.text;
        return AdminFileIcons.document;
    }

    function emptyFileTypeBuckets() {
        return {
            Images: { size: 0, count: 0, color: '#1967D2' },
            Videos: { size: 0, count: 0, color: '#188038' },
            Documents: { size: 0, count: 0, color: '#E37400' },
            Audio: { size: 0, count: 0, color: '#F59E0B' },
            Archives: { size: 0, count: 0, color: '#E53935' },
            Other: { size: 0, count: 0, color: '#5F6368' },
        };
    }

    function bucketsFromApiBreakdown(breakdown) {
        const buckets = emptyFileTypeBuckets();
        if (!breakdown || typeof breakdown !== 'object') return buckets;
        const map = {
            images: 'Images',
            videos: 'Videos',
            documents: 'Documents',
            audio: 'Audio',
            archives: 'Archives',
            other: 'Other',
        };
        Object.entries(map).forEach(([apiKey, label]) => {
            const item = breakdown[apiKey];
            if (!item) return;
            buckets[label].size = asNumber(item.size, 0);
            buckets[label].count = asNumber(item.count, 0);
        });
        return buckets;
    }

    function estimateFileTypeBuckets(sourceBreakdown) {
        if (sourceBreakdown) {
            return bucketsFromApiBreakdown(sourceBreakdown);
        }
        if (state.storageBreakdown) {
            return bucketsFromApiBreakdown(state.storageBreakdown);
        }
        return emptyFileTypeBuckets();
    }

    function generateStorageTrend() {
        const now = Date.now();
        const result = [];
        for (let i = 29; i >= 0; i -= 1) {
            const t = new Date(now - i * 24 * 60 * 60 * 1000);
            const dayStart = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
            const cumulativeBytes = state.files
                .filter((f) => new Date(f.created_at || f.updated_at || 0).getTime() <= dayStart + (24 * 60 * 60 * 1000) - 1)
                .reduce((sum, f) => sum + asNumber(f.size, 0), 0);
            const gb = cumulativeBytes / (1024 ** 3);
            result.push({
                date: t,
                label: t.toLocaleDateString(I18n.language, { month: 'short', day: 'numeric' }),
                value: Number(gb.toFixed(1)),
            });
        }
        return result;
    }

    function renderDashboardSection() {
        const users = state.users || [];
        const filesToUse = state.files || [];
        const totalUsers = users.length;
        const totalFiles = filesToUse.length;
        
        const totalUsed = asNumber(state.disk?.used_bytes || state.stats?.total_used, 0);
        const totalCapacity = asNumber(state.disk?.total_bytes || state.stats?.total_quota, 0);
        const storagePct = totalCapacity ? ((totalUsed / totalCapacity) * 100) : 0;
        
        const today = new Date().toDateString();
        const usersToday = users.filter((u) => new Date(u.created_at || 0).toDateString() === today).length;
        const filesToday = filesToUse.filter((f) => new Date(f.created_at || 0).toDateString() === today).length;

        const buckets = estimateFileTypeBuckets() || {};
        const breakdown = [
            { label: I18n.t("Images"), ...(buckets.Images || {size:0, count:0, color:'#1967D2'}) },
            { label: I18n.t("Videos"), ...(buckets.Videos || {size:0, count:0, color:'#188038'}) },
            { label: I18n.t("Documents"), ...(buckets.Documents || {size:0, count:0, color:'#E37400'}) },
            { label: I18n.t("Other"), ...(buckets.Other || {size:0, count:0, color:'#5F6368'}) },
        ];
        const pieTotal = breakdown.reduce((sum, b) => sum + b.size, 0) || 1;
        const nonZeroBreakdown = breakdown.filter((b) => b.size > 0);

        let lineData = [];
        try { lineData = generateStorageTrend() || []; } catch(e) {}
        if(lineData.length === 0) lineData = [{value:0, label:'', x:0, y:0}];
        
        const lineMin = Math.min(...lineData.map((p) => p.value));
        const lineMax = Math.max(...lineData.map((p) => p.value));
        const chartW = 760;
        const chartH = 250;
        const padX = 32;
        const padY = 20;
        const usableW = chartW - (padX * 2);
        const usableH = chartH - (padY * 2);
        
        const linePoints = lineData.map((p, idx) => {
            const x = padX + ((idx / Math.max(1, lineData.length - 1)) * usableW);
            const y = chartH - padY - (((p.value - lineMin) / Math.max(1, (lineMax - lineMin))) * usableH);
            return { ...p, x, y };
        });
        const linePath = linePoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${(p.x||0).toFixed(2)} ${(p.y||0).toFixed(2)}`).join(' ');

        let angle = 0;
        const donutStops = (nonZeroBreakdown.length ? nonZeroBreakdown : [{ label: I18n.t("Empty"), size: 1, color: '#DADCE0' }]).map((b) => {
            const span = (b.size / pieTotal) * 360;
            const start = angle;
            angle += span;
            return `${b.color} ${start.toFixed(2)}deg ${angle.toFixed(2)}deg`;
        }).join(', ');

        const recent = (state.activities || []).filter((a) => isAuthActivity(a.action)).slice(0, 5);

        return `
            <div class="gd-storage-container">
                <div class="gd-storage-hero">
                    <p class="gd-storage-hero-subtitle">${I18n.t("Summary of your ShareBox workspace.")}</p>
                </div>

                <div class="gd-overview-grid">
                    <div class="gd-card gd-overview-card">
                        <div class="gd-metric-icon" style="color: #1967D2; background: #E8F0FE;">
                            <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5s-3 1.34-3 3 1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5s-3 1.34-3 3 1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.98 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/></svg>
                        </div>
                        <div class="gd-metric-content">
                            <span class="gd-metric-label">${I18n.t("Total Users")}</span>
                            <span class="gd-metric-value">${totalUsers}</span>
                            <span class="gd-metric-sub">${I18n.t("+{1} today", { 1: usersToday })}</span>
                        </div>
                    </div>
                    <div class="gd-card gd-overview-card">
                        <div class="gd-metric-icon" style="color: #188038; background: #CEEAD6;">
                            <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96z"/></svg>
                        </div>
                        <div class="gd-metric-content">
                            <span class="gd-metric-label">${I18n.t("Storage Used")}</span>
                            <span class="gd-metric-value">${Components.formatSize(totalUsed)}</span>
                            <div class="gd-mini-bar" style="margin-top:4px;"><div class="gd-mini-fill" style="width: ${Math.min(100, storagePct)}%; background:${storagePct > 80 ? '#D93025' : '#188038'};"></div></div>
                        </div>
                    </div>
                    <div class="gd-card gd-overview-card">
                        <div class="gd-metric-icon" style="color: #F8BC04; background: #FEF7E0;">
                            <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zM6 20V4h7v5h5v11H6z"/></svg>
                        </div>
                        <div class="gd-metric-content">
                            <span class="gd-metric-label">${I18n.t("Files")}</span>
                            <span class="gd-metric-value">${totalFiles.toLocaleString(I18n.language)}</span>
                            <span class="gd-metric-sub">${I18n.t("+{6} today", { 6: filesToday })}</span>
                        </div>
                    </div>
                    <div class="gd-card gd-overview-card">
                        <div class="gd-metric-icon" style="color: #D93025; background: #FCE8E6;">
                            <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M13 2.05v2.02A8.001 8.001 0 0 1 20 12h2c0-5-3.66-9.15-8.45-9.95zM11 2.05C6.22 2.86 2.56 7 2.56 12S6.22 21.14 11 21.95v-2.02A8.001 8.001 0 0 1 4.56 12 8.001 8.001 0 0 1 11 4.07V2.05zM12 8v5l4.28 2.54.72-1.21-3.5-2.08V8H12z"/></svg>
                        </div>
                        <div class="gd-metric-content">
                            <span class="gd-metric-label">${I18n.t("Bandwidth")}</span>
                            <span class="gd-metric-value">—</span>
                            <span class="gd-metric-sub">${I18n.t("Not tracked yet")}</span>
                        </div>
                    </div>
                </div>

                <div class="gd-cards-layout" style="margin-top: 24px; flex-direction: row; flex-wrap: wrap;">
                    <div class="gd-card" style="flex: 2; min-width: 400px;">
                        <div class="gd-card-header">
                            <div class="gd-card-title-area">
                                <h3>${I18n.t("Storage usage over time")}</h3>
                            </div>
                        </div>
                        <div class="admin-chart-wrap" style="height: 250px; overflow: hidden; position: relative;">
                            <svg class="admin-line-chart" viewBox="0 0 ${chartW} ${chartH}" style="width: 100%; height: 100%;">
                                <path d="${linePath}" fill="none" stroke="#1A73E8" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
                                <defs>
                                    <linearGradient id="chartFade" x1="0" x2="0" y1="0" y2="1">
                                        <stop offset="0%" stop-color="rgba(26,115,232,0.2)"/>
                                        <stop offset="100%" stop-color="rgba(26,115,232,0)"/>
                                    </linearGradient>
                                </defs>
                                ${linePoints.length > 0 ? `<path d="${linePath} L ${linePoints[linePoints.length-1].x} ${chartH-padY} L ${linePoints[0].x} ${chartH-padY} Z" fill="url(#chartFade)" opacity="0.5" />` : ''}
                                ${linePoints.map((p) => `<circle cx="${p.x || 0}" cy="${p.y || 0}" r="4" fill="#1A73E8" class="gd-chart-dot" data-val="${p.label}: ${p.value}GB"><title>${p.label}: ${p.value}GB</title></circle>`).join('')}
                            </svg>
                        </div>
                    </div>

                    <div class="gd-card" style="flex: 1; min-width: 300px;">
                        <div class="gd-card-header">
                            <div class="gd-card-title-area">
                                <h3>${I18n.t("Recent Activity")}</h3>
                            </div>
                            <a href="/admin/activity" class="gd-btn-outline" style="font-size:12px; padding: 4px 10px; text-decoration:none;">${I18n.t("View all")}</a>
                        </div>
                        <div class="gd-recent-activity">
                            ${recent.map((a) => `
                                <div class="gd-activity-item">
                                    <span class="gd-avatar" style="width:32px; height:32px; font-size:12px; background-color: hsl(${((a.username || '').length * 137) % 360}, 60%, 50%)">${esc(initials(a.username || 'U'))}</span>
                                    <div class="gd-activity-info">
                                        <div class="gd-activity-text"><strong>${esc(a.username || I18n.t("User"))}</strong> ${esc(I18n.label(String(a.action || 'did').toLowerCase()))} <strong>${esc(a.target_name || I18n.t("item"))}</strong></div>
                                        <span class="gd-activity-time">${Components.formatDate(a.created_at)}</span>
                                    </div>
                                </div>
                            `).join('') || `<div class="gd-empty-table">${I18n.t("No recent activity")}</div>`}
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    function getUserStatus(user) {
        if (user && typeof user === 'object') {
            return user.suspended ? 'suspended' : 'active';
        }
        const found = state.users.find((u) => u.id === user);
        return found?.suspended ? 'suspended' : 'active';
    }

    function renderUsersSection() {
        const lowerSearch = state.usersSearch.trim().toLowerCase();
        let list = state.users.filter((u) => {
            const status = getUserStatus(u);
            const matchSearch = !lowerSearch
                || String(u.username || '').toLowerCase().includes(lowerSearch)
                || String(u.email || '').toLowerCase().includes(lowerSearch);
            if (!matchSearch) return false;
            if (state.usersFilter === 'all') return true;
            if (state.usersFilter === 'admin') return String(u.role || '').toLowerCase() === 'admin';
            if (state.usersFilter === 'suspended') return status === 'suspended';
            if (state.usersFilter === 'active') return status === 'active';
            return true;
        });

        list.sort((a, b) => String(a.username || a.email).localeCompare(String(b.username || b.email), I18n.collation));

        const pageMeta = paginate(list, state.usersPage, state.usersPerPage);
        state.usersPage = pageMeta.page;

        const selectedCount = state.userSelection.size;

        return `
            <div class="gd-storage-container" style="max-width: 1200px;">
                <div class="gd-storage-hero" style="margin-bottom: 24px;">
                    <p class="gd-storage-hero-subtitle">${I18n.t("Add, suspend, or change user roles and permissions.")}</p>
                </div>

                <div class="gd-users-controls">
                    <div class="gd-search-bar" style="max-width: 500px;">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="#5F6368"><path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>
                        <input id="admin-users-search" type="text" value="${esc(state.usersSearch)}" placeholder="${I18n.t("Search users by name or email")}">
                    </div>
                    
                    <div class="gd-filter-chips" id="admin-users-filter-pills">
                        ${['all', 'active', 'suspended', 'admin'].map((f) => `<button class="gd-filter-chip ${state.usersFilter === f ? 'active' : ''}" data-admin-action="users-filter" data-filter="${f}">${I18n.label(f, f[0].toUpperCase() + f.slice(1))}</button>`).join('')}
                    </div>
                    
                    <div style="flex:1"></div>
                    
                    <button class="gd-btn-primary" data-admin-action="open-invite-modal">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" style="margin-right:8px;"><path d="M15 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2H6zm9 4c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
                        ${I18n.t("Add new user")}
                    </button>
                </div>

                ${selectedCount ? `
                    <div class="gd-bulk-actions">
                        <span style="font-size:14px; font-weight:500;">${I18n.t("{0} selected", { 0: selectedCount })}</span>
                        <div style="display:flex; gap: 8px;">
                            <button class="gd-btn-outline" data-admin-action="bulk-suspend">${I18n.t("Suspend")}</button>
                            <button class="gd-btn-outline" data-admin-action="bulk-role">${I18n.t("Role")}</button>
                            <button class="gd-btn-outline" style="color:#D93025; border-color:#FCE8E6;" data-admin-action="bulk-delete">${I18n.t("Delete")}</button>
                        </div>
                    </div>
                ` : ''}

                <div class="gd-card" style="padding: 0;">
                    <div class="gd-table-container gd-users-table-container">
                        <table class="gd-clean-table gd-users-table">
                            <thead>
                                <tr>
                                    <th style="width: 48px; text-align:center;"><input class="gd-checkbox" type="checkbox" data-admin-action="toggle-all-users" ${pageMeta.rows.length && pageMeta.rows.every((u) => state.userSelection.has(u.id)) ? 'checked' : ''}></th>
                                    <th>${I18n.t("User")}</th>
                                    <th>${I18n.t("Role")}</th>
                                    <th>用户组</th>
                                    <th>${I18n.t("Storage")}</th>
                                    <th>${I18n.t("Last Active")}</th>
                                    <th>${I18n.t("Status")}</th>
                                    <th style="width:48px;"></th>
                                </tr>
                            </thead>
                            <tbody>
                                ${pageMeta.rows.map((u) => {
                                    const status = getUserStatus(u);
                                    const used = asNumber(u.used_bytes, 0);
                                    const quota = Math.max(asNumber(u.quota_bytes, 0), 1);
                                    const pct = Math.min(100, (used / quota) * 100);
                                    const menuOpen = state.usersMenuOpen === u.id;
                                    return `
                                        <tr class="${state.drawerUserId === u.id ? 'active-row' : ''}">
                                            <td style="text-align:center;"><input class="gd-checkbox" type="checkbox" data-admin-action="toggle-user-select" data-user-id="${u.id}" ${state.userSelection.has(u.id) ? 'checked' : ''}></td>
                                            <td>
                                                <div class="gd-user-cell toggle-drawer-clickable" data-admin-action="open-user-drawer" data-user-id="${u.id}" style="cursor:pointer;">
                                                    <span class="gd-avatar" style="background-color: hsl(${((u.email || '').length * 137) % 360}, 60%, 50%)">${esc(initials(u.username || u.email))}</span>
                                                    <div class="gd-user-info">
                                                        <span class="gd-user-name">${esc(u.username || I18n.t("Unnamed"))}</span>
                                                        <span class="gd-user-email">${esc(u.email || '')}</span>
                                                    </div>
                                                </div>
                                            </td>
                                            <td><span class="gd-role-badge gd-role-${String(u.role).toLowerCase()}">${roleLabel(u.role)}</span></td>
                                            <td style="color:#3c4043;">${esc(u.group_name || '—')}</td>
                                            <td>
                                                <div class="gd-usage-cell" style="width: 120px;">
                                                    <span style="font-size:12px;">${Components.formatSize(used)} / ${Math.round(quota/(1024**3))} GB</span>
                                                    <div class="gd-mini-bar" style="width:100%"><div class="gd-mini-fill" style="width: ${pct.toFixed(1)}%; background: ${pct > 90 ? '#D93025' : '#1A73E8'}"></div></div>
                                                </div>
                                            </td>
                                            <td style="color:#5F6368;">${Components.formatDate(state.userMeta[u.id]?.last_active || u.updated_at || u.created_at)}</td>
                                            <td><span class="gd-status-badge gd-status-${status}">${esc(I18n.label(status, status[0].toUpperCase() + status.slice(1)))}</span></td>
                                            <td style="position:relative;">
                                                <button class="gd-icon-btn" data-admin-action="toggle-user-menu" data-user-id="${u.id}">
                                                    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>
                                                </button>
                                                <div class="gd-popup-menu ${menuOpen ? '' : 'hidden'}" id="user-menu-${u.id}">
                                                    <button data-admin-action="open-user-drawer" data-user-id="${u.id}">${I18n.t("Edit user")}</button>
                                                    <button data-admin-action="change-role" data-user-id="${u.id}">${I18n.t("Change role")}</button>
                                                    <button data-admin-action="reset-password" data-user-id="${u.id}">${I18n.t("Reset password")}</button>
                                                    <button data-admin-action="adjust-quota" data-user-id="${u.id}">${I18n.t("Adjust quota")}</button>
                                                    <button data-admin-action="toggle-suspend" data-user-id="${u.id}">${status === 'suspended' ? I18n.t("Unsuspend") : I18n.t("Suspend")}</button>
                                                    <div class="gd-menu-divider"></div>
                                                    <button class="danger" data-admin-action="delete-user" data-user-id="${u.id}" style="color:#D93025 !important;">${I18n.t("Delete user")}</button>
                                                </div>
                                            </td>
                                        </tr>
                                    `;
                                }).join('') || `<tr><td colspan="8" class="gd-empty-table">${I18n.t("No users found")}</td></tr>`}
                            </tbody>
                        </table>
                    </div>
                    <div class="gd-pagination-wrap" style="padding: 16px;">
                        ${renderPaginator('users', pageMeta)}
                    </div>
                </div>
            </div>

            <aside class="gd-drawer ${state.drawerUserId ? 'open' : ''}" id="admin-user-drawer">
                ${state.drawerUserId ? renderUserDrawer(state.drawerUserId) : ''}
            </aside>
            ${state.drawerUserId ? '<div class="gd-drawer-backdrop" data-admin-action="close-user-drawer"></div>' : ''}
        `;
    }

    function renderUserDrawer(userId) {
        const u = state.users.find((x) => x.id === userId);
        if (!u) return '';
        const meta = state.userMeta[u.id] || {};
        const status = meta.status || 'active';
        const twofaEnabled = Boolean(u.email_2fa_enabled);
        const totpEnabled = Boolean(u.totp_enabled);
        const global2FA = Boolean(state.settings?.security?.require_2fa);
        const email2faDisabled = global2FA && !totpEnabled ? 'disabled' : '';
        const email2faHint = global2FA && !totpEnabled
            ? I18n.t("Required for all users (enable authenticator to turn email off)")
            : (global2FA ? I18n.t("Optional when authenticator is enabled") : I18n.t("Require email code at sign-in"));
        const breakdown = estimateFileTypeBuckets(state.drawerBreakdown);
        const bItems = Object.entries(breakdown).slice(0, 4);
        const recent = (state.activities || [])
            .filter((a) => isAuthActivity(a.action))
            .filter((a) => (a.user_id || '') === u.id || (a.username || '') === (u.username || ''))
            .slice(0, 5);

        return `
            <div class="gd-drawer-header">
                <h3>${I18n.t("User details")}</h3>
                <button class="gd-icon-btn" data-admin-action="close-user-drawer"><svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg></button>
            </div>
            <div class="gd-drawer-content">
                <div class="gd-drawer-profile">
                    <div class="gd-avatar gd-avatar-xl" style="background-color: hsl(${((u.email || '').length * 137) % 360}, 60%, 50%)">${esc(initials(u.username || u.email))}</div>
                    <div class="gd-profile-info">
                        <h2>${esc(u.username || I18n.t("Unnamed"))}</h2>
                        <span class="gd-email">${esc(u.email || '')}</span>
                    </div>
                </div>

                <div class="gd-drawer-tags">
                    <span class="gd-role-badge gd-role-${String(u.role).toLowerCase()}">${roleLabel(u.role)}</span>
                    <span class="gd-status-badge gd-status-${status}">${esc(I18n.label(status, status[0].toUpperCase() + status.slice(1)))}</span>
                </div>

                <div class="gd-divider"></div>

                <div class="gd-drawer-section">
                    <h4>${I18n.t("Settings")}</h4>
                    <form class="gd-drawer-form" id="drawer-edit-form">
                        <div class="gd-input-group">
                            <label>${I18n.t("Name")}</label>
                            <input type="text" class="gd-input" id="drawer-name" value="${esc(u.username || '')}">
                        </div>
                        <div class="gd-input-group">
                            <label>${I18n.t("Email address")}</label>
                            <input type="email" class="gd-input" id="drawer-email" value="${esc(u.email || '')}">
                        </div>
                        <div class="gd-input-group">
                            <label>${I18n.t("Role")}</label>
                            <select class="gd-input" id="drawer-role">
                                <option value="user" ${String(u.role || '').toLowerCase() === 'user' ? 'selected' : ''}>${I18n.t("User")}</option>
                                <option value="admin" ${String(u.role || '').toLowerCase() === 'admin' ? 'selected' : ''}>${I18n.t("Admin")}</option>
                                <option value="guest" ${String(u.role || '').toLowerCase() === 'guest' ? 'selected' : ''}>${I18n.t("Guest")}</option>
                            </select>
                        </div>
                        <div class="gd-input-group">
                            <label>用户组（继承该组全部权限）</label>
                            <select class="gd-input" id="drawer-group">
                                ${(state.groups || []).map((g) => `<option value="${g.id}" ${u.group_id === g.id ? 'selected' : ''}>${esc(g.name)}（${(g.permissions || []).length} 项权限）</option>`).join('') || '<option value="default-group">默认用户组</option>'}
                            </select>
                        </div>
                        <div class="gd-input-group">
                            <label>额外权限（在组权限之上追加）</label>
                            <div style="display:flex;flex-direction:column;gap:6px;">
                                ${CAPABILITIES.map((cap) => `
                                    <label style="display:flex;align-items:center;gap:6px;font-size:13px;">
                                        <input type="checkbox" data-drawer-extra value="${cap}" ${(u.extra_permissions || []).includes(cap) ? 'checked' : ''}>
                                        ${esc(CAPABILITY_LABELS[cap] || cap)}
                                    </label>`).join('')}
                            </div>
                            <span style="font-size:12px;color:#5f6368;">生效权限：${esc((u.permissions || []).map((c) => CAPABILITY_LABELS[c] || c).join('、') || '无')}</span>
                        </div>
                        <div class="gd-input-group">
                            <label>${I18n.t("Storage quota")}</label>
                            <select class="gd-input" id="drawer-quota">${quotaOptionsHtml(Math.max(1, Math.round(asNumber(u.quota_bytes, 0) / (1024 ** 3))))}</select>
                        </div>
                        <div class="gd-input-group">
                            <label>${I18n.t("Authenticator app (TOTP)")}</label>
                            <span style="font-size:13px;color:${totpEnabled ? '#137333' : '#5f6368'};">${I18n.t("{15} — users set this up in Security", { 15: totpEnabled ? I18n.t("Enabled") : I18n.t("Not enabled") })}</span>
                        </div>
                        <div class="gd-input-group">
                            <label>${I18n.t("Email two-factor authentication")}</label>
                            <label class="live-toggle" style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;">
                                <input type="checkbox" id="drawer-2fa" ${twofaEnabled ? 'checked' : ''} ${email2faDisabled}>
                                <span style="font-size:13px;color:#5f6368;">${email2faHint}</span>
                            </label>
                        </div>
                        <div style="display:flex; justify-content: flex-end;">
                           <button type="button" class="gd-btn-primary" data-admin-action="save-inline-edit" data-user-id="${u.id}">${I18n.t("Save changes")}</button>
                        </div>
                    </form>
                </div>

                <div class="gd-divider"></div>

                <div class="gd-drawer-section">
                    <h4>${I18n.t("Storage used")}</h4>
                    <div class="gd-drawer-breakdown">
                        ${bItems.map(([label, item]) => `
                            <div class="gd-breakdown-row">
                                <div class="gd-breakdown-left">
                                    <span class="gd-legend-dot" style="background-color: ${item.color}"></span>
                                    <span>${esc(I18n.t(label))}</span>
                                </div>
                                <span class="gd-breakdown-size">${Components.formatSize(item.size)}</span>
                            </div>
                        `).join('')}
                    </div>
                </div>

                <div class="gd-divider"></div>

                <div class="gd-drawer-section">
                    <h4>${I18n.t("Recent activity")}</h4>
                    <div class="gd-drawer-activity">
                        ${recent.map((a) => `
                            <div class="gd-drawer-activity-item">
                                <div style="display:flex; justify-content:space-between;">
                                    <span class="gd-activity-action">${esc(I18n.label(a.action))}</span>
                                    <span class="gd-activity-time">${Components.formatDate(a.created_at)}</span>
                                </div>
                                <span class="gd-activity-target" title="${esc(a.target_name)}">${esc(a.target_name || I18n.t("item"))}</span>
                            </div>
                        `).join('') || `<div class="gd-empty-text">${I18n.t("No recent activity")}</div>`}
                    </div>
                </div>
            </div>
        `;
    }

    function renderStorageSection() {
        const totalCapacity = asNumber(state.disk?.total_bytes || state.stats.total_quota, 0);
        const used = asNumber(state.disk?.used_bytes || state.stats.total_used, 0);
        const free = Math.max(0, totalCapacity - used);

        const sortedUsers = [...(state.users || [])].sort((a, b) => asNumber(b.used_bytes) - asNumber(a.used_bytes));
        const pageMeta = paginate(sortedUsers, state.storageUserPage, state.storageUserPerPage);
        state.storageUserPage = pageMeta.page;

        const buckets = estimateFileTypeBuckets();
        const typeTotal = Object.values(buckets).reduce((sum, x) => sum + x.size, 0) || 1;

        const largeFiles = [...(state.files || [])].sort((a, b) => asNumber(b.size) - asNumber(a.size)).slice(0, 20);
        
        // Sort buckets for display: from largest to smallest, but keep "Other" at the end typically
        const sortedBuckets = Object.entries(buckets).sort((a, b) => b[1].size - a[1].size);

        if (!state.users.length && !state.files.length) {
            return renderNoData(I18n.t("No data available"));
        }

        const usedPercentage = totalCapacity ? (used / totalCapacity) * 100 : 0;
        
        let accumulatedPercentage = 0;
        const barSegments = sortedBuckets.map(([label, item], idx) => {
            const pct = typeTotal ? (item.size / typeTotal) * 100 : 0;
            const segmentHTML = `<div class="gd-storage-segment tooltip-host gd-anim-segment" style="width: ${pct.toFixed(4)}%; background-color: ${item.color}; left: ${accumulatedPercentage.toFixed(4)}%; animation-delay: ${idx * 0.15}s;">
                 <span class="gd-tooltip">${esc(I18n.t(label))}: ${Components.formatSize(item.size)}</span>
            </div>`;
            accumulatedPercentage += pct;
            return segmentHTML;
        }).join('');

        return `
            <div class="gd-storage-container">
                <div class="gd-storage-hero">
                    <div class="gd-meter-container">
                        <div class="gd-meter-header">
                            <span class="gd-meter-used">${Components.formatSize(used)}</span>
                            <span class="gd-meter-total">${I18n.t("of {1} used", { 1: Components.formatSize(totalCapacity) })}</span>
                        </div>
                        
                        <div class="gd-meter-track">
                            <div class="gd-meter-fill-container">
                                ${barSegments}
                            </div>
                        </div>

                        <div class="gd-meter-legend">
                            ${sortedBuckets.map(([label, item]) => {
                                return `
                                    <div class="gd-legend-item">
                                        <div class="gd-legend-dot" style="background-color: ${item.color}"></div>
                                        <div class="gd-legend-text">
                                            <span class="gd-legend-label">${esc(I18n.t(label))}</span>
                                            <span class="gd-legend-size">${Components.formatSize(item.size)}</span>
                                        </div>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </div>
                </div>

                <div class="gd-cards-layout">
                    <!-- Clean Up Suggestions Card -->
                    <div class="gd-card gd-cleanup-card">
                        <div class="gd-card-header">
                            <div class="gd-card-icon-wrap" style="background-color: #E8F0FE; color: #1967D2;">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M15 2H9c-1.1 0-2 .9-2 2v2H3v2h18V6h-4V4c0-1.1-.9-2-2-2zM9 4h6v2H9V4zm3 16c-3.3 0-6-2.7-6-6h2c0 2.2 1.8 4 4 4s4-1.8 4-4-1.8-4-4-4v2l-3-3 3-3v2c3.3 0 6 2.7 6 6s-2.7 6-6 6z"/></svg>
                            </div>
                            <div class="gd-card-title-area">
                                <h3>${I18n.t("Clean up space")}</h3>
                                <p>${I18n.t("Review large files, trash, and duplicates to free up storage.")}</p>
                            </div>
                        </div>
                        <div class="gd-cleanup-actions">
                            <div class="gd-cleanup-item">
                                <span>${I18n.t("Trashed items older than 30 days")}</span>
                                <button class="gd-btn-outline" data-admin-action="cleanup-trash">${I18n.t("Review")}</button>
                            </div>
                            <div class="gd-cleanup-item">
                                <span>${I18n.t("Duplicate files")}</span>
                                <button class="gd-btn-outline" data-admin-action="cleanup-duplicates">${I18n.t("Review")}</button>
                            </div>
                            <div class="gd-cleanup-item">
                                <span>${I18n.t("Never opened (90+ days)")}</span>
                                <button class="gd-btn-outline" disabled title="${I18n.t("Not available yet")}">${I18n.t("Notify")}</button>
                            </div>
                        </div>
                    </div>

                    <!-- Usage by User Card -->
                    <div class="gd-card">
                        <div class="gd-card-header">
                            <div class="gd-card-icon-wrap" style="background-color: #CEEAD6; color: #188038;">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5s-3 1.34-3 3 1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5s-3 1.34-3 3 1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.98 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/></svg>
                            </div>
                            <div class="gd-card-title-area">
                                <h3>${I18n.t("Storage by user")}</h3>
                                <p>${I18n.t("See who is using the most space.")}</p>
                            </div>
                        </div>
                        <div class="gd-table-container">
                            <table class="gd-clean-table">
                                <thead>
                                    <tr>
                                        <th>${I18n.t("User")}</th>
                                        <th>${I18n.t("Storage used")}</th>
                                        <th>${I18n.t("Files")}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${pageMeta.rows.map(u => {
                                        const quota = Math.max(1, asNumber(u.quota_bytes, 1));
                                        const usedBytes = asNumber(u.used_bytes, 0);
                                        const percent = (usedBytes / quota) * 100;
                                        const meta = state.userMeta[u.id] || {};
                                        return `
                                            <tr>
                                                <td>
                                                    <div class="gd-user-cell">
                                                        <span class="gd-avatar" style="background-color: hsl(${((u.email || '').length * 137) % 360}, 60%, 50%)">${esc(initials(u.username || u.email))}</span>
                                                        <div class="gd-user-info">
                                                            <span class="gd-user-name">${esc(u.username || I18n.t("Unnamed"))}</span>
                                                            <span class="gd-user-email">${esc(u.email)}</span>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td>
                                                    <div class="gd-usage-cell">
                                                        <span>${Components.formatSize(usedBytes)}</span>
                                                        <div class="gd-mini-bar"><div class="gd-mini-fill" style="width: ${Math.min(100, percent)}%"></div></div>
                                                    </div>
                                                </td>
                                                <td>${(meta.files_count || 0).toLocaleString(I18n.language)}</td>
                                            </tr>
                                        `;
                                    }).join('') || `<tr><td colspan="3" class="gd-empty-table">${I18n.t("No users found")}</td></tr>`}
                                </tbody>
                            </table>
                        </div>
                        <div class="gd-pagination-wrap">
                            ${renderPaginator('storage-users', pageMeta)}
                        </div>
                    </div>

                    <!-- Large Files Card -->
                    <div class="gd-card">
                        <div class="gd-card-header">
                            <div class="gd-card-icon-wrap" style="background-color: #FCE8E6; color: #D93025;">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>
                            </div>
                            <div class="gd-card-title-area">
                                <h3>${I18n.t("Large files")}</h3>
                                <p>${I18n.t("Files consuming the most space on your disk.")}</p>
                            </div>
                        </div>
                        <div class="gd-table-container">
                            <table class="gd-clean-table">
                                <thead>
                                    <tr>
                                        <th>${I18n.t("Name")}</th>
                                        <th>${I18n.t("Owner")}</th>
                                        <th>${I18n.t("Size")}</th>
                                        <th></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${largeFiles.map(f => {
                                        return `
                                            <tr>
                                                <td class="gd-file-name-cell">
                                                    <span class="gd-file-icon" style="margin-right:8px; display:inline-flex; align-items:center;">${adminGetFileIcon(f.mime_type, f.name)}</span>
                                                    <span class="gd-file-name" title="${esc(f.name)}">${esc(f.name)}</span>
                                                </td>
                                                <td class="gd-sec-text">${esc(f.owner_name || I18n.t("Admin"))}</td>
                                                <td>${Components.formatSize(f.size)}</td>
                                                <td><button class="gd-icon-btn" data-admin-action="delete-large-file" data-file-id="${f.id}" title="${I18n.t("Delete file")}"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button></td>
                                            </tr>
                                        `;
                                    }).join('') || `<tr><td colspan="4" class="gd-empty-table">${I18n.t("No large files")}</td></tr>`}
                                </tbody>
                            </table>
                        </div>
                    </div>

                </div>
            </div>
        `;
    }

    function decorateActivity(item) {
        const action = String(item.action || '').toLowerCase();
        return {
            ...item,
            ip: item.ip_address || item.ip || '',
            device: item.device ? I18n.device(item.device) : I18n.t("Unknown device"),
            status: action.includes('failed') ? 'failed' : 'success',
            user_agent: item.user_agent || '',
            session_id: item.session_id || item.id || '',
            file_uuid: item.target_id || '',
        };
    }

    function isAuthActivity(action) {
        const a = String(action || '').toLowerCase();
        return a === 'login' || a === 'failed_login';
    }

    function filteredActivityList() {
        const filters = state.activityFilters;
        return state.activities
            .map(decorateActivity)
            .filter((a) => {
                if (!isAuthActivity(a.action)) return false;
                if (filters.users.length && !filters.users.includes(String(a.user_id || a.username || ''))) return false;
                if (filters.action !== 'all' && String(a.action || '').toLowerCase() !== filters.action) return false;
                if (filters.from) {
                    const fromTs = new Date(filters.from).getTime();
                    if (new Date(a.created_at).getTime() < fromTs) return false;
                }
                if (filters.to) {
                    const toTs = new Date(filters.to).getTime() + (24 * 60 * 60 * 1000) - 1;
                    if (new Date(a.created_at).getTime() > toTs) return false;
                }
                return true;
            })
            .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    }

    function activityActionClass(action) {
        const a = String(action || '').toLowerCase();
        if (a.includes('delete'))  return 'delete';
        if (a.includes('upload'))  return 'upload';
        if (a.includes('login') && a.includes('fail')) return 'failed';
        if (a.includes('login'))   return 'login';
        if (a.includes('share'))   return 'share';
        if (a.includes('download')) return 'download';
        return '';
    }

    function renderActivitySection() {
        const list = filteredActivityList();
        const pageMeta = paginate(list, state.activityPage, state.activityPerPage);
        state.activityPage = pageMeta.page;

        const usersOpts = state.users.map((u) => {
            const value = u.id || u.username;
            return `<option value="${esc(value)}" ${state.activityFilters.users.includes(value) ? 'selected' : ''}>${esc(u.username || u.email)}</option>`;
        }).join('');

        const svgOk   = `<svg width="15" height="15" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>`;
        const svgFail = `<svg width="15" height="15" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>`;
        const svgCsv  = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>`;

        return `
            <div class="gd-storage-container" style="max-width: 1200px;">
                <div class="gd-storage-hero" style="margin-bottom: 24px;">
                    <p class="gd-storage-hero-subtitle">${I18n.t("Authentication and sign-in events across all users.")}</p>
                </div>

                <div class="gd-card" style="margin-bottom: 24px; padding: 16px 24px;">
                    <div class="gd-filter-grid">
                        <div class="gd-input-group">
                            <label>${I18n.t("Filter by user")}</label>
                            <select class="gd-input" id="admin-activity-users" multiple size="3">
                                ${usersOpts}
                            </select>
                        </div>
                        <div class="gd-input-group">
                            <label>${I18n.t("Action type")}</label>
                            <select class="gd-input" id="admin-activity-action">
                                ${[
                                    ['all', I18n.t("All")],
                                    ['login', I18n.t("Login")],
                                    ['failed_login', I18n.t("Failed login")],
                                ].map(([value, label]) => `<option value="${value}" ${state.activityFilters.action === value ? 'selected' : ''}>${label}</option>`).join('')}
                            </select>
                        </div>
                        <div class="gd-input-group">
                            <label>${I18n.t("Date from")}</label>
                            <input class="gd-input" type="date" id="admin-activity-from" value="${esc(state.activityFilters.from)}">
                        </div>
                        <div class="gd-input-group">
                            <label>${I18n.t("Date to")}</label>
                            <input class="gd-input" type="date" id="admin-activity-to" value="${esc(state.activityFilters.to)}">
                        </div>
                    </div>

                    <div class="activity-filter-row">
                        <div class="activity-active-filters">
                            ${state.activityFilters.action !== 'all' ? `<button class="gd-filter-chip active" data-admin-action="clear-activity-filter" data-filter-key="action">${esc(state.activityFilters.action === 'failed_login' ? I18n.t("Failed login") : state.activityFilters.action)} ×</button>` : ''}
                            ${state.activityFilters.from ? `<button class="gd-filter-chip active" data-admin-action="clear-activity-filter" data-filter-key="from">${I18n.t("From {0} ×", { 0: esc(state.activityFilters.from) })}</button>` : ''}
                            ${state.activityFilters.to ? `<button class="gd-filter-chip active" data-admin-action="clear-activity-filter" data-filter-key="to">${I18n.t("To {0} ×", { 0: esc(state.activityFilters.to) })}</button>` : ''}
                        </div>
                        <div class="activity-filter-actions">
                            <label class="activity-live-label">
                                <input type="checkbox" data-admin-action="toggle-live" ${state.activityLive ? 'checked' : ''}>
                                ${I18n.t("Live updates {8}", { 8: state.activityLive ? '<span class="activity-live-dot"></span>' : '' })}
                            </label>
                            <div class="activity-divider"></div>
                            <button class="gd-btn-outline" data-admin-action="apply-activity-filters">${I18n.t("Apply filters")}</button>
                            <button class="gd-icon-btn" data-admin-action="export-activity-csv" title="${I18n.t("Download CSV")}">${svgCsv}</button>
                        </div>
                    </div>
                </div>

                <div class="gd-card" style="padding: 0;">
                    <div class="gd-table-container">
                        <table class="gd-clean-table activity-table">
                            <thead><tr><th>${I18n.t("Time")}</th><th>${I18n.t("User")}</th><th>${I18n.t("Action")}</th><th>${I18n.t("Target")}</th><th>${I18n.t("IP Address")}</th><th>${I18n.t("Device")}</th><th>${I18n.t("Status")}</th></tr></thead>
                            <tbody>
                                ${pageMeta.rows.map((a) => {
                                    const expanded = state.expandedActivity.has(a.id);
                                    const badgeCls = activityActionClass(a.action);
                                    const isFailed = a.status === 'failed';
                                    return `
                                        <tr class="expandable" data-admin-action="toggle-activity-row" data-activity-id="${a.id}" style="cursor:pointer;">
                                            <td class="activity-time-cell">${Components.formatAbsoluteDate(a.created_at)}</td>
                                            <td>${esc(a.username || I18n.t("User"))}</td>
                                            <td><span class="activity-action-badge ${badgeCls}">${esc(I18n.label(a.action || 'action'))}</span></td>
                                            <td class="activity-target-cell" title="${esc(a.target_name || I18n.t("item"))}">${esc(a.target_name || I18n.t("item"))}</td>
                                            <td class="activity-time-cell">${esc(a.ip)}</td>
                                            <td>${esc(a.device)}</td>
                                            <td>
                                                ${isFailed
                                                    ? `<span class="activity-status-fail">${I18n.t("{0} Failed", { 0: svgFail })}</span>`
                                                    : `<span class="activity-status-ok">${I18n.t("{0} Success", { 0: svgOk })}</span>`}
                                            </td>
                                        </tr>
                                        <tr class="activity-detail-row ${expanded ? '' : 'hidden'}" id="activity-detail-${a.id}">
                                            <td colspan="7">
                                                <div class="activity-detail-grid">
                                                    <div><strong>${I18n.t("User-Agent:")}</strong> ${esc(a.user_agent)}</div>
                                                    <div><strong>${I18n.t("Session ID:")}</strong> ${esc(a.session_id)}</div>
                                                    <div><strong>${I18n.t("File UUID:")}</strong> ${esc(a.file_uuid)}</div>
                                                    <div><strong>${I18n.t("Change type:")}</strong> ${esc(I18n.label(a.action))}</div>
                                                </div>
                                            </td>
                                        </tr>
                                    `;
                                }).join('') || `<tr><td colspan="7" class="gd-empty-table">${renderNoData(I18n.t("No data available"))}</td></tr>`}
                            </tbody>
                        </table>
                    </div>
                    <div class="gd-pagination-wrap" style="padding: 16px;">
                        ${renderPaginator('activity', pageMeta)}
                    </div>
                </div>
            </div>
        `;
    }

    function getFailedLogins() {
        const rows = filteredActivityList().filter((a) => String(a.action || '').toLowerCase().includes('failed'));
        const grouped = new Map();
        rows.forEach((r) => {
            const key = `${r.username || r.user_id || 'user'}|${r.ip || ''}`;
            if (!grouped.has(key)) {
                grouped.set(key, {
                    id: r.id || key,
                    email_ip: `${r.username || 'user'} / ${r.ip || I18n.t("Unknown")}`,
                    attempts: 0,
                    last_attempt: r.created_at,
                    blocked: (state.settings.security.blocklist || []).some((x) => x.ip === (r.ip || '')),
                    ip: r.ip || '',
                });
            }
            const item = grouped.get(key);
            item.attempts += 1;
            if (new Date(r.created_at) > new Date(item.last_attempt)) item.last_attempt = r.created_at;
        });
        return Array.from(grouped.values()).slice(0, 30).map((r) => ({
            id: r.id,
            email_ip: r.email_ip,
            attempts: r.attempts,
            last_attempt: r.last_attempt,
            blocked: r.blocked,
            ip: r.ip,
        }));
    }

    function getActiveSessions() {
        const me = getCurrentUser();
        const loginEvents = filteredActivityList().filter((a) => String(a.action || '').toLowerCase() === 'login');
        const bySession = new Map();
        loginEvents.forEach((a) => {
            const sessionKey = String(a.session_id || `${a.user_id || a.username || 'user'}:${a.ip || 'unknown'}`);
            if (!bySession.has(sessionKey)) {
                bySession.set(sessionKey, {
                    id: sessionKey,
                    user_id: a.user_id || '',
                    user: a.username || I18n.t("User"),
                    device: a.device ? I18n.device(a.device) : I18n.t("Unknown device"),
                    ip: a.ip || '',
                    location: a.location || I18n.t("Unknown"),
                    started: a.created_at,
                    last_active: a.created_at,
                    is_me: String(a.user_id || '') === String(me.id || ''),
                });
            } else {
                const s = bySession.get(sessionKey);
                if (new Date(a.created_at) < new Date(s.started)) s.started = a.created_at;
                if (new Date(a.created_at) > new Date(s.last_active)) s.last_active = a.created_at;
            }
        });
        return Array.from(bySession.values()).slice(0, 50);
    }

    function renderSecuritySection() {
        const fails = getFailedLogins();
        const sessions = getActiveSessions();
        const sec = state.settingsDraft?.security || state.settings?.security || {};
        const require2FA = Boolean(sec.require_2fa);
        const lastRotation = sec.last_key_rotation ? Components.formatDate(sec.last_key_rotation) : I18n.t("Never");

        return `
            <div class="gd-storage-container">
                <div class="gd-storage-hero" style="margin-bottom: 24px;">
                    <p class="gd-storage-hero-subtitle">${I18n.t("Monitor suspicious activity, sessions, and authentication policy.")}</p>
                </div>

                <div class="gd-card" style="padding:24px;margin-bottom:24px;">
                    <h3 style="margin:0 0 8px;font-size:16px;">${I18n.t("Two-factor authentication")}</h3>
                    <p style="margin:0 0 16px;color:#5f6368;font-size:14px;">${I18n.t("Require a second factor at sign-in for every user (authenticator app or email code).")}</p>
                    <label class="live-toggle" style="display:inline-flex;align-items:center;gap:10px;cursor:pointer;">
                        <input type="checkbox" data-admin-action="toggle-require-2fa" ${require2FA ? 'checked' : ''}>
                        <span style="font-weight:500;color:#3c4043;">${I18n.t("Require 2FA for all users")}</span>
                    </label>
                    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:18px;">
                        <button class="gd-btn-outline" data-admin-action="send-2fa-reminder">${I18n.t("Remind users without 2FA")}</button>
                        <button class="gd-btn-outline" data-admin-action="rotate-keys">${I18n.t("Record key rotation")}</button>
                    </div>
                    <p style="margin:12px 0 0;font-size:12px;color:#5f6368;">${I18n.t("Last recorded key rotation: {1}. Full encryption key rotation is not automated yet — this only updates the timestamp.", { 1: esc(lastRotation) })}</p>
                </div>

                <div class="gd-cards-layout">
                    <div class="gd-card" style="padding:0;">
                        <div class="gd-card-header" style="align-items:center; padding: 24px 24px 0 24px;">
                            <div class="gd-card-icon-wrap" style="background-color: #FCE8E6; color: #D93025; width:36px; height:36px;">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3zm1 14h-2v-2h2v2zm0-4h-2V7h2v5z"/></svg>
                            </div>
                            <div class="gd-card-title-area" style="flex:1;">
                                <h3 style="margin:0; font-size:16px;">${I18n.t("Suspicious logins")}</h3>
                            </div>
                        </div>
                        <div class="gd-table-container">
                            <table class="gd-clean-table">
                                <thead><tr><th style="padding-left:24px;">${I18n.t("Target / IP")}</th><th>${I18n.t("Attempts")}</th><th>${I18n.t("Last attempt")}</th><th>${I18n.t("Network block")}</th></tr></thead>
                                <tbody>
                                    ${fails.map((f) => `
                                        <tr>
                                            <td style="padding-left:24px;">${esc(f.email_ip)}</td>
                                            <td><span style="color:#D93025; font-weight:600;">${f.attempts}</span></td>
                                            <td>${Components.formatDate(f.last_attempt)}</td>
                                            <td>
                                                <div class="gd-toggle">
                                                    <input type="checkbox" id="block-ip-${f.id}" data-admin-action="toggle-block-ip" data-ip="${esc(f.ip)}" ${f.blocked ? 'checked' : ''}>
                                                    <label for="block-ip-${f.id}"></label>
                                                </div>
                                            </td>
                                        </tr>
                                    `).join('') || `<tr><td colspan="4" class="gd-empty-table" style="color:#188038; padding:32px;"><svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" style="display:block; margin: 0 auto 8px;"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>${I18n.t("No suspicious activity detected recently")}</td></tr>`}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    <div class="gd-card" style="padding:0;">
                        <div class="gd-card-header" style="align-items:center; padding: 24px 24px 0 24px;">
                            <div class="gd-card-icon-wrap" style="background-color: #E8F0FE; color: #1967D2; width:36px; height:36px;">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-2 16l-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z"/></svg>
                            </div>
                            <div class="gd-card-title-area" style="flex:1;">
                                <h3 style="margin:0; font-size:16px;">${I18n.t("Active sessions")}</h3>
                            </div>
                            <button class="gd-btn-outline" data-admin-action="revoke-all-sessions">${I18n.t("Revoke all")}</button>
                        </div>
                        <div class="gd-table-container">
                            <table class="gd-clean-table">
                                <thead><tr><th style="padding-left:24px;">${I18n.t("User")}</th><th>${I18n.t("Device")}</th><th>${I18n.t("IP Address")}</th><th>${I18n.t("Started")}</th><th>${I18n.t("Last active")}</th><th></th></tr></thead>
                                <tbody>
                                    ${sessions.map((s) => `
                                        <tr>
                                            <td style="padding-left:24px;">
                                                <div style="display:flex; align-items:center; gap:8px;">
                                                    <span class="gd-avatar" style="width:24px; height:24px; font-size:10px; background-color:hsl(${((s.user || '').length * 137) % 360},60%,50%)">${esc(initials(s.user))}</span>
                                                    ${esc(s.user)}
                                                    ${s.is_me ? `<span style="font-size:10px; font-weight:600; padding:2px 6px; background:#CEEAD6; color:#188038; border-radius:10px;">${I18n.t("This device")}</span>` : ''}
                                                </div>
                                            </td>
                                            <td>${esc(s.device)}</td>
                                            <td style="font-family:monospace; font-size:12px; color:#5F6368;">${esc(s.ip)}</td>
                                            <td style="color:#5F6368;">${Components.formatDate(s.started)}</td>
                                            <td style="color:#5F6368;">${Components.formatDate(s.last_active)}</td>
                                            <td></td>
                                        </tr>
                                    `).join('') || `<tr><td colspan="6" class="gd-empty-table">${I18n.t("No active sessions")}</td></tr>`}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    function renderGeneralTab() {
        const g = state.settingsDraft.general;
        return `
            <div style="margin-bottom: 24px;">
                <h3 style="font-size: 18px; color: #202124; margin: 0 0 8px 0;">${I18n.t("Workspace Identity")}</h3>
                <p style="color: #5F6368; font-size: 14px; margin: 0;">${I18n.t("Manage your ShareBox site name, language, and core behavior.")}</p>
            </div>
            <div class="settings-grid">
                <div class="admin-form-group">
                    <label>${I18n.t("Site name")}</label>
                    <input class="admin-input" data-setting="general.site_name" value="${esc(g.site_name)}">
                </div>
                <div class="admin-form-group">
                    <label>${I18n.t("Site URL")}</label>
                    <input class="admin-input" data-setting="general.site_url" value="${esc(g.site_url)}">
                </div>
                <div class="admin-form-group">
                    <label>${I18n.t("Default language")}</label>
                    <select class="admin-input" data-setting="general.language">
                        ${['en', 'zh-CN', 'az', 'tr', 'de'].map((x) => `<option value="${x}" ${(I18n.normalize(g.language) || g.language || 'en') === x ? 'selected' : ''}>${languageOptionLabel(x)}</option>`).join('')}
                    </select>
                </div>
                <div class="admin-form-group">
                    <label>${I18n.t("Default quota")}</label>
                    <select class="admin-input" data-setting="general.default_quota_gb">${quotaOptionsHtml(g.default_quota_gb)}</select>
                </div>
                <div class="admin-form-group">
                    <label>${I18n.t("Registration")}</label>
                    <select class="admin-input" data-setting="general.registration">
                        ${['open', 'invite', 'closed'].map((x) => `<option value="${x}" ${g.registration === x ? 'selected' : ''}>${I18n.label(x, x === 'invite' ? 'Invite-only' : x[0].toUpperCase() + x.slice(1))}</option>`).join('')}
                    </select>
                </div>
                <div class="admin-form-group">
                    <label>${I18n.t("Max file size")}</label>
                    <select class="admin-input" data-setting="general.max_upload_mb">${maxUploadOptionsHtml(g.max_upload_mb)}</select>
                </div>
            </div>
            <div class="types-chip-wrap">
                <h4>${I18n.t("Allowed file types")}</h4>
                <label style="display:flex; align-items:center; gap:8px; margin-bottom:12px; cursor:pointer;">
                    <input type="checkbox" data-setting="general.allowed_types_unlimited" ${g.allowed_types_unlimited ? 'checked' : ''} style="width:18px; height:18px;">
                    <span>${I18n.t("Without limits — accept all file types")}</span>
                </label>
                <div class="chip-row" id="allowed-type-chip-row" style="${g.allowed_types_unlimited ? 'opacity:0.5; pointer-events:none;' : ''}">
                    ${g.allowed_types.map((t) => `<span class="admin-chip">.${esc(t)} <button data-admin-action="remove-type-chip" data-type="${esc(t)}">×</button></span>`).join('')}
                </div>
                <div class="chip-add-row" style="${g.allowed_types_unlimited ? 'opacity:0.5; pointer-events:none;' : ''}">
                    <input class="admin-input filetype-input" id="new-type-chip" placeholder="${I18n.t("Add file type... e.g. .webp")}" ${g.allowed_types_unlimited ? 'disabled' : ''}>
                    <span class="enter-hint">↵</span>
                </div>
            </div>
        `;
    }

    function renderEmailTab() {
        const e = state.settingsDraft.email;
        return `
            <div style="margin-bottom: 24px;">
                <h3 style="font-size: 18px; color: #202124; margin: 0 0 8px 0;">${I18n.t("Email Configuration")}</h3>
                <p style="color: #5F6368; font-size: 14px; margin: 0;">${I18n.t("Configure your SMTP server to allow ShareBox to send invites and notifications.")}</p>
            </div>
            <div class="settings-grid">
                <div class="admin-form-group">
                    <label>${I18n.t("SMTP Server")}</label>
                    <input class="admin-input" data-setting="email.smtp_server" placeholder="smtp.example.com" value="${esc(e.smtp_server)}">
                </div>
                <div class="admin-form-group">
                    <label>${I18n.t("Port")}</label>
                    <input class="admin-input" type="number" placeholder="587" data-setting="email.smtp_port" value="${esc(e.smtp_port)}">
                </div>
                <div class="admin-form-group">
                    <label>${I18n.t("Username")}</label>
                    <input class="admin-input" data-setting="email.smtp_user" placeholder="user@example.com" value="${esc(e.smtp_user)}">
                </div>
                <div class="admin-form-group">
                    <label>${I18n.t("Password")}</label>
                    <input class="admin-input" type="password" data-setting="email.smtp_pass" placeholder="••••••••" value="${esc(e.smtp_pass)}">
                </div>
                <div class="admin-form-group">
                    <label>${I18n.t("From Address")}</label>
                    <input class="admin-input" data-setting="email.from_address" placeholder="noreply@example.com" value="${esc(e.from_address)}">
                </div>
                <div class="admin-form-group">
                    <label>${I18n.t("From Name")}</label>
                    <input class="admin-input" data-setting="email.from_name" placeholder="ShareBox" value="${esc(e.from_name)}">
                </div>
            </div>
            
            <div style="margin-top: 24px; padding-top: 24px; border-top: 1px solid #E8EAED;">
                <label class="live-toggle" style="display: inline-flex; align-items: center; cursor: pointer; gap: 8px;">
                    <div style="position: relative;">
                        <input type="checkbox" data-setting="email.tls" ${e.tls ? 'checked' : ''} style="width: 18px; height: 18px;">
                    </div>
                    <span style="font-weight: 500; color: #3C4043;">${I18n.t("Require TLS encryption (recommended)")}</span>
                </label>
            </div>

            <div style="margin-top: 24px; background: #F8F9FA; border-radius: 8px; padding: 20px; border: 1px solid #E8EAED;">
                <h4 style="margin: 0 0 12px 0; font-size: 14px; color: #202124;">${I18n.t("Test Configuration")}</h4>
                <div class="chip-add-row" style="display: flex; gap: 12px;">
                    <input class="admin-input filetype-input" style="flex: 1; max-width: 300px; background: white;" id="test-email-input" placeholder="test@domain.com">
                    <button class="gd-btn-primary" data-admin-action="send-test-email">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style="margin-right: 6px;"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
                        ${I18n.t("Send Test Email")}
                    </button>
                </div>
                <div id="test-email-result" style="margin-top: 12px; font-size: 13px; display: none;"></div>
            </div>
        `;
    }

    function renderStorageTab() {
        const s = state.settingsDraft.storage;
        return `
            <div class="settings-grid">
                <div class="admin-form-group">
                    <label>${I18n.t("Data directory")}</label>
                    <input class="admin-input" data-setting="storage.data_directory" value="${esc(s.data_directory)}">
                </div>
                <div class="admin-form-group">
                    <label>${I18n.t("Total capacity limit (GB)")}</label>
                    <input class="admin-input" type="number" min="1" data-setting="storage.total_capacity_gb" value="${esc(s.total_capacity_gb)}">
                </div>
                <div class="admin-form-group">
                    <label>${I18n.t("Trash auto-empty")}</label>
                    <select class="admin-input" data-setting="storage.trash_auto_empty">
                        ${[['never', I18n.t("Never")], ['7', I18n.t("7 days")], ['30', I18n.t("30 days")], ['90', I18n.t("90 days")]].map(([v, l]) => `<option value="${v}" ${String(s.trash_auto_empty) === v ? 'selected' : ''}>${l}</option>`).join('')}
                    </select>
                </div>
                <div class="admin-form-group">
                    <label>${I18n.t("Keep last versions")}</label>
                    <input class="admin-input" type="number" min="1" data-setting="storage.keep_versions" value="${esc(s.keep_versions)}">
                </div>
            </div>
            <label class="live-toggle">
                <input type="checkbox" data-setting="storage.versioning" ${s.versioning ? 'checked' : ''}> ${I18n.t("Versioning enabled")}
            </label>
        `;
    }

    function renderBackupTab() {
        const b = state.settingsDraft.backup;
        const backups = state.backups || [];
        return `
            <p class="settings-hint" style="margin:0 0 12px; color:#5f6368; font-size:13px;">${I18n.t("Settings backup — exports admin settings JSON only (not database or file blobs).")}</p>
            <div class="backup-top-row">
                <button class="gd-btn-primary" data-admin-action="run-backup-now">${I18n.t("Create settings backup")}</button>
                <div class="backup-progress"><span id="backup-progress-fill"></span></div>
            </div>
            <div class="backup-form-grid">
                <div class="admin-form-group backup-location-group">
                    <label>${I18n.t("Backup location")}</label>
                    <input class="admin-input" data-setting="backup.location" value="${esc(b.location)}">
                </div>
                <div class="admin-form-group">
                    <label>${I18n.t("Schedule")}</label>
                    <select class="admin-input" data-setting="backup.schedule">
                        ${['daily', 'weekly', 'monthly'].map((x) => `<option value="${x}" ${b.schedule === x ? 'selected' : ''}>${I18n.label(x, x[0].toUpperCase() + x.slice(1))}</option>`).join('')}
                    </select>
                </div>
                <div class="admin-form-group">
                    <label>${I18n.t("Time")}</label>
                    <input class="admin-input" type="time" data-setting="backup.time" value="${esc(b.time)}">
                </div>
            </div>
            <label class="live-toggle">
                <input type="checkbox" data-setting="backup.auto_backup" ${b.auto_backup ? 'checked' : ''}> ${I18n.t("Auto backup")}
            </label>
            <div class="admin-table-wrap">
                <table class="admin-table">
                    <thead><tr><th>${I18n.t("Date")}</th><th>${I18n.t("Size")}</th><th></th></tr></thead>
                    <tbody>
                        ${backups.map((h) => `
                            <tr>
                                <td>${Components.formatAbsoluteDate(h.created_at)}</td>
                                <td>${Components.formatSize(h.size)}</td>
                                <td>
                                    <div class="backup-row-actions">
                                        <button class="gd-btn-outline" data-admin-action="backup-download" data-backup-filename="${esc(h.filename)}">${I18n.t("Download")}</button>
                                        <button class="gd-btn-outline" data-admin-action="backup-restore" data-backup-filename="${esc(h.filename)}">${I18n.t("Restore settings")}</button>
                                        <button class="danger-outline-btn" data-admin-action="backup-delete" data-backup-filename="${esc(h.filename)}">${I18n.t("Delete")}</button>
                                    </div>
                                </td>
                            </tr>
                        `).join('') || `<tr><td colspan="3" class="admin-empty-row">${I18n.t("No backups yet")}</td></tr>`}
                    </tbody>
                </table>
            </div>
        `;
    }


    function renderDangerTab() {
        return `
            <div class="danger-zone">
                <h4>${I18n.t("Danger Zone")}</h4>
                <p>${I18n.t("These actions cannot be undone.")}</p>
                <div class="danger-actions">
                    <button class="danger-outline-btn" data-admin-action="danger-clear-trash">${I18n.t("Clear all trash")}</button>
                    <button class="danger-outline-btn" data-admin-action="danger-reset-sessions">${I18n.t("Reset all user sessions")}</button>
                    <input class="admin-input" id="danger-confirm-input" placeholder="${I18n.t("Type WIPE to enable")}">
                    <button class="danger-outline-btn" id="danger-wipe-btn" data-admin-action="danger-wipe-data" disabled>${I18n.t("Wipe all data")}</button>
                </div>
            </div>
        `;
    }

    function groupDraftFromServer() {
        state.groupDraft = (state.groups || []).map((g) => ({
            id: g.id,
            name: g.name || '',
            description: g.description || '',
            permissions: Array.isArray(g.permissions) ? [...g.permissions] : [],
            user_count: Number(g.user_count || 0),
        }));
        state.groupsDirty = false;
    }

    function renderGroupsSection() {
        const cards = state.groupDraft.map((g, i) => `
            <div class="ad-group-card">
                <div class="ad-group-head">
                    <input class="ad-group-name gd-input" data-group-index="${i}" data-group-field="name" value="${esc(g.name)}" placeholder="组名">
                    ${g.id === 'default-group' ? '<span class="ad-badge">默认组</span>' : ''}
                    <span class="ad-badge ad-badge-quiet">${g.user_count || 0} 位成员</span>
                    <span class="ad-group-spacer"></span>
                    ${g.id === 'default-group' ? '' : `<button class="gd-btn-outline" data-admin-action="group-remove" data-index="${i}">删除</button>`}
                </div>
                <input class="ad-group-desc gd-input" data-group-index="${i}" data-group-field="description" value="${esc(g.description)}" placeholder="说明（可选），例如：只读资料的同事">
                <div class="ad-cap-row">
                    ${CAPABILITIES.map((cap) => `
                        <label class="ad-cap">
                            <input type="checkbox" data-group-index="${i}" data-group-field="permissions" value="${cap}" ${g.permissions.includes(cap) ? 'checked' : ''}>
                            <span>${esc(CAPABILITY_LABELS[cap] || cap)}</span>
                        </label>`).join('')}
                </div>
            </div>
        `).join('');

        return `
            <div class="ad-wrap">
                <div class="ad-head">
                    <div>
                        <p class="ad-note">组里的权限会被组内全部用户继承；要给某个人单独加开，到「用户」页为该账号追加额外权限（只会在组权限上叠加，不会减少）。</p>
                    </div>
                    <button class="gd-btn-primary" data-admin-action="group-add">新建用户组</button>
                </div>

                <div class="ad-group-list">
                    ${cards || '<div class="ad-empty">还没有用户组，点「新建用户组」开始。</div>'}
                </div>

                <div class="ad-foot">
                    <button class="gd-btn-primary" id="groups-save-btn" data-admin-action="group-save" ${state.groupsDirty ? '' : 'disabled'}>保存用户组</button>
                    <span class="ad-note">新用户默认加入「默认用户组」；删除某个组时，组内成员会回到默认组。</span>
                </div>
            </div>
        `;
    }

    function renderSettingsSection() {
        const cu = getCurrentUser();
        let savedPhoto = localStorage.getItem('fd_profile_photo');
        if (!savedPhoto) {
            try {
                const prefs = JSON.parse(localStorage.getItem('fd_user_prefs') || '{}');
                if (prefs.profileAvatar) savedPhoto = prefs.profileAvatar;
            } catch (e) {}
        }
        savedPhoto = savedPhoto || cu.avatar_url;

        const avatarHtml = savedPhoto 
            ? `<img src="${esc(savedPhoto)}" style="width:100%; height:100%; border-radius:50%; object-fit:cover;">`
            : esc(initials(cu.username || cu.email || 'A'));

        const tabs = [
            { id: 'general',    label: I18n.t("General"),       icon: '<path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.06-.94l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.488.488 0 00-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 00-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.06.94l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .43-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.49-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/>' },
            { id: 'email',      label: I18n.t("Email Server"),  icon: '<path d="M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z"/>' },
            { id: 'storage',    label: I18n.t("Storage & Data"), icon: '<path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96z"/>' },
            { id: 'backup',     label: I18n.t("Backup"),         icon: '<path d="M19 12v7H5v-7H3v7c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2v-7h-2zm-6 .67l2.59-2.58L17 11.5l-5 5-5-5 1.41-1.41L11 12.67V3h2v9.67z"/>' },
            { id: 'danger',     label: I18n.t("Advanced"),       icon: '<path d="M15.73 3H8.27L3 8.27v7.46L8.27 21h7.46L21 15.73V8.27L15.73 3zM12 17.3c-.72 0-1.3-.58-1.3-1.3 0-.72.58-1.3 1.3-1.3.72 0 1.3.58 1.3 1.3 0 .72-.58 1.3-1.3 1.3zm1-4.3h-2V7h2v6z"/>' },
        ];

        const tabRenderers = {
            general:    renderGeneralTab,
            email:      renderEmailTab,
            storage:    renderStorageTab,
            backup:     renderBackupTab,
            danger:     renderDangerTab,
        };
        const actTabHtml = (tabRenderers[state.settingsTab] || renderGeneralTab)();

        const hasErrors = Object.keys(state.settingsErrors || {}).length > 0;
        const showSaved = !state.settingsDirty && state.settingsSavedUntil > Date.now();

        return `
            <div class="gd-storage-container" style="max-width: 900px;">
                <div class="gd-card" style="margin-bottom: 24px; display: flex; align-items: center; gap: 20px; padding: 24px; background: linear-gradient(135deg, rgba(26,115,232,0.05), rgba(124,92,252,0.05)); border-radius: 12px; border: 1px solid rgba(26,115,232,0.1);">
                    <div class="gd-avatar" style="width: 80px; height: 80px; font-size: 32px; background: linear-gradient(135deg, #1A73E8, #7C5CFC); color: white; border: 4px solid white; box-shadow: 0 4px 12px rgba(26,115,232,0.2);">${avatarHtml}</div>
                    <div style="flex: 1;">
                        <h2 style="margin: 0 0 4px 0; font-size: 24px; font-weight: 600; color: #202124;">${esc(getCurrentUser().username || I18n.t("Administrator"))}</h2>
                        <div style="display: flex; gap: 12px; color: #5F6368; font-size: 14px;">
                            <span style="display: flex; align-items: center; gap: 4px;"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z"/></svg>${esc(getCurrentUser().email || 'admin@sharebox.local')}</span>
                            <span style="display: flex; align-items: center; gap: 4px;"><span style="width: 8px; height: 8px; border-radius: 50%; background: #188038;"></span> ${I18n.t("System Admin")}</span>
                        </div>
                    </div>
                </div>

                <div class="gd-tabs">
                    ${tabs.map((t) => `
                        <button class="gd-tab-btn ${state.settingsTab === t.id ? 'active' : ''}" data-admin-action="switch-settings-tab" data-tab="${t.id}">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" style="margin-right:8px;">${t.icon}</svg>
                            ${t.label}
                        </button>
                    `).join('')}
                </div>

                <div class="gd-card gd-settings-pane" style="margin-top: 24px; padding-bottom: 72px; position: relative; min-height: 400px;">
                    ${actTabHtml}
                    ${state.settingsTab !== 'danger' ? `
                    <div class="settings-action-bar">
                        ${hasErrors ? `<span class="settings-status-error">${I18n.t("Please fix the errors above.")}</span>` : ''}
                        ${state.settingsDirty ? `<span class="settings-status-unsaved">${I18n.t("Unsaved changes")}</span>` : ''}
                        ${showSaved ? `<span class="settings-status-saved"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg> ${I18n.t("Saved")}</span>` : ''}
                        <button class="gd-btn-outline" data-admin-action="cancel-settings" ${!state.settingsDirty ? 'disabled' : ''}>${I18n.t("Cancel")}</button>
                        <button class="gd-btn-primary" data-admin-action="save-settings" ${!state.settingsDirty || hasErrors ? 'disabled' : ''}>${I18n.t("Save changes")}</button>
                    </div>
                    ` : ''}
                </div>
            </div>
        `;
    }

    // ---- Public shared directories and the runtime config file ----

    async function loadSystemConfig() {
        try {
            const res = await API.admin.systemConfig();
            state.systemConfig = res || null;
            state.mountsDraft = clone(Array.isArray(res?.mounts) ? res.mounts : []);
            state.systemDirty = false;
        } catch (err) {
            state.systemConfig = null;
            state.mountsDraft = [];
            state.systemDirty = false;
        }
    }

    function publicShareURL() {
        const base = String(state.systemConfig?.site_url || window.location.origin).replace(/\/+$/, '');
        return `${base}/public`;
    }

    function updateSystemStatus() {
        const status = document.getElementById('system-config-status');
        if (status) status.textContent = state.systemDirty ? '有未保存的更改' : '';
        const btn = document.getElementById('system-save-btn');
        if (btn) btn.disabled = !state.systemDirty;
    }

    async function saveSystemConfig() {
        if (!state.systemConfig) return;
        const port = Number(state.systemConfig.port) || 0;
        try {
            const res = await API.admin.saveSystemConfig({ port, mounts: state.mountsDraft });
            state.systemConfig = { ...state.systemConfig, port: res?.port || port, mounts: res?.mounts || [] };
            state.mountsDraft = clone(Array.isArray(res?.mounts) ? res.mounts : []);
            state.systemDirty = false;
            Components.toast(res?.restart_required ? '配置已保存，重启服务后新端口生效' : '配置已保存', 'success');
            renderSection();
        } catch (err) {
            Components.toast(`保存失败：${err.message}`, 'error');
        }
    }

    function waitForServer(attempt) {
        fetch('/api/v1/health', { cache: 'no-store' })
            .then((res) => {
                if (res.ok) window.location.reload();
                else throw new Error('not ready');
            })
            .catch(() => {
                if (attempt < 90) setTimeout(() => waitForServer(attempt + 1), 1000);
            });
    }

    // 共享目录设置：两步式抽屉。
    //   第 1 步 —— 目录信息 + 游客（未登录）能做的操作 + 登录用户（全体 / 指定用户组 / 指定账号）能做的操作
    //   第 2 步 —— 摊开最终生效权限，并把自动补齐的项连同原因标出来
    // 数据只有一份：第 1 步的草稿 mountDraftView；结算走 computeMountGrants()，
    // 渲染只是把这两份数据画出来，读、算、存都不重复取值。
    let mountEditorIndex = -1;
    let mountDrawerBound = false;
    let mountStep = 1;
    let mountDraftView = null;
    let mountComputed = null;

    // 三个操作项是权限的最小单位。界面上只出现这三项，不出现 mode、visibility、
    // create_level、write_level 这类内部词，也不给人看名字。
    const MOUNT_OPS = [
        { key: 'see', label: '浏览 / 下载' },
        { key: 'upload', label: '上传 / 新建文件夹' },
        { key: 'deletes', label: '删除' },
    ];

    // 后端用四级档位表达「谁能做」。这里只在把草稿翻成挂载时换算，界面上不出现。
    const MOUNT_LEVEL_RANK = { none: 0, granted: 1, users: 2, visible: 3 };

    const MOUNT_DEFAULT_LABEL = '默认 / 全体登录用户';
    const MOUNT_GUEST_LABEL = '游客（未登录）';

    // 自动修复的几句原因，第 2 步与保存前的说明弹窗共用同一批字面。
    const MOUNT_INHERIT_NOTE = '登录用户默认继承游客权限';
    const MOUNT_DEFAULT_INHERIT_NOTE = '指定对象默认继承全体登录用户的权限';
    const MOUNT_PUBLIC_SEENOTE = '游客可以直接打开这个目录，登录用户自然也能看到';
    const MOUNT_USERS_SEENOTE = '全体登录用户都能打开这个目录';
    const MOUNT_MUSTSEE_NOTE = '能上传或删除的人必须先能浏览';
    const MOUNT_FLOOR_NOTE = '这一行是“地板”：勾上的权限所有登录用户都会有，下面给某个组收窄也收不回去。';
    const MOUNT_FLOOR_ACT = '改按组分配';
    const MOUNT_FLOOR_STEP2_NOTE = '「全体登录用户」这一行勾了上传或删除，所以所有登录用户都会有这两项，下面各对象的差异被它盖住了。想让不同用户组拿到不同权限，点「返回修改」，再把这一行收回成只浏览。';

    function emptyPerms() {
        return { see: false, upload: false, deletes: false };
    }

    function mergePerms(a, b) {
        return {
            see: Boolean((a && a.see) || (b && b.see)),
            upload: Boolean((a && a.upload) || (b && b.upload)),
            deletes: Boolean((a && a.deletes) || (b && b.deletes)),
        };
    }

    // 两条结构性从属关系，全库只在这里实现：能删除的人必然能上传，能上传的人必然能浏览。
    // 读、算、存都过这一道闸，界面上不会出现自相矛盾的勾选组合。
    function closePerms(perms) {
        const out = {
            see: Boolean(perms && perms.see),
            upload: Boolean(perms && perms.upload),
            deletes: Boolean(perms && perms.deletes),
        };
        if (out.deletes) out.upload = true;
        if (out.upload || out.deletes) out.see = true;
        return out;
    }

    function permsKeys(perms) {
        return MOUNT_OPS.filter((op) => Boolean(perms && perms[op.key])).map((op) => op.key);
    }

    function permsLabels(perms) {
        return MOUNT_OPS.filter((op) => Boolean(perms && perms[op.key])).map((op) => op.label);
    }

    function permsFromKeys(keys) {
        const list = Array.isArray(keys) ? keys : [];
        const out = emptyPerms();
        MOUNT_OPS.forEach((op) => {
            if (list.includes(op.key)) out[op.key] = true;
        });
        return closePerms(out);
    }

    function permsText(perms) {
        const labels = permsLabels(perms);
        return labels.length ? labels.join('、') : '无任何权限';
    }

    function permKeysText(keys) {
        const labels = permsLabels(permsFromKeys(keys));
        return labels.length ? labels.join('、') : '无任何权限';
    }

    // 同一批人会有很多次被并进来的机会（上传名单、删除名单、可见名单），只留第一次。
    function uniq(list) {
        const seen = new Set();
        const out = [];
        (list || []).forEach((raw) => {
            const key = String(raw || '');
            if (!key || seen.has(key)) return;
            seen.add(key);
            out.push(key);
        });
        return out;
    }

    function userRecordOf(userId) {
        const id = String(userId || '');
        return (state.users || []).find((u) => String(u.id || '') === id) || null;
    }

    function userLabelOf(userId) {
        const u = userRecordOf(userId);
        if (!u) return String(userId || '');
        return u.username || u.email || u.id;
    }

    function groupLabelOf(groupId) {
        const id = String(groupId || '');
        const g = (state.groups || []).find((x) => String(x.id || '') === id);
        return g ? (g.name || id) : id;
    }

    function groupMemberIDs(groupId) {
        const id = String(groupId || '');
        return (state.users || [])
            .filter((u) => String(u.group_id || '') === id)
            .map((u) => String(u.id || ''));
    }

    function newSubject(kind, id) {
        const perms = emptyPerms();
        return {
            key: `${kind}:${String(id || '')}`,
            kind: kind,
            id: String(id || ''),
            name: kind === 'group' ? groupLabelOf(id) : userLabelOf(id),
            see: perms.see,
            upload: perms.upload,
            deletes: perms.deletes,
        };
    }

    function defaultSubject(perms) {
        const p = closePerms(perms);
        return {
            key: 'default',
            kind: 'default',
            id: '',
            name: MOUNT_DEFAULT_LABEL,
            see: p.see,
            upload: p.upload,
            deletes: p.deletes,
        };
    }

    function subjectLabel(s) {
        if (!s) return '';
        if (s.kind === 'guest') return MOUNT_GUEST_LABEL;
        if (s.kind === 'default') return MOUNT_DEFAULT_LABEL;
        if (s.kind === 'group') return `用户组 · ${s.name || groupLabelOf(s.id)}`;
        return `账号 · ${s.name || userLabelOf(s.id)}`;
    }

    function newMountDraft() {
        return {
            id: '',
            name: '',
            path: '',
            enabled: true,
            // 新建时不给游客任何权限：挂载一个目录先只对登录用户开放，
            // 要公开得自己勾「游客（未登录）」那一行。这一行不勾时，
            // 折出来的 visibility 是 users，匿名访客看不到也探测不到。
            guest: { see: false, upload: false, deletes: false },
            users: [defaultSubject({ see: true })],
        };
    }

    // 旧配置那套 mode / visibility / create_level / write_level 加四份名单，折回
    // 「游客 + 每个对象的三个操作项」。有名单就当「指定」，没档位就按名单推断。
    function mountLevelOf(raw, hasList) {
        const s = String(raw || '');
        if (s === 'none' || s === 'users' || s === 'granted') return s;
        if (s === 'visible' || s === 'anyone') return 'visible';
        return hasList ? 'granted' : 'visible';
    }

    function mountToDraft(src) {
        const m = src || {};
        const mode = String(m.mode || 'ro');
        const vis = String(m.visibility || 'public');
        const rw = mode === 'rw';
        const createGroups = Array.isArray(m.create_groups) ? m.create_groups.map(String) : [];
        const createUsers = Array.isArray(m.create_users) ? m.create_users.map(String) : [];
        const writeGroups = Array.isArray(m.write_groups) ? m.write_groups.map(String) : [];
        const writeUsers = Array.isArray(m.write_users) ? m.write_users.map(String) : [];
        const userIds = Array.isArray(m.user_ids) ? m.user_ids.map(String) : [];
        // 没写档位时按名单推断，规则与后端一致：上传名单和删除名单都算「指定」。
        const rawCreate = rw ? mountLevelOf(m.create_level, (createGroups.length + createUsers.length + writeGroups.length + writeUsers.length) > 0) : 'none';
        const writeLevel = rw ? mountLevelOf(m.write_level, (writeGroups.length + writeUsers.length) > 0) : 'none';
        // 后端存盘时会把上传档抬到不低于删除档（能删的人必然能传），这里先照同一规则对齐，
        // 免得旧配置一进弹窗就凭空长出一条「自动修复」。
        const createLevel = (MOUNT_LEVEL_RANK[rawCreate] || 0) < (MOUNT_LEVEL_RANK[writeLevel] || 0)
            ? writeLevel
            : rawCreate;

        const guest = closePerms({
            see: vis === 'public',
            upload: rw && createLevel === 'visible',
            deletes: rw && writeLevel === 'visible',
        });

        const users = [defaultSubject({
            see: vis !== 'restricted',
            upload: rw && createLevel === 'users',
            deletes: rw && writeLevel === 'users',
        })];

        uniq(createGroups.concat(writeGroups)).forEach((groupId) => {
            const upload = (createLevel === 'granted' && createGroups.includes(groupId))
                || (writeLevel === 'granted' && writeGroups.includes(groupId));
            const deletes = writeLevel === 'granted' && writeGroups.includes(groupId);
            const see = vis !== 'restricted'
                ? true
                : (upload || deletes || groupMemberIDs(groupId).some((uid) => userIds.includes(uid)));
            const p = closePerms({ see: see, upload: upload, deletes: deletes });
            const subject = newSubject('group', groupId);
            subject.see = p.see;
            subject.upload = p.upload;
            subject.deletes = p.deletes;
            users.push(subject);
        });

        uniq(createUsers.concat(writeUsers).concat(vis === 'restricted' ? userIds : [])).forEach((userId) => {
            const upload = (createLevel === 'granted' && createUsers.includes(userId))
                || (writeLevel === 'granted' && writeUsers.includes(userId));
            const deletes = writeLevel === 'granted' && writeUsers.includes(userId);
            const see = vis !== 'restricted'
                ? true
                : (userIds.includes(userId) || upload || deletes);
            // 「仅指定对象可见」里，既不在可见名单、也没有任何写权限的旧条目是没人能用的残渣，不搬到界面上。
            if (vis === 'restricted' && !see) return;
            const p = closePerms({ see: see, upload: upload, deletes: deletes });
            const subject = newSubject('user', userId);
            subject.see = p.see;
            subject.upload = p.upload;
            subject.deletes = p.deletes;
            users.push(subject);
        });

        return {
            id: String(m.id || ''),
            name: String(m.name || ''),
            path: String(m.path || ''),
            enabled: m.enabled === false ? false : true,
            guest: guest,
            users: users,
        };
    }

    function mountStep1Mounted() {
        return Boolean(document.getElementById('md-guest-sect'));
    }

    function readMountPerms(scope) {
        const perms = emptyPerms();
        Array.from(document.querySelectorAll('input[data-perm-scope]')).forEach((el) => {
            if (el.getAttribute('data-perm-scope') !== scope) return;
            if (!el.checked) return;
            const op = el.getAttribute('data-perm-op') || '';
            if (op) perms[op] = true;
        });
        return closePerms(perms);
    }

    // 第 1 步的草稿：输入框在就现读，不在（已经翻到第 2 步）就交回内存里那份快照。
    function readMountDraft() {
        const base = mountDraftView ? clone(mountDraftView) : newMountDraft();
        if (!mountStep1Mounted()) return base;

        const nameEl = document.getElementById('md-name');
        const pathEl = document.getElementById('md-path');
        const enabledEl = document.getElementById('md-enabled');
        if (nameEl) base.name = String(nameEl.value || '').trim();
        if (pathEl) base.path = String(pathEl.value || '').trim();
        if (enabledEl) base.enabled = Boolean(enabledEl.checked);

        const prevUsers = Array.isArray(base.users) ? base.users : [];
        const hasDefault = prevUsers.some((s) => s.kind === 'default');
        const userRows = hasDefault ? prevUsers : [defaultSubject(emptyPerms())].concat(prevUsers);

        base.guest = readMountPerms('guest');
        base.users = userRows.map((s) => {
            const perms = readMountPerms(s.key);
            return {
                key: s.key,
                kind: s.kind,
                id: s.id,
                name: s.name,
                see: perms.see,
                upload: perms.upload,
                deletes: perms.deletes,
            };
        });
        return base;
    }

    // 结算最终生效权限，并顺手做自动修复。
    // 硬规则有两条：
    //   1. 登录用户必须包含游客的全部权限；
    //   2. 指定对象必须包含「全体登录用户」的权限 —— 后端那套单调档位表达不了
    //      「全体能上传、某人不能上传」，差额只能补到某个方向上。
    // 规则 2 意味着一件事：**「全体登录用户」这一行是地板**。它勾了上传，所有登录用户
    // 就都能上传，界面上再怎么给某个组收窄也收不回去。所以想让不同组拿到不同权限，
    // 必须把这一行收回成只浏览，再由各个组 / 账号各自分配 —— 界面上给了「改按组分配」
    // 一键操作（mountNarrowDefault），并把这件事明确写进第 2 步的提示里。
    // 另外两条是后端语义的回声：可见范围一旦落在「任何人」或「登录用户」上，
    // 个别对象就收不回浏览权限；能上传或删除的人必须能浏览。
    // 所有差额一律补上并记账，第 2 步与保存前的说明弹窗都拿这份账本告诉用户。
    function computeMountGrants(draft) {
        const src = draft || newMountDraft();
        const guestSrc = src.guest || emptyPerms();
        const guest = closePerms({ see: guestSrc.see, upload: guestSrc.upload, deletes: guestSrc.deletes });
        const usersSrc = Array.isArray(src.users) ? src.users : [];
        const defaultSrc = usersSrc.find((s) => s.kind === 'default') || {};
        const defaultOwn = closePerms({ see: defaultSrc.see, upload: defaultSrc.upload, deletes: defaultSrc.deletes });

        const subjects = [];
        const fixItems = [];

        subjects.push({
            key: 'guest',
            kind: 'guest',
            id: '',
            name: '',
            label: MOUNT_GUEST_LABEL,
            own: { ...guest },
            effective: { ...guest },
            added: [],
            reasons: [],
        });

        const defaultEffective = closePerms(mergePerms(defaultOwn, guest));
        const defaultAdded = permsKeys(defaultEffective).filter((k) => !defaultOwn[k]);
        subjects.push({
            key: 'default',
            kind: 'default',
            id: '',
            name: MOUNT_DEFAULT_LABEL,
            label: MOUNT_DEFAULT_LABEL,
            own: defaultOwn,
            effective: defaultEffective,
            added: defaultAdded,
            reasons: defaultAdded.length ? [MOUNT_INHERIT_NOTE] : [],
        });
        if (defaultAdded.length) {
            fixItems.push({
                key: 'default',
                label: MOUNT_DEFAULT_LABEL,
                added: defaultAdded,
                addedLabels: permsLabels(permsFromKeys(defaultAdded)),
                effective: defaultEffective,
                reason: MOUNT_INHERIT_NOTE,
            });
        }

        usersSrc.filter((s) => s.kind === 'group' || s.kind === 'user').forEach((row) => {
            const own = closePerms({ see: row.see, upload: row.upload, deletes: row.deletes });
            const effective = closePerms(mergePerms(own, defaultEffective));
            const added = permsKeys(effective).filter((k) => !own[k]);
            const reasons = [];
            if (added.some((k) => guest[k])) reasons.push(MOUNT_INHERIT_NOTE);
            if (added.some((k) => !guest[k] && defaultEffective[k])) reasons.push(MOUNT_DEFAULT_INHERIT_NOTE);
            subjects.push({
                key: row.key,
                kind: row.kind,
                id: row.id,
                name: row.name,
                label: subjectLabel(row),
                own: own,
                effective: effective,
                added: added,
                reasons: reasons,
            });
            if (added.length) {
                fixItems.push({
                    key: row.key,
                    label: subjectLabel(row),
                    added: added,
                    addedLabels: permsLabels(permsFromKeys(added)),
                    effective: effective,
                    reason: reasons.join('；'),
                });
            }
        });

        const specifics = subjects.filter((s) => s.kind === 'group' || s.kind === 'user');
        const anySpec = (k) => specifics.some((s) => s.effective[k]);
        // 可见范围只有三档：游客能看就是「任何人」；全体登录用户能看才是「登录用户」；
        // 只剩个别对象能看时必须落「指定用户 / 用户组」，否则后端会把目录放开给所有登录用户。
        const seeLevel = guest.see ? 'public' : (defaultEffective.see ? 'users' : 'restricted');

        if (seeLevel !== 'restricted') {
            subjects.forEach((s) => {
                if (s.kind === 'guest' || s.effective.see) return;
                const added = s.added.includes('see') ? s.added : s.added.concat(['see']);
                const effective = { ...s.effective, see: true };
                const reason = (effective.upload || effective.deletes)
                    ? MOUNT_MUSTSEE_NOTE
                    : (seeLevel === 'public' ? MOUNT_PUBLIC_SEENOTE : MOUNT_USERS_SEENOTE);
                s.effective = effective;
                s.added = added;
                s.reasons = s.reasons.concat([reason]);
                const existing = fixItems.find((f) => f.key === s.key);
                if (existing) {
                    existing.effective = effective;
                    existing.added = added;
                    existing.addedLabels = permsLabels(permsFromKeys(added));
                    existing.reason = s.reasons.join('；');
                } else {
                    fixItems.push({
                        key: s.key,
                        label: s.label,
                        added: added,
                        addedLabels: permsLabels(permsFromKeys(added)),
                        effective: effective,
                        reason: s.reasons.join('；'),
                    });
                }
            });
        }

        const withPerm = (key) => subjects.filter((s) => s.effective[key]);
        const groupsWith = (key) => withPerm(key).filter((s) => s.kind === 'group').map((s) => s.id);
        const usersWith = (key) => withPerm(key).filter((s) => s.kind === 'user').map((s) => s.id);

        // 三档落地：任何人 -> 登录用户 -> 只有名单里的人。
        const createLevel = guest.upload
            ? 'visible'
            : (defaultEffective.upload ? 'users' : (anySpec('upload') ? 'granted' : 'none'));
        const writeLevel = guest.deletes
            ? 'visible'
            : (defaultEffective.deletes ? 'users' : (anySpec('deletes') ? 'granted' : 'none'));
        const createGroups = createLevel === 'granted' ? groupsWith('upload') : [];
        const createUsers = createLevel === 'granted' ? usersWith('upload') : [];
        const writeGroups = writeLevel === 'granted' ? groupsWith('deletes') : [];
        const writeUsers = writeLevel === 'granted' ? usersWith('deletes') : [];

        let userIds = [];
        if (seeLevel === 'restricted') {
            const visibleUsers = new Set();
            specifics.forEach((s) => {
                if (!s.effective.see) return;
                if (s.kind === 'user') visibleUsers.add(s.id);
                else groupMemberIDs(s.id).forEach((uid) => visibleUsers.add(uid));
            });
            userIds = Array.from(visibleUsers);
        }

        const writable = createLevel !== 'none' || writeLevel !== 'none';
        const mount = {
            id: String(src.id || ''),
            name: String(src.name || ''),
            path: String(src.path || ''),
            mode: writable ? 'rw' : 'ro',
            visibility: seeLevel,
            enabled: src.enabled !== false,
            create_level: createLevel,
            write_level: writeLevel,
            user_ids: userIds,
            create_groups: createGroups,
            create_users: createUsers,
            write_groups: writeGroups,
            write_users: writeUsers,
        };

        return {
            subjects: subjects,
            fixItems: fixItems,
            mount: mount,
            seeLevel: seeLevel,
            createLevel: createLevel,
            writeLevel: writeLevel,
            writable: writable,
            anyoneSees: subjects.some((s) => s.effective.see),
            guest: guest,
            defaultEffective: defaultEffective,
            // 「全体登录用户」这一行勾了上传或删除，就是地板过宽：所有登录用户都会拿到，
            // 没法给某个组单独收窄。第 2 步据此提示「改按组分配」。
            floorWide: Boolean(defaultEffective.upload || defaultEffective.deletes),
        };
    }

    // 把「全体登录用户」收回成只浏览，让各个用户组 / 账号各自分配上传与删除。
    // 这是给「一部分人只上传、另一部分人上传+删除」解开地板的操作：可见性不动，
    // 只把上传与删除收掉，否则游客没权限时这一行会被一起清零，变成没人能看。
    function mountNarrowDefault() {
        const draft = readMountDraft();
        draft.users = (draft.users || []).map((s) => {
            if (s.kind !== 'default') return s;
            return {
                ...s,
                see: true,
                upload: false,
                deletes: false,
            };
        });
        mountDraftView = draft;
        renderMountStep1();
    }

    // ---- 抽屉外壳 ----

    function bindMountDrawer() {
        if (mountDrawerBound) return;
        mountDrawerBound = true;

        document.getElementById('mount-drawer-close')?.addEventListener('click', () => closeMountDrawer());
        document.getElementById('mount-drawer-cancel')?.addEventListener('click', () => mountFooterSecondary());
        document.getElementById('mount-drawer-back')?.addEventListener('click', () => mountBackToStep1());
        document.getElementById('mount-drawer-save')?.addEventListener('click', () => mountFooterPrimary());
    }

    function openMountDrawer() {
        const wrap = document.getElementById('mount-drawer');
        if (!wrap) return;
        bindMountDrawer();
        wrap.classList.remove('hidden');
        document.getElementById('mount-drawer-scrim')?.classList.remove('hidden');
    }

    function closeMountDrawer() {
        document.getElementById('mount-drawer')?.classList.add('hidden');
        document.getElementById('mount-drawer-scrim')?.classList.add('hidden');
        mountStep = 1;
        mountDraftView = null;
        mountComputed = null;
        mountEditorIndex = -1;
    }

    // 页脚按钮是外壳里的固定节点，只改文案与动作，不重绑。
    function mountDrawerSetStep(step) {
        mountStep = step;
        const base = mountEditorIndex < 0 ? '添加共享目录' : '设置共享目录';
        const title = document.getElementById('mount-drawer-title');
        const cancel = document.getElementById('mount-drawer-cancel');
        const save = document.getElementById('mount-drawer-save');
        if (title) title.textContent = `${base}（第 ${step} 步 / 共 2 步）`;
        if (cancel) cancel.textContent = step === 1 ? '取消' : '返回修改';
        if (save) save.textContent = step === 1 ? '下一步：确认最终权限' : '确认保存';
    }

    function openMountEditor(index) {
        mountEditorIndex = index < 0 ? -1 : Number(index);
        mountDraftView = mountEditorIndex < 0
            ? newMountDraft()
            : mountToDraft(state.mountsDraft[mountEditorIndex] || {});
        mountComputed = null;
        openMountDrawer();
        renderMountStep1();
    }

    // ---- 第 1 步：目录信息 + 游客权限 + 登录用户权限 ----

    // 表格里的一格：列头已经写明是哪个操作，格子里只放一个勾选框。
    // 整格可点，勾上后整格淡蓝，看一行就知道这个对象拿到了哪几项。
    function tickCellHtml(scope, op, on) {
        return `<td class="md-ut-cell"><label class="md-tick"><input type="checkbox" data-perm-scope="${esc(scope)}" data-perm-op="${op}" ${on ? 'checked' : ''}></label></td>`;
    }

    // 游客与登录用户用的是同一张表：列头一样、勾选框一样，两个板块才看着一致。
    // 差异只在行：游客一行，登录用户是「全体 + 各组 + 各账号」若干行。
    function permTableHtml(rowHtml) {
        return `
                    <div class="md-ut-wrap">
                        <table class="md-utable">
                            <thead>
                                <tr>
                                    <th class="md-ut-name">对象</th>
                                    <th>浏览 / 下载</th>
                                    <th>上传 / 新建文件夹</th>
                                    <th>删除</th>
                                    <th class="md-ut-acts"></th>
                                </tr>
                            </thead>
                            <tbody>${rowHtml}</tbody>
                        </table>
                    </div>`;
    }

    // 游客那一行：一个对象、三个勾选框，和登录用户的每一行长得一样。
    function guestRowHtml(guest) {
        const p = closePerms(guest);
        return `
                                <tr class="md-ut-row" data-subject-key="guest">
                                    <td class="md-ut-name">
                                        <div class="md-ut-name-box">
                                            <span class="md-ut-name-text">未登录的访客</span>
                                            <span class="md-ut-kind">不需要账号</span>
                                        </div>
                                    </td>
                                    ${tickCellHtml('guest', 'see', p.see)}
                                    ${tickCellHtml('guest', 'upload', p.upload)}
                                    ${tickCellHtml('guest', 'deletes', p.deletes)}
                                    <td class="md-ut-acts"></td>
                                </tr>`;
    }

    // 一个指定对象（用户组 / 账号）在表里独占一行。
    // 组和账号不再并排成两栏，也不再各自堆一张卡：一行一个对象，纵向一眼扫完。
    function utRowHtml(s) {
        const isGroup = s.kind === 'group';
        const name = isGroup ? groupLabelOf(s.id) : userLabelOf(s.id);
        const face = String(name || '?').trim().slice(0, 2).toUpperCase();
        const kind = isGroup ? `${groupMemberIDs(s.id).length} 位成员` : '指定账号';
        const p = closePerms(s);
        return `
                <tr class="md-ut-row" data-subject-key="${esc(s.key)}">
                    <td class="md-ut-name">
                        <div class="md-ut-name-box">
                            <span class="md-subject-face${isGroup ? '' : ' is-user'}">${esc(face)}</span>
                            <span class="md-ut-name-text">${esc(name)}</span>
                            <span class="md-ut-kind">${esc(kind)}</span>
                        </div>
                    </td>
                    ${tickCellHtml(s.key, 'see', p.see)}
                    ${tickCellHtml(s.key, 'upload', p.upload)}
                    ${tickCellHtml(s.key, 'deletes', p.deletes)}
                    <td class="md-ut-acts">
                        <button type="button" class="md-subject-x" data-drawer-act="remove-subject" data-subject-key="${esc(s.key)}">移除</button>
                    </td>
                </tr>`;
    }

    // 登录用户的全部权限就这一张表：行是对象（全体登录用户 / 每个用户组 /
    // 每个指定账号），列是三个操作项。列头写清是哪个操作，格子里只有一个勾选框。
    function mountUsersTableHtml(draft, dflt, floarHtml) {
        const p = closePerms(dflt);
        const rows = (draft.users || []).filter((s) => s.kind !== 'default').map(utRowHtml).join('');
        return permTableHtml(`
                                <tr class="md-ut-row md-ut-default" data-subject-key="default">
                                    <td class="md-ut-name">
                                        <div class="md-ut-name-box">
                                            <span class="md-ut-name-text">${esc(MOUNT_DEFAULT_LABEL)}</span>
                                            <span class="md-ut-kind">所有已登录账号</span>
                                        </div>
                                    </td>
                                    ${tickCellHtml('default', 'see', p.see)}
                                    ${tickCellHtml('default', 'upload', p.upload)}
                                    ${tickCellHtml('default', 'deletes', p.deletes)}
                                    <td class="md-ut-acts"></td>
                                </tr>
                                <tr class="md-ut-floor-row"><td colspan="5">${floarHtml}</td></tr>
                                ${rows}`);
    }

    // ---- 添加指定对象：段落右上角两颗按钮 + 一个选人弹窗 ----
    // 不用「段落里挂两个下拉」：那样等于把清单摊在表单里，越长越乱。
    // 现在是点按钮开弹窗、在弹窗里点一条，选完由页脚的「添加」落进草稿。
    let mountPickKind = '';
    let mountPickId = '';

    function mountPickRowsHtml(kind) {
        const isGroup = kind !== 'user';
        const taken = new Set((Array.isArray(mountDraftView && mountDraftView.users) ? mountDraftView.users : []).map((s) => s.key));
        const all = isGroup ? (state.groups || []) : (state.users || []);
        const rows = all
            .filter((r) => !taken.has(`${isGroup ? 'group' : 'user'}:${String(r.id || '')}`))
            .map((r) => {
                const id = String(r.id || '');
                const name = isGroup ? (r.name || id) : userLabelOf(id);
                const face = String(name || '?').trim().slice(0, 2).toUpperCase();
                const meta = isGroup ? `${groupMemberIDs(id).length} 位已知成员` : (r.email || '单个账号');
                return `
                    <button type="button" class="md-pick" data-pick-kind="${isGroup ? 'group' : 'user'}" data-pick-id="${esc(id)}">
                        <span class="md-subject-face${isGroup ? '' : ' is-user'}">${esc(face)}</span>
                        <span class="md-pick-name">${esc(name)}</span>
                        <span class="md-pick-meta">${esc(meta)}</span>
                    </button>`;
            })
            .join('');
        if (!rows) {
            return `<div class="md-pick-empty">${isGroup ? '可用的用户组都已加入' : '可用的账号都已加入'}</div>`;
        }
        return `<div class="md-pick-list" id="md-pick-list">${rows}</div>`;
    }

    function openMountAddPicker(kind) {
        mountPickKind = kind === 'user' ? 'user' : 'group';
        mountPickId = '';
        const isGroup = mountPickKind === 'group';
        Components.showModal(isGroup ? '添加用户组' : '添加账号',
            `<div class="md-pick-note">${isGroup ? '点一个用户组，这个组里的所有成员都会按它那一行的权限执行。' : '点一个账号，只针对这一个人生效。'}</div>${mountPickRowsHtml(mountPickKind)}`,
            [
                { text: '取消' },
                { text: '添加', class: 'btn-primary', close: false, action: () => mountAddPicked() },
            ]);
        bindMountAddPicker();
    }

    function bindMountAddPicker() {
        const items = Array.from(document.querySelectorAll('[data-pick-id]'));
        items.forEach((btn) => {
            btn.addEventListener('click', (e) => {
                if (e && e.preventDefault) e.preventDefault();
                mountPickId = btn.getAttribute('data-pick-id');
                items.forEach((x) => {
                    if (x === btn) x.classList.add('on');
                    else x.classList.remove('on');
                });
            });
        });
    }

    // 弹窗里选中的那一条落进草稿：默认勾上「游客 + 全体登录用户」已有的权限，
    // 所见即所得，想收窄就在表里自己取消。
    function mountAddPicked() {
        const kind = mountPickKind === 'user' ? 'user' : 'group';
        if (!mountPickId) {
            Components.toast(kind === 'user' ? '先在列表里点一个账号' : '先在列表里点一个用户组', 'error');
            return;
        }
        const draft = readMountDraft();
        const key = `${kind}:${mountPickId}`;
        if ((draft.users || []).some((s) => s.key === key)) {
            Components.toast('这个对象已经在列表里了', 'info');
            Components.hideModal();
            return;
        }
        const dflt = draft.users.find((s) => s.kind === 'default') || defaultSubject(emptyPerms());
        const inherited = closePerms(mergePerms(draft.guest, dflt));
        const subject = newSubject(kind, mountPickId);
        subject.see = inherited.see;
        subject.upload = inherited.upload;
        subject.deletes = inherited.deletes;
        draft.users = (draft.users || []).concat([subject]);
        mountDraftView = draft;
        mountPickId = '';
        Components.hideModal();
        renderMountStep1();
    }

    function renderMountStep1() {
        const draft = mountDraftView || newMountDraft();
        mountDraftView = draft;
        const guest = closePerms(draft.guest);
        const dflt = draft.users.find((s) => s.kind === 'default') || defaultSubject(emptyPerms());

        // 「全体登录用户」勾了上传或删除，就等于给所有登录用户都发了这两项，下面
        // 再怎么勾也收不回去。这里直接把「改按组分配」摆出来，点一下就把这一行
        // 收回成游客那一档，让各个组 / 账号自己去分配。
        // 这块常驻，只切显隐：勾选联动只改勾选框、不重绘，靠 mountPermInputChanged
        // 顺手把这块的显示同步一下，免得提示要等下一次重绘才出现。
        const floarWide = Boolean(dflt.upload || dflt.deletes);
        const floarHtml = `
                <div class="md-floar${floarWide ? '' : ' hidden'}" id="md-floar">
                    <div class="md-floar-note">${MOUNT_FLOOR_NOTE}</div>
                    <button type="button" class="gd-btn-outline" data-drawer-act="narrow-default">${MOUNT_FLOOR_ACT}</button>
                </div>`;

        const body = `
            <div class="md-body">
                <div class="md-steps">
                    <span class="md-step on">1 · 基础信息与权限</span>
                    <span class="md-step">2 · 确认最终权限</span>
                </div>

                <div class="md-sect">
                    <div class="md-sect-head">
                        <div class="md-sect-title">目录信息</div>
                    </div>
                    <div class="md-row">
                        <label class="md-label" for="md-name">显示名称</label>
                        <input class="gd-input" id="md-name" value="${esc(draft.name)}" placeholder="例如：实验室资料">
                    </div>
                    <div class="md-row">
                        <label class="md-label" for="md-path">系统路径</label>
                        <input class="gd-input" id="md-path" value="${esc(draft.path)}" placeholder="例如：E:\\private_datasys">
                    </div>
                    <div class="md-row">
                        <label class="md-label">启用</label>
                        <label class="md-chip"><input type="checkbox" id="md-enabled" ${draft.enabled !== false ? 'checked' : ''}><span>允许访问</span></label>
                    </div>
                </div>

                <div class="md-sect md-sect-guest" id="md-guest-sect">
                    <div class="md-sect-head">
                        <div class="md-sect-title">${MOUNT_GUEST_LABEL}</div>
                        <div class="md-sect-note">未登录的人能做的操作。三项都不勾，等于游客完全看不到这个目录。</div>
                    </div>
                    ${permTableHtml(guestRowHtml(guest))}
                </div>

                <div class="md-sect">
                    <div class="md-sect-head md-sect-head-row">
                        <div class="md-sect-headtext">
                            <div class="md-sect-title">登录用户（自动包含游客权限）</div>
                            <div class="md-sect-note">一行一个对象，各自勾自己的操作项，互不影响。全体登录用户这一行是基础：它勾了的，所有人都拿到。</div>
                        </div>
                        <div class="md-sect-acts">
                            <button type="button" class="gd-btn-outline" data-drawer-act="add-group">＋ 添加用户组</button>
                            <button type="button" class="gd-btn-outline" data-drawer-act="add-user">＋ 添加账号</button>
                        </div>
                    </div>

                    ${mountUsersTableHtml(draft, dflt, floarHtml)}
                </div>
            </div>
        `;

        const host = document.getElementById('mount-drawer-body');
        if (host) host.innerHTML = body;
        mountDrawerSetStep(1);
        bindMountDrawerLive();
    }

    function bindMountDrawerLive() {
        Array.from(document.querySelectorAll('input[data-perm-scope]')).forEach((el) => {
            el.addEventListener('input', () => mountPermInputChanged(el));
            el.addEventListener('change', () => mountPermInputChanged(el));
        });
        Array.from(document.querySelectorAll('[data-drawer-act]')).forEach((btn) => {
            btn.addEventListener('click', (e) => {
                if (e && e.preventDefault) e.preventDefault();
                const act = btn.getAttribute('data-drawer-act');
                if (act === 'add-group' || act === 'add-user') {
                    openMountAddPicker(act === 'add-user' ? 'user' : 'group');
                    return;
                }
                if (act === 'narrow-default') {
                    mountNarrowDefault();
                    return;
                }
                if (act === 'remove-subject') {
                    mountRemoveSubject(btn.getAttribute('data-subject-key'));
                }
            });
        });
    }

    // 勾删除就顺手勾上传、勾上传就顺手勾浏览；反向取消时一并取消。
    // 只改同组其它节点的勾选状态，不重绘，免得刚绑上的监听被冲掉。
    // 勾选只改被联动的那几个勾选框，不重绘整块；
    // 「地板」提示是常驻的，顺手切一下它的显隐就够。
    function mountFloorNoteSync() {
        const box = document.getElementById('md-floar');
        if (!box) return;
        const all = Array.from(document.querySelectorAll('input[data-perm-scope]'));
        const widesome = (op) => {
            const el = all.find((x) => x.getAttribute('data-perm-scope') === 'default' && x.getAttribute('data-perm-op') === op);
            return Boolean(el && el.checked);
        };
        if (widesome('upload') || widesome('deletes')) box.classList.remove('hidden');
        else box.classList.add('hidden');
    }

    function mountPermInputChanged(el) {
        const op = el.getAttribute('data-perm-op') || '';
        const scope = el.getAttribute('data-perm-scope') || '';
        const all = Array.from(document.querySelectorAll('input[data-perm-scope]'));
        const sibling = (key) => all.find((x) => x.getAttribute('data-perm-scope') === scope && x.getAttribute('data-perm-op') === key);

        if (el.checked) {
            if (op === 'deletes') {
                const up = sibling('upload');
                if (up) up.checked = true;
            }
            if (op === 'deletes' || op === 'upload') {
                const see = sibling('see');
                if (see) see.checked = true;
            }
            mountFloorNoteSync();
            return;
        }
        if (op === 'upload') {
            const del = sibling('deletes');
            if (del) del.checked = false;
        }
        if (op === 'see') {
            const up = sibling('upload');
            const del = sibling('deletes');
            if (up) up.checked = false;
            if (del) del.checked = false;
        }
        mountFloorNoteSync();
    }

    function mountRemoveSubject(key) {
        const draft = readMountDraft();
        draft.users = (draft.users || []).filter((s) => s.kind === 'default' || s.key !== key);
        mountDraftView = draft;
        renderMountStep1();
    }

    // ---- 第 2 步：最终权限确认 ----

    function mountLevelText(computed) {
        const parts = [computed.mount.enabled === false ? '目录已停用' : '目录已启用'];
        parts.push(computed.writable ? '可写' : '只读（没有任何人能上传或删除）');
        if (computed.seeLevel === 'public') parts.push('游客可直接打开');
        else if (computed.seeLevel === 'users') parts.push('仅登录用户可打开');
        else if (computed.anyoneSees) parts.push('仅指定对象可打开');
        else parts.push('没有人能打开');
        return `目录状态：${parts.join(' · ')}`;
    }

    function mountFixListHtml(fixItems) {
        const rows = (fixItems || []).map((f) => `
            <li class="md-fix-item">
                <div class="md-fix-who">${esc(f.label)}</div>
                <div class="md-fix-what">已补齐：${esc(f.addedLabels.join('、'))}</div>
                <div class="md-fix-eff">调整后最终权限：${esc(permsText(f.effective))}</div>
                <div class="md-fix-why">原因：${esc(f.reason)}</div>
            </li>`).join('');
        return `<ul class="md-fix-list">${rows}</ul>`;
    }

    // 最终生效权限一览：行是对象，列是三个操作项。
    // 差异（有的能删、有的只能上传）在这张表里一眼可见，不用逐张卡片去对。
    function mountMatrixHtml(computed) {
        const rows = computed.subjects.map((s) => {
            const cell = (op) => (s.effective[op]
                ? `<td class="md-mx-yes${s.added.indexOf(op) >= 0 ? ' is-fixed' : ''}">✓</td>`
                : '<td class="md-mx-no">·</td>');
            const members = s.kind === 'group'
                ? `<div class="md-mx-meta">组内已知成员 ${groupMemberIDs(s.id).length} 个</div>`
                : '';
            return `
                <tr class="${s.added.length ? 'is-fixed' : ''}">
                    <th class="md-mx-name">
                        <span>${esc(s.label)}</span>
                        ${s.added.length ? '<span class="md-fix-tag">已自动修复</span>' : ''}
                        ${members}
                    </th>
                    ${cell('see')}
                    ${cell('upload')}
                    ${cell('deletes')}
                </tr>`;
        }).join('');

        return `
            <table class="md-matrix">
                <thead>
                    <tr>
                        <th class="md-mx-name">对象</th>
                        <th>浏览 / 下载</th>
                        <th>上传 / 新建文件夹</th>
                        <th>删除</th>
                    </tr>
                </thead>
                <tbody>${rows}</tbody>
            </table>`;
    }

    function renderMountStep2() {
        const draft = mountDraftView || newMountDraft();
        const computed = mountComputed || computeMountGrants(draft);
        mountComputed = computed;
        const fixItems = computed.fixItems || [];

        const fixHtml = fixItems.length
            ? `<div class="md-fix">
                    <div class="md-fix-title">已自动修复 ${fixItems.length} 项权限</div>
                    <div class="md-fix-note">登录用户必须包含游客的全部权限，所以下面这些对象被自动补齐了。</div>
                    ${mountFixListHtml(fixItems)}
                </div>`
            : '<div class="md-ok-note">没有需要自动修复的权限：每个登录对象的权限都已经包含游客权限。</div>';

        // 「全体登录用户」勾了上传或删除时，所有人都拿到，各族差异被抹平。
        // 这不算自动修复（没有补谁），但必须在这里讲出来，否则用户会以为界面
        // 不支持「一部分人只上传、另一部分人上传+删除」。
        const floorHtml = computed.floorWide
            ? `<div class="md-floar md-floar-step2">
                    <div class="md-floar-note">${MOUNT_FLOOR_STEP2_NOTE}</div>
                    <button type="button" class="gd-btn-outline" data-drawer-act="narrow-default">${MOUNT_FLOOR_ACT}</button>
                </div>`
            : '';

        const body = `
            <div class="md-body">
                <div class="md-steps">
                    <span class="md-step done">1 · 基础信息与权限</span>
                    <span class="md-step on">2 · 确认最终权限</span>
                </div>

                <div class="md-confirm">
                    <div class="md-confirm-head">
                        <div class="md-confirm-name">${esc(draft.name || '（未命名）')}</div>
                        <div class="md-confirm-path">${esc(draft.path || '（未设置路径）')}</div>
                        <div class="md-confirm-line">${esc(mountLevelText(computed))}</div>
                    </div>

                    ${fixHtml}
                    ${floorHtml}

                    <div class="md-mx-wrap">${mountMatrixHtml(computed)}</div>
                </div>
            </div>
        `;

        const host = document.getElementById('mount-drawer-body');
        if (host) {
            host.innerHTML = body;
            host.scrollTop = 0;
        }
        mountDrawerSetStep(2);
    }

    // ---- 页脚：第 1 步 -> 下一步；第 2 步 -> 确认保存（副按钮回上一步） ----

    function mountFooterPrimary() {
        if (mountStep === 1) {
            mountGoConfirm();
            return;
        }
        mountConfirmSave();
    }

    function mountFooterSecondary() {
        if (mountStep === 2) {
            mountBackToStep1();
            return;
        }
        closeMountDrawer();
    }

    function mountGoConfirm() {
        const draft = readMountDraft();
        if (!draft.name) {
            Components.toast('请填写显示名称', 'error');
            return;
        }
        if (!draft.path) {
            Components.toast('请填写系统路径', 'error');
            return;
        }
        const computed = computeMountGrants(draft);
        if (!computed.anyoneSees) {
            Components.toast('没有任何人能访问这个目录：给游客或至少一个登录用户勾上「浏览 / 下载」', 'error');
            return;
        }
        if (computed.seeLevel === 'restricted' && !computed.mount.user_ids.length) {
            Components.toast('这个目录只对指定对象开放，但列出的用户组里没有已知成员：改用指定账号，或放开可见范围', 'error');
            return;
        }
        mountDraftView = draft;
        mountComputed = computed;
        renderMountStep2();
    }

    function mountBackToStep1() {
        mountComputed = null;
        renderMountStep1();
    }

    function applyMountDraft(mount) {
        const idx = mountEditorIndex;
        const prev = idx < 0 ? {} : (state.mountsDraft[idx] || {});
        const next = { ...mount, id: prev.id || mount.id || '' };
        if (idx < 0) state.mountsDraft.push(next);
        else state.mountsDraft[idx] = next;
        state.systemDirty = true;
        closeMountDrawer();
        renderSection();
        Components.toast('已写入草稿，记得点「保存共享目录」生效', 'success');
    }

    function mountFixModalBody(fixItems) {
        return `
            <p style="color:var(--fd-text-muted);font-size:13px;line-height:1.6;margin:0 0 10px;">
                登录用户必须包含游客的全部权限。下面这些对象原来勾得比游客少，已按规则自动补齐；点「知道了，保存」就按补齐后的权限写入。
            </p>
            ${mountFixListHtml(fixItems)}
        `;
    }

    function mountConfirmSave() {
        const draft = mountDraftView || newMountDraft();
        const computed = mountComputed || computeMountGrants(draft);
        mountComputed = computed;
        const fixItems = computed.fixItems || [];
        if (!fixItems.length) {
            applyMountDraft(computed.mount);
            return;
        }
        Components.showModal('自动修复说明', mountFixModalBody(fixItems), [
            { text: '返回修改', action: () => mountBackToStep1() },
            { text: '知道了，保存', class: 'btn-primary', action: () => applyMountDraft(computed.mount) },
        ]);
    }

    // 共享目录：表格只放摘要，细节在「设置」弹窗里改，避免把四组多选直接铺在页面上。
    function renderSharesCompact() {
        const cfg = state.systemConfig;
        if (!cfg) {
            return `
                <div class="gd-card" style="padding:32px;text-align:center;">
                    <p style="margin:0 0 16px;color:var(--fd-text-muted);">无法读取服务器配置。</p>
                    <button class="gd-btn-outline" data-admin-action="reload-system-config">重新加载</button>
                </div>
            `;
        }

        // 表格只说人话：能看到的人 / 登录用户 / 指定账号 / 不允许。
        // 档位存的是 visible、users、granted、none，页面上不出现这些词。
        const countList = (m, f) => (Array.isArray(m[f]) ? m[f].length : 0);
        const levelOf = (raw, hasList) => {
            const s = String(raw || '');
            if (s === 'none' || s === 'users' || s === 'granted') return s;
            if (s === 'visible' || s === 'anyone') return 'visible';
            return hasList ? 'granted' : 'visible';
        };

        const seeLab = (m) => {
            if (m.enabled === false) return '<span class="ms-chip warn">已停用</span>';
            const v = String(m.visibility || 'public');
            if (v === 'users') return '<span class="ms-chip">登录用户</span>';
            if (v === 'restricted') return `<span class="ms-chip">指定账号 ${countList(m, 'user_ids')}</span>`;
            return '<span class="ms-chip qu">任何人（含未登录）</span>';
        };

        // 上传上限不会窄于删除：能删的人自动能上传，这一列照此显示。
        const levelsOf = (m) => {
            const w = levelOf(m.write_level, countList(m, 'write_groups') + countList(m, 'write_users') > 0);
            let c = levelOf(m.create_level, countList(m, 'create_groups') + countList(m, 'create_users') > 0);
            if ((MOUNT_LEVEL_RANK[c] || 0) < (MOUNT_LEVEL_RANK[w] || 0)) c = w;
            return { c: c, w: w };
        };

        const uploadLab = (m) => {
            if (String(m.mode || 'ro') !== 'rw') return '<span class="ms-chip">不允许</span>';
            const lv = levelsOf(m);
            if (lv.c === 'none') return '<span class="ms-chip">不允许</span>';
            if (lv.c === 'visible') return '<span class="ms-chip qu">所有能看到的人</span>';
            if (lv.c === 'users') return '<span class="ms-chip">登录用户</span>';
            if (lv.w === 'granted') return '<span class="ms-chip on">与删除名单相同</span>';
            return `<span class="ms-chip on">指定账号 ${countList(m, 'create_groups') + countList(m, 'create_users')}</span>`;
        };

        const deleteLab = (m) => {
            if (String(m.mode || 'ro') !== 'rw') return '<span class="ms-chip">不允许</span>';
            const lv = levelsOf(m);
            if (lv.w === 'none') return '<span class="ms-chip">不允许</span>';
            if (lv.w === 'visible') return '<span class="ms-chip qu">所有能看到的人</span>';
            if (lv.w === 'users') return '<span class="ms-chip">登录用户</span>';
            return `<span class="ms-chip on">指定账号 ${countList(m, 'write_groups') + countList(m, 'write_users')}</span>`;
        };

        const rows = state.mountsDraft.map((m, i) => `
            <tr>
                <td>
                    <div class="ms-name">${esc(m.name || '（未命名）')}</div>
                    <div class="ms-path" title="${esc(m.path || '')}">${esc(m.path || '（未设置路径）')}</div>
                </td>
                <td>${seeLab(m)}</td>
                <td>${uploadLab(m)}</td>
                <td>${deleteLab(m)}</td>
                <td class="ms-mid"><input type="checkbox" data-mount-index="${i}" data-mount-field="enabled" ${m.enabled ? 'checked' : ''}></td>
                <td class="ms-end">
                    <button class="gd-btn-outline" data-admin-action="mount-edit" data-index="${i}">设置</button>
                    <button class="gd-btn-outline" data-admin-action="mount-remove" data-index="${i}">删除</button>
                </td>
            </tr>`).join('');

        return `
            <div class="ad-wrap">
                <div class="ad-head">
                    <div>
                        <p class="ad-note">直接挂载系统中的文件夹。三列权限从粗到细：谁能看到是基础（看不到的人拿不到任何权限），谁能上传（新建文件夹也算上传），谁能删除。能删除的人自动能上传，所以上传范围不会比删除范围更窄。</p>
                    </div>
                    <button class="gd-btn-primary" data-admin-action="mount-add">添加目录</button>
                </div>

                <div class="ms-card">
                    <div class="ms-table-wrap">
                        <table class="ms-table">
                            <thead>
                                <tr>
                                    <th>名称 / 路径</th>
                                    <th>谁能看到</th>
                                    <th>谁能上传</th>
                                    <th>谁能删除</th>
                                    <th class="ms-mid">启用</th>
                                    <th class="ms-end">操作</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rows || '<tr><td colspan="6" class="ms-empty">还没有共享目录，点「添加目录」开始。</td></tr>'}
                            </tbody>
                        </table>
                    </div>
                    <div class="ms-foot">
                        <button class="gd-btn-primary" id="system-save-btn" data-admin-action="system-save" ${state.systemDirty ? '' : 'disabled'}>保存共享目录</button>
                        <span id="system-config-status" class="ad-note"></span>
                    </div>
                </div>

                <div class="ms-card">
                    <div class="ms-line">
                        <code class="ms-code">${esc(publicShareURL())}</code>
                        <button class="gd-btn-outline" data-admin-action="copy-public-url">复制链接</button>
                        <a class="gd-btn-outline" href="/public" target="_blank" style="text-decoration:none;">打开看看</a>
                    </div>
                    <p class="ad-note" style="margin-top:10px;">未登录访客可以直接打开这个地址浏览和下载已发布的目录，无需账号。</p>
                </div>

                <div class="ms-card">
                    <h3 class="ad-title">服务器配置</h3>
                    <p class="ad-note">配置文件：<code>${esc(cfg.config_path || '')}</code></p>
                    <div class="ms-line" style="margin-top:12px;">
                        <label class="ms-key" for="ms-port">端口</label>
                        <input class="gd-input ms-port" id="ms-port" type="number" min="1" max="65535" data-system-field="port" value="${Number(cfg.port) || 8080}">
                        <button class="gd-btn-outline" data-admin-action="restart-server">保存并重启服务</button>
                    </div>
                    <p class="ad-note" style="margin-top:10px;">重启会短暂中断正在进行的上传和下载，页面会在服务恢复后自动刷新。也可以直接编辑配置文件后重启。</p>
                </div>
            </div>
        `;
    }

    function renderShell() {
        const app = document.getElementById('app');
        const header = document.getElementById('file-list-header');
        const empty = document.getElementById('empty-state');
        const loading = document.getElementById('loading-state');
        const shared = document.getElementById('shared-filter-bar');
        const home = document.getElementById('home-page');
        const activity = document.getElementById('activity-page');
        const storage = document.getElementById('storage-page');
        const selection = document.getElementById('selection-bar');
        const grid = document.getElementById('file-grid');
        const chipBar = document.getElementById('md3-chip-bar');
        const trashBanner = document.getElementById('trash-bin-banner');

        app?.classList.remove('home-active');
        header?.classList.add('hidden');
        empty?.classList.add('hidden');
        loading?.classList.add('hidden');
        shared?.classList.add('hidden');
        home?.classList.add('hidden');
        activity?.classList.add('hidden');
        storage?.classList.add('hidden');
        selection?.classList.add('hidden');
        chipBar?.classList.add('hidden');
        trashBanner?.classList.add('hidden');

        if (!grid) return;
        grid.classList.remove('hidden', 'grid-view');
        grid.innerHTML = `
            <div class="admin-shell" id="admin-shell">
                <header class="admin-page-header">
                    <div class="admin-header-left">
                        <div class="admin-breadcrumb">
                            <h2 id="admin-page-title"></h2>
                        </div>
                    </div>
                    <div class="admin-header-right">
                        <button class="gd-btn-outline admin-header-btn" id="admin-promt-btn">生成提示词</button>
                        <button class="gd-btn-outline admin-header-btn" id="admin-json-btn">根据 JSON 完成配置</button>
                    </div>
                </header>
                <div id="admin-section-root"></div>
            </div>
        `;

        // The header lives outside #admin-section-root, so its two page-wide
        // buttons are bound here (this shell is rebuilt on every load, never on
        // a plain re-render of the section).
        const promtBtn = document.getElementById('admin-promt-btn');
        if (promtBtn) promtBtn.addEventListener('click', () => openPromtWindow());
        const jsonBtn = document.getElementById('admin-json-btn');
        if (jsonBtn) jsonBtn.addEventListener('click', () => openJsonApplyModal());
    }

    function getSectionRoot() {
        return document.getElementById('admin-section-root');
    }

    function sectionTitle(section) {
        switch (normalizeSection(section)) {
            case 'users': return I18n.t("Manage Users");
            case 'groups': return '用户组';
            case 'storage': return I18n.t("Storage");
            case 'activity': return I18n.t("Activity log");
            case 'security': return I18n.t("Security & access");
            case 'shares': return '共享目录';
            case 'settings': return I18n.t("Settings");
            default: return I18n.t("Dashboard");
        }
    }

    function renderSection() {
        const root = getSectionRoot();
        if (!root) return;

        // The section is redrawn from scratch, so keep the reading position:
        // otherwise a click deep down the page looks like a reload.
        const scrolHost = document.getElementById('content-area');
        const keepTop = scrolHost ? Number(scrolHost.scrollTop || 0) : 0;

        const titleEl = document.getElementById('admin-page-title');
        if (titleEl) titleEl.textContent = sectionTitle(state.section);

        if (state.section === 'dashboard') {
            root.innerHTML = renderDashboardSection();
        } else if (state.section === 'users') {
            root.innerHTML = renderUsersSection();
        } else if (state.section === 'groups') {
            root.innerHTML = renderGroupsSection();
        } else if (state.section === 'storage') {
            root.innerHTML = renderStorageSection();
        } else if (state.section === 'activity') {
            root.innerHTML = renderActivitySection();
        } else if (state.section === 'security') {
            root.innerHTML = renderSecuritySection();
        } else if (state.section === 'shares') {
            root.innerHTML = renderSharesCompact();
        } else {
            root.innerHTML = renderSettingsSection();
        }

        bindSectionEvents();

        if (scrolHost && keepTop > 0) {
            scrolHost.scrollTop = keepTop;
        }
    }

    async function load(section = 'dashboard') {
        const me = getCurrentUser();
        if (String(me.role || '').toLowerCase() !== 'admin') {
            Components.toast(I18n.t("Admin access required"), 'error');
            history.pushState(null, '', '/files');
            window.dispatchEvent(new Event('popstate'));
            return;
        }

        state.section = normalizeSection(section);
        if (!state.initialized) {
            loadLocalUiState();
            state.initialized = true;
        }

        state.loading = true;
        renderShell();
        const root = getSectionRoot();
        if (root) root.innerHTML = renderSectionSkeleton(state.section);
        await loadServerSettings();
        await hydrateData();
        if (state.section === 'shares') {
            await loadSystemConfig();
        }
        state.loading = false;
        renderShell();
        renderSection();
    }

    function closeAllRowMenus() {
        document.querySelectorAll('.gd-popup-menu').forEach((el) => el.classList.add('hidden'));
        state.usersMenuOpen = '';
    }

    function userById(id) {
        return state.users.find((u) => u.id === id);
    }

    function validateSettings() {
        const err = {};
        const g = state.settingsDraft.general;
        const e = state.settingsDraft.email;
        const s = state.settingsDraft.storage;

        if (!String(g.site_name || '').trim()) err.site_name = I18n.t("Site name is required");
        if (!String(g.site_url || '').trim()) err.site_url = I18n.t("Site URL is required");
        if (asNumber(g.default_quota_gb, 0) <= 0) err.default_quota_gb = I18n.t("Default quota must be greater than 0");
        if (asNumber(g.max_upload_mb, 0) <= 0) err.max_upload_mb = I18n.t("Max upload size must be greater than 0");
        if (e.smtp_port && (asNumber(e.smtp_port, 0) <= 0)) err.smtp_port = I18n.t("SMTP port is invalid");
        if (asNumber(s.total_capacity_gb, 0) <= 0) err.total_capacity = I18n.t("Total capacity must be greater than 0");

        state.settingsErrors = err;
        return !Object.keys(err).length;
    }

    function getSetting(path) {
        const parts = path.split('.');
        let cur = state.settingsDraft;
        for (const p of parts) {
            cur = cur?.[p];
        }
        return cur;
    }

    function setSetting(path, value) {
        const parts = path.split('.');
        let cur = state.settingsDraft;
        for (let i = 0; i < parts.length - 1; i += 1) {
            const key = parts[i];
            if (!cur[key] || typeof cur[key] !== 'object') cur[key] = {};
            cur = cur[key];
        }
        cur[parts[parts.length - 1]] = value;
    }

    async function handleUserAction(action, userId) {
        const user = userById(userId);
        if (!user) return;

        if (action === 'change-role') {
            const role = await Components.prompt(I18n.t("Change role"), String(user.role || 'user'));
            if (!role) return;
            try {
                await API.admin.updateUser(userId, { role: role.toLowerCase() });
                Components.toast(I18n.t("Role updated"), 'success');
                await load(state.section);
            } catch (err) {
                Components.toast(I18n.error(err?.message) || I18n.t("Failed to update role"), 'error');
            }
            return;
        }

        if (action === 'adjust-quota') {
            const gb = await promptQuota(I18n.t("Adjust quota"), Math.max(1, Math.round(asNumber(user.quota_bytes, 0) / (1024 ** 3))));
            if (!gb) return;
            const quota = Math.max(1, asNumber(gb, 10));
            try {
                await API.admin.updateUser(userId, { quota_bytes: Math.round(quota * (1024 ** 3)) });
                Components.toast(I18n.t("Quota updated"), 'success');
                await load(state.section);
            } catch (err) {
                Components.toast(I18n.error(err?.message) || I18n.t("Failed to update quota"), 'error');
            }
            return;
        }

        if (action === 'toggle-suspend') {
            const suspended = !user.suspended;
            try {
                await API.admin.updateUser(userId, { suspended });
                Components.toast(suspended ? I18n.t("User suspended") : I18n.t("User unsuspended"), 'success');
                await load(state.section);
            } catch (err) {
                Components.toast(I18n.error(err?.message) || I18n.t("Failed to update user"), 'error');
            }
            return;
        }

        if (action === 'reset-password') {
            await API.admin.sendPasswordReset(userId).catch((err) => {
                Components.toast(err.message, 'error');
                throw err;
            });
            Components.toast(I18n.t("Password reset link sent to {0}", { 0: user.email }), 'success');
            return;
        }

        if (action === 'delete-user') {
            const ok = await Components.confirm(
                I18n.t("Delete user"),
                I18n.t("This permanently deletes the account and all of their files, folders, and devices. This cannot be undone."),
                I18n.t("Delete"),
            );
            if (!ok) return;
            await API.admin.deleteUser(userId).catch((err) => {
                Components.toast(err.message, 'error');
                throw err;
            });
            state.userSelection.delete(userId);
            Components.toast(I18n.t("User and all their files deleted"), 'success');
            await load(state.section);
            return;
        }
    }

    function inviteGroupOptionsHtml() {
        const groups = Array.isArray(state.groups) ? state.groups : [];
        if (!groups.length) {
            return `<option value="default-group">${I18n.t("Default user group")}</option>`;
        }
        return groups.map((g) => {
            const count = (g.permissions || []).length;
            return `<option value="${esc(g.id)}">${esc(g.name)}（${count} 项权限）</option>`;
        }).join('');
    }

    function openInviteModal() {
        const pending = state.invites.filter((x) => x.status === 'pending');
        const body = `
            <div class="admin-modal-form admin-invite-modal">
                <div class="invite-form-grid">
                    <label class="modal-label" for="invite-email">${I18n.t("E-mail")}</label>
                    <input id="invite-email" class="admin-input" type="email" placeholder="name@company.com">

                    <label class="modal-label" for="invite-group">用户组</label>
                    <select id="invite-group" class="admin-input">${inviteGroupOptionsHtml()}</select>
                    <p class="modal-hint" style="color:#5f6368;font-size:12px;line-height:1.45;margin:0 0 8px;">新用户加入该组，并继承该组的全部权限。可在“用户组”页新建或修改用户组。</p>

                    <label class="modal-label" for="invite-quota">${I18n.t("Quota")}</label>
                    <select id="invite-quota" class="admin-input">${quotaOptionsHtml(10)}</select>

                    <label class="modal-label" for="invite-message">${I18n.t("Welcome message (optional)")}</label>
                    <textarea id="invite-message" class="admin-input invite-message-input" rows="3" placeholder="${I18n.t("Welcome to ShareBox...")}"></textarea>
                </div>

                <div class="panel-sep"></div>

                <h4 class="invite-section-title">${I18n.t("Pending invites")}</h4>
                <div class="invite-list">
                    ${pending.map((p, idx) => `
                        <div class="invite-row">
                            <div class="invite-row-main">
                                <span class="invite-row-email">${esc(p.email)}</span>
                                <span class="invite-row-meta">${esc(groupNameOf(p.group_id))} • ${esc(String(p.quota || 10))} GB</span>
                            </div>
                            <div class="invite-row-actions">
                                <button class="link-btn invite-action-btn" data-invite-action="copy" data-idx="${idx}">${I18n.t("Copy Link")}</button>
                                <button class="link-btn invite-action-btn" data-invite-action="resend" data-idx="${idx}">${I18n.t("Resend")}</button>
                                <button class="link-btn danger invite-action-btn" data-invite-action="cancel" data-idx="${idx}">${I18n.t("Cancel")}</button>
                            </div>
                        </div>
                    `).join('') || `<p class="admin-muted invite-empty">${I18n.t("No pending invites")}</p>`}
                </div>
            </div>
        `;

        Components.showModal(I18n.t("Invite user"), body, [
            { text: I18n.t("Close") },
            {
                text: I18n.t("Generate Link"),
                class: 'btn-primary',
                close: false,
                action: async () => {
                    const email = String(document.getElementById('invite-email')?.value || '').trim();
                    const groupId = String(document.getElementById('invite-group')?.value || '').trim();
                    const quota = Math.max(1, asNumber(document.getElementById('invite-quota')?.value, 10));
                    const message = String(document.getElementById('invite-message')?.value || '').trim();
                    if (!email || !email.includes('@')) {
                        Components.toast(I18n.t("Valid e-mail is required"), 'error');
                        return;
                    }
                    if (!groupId) {
                        Components.toast('请选择用户组（可先在“用户组”页新建）', 'error');
                        return;
                    }
                    const actionBtn = Array.from(document.querySelectorAll('.modal-footer .btn'))
                        .find((b) => b.textContent === I18n.t('Generate Link'));
                    if (actionBtn) {
                        actionBtn.disabled = true;
                        actionBtn.textContent = I18n.t("Generating...");
                    }
                    try {
                        const eCfg = state.settingsDraft?.email || {};
                        const invite = await API.admin.createInvite({
                            group_id: groupId,
                            max_uses: 1,
                            quota_bytes: quota * 1073741824,
                            email,
                            message,
                            smtp_server: eCfg.smtp_server || '',
                            smtp_port: parseInt(eCfg.smtp_port, 10) || 0,
                            smtp_user: eCfg.smtp_user || '',
                            smtp_pass: eCfg.smtp_pass || '',
                            from_address: eCfg.from_address || '',
                            from_name: eCfg.from_name || '',
                            tls: Boolean(eCfg.tls),
                        });
                        const inviteCode = invite?.code || '';
                        if (!inviteCode) {
                            throw new Error('Invite code could not be generated');
                        }
                        state.invites.push(mapInviteRecord({
                            ...invite,
                            email,
                            group_id: groupId,
                            quota_bytes: quota * 1073741824,
                        }));
                        
                        // Transform the modal to show the link
                        const link = invite?.invite_url || `${window.location.origin}?invite=${inviteCode}`;
                        const emailSent = Boolean(invite?.email_sent);
                        const emailError = String(invite?.email_error || '').trim();
                        if (emailSent) {
                            Components.toast(I18n.t("Invite email sent to {0}", { 0: email }), 'success');
                        } else if (emailError) {
                            Components.toast(I18n.t("Invite link created, but email was not sent: {0}", { 0: emailError }), 'warning', { duration: 8000 });
                        } else {
                            Components.toast(I18n.t("Invite link created"), 'success');
                        }
                        
                        const mdBody = document.querySelector('.modal-body');
                        if (mdBody) {
                            mdBody.innerHTML = `
                                <div class="invite-success-wrap">
                                    <div class="invite-success-icon">
                                        <svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor"><path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z"/></svg>
                                    </div>
                                    <h3 class="invite-success-title">${I18n.t("Invite Created!")}</h3>
                                    <p class="invite-success-text">${emailSent
                                            ? I18n.t('Invitation sent to {0}. You can also copy the direct invite link below.', { 0: `<strong>${esc(email)}</strong>` })
                                            : I18n.t('Invite link created for {0}, but the email was not sent.', { 0: `<strong>${esc(email)}</strong>` }) + (emailError ? `<br><span class="admin-muted">${esc(I18n.error(emailError))}</span>` : '')}</p>
                                    
                                    <div class="invite-link-box">
                                        <input type="text" readonly class="invite-link-field" value="${esc(link)}" id="invite-link-field">
                                        <button class="btn btn-primary invite-copy-btn" id="copy-invite-link">${I18n.t("Copy Link")}</button>
                                    </div>
                                </div>
                            `;
                            
                            // Bind the copy button
                            document.getElementById('copy-invite-link').addEventListener('click', () => {
                                Components.copyText(link).then(() => {
                                    Components.toast(I18n.t("Link copied to clipboard!"), 'success');
                                    document.getElementById('copy-invite-link').textContent = I18n.t("Copied!");
                                    setTimeout(() => document.getElementById('copy-invite-link').textContent = I18n.t("Copy Link"), 2000);
                                }).catch(() => {
                                    Components.toast(I18n.t("Copy failed. Select the link and copy it manually."), 'error');
                                });
                            });
                            
                            // Hide the original action buttons except close
                            const footerBtns = document.querySelectorAll('.modal-footer .btn');
                            footerBtns.forEach(b => {
                                if (b === actionBtn) b.style.display = 'none';
                                if (b.textContent === I18n.t('Close')) { b.classList.add('btn-primary'); b.classList.remove('btn-secondary'); b.textContent = I18n.t("Done"); }
                            });
                        }
                    } catch (err) {
                        if (actionBtn) {
                            actionBtn.disabled = false;
                            actionBtn.textContent = I18n.t("Generate Link");
                        }
                        Components.toast(I18n.error(err.message) || I18n.t("Failed to send invite"), 'error');
                    }
                },
            },
        ]);

        document.querySelector('.modal')?.classList.add('invite-modal-shell');

        setTimeout(() => {
            document.querySelectorAll('[data-invite-action]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const idx = asNumber(btn.getAttribute('data-idx'), -1);
                    if (idx < 0) return;
                    const pendingList = state.invites.filter((x) => x.status === 'pending');
                    const row = pendingList[idx];
                    if (!row) return;
                    const inviteAction = btn.getAttribute('data-invite-action');
                    if (inviteAction === 'copy') {
                        const link = `${window.location.origin}?invite=${encodeURIComponent(row.code || '')}`;
                        Components.copyText(link).then(() => {
                            Components.toast(I18n.t("Invite link copied"), 'success');
                            btn.textContent = I18n.t("Copied!");
                            setTimeout(() => { btn.textContent = I18n.t("Copy Link"); }, 1600);
                        }).catch(() => {
                            Components.toast(I18n.t("Copy failed. Open the invite and select the link manually."), 'error');
                        });
                        return;
                    }
                    if (inviteAction === 'resend') {
                        const eCfg = state.settingsDraft?.email || {};
                        API.admin.resendInvite({
                            email: row.email,
                            code: row.code,
                            group_id: row.group_id || '',
                            quota_bytes: (Number(row.quota || 10) * 1073741824),
                            message: row.message || '',
                            smtp_server: eCfg.smtp_server || '',
                            smtp_port: parseInt(eCfg.smtp_port, 10) || 0,
                            smtp_user: eCfg.smtp_user || '',
                            smtp_pass: eCfg.smtp_pass || '',
                            from_address: eCfg.from_address || '',
                            from_name: eCfg.from_name || '',
                            tls: Boolean(eCfg.tls),
                        }).then(() => {
                            Components.toast(I18n.t("Invite resent to {0}", { 0: row.email }), 'success');
                        }).catch((err) => {
                            Components.toast(I18n.error(err?.message) || I18n.t("Failed to resend invite"), 'error');
                        });
                    } else if (inviteAction === 'cancel') {
                        if (!row.id) {
                            Components.toast(I18n.t("Invite id missing"), 'error');
                            return;
                        }
                        API.admin.deleteInvite(row.id).then(async () => {
                            Components.toast(I18n.t("Invite cancelled"), 'success');
                            await hydrateData();
                            Components.hideModal();
                            openInviteModal();
                        }).catch((err) => {
                            Components.toast(I18n.error(err?.message) || I18n.t("Failed to cancel invite"), 'error');
                        });
                    }
                });
            });
        }, 0);
    }

    // -----------------------------------------------------------------
    // 每个页面都有的两个功能：
    //   1. 生成提示词 —— 把当前平台的真实状态（用户组、账号、共享目录、
    //      公共共享文件列表、服务器设置、硬规则）拼成一段可直接贴给 AI 的
    //      提示词，AI 问清基础信息后输出一份 JSON 配置。
    //   2. 根据 JSON 完成配置 —— 粘回那段 JSON，先预演（dry run）看计划与
    //      冲突，再真正应用。
    // -----------------------------------------------------------------

    const PROMT_SECTION_HINTS = {
        dashboard: '总览页：适合一次规划「用户组 + 账号 + 共享目录」的整体方案。',
        users: '账号页：重点是新建账号、账号归属哪个用户组、配额与停用。',
        groups: '用户组页：重点是用户组的权限组合，以及哪些账号属于它。',
        storage: '存储页：重点是配额、回收站与重复文件清理。',
        activity: '动态页：重点是查看谁在什么时候做了什么。',
        security: '安全页：重点是双因子、IP 白名单/黑名单与会话。',
        shars: '共享目录页：重点是三列权限——谁能看到（基础）、谁能上传、谁能删除，以及端口。',
        settings: '设置页：重点是 general/email/storage/backup/appearance/security 六组设置。',
    };

    function promtCell(value) {
        const text = String(value === undefined || value === null ? '' : value);
        return text === '' ? '—' : text;
    }

    async function collectPromtContext() {
        const snap = await API.admin.configSnapshot();
        const mounts = Array.isArray(snap.mounts) ? snap.mounts : [];
        const listings = [];
        for (const mount of mounts) {
            let entries = [];
            // Only list a mount that is switched on.
            if (mount.enabled) {
                const res = await API.mounts.listDir(mount.id, '').catch(() => null);
                entries = Array.isArray(res?.entries) ? res.entries : [];
            }
            listings.push({ mount, entries: entries.slice(0, 20), total: entries.length });
        }
        return { snap, listings, at: nowISO() };
    }

    function mountGrantsLabel(mount, kindLabel, prefix) {
        const groups = Array.isArray(mount[`${prefix}_groups`]) ? mount[`${prefix}_groups`] : [];
        const users = Array.isArray(mount[`${prefix}_users`]) ? mount[`${prefix}_users`] : [];
        if (!groups.length && !users.length) return `${kindLabel}：无`;
        return `${kindLabel}：组 ${groups.length ? groups.join('、') : '无'}；用户 ${users.length ? users.length + ' 个' : '无'}`;
    }

    // One readable sentence for one of the two grant levels of a mount. Mirrors
    // what the shares table shows, so the promt and the page never disagree.
    function promtLevelLabel(mount, prefix) {
        if (String(mount.mode || 'ro') !== 'rw') return '不允许（只读目录）';
        const level = levelOfGrants(mount, prefix);
        if (level === 'none') return '不允许';
        if (level === 'visible') return '所有能看到的人';
        if (level === 'users') return '登录用户';
        const groups = Array.isArray(mount[`${prefix}_groups`]) ? mount[`${prefix}_groups`] : [];
        const users = Array.isArray(mount[`${prefix}_users`]) ? mount[`${prefix}_users`] : [];
        return `指定账号 ${groups.length + users.length} 个`;
    }

    function levelOfGrants(mount, prefix) {
        const raw = String(mount[`${prefix}_level`] || '').toLowerCase();
        const groups = Array.isArray(mount[`${prefix}_groups`]) ? mount[`${prefix}_groups`] : [];
        const users = Array.isArray(mount[`${prefix}_users`]) ? mount[`${prefix}_users`] : [];
        if (raw === 'none' || raw === 'users' || raw === 'granted') return raw;
        if (raw === 'visible' || raw === 'anyone') return 'visible';
        return groups.length || users.length ? 'granted' : 'visible';
    }

    function buildPromtText(context) {
        const snap = context.snap || {};
        const groups = Array.isArray(snap.groups) ? snap.groups : [];
        const users = Array.isArray(snap.users) ? snap.users : [];
        const invites = Array.isArray(snap.invites) ? snap.invites : [];
        const capabalities = Array.isArray(snap.capabilities) ? snap.capabilities : [];
        // A fresh instance has never saved anything, so the snapshot carries an
        // empty settings object. Read it through the same defaults the panel
        // shows, otherwise the promt is silent about every seting and the AI has
        // to invent quota/registration/trash values.
        const settings = deepMerge(clone(DEFAULT_SETTINGS), snap.settings || {});
        const out = [];

        out.push('# 任务：为 ShareBox 生成一份可直接应用的 JSON 配置');
        out.push('');
        out.push('你是一名熟悉 ShareBox 管理后台的助手。请先读完下面的「平台现状」与「平台规则」，');
        out.push('再用最少的提问补齐信息，检查配置是否与平台冲突，最后**只输出一份 JSON**。');
        out.push('');
        out.push(`> 现状由服务器实时导出：${context.at}`);
        out.push(`> 生成时的后台页面：${state.section || 'dashboard'}`);
        out.push(`> 页面提示：${PROMT_SECTION_HINTS[state.section] || PROMT_SECTION_HINTS.dashboard}`);
        out.push('');

        out.push('## 一、平台现状');
        out.push('');
        out.push('### 1. 权限（capability）目录 —— 只能使用这些 id');
        for (const c of capabalities) {
            out.push(`- \`${c.id}\` —— ${c.label || ''}`);
        }
        out.push('');
        out.push(`（默认用户组 id：\`${snap_default(snap)}\`；\`admin\` 角色隐含全部权限）`);

        out.push('');
        out.push('### 2. 用户组（账号加入某组就继承该组全部权限）');
        if (!groups.length) {
            out.push('- 目前还没有自定义用户组。');
        } else {
            out.push('| 用户组 | id | 权限 | 成员数 |');
            out.push('| --- | --- | --- | --- |');
            for (const g of groups) {
                out.push(`| ${promtCell(g.name)} | \`${promtCell(g.id)}\` | ${(g.permissions || []).join('、') || '—'} | ${g.user_count || 0} |`);
            }
        }

        out.push('');
        out.push('### 3. 账号（共 ' + users.length + ' 个）');
        if (!users.length) {
            out.push('- 目前还没有账号。');
        } else {
            out.push('| 邮箱 | 用户名 | 角色 | 用户组 | 配额 | 状态 |');
            out.push('| --- | --- | --- | --- | --- | --- |');
            for (const u of users.slice(0, 60)) {
                out.push(`| ${promtCell(u.email)} | ${promtCell(u.username)} | ${promtCell(u.role)} | ${promtCell(u.group_name)} | ${u.quota_gb || 0} GB | ${u.suspended ? '已停用' : '正常'} |`);
            }
            if (users.length > 60) out.push(`（只列出前 60 个，其余 ${users.length - 60} 个未展开）`);
        }

        out.push('');
        out.push('### 4. 待处理的邀请链接（共 ' + invites.length + ' 条）');
        if (!invites.length) {
            out.push('- 目前没有待处理邀请。');
        } else {
            for (const inv of invites.slice(0, 20)) {
                out.push(`- ${promtCell(inv.email)} —— 用户组 ${promtCell(inv.group_id)}，可用 ${inv.max_uses || 1} 次，已用 ${inv.used_count || 0} 次`);
            }
        }

        out.push('');
        out.push('### 5. 共享目录与公共共享文件列表');
        if (!context.listings.length) {
            out.push('- 目前没有配置共享目录。');
        } else {
            for (const item of context.listings) {
                const m = item.mount;
                out.push('');
                out.push(`#### ${promtCell(m.name)}${m.enabled ? '' : '（已停用）'}`);
                out.push(`- 路径：\`${promtCell(m.path)}\``);
                out.push(`- 模式：${m.mode === 'rw' ? 'rw（可写）' : 'ro（只读）'}　可见范围：${{ public: 'public（公开所有人）', users: 'users（仅登录用户）', restricted: 'restricted（指定用户）' }[m.visibility] || promtCell(m.visibility)}`);
                out.push(`- 可见用户：${(Array.isArray(m.user_ids) && m.user_ids.length) ? m.user_ids.length + ' 个' : '不受限'}`);
                out.push(`- 可上传：${promtLevelLabel(m, 'create')}`);
                out.push(`- 可删除：${promtLevelLabel(m, 'write')}`);
                if (item.total) {
                    out.push(`- 顶层条目（共 ${item.total} 个，列出前 ${item.entries.length} 个）：${item.entries.map((e) => e.name + (e.is_dir ? '/' : '')).join('、')}`);
                } else {
                    out.push('- 顶层条目：空');
                }
            }
        }

        out.push('');
        out.push('### 6. 服务器设置（当前生效值）');
        out.push(`- 端口：${snap_int(snap)}　语言：${promtCell(snap.language)}　配置文件：\`${promtCell(snap.config_path)}\``);
        for (const key of ['general', 'email', 'storage', 'backup', 'appearance', 'security']) {
            const block = settings[key];
            if (!block) continue;
            out.push(`- \`${key}\`：${JSON.stringify(block)}`);
        }

        out.push('');
        out.push('## 二、平台规则（硬约束，违反必须指出来）');
        out.push('');
        out.push('1. 用户组名唯一；`permissions` 只能取上面 5 个权限 id 中的值，顺序无关。');
        out.push('2. 账号必须有邮箱；用户名在平台内唯一（不区分大小写）；不填 `password` 时服务器会生成一个强密码并在响应里回传。');
        out.push('3. 账号的权限 = 所属用户组的权限 ∪ `extra_permissions`；`admin` 角色等于全部权限。');
        out.push('4. 共享目录：`mode` 只能 `ro` 或 `rw`；`visibility` 只能 `public`、`users`、`restricted`。');
        out.push('5. 共享目录的 `create_level`（谁能上传）与 `write_level`（谁能删除）只能取 `none`、`visible`、`users`、`granted`。`visible` 就是「所有能看到这个目录的人」，`users` 是「仅登录用户」，`granted` 是「只看 `create_groups`/`create_users`、`write_groups`/`write_users` 名单」。');
        out.push('6. 共享目录的权限是层层包含的：先 `visibility`（谁能看到），再 `create_level`（谁能上传），最后 `write_level`（谁能删除）。能删除的人自动能上传，所以 `create_level` 不能比 `write_level` 更窄；名单里的人在 `restricted` 下会自动并入可见名单。');
        out.push('7. 共享目录设为 `restricted` 时必须至少给一个用户（`user_ids`，或 `write_users`/`create_users` 会自动并入可见名单）。');
        out.push('8. 共享目录为 `ro` 时不能带可写/可上传名单，`create_level` 与 `write_level` 都是 `none`；路径必须是服务器上已存在的文件夹；名称不超过 80 字。');
        out.push('9. 每个共享目录的名单上限：组 100 个、用户 500 个。');
        out.push('10. 共享目录改动要重启服务后才生效；端口必须是 1-65535。');
        out.push('11. `settings` 只接受 `general`、`email`、`storage`、`backup`、`appearance`、`security` 六个分组，并且每个分组要**整块**提交（服务器按组浅合并）。');
        out.push('12. 登录可以用邮箱，也可以用用户名（都不分区大小写）。');

        out.push('');
        out.push('## 三、工作流程');
        out.push('');
        out.push('1. 先用不超过 5 个问题向用户确认基础信息：要做什么、账号加入哪个用户组、是否需要访问某个共享目录/文件夹、配额多少、是否需要邀请链接而不是直接建号。');
        out.push('2. 拿上面的现状逐条对照第「二、平台规则」：重名、组不存在、路径不存在、权限越界、restricted 没有用户……把冲突写成清单，并给出修正后的做法。');
        out.push('3. 用户确认后，**只输出一个 ```json 代码块**，不要多余解释文字。');

        out.push('');
        out.push('## 四、JSON 格式（顶层键都是可选的，按需给）');
        out.push('');
        out.push('```json');
        out.push('{');
        out.push('  "groups":  [{ "name": "财务组", "description": "只读财务资料", "permissions": ["file.upload", "folder.create"] }],');
        out.push('  "users":   [{ "email": "a@b.com", "username": "alice", "password": "可选", "role": "user", "group": "财务组", "quota_gb": 20, "extra_permissions": ["share.link"], "suspended": false }],');
        out.push('  "invites": [{ "email": "b@b.com", "group": "财务组", "max_uses": 1, "quota_gb": 10 }],');
        out.push('  "mounts":  [{ "name": "财务共享", "path": "D:\\\\财务", "mode": "rw", "visibility": "restricted", "enabled": true, "user_ids": ["alice"], "create_level": "users", "write_level": "granted", "write_groups": ["财务组"], "write_users": [], "create_groups": [], "create_users": [] }],');
        out.push('  "settings": { "general": { "default_quota_gb": 20 } }');
        out.push('}');
        out.push('```');
        out.push('');
        out.push('- `group` 可以填用户组 id、用户组名，或留空表示默认用户组。');
        out.push('- `user_ids` / `write_users` / `create_users` 可以填邮箱、用户名或用户 id。');
        out.push('- `write_groups` / `create_groups` 可以填用户组名或用户组 id。');
        out.push('- `create_level` 是「谁能上传」的档位，`write_level` 是「谁能删除」的档位；两者只影响 `mode` 为 `rw` 的目录。省略时按名单是否为空推断（有名单即 `granted`，没有即 `visible`）。');
        out.push('- 想表达「所有能看到的人都能上传」，就写 `"create_level": "visible"` 并且不写 `create_groups`/`create_users`；只给某些账号删改权限，就写 `"write_level": "granted"` 并把它们放进 `write_groups`/`write_users`。');
        out.push('- 顶层键的处理顺序是 groups → users → invites → mounts → settings，所以可以「先建组、再用组建号」。');

        return out.join('\n');
    }

    function snap_default(snap) {
        return snap && snap.group_default_id ? snap.group_default_id : 'default-group';
    }

    function snap_int(snap) {
        return snap && snap.port ? snap.port : '';
    }

    function promtHtml(text) {
        return `<textarea id="admin-promt-text" style="width:100%;height:44vh;min-height:240px;padding:12px;border-radius:6px;border:1px solid #dadce0;background:#fbfbfc;color:#202124;font-size:12px;font-family:ui-monospace,'Consoals',monospace;line-height:1.55;resize:vertical;outline:none;box-sizing:border-box;" spellcheck="false">${esc(text)}</textarea>`;
    }

    async function openPromtWindow() {
        let text = '';
        try {
            const context = await collectPromtContext();
            text = buildPromtText(context);
        } catch (err) {
            Components.toast(I18n.error(err?.message) || '生成提示词失败，请稍后重试', 'error');
            return;
        }

        Components.showModal('生成提示词（复制后贴给 AI）', `
            <p style="color:var(--fd-text-muted);font-size:13px;line-height:1.6;margin:0 0 10px;">
                下面这段把平台的真实状态（用户组、账号、共享目录、公共共享文件列表、服务器设置与硬规则）都带上了。
                复制给 AI 后，它会先问你要做的具体事项，判断是否与平台冲突，最后给出可以直接贴回来的 JSON。
            </p>
            ${promtHtml(text)}
        `, [
            { text: '关闭', action: () => {} },
            { text: '下载为文件', action: () => downloadTextFile(text, `sharebox-promt-${Date.now()}.md`, 'text/markdown') },
            {
                text: '复制提示词',
                class: 'btn-primary',
                close: false,
                action: async () => {
                    try {
                        await Components.copyText(text);
                        Components.toast('提示词已复制到剪贴板', 'success');
                    } catch {
                        Components.toast('复制失败，请把文本框内容全选后手动复制', 'error');
                    }
                },
            },
        ]);
    }

    function jsonApplyResultHtml(result) {
        if (!result) return '';
        const errors = Array.isArray(result.errors) ? result.errors : [];
        const plan = Array.isArray(result.plan) ? result.plan : [];
        const applied = Array.isArray(result.applied) ? result.applied : [];
        const warnings = Array.isArray(result.warnings) ? result.warnings : [];
        const generated = result.generated || {};
        const blocks = [];

        if (errors.length) {
            blocks.push(`<div style="margin:0 0 12px;padding:10px 12px;border-radius:6px;background:#fce8e6;color:#d93025;">
                <strong>有 ${errors.length} 处问题，未写入任何修改</strong>
                <ul style="margin:6px 0 0 18px;font-size:13px;line-height:1.7;">${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>
            </div>`);
        } else {
            blocks.push(`<div style="margin:0 0 12px;padding:10px 12px;border-radius:6px;background:#e6f4ea;color:#188038;">
                <strong>${result.dry_run ? '预演通过（本次没有写入任何内容）' : '已应用'}</strong>
            </div>`);
        }

        if (plan.length) {
            blocks.push(`<div style="margin:0 0 12px;">
                <strong style="font-size:13px;">执行计划</strong>
                <ol style="margin:6px 0 0 18px;font-size:13px;line-height:1.7;">${plan.map((p) => `<li>${esc(p)}</li>`).join('')}</ol>
            </div>`);
        }

        if (applied.length) {
            blocks.push(`<div style="margin:0 0 12px;">
                <strong style="font-size:13px;">已完成</strong>
                <ul style="margin:6px 0 0 18px;font-size:13px;line-height:1.7;">${applied.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
            </div>`);
        }

        const generatedEmails = Object.keys(generated);
        if (generatedEmails.length) {
            blocks.push(`<div style="margin:0 0 12px;padding:10px 12px;border-radius:6px;background:#fef6e2;color:#8a5b00;">
                <strong>服务器自动生成的密码（请立刻转给用户，离开本页后不再显示）</strong>
                <ul style="margin:6px 0 0 18px;font-size:13px;line-height:1.7;">${generatedEmails.map((e) => `<li>${esc(e)}：<code>${esc(generated[e])}</code></li>`).join('')}</ul>
            </div>`);
        }

        if (warnings.length) {
            blocks.push(`<div style="margin:0 0 12px;font-size:13px;color:var(--fd-text-muted);">
                ${warnings.map((w) => `<p style="margin:0 0 4px;">· ${esc(w)}</p>`).join('')}
            </div>`);
        }

        if (result.restart_required) {
            blocks.push(`<div style="margin:0 0 12px;padding:10px 12px;border-radius:6px;background:#eef2ff;color:#1a4fbb;">
                共享目录/端口有改动，需要重启服务后才生效。
            </div>`);
        }

        return blocks.join('');
    }

    async function runConfigApply(text, dryRun) {
        const status = document.getElementById('admin-json-status');
        const resultBox = document.getElementById('admin-json-result');
        let payload = null;
        try {
            payload = JSON.parse(text);
        } catch (err) {
            if (status) status.innerHTML = `<span style="color:#d93025;">JSON 解析失败：${esc(err.message)}</span>`;
            return;
        }
        if (!payload || typeof payload !== 'object') {
            if (status) status.innerHTML = '<span style="color:#d93025;">JSON 顶层必须是一个对象</span>';
            return;
        }
        // Both shapes are accepted: {"config": {...}, "dry_run": true} and the
        // bare config object an AI usually prints.
        const body = payload.config ? payload : { config: payload };
        body.dry_run = Boolean(dryRun);

        if (status) status.innerHTML = '<span style="color:var(--fd-text-muted);">正在提交…</span>';
        try {
            const result = await API.admin.applyConfig(body);
            if (resultBox) resultBox.innerHTML = jsonApplyResultHtml(result);
            if (status) status.innerHTML = '';
            const ok = result && result.ok;
            Components.toast(ok ? (dryRun ? '预演通过，未写入任何修改' : '配置已应用') : '配置有问题，见下方清单', ok ? 'success' : 'error');
        } catch (err) {
            const data = err?.data || null;
            if (resultBox && data) resultBox.innerHTML = jsonApplyResultHtml(data);
            if (status) status.innerHTML = `<span style="color:#d93025;">${esc(I18n.error(err?.message) || '提交失败')}</span>`;
        }
    }

    function openJsonApplyModal() {
        Components.showModal('根据 JSON 完成配置', `
            <p style="color:var(--fd-text-muted);font-size:13px;line-height:1.6;margin:0 0 10px;">
                把 AI 给出的 JSON 贴在这里。先点「预演」只会返回「会做什么、和什么冲突」，不会写任何数据；确认无误再点「应用」。
            </p>
            <textarea id="admin-json-text" style="width:100%;height:32vh;min-height:180px;padding:12px;border-radius:6px;border:1px solid #dadce0;background:#fbfbfc;color:#202124;font-size:12px;font-family:ui-monospace,'Consoals',monospace;line-height:1.55;resize:vertical;outline:none;box-sizing:border-box;" spellcheck="false" placeholder='{ "groups": [ { "name": "财务组", "permissions": ["file.upload"] } ] }'></textarea>
            <div id="admin-json-status" style="margin:8px 0 0;font-size:13px;"></div>
            <div id="admin-json-result" style="margin:10px 0 0;font-size:13px;"></div>
        `, [
            { text: '关闭', action: () => {} },
            {
                text: '预演（不写入）',
                close: false,
                action: async () => {
                    await runConfigApply(String(document.getElementById('admin-json-text')?.value || ''), true);
                },
            },
            {
                text: '应用',
                class: 'btn-primary',
                close: false,
                action: async () => {
                    const ok = await Components.confirm('应用这份配置', '确认把这些改动真正写入平台？共享目录与端口改动需要重启服务后才生效。', '应用');
                    if (!ok) return;
                    await runConfigApply(String(document.getElementById('admin-json-text')?.value || ''), false);
                },
            },
        ]);
    }

    function downloadTextFile(content, name, mime = 'text/plain') {
        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function jumpToElement(id) {
        const el = document.getElementById(id);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function bindSectionEvents(scope) {
        const root = scope || getSectionRoot();
        if (!root) return;

        root.querySelectorAll('[data-admin-tip]').forEach((circle) => {
            const tooltip = document.getElementById('admin-chart-tooltip');
            if (!tooltip) return;
            circle.addEventListener('mouseenter', (e) => {
                tooltip.textContent = circle.getAttribute('data-admin-tip') || '';
                tooltip.classList.remove('hidden');
                const rect = e.target.getBoundingClientRect();
                tooltip.style.left = `${rect.left + window.scrollX + 12}px`;
                tooltip.style.top = `${rect.top + window.scrollY - 24}px`;
            });
            circle.addEventListener('mouseleave', () => tooltip.classList.add('hidden'));
        });

        root.querySelectorAll('[data-mount-field]').forEach((input) => {
            const handler = () => {
                const index = Number(input.getAttribute('data-mount-index'));
                const item = state.mountsDraft[index];
                if (!item) return;
                const field = input.getAttribute('data-mount-field');
                if (field === 'enabled') item.enabled = input.checked;
                else if (field === 'user_ids') item.user_ids = Array.from(input.selectedOptions || []).map((o) => o.value).filter(Boolean);
                else if (field === 'write_groups') item.write_groups = Array.from(input.selectedOptions || []).map((o) => o.value).filter(Boolean);
                else if (field === 'write_users') {
                    item.write_users = Array.from(input.selectedOptions || []).map((o) => o.value).filter(Boolean);
                    // Write grantees must also be able to see a restricted mount.
                    if (String(item.visibility || 'public') === 'restricted') {
                        const visible = new Set(Array.isArray(item.user_ids) ? item.user_ids : []);
                        item.write_users.forEach((id) => visible.add(id));
                        item.user_ids = Array.from(visible);
                    }
                }
                else if (field === 'create_groups') item.create_groups = Array.from(input.selectedOptions || []).map((o) => o.value).filter(Boolean);
                else if (field === 'create_users') {
                    item.create_users = Array.from(input.selectedOptions || []).map((o) => o.value).filter(Boolean);
                    // An upload-only grantee also needs to see a restricted mount.
                    if (String(item.visibility || 'public') === 'restricted') {
                        const visible = new Set(Array.isArray(item.user_ids) ? item.user_ids : []);
                        item.create_users.forEach((id) => visible.add(id));
                        item.user_ids = Array.from(visible);
                    }
                }
                else if (field) item[field] = input.value;
                if (field === 'visibility' && String(item.visibility) === 'restricted') {
                    // Whatever the order the admin picks things in, a write or
                    // create grantee must stay visible.
                    const visible = new Set(Array.isArray(item.user_ids) ? item.user_ids : []);
                    (Array.isArray(item.write_users) ? item.write_users : []).forEach((id) => visible.add(id));
                    (Array.isArray(item.create_users) ? item.create_users : []).forEach((id) => visible.add(id));
                    item.user_ids = Array.from(visible);
                }
                state.systemDirty = true;
                updateSystemStatus();
                if (field === 'visibility' || field === 'mode') renderSection();
            };
            input.addEventListener('input', handler);
            input.addEventListener('change', handler);
        });

        root.querySelectorAll('[data-system-field]').forEach((input) => {
            const handler = () => {
                if (!state.systemConfig) return;
                if (input.getAttribute('data-system-field') === 'port') {
                    const port = Number(input.value);
                    if (port > 0) state.systemConfig.port = port;
                }
                state.systemDirty = true;
                updateSystemStatus();
            };
            input.addEventListener('input', handler);
            input.addEventListener('change', handler);
        });

        root.querySelectorAll('[data-admin-action]').forEach((btn) => {
            btn.addEventListener('click', async (e) => {
                e.preventDefault();
                const action = btn.getAttribute('data-admin-action');
                const userId = btn.getAttribute('data-user-id') || '';

                if (action === 'mount-add') {
                    openMountEditor(-1);
                    return;
                }

                if (action === 'mount-edit') {
                    openMountEditor(Number(btn.getAttribute('data-index')));
                    return;
                }

                if (false) {
                    state.systemDirty = true;

                    const tbody = document.getElementById('mounts-tbody');
                    if (!tbody) {
                        renderSection();
                        return;
                    }

                    const idx = state.mountsDraft.length - 1;
                    const emptyBefore = idx === 0;
                    const rowHtml = `
                        <tr>
                            <td><input class="gd-input" data-mount-index="${idx}" data-mount-field="name" value="" placeholder="例如：公共资料"></td>
                            <td><input class="gd-input" data-mount-index="${idx}" data-mount-field="path" value="" placeholder="例如：D:\\共享资料"></td>
                            <td>
                                <select class="gd-input" data-mount-index="${idx}" data-mount-field="mode">
                                    <option value="ro" selected>只读</option>
                                    <option value="rw">读写</option>
                                </select>
                            </td>
                            <td>
                                <select class="gd-input" data-mount-index="${idx}" data-mount-field="visibility">
                                    <option value="public" selected>公开所有人</option>
                                    <option value="users">仅登录用户</option>
                                    <option value="restricted">指定用户</option>
                                </select>
                            </td>
                            <td style="text-align:center;"><input type="checkbox" data-mount-index="${idx}" data-mount-field="enabled" checked></td>
                            <td style="text-align:right;"><button class="gd-btn-outline" data-admin-action="mount-remove" data-index="${idx}">删除</button></td>
                        </tr>`;

                    // Redraw only the table body. The cards above, the table head and
                    // the rest of the section stay as they are, so adding a row no
                    // longer looks like the page reloaded.
                    tbody.innerHTML = emptyBefore ? rowHtml : `${tbody.innerHTML}${rowHtml}`;
                    bindSectionEvents(tbody);

                    const saveBtn = document.getElementById('system-save-btn');
                    if (saveBtn) {
                        try { saveBtn.removeAttribute('disabled'); } catch { saveBtn.disabled = false; }
                    }

                    const nameInputs = tbody.querySelectorAll('[data-mount-field="name"]');
                    const lastInput = nameInputs[nameInputs.length - 1];
                    if (lastInput) {
                        try { lastInput.focus({ preventScroll: true }); } catch { lastInput.focus(); }
                    }
                    return;
                }

                if (action === 'mount-remove') {
                    state.mountsDraft.splice(Number(btn.getAttribute('data-index')), 1);
                    state.systemDirty = true;
                    renderSection();
                    return;
                }

                if (action === 'system-save') {
                    await saveSystemConfig();
                    return;
                }

                if (action === 'reload-system-config') {
                    await loadSystemConfig();
                    renderSection();
                    return;
                }

                if (action === 'copy-public-url') {
                    try {
                        await navigator.clipboard.writeText(publicShareURL());
                        Components.toast('已复制到剪贴板', 'success');
                    } catch {
                        Components.toast(publicShareURL(), 'info');
                    }
                    return;
                }

                if (action === 'restart-server') {
                    if (!window.confirm('确定要立即重启服务吗？正在进行的传输会中断，页面稍后会自动刷新。')) return;
                    try {
                        await API.admin.restartServer();
                        Components.toast('正在重启服务，请稍候…', 'info');
                        setTimeout(() => waitForServer(0), 2500);
                    } catch (err) {
                        Components.toast(`重启失败：${err.message}`, 'error');
                    }
                    return;
                }

                if (action === 'users-filter') {
                    state.usersFilter = btn.getAttribute('data-filter') || 'all';
                    state.usersPage = 1;
                    renderSection();
                    return;
                }

                if (action === 'toggle-user-select') {
                    if (btn.checked) state.userSelection.add(userId);
                    else state.userSelection.delete(userId);
                    renderSection();
                    return;
                }

                if (action === 'toggle-all-users') {
                    const check = btn.checked;
                    const filtered = state.users.filter((u) => {
                        if (state.usersFilter === 'admin') return String(u.role || '').toLowerCase() === 'admin';
                        if (state.usersFilter === 'active') return getUserStatus(u) === 'active';
                        if (state.usersFilter === 'suspended') return getUserStatus(u) === 'suspended';
                        return true;
                    });
                    filtered.forEach((u) => {
                        if (check) state.userSelection.add(u.id);
                        else state.userSelection.delete(u.id);
                    });
                    renderSection();
                    return;
                }

                if (action === 'toggle-user-menu') {
                    const next = state.usersMenuOpen === userId ? '' : userId;
                    closeAllRowMenus();
                    state.usersMenuOpen = next;
                    if (next) {
                        const menu = document.getElementById(`user-menu-${next}`);
                        menu?.classList.remove('hidden');
                    }
                    return;
                }

                if (['open-user-drawer', 'change-role', 'reset-password', 'adjust-quota', 'toggle-suspend', 'delete-user'].includes(action)) {
                    if (action === 'open-user-drawer') {
                        state.drawerUserId = userId;
                        state.drawerBreakdown = null;
                        renderSection();
                        API.admin.storageBreakdown(userId)
                            .then((res) => {
                                if (state.drawerUserId !== userId) return;
                                state.drawerBreakdown = res?.breakdown || null;
                                renderSection();
                            })
                            .catch(() => {
                                if (state.drawerUserId !== userId) return;
                                state.drawerBreakdown = null;
                            });
                        return;
                    }
                    await handleUserAction(action, userId);
                    return;
                }

                if (action === 'close-user-drawer') {
                    state.drawerUserId = '';
                    state.drawerBreakdown = null;
                    renderSection();
                    return;
                }

                if (action === 'toggle-inline-edit') {
                    const form = document.getElementById('drawer-edit-form');
                    form?.classList.toggle('hidden');
                    return;
                }

                if (action === 'save-inline-edit') {
                    const user = userById(userId);
                    if (!user) return;
                    const name = String(document.getElementById('drawer-name')?.value || '').trim();
                    const email = String(document.getElementById('drawer-email')?.value || '').trim();
                    const role = String(document.getElementById('drawer-role')?.value || 'user').toLowerCase();
                    const quotaGb = Math.max(1, asNumber(document.getElementById('drawer-quota')?.value, 10));
                    const email2fa = Boolean(document.getElementById('drawer-2fa')?.checked);
                    if (!name || !email.includes('@')) {
                        Components.toast(I18n.t("Please fill valid name and e-mail"), 'error');
                        return;
                    }
                    const groupId = String(document.getElementById('drawer-group')?.value || '').trim();
                    const extraPermissions = Array.from(document.querySelectorAll('[data-drawer-extra]'))
                        .filter((el) => el.checked)
                        .map((el) => el.value);
                    await API.admin.updateUser(userId, {
                        username: name,
                        email,
                        role,
                        quota_bytes: Math.round(quotaGb * (1024 ** 3)),
                        email_2fa_enabled: email2fa,
                        group_id: groupId || undefined,
                        extra_permissions: extraPermissions,
                    }).catch((err) => {
                        Components.toast(err.message, 'error');
                        throw err;
                    });
                    Components.toast(I18n.t("User updated"), 'success');
                    await load('users');
                    state.drawerUserId = userId;
                    try {
                        const res = await API.admin.storageBreakdown(userId);
                        state.drawerBreakdown = res?.breakdown || null;
                    } catch (_) {
                        state.drawerBreakdown = null;
                    }
                    renderSection();
                    return;
                }

                if (action === 'open-invite-modal') {
                    openInviteModal();
                    return;
                }

                if (action === 'bulk-suspend') {
                    try {
                        await Promise.all([...state.userSelection].map((id) => API.admin.updateUser(id, { suspended: true })));
                        Components.toast(I18n.t("Selected users suspended"), 'success');
                        state.userSelection.clear();
                        await load(state.section);
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Failed to suspend users"), 'error');
                    }
                    return;
                }

                if (action === 'bulk-delete') {
                    const ok = await Components.confirm(
                        I18n.t("Delete selected users"),
                        I18n.t("This permanently deletes the selected accounts and all of their files, folders, and devices. This cannot be undone."),
                        I18n.t("Delete"),
                    );
                    if (!ok) return;
                    let deleted = 0;
                    const failures = [];
                    for (const id of state.userSelection) {
                        try {
                            await API.admin.deleteUser(id);
                            deleted += 1;
                        } catch (err) {
                            failures.push(err?.message || 'failed');
                        }
                    }
                    state.userSelection.clear();
                    await load('users');
                    if (failures.length && deleted === 0) {
                        Components.toast(failures[0], 'error');
                    } else if (failures.length) {
                        Components.toast(I18n.t('Deleted {0}; {1} failed ({2})', { 0: deleted, 1: failures.length, 2: I18n.error(failures[0]) }), 'warning');
                    } else {
                        Components.toast(I18n.t("Deleted {0} user(s) and their files", { 0: deleted }), 'success');
                    }
                    return;
                }

                if (action === 'bulk-role') {
                    const role = await Components.prompt(I18n.t("New role for selected users"), 'user');
                    if (!role) return;
                    for (const id of state.userSelection) {
                        await API.admin.updateUser(id, { role: role.toLowerCase() }).catch(() => {});
                    }
                    Components.toast(I18n.t("Role changed for selected users"), 'success');
                    await load('users');
                    return;
                }

                if (action === 'bulk-quota') {
                    const quota = await promptQuota(I18n.t("New quota"), 10);
                    if (!quota) return;
                    const bytes = Math.round(Math.max(1, asNumber(quota, 10)) * (1024 ** 3));
                    for (const id of state.userSelection) {
                        await API.admin.updateUser(id, { quota_bytes: bytes }).catch(() => {});
                    }
                    Components.toast(I18n.t("Quota updated for selected users"), 'success');
                    await load('users');
                    return;
                }

                if (action === 'group-add') {
                    state.groupDraft.push({ id: '', name: '', description: '', permissions: ['file.upload', 'folder.create'], user_count: 0 });
                    state.groupsDirty = true;
                    renderSection();
                    return;
                }

                if (action === 'group-remove') {
                    const idx = Number(btn.getAttribute('data-index'));
                    const row = state.groupDraft[idx];
                    if (!row) return;
                    if (!row.id) {
                        state.groupDraft.splice(idx, 1);
                        state.groupsDirty = true;
                        renderSection();
                        return;
                    }
                    const ok = await Components.confirm('删除用户组', `删除“${row.name}”？组内 ${row.user_count || 0} 个用户会回到默认用户组。`, '删除');
                    if (!ok) return;
                    try {
                        await API.admin.deleteGroup(row.id);
                        Components.toast('用户组已删除', 'success');
                        await load('groups');
                    } catch (err) {
                        Components.toast(err?.message || '删除失败', 'error');
                    }
                    return;
                }

                if (action === 'group-save') {
                    const failures = [];
                    for (const row of state.groupDraft) {
                        const name = String(row.name || '').trim();
                        if (!name) {
                            failures.push('组名不能为空');
                            continue;
                        }
                        const payload = {
                            name,
                            description: String(row.description || '').trim(),
                            permissions: row.permissions || [],
                        };
                        try {
                            if (row.id) await API.admin.updateGroup(row.id, payload);
                            else await API.admin.createGroup(payload);
                        } catch (err) {
                            failures.push(`${name}: ${err?.message || '保存失败'}`);
                        }
                    }
                    Components.toast(failures.length ? failures[0] : '用户组已保存', failures.length ? 'error' : 'success');
                    await load('groups');
                    return;
                }

                if (action === 'users-prev' || action === 'users-next' || action === 'users-per-page') {
                    if (action === 'users-prev') state.usersPage -= 1;
                    if (action === 'users-next') state.usersPage += 1;
                    if (action === 'users-per-page') {
                        state.usersPerPage = asNumber(btn.value, 25);
                        state.usersPage = 1;
                    }
                    renderSection();
                    return;
                }
                if (action === 'users-goto-page') {
                    state.usersPage = asNumber(btn.getAttribute('data-page'), 1);
                    renderSection();
                    return;
                }

                if (action === 'storage-users-prev' || action === 'storage-users-next' || action === 'storage-users-per-page') {
                    if (action === 'storage-users-prev') state.storageUserPage -= 1;
                    if (action === 'storage-users-next') state.storageUserPage += 1;
                    if (action === 'storage-users-per-page') {
                        state.storageUserPerPage = asNumber(btn.value, 25);
                        state.storageUserPage = 1;
                    }
                    renderSection();
                    return;
                }
                if (action === 'storage-users-goto-page') {
                    state.storageUserPage = asNumber(btn.getAttribute('data-page'), 1);
                    renderSection();
                    return;
                }

                if (action === 'delete-large-file') {
                    const fileId = btn.getAttribute('data-file-id');
                    const ok = await Components.confirm(I18n.t("Delete large file"), I18n.t("This operation is irreversible."), I18n.t("Delete"));
                    if (!ok) return;
                    await API.files.delete(fileId).catch((err) => Components.toast(err.message, 'error'));
                    Components.toast(I18n.t("File moved to trash"), 'success');
                    await load('storage');
                    return;
                }

                if (action === 'cleanup-trash') {
                    const ok = await Components.confirm(I18n.t("Empty trash older than 30 days"), I18n.t("Trashed files and folders older than 30 days will be permanently deleted."), I18n.t("Empty"));
                    if (!ok) return;
                    try {
                        const res = await API.admin.purgeTrash(30);
                        Components.toast(formatPurgeTrashResult(res), 'success');
                        await load('storage');
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Trash cleanup failed"), 'error');
                    }
                    return;
                }
                if (action === 'cleanup-duplicates') {
                    const ok = await Components.confirm(I18n.t("Remove duplicate files"), I18n.t("In each duplicate group the newest copy is kept; older copies are permanently deleted."), I18n.t("Remove"));
                    if (!ok) return;
                    try {
                        const res = await API.admin.purgeDuplicates();
                        Components.toast(I18n.t("Removed {0} duplicate file(s)", { 0: res.removed_files || 0 }), 'success');
                        await load('storage');
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Duplicate cleanup failed"), 'error');
                    }
                    return;
                }
                if (action === 'cleanup-notify') {
                    return;
                }

                if (action === 'apply-activity-filters') {
                    const select = document.getElementById('admin-activity-users');
                    const selected = Array.from(select?.selectedOptions || []).map((o) => o.value);
                    state.activityFilters.users = selected;
                    const nextAction = String(document.getElementById('admin-activity-action')?.value || 'all');
                    state.activityFilters.action = ['all', 'login', 'failed_login'].includes(nextAction) ? nextAction : 'all';
                    state.activityFilters.from = String(document.getElementById('admin-activity-from')?.value || '');
                    state.activityFilters.to = String(document.getElementById('admin-activity-to')?.value || '');
                    state.activityPage = 1;
                    renderSection();
                    return;
                }

                if (action === 'toggle-activity-row') {
                    const rowId = btn.getAttribute('data-activity-id');
                    if (!rowId) return;
                    if (state.expandedActivity.has(rowId)) state.expandedActivity.delete(rowId);
                    else state.expandedActivity.add(rowId);
                    renderSection();
                    return;
                }

                if (action === 'activity-prev' || action === 'activity-next' || action === 'activity-per-page') {
                    if (action === 'activity-prev') state.activityPage -= 1;
                    if (action === 'activity-next') state.activityPage += 1;
                    if (action === 'activity-per-page') {
                        state.activityPerPage = asNumber(btn.value, 25);
                        state.activityPage = 1;
                    }
                    renderSection();
                    return;
                }
                if (action === 'activity-goto-page') {
                    state.activityPage = asNumber(btn.getAttribute('data-page'), 1);
                    renderSection();
                    return;
                }
                if (action === 'clear-activity-filter') {
                    const key = btn.getAttribute('data-filter-key');
                    if (key === 'action') state.activityFilters.action = 'all';
                    if (key === 'from') state.activityFilters.from = '';
                    if (key === 'to') state.activityFilters.to = '';
                    renderSection();
                    return;
                }
                if (action === 'toggle-live') {
                    state.activityLive = btn.checked;
                    if (state.liveTimer) {
                        clearInterval(state.liveTimer);
                        state.liveTimer = null;
                    }
                    if (state.activityLive) {
                        state.liveTimer = setInterval(async () => {
                            const latest = await API.admin.activity(1, 30).catch(() => ({ activities: [] }));
                            const fresh = Array.isArray(latest.activities) ? latest.activities : [];
                            if (fresh.length) {
                                state.activities = fresh;
                                renderSection();
                            }
                        }, 6000);
                    }
                    renderSection();
                    return;
                }

                if (action === 'export-activity-csv') {
                    const rows = filteredActivityList();
                    const quote = (x) => `"${String(x || '').replace(/"/g, '""')}"`;
                    // English keeps the machine-friendly header; other languages get readable columns.
                    const header = I18n.language === 'en'
                        ? 'timestamp,user,action,target,ip,device,status'
                        : ['Time', 'User', 'Action', 'Target', 'IP Address', 'Device', 'Status'].map((h) => quote(I18n.t(h))).join(',');
                    const csv = [header]
                        .concat(rows.map((r) => [r.created_at, r.username, I18n.label(r.action), r.target_name, r.ip, r.device, I18n.label(r.status)].map(quote).join(',')))
                        .join('\n');
                    downloadTextFile(Components.csvForExcel(csv), `activity-${Date.now()}.csv`, 'text/csv');
                    return;
                }

                if (action === 'export-activity-json') {
                    const rows = filteredActivityList();
                    downloadTextFile(JSON.stringify(rows, null, 2), `activity-${Date.now()}.json`, 'application/json');
                    return;
                }

                if (action === 'jump-failed') {
                    jumpToElement('security-failed');
                    return;
                }
                if (action === 'jump-ip-list') {
                    jumpToElement('security-ip-list');
                    return;
                }

                if (action === 'revoke-all-sessions') {
                    const ok = await Components.confirm(I18n.t("Revoke all sessions"), I18n.t("All active sessions will be terminated. This cannot be undone."), I18n.t("Revoke"));
                    if (!ok) return;
                    try {
                        await API.admin.revokeAllSessions();
                        Components.toast(I18n.t("All sessions revoked"), 'success');
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Failed to revoke sessions"), 'error');
                    }
                    return;
                }

                if (action === 'revoke-session') {
                    Components.toast(I18n.t("Per-session revoke is not available yet. Use Revoke all."), 'info');
                    return;
                }

                if (action === 'toggle-ip-block' || action === 'toggle-block-ip') {
                    const ip = btn.getAttribute('data-ip');
                    if (!ip) return;
                    const blocked = btn.type === 'checkbox' ? btn.checked : btn.getAttribute('data-blocked') === '1';
                    const list = state.settingsDraft.security.blocklist || [];
                    if (blocked) {
                        if (!list.some((x) => x.ip === ip)) {
                            state.settingsDraft.security.blocklist.push({ ip, by: getCurrentUser().username || 'admin', at: nowISO(), note: 'Blocked from security panel' });
                        }
                    } else {
                        state.settingsDraft.security.blocklist = list.filter((x) => x.ip !== ip);
                    }
                    try {
                        await persistSettingsNow({ silent: true });
                        Components.toast(I18n.t("IP blocklist updated"), 'success');
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Failed to save blocklist"), 'error');
                    }
                    renderSection();
                    return;
                }

                if (action === 'switch-list-tab') {
                    state.listTab = btn.getAttribute('data-tab') || 'allowlist';
                    renderSection();
                    return;
                }

                if (action === 'add-ip-entry') {
                    const ip = String(document.getElementById('admin-ip-input')?.value || '').trim();
                    const note = String(document.getElementById('admin-ip-note')?.value || '').trim();
                    const isIpLike = /^\d{1,3}(\.\d{1,3}){3}$/.test(ip);
                    if (!isIpLike) {
                        Components.toast(I18n.t("Enter a valid IPv4 address"), 'error');
                        return;
                    }
                    const key = state.listTab === 'allowlist' ? 'allowlist' : 'blocklist';
                    const list = state.settingsDraft.security[key] || [];
                    if (list.some((x) => x.ip === ip)) {
                        Components.toast(I18n.t("IP already exists in list"), 'warning');
                        return;
                    }
                    list.push({ ip, by: getCurrentUser().username || 'admin', at: nowISO(), note });
                    state.settingsDraft.security[key] = list;
                    try {
                        await persistSettingsNow({ silent: true });
                        Components.toast(I18n.t("IP list updated"), 'success');
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Failed to save IP list"), 'error');
                    }
                    renderSection();
                    return;
                }

                if (action === 'remove-ip-entry') {
                    const tab = btn.getAttribute('data-tab');
                    const ip = btn.getAttribute('data-ip');
                    if (!tab || !ip) return;
                    state.settingsDraft.security[tab] = (state.settingsDraft.security[tab] || []).filter((x) => x.ip !== ip);
                    try {
                        await persistSettingsNow({ silent: true });
                        Components.toast(I18n.t("IP list updated"), 'success');
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Failed to save IP list"), 'error');
                    }
                    renderSection();
                    return;
                }

                if (action === 'toggle-require-2fa') {
                    const next = btn.type === 'checkbox' ? !btn.checked : Boolean(btn.checked);
                    state.settingsDraft.security.require_2fa = next;
                    try {
                        await persistSettingsNow({ silent: true });
                        Components.toast(I18n.t("2FA requirement saved"), 'success');
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Failed to save 2FA setting"), 'error');
                    }
                    renderSection();
                    return;
                }

                if (action === 'send-2fa-reminder') {
                    try {
                        const result = await API.admin.send2FAReminder();
                        const sent = Number(result?.sent || 0);
                        Components.toast(sent > 0 ? I18n.t("2FA reminders sent to {0} user(s)", { 0: sent }) : (result?.message || I18n.t("No reminders sent")), sent > 0 ? 'success' : 'info');
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Failed to send reminders"), 'error');
                    }
                    return;
                }

                if (action === 'rotate-keys') {
                    const ok = await Components.confirm(I18n.t("Record key rotation"), I18n.t("This only saves a rotation timestamp in settings. It does not re-encrypt stored files yet."), I18n.t("Record"));
                    if (!ok) return;
                    state.settingsDraft.security.last_key_rotation = nowISO();
                    try {
                        await persistSettingsNow({ silent: true });
                        Components.toast(I18n.t("Key rotation timestamp saved"), 'success');
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Failed to save setting"), 'error');
                    }
                    renderSection();
                    return;
                }

                if (action === 'switch-settings-tab') {
                    state.settingsTab = btn.getAttribute('data-tab') || 'general';
                    renderSection();
                    return;
                }

                if (action === 'add-type-chip') {
                    if (state.settingsDraft.general.allowed_types_unlimited) return;
                    const input = document.getElementById('new-type-chip');
                    const value = String(input?.value || '').replace(/^\./, '').trim().toLowerCase();
                    if (!value) return;
                    if (!state.settingsDraft.general.allowed_types.includes(value)) {
                        state.settingsDraft.general.allowed_types.push(value);
                        state.settingsDirty = true;
                        validateSettings();
                    }
                    renderSection();
                    return;
                }

                if (action === 'remove-type-chip') {
                    if (state.settingsDraft.general.allowed_types_unlimited) return;
                    const type = btn.getAttribute('data-type');
                    state.settingsDraft.general.allowed_types = state.settingsDraft.general.allowed_types.filter((x) => x !== type);
                    state.settingsDirty = true;
                    validateSettings();
                    renderSection();
                    return;
                }

                if (action === 'send-test-email') {
                    const target = String(document.getElementById('test-email-input')?.value || '').trim();
                    if (!target.includes('@')) {
                        Components.toast(I18n.t("Enter valid target e-mail"), 'error');
                        return;
                    }
                    
                    const btn = e.target.closest('button');
                    const originalHtml = btn.innerHTML;
                    btn.innerHTML = `<span class="spinner" style="width: 14px; height: 14px; margin-right: 6px;"></span> ${I18n.t("Sending...")}`;
                    btn.disabled = true;
                    
                    const eConfig = state.settingsDraft.email;
                    fetch('/api/v1/admin/test-email', {
                        method: 'POST',
                        headers: { 
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${localStorage.getItem('fd_access_token') || ''}`
                        },
                        body: JSON.stringify({
                            to_address: target,
                            smtp_server: eConfig.smtp_server,
                            smtp_port: parseInt(eConfig.smtp_port, 10),
                            smtp_user: eConfig.smtp_user,
                            smtp_pass: eConfig.smtp_pass,
                            from_address: eConfig.from_address,
                            from_name: eConfig.from_name,
                            tls: eConfig.tls
                        })
                    }).then(async (res) => {
                        const data = await res.json().catch(() => ({}));
                        if (!res.ok) throw new Error(data.error || I18n.t("Failed to send test email"));
                        
                        const resultDiv = document.getElementById('test-email-result');
                        if (resultDiv) {
                            resultDiv.style.display = 'block';
                            resultDiv.style.color = '#188038';
                            resultDiv.style.backgroundColor = '#E6F4EA';
                            resultDiv.style.padding = '8px 12px';
                            resultDiv.style.borderRadius = '4px';
                            resultDiv.innerHTML = `<strong>${I18n.t("Success!")}</strong> ${I18n.t('The test email was successfully delivered to {0}.', { 0: esc(target) })}`;
                        }
                        Components.toast(I18n.t("Test email sent to {0}", { 0: target }), 'success');
                    }).catch((err) => {
                        const resultDiv = document.getElementById('test-email-result');
                        if (resultDiv) {
                            resultDiv.style.display = 'block';
                            resultDiv.style.color = '#D93025';
                            resultDiv.style.backgroundColor = '#FCE8E6';
                            resultDiv.style.padding = '8px 12px';
                            resultDiv.style.borderRadius = '4px';
                            resultDiv.innerHTML = `<strong>${I18n.t("Error:")}</strong> ${esc(I18n.error(err.message))}`;
                        }
                        Components.toast(err.message, 'error');
                    }).finally(() => {
                        btn.innerHTML = originalHtml;
                        btn.disabled = false;
                    });
                    return;
                }

                if (action === 'run-backup-now') {
                    const progress = document.getElementById('backup-progress-fill');
                    if (progress) progress.style.width = '20%';
                    try {
                        const res = await fetch('/api/v1/admin/backup/run', {
                            method: 'POST',
                            headers: {
                                'Authorization': `Bearer ${localStorage.getItem('fd_access_token') || ''}`,
                            },
                        });
                        const data = await res.json().catch(() => ({}));
                        if (!res.ok) throw new Error(data.error || I18n.t("Backup failed"));
                        if (progress) progress.style.width = '100%';
                        const list = await API.admin.listBackups().catch(() => ({ backups: [] }));
                        state.backups = Array.isArray(list.backups) ? list.backups : [];
                        Components.toast(I18n.t("Settings backup created"), 'success');
                        renderSection();
                    } catch (err) {
                        if (progress) progress.style.width = '0%';
                        Components.toast(I18n.error(err.message) || I18n.t("Backup failed"), 'error');
                    }
                    return;
                }

                if (action === 'backup-download') {
                    const filename = btn.getAttribute('data-backup-filename');
                    if (!filename) return;
                    try {
                        await API.admin.downloadBackup(filename);
                        Components.toast(I18n.t("Download started"), 'success');
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Download failed"), 'error');
                    }
                    return;
                }
                if (action === 'backup-restore') {
                    const filename = btn.getAttribute('data-backup-filename');
                    if (!filename) return;
                    const ok = await Components.confirm(I18n.t("Restore settings backup"), I18n.t("This will merge saved admin settings into the server. Continue?"), I18n.t("Restore"));
                    if (!ok) return;
                    try {
                        await API.admin.restoreBackup(filename);
                        const data = await fetchServerSettings();
                        if (data) {
                            applyServerSettings(data);
                        }
                        if (I18n.resolve(state.settings.general?.language) !== I18n.language) {
                            window.location.reload();
                            return;
                        }
                        Components.toast(I18n.t("Settings restored from backup"), 'success');
                        renderSection();
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Restore failed"), 'error');
                    }
                    return;
                }
                if (action === 'backup-delete') {
                    const filename = btn.getAttribute('data-backup-filename');
                    if (!filename) return;
                    const ok = await Components.confirm(I18n.t("Delete backup"), I18n.t("Delete {0}?", { 0: filename }), I18n.t("Delete"));
                    if (!ok) return;
                    try {
                        await API.admin.deleteBackup(filename);
                        state.backups = state.backups.filter((b) => b.filename !== filename);
                        Components.toast(I18n.t("Backup deleted"), 'success');
                        renderSection();
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Delete failed"), 'error');
                    }
                    return;
                }

                if (action === 'logo-upload-prompt') {
                    Components.toast(I18n.t("Logo uploader opened (drag & drop supported in full settings backend)"), 'info');
                    return;
                }

                if (action === 'cancel-settings') {
                    state.settingsDraft = clone(state.settings);
                    state.settingsDirty = false;
                    state.settingsErrors = {};
                    renderSection();
                    return;
                }

                if (action === 'save-settings') {
                    if (!validateSettings()) {
                        renderSection();
                        return;
                    }
                    try {
                        await persistSettingsNow();
                        if (I18n.resolve(state.settings.general?.language) !== I18n.language) {
                            window.location.reload();
                            return;
                        }
                    } catch (e) {
                        Components.toast(I18n.error(e?.message) || I18n.t("Settings save failed"), 'error');
                        return;
                    }
                    renderSection();
                    return;
                }

                if (action === 'danger-clear-trash') {
                    const ok = await Components.confirm(I18n.t("Clear all trash"), I18n.t("This cannot be undone and all trashed files and folders will be permanently deleted."), I18n.t("Clear"));
                    if (!ok) return;
                    try {
                        const res = await API.admin.purgeTrash(0);
                        Components.toast(formatPurgeTrashResult(res, I18n.t("Cleared")), 'success');
                        await load('storage');
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Failed to clear trash"), 'error');
                    }
                    return;
                }

                if (action === 'danger-reset-sessions') {
                    const ok = await Components.confirm(I18n.t("Reset all user sessions"), I18n.t("All users will be logged out immediately."), I18n.t("Reset"));
                    if (!ok) return;
                    try {
                        await API.admin.revokeAllSessions();
                        Components.toast(I18n.t("All user sessions reset"), 'success');
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Failed to reset sessions"), 'error');
                    }
                    return;
                }

                if (action === 'danger-wipe-data') {
                    const confirmWord = String(document.getElementById('danger-confirm-input')?.value || '').trim();
                    if (confirmWord !== 'WIPE') {
                        Components.toast(I18n.t("Type WIPE to proceed"), 'warning');
                        return;
                    }
                    const finalOk = await Components.confirm(I18n.t("Final confirmation"), I18n.t("All files and user data will be irreversibly destroyed. Your admin account and settings are kept."), I18n.t("Wipe"));
                    if (!finalOk) return;
                    try {
                        await API.admin.wipeAllData();
                        Components.toast(I18n.t("All data wiped"), 'success');
                        history.pushState(null, '', '/files');
                        window.dispatchEvent(new Event('popstate'));
                    } catch (err) {
                        Components.toast(I18n.error(err?.message) || I18n.t("Wipe failed"), 'error');
                    }
                    return;
                }
            });
        });

        root.querySelectorAll('select[data-admin-action]').forEach((sel) => {
            sel.addEventListener('change', () => {
                sel.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            });
        });

        root.querySelectorAll('[data-group-index]').forEach((input) => {
            const handler = () => {
                const idx = Number(input.getAttribute('data-group-index'));
                const field = input.getAttribute('data-group-field');
                const row = state.groupDraft[idx];
                if (!row) return;
                if (field === 'permissions') {
                    const set = new Set(row.permissions || []);
                    if (input.checked) set.add(input.value);
                    else set.delete(input.value);
                    row.permissions = CAPABILITIES.filter((c) => set.has(c));
                } else {
                    row[field] = input.value;
                }
                state.groupsDirty = true;
                const saveBtn = document.getElementById('groups-save-btn');
                if (saveBtn) saveBtn.disabled = false;
            };
            input.addEventListener('input', handler);
            input.addEventListener('change', handler);
        });

        root.querySelectorAll('[data-setting]').forEach((input) => {
            const isCheckbox = input.type === 'checkbox';
            const handler = () => {
                const key = input.getAttribute('data-setting');
                const value = isCheckbox ? Boolean(input.checked) : input.value;
                const previous = getSetting(key);
                if (typeof previous === 'number') {
                    setSetting(key, asNumber(value, previous));
                } else {
                    setSetting(key, value);
                }
                state.settingsDirty = JSON.stringify(state.settingsDraft) !== JSON.stringify(state.settings);
                validateSettings();
                if (key === 'general.allowed_types_unlimited' && state.section === 'settings' && state.settingsTab === 'general') {
                    renderSection();
                    return;
                }
                if (state.section === 'settings') {
                    const saveBtn = document.querySelector('[data-admin-action="save-settings"]');
                    if (saveBtn) saveBtn.disabled = !state.settingsDirty || Object.keys(state.settingsErrors).length > 0;
                }
            };
            input.addEventListener('input', handler);
            input.addEventListener('change', handler);
        });

        const search = document.getElementById('admin-users-search');
        if (search) {
            search.addEventListener('input', () => {
                state.usersSearch = search.value;
                state.usersPage = 1;
                renderSection();
            });
        }

        const typeInput = document.getElementById('new-type-chip');
        if (typeInput) {
            typeInput.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter' || Components.isComposing(e)) return;
                if (state.settingsDraft.general.allowed_types_unlimited) return;
                e.preventDefault();
                const value = String(typeInput.value || '').replace(/^\./, '').trim().toLowerCase();
                if (!value) return;
                if (!state.settingsDraft.general.allowed_types.includes(value)) {
                    state.settingsDraft.general.allowed_types.push(value);
                    state.settingsDirty = true;
                    validateSettings();
                }
                renderSection();
            });
        }

        const wipeInput = document.getElementById('danger-confirm-input');
        const wipeBtn = document.getElementById('danger-wipe-btn');
        if (wipeInput && wipeBtn) {
            const updateWipe = () => {
                wipeBtn.disabled = String(wipeInput.value || '').trim() !== 'WIPE';
            };
            wipeInput.addEventListener('input', updateWipe);
            updateWipe();
        }

        const shell = document.getElementById('admin-shell');
        shell?.addEventListener('click', (e) => {
            if (!e.target.closest('[data-admin-action="toggle-user-menu"]') && !e.target.closest('.gd-popup-menu')) {
                closeAllRowMenus();
            }
        });
    }

    return {
        load,
    };
})();