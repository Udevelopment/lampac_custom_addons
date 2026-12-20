/* Lampa: persistent source labels above the standard movie and series actions. */
(function () {
    'use strict';
    if (window.__lampacUiChanges) return;
    window.__lampacUiChanges = 2;

    var style = document.createElement('style');
    style.textContent = [
        '.ui-auth-code{font-size:1em;line-height:1.45;text-align:center;max-width:24em;overflow-wrap:anywhere;word-break:break-word;color:inherit;user-select:text;-webkit-user-select:text}',
        '.ui-auth-code code,.ui-auth-code strong{font-weight:700;color:inherit;user-select:all;-webkit-user-select:all}',
        '.ui-auth-code code{font-size:1.07em;font-family:monospace}',
        '#dpc-btns>.ui-auth-code{order:-1;align-self:center}',
        '.tg-auth-gate__qr-wrap>.ui-auth-code{margin-top:.75em}',
        '.tg-auth-gate__actions>.ui-auth-code{justify-self:center}',
        '.ui-changes-actions{display:flex;align-items:center;margin-bottom:.8em;flex-wrap:nowrap}',
        '.ui-changes-actions>.full-start__button{white-space:nowrap;cursor:pointer}',
        '.ui-changes-actions>.full-start__button:last-child{margin-right:0}',
        '.ui-changes-actions>.full-start__button>span{display:inline!important;opacity:1!important;max-width:none!important;width:auto!important}',
        '.ui-changes-actions>.full-start__button>*{pointer-events:none}',
        '.ui-changes-actions>[aria-disabled="true"]{opacity:.42;pointer-events:none;cursor:default}',
        '@media(max-width:600px){.ui-changes-actions>.full-start__button{font-size:1.05em;padding:0 .7em;margin-right:.45em}}'
    ].join('\n');
    document.head.appendChild(style);

    // Auth overlays can appear before Lampa finishes initializing.
    function authHint(root, kind, bot, code) {
        var hint = root.querySelector('.ui-auth-code');
        if (!bot || !code) {
            if (hint) hint.parentNode.removeChild(hint);
            return;
        }
        var qr = root.querySelector(kind === 'qr' ? '#dpc-qr-wrap' : '.tg-auth-gate__qr');
        var button = root.querySelector(kind === 'qr' ? '#dpc-tgbtn' : '#tg-auth-gate-open');
        var mobile = kind === 'qr' ?
            window.matchMedia('(max-width:700px), (max-height:480px) and (pointer:coarse)').matches :
            window.matchMedia('(max-width:600px)').matches;
        var anchor = mobile || !qr ? button : qr;
        if (!anchor) return;
        if (!hint) {
            hint = document.createElement('div');
            hint.className = 'ui-auth-code';
            hint.appendChild(document.createTextNode('Или перейдите в бота '));
            hint.appendChild(document.createElement('strong'));
            hint.appendChild(document.createTextNode(' и отправьте ему код '));
            hint.appendChild(document.createElement('code'));
        }
        var name = hint.querySelector('strong'), value = hint.querySelector('code');
        if (name.textContent !== '@' + bot) name.textContent = '@' + bot;
        if (value.textContent !== code) value.textContent = code;
        if (anchor.nextSibling !== hint) anchor.parentNode.insertBefore(hint, anchor.nextSibling);
    }

    function updateAuth() {
        var gate = document.getElementById('tg-auth-gate-overlay');
        if (gate) {
            var uid = gate.querySelector('.tg-auth-gate__uid');
            var names = gate.querySelectorAll('.tg-auth-gate__step b'), match = null;
            for (var i = 0; i < names.length && !match; i++)
                match = names[i].textContent.trim().match(/^@([a-z0-9_]+)$/i);
            if (!match) {
                var img = gate.querySelector('.tg-auth-gate__qr');
                try {
                    match = img && decodeURIComponent(img.getAttribute('src') || '').match(/t\.me\/([a-z0-9_]+)\?start=/i);
                } catch (e) { match = null; }
            }
            var value = uid && uid.textContent.trim();
            authHint(gate, 'uid', match && match[1], /^[a-z0-9_-]{6,20}$/i.test(value || '') ? value : '');
        }
        var page = document.getElementById('dpc');
        if (page) {
            var link = page.querySelector('#dpc-tgbtn');
            var href = link && link.getAttribute('href') || '';
            var bot = href.match(/^(?:https?:\/\/(?:t\.me|telegram\.me)\/|tg:\/\/resolve\?domain=)([a-z0-9_]+)(?:[?&#]|$)/i);
            var payload = href.match(/[?&]start=([a-z0-9_-]{1,64})(?:[&#]|$)/i);
            // QRAuth handles /start payloads, not bare session IDs.
            var code = payload && payload[1];
            if (code && /^(?:tg|qr)_/.test(code)) {
                var small = window.matchMedia('(max-width:700px), (max-height:480px) and (pointer:coarse)').matches;
                code = '/start ' + (small ? 'tg_' : 'qr_') + code.slice(3);
            }
            authHint(page, 'qr', bot && bot[1], code);
        }
    }

    var queued = false;
    function scheduleAuth() {
        if (queued) return;
        queued = true;
        setTimeout(function () { queued = false; updateAuth(); }, 0);
    }
    if (window.MutationObserver) {
        new MutationObserver(scheduleAuth).observe(document.documentElement, {
            subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['href','src']
        });
    }
    window.addEventListener('resize', scheduleAuth);
    scheduleAuth();

    function decorate(card) {
        var normal = card.querySelector('.full-start-new__buttons,.full-start__buttons');
        if (!normal || window.lampa_settings && window.lampa_settings.read_only) return;
        if (normal.__uiActions) return;
        var $ = window.$, app = window.Lampa;
        var row = $('<div class="ui-changes-actions"></div>');
        normal.__uiActions = row[0];

        function source(name) {
            var scope = card.querySelector('.buttons--container') || card;
            var suffix = ':not(.hide):not(.button--priority)';
            if (name === 'online') return scope.querySelector('.lampac--button' + suffix) ||
                scope.querySelector('.view--online' + suffix);
            return scope.querySelector('.view--torrent' + suffix);
        }

        function activeLink() {
            var state = app.Controller.enabled();
            var link = state && state.name === 'full_start' && state.controller && state.controller.link;
            return link && link.html && link.html[0] === card ? link : null;
        }

        function action(name, label, icon) {
            var el = $('<div class="full-start__button selector" role="button"></div>');
            var last;
            el.attr('data-ui-action', name).attr('aria-label', label);
            el.append($('<span></span>').text(label));
            el.on('hover:focus hover:hover hover:touch', function () {
                var link = activeLink();
                if (link) link.last = el[0];
            });
            el.on('hover:enter', function () {
                var target = source(name);
                if (target) $(target).trigger('hover:enter');
            });
            row.append(el);
            return function () {
                var target = source(name);
                if (last === target) return false;
                last = target;
                el.children('svg').remove();
                var svg = target && target.querySelector('svg');
                el.prepend(svg ? svg.cloneNode(true) :
                    $('<svg><use xlink:href="#sprite-' + icon + '"></use></svg>'));
                el.attr('aria-disabled', target ? 'false' : 'true');
                el.toggleClass('selector', !!target);
                // Lampa binds pointer input to selector descendants when nodes are inserted.
                if (target && !el[0].bind_events) row[0].insertBefore(el[0], el[0].nextSibling);
                return true;
            };
        }

        var online = action('online', 'Онлайн', 'play');
        var torrent = action('torrent', 'Торрент', 'torrent');
        function update() {
            var changed = online();
            changed = torrent() || changed;
            if (!changed) return;
            var link = activeLink();
            if (link) {
                var focus = card.querySelector('.selector.focus');
                app.Controller.collectionSet(link.html);
                app.Controller.collectionFocus(focus || card.querySelector('.selector:not(.hide)'), link.html);
            }
        }
        $(normal).before(row);
        update();
        if (window.MutationObserver) {
            var observer = new MutationObserver(update);
            observer.observe(card.querySelector('.buttons--container') || card,
                {childList:true, subtree:true, attributes:true, attributeFilter:['class']});
        }
    }

    function scan(root) {
        if (!root || !root.querySelectorAll) return;
        if (root.nodeType === 1 && (root.classList.contains('full-start-new') ||
            root.classList.contains('full-start'))) decorate(root);
        Array.prototype.forEach.call(root.querySelectorAll('.full-start-new,.full-start'), decorate);
    }

    function init() {
        var app = window.Lampa;
        if (!app || !app.Listener || !app.Controller || !window.$) return setTimeout(init, 300);
        app.Listener.follow('full', function (e) {
            if (!e || (e.type !== 'complite' && e.type !== 'complete')) return;
            var activity = e.object && e.object.activity;
            var root = activity && activity.render && activity.render();
            scan(root ? root[0] || root : document);
        });
        scan(document);
        if (window.MutationObserver) {
            new MutationObserver(function (changes) {
                changes.forEach(function (change) {
                    Array.prototype.forEach.call(change.addedNodes, function (node) {
                        if (node.nodeType === 1) scan(node);
                    });
                });
            }).observe(document.body || document.documentElement, {subtree:true, childList:true});
        }
    }
    init();
})();
