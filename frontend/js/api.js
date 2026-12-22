/*
 * Backend integration layer.
 *
 * All network communication lives here. The rest of the app uses the canonical
 * journey shape defined in app.js, so adapting to a different API contract only
 * requires changes to config.js and the payload/response mappers below.
 *
 * Endpoints (see API_CONTRACT.md):
 *   POST /api/journeys
 *   GET  /api/journeys/{id}
 *   POST /api/journeys/{id}/checkin
 *   POST /api/journeys/{id}/complete
 *   GET  /api/journeys            (history; no server-side student filter)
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

  // Field names are exactly those of the backend's JourneyCreate model (backend/models.py):
  // student_name, destination, trusted_contact_name, trusted_contact_phone, duration_minutes,
  // checkin_interval_minutes, start_latitude/longitude, destination_latitude/longitude.
  // Nothing else is sent. The phone is normalised to 10 digits (spaces and +91 removed);
  // if it cannot be normalised the raw value is sent so the backend reports the error.
  function buildCreatePayload(journey) {
    var phone = utils.normalizePhone(journey.trustedContact.phone);
    return {
      student_name: journey.studentName,
      destination: journey.destination.name,
      trusted_contact_name: journey.trustedContact.name,
      trusted_contact_phone: phone.ok ? phone.phone : journey.trustedContact.phone,
      duration_minutes: journey.expectedDurationMinutes,
      checkin_interval_minutes: journey.checkinIntervalMinutes,
      start_latitude: journey.startLocation ? journey.startLocation.lat : null,
      start_longitude: journey.startLocation ? journey.startLocation.lng : null,
      destination_latitude: journey.destination.lat,
      destination_longitude: journey.destination.lng
    };
  }

  // Body fields follow API_CONTRACT.md: latitude, longitude, battery_level, network_available.
  // Coordinates are sent as a pair or not at all (the backend rejects a lone latitude).
  // network_available is omitted when unknown: the backend treats a missing value as unknown.
  function buildCheckinPayload(checkin) {
    var payload = {
      latitude: checkin.location ? checkin.location.lat : null,
      longitude: checkin.location ? checkin.location.lng : null,
      battery_level: checkin.battery ? checkin.battery.level : null
    };
    if (typeof checkin.networkAvailable === 'boolean') {
      payload.network_available = checkin.networkAvailable;
    }
    return payload;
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
      // The backend's due time (next_checkin) is authoritative. If a response omits it, keep the
      // time we already had instead of restarting the countdown from "now", which would hide an
      // overdue check-in.
      nextCheckinAt: utils.firstDefined(
        source.next_checkin,
        source.next_checkin_at,
        source.next_check_in_at,
        source.next_checkin_due_at,
        fallback.nextCheckinAt
      ) || new Date(Date.now() + interval * 60000).toISOString(),
      lastCheckinAt: utils.firstDefined(source.last_checkin_at, source.last_check_in_at, fallback.lastCheckinAt, null),
      checkinCount: Number(utils.firstDefined(source.total_checkins, source.checkin_count, source.check_ins_count, 0)) || 0,
      // The journey's `status` ("active"/"completed") is lifecycle state, not a safety status,
      // so it is not used here. The safety status comes from GET .../safety (normalizeSafety).
      safetyStatus: String(utils.firstDefined(source.safety_status, fallback.safetyStatus, 'unknown')).toLowerCase(),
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
      // API_CONTRACT.md names first: next_checkin, checkin_number.
      nextCheckinAt: utils.firstDefined(
        source.next_checkin,
        source.next_checkin_at,
        source.next_check_in_at,
        source.next_checkin_due_at,
        source.next_checkin_due
      ),
      safetyStatus: utils.firstDefined(source.safety_status, source.status, null),
      checkinCount: utils.firstDefined(source.checkin_number, source.checkin_count, source.check_ins_count, null)
    };
  }

  function normalizeSafety(raw) {
    var source = unwrap(raw) || {};
    if (source.safety && typeof source.safety === 'object') {
      source = source.safety;
    }

    /*
     * Reads GET /api/journeys/{id}/safety exactly as the backend returns it:
     *   risk_level ("low"|"medium"|"high"), risk_score, safety_score, escalation_level (0-3),
     *   detected_anomalies [{type, severity, description, detected_at}], recommended_action,
     *   next_escalation_at, escalation (null, or an in-app record), assessment_source.
     * Nothing is invented: a missing field stays null / empty.
     */
    var level = utils.toNumber(source.escalation_level);
    var riskLevel = source.risk_level ? String(source.risk_level).toLowerCase() : null;
    var record = source.escalation && typeof source.escalation === 'object' ? source.escalation : null;

    var anomalies = (Array.isArray(source.detected_anomalies) ? source.detected_anomalies : []).map(function (item) {
      return {
        type: String(utils.firstDefined(item && item.type, 'unknown')),
        severity: String(utils.firstDefined(item && item.severity, 'low')).toLowerCase(),
        description: String(utils.firstDefined(item && item.description, '')),
        detectedAt: utils.firstDefined(item && item.detected_at, null)
      };
    });

    /*
     * UI status, derived only from the real fields above:
     *   escalation_level 3        -> 'escalated'     (trusted-contact step reached)
     *   escalation_level 1 or 2   -> 'check_in_due'  (reminder / asked to confirm)
     *   level 0 and risk "low"    -> 'safe'
     *   level 0 and risk medium/high -> 'attention'  (anomalies present, no escalation yet)
     *   anything else             -> 'unknown'
     */
    var status = 'unknown';
    if (level !== null) {
      if (level >= 3) status = 'escalated';
      else if (level >= 1) status = 'check_in_due';
      else if (riskLevel === 'low') status = 'safe';
      else if (riskLevel === 'medium' || riskLevel === 'high') status = 'attention';
    }

    // 'escalated' = trusted-contact step; 'recorded' = an in-app escalation record exists
    // (check-in overdue) but the trusted-contact step has not been reached.
    var recordLevel = record ? utils.toNumber(record.level) : null;
    var escalationStatus = 'none';
    if ((level !== null && level >= 3) || (recordLevel !== null && recordLevel >= 3)) {
      escalationStatus = 'escalated';
    } else if (record || (level !== null && level >= 2)) {
      escalationStatus = 'recorded';
    }

    return {
      status: status,
      escalationStatus: escalationStatus,
      escalationLevel: level,
      riskLevel: riskLevel,
      riskScore: utils.toNumber(source.risk_score),
      safetyScore: utils.toNumber(source.safety_score),
      anomalies: anomalies,
      recommendedAction: utils.firstDefined(source.recommended_action, null),
      nextEscalationAt: utils.firstDefined(source.next_escalation_at, null),
      assessmentSource: utils.firstDefined(source.assessment_source, null),
      // The in-app escalation record, if one exists. notificationSent is the backend's own
      // flag; today it is always false because no SMS/call/email provider is configured.
      escalation: record ? {
        level: recordLevel,
        message: utils.firstDefined(record.message, null),
        notificationSent: record.notification_sent === true,
        requiresUserConfirmation: record.requires_user_confirmation === true,
        recordedAt: utils.firstDefined(record.recorded_at, null)
      } : null,
      message: record ? utils.firstDefined(record.message, null) : null,
      // Kept for compatibility with demo.js / renderContact. The backend never reports a
      // notification, so this is always null for real journeys.
      trustedContactNotifiedAt: null,
      missedCheckins: null,
      lastCheckinAt: null,
      isAssessment: true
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
        // GET /api/journeys list items carry no check-in count. null means "unknown", which
        // must not be shown as 0 (the journey may well have had check-ins).
        checkinCount: utils.toNumber(utils.firstDefined(item.total_checkins, item.checkin_count, item.check_ins_count)),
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
      .then(function (response) {
        clearTimeout(timeout);
        // /api/health answers 503 when the service is up but its database is not.
        // That is not "connected", so only a 2xx counts.
        return response.ok;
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

    // GET /api/journeys returns { journeys: [...], total, limit, offset } for all journeys.
    // The backend does not support a student_name filter, so none is sent.
    getHistory: function () {
      return request(cfg.ENDPOINTS.history(), { method: 'GET' });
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
