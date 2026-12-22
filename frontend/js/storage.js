/* LocalStorage persistence: profile, active journey, history and offline queue. */
(function (global) {
  'use strict';

  var cfg = global.SS_CONFIG;
  var utils = global.SSUtils;

  function read(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      if (raw === null) return fallback;
      return JSON.parse(raw);
    } catch (error) {
      console.warn('SafeStride storage read failed for', key, error);
      return fallback;
    }
  }

  function write(key, value) {
    try {
      global.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      console.error('SafeStride storage write failed for', key, error);
      global.dispatchEvent(new CustomEvent('safestride:storage-error', {
        detail: { key: key, error: error }
      }));
      return false;
    }
  }

  function remove(key) {
    try {
      global.localStorage.removeItem(key);
    } catch (error) {
      console.warn('SafeStride storage remove failed for', key, error);
    }
  }

  function loadProfile() {
    return read(cfg.STORAGE_KEYS.profile, {
      studentName: '',
      contactName: '',
      contactPhone: ''
    });
  }

  function saveProfile(profile) {
    write(cfg.STORAGE_KEYS.profile, profile);
  }

  function loadCurrentJourney() {
    return read(cfg.STORAGE_KEYS.currentJourney, null);
  }

  function saveCurrentJourney(journey) {
    if (!journey) {
      remove(cfg.STORAGE_KEYS.currentJourney);
      return;
    }
    write(cfg.STORAGE_KEYS.currentJourney, journey);
  }

  function loadLastCompleted() {
    return read(cfg.STORAGE_KEYS.lastCompleted, null);
  }

  function saveLastCompleted(journey) {
    write(cfg.STORAGE_KEYS.lastCompleted, journey);
  }

  function loadHistory() {
    var history = read(cfg.STORAGE_KEYS.history, []);
    return Array.isArray(history) ? history : [];
  }

  function addHistoryEntry(entry) {
    var history = loadHistory();
    var filtered = history.filter(function (item) {
      return item.id !== entry.id;
    });
    filtered.unshift(entry);
    if (filtered.length > cfg.MAX_HISTORY_ENTRIES) {
      filtered = filtered.slice(0, cfg.MAX_HISTORY_ENTRIES);
    }
    write(cfg.STORAGE_KEYS.history, filtered);
    return filtered;
  }

  function loadQueue() {
    var queue = read(cfg.STORAGE_KEYS.queue, []);
    return Array.isArray(queue) ? queue : [];
  }

  function saveQueue(queue) {
    write(cfg.STORAGE_KEYS.queue, queue);
    global.dispatchEvent(new CustomEvent('safestride:queue-changed', {
      detail: { count: queue.length }
    }));
  }

  function enqueue(action) {
    var queue = loadQueue();
    var item = {
      id: utils.uuid(),
      type: action.type,
      journeyId: action.journeyId,
      payload: action.payload,
      createdAt: new Date().toISOString(),
      attempts: 0,
      lastError: null
    };
    queue.push(item);
    saveQueue(queue);
    return item;
  }

  function removeQueueItem(id) {
    var queue = loadQueue().filter(function (item) { return item.id !== id; });
    saveQueue(queue);
    return queue;
  }

  function updateQueueItem(id, changes) {
    var queue = loadQueue().map(function (item) {
      if (item.id !== id) return item;
      return Object.assign({}, item, changes);
    });
    saveQueue(queue);
    return queue;
  }

  function isDemoMode() {
    return read(cfg.STORAGE_KEYS.demoMode, false) === true;
  }

  function setDemoMode(enabled) {
    write(cfg.STORAGE_KEYS.demoMode, enabled === true);
  }

  global.SSStorage = {
    read: read,
    write: write,
    remove: remove,
    loadProfile: loadProfile,
    saveProfile: saveProfile,
    loadCurrentJourney: loadCurrentJourney,
    saveCurrentJourney: saveCurrentJourney,
    loadLastCompleted: loadLastCompleted,
    saveLastCompleted: saveLastCompleted,
    loadHistory: loadHistory,
    addHistoryEntry: addHistoryEntry,
    loadQueue: loadQueue,
    saveQueue: saveQueue,
    enqueue: enqueue,
    removeQueueItem: removeQueueItem,
    updateQueueItem: updateQueueItem,
    isDemoMode: isDemoMode,
    setDemoMode: setDemoMode
  };
})(window);
