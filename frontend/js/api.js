/*
 * Backend integration layer.
 *
 * All network communication lives here. The rest of the app uses the canonical
 * journey shape defined in app.js, so adapting to a different API contract only
 * requires changes to config.js and the payload/response mappers below.
 *
 * Assumed contract (API_CONTRACT.md was not available in this workspace):
 *   POST /api/journeys
 *   GET  /api/journeys/{id}
 *   POST /api/journeys/{id}/checkins
 *   POST /api/journeys/{id}/complete
 *   GET  /api/journeys/history?student_name=...
 *   GET  /api/journeys/{id}/safety
 */
(function (global) {
  'use strict';

  var cfg = global.SS_CONFIG;
  var utils = global.SSUtils;

  function ApiError(message, options) {
    var settings = options || {};
    this.name = 'ApiError';
    this.message = message;
    this.code = settings.code || 'UNKNOWN';
    this.status = settings.status || null;
    this.data = settings.data || null;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, ApiError);
    }
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;

  function isRetryable(error) {
    return error && (error.code === 'NETWORK_ERROR' || error.code === 'TIMEOUT');
  }

  function request(url, options) {
    var settings = options || {};
    var controller = new AbortController();
    var timeout = setTimeout(function () {
      controller.abort();
    }, settings.timeout || cfg.REQUEST_TIMEOUT_MS);

    var fetchOptions = {
      method: settings.method || 'GET',
      headers: {
        Accept: 'application/json'
      },
      signal: controller.signal
    };

    if (settings.body !== undefined) {
      fetchOptions.headers['Content-Type'] = 'application/json';
      fetchOptions.body = JSON.stringify(settings.body);
    }

    return fetch(url, fetchOptions)
      .catch(function (error) {
        if (error && error.name === 'AbortError') {
          throw new ApiError('The backend took too long to respond. Your action has not been lost.', {
            code: 'TIMEOUT'
          });
        }
        throw new ApiError(
          'Cannot reach the SafeStride backend at ' + cfg.API_BASE_URL + '. Check that it is running.',
          { code: 'NETWORK_ERROR' }
        );
      })
      .then(function (response) {
        return response.text().then(function (text) {
          var data = null;
          if (text) {
            try {
              data = JSON.parse(text);
            } catch (parseError) {
              data = { raw: text };
            }
          }

          if (!response.ok) {
            var message = 'Request failed with status ' + response.status + '.';
            if (data && data.message) message = String(data.message);
            if (data && data.detail && typeof data.detail === 'string') message = data.detail;
            throw new ApiError(message, {
              code: 'HTTP_ERROR',
              status: response.status,
              data: data
            });
          }

          return data;
        });
      })
      .then(
        function (value) {
          clearTimeout(timeout);
          return value;
        },
        function (error) {
          clearTimeout(timeout);
          throw error;
        }
      );
  }

  function unwrap(payload) {
    if (payload && typeof payload === 'object' && payload.data !== undefined) {
      return payload.data;
    }
    return payload;
  }

  function buildCreatePayload(journey) {
    return {
      student_name: journey.studentName,
      destination_name: journey.destination.name,
      destination_lat: journey.destination.lat,
      destination_lng: journey.destination.lng,
      trusted_contact_name: journey.trustedContact.name,
      trusted_contact_phone: journey.trustedContact.phone,
      expected_duration_minutes: journey.expectedDurationMinutes,
      checkin_interval_minutes: journey.checkinIntervalMinutes,
      start_lat: journey.startLocation ? journey.startLocation.lat : null,
      start_lng: journey.startLocation ? journey.startLocation.lng : null,
      start_location_source: journey.startLocationSource,
      started_at: journey.startedAt
    };
  }

  function buildCheckinPayload(checkin) {
    return {
      status: 'safe',
      checked_in_at: checkin.checkedInAt,
      lat: checkin.location ? checkin.location.lat : null,
      lng: checkin.location ? checkin.location.lng : null,
      location_accuracy: checkin.location ? checkin.location.accuracy : null,
      battery_level: checkin.battery ? checkin.battery.level : null,
      battery_charging: checkin.battery ? checkin.battery.charging : null
    };
  }

  function buildCompletionPayload(journey) {
    return {
      status: 'completed',
      completed_at: journey.completedAt,
      checkin_count: journey.checkinCount || 0
    };
  }

  function normalizeJourney(raw, submitted) {
    var source = unwrap(raw) || {};
    if (source.journey && typeof source.journey === 'object') {
      source = source.journey;
    }

    var fallback = submitted || {};
    var destination = source.destination;
    var destinationName = utils.firstDefined(
      typeof destination === 'string' ? destination : null,
      destination && destination.name,
      source.destination_name,
      fallback.destination && fallback.destination.name
    );
    var destinationLat = utils.toNumber(utils.firstDefined(
      destination && destination.lat,
      destination && destination.latitude,
      source.destination_lat,
      fallback.destination && fallback.destination.lat
    ));
    var destinationLng = utils.toNumber(utils.firstDefined(
      destination && destination.lng,
      destination && destination.longitude,
      source.destination_lng,
      fallback.destination && fallback.destination.lng
    ));

    var trusted = source.trusted_contact || {};
    var start = source.start_location || {};

    var startedAt = utils.firstDefined(
      source.started_at,
      source.start_time,
      source.created_at,
      fallback.startedAt,
      new Date().toISOString()
    );
    var duration = Number(utils.firstDefined(
      source.expected_duration_minutes,
      source.expected_duration,
      fallback.expectedDurationMinutes,
      30
    ));
    var interval = Number(utils.firstDefined(
      source.checkin_interval_minutes,
      source.check_in_interval_minutes,
      fallback.checkinIntervalMinutes,
      10
    ));

    return {
      id: String(utils.firstDefined(source.id, source.journey_id, fallback.id)),
      source: 'backend',
      studentName: utils.firstDefined(source.student_name, fallback.studentName, ''),
      destination: {
        name: destinationName || 'Destination',
        lat: destinationLat,
        lng: destinationLng
      },
      trustedContact: {
        name: utils.firstDefined(source.trusted_contact_name, trusted.name, fallback.trustedContact && fallback.trustedContact.name, ''),
        phone: utils.firstDefined(source.trusted_contact_phone, trusted.phone, fallback.trustedContact && fallback.trustedContact.phone, '')
      },
      expectedDurationMinutes: duration,
      checkinIntervalMinutes: interval,
      startLocation: fallback.startLocation || (utils.toNumber(utils.firstDefined(start.lat, start.latitude, source.start_lat)) !== null ? {
        lat: utils.toNumber(utils.firstDefined(start.lat, start.latitude, source.start_lat)),
        lng: utils.toNumber(utils.firstDefined(start.lng, start.longitude, source.start_lng))
      } : null),
      startLocationSource: utils.firstDefined(source.start_location_source, fallback.startLocationSource, 'unknown'),
      startedAt: startedAt,
      expectedArrival: utils.firstDefined(source.expected_arrival, source.expected_arrival_time) ||
        new Date(new Date(startedAt).getTime() + duration * 60000).toISOString(),
      nextCheckinAt: utils.firstDefined(
        source.next_checkin_at,
        source.next_check_in_at,
        source.next_checkin_due_at
      ) || new Date(Date.now() + interval * 60000).toISOString(),
      lastCheckinAt: utils.firstDefined(source.last_checkin_at, source.last_check_in_at, null),
      checkinCount: Number(utils.firstDefined(source.checkin_count, source.check_ins_count, 0)) || 0,
      safetyStatus: String(utils.firstDefined(source.safety_status, source.status, 'unknown')).toLowerCase(),
      status: 'active',
      completedAt: null
    };
  }

  function normalizeCheckin(raw) {
    var source = unwrap(raw) || {};
    if (source.checkin && typeof source.checkin === 'object') {
      source = source.checkin;
    }
    return {
      nextCheckinAt: utils.firstDefined(
        source.next_checkin_at,
        source.next_check_in_at,
        source.next_checkin_due_at,
        source.next_checkin_due
      ),
      safetyStatus: utils.firstDefined(source.safety_status, source.status, null),
      checkinCount: utils.firstDefined(source.checkin_count, source.check_ins_count, null)
    };
  }

  function normalizeSafety(raw) {
    var source = unwrap(raw) || {};
    if (source.safety && typeof source.safety === 'object') {
      source = source.safety;
    }

    var escalated = source.escalated === true || source.escalation_triggered === true;
    var escalationStatus = String(utils.firstDefined(
      source.escalation_status,
      escalated ? 'escalated' : null,
      'none'
    )).toLowerCase();

    return {
      status: String(utils.firstDefined(source.safety_status, source.status, 'unknown')).toLowerCase(),
      escalationStatus: escalationStatus,
      trustedContactNotifiedAt: utils.firstDefined(
        source.trusted_contact_notified_at,
        source.contact_notified_at,
        source.escalated_at
      ),
      missedCheckins: utils.firstDefined(source.missed_checkins, source.missed_check_ins, null),
      lastCheckinAt: utils.firstDefined(source.last_checkin_at, source.last_check_in_at, null),
      message: utils.firstDefined(source.message, source.detail, null)
    };
  }

  function normalizeHistory(raw) {
    var data = unwrap(raw);
    if (!Array.isArray(data)) {
      data = (data && (data.journeys || data.items || data.results)) || [];
    }
    if (!Array.isArray(data)) return [];

    return data.map(function (item) {
      var destination = item.destination;
      return {
        id: String(utils.firstDefined(item.id, item.journey_id, utils.uuid())),
        source: 'backend',
        destinationName: utils.firstDefined(
          typeof destination === 'string' ? destination : null,
          destination && destination.name,
          item.destination_name,
          'Destination'
        ),
        studentName: utils.firstDefined(item.student_name, ''),
        startedAt: utils.firstDefined(item.started_at, item.start_time, item.created_at, null),
        completedAt: utils.firstDefined(item.completed_at, item.end_time, null),
        status: String(utils.firstDefined(item.status, 'completed')).toLowerCase(),
        safetyStatus: String(utils.firstDefined(item.safety_status, 'unknown')).toLowerCase(),
        checkinCount: Number(utils.firstDefined(item.checkin_count, item.check_ins_count, 0)) || 0,
        expectedDurationMinutes: Number(utils.firstDefined(item.expected_duration_minutes, 0)) || 0
      };
    });
  }

  function ping() {
    var controller = new AbortController();
    var timeout = setTimeout(function () { controller.abort(); }, cfg.HEALTH_TIMEOUT_MS);

    return fetch(cfg.ENDPOINTS.health(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal
    })
      .then(function () {
        clearTimeout(timeout);
        return true;
      })
      .catch(function () {
        clearTimeout(timeout);
        return false;
      });
  }

  global.SSApi = {
    ApiError: ApiError,
    isRetryable: isRetryable,

    createJourney: function (journey) {
      return request(cfg.ENDPOINTS.journeys(), {
        method: 'POST',
        body: buildCreatePayload(journey)
      });
    },

    getJourney: function (id) {
      return request(cfg.ENDPOINTS.journey(id), { method: 'GET' });
    },

    submitCheckin: function (journeyId, checkin) {
      return request(cfg.ENDPOINTS.checkins(journeyId), {
        method: 'POST',
        body: buildCheckinPayload(checkin)
      });
    },

    completeJourney: function (journey) {
      return request(cfg.ENDPOINTS.complete(journey.id), {
        method: 'POST',
        body: buildCompletionPayload(journey)
      });
    },

    getHistory: function (studentName) {
      var url = cfg.ENDPOINTS.history();
      if (studentName) {
        url += '?student_name=' + encodeURIComponent(studentName);
      }
      return request(url, { method: 'GET' });
    },

    getSafety: function (journeyId) {
      return request(cfg.ENDPOINTS.safety(journeyId), { method: 'GET' });
    },

    normalizeJourney: normalizeJourney,
    normalizeCheckin: normalizeCheckin,
    normalizeSafety: normalizeSafety,
    normalizeHistory: normalizeHistory,
    ping: ping
  };
})(window);
