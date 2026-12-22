/* Small, dependency-free helpers. */
(function (global) {
  'use strict';

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

  function $all(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }

  function uuid() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return global.crypto.randomUUID();
    }
    return 'ss-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad(number) {
    return String(number).padStart(2, '0');
  }

  function formatTime(iso) {
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '—';
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function formatDateTime(iso) {
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '—';
    return date.toLocaleString([], {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function formatCountdown(milliseconds) {
    var totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
    var minutes = Math.floor(totalSeconds / 60);
    var seconds = totalSeconds % 60;
    return pad(minutes) + ':' + pad(seconds);
  }

  function formatDuration(minutes) {
    var value = Math.max(0, Math.round(Number(minutes) || 0));
    if (value < 60) return value + ' min';
    var hours = Math.floor(value / 60);
    var rest = value % 60;
    return rest ? hours + 'h ' + rest + 'm' : hours + 'h';
  }

  function elapsedMinutes(startIso, endIso) {
    var start = new Date(startIso).getTime();
    var end = endIso ? new Date(endIso).getTime() : Date.now();
    if (isNaN(start) || isNaN(end)) return 0;
    return Math.max(0, Math.round((end - start) / 60000));
  }

  function greetingForHour(hour) {
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }

  function initials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'S';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }

  function isValidPhone(value) {
    var cleaned = String(value || '').replace(/[\s()\-.]/g, '');
    return /^\+?[0-9]{7,15}$/.test(cleaned);
  }

  /*
   * Normalise a phone number for the backend, which requires exactly 10 digits.
   * Spaces, dashes, dots and brackets are removed, then one optional leading "+91".
   * Returns { ok: true, phone: '9876543210' } or { ok: false, message: '...' } with a
   * specific reason so the form can explain what to fix.
   */
  function normalizePhone(value) {
    var cleaned = String(value == null ? '' : value).replace(/[\s().\-]/g, '');
    if (!cleaned) {
      return { ok: false, message: 'Enter your trusted contact’s 10-digit phone number.' };
    }
    if (!/^\+?\d+$/.test(cleaned)) {
      return { ok: false, message: 'Use digits only. Spaces and a leading +91 are fine; letters and symbols are not.' };
    }
    var digits = cleaned;
    if (cleaned.charAt(0) === '+') {
      if (cleaned.slice(0, 3) !== '+91') {
        return { ok: false, message: 'Only +91 numbers are supported. Enter the 10-digit number, with or without +91.' };
      }
      digits = cleaned.slice(3);
    }
    if (digits.length !== 10) {
      return {
        ok: false,
        message: 'Phone number must be exactly 10 digits (you entered ' + digits.length + '). A +91 prefix is optional.'
      };
    }
    return { ok: true, phone: digits };
  }

  function telHref(phone) {
    return 'tel:' + String(phone || '').replace(/[^0-9+]/g, '');
  }

  function smsHref(phone, body) {
    var number = String(phone || '').replace(/[^0-9+]/g, '');
    return 'sms:' + number + '?body=' + encodeURIComponent(body || '');
  }

  function toNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    var number = Number(value);
    return isFinite(number) ? number : null;
  }

  function firstDefined() {
    for (var i = 0; i < arguments.length; i += 1) {
      if (arguments[i] !== undefined && arguments[i] !== null && arguments[i] !== '') {
        return arguments[i];
      }
    }
    return null;
  }

  function errorMessage(error) {
    if (!error) return 'Something went wrong.';
    if (typeof error === 'string') return error;
    if (error.data && error.data.detail) {
      var detail = error.data.detail;
      if (Array.isArray(detail)) {
        return detail.map(function (item) {
          return item.msg || JSON.stringify(item);
        }).join(' ');
      }
      return String(detail);
    }
    return error.message || 'Something went wrong.';
  }

  global.SSUtils = {
    $: $,
    $all: $all,
    uuid: uuid,
    escapeHtml: escapeHtml,
    formatTime: formatTime,
    formatDateTime: formatDateTime,
    formatCountdown: formatCountdown,
    formatDuration: formatDuration,
    elapsedMinutes: elapsedMinutes,
    greetingForHour: greetingForHour,
    initials: initials,
    isValidPhone: isValidPhone,
    normalizePhone: normalizePhone,
    telHref: telHref,
    smsHref: smsHref,
    toNumber: toNumber,
    firstDefined: firstDefined,
    errorMessage: errorMessage
  };
})(window);
