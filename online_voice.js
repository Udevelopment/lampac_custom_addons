/* Lampac Online voice menu for the built-in Lampa player. */
(function () {
    'use strict';
    if (window.__lampacVoiceMenu) return;
    window.__lampacVoiceMenu = true;

    var app, current, button, resume, serial = 0, pending = 0;

    function label(value) {
        return String(value || '').replace(/\s+/g, ' ').trim();
    }

    function escapeText(text) {
        return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function playable(f) {
        return f && (f.method === 'play' || f.method === 'call') && f.url;
    }

    // Keep references off the serializable player data and the network payload.
    function attach(object) {
        var comp = object && object.activity && object.activity.component;
        if (!comp || object.component !== 'lampac' || comp.__voiceMenu ||
            !comp.parseJsonDate || !comp.display || !comp.toPlayElement || !comp.getFileUrl) return;
        comp.__voiceMenu = true;
        var parse = comp.parseJsonDate, display = comp.display, build = comp.toPlayElement;
        var buttons = [], rows = [];
        comp.parseJsonDate = function (html, selector) {
            var result = parse.apply(this, arguments);
            if (selector === '.videos__button') buttons = result || [];
            return result;
        };
        comp.display = function (files) {
            var links = buttons.filter(function (b) { return b.url && label(b.text); });
            buttons = [];
            rows = [];
            var seen = [];
            (links.length > 1 ? links : files).forEach(function (f) {
                var link = links.length > 1;
                if (!link && (!playable(f) || f.episode || f.season)) return;
                var name = label(link ? f.text : f.voice_name || f.translate || f.text);
                if (!name || seen.indexOf(name) !== -1 || /^\d{3,4}p?$/i.test(name)) return;
                seen.push(name);
                rows.push({name: name, link: link, file: f});
            });
            return display.apply(this, arguments);
        };
        comp.toPlayElement = function (file) {
            var data = build.apply(this, arguments);
            if (rows.length > 1) {
                var selected = rows.filter(function (r) {
                    return r.link ? r.file.active : r.file === file;
                })[0] || rows.filter(function (r) { return r.name === file.voice_name; })[0];
                Object.defineProperty(data, '__sourceVoices', {value: {
                    comp: comp, rows: rows, selected: selected || rows[0], parse: parse,
                    initialQuality: cleanMap(file.qualitys)
                }, configurable: true});
            }
            return data;
        };
    }

    // Use Lampac's own authenticated request, but keep the result out of the catalogue.
    function lookup(ctx, row, work, done) {
        if (!row.link) return done(row.file);
        var c = ctx.comp;
        function fail() { done(null); }
        function receive(html) {
            if (typeof html !== 'string') return fail();
            var files = ctx.parse.call(c, html, '.videos__item').filter(playable);
            var match = files.filter(function (f) {
                if (work.episode) return +f.episode === +work.episode &&
                    (!work.season || !f.season || +f.season === +work.season);
                return !f.episode && !f.season;
            });
            done(match.length === 1 ? match[0] : null);
        }
        c.request.call({parse: receive, doesNotAnswer: fail, empty: fail}, row.file.url);
    }

    function urlOf(v) {
        var url = typeof v === 'string' ? v : v && v.url;
        return typeof url === 'string' ? url.split(' or ')[0].trim() : '';
    }

    function cleanMap(map) {
        var result = {};
        if (map && typeof map === 'object') Object.keys(map).forEach(function (key) {
            if (urlOf(map[key])) result[key] = urlOf(map[key]);
        });
        return result;
    }

    function choose(work, map, fallback, ctx) {
        var old = cleanMap(work.quality || ctx.initialQuality);
        var key = Object.keys(old).filter(function (k) { return old[k] === work.url; })[0] || work.quality_switched;
        if (key && map[key]) return map[key];
        var target = parseInt(key, 10) || 1080;
        var sizes = Object.keys(map).filter(function (k) { return parseInt(k, 10) > 0; })
            .sort(function (a,b) { return parseInt(b,10) - parseInt(a,10); });
        var best = sizes.filter(function (k) { return parseInt(k,10) <= target; })[0];
        return map[best || sizes[sizes.length - 1]] || urlOf(fallback);
    }

    function swap(work, ctx, row, file, stream, meta) {
        var map = cleanMap(meta.quality || file.qualitys || file.quality);
        var url = choose(work, map, stream.url, ctx);
        if (!url) return false;
        var video = app.PlayerVideo.video();
        var time = video && video.currentTime || 0;
        resume = {work: work, url: url, time: time, paused: !!(video && video.paused)};
        ctx.selected = row;
        ctx.initialQuality = map;
        work.voice_name = row.name;
        work.headers = meta.headers || stream.headers || file.headers;
        work.subtitles = stream.subtitles || file.subtitles || [];
        work.segments = meta.segments || file.segments;
        work.url_reserve = '';
        work.quality_switched = '';
        work.quality = Object.keys(map).length ? map : null;
        work.url = url;
        if (app.PlayerPlaylist && app.PlayerPlaylist.url) app.PlayerPlaylist.url(url);
        var panel = app.PlayerPanel;
        if (panel.quality) panel.quality(work.quality || {'Auto': url}, url);
        panel.render().find('.player-panel__quality').toggleClass('hide', Object.keys(map).length < 2);
        panel.listener.send('flow', {url: url});
        if (ctx.comp.loadSubtitles && (meta.subtitles_call || file.subtitles_call))
            ctx.comp.loadSubtitles(meta.subtitles_call || file.subtitles_call);
        return true;
    }

    function switchTo(work, ctx, row) {
        if (pending || row === ctx.selected || work !== current) return;
        var id = pending = ++serial;
        function valid() { return pending === id && current === work && !ctx.comp.destroyed; }
        function fail(message) {
            if (!valid()) return;
            pending = 0;
            clearTimeout(timer);
            app.Noty.show(message || 'Не удалось загрузить озвучку');
        }
        var timer = setTimeout(function () { fail(); }, 30000);
        app.Noty.show('Загрузка озвучки…');
        try {
            lookup(ctx, row, work, function (file) {
                if (!valid()) return;
                if (!file) return fail('Не удалось найти видео в этой озвучке');
                try {
                    ctx.comp.getFileUrl(file, function (stream, meta) {
                        if (!valid()) return;
                        if (!stream || !stream.url) return fail();
                        if (!swap(work, ctx, row, file, stream, meta || {})) return fail();
                        clearTimeout(timer);
                        pending = 0;
                        app.Noty.show(escapeText(row.name));
                    }, true);
                } catch (e) { fail(); }
            });
        } catch (e) { fail(); }
    }

    function open() {
        var work = current, ctx = work && work.__sourceVoices;
        if (!ctx || pending || ctx.comp.destroyed) return;
        function back() {
            if (work !== current) return;
            app.Controller.toggle('player_panel');
            if (button && app.Controller.collectionFocus)
                app.Controller.collectionFocus(button[0], app.PlayerPanel.render());
        }
        app.Select.show({
            title: 'Озвучка источника',
            items: ctx.rows.map(function (row) {
                return {title: escapeText(row.name), selected: row === ctx.selected, row: row};
            }),
            onBack: back,
            onSelect: function (item) { back(); switchTo(work, ctx, item.row); }
        });
    }

    function clear() {
        if (button) button.remove();
        button = current = resume = null;
        pending = 0;
    }

    function start(data) {
        clear();
        if (!data || !data.__sourceVoices || !app.PlayerPanel.listener || !app.PlayerPanel.listener.send) return;
        var panel = app.PlayerPanel.render();
        var anchor = panel.find('.player-panel__tracks,.player-panel__quality').first();
        if (!anchor.length) return;
        current = data;
        button = window.$('<div class="button selector lampac-voice-button" style="width:auto;padding:0 .55em;white-space:nowrap"><span style="font-size:.77em">Озвучка</span></div>');
        button.on('hover:enter', open);
        anchor.before(button);
    }

    function init() {
        app = window.Lampa;
        if (!app || !app.Listener || !app.Activity || !app.PlayerPanel || !app.PlayerVideo || !app.Player || !window.$)
            return setTimeout(init, 300);
        app.Listener.follow('activity', function (e) {
            if (e && (e.type === 'init' || e.type === 'create')) attach(e.object);
        });
        app.Player.listener.follow('start', start);
        app.Player.listener.follow('destroy', clear);
        app.PlayerVideo.listener.follow('canplay', function () {
            var r = resume;
            if (!r || r.work !== current || current.url !== r.url) return;
            resume = null;
            var video = app.PlayerVideo.video();
            if (current.timeline) current.timeline.continued = true;
            if (video && r.time > 0) {
                try { video.currentTime = Math.min(r.time, video.duration || r.time); } catch (e) {}
            }
            if (r.paused) app.PlayerVideo.pause();
        });
        attach(app.Activity.active());
    }
    init();
})();
