/* Hide CUB without leaving an invisible entry in Lampa's settings navigation. */
(function () {
  'use strict';
  if (window.__hideCubV2) return;
  window.__hideCubV2 = true;

  var selectors = '.open--profile,.settings-folder[data-component="account"],.settings-folder[data-component="cub"],.menu__item[data-action="cub"]';
  var candidates = selectors + ',.settings-folder,.menu__item';
  var pending = false;
  var changed = false;

  function clean(item) {
    var folder = item.classList.contains('settings-folder');
    var label = item.querySelector(folder ? '.settings-folder__name' : '.menu__text');
    if (!matches(item, selectors) && !(label && /^(cub|аккаунт|cub аккаунт|account)$/i.test(label.textContent.trim()))) return;
    if (folder && item.parentNode) {
      // Settings.open runs on a detached tree, before main.active().
      if (document.body && document.body.contains(item)) changed = true;
      item.parentNode.removeChild(item);
    } else {
      item.classList.remove('selector');
      item.style.display = 'none';
    }
  }

  function matches(node, query) {
    return (node.matches || node.webkitMatchesSelector || node.msMatchesSelector).call(node, query);
  }

  function apply(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.nodeType === 1 && matches(root, candidates)) clean(root);
    Array.prototype.forEach.call(root.querySelectorAll(candidates), clean);
  }

  function refresh() {
    pending = false;
    var rebuild = changed;
    changed = false;
    var c = window.Lampa && Lampa.Controller;
    if (!c || !c.enabled || !c.collectionSet || !c.collectionFocus) return;
    var active = c.enabled();
    if (!active || active.name !== 'settings') return;
    var items = document.querySelectorAll('.settings__body .settings-folder.selector');
    var first, current;
    for (var i = 0; i < items.length; i++) {
      if (!items[i].getClientRects().length || items[i].classList.contains('hide')) continue;
      if (!first) first = items[i];
      if (items[i].classList.contains('focus')) current = items[i];
    }
    if (!first || (current && !rebuild)) return;
    var list = first.parentNode;
    c.collectionSet(list, false, true);
    c.collectionFocus(current || first, list, true);
  }

  function schedule() {
    if (pending) return;
    pending = true;
    setTimeout(refresh, 0);
  }

  function bind() {
    var app = window.Lampa;
    if (!app || !app.Settings || !app.Settings.listener) return setTimeout(bind, 300);
    app.Settings.listener.follow('open', function (e) {
      if (!e || !e.body || (e.name && e.name !== 'main')) return;
      apply(e.body.nodeType ? e.body : e.body[0]);
      schedule();
    });
    if (app.Controller && app.Controller.listener) {
      app.Controller.listener.follow('toggle', function (e) {
        if (e && e.name === 'settings') schedule();
      });
    }
    schedule();
  }

  var style = document.getElementById('hide_cub_css') || document.createElement('style');
  style.id = 'hide_cub_css';
  style.textContent = selectors + '{display:none!important}';
  if (!style.parentNode) document.head.appendChild(style);

  apply(document);
  if (window.MutationObserver) {
    new MutationObserver(function (mutations) {
      mutations.forEach(function (mutation) {
        Array.prototype.forEach.call(mutation.addedNodes, function (node) {
          if (node.nodeType === 1) apply(node);
        });
      });
      if (changed) schedule();
    }).observe(document.documentElement, { childList: true, subtree: true });
  }
  bind();
})();
