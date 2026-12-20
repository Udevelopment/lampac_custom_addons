/* Additional Continue for Lampac Online. */
(function () {
    'use strict';
    if (window.__additionalContinue) return;
    window.__additionalContinue = 5;
    var app, pending;

    // Only the built-in player exposes the real media clock.
    var session;
    function seek() {
        var s = session;
        if (!s || !s.loaded || !s.ready) return;
        var v = app.PlayerVideo.video(), tl = s.data.timeline;
        if (!v || !(v.duration > 0) || !isFinite(v.duration)) return;
        var seconds = s.seconds != null ? s.seconds : v.duration * s.percent / 100;
        seconds = Math.min(v.duration, Math.max(0, seconds));
        session = null;
        try {
            v.currentTime = seconds;
            if (tl) {
                tl.time = seconds;
                tl.duration = v.duration;
                tl.percent = Math.round(100 * seconds / v.duration);
                tl.continued = true;
                tl.waiting_for_user = false;
            }
        } catch (e) {
            if (tl) tl.waiting_for_user = false;
            app.Noty.show('Плеер не поддерживает переход к сохранённой позиции');
        }
    }

    function track() {
        var player = app.Player, video = app.PlayerVideo;
        if (!player || !player.listener || !video || !video.listener || !video.video) return;
        player.listener.follow('start', function (data) {
            session = null;
            if (!data || !data.__additionalResume) return;
            delete data.__additionalResume;
            var tl = data.timeline;
            if (!tl || tl.stop_recording) return;
            var seconds = +tl.time > 0 && isFinite(tl.time) ? +tl.time : null;
            var percent = +tl.percent || 0;
            if (seconds === null && percent <= 0) return;
            session = {data:data, seconds:seconds, percent:percent, loaded:false, ready:false};

            // Hide the prompt only until Player.ready. Lampa still owns the timeline.
            tl.continued = true;
            tl.waiting_for_user = true;
            tl.percent = 0;
        });
        player.listener.follow('ready', function (data) {
            var s = session;
            if (!s || s.data !== data) return;
            s.ready = true;
            if (data.timeline) {
                data.timeline.percent = s.percent;
                data.timeline.continued = true;
            }
            seek();
        });
        video.listener.follow('canplay', function () {
            if (session) { session.loaded = true; seek(); }
        });
        video.listener.follow('timeupdate', seek);
        player.listener.follow('destroy', function () {
            if (session && session.data.timeline) {
                session.data.timeline.percent = session.percent;
                session.data.timeline.waiting_for_user = false;
            }
            session = null;
        });
    }

    function seasonNumber(item) {
        var match = String(item.text || '').match(/(?:season|сезон)\s*№?\s*(\d+)|(\d+)\s*(?:сезон|season)|^\s*(\d+)\s*$/i);
        if (item.season) return +item.season;
        if (item.type === 'season' && +item.id > 0) return +item.id;
        if (match) return +(match[1] || match[2] || match[3]);
        match = String(item.url || '').match(/[?&](?:s|season)=(\d+)/i);
        return match ? +match[1] : 0;
    }

    function install(obj) {
        var slide = obj && obj.activity, c = slide && slide.component;
        if (!c || obj.component !== 'lampac' || !obj.movie || c.__continueInstalled ||
            !c.watched || !c.getEpisodes || !c.draw || !c.parseJsonDate || !c.render) return;
        c.__continueInstalled = true;
        var key = (obj.movie.name ? 'tv:' : 'movie:') + (obj.movie.id || obj.movie.original_name || obj.movie.original_title);
        var rows = [], button, generation = 0, firstSeason = true, source, requested, lastRow;
        var watched = c.watched, parse = c.parseJsonDate, draw = c.draw, episodes = c.getEpisodes;
        var initialize = c.initialize, start = c.start, reset = c.reset, update = c.updateWatched, destroy = c.destroy;
        var target = pending && pending.key === key && pending.until > Date.now() ? pending.history : null;
        pending = null;

        var build = c.toPlayElement, clicking = false, picked;
        if (build) c.toPlayElement = function (file) {
            var data = build.apply(this, arguments);
            if (!data || picked !== file) return data;
            picked = null;
            // Re-read the same Lampa record even if this catalogue stayed open.
            var tl = data.timeline;
            if (tl && tl.hash != null && app.Timeline && app.Timeline.view) {
                var latest = app.Timeline.view(tl.hash, tl);
                if (latest) data.timeline = latest;
            }
            Object.defineProperty(data, '__additionalResume', {value:true, configurable:true});
            return data;
        };

        function live() {
            var a = app.Activity.active();
            return !c.destroyed && a && a.activity === slide;
        }
        // Lampac's own last-played record is allowed to move backwards.
        // Store an independent high-water mark with its original source and voice.
        function progress(next) {
            var recent = watched.call(c);
            if (!obj.movie.name && !obj.movie.number_of_seasons) return recent;
            var db = app.Storage.cache('additional_continue_max', 5000, {});
            var best = db[key];
            function consider(h) {
                if (!h || !(+h.episode > 0)) return;
                var season = +h.season || 1;
                if (best && (season < best.season ||
                    (season === best.season && +h.episode <= best.episode))) return;
                best = {
                    season: season, episode: +h.episode,
                    balanser: h.balanser, balanser_name: h.balanser_name,
                    voice_name: h.voice_name, voice_id: h.voice_id
                };
                if (h === next && h.voice_name && /\.\.\.$/.test(h.voice_name)) {
                    var voice = c.getChoice().voice_name;
                    if (voice && voice.slice(0, 30) + '...' === h.voice_name) best.voice_name = voice;
                }
            }
            consider(recent);
            consider(next);
            if (best && best !== db[key]) {
                db[key] = best;
                app.Storage.set('additional_continue_max', db);
            }
            return best || recent;
        }
        c.watched = function (entry) {
            if (entry) progress(entry);
            return watched.apply(this, arguments);
        };
        function history() { return target || progress(); }
        function activeSource() {
            return obj.balanser || app.Storage.get('active_balanser', '') || obj.lampac_custom_select;
        }
        function same(row, h) {
            var f = row.file;
            if (h.episode) return row.number === +h.episode && (!h.season || +f.season === +h.season);
            return !f.episode && (f.voice_name === h.voice_name || f.text === h.voice_name ||
                f.translate === h.voice_name || (f.voice_name || f.text || '').slice(0,30) + '...' === h.voice_name);
        }
        function find(h) {
            if (!h) return null;
            for (var i = 0; i < rows.length; i++) if (same(rows[i], h)) return rows[i];
            if (!h.episode && rows.length === 1 && !rows[0].file.episode) return rows[0];
        }
        function focus(el) {
            if (el && live() && app.Controller.enabled().name === 'content')
                app.Controller.collectionFocus(el, c.render());
        }
        function play(row) {
            if (!live() || !row || !c.render()[0].contains(row.node)) return;
            focus(row.node);
            clicking = true;
            try { window.$(row.node).trigger('hover:enter'); }
            finally { clicking = false; }
        }
        function unavailable() {
            target = null;
            app.Noty.show('Этот источник, перевод или серия сейчас недоступны');
        }
        function resume() {
            var h = progress();
            if (!h || !live() || target) return;
            var row = find(h);
            var choice = c.getChoice();
            var wrongVoice = h.episode && choice.voice_name && h.voice_name &&
                choice.voice_name !== h.voice_name && choice.voice_name.slice(0,30) + '...' !== h.voice_name;
            if (row && (!h.balanser || source === h.balanser) && !wrongVoice) return play(row);
            if (!h.balanser || (obj.balanser && obj.balanser !== h.balanser)) return unavailable();
            pending = {key: key, history: h, until: Date.now() + 30000};
            app.Activity.replace({lampac_custom_select: h.balanser, lampac_auto_select: ''});
        }

        function pin() {
            var root = c.render(), head = root.find('.explorer__files-head').first();
            var h = progress();
            if (!head.length) return;
            root.find('.online-prestige-watched').not('.additional-continue').remove();
            if (!h || (!h.balanser && !h.episode && !h.voice_name)) return;
            if (!button || !head[0].contains(button[0])) {
                button = window.$('<div class="online-prestige online-prestige-watched additional-continue selector" role="button"><strong>▶ Продолжить</strong><span></span></div>');
                button.css({margin:'0.45em 0 0',padding:'.65em .9em',display:'flex',alignItems:'center'});
                button.find('strong').css({whiteSpace:'nowrap',marginRight:'1em'});
                button.find('span').css({overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',minWidth:0});
                button.on('hover:enter', resume);
                head.append(button);
            }
            var parts = [h.balanser_name || h.balanser];
            if (h.season) parts.push('Сезон ' + h.season);
            if (h.episode) parts.push('Серия ' + h.episode);
            if (h.voice_name) parts.push(h.voice_name);
            button.find('span').text(parts.filter(Boolean).join(' · '));
        }

        // Match the season by label, since providers may omit seasons or order them differently.
        c.parseJsonDate = function (html, selector) {
            var list = parse.apply(this, arguments);
            if (selector !== '.videos__item' || !firstSeason || !list.length) return list;
            var h = history();
            if (list.some(function (f) { return f.method === 'play' || f.method === 'call'; })) {
                firstSeason = false;
                return list;
            }
            if (!h || !h.season || list.some(function (f) { return f.similar || f.method !== 'link'; })) return list;
            firstSeason = false;
            var best = 0, index = -1;
            for (var i = 0; i < list.length; i++) {
                var number = seasonNumber(list[i]);
                if (number > best && number <= +h.season) {
                    best = number;
                    index = i;
                }
            }
            if (index >= 0) c.replaceChoice({season:index});
            return list;
        };
        // Keep the action reachable while the list loads and on source errors.
        if (initialize) c.initialize = function () {
            var result = initialize.apply(this, arguments);
            pin();
            return result;
        };
        c.updateWatched = function () {
            update.apply(this, arguments);
            pin();
        };
        c.reset = function () {
            generation++;
            rows = [];
            lastRow = null;
            target = null;
            return reset.apply(this, arguments);
        };
        c.draw = function (files, params) {
            var version = ++generation;
            rows = [];
            lastRow = null;
            source = activeSource();
            params = params || {};
            var enter = params.onEnter;
            if (enter) params.onEnter = function (file) {
                picked = clicking ? file : null;
                return enter.apply(this, arguments);
            };
            var render = params.onRender;
            params.onRender = function (file, html) {
                if (render) render.apply(this, arguments);
                if (version !== generation || (file.method !== 'call' && file.method !== 'play')) return;
                var row = {node:html[0],file:file,number:+file.episode || rows.length + 1};
                rows.push(row);
                html.on('hover:focus.additionalContinue', function () { lastRow = row; });
            };
            return draw.call(this, files, params);
        };
        c.getEpisodes = function (season, callback) {
            var version = generation;
            return episodes.call(this, season, function (items) {
                if (version !== generation || c.destroyed) return;
                callback(items);
                if (!live() || version !== generation) return;
                var h = history(), row = find(h);
                if (target) {
                    if (target.balanser !== source || !row) return unavailable();
                    var voice = c.getChoice().voice_name;
                    if (target.episode && target.voice_name && voice && voice !== target.voice_name &&
                        voice.slice(0,30) + '...' !== target.voice_name) return unavailable();
                    clearTimeout(requested);
                    target = null;
                    return play(row);
                }
                // Fall back only for focus. Continue must always play the exact saved episode.
                if (!row && h && h.episode && rows.length) {
                    rows.forEach(function (item) {
                        var s = +item.file.season || 1;
                        if (!item.file.episode || s > +h.season || (s === +h.season && item.number > +h.episode)) return;
                        if (!row || s > (+row.file.season || 1) ||
                            (s === (+row.file.season || 1) && item.number > row.number)) row = item;
                    });
                    if (!row) row = rows[0];
                }
                if (!row && !h) {
                    // Without a shared history entry, prefer the furthest episode with actual progress.
                    rows.forEach(function (item) {
                        var t = item.file.timeline;
                        if (item.file.episode && t && (+t.time > 0 || +t.percent > 0) &&
                            (!row || item.number > row.number)) row = item;
                    });
                }
                if (row && row.file.episode) focus(row.node);
            });
        };

        // Preserve the native controller for left/right, Back and normal list movement.
        function edges() {
            var state = app.Controller.enabled();
            if (!live() || state.name !== 'content' || !state.controller || state.controller.__continueEdges) return;
            var controller = state.controller, up = controller.up, down = controller.down;
            controller.__continueEdges = true;
            controller.up = function () {
                if (button && rows.length && window.$(rows[0].node).hasClass('focus')) return focus(button[0]);
                if (button && button.hasClass('focus')) {
                    var top = c.render().find('.explorer__files-head .selector:visible').not(button).first();
                    if (top.length) return focus(top[0]);
                }
                return up.apply(this, arguments);
            };
            controller.down = function () {
                if (button && button.hasClass('focus') && rows.length) return focus((lastRow || rows[0]).node);
                if (button && c.render().find('.explorer__files-head .selector.focus').not(button).length)
                    return focus(button[0]);
                return down.apply(this, arguments);
            };
        }
        c.start = function () {
            var result = start.apply(this, arguments);
            pin();
            edges();
            return result;
        };
        c.destroy = function () {
            generation++;
            target = null;
            clearTimeout(requested);
            if (button) button.remove();
            return destroy.apply(this, arguments);
        };
        if (target) {
            if (target.voice_name && !/\.\.\.$/.test(target.voice_name))
                c.replaceChoice({voice_name:target.voice_name,voice_url:''}, target.balanser);
            requested = setTimeout(function () { if (target && live()) unavailable(); }, 30000);
        }
    }

    function installWatchedAction() {
        var previous = window.lampac_online_context_menu;
        window.lampac_online_context_menu = {
            push: function (menu, extra, params) {
                if (previous && typeof previous.push === 'function') previous.push.apply(previous, arguments);
                var file = params && params.element;
                if (!file || !file.timeline || typeof file.mark !== 'function') return;
                for (var i = 0; i < menu.length; i++) {
                    if (menu[i].timeclear) {
                        menu.splice(i, 0, {title:'Отметить просмотренным', additionalWatched:true});
                        return;
                    }
                }
            },
            onSelect: function (action, params) {
                if (!action || !action.additionalWatched) {
                    if (previous && typeof previous.onSelect === 'function')
                        return previous.onSelect.apply(previous, arguments);
                    return;
                }
                var file = params.element, tl = file.timeline;
                var latest = tl.hash != null && app.Timeline.view ? app.Timeline.view(tl.hash, tl) : null;
                var duration = +(latest && latest.duration) || +tl.duration;
                // Unplayed entries have no duration. Lampa can seek by percent alone.
                tl.duration = isFinite(duration) && duration > 0 ? duration : 0;
                tl.time = tl.duration * 0.95;
                tl.percent = 95;
                app.Timeline.update(tl);
                file.mark();
            }
        };
    }

    function init() {
        app = window.Lampa;
        if (!app || !app.Listener || !app.Activity || !window.$) return setTimeout(init, 300);
        installWatchedAction();
        track();
        app.Listener.follow('activity', function (e) {
            if (e && (e.type === 'init' || e.type === 'create')) install(e.object);
        });
        install(app.Activity.active());
    }
    init();
})();
