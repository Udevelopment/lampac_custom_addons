/* Lampac customPlugins synchronizer. Set this entry's author to "{localhost}". */
(function () {
    'use strict';
    if (window.__lampacPluginsSync) return;
    window.__lampacPluginsSync = 2;

    var self = 'plugins_sync', started = false, tries = 0;
    var builtin = /^(?:dlna|tracks|transcoding|tmdbproxy|cubproxy|online|watchtogether|catalog|dorama|sisi|startpage|sync|timecode|bookmark|ts|backup|lampainit|privateinit|deny|on|telegram_auth_gate)$/i;

    function warn(message) {
        if (window.console) console.warn('[plugins_sync] ' + message);
    }
    function family(url) {
        var path = String(url || '').split(/[?#]/)[0];
        var m = path.match(/\/([\w.-]+)\.js$/i);
        return m ? m[1].toLowerCase() : '';
    }
    function protectedEntry(p) {
        return !p || /^lampac$/i.test(p.author || '') || builtin.test(family(p.url)) ||
            /\/[\w-]+\/js\/[^/?#]+/i.test(String(p.url).split(/[?#]/)[0]);
    }
    function repo(url) {
        return /^https:\/\/(?:cdn\.jsdelivr\.net\/gh\/|(?:raw|rawcdn)\.githack\.com\/|raw\.githubusercontent\.com\/)udevelopment\/lampac_custom_addons(?:@[^/]+)?\//i.test(url);
    }
    function baseUrl(value) {
        return /^https?:\/\/[\w.\-:\[\]]+(?:\/[\w.~-]+)*\/?$/i.test(value || '') ?
            value.replace(/\/$/, '') : '';
    }
    function server(list) {
        var choices = [], explicit = [];
        list.forEach(function (p) {
            if (!p || !p.url) return;
            if (family(p.url) === self && baseUrl(p.author)) explicit.push(baseUrl(p.author));
            if (/^lampac$/i.test(p.author || '') && builtin.test(family(p.url))) {
                var base = baseUrl(p.url.split(/[?#]/)[0].replace(/\/[^/]+$/, ''));
                if (base && choices.indexOf(base) === -1) choices.push(base);
            }
        });
        if (explicit.length) return explicit.length === 1 ? explicit[0] : '';
        return choices.length === 1 ? choices[0] : '';
    }

    // Only decode the JSON assignment emitted by LampaPluginBuilder. Never run the response.
    function manifest(text) {
        var match = /\bvar\s+plugins_add\s*=\s*(\[[\s\S]*?\])\s*;\s*var\s+plugins_push\s*=/.exec(text);
        if (!match) throw Error('format');
        var list = JSON.parse(match[1]), desired = Object.create(null), marker = 0;
        if (!Array.isArray(list)) throw Error('format');
        list.forEach(function (p) {
            if (!p || typeof p.url !== 'string' || !p.url || +p.status !== 1) throw Error('invalid entry');
            var id = family(p.url);
            if (id === self) { marker++; desired[id] = p; return; }
            if (!id || protectedEntry(p)) return;
            if (!/^https?:\/\/[^\s]+$/i.test(p.url) || (desired[id] && desired[id].url !== p.url))
                throw Error('ambiguous entry');
            desired[id] = p;
        });
        if (marker !== 1) throw Error('missing marker');
        return desired;
    }

    function sync(app, base, desired) {
        var storage = app.Storage, key = 'plugins_sync_v1:' + base;
        var old = storage.get(key, '{}') || {};
        var owned = Object.create(null), changed = false;
        var list = app.Plugins.get();
        if (!Array.isArray(list) || server(list) !== base) return;
        // Only exact previously managed URLs may be removed.
        var next = list.filter(function (p) {
            var id = family(p && p.url);
            if (!id || id === self || protectedEntry(p) || old[id] !== p.url || desired[id]) return true;
            changed = true;
            return false;
        });
        Object.keys(desired).forEach(function (id) {
            var remote = desired[id], found = false, conflict = false, previous = -1;
            next.forEach(function (p, index) {
                if (!p || !p.url) return;
                if (family(p.url) !== id) {
                    var route = p.url.split(/[?#]/)[0].match(/\/([\w-]+)\/js\//i);
                    if (route && route[1].toLowerCase() === id) conflict = true;
                    return;
                }
                if (protectedEntry(p)) { conflict = true; return; }
                if (p.url === remote.url) {
                    found = true;
                    // Registry objects are shared with Lampa. Copy before staging a change.
                    var fields = ['name', 'author'], updated;
                    fields.forEach(function (field) {
                        var value = remote[field];
                        if (typeof value !== 'string' || !value.trim() || value === p[field]) return;
                        if (!updated) {
                            updated = {};
                            Object.keys(p).forEach(function (k) { updated[k] = p[k]; });
                        }
                        updated[field] = value;
                    });
                    if (updated) {
                        next[index] = updated;
                        changed = true;
                    }
                    return;
                }
                // On first migration only adopt known legacy links from this repository.
                if (previous < 0 && (p.url === old[id] || (repo(p.url) && repo(remote.url)))) previous = index;
                else conflict = true;
            });
            if (id === self) return;
            if (found) {
                owned[id] = remote.url;
                if (previous >= 0 && next[previous].url === old[id]) {
                    next.splice(previous, 1);
                    changed = true;
                }
                return;
            }
            if (conflict) { warn('Preserving local entry: ' + id); return; }
            var item = {};
            if (previous >= 0) {
                Object.keys(next[previous]).forEach(function (k) { item[k] = next[previous][k]; });
            }
            item.url = remote.url;
            item.name = remote.name || item.name || id;
            item.author = remote.author || '';
            if (previous < 0 || item.status == null) item.status = 1;
            if (previous >= 0) next[previous] = item;
            else next.push(item);
            owned[id] = item.url;
            changed = true;
        });

        if (!changed) {
            if (JSON.stringify(old) !== JSON.stringify(owned)) storage.set(key, owned);
            return;
        }
        // A single write before reload avoids running both versions via Plugins.add().
        var guard = 'plugins_sync_reload', now = Date.now();
        if (now - Number(storage.get(guard, '0')) < 60000) return warn('Repeated reload suppressed');
        if (app.Player && app.Player.opened && app.Player.opened()) return warn('Deferred while playing');
        var failed = false;
        storage.set('plugins', next, false, function () { failed = true; });
        if (failed || window.localStorage.getItem('plugins') !== JSON.stringify(next))
            return warn('Could not persist plugins');
        storage.set(key, owned);
        storage.set(guard, now);
        if (Number(window.localStorage.getItem(guard)) === now) window.location.reload();
    }

    function run() {
        if (started) return;
        started = true;
        var app = window.Lampa, base = server(app.Plugins.get());
        if (!base) return warn('Set plugins_sync author to {localhost}');
        var xhr = new XMLHttpRequest();
        xhr.open('GET', base + '/lampainit.js?plugins_sync=' + Date.now(), true);
        xhr.timeout = 12000;
        xhr.onload = function () {
            if (xhr.status !== 200 || (xhr.responseURL && xhr.responseURL.indexOf(base + '/lampainit.js') !== 0))
                return warn('Server unavailable or redirected');
            try { sync(app, base, manifest(xhr.responseText)); }
            catch (e) { warn('Could not synchronize server list'); }
        };
        xhr.onerror = xhr.ontimeout = function () { warn('Server unavailable'); };
        xhr.send();
    }
    function init() {
        var app = window.Lampa;
        if (!app || !app.Listener || !app.Plugins || !app.Storage) {
            if (++tries < 120) setTimeout(init, 500);
            return;
        }
        function schedule() { setTimeout(run, 1200); }
        if (window.appready) schedule();
        else app.Listener.follow('app', function (e) { if (e.type === 'ready') schedule(); });
    }
    init();
})();
