/* Lampac Online: choose a stream before manual playback. */
(function () {
    'use strict';
    if (window.__lampacOnlineQuality) return;
    window.__lampacOnlineQuality = 2;

    function height(label) {
        var size = label.match(/\d{3,5}\s*[xх×]\s*(\d{3,4})/i);
        if (size) return +size[1];
        var pixels = label.match(/(?:^|\D)([1-9]\d{2,3})(?:[piр]|\D|$)/i);
        if (pixels) return +pixels[1];
        if (/\b(4k|uhd)\b/i.test(label)) return 2160;
        if (/\b2k\b/i.test(label)) return 1440;
        if (/\b(fhd|full\s*hd)\b/i.test(label)) return 1080;
        if (/\bhd\b/i.test(label)) return 720;
        if (/\bsd\b/i.test(label)) return 480;
        return 0;
    }

    function options(quality) {
        var items = [], urls = [];
        if (!quality || typeof quality !== 'object') return items;
        Object.keys(quality).forEach(function (key) {
            var value = quality[key];
            var url = typeof value === 'string' ? value : value && value.url;
            if (typeof url !== 'string' || !url.trim()) return;
            var primary = url.split(' or ')[0].trim();
            if (!primary || urls.indexOf(primary) >= 0) return;
            urls.push(primary);
            var label = value.label || key;
            items.push({
                title: /^\d+$/.test(label) ? label + 'p' : String(label),
                key: key, link: url, pixels: height(String(key)) || height(String(label)),
                order: items.length
            });
        });
        items.sort(function (a, b) { return b.pixels - a.pixels || a.order - b.order; });
        var best;
        items.some(function (item) {
            if (!item.pixels) return false;
            best = item;
            return item.pixels <= 1080;
        });
        if (items.length) (best || items[0]).selected = true;
        return items;
    }

    function copy(data) {
        var result = {};
        Object.keys(data || {}).forEach(function (k) { result[k] = data[k]; });
        return result;
    }

    function inApp(app) {
        var platform = app.Platform && app.Platform.get ? app.Platform.get() : app.Storage.get('platform', '');
        return ['android', 'webos', 'tizen', 'netcast', 'orsay', 'philips',
            'apple_tv', 'nw', 'electron'].indexOf(platform) !== -1;
    }

    // Both Lampac and Player.play apply the global default before 'start'.
    // Keep the full set outside their default-selection loop for this launch only.
    function restoreQuality(data) {
        if (!data || !data.__lampacChoices) return;
        data.quality = data.__lampacChoices;
        delete data.__lampacChoices;
        var panel = Lampa.PlayerPanel;
        if (panel && panel.quality) panel.quality(data.quality, data.url);
    }

    function install(object) {
        if (!inApp(Lampa)) return;
        var slide = object && object.activity;
        var comp = slide && slide.component;
        if (!comp || object.component !== 'lampac' || comp.__qualityMenu ||
            typeof comp.draw !== 'function' || typeof comp.getFileUrl !== 'function') return;
        comp.__qualityMenu = true;
        var draw = comp.draw, resolve = comp.getFileUrl, entering = null;

        // Only onEnter should prompt. Context actions and playlist autoplay also resolve URLs.
        comp.draw = function (videos, params) {
            if (params && typeof params.onEnter === 'function') {
                var enter = params.onEnter;
                params.onEnter = function (item) {
                    entering = item;
                    try { return enter.apply(this, arguments); }
                    finally { entering = null; }
                };
            }
            return draw.apply(this, arguments);
        };

        comp.getFileUrl = function (file, done, waiting) {
            if (!entering || file !== entering) return resolve.apply(this, arguments);
            entering = null;
            return resolve.call(this, file, function (stream, meta) {
                var items = options((meta && meta.quality) || file.qualitys);
                if (!stream || !stream.url || items.length < 2) return done(stream, meta);
                function active() {
                    var current = Lampa.Activity.active();
                    return current && current.activity === slide && !comp.destroyed;
                }
                if (!active()) return;
                var closed = false;
                function restore() {
                    if (closed || !active()) return false;
                    closed = true;
                    Lampa.Controller.toggle('content');
                    return true;
                }
                Lampa.Select.show({
                    title: 'Выберите качество',
                    items: items,
                    onBack: restore,
                    onSelect: function (item) {
                        if (!restore()) return;
                        var selected = copy(stream), details = copy(meta);
                        selected.url = item.link;
                        var all = {};
                        items.forEach(function (choice) {
                            all[choice.key] = choice.link.split(' or ')[0].trim();
                        });
                        var launch = {};
                        Object.defineProperty(launch, '__lampacChoices', {value: all});
                        details.quality = launch;
                        var original = file.qualitys;
                        file.qualitys = launch;
                        try { done(selected, details); }
                        finally { file.qualitys = original; }
                    }
                });
            }, waiting);
        };
    }

    function init() {
        var app = window.Lampa;
        if (!app || !app.Listener || !app.Activity || !app.Select || !app.Player || !app.Player.listener || !app.Storage) return setTimeout(init, 300);
        app.Player.listener.follow('start', restoreQuality);
        app.Player.listener.follow('create', function (e) {
            var data = e && e.data;
            if (!data || !data.quality || !data.quality.__lampacChoices) return;
            Object.defineProperty(data, '__lampacChoices', {value: data.quality.__lampacChoices, configurable: true});
            (data.playlist || []).forEach(function (entry) {
                if (entry !== data && entry.quality === data.quality) entry.quality = data.quality.__lampacChoices;
            });
        });
        app.Listener.follow('activity', function (e) {
            if (e && (e.type === 'init' || e.type === 'create')) install(e.object);
        });
        install(app.Activity.active());
    }
    init();
})();
