/* UI primitives: toasts, confirmation dialog and button loading states. */
(function (global) {
  'use strict';

  var utils = global.SSUtils;
  var toastRegion = null;
  var confirmDialog = null;
  var confirmResolver = null;

  var ICONS = {
    success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>',
    error: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5h.01"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/></svg>'
  };

  function init() {
    toastRegion = utils.$('#toast-region');
    confirmDialog = utils.$('#confirm-dialog');

    if (confirmDialog) {
      utils.$('#confirm-cancel').addEventListener('click', function () {
        closeConfirm(false);
      });
      utils.$('#confirm-accept').addEventListener('click', function () {
        closeConfirm(true);
      });
      confirmDialog.addEventListener('cancel', function (event) {
        event.preventDefault();
        closeConfirm(false);
      });
    }
  }

  function showToast(message, type) {
    if (!toastRegion) return;

    var toast = document.createElement('div');
    toast.className = 'toast ' + (type || 'info');
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');

    var icon = document.createElement('span');
    icon.innerHTML = ICONS[type] || ICONS.info;

    var text = document.createElement('span');
    text.textContent = message;

    toast.appendChild(icon);
    toast.appendChild(text);
    toastRegion.appendChild(toast);

    var remove = function () {
      if (!toast.parentNode) return;
      toast.classList.add('leaving');
      setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 220);
    };

    setTimeout(remove, type === 'error' ? 7000 : 4600);
    toast.addEventListener('click', remove);
  }

  function closeConfirm(confirmed) {
    if (!confirmDialog) return;
    confirmDialog.close();
    if (confirmResolver) {
      var resolve = confirmResolver;
      confirmResolver = null;
      resolve(confirmed);
    }
  }

  function confirm(options) {
    var settings = options || {};
    if (!confirmDialog || typeof confirmDialog.showModal !== 'function') {
      return Promise.resolve(global.confirm(settings.message || 'Please confirm.'));
    }

    utils.$('#confirm-title').textContent = settings.title || 'Please confirm';
    utils.$('#confirm-message').textContent = settings.message || '';

    var acceptButton = utils.$('#confirm-accept');
    var cancelButton = utils.$('#confirm-cancel');
    acceptButton.textContent = settings.confirmText || 'Confirm';
    cancelButton.textContent = settings.cancelText || 'Cancel';
    acceptButton.className = 'btn ' + (settings.danger ? 'btn-danger' : 'btn-primary');

    confirmDialog.showModal();

    return new Promise(function (resolve) {
      confirmResolver = resolve;
    });
  }

  function setButtonLoading(button, loading, loadingText) {
    if (!button) return;

    if (loading) {
      if (!button.dataset.originalHtml) {
        button.dataset.originalHtml = button.innerHTML;
      }
      button.disabled = true;
      button.innerHTML = '';
      var spinner = document.createElement('span');
      spinner.className = 'btn-spinner';
      spinner.setAttribute('aria-hidden', 'true');
      button.appendChild(spinner);
      button.appendChild(document.createTextNode(loadingText || 'Working…'));
    } else {
      button.disabled = false;
      if (button.dataset.originalHtml) {
        button.innerHTML = button.dataset.originalHtml;
        delete button.dataset.originalHtml;
      }
    }
  }

  global.SSUI = {
    init: init,
    showToast: showToast,
    confirm: confirm,
    setButtonLoading: setButtonLoading
  };
})(window);
