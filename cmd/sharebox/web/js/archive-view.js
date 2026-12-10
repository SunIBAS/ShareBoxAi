// ZIP archive browsing for the in-app preview.
// The central directory is read once; folder contents are rendered only when a
// folder is expanded, and file contents are decompressed only when opened.
const ArchiveView = (() => {
    const SIG_EOCD = 0x06054b50;
    const SIG_ZIP64_LOC = 0x07064b50;
    const SIG_ZIP64_EOCD = 0x06064b50;
    const SIG_CD = 0x02014b50;
    const SIG_LOCAL = 0x04034b50;
    const ROW_CHUNK = 300;

    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

    const OFFICE_PREVIEW_EXTS = new Set(['doc', 'docx', 'odt', 'rtf', 'ppt', 'pptx', 'odp']);
    const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif', 'ico', 'tif', 'tiff', 'heic']);
    const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv', 'mkv']);
    const AUDIO_EXTS = new Set(['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'oga', 'opus']);
    const TEXT_EXTS = new Set([
        'txt', 'md', 'markdown', 'log', 'csv', 'tsv', 'json', 'jsonc', 'xml', 'yml', 'yaml',
        'toml', 'ini', 'cfg', 'conf', 'html', 'htm', 'css', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx',
        'py', 'c', 'h', 'cpp', 'hpp', 'cs', 'java', 'go', 'rs', 'rb', 'php', 'swift', 'kt', 'sh',
        'bash', 'ps1', 'sql', 'vue', 'svelte', 'dart', 'lua', 'pl', 'r', 'gradle', 'bat', 'cmd',
    ]);

    function extensionOf(name) {
        const raw = String(name || '');
        const idx = raw.lastIndexOf('.');
        if (idx < 0 || idx === raw.length - 1) return '';
        return raw.slice(idx + 1).toLowerCase();
    }

    function iconForEntry(name, dir) {
        if (dir) return 'folder';
        const ext = extensionOf(name);
        if (IMAGE_EXTS.has(ext)) return 'image';
        if (VIDEO_EXTS.has(ext)) return 'movie';
        if (AUDIO_EXTS.has(ext)) return 'audiotrack';
        if (ext === 'pdf') return 'picture_as_pdf';
        if (OFFICE_PREVIEW_EXTS.has(ext)) return 'description';
        if (TEXT_EXTS.has(ext)) return 'code';
        return 'draft';
    }

    function formatSize(bytes) {
        const value = Number(bytes || 0);
        if (!Number.isFinite(value) || value <= 0) return '0 B';
        return Components.formatSize(value);
    }

    function decodeName(bytes, utf8Flag) {
        const attempt = (encoding, fatal) => {
            try {
                return new TextDecoder(encoding, { fatal }).decode(bytes);
            } catch {
                return null;
            }
        };
        // Most archives are UTF-8 even when the flag is missing; Chinese zips
        // written by older Windows tools fall back to GBK.
        const utf8 = attempt('utf-8', true);
        if (utf8 !== null) return utf8;
        if (utf8Flag) return attempt('utf-8', false) || '';
        return attempt('gbk', true) ?? attempt('iso-8859-1', false) ?? '';
    }

    function dosDate(dateField, timeField) {
        const year = ((dateField >> 9) & 0x7f) + 1980;
        const month = (dateField >> 5) & 0x0f;
        const day = dateField & 0x1f;
        const hour = (timeField >> 11) & 0x1f;
        const minute = (timeField >> 5) & 0x3f;
        const second = (timeField & 0x1f) * 2;
        if (!month || !day) return null;
        const value = new Date(year, month - 1, day, hour, minute, second);
        return Number.isNaN(value.getTime()) ? null : value;
    }

    // ── ZIP parsing ─────────────────────────────────────────────────────

    function readCentralDirectory(buffer) {
        const bytes = new Uint8Array(buffer);
        const dv = new DataView(buffer);
        const length = bytes.length;
        if (length < 22) throw new Error('not a zip');

        let eocd = -1;
        const min = Math.max(0, length - 22 - 0xffff);
        for (let i = length - 22; i >= min; i -= 1) {
            if (dv.getUint32(i, true) === SIG_EOCD) {
                eocd = i;
                break;
            }
        }
        if (eocd < 0) throw new Error('not a zip');

        let total = dv.getUint16(eocd + 10, true);
        let cdOffset = dv.getUint32(eocd + 16, true);
        if (total === 0xffff || cdOffset === 0xffffffff) {
            const locator = eocd - 20;
            if (locator >= 0 && dv.getUint32(locator, true) === SIG_ZIP64_LOC) {
                const zip64 = Number(dv.getBigUint64(locator + 8, true));
                if (zip64 >= 0 && zip64 + 56 <= length && dv.getUint32(zip64, true) === SIG_ZIP64_EOCD) {
                    total = Number(dv.getBigUint64(zip64 + 32, true));
                    cdOffset = Number(dv.getBigUint64(zip64 + 48, true));
                }
            }
        }

        const entries = [];
        let p = cdOffset;
        for (let i = 0; i < total; i += 1) {
            if (p + 46 > length || dv.getUint32(p, true) !== SIG_CD) break;
            const flags = dv.getUint16(p + 8, true);
            const method = dv.getUint16(p + 10, true);
            const timeField = dv.getUint16(p + 12, true);
            const dateField = dv.getUint16(p + 14, true);
            let compressedSize = dv.getUint32(p + 20, true);
            let size = dv.getUint32(p + 24, true);
            const nameLength = dv.getUint16(p + 28, true);
            const extraLength = dv.getUint16(p + 30, true);
            const commentLength = dv.getUint16(p + 32, true);
            let offset = dv.getUint32(p + 42, true);
            const nameBytes = bytes.subarray(p + 46, p + 46 + nameLength);
            const extraStart = p + 46 + nameLength;
            const extraEnd = extraStart + extraLength;

            if (size === 0xffffffff || compressedSize === 0xffffffff || offset === 0xffffffff) {
                let q = extraStart;
                while (q + 4 <= extraEnd) {
                    const fieldId = dv.getUint16(q, true);
                    const fieldSize = dv.getUint16(q + 2, true);
                    if (fieldId === 0x0001) {
                        let r = q + 4;
                        if (size === 0xffffffff && r + 8 <= extraEnd) {
                            size = Number(dv.getBigUint64(r, true));
                            r += 8;
                        }
                        if (compressedSize === 0xffffffff && r + 8 <= extraEnd) {
                            compressedSize = Number(dv.getBigUint64(r, true));
                            r += 8;
                        }
                        if (offset === 0xffffffff && r + 8 <= extraEnd) {
                            offset = Number(dv.getBigUint64(r, true));
                            r += 8;
                        }
                    }
                    q += 4 + fieldSize;
                }
            }

            const name = decodeName(nameBytes, (flags & 0x0800) !== 0)
                .replace(/\\/g, '/')
                .replace(/^\/+/, '');
            p = extraEnd + commentLength;
            if (!name) continue;

            entries.push({
                name,
                dir: name.endsWith('/'),
                method,
                size,
                compressedSize,
                offset,
                encrypted: (flags & 1) === 1,
                time: dosDate(dateField, timeField),
            });
        }

        return { bytes, entries };
    }

    function buildTree(entries, rootName) {
        const root = { name: rootName, path: '', dir: true, children: new Map(), entry: null, size: 0 };
        let files = 0;
        let bytes = 0;

        for (const entry of entries) {
            const parts = entry.name.split('/').filter(Boolean);
            if (!parts.length) continue;
            let node = root;
            for (let i = 0; i < parts.length; i += 1) {
                const last = i === parts.length - 1;
                const path = parts.slice(0, i + 1).join('/');
                if (!node.children.has(parts[i])) {
                    node.children.set(parts[i], {
                        name: parts[i],
                        path,
                        dir: last ? entry.dir : true,
                        children: new Map(),
                        entry: null,
                        size: 0,
                    });
                }
                node = node.children.get(parts[i]);
                if (last && !entry.dir) {
                    node.dir = false;
                    node.entry = entry;
                    node.size = entry.size;
                    files += 1;
                    bytes += entry.size;
                }
            }
        }

        const countDirs = (node) => {
            let dirs = 0;
            for (const child of node.children.values()) {
                if (child.dir) dirs += 1;
                dirs += countDirs(child);
            }
            return dirs;
        };

        return { root, files, dirs: countDirs(root), bytes };
    }

    function sortedChildren(node) {
        if (node.sorted) return node.sorted;
        node.sorted = [...node.children.values()].sort((a, b) => {
            if (a.dir !== b.dir) return a.dir ? -1 : 1;
            return collator.compare(a.name, b.name);
        });
        return node.sorted;
    }

    function directCounts(node) {
        let dirs = 0;
        let files = 0;
        for (const child of node.children.values()) {
            if (child.dir) dirs += 1;
            else files += 1;
        }
        return { dirs, files };
    }

    // ── Reading one entry on demand ──────────────────────────────────────

    async function inflateRaw(bytes) {
        if (typeof DecompressionStream !== 'function') {
            throw new Error('no inflater');
        }
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    async function extractEntry(zip, entry) {
        if (entry.encrypted) throw new Error('encrypted');
        if (entry.method !== 0 && entry.method !== 8) throw new Error('unsupported');
        const { bytes } = zip;
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (entry.offset + 30 > bytes.length || dv.getUint32(entry.offset, true) !== SIG_LOCAL) {
            throw new Error('bad header');
        }
        const nameLength = dv.getUint16(entry.offset + 26, true);
        const extraLength = dv.getUint16(entry.offset + 28, true);
        const start = entry.offset + 30 + nameLength + extraLength;
        const end = start + entry.compressedSize;
        if (start < 0 || end > bytes.length) throw new Error('bad data');
        const raw = bytes.subarray(start, end);
        if (entry.method === 0) return raw.slice();
        return await inflateRaw(raw);
    }

    // ── UI ──────────────────────────────────────────────────────────────

    function createTreeRow(node, depth) {
        const row = document.createElement('div');
        const kind = node.dir ? 'dir' : 'file';
        row.className = `archive-row is-${kind}`;
        row.style.setProperty('--archive-depth', String(depth));
        row.dataset.path = node.path;
        row.setAttribute('role', 'treeitem');
        row.tabIndex = 0;

        let meta = '';
        if (node.dir) {
            const counts = directCounts(node);
            const bits = [];
            if (counts.dirs) bits.push(`${counts.dirs} ${I18n.t('folders')}`);
            if (counts.files) bits.push(`${counts.files} ${I18n.t('files')}`);
            meta = bits.join(' · ') || I18n.t('Empty folder');
        } else {
            meta = formatSize(node.size);
        }

        row.innerHTML = `
            <span class="archive-chevron material-icons-outlined">${node.dir ? 'chevron_right' : ''}</span>
            <span class="archive-icon material-icons-outlined">${iconForEntry(node.name, node.dir)}</span>
            <span class="archive-name">${esc(node.name)}</span>
            <span class="archive-meta">${esc(meta)}</span>
        `;
        if (node.entry?.encrypted) {
            row.querySelector('.archive-icon').insertAdjacentHTML('afterend', '<span class="archive-lock material-icons-outlined" title="' + esc(I18n.t('Encrypted')) + '">lock</span>');
        }
        return row;
    }

    function esc(value) {
        return Components.escapeHtml(value == null ? '' : String(value));
    }

    function mount(container, blob, options = {}) {
        const fileName = options.fileName || 'archive.zip';
        const onPreview = typeof options.onPreview === 'function' ? options.onPreview : null;

        let destroyed = false;
        let cleanupPreview = null;
        let zip = null;

        container.innerHTML = '';
        const wrap = document.createElement('div');
        wrap.className = 'archive-wrap';
        wrap.innerHTML = `
            <div class="archive-toolbar">
                <span class="archive-summary">${esc(I18n.t('Reading archive...'))}</span>
                <span class="archive-hint">${esc(I18n.t('Folders open on demand'))}</span>
            </div>
            <div class="archive-body">
                <div class="archive-tree" role="tree" aria-label="${esc(fileName)}"></div>
                <div class="archive-preview">
                    <div class="archive-preview-head hidden">
                        <span class="archive-preview-icon material-icons-outlined"></span>
                        <span class="archive-preview-name"></span>
                        <span class="archive-preview-size"></span>
                        <button type="button" class="btn btn-secondary btn-sm archive-preview-download">${esc(I18n.t('Download'))}</button>
                    </div>
                    <div class="archive-preview-body">
                        <div class="archive-empty">${esc(I18n.t('Select a file to preview it here.'))}</div>
                    </div>
                </div>
            </div>
        `;
        container.appendChild(wrap);

        const summary = wrap.querySelector('.archive-summary');
        const tree = wrap.querySelector('.archive-tree');
        const previewHead = wrap.querySelector('.archive-preview-head');
        const previewIcon = wrap.querySelector('.archive-preview-icon');
        const previewName = wrap.querySelector('.archive-preview-name');
        const previewSize = wrap.querySelector('.archive-preview-size');
        const previewDownload = wrap.querySelector('.archive-preview-download');
        const previewBody = wrap.querySelector('.archive-preview-body');

        let selectedRow = null;
        let currentFile = null;

        const showError = (message) => {
            summary.textContent = I18n.t('This archive could not be read.');
            tree.innerHTML = `<p class="archive-error">${esc(message)}</p>`;
        };

        const resetPreview = () => {
            if (cleanupPreview) {
                try { cleanupPreview(); } catch { /* ignore */ }
                cleanupPreview = null;
            }
            currentFile = null;
            previewHead.classList.add('hidden');
            previewBody.innerHTML = `<div class="archive-empty">${esc(I18n.t('Select a file to preview it here.'))}</div>`;
        };

        const openEntry = async (node) => {
            if (!node.entry || node.dir) return;
            if (selectedRow) selectedRow.classList.remove('is-selected');
            selectedRow = tree.querySelector(`.archive-row[data-path="${CSS.escape(node.path)}"]`);
            selectedRow?.classList.add('is-selected');

            resetPreview();
            previewHead.classList.remove('hidden');
            previewIcon.textContent = iconForEntry(node.name, false);
            previewName.textContent = node.name;
            previewSize.textContent = formatSize(node.size);
            previewBody.innerHTML = `<div class="archive-loading">${esc(I18n.t('Loading preview...'))}</div>`;

            let file;
            try {
                const bytes = await extractEntry(zip, node.entry);
                const ext = extensionOf(node.name);
                const mime = options.mimeFor ? options.mimeFor(ext) : '';
                file = new File([bytes], node.name, { type: mime || '' });
            } catch (err) {
                if (destroyed) return;
                const reason = err && err.message === 'encrypted'
                    ? I18n.t('Encrypted files cannot be previewed. Download the archive to open it.')
                    : err && err.message === 'no inflater'
                        ? I18n.t('This browser cannot unpack this archive. Download it instead.')
                        : I18n.t('This file could not be unpacked.');
                previewBody.innerHTML = `<div class="archive-unsupported">${esc(reason)}</div>`;
                return;
            }
            if (destroyed) return;
            currentFile = file;

            if (!onPreview) {
                previewBody.innerHTML = `<div class="archive-unsupported">${esc(I18n.t('No preview is available for this file.'))}</div>`;
                return;
            }
            try {
                cleanupPreview = await onPreview(previewBody, file);
            } catch (err) {
                previewBody.innerHTML = `<div class="archive-unsupported">${esc(I18n.error(err && err.message) || I18n.t('Failed to open file'))}</div>`;
            }
        };

        const renderChildren = (node, depth, target) => {
            const children = sortedChildren(node);
            const shown = target.dataset.shown ? Number(target.dataset.shown) : 0;
            const next = children.slice(shown, shown + ROW_CHUNK);
            next.forEach((child) => {
                const row = createTreeRow(child, depth);
                target.appendChild(row);
                if (child.dir) {
                    const childrenBox = document.createElement('div');
                    childrenBox.className = 'archive-children hidden';
                    childrenBox.setAttribute('role', 'group');
                    target.appendChild(childrenBox);
                }
                wireRow(row, child);
            });
            target.dataset.shown = String(shown + next.length);

            const more = target.parentElement?.querySelector(`[data-archive-more="${CSS.escape(node.path)}"]`);
            if (more) more.remove();
            if (shown + next.length < children.length) {
                const moreButton = document.createElement('button');
                moreButton.type = 'button';
                moreButton.className = 'archive-more';
                moreButton.dataset.archiveMore = node.path;
                const remaining = children.length - (shown + next.length);
                moreButton.textContent = I18n.t('Show {0} more', { 0: remaining });
                moreButton.addEventListener('click', () => {
                    renderChildren(node, depth, target);
                });
                target.parentElement?.insertBefore(moreButton, target.nextSibling);
            }
        };

        const toggleFolder = (row, node) => {
            const box = row.nextElementSibling;
            if (!box || !box.classList.contains('archive-children')) return;
            const expanded = row.getAttribute('aria-expanded') === 'true';
            if (expanded) {
                row.setAttribute('aria-expanded', 'false');
                row.querySelector('.archive-chevron').textContent = 'chevron_right';
                box.classList.add('hidden');
                return;
            }
            row.setAttribute('aria-expanded', 'true');
            row.querySelector('.archive-chevron').textContent = 'expand_more';
            box.classList.remove('hidden');
            if (!box.dataset.rendered) {
                box.dataset.rendered = '1';
                renderChildren(node, Number(row.style.getPropertyValue('--archive-depth') || 0) + 1, box);
            }
        };

        const wireRow = (row, node) => {
            if (node.dir) {
                row.setAttribute('aria-expanded', 'false');
                row.addEventListener('click', () => toggleFolder(row, node));
                row.addEventListener('keydown', (event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        toggleFolder(row, node);
                    }
                });
            } else {
                row.addEventListener('click', () => openEntry(node));
                row.addEventListener('keydown', (event) => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        openEntry(node);
                    }
                });
            }
        };

        previewDownload.addEventListener('click', () => {
            if (!currentFile) return;
            const url = URL.createObjectURL(currentFile);
            const link = document.createElement('a');
            link.href = url;
            link.download = currentFile.name;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1500);
        });

        const view = {
            destroy() {
                destroyed = true;
                resetPreview();
                container.innerHTML = '';
            },
        };

        (async () => {
            try {
                const buffer = await blob.arrayBuffer();
                zip = readCentralDirectory(buffer);
                if (destroyed) return;
                const treeInfo = buildTree(zip.entries, fileName);
                if (!treeInfo.files) {
                    summary.textContent = I18n.t('This archive is empty.');
                    return;
                }
                summary.textContent = I18n.t('{0} files · {1} folders · {2}', {
                    0: treeInfo.files,
                    1: treeInfo.dirs,
                    2: formatSize(treeInfo.bytes),
                });
                renderChildren(treeInfo.root, 0, tree);
            } catch (err) {
                if (!destroyed) showError(I18n.error(err && err.message) || I18n.t('This archive could not be read.'));
            }
        })();

        return view;
    }

    return { mount };
})();
