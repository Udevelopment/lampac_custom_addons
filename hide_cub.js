/* Скрывает CUB и исключает скрытые пункты из навигации Lampa. */
(function () {
  'use strict';
  var selectors = '.open--profile,.settings-folder[data-component="account"],.settings-folder[data-component="cub"],.menu__item[data-action="cub"]';
  var names = { 'cub': true, 'аккаунт': true, 'cub аккаунт': true, 'account': true };

  function hide(element) {
    if (!element) return;
    element.style.display = 'none';
    element.classList.remove('selector');
  }

  function apply(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.matches && root.matches(selectors)) hide(root);
    Array.prototype.forEach.call(root.querySelectorAll(selectors), hide);
    if (root.matches && root.matches('.settings-folder__name,.menu__text')) hideByName(root);
    Array.prototype.forEach.call(root.querySelectorAll('.settings-folder__name,.menu__text'), hideByName);
  }

  function hideByName(node) {
    var name = (node.textContent || '').trim().toLowerCase();
    if (names[name]) hide(node.closest('.settings-folder,.menu__item'));
  }

  var style = document.getElementById('hide_cub_css');
  if (!style) {
    style = document.createElement('style');
    style.id = 'hide_cub_css';
    style.textContent = selectors + '{display:none!important}';
    document.head.appendChild(style);
  }

  // Событие приходит до создания коллекции навигации настроек.
  if (window.Lampa && Lampa.Settings && Lampa.Settings.listener) {
    Lampa.Settings.listener.follow('open', function (event) {
      var body = event.body;
      apply(body && body.jquery ? body[0] : body);
    });
  }

  apply(document);
  if (document.body && window.MutationObserver) {
    new MutationObserver(function (mutations) {
      mutations.forEach(function (mutation) {
        Array.prototype.forEach.call(mutation.addedNodes, function (node) {
          if (node.nodeType === 1) apply(node);
        });
      });
    }).observe(document.body, { childList: true, subtree: true });
  }
})();

