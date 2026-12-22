/*
 * SafeStride configuration.
 *
 * IMPORTANT INTEGRATION NOTE:
 * API_CONTRACT.md was not present in this workspace, so the endpoint paths and
 * payload shapes in js/api.js follow a conventional REST contract and are kept
 * in one place. If the backend contract differs, update ENDPOINTS below and the
 * payload builders in js/api.js. No other file needs to change.
 */
(function (global) {
  'use strict';

  var API_BASE_URL = 'http://127.0.0.1:8000';

  function endpoint(path) {
    return API_BASE_URL + path;
  }

  global.SS_CONFIG = {
    APP_NAME: 'SafeStride',
    API_BASE_URL: API_BASE_URL,

    REQUEST_TIMEOUT_MS: 10000,
    HEALTH_TIMEOUT_MS: 3500,
    LOCATION_TIMEOUT_MS: 10000,
    SAFETY_POLL_MS: 30000,
    BACKEND_POLL_MS: 60000,
    BATTERY_POLL_MS: 60000,

    ENDPOINTS: {
      health: function () { return endpoint('/api/health'); },
      journeys: function () { return endpoint('/api/journeys'); },
      journey: function (id) { return endpoint('/api/journeys/' + encodeURIComponent(id)); },
      checkins: function (id) { return endpoint('/api/journeys/' + encodeURIComponent(id) + '/checkin'); },
      complete: function (id) { return endpoint('/api/journeys/' + encodeURIComponent(id) + '/complete'); },
      safety: function (id) { return endpoint('/api/journeys/' + encodeURIComponent(id) + '/safety'); },
      // History is the plain journeys list (GET /api/journeys). The backend has no
      // /history route and no student_name filter; see loadRemoteHistory() in app.js.
      history: function () { return endpoint('/api/journeys'); }
    },

    /*
     * Clearly labelled demo destination dataset.
     * These coordinates are sample data for development and demonstrations.
     */
    DEMO_DESTINATIONS: [
      { id: 'north-hostel', name: 'North Campus Hostel', lat: 12.9784, lng: 77.5992 },
      { id: 'central-library', name: 'Central Library', lat: 12.9741, lng: 77.5968 },
      { id: 'riverside-metro', name: 'Riverside Metro Station', lat: 12.9687, lng: 77.5895 },
      { id: 'tech-park-gate', name: 'Tech Park — Gate 2', lat: 12.9851, lng: 77.6074 },
      { id: 'city-hospital', name: 'City Hospital', lat: 12.9632, lng: 77.6011 },
      { id: 'lakeview-apartments', name: 'Lakeview Apartments', lat: 12.9598, lng: 77.5842 }
    ],

    DEMO_START: {
      lat: 12.9716,
      lng: 77.5946,
      label: 'Demo start — Central Campus Gate'
    },

    STORAGE_KEYS: {
      profile: 'safestride.profile',
      currentJourney: 'safestride.currentJourney',
      lastCompleted: 'safestride.lastCompleted',
      history: 'safestride.history',
      queue: 'safestride.pendingQueue',
      demoMode: 'safestride.demoMode'
    },

    MAX_HISTORY_ENTRIES: 30
  };
})(window);
