// Markdown rendering and code highlighting for the in-app viewers.
// Everything runs locally so the app keeps working without any network request.
const TextView = (() => {
    const ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

    function escapeHtml(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ESCAPE[ch]);
    }

    function safeUrl(url, kind) {
        const raw = String(url || '').trim();
        if (!raw) return '';
        if (/^(?:https?:\/\/|mailto:|\/|\.{1,2}\/|#)/i.test(raw)) return raw;
        if (kind === 'image' && /^data:image\//i.test(raw)) return raw;
        return '';
    }

    // ── Markdown ──────────────────────────────────────────────────────

    const FENCE = /^\s*(`{3,}|~{3,})\s*([^`\s]*)\s*$/;
    const ATX = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
    const HR = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
    const QUOTE = /^\s{0,3}>\s?/;
    const LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
    const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/;

    function splitRow(line) {
        let row = line.trim();
        if (row.startsWith('|')) row = row.slice(1);
        if (row.endsWith('|')) row = row.slice(0, -1);
        return row.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
    }

    function inline(value) {
        const codes = [];
        let s = String(value == null ? '' : value);
        s = s.replace(/`+([^`]+?)`+/g, (match, code) => {
            codes.push(code);
            return `\u0001${codes.length - 1}\u0001`;
        });
        s = escapeHtml(s);
        s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (match, alt, url) => {
            const src = safeUrl(url, 'image');
            return src ? `<img src="${src}" alt="${alt}" loading="lazy">` : match;
        });
        s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
            const href = safeUrl(url);
            return href ? `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>` : label;
        });
        s = s.replace(/&lt;((?:https?:\/\/|mailto:)[^\s&]+)&gt;/g, (match, url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`);
        s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
        s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
        s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
        s = s.replace(/(^|[^_\w])_([^_\n]+)_/g, '$1<em>$2</em>');
        s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
        s = s.replace(/\u0001(\d+)\u0001/g, (match, idx) => `<code>${escapeHtml(codes[Number(idx)] || '')}</code>`);
        return s;
    }

    function renderList(items, ordered) {
        const tag = ordered ? 'ol' : 'ul';
        const body = items.map((raw) => {
            const task = /^\[([ xX])\]\s+/.exec(raw);
            if (task) {
                const checked = task[1].toLowerCase() === 'x';
                return `<li class="md-task"><input type="checkbox" disabled${checked ? ' checked' : ''}> ${inline(raw.slice(task[0].length))}</li>`;
            }
            return `<li>${inline(raw)}</li>`;
        }).join('');
        return `<${tag}>${body}</${tag}>`;
    }

    function renderMarkdown(source) {
        const text = String(source || '').replace(/\r\n?/g, '\n');
        const lines = text.split('\n');
        const out = [];
        let paragraph = [];
        let i = 0;

        const flush = () => {
            if (!paragraph.length) return;
            out.push(`<p>${inline(paragraph.join(' '))}</p>`);
            paragraph = [];
        };

        while (i < lines.length) {
            const line = lines[i];

            if (!line.trim()) {
                flush();
                i++;
                continue;
            }

            const fence = FENCE.exec(line);
            if (fence) {
                flush();
                const marker = fence[1][0];
                const lang = fence[2] || '';
                const close = new RegExp(`^\\s*${marker === '`' ? '`{3,}' : '~{3,}'}\\s*$`);
                const buf = [];
                i++;
                while (i < lines.length && !close.test(lines[i])) {
                    buf.push(lines[i]);
                    i++;
                }
                i++;
                const cls = lang ? ` lang-${escapeHtml(lang)}` : '';
                out.push(`<pre class="md-pre"><code class="md-code${cls}">${highlightCode(buf.join('\n'), lang)}</code></pre>`);
                continue;
            }

            const heading = ATX.exec(line);
            if (heading) {
                flush();
                const level = heading[1].length;
                out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
                i++;
                continue;
            }

            if (HR.test(line)) {
                flush();
                out.push('<hr>');
                i++;
                continue;
            }

            if (QUOTE.test(line)) {
                flush();
                const buf = [];
                while (i < lines.length && QUOTE.test(lines[i])) {
                    buf.push(lines[i].replace(QUOTE, ''));
                    i++;
                }
                out.push(`<blockquote>${renderMarkdown(buf.join('\n'))}</blockquote>`);
                continue;
            }

            if (line.includes('|') && i + 1 < lines.length && lines[i + 1].includes('-') && TABLE_SEP.test(lines[i + 1])) {
                flush();
                const header = splitRow(line);
                i += 2;
                const rows = [];
                while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
                    rows.push(splitRow(lines[i]));
                    i++;
                }
                const head = header.map((cell) => `<th>${inline(cell)}</th>`).join('');
                const body = rows
                    .map((row) => `<tr>${header.map((_, idx) => `<td>${inline(row[idx] || '')}</td>`).join('')}</tr>`)
                    .join('');
                out.push(`<div class="md-table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`);
                continue;
            }

            const list = LIST.exec(line);
            if (list) {
                flush();
                const ordered = /\d/.test(list[2]);
                const items = [];
                while (i < lines.length) {
                    const item = LIST.exec(lines[i]);
                    if (!item) break;
                    if (/\d/.test(item[2]) !== ordered) break;
                    let content = item[3];
                    i++;
                    while (i < lines.length && lines[i].trim()
                        && !LIST.test(lines[i]) && !ATX.test(lines[i]) && !FENCE.test(lines[i]) && !QUOTE.test(lines[i])) {
                        content += ` ${lines[i].trim()}`;
                        i++;
                    }
                    items.push(content);
                }
                out.push(renderList(items, ordered));
                continue;
            }

            paragraph.push(line.trim());
            i++;
        }
        flush();
        return out.join('\n');
    }

    // ── Code highlighting ─────────────────────────────────────────────

    const JS_KEYWORDS = 'as async await break case catch class const continue debugger default delete do else export extends false finally for from function get if import in instanceof let new null of return set static super switch this throw true try typeof undefined var void while with yield'.split(' ');
    const TS_KEYWORDS = [...JS_KEYWORDS, 'abstract', 'any', 'asserts', 'boolean', 'declare', 'enum', 'implements', 'infer', 'interface', 'is', 'keyof', 'namespace', 'never', 'number', 'object', 'override', 'private', 'protected', 'public', 'readonly', 'satisfies', 'string', 'symbol', 'type', 'unknown'].map((word) => word);
    const GO_KEYWORDS = 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var nil true false iota'.split(' ');
    const PY_KEYWORDS = 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield match case self'.split(' ');
    const SH_KEYWORDS = 'if then else elif fi for while until do done case esac function in select time coproc local export readonly declare unset shift source alias echo printf cd return exit set trap test'.split(' ');
    const C_KEYWORDS = 'alignas alignof asm auto bool break case catch char class const constexpr continue decltype default delete do double else enum explicit export extern false final float for friend goto if implements import inline instanceof int interface internal long namespace native new noexcept null nullptr operator out override package private protected public readonly register reinterpret_cast return sealed short signed sizeof static static_assert struct super switch synchronized template this throw throws transient true try typedef typeid typename union unsigned using var virtual void volatile wchar_t while yield self func chan defer go map range struct interface iota nil'.split(' ');
    const SQL_KEYWORDS = 'add all alter and as asc begin between by case cast check column commit constraint create cross database default delete desc distinct drop else end except exists foreign from full group having if in index inner insert intersect into is join key left like limit not null offset on or order outer primary references right rollback row select set table then top transaction union unique update values view when where with'.split(' ');
    const YAML_KEYWORDS = 'true false null yes no on off'.split(' ');

    const FAMILIES = {
        js: { line: '//', block: ['/*', '*/'], keywords: JS_KEYWORDS },
        ts: { line: '//', block: ['/*', '*/'], keywords: TS_KEYWORDS },
        go: { line: '//', block: ['/*', '*/'], keywords: GO_KEYWORDS },
        py: { hash: true, keywords: PY_KEYWORDS },
        sh: { hash: true, keywords: SH_KEYWORDS },
        c: { line: '//', block: ['/*', '*/'], preprocessor: true, keywords: C_KEYWORDS },
        sql: { line: '--', block: ['/*', '*/'], keywords: SQL_KEYWORDS },
        css: { block: ['/*', '*/'] },
        yaml: { hash: true, keywords: YAML_KEYWORDS },
        toml: { hash: true, keywords: YAML_KEYWORDS },
        ini: { hash: true, keywords: YAML_KEYWORDS },
        markup: { markup: true },
    };

    const EXT_FAMILY = {
        js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', json: 'js', jsonc: 'js',
        ts: 'ts', tsx: 'ts',
        go: 'go',
        py: 'py', pyw: 'py',
        sh: 'sh', bash: 'sh', zsh: 'sh', ksh: 'sh', ps1: 'sh',
        c: 'c', h: 'c', cpp: 'c', cc: 'c', cxx: 'c', hpp: 'c', cs: 'c', java: 'c',
        kt: 'c', kts: 'c', swift: 'c', rs: 'c', php: 'c', dart: 'c', scala: 'c',
        gradle: 'c', groovy: 'c',
        sql: 'sql',
        css: 'css', scss: 'css', less: 'css',
        html: 'markup', htm: 'markup', xml: 'markup', svg: 'markup', vue: 'markup', svelte: 'markup',
        yml: 'yaml', yaml: 'yaml',
        toml: 'toml',
        ini: 'ini', cfg: 'ini', conf: 'ini', properties: 'ini',
    };

    function span(cls, value) {
        return `<span class="code-${cls}">${escapeHtml(value)}</span>`;
    }

    function highlightMarkup(src) {
        let out = '';
        let i = 0;
        while (i < src.length) {
            if (src.startsWith('<!--', i)) {
                const end = src.indexOf('-->', i + 4);
                const stop = end < 0 ? src.length : end + 3;
                out += span('com', src.slice(i, stop));
                i = stop;
                continue;
            }
            if (src[i] === '<') {
                const end = src.indexOf('>', i);
                const stop = end < 0 ? src.length : end + 1;
                out += span('tag', src.slice(i, stop));
                i = stop;
                continue;
            }
            const next = src.indexOf('<', i);
            const stop = next < 0 ? src.length : next;
            out += escapeHtml(src.slice(i, stop));
            i = stop;
        }
        return out;
    }

    function highlightCode(code, lang) {
        const src = String(code == null ? '' : code);
        const ext = String(lang || '').toLowerCase().replace(/^\./, '');
        const family = FAMILIES[EXT_FAMILY[ext]];
        if (!family) return escapeHtml(src);
        if (family.markup) return highlightMarkup(src);

        const keywords = new Set(family.keywords || []);
        let out = '';
        let i = 0;

        while (i < src.length) {
            const ch = src[i];

            if (family.block && src.startsWith(family.block[0], i)) {
                const end = src.indexOf(family.block[1], i + family.block[0].length);
                const stop = end < 0 ? src.length : end + family.block[1].length;
                out += span('com', src.slice(i, stop));
                i = stop;
                continue;
            }

            if (family.line && src.startsWith(family.line, i)) {
                const end = src.indexOf('\n', i);
                const stop = end < 0 ? src.length : end;
                out += span('com', src.slice(i, stop));
                i = stop;
                continue;
            }

            if (family.hash && ch === '#') {
                const end = src.indexOf('\n', i);
                const stop = end < 0 ? src.length : end;
                out += span('com', src.slice(i, stop));
                i = stop;
                continue;
            }

            if (family.preprocessor && ch === '#' && (i === 0 || src[i - 1] === '\n')) {
                const end = src.indexOf('\n', i);
                const stop = end < 0 ? src.length : end;
                out += span('meta', src.slice(i, stop));
                i = stop;
                continue;
            }

            if (ch === '"' || ch === "'" || ch === '`') {
                let j = i + 1;
                while (j < src.length) {
                    if (src[j] === '\\') {
                        j += 2;
                        continue;
                    }
                    if (src[j] === ch) {
                        j++;
                        break;
                    }
                    if (src[j] === '\n' && ch !== '`') break;
                    j++;
                }
                out += span('str', src.slice(i, j));
                i = j;
                continue;
            }

            if (/[0-9]/.test(ch) && !/[\w$.]/.test(i > 0 ? src[i - 1] : '')) {
                let j = i;
                while (j < src.length && /[0-9a-fA-FxXoObB._]/.test(src[j])) j++;
                out += span('num', src.slice(i, j));
                i = j;
                continue;
            }

            if (/[A-Za-z_$@]/.test(ch)) {
                let j = i;
                while (j < src.length && /[\w$@]/.test(src[j])) j++;
                const word = src.slice(i, j);
                if (keywords.has(word)) {
                    out += span('kw', word);
                } else {
                    const rest = src.slice(j).replace(/^[ \t]+/, '');
                    out += rest.startsWith('(') ? span('fn', word) : escapeHtml(word);
                }
                i = j;
                continue;
            }

            out += escapeHtml(ch);
            i++;
        }
        return out;
    }

    return { escapeHtml, renderMarkdown, highlightCode, safeUrl };
})();
