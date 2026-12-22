/*
 * Demo mode provider.
 *
 * Every function here produces simulated local data. It is only used when the
 * user has explicitly enabled demo mode (or accepted the backend-unavailable
 * prompt). Demo journeys are tagged with source: 'demo' and labelled in the UI.
 */
(function (global) {
  'use strict';

  var utils = global.SSUtils;

  function createJourney(input) {
    var startedAt = input.startedAt;
    var expectedArrival = new Date(
      new Date(startedAt).getTime() + input.expectedDurationMinutes * 60000
    ).toISOString();
    var nextCheckinAt = new Date(
      Date.now() + input.checkinIntervalMinutes * 60000
    ).toISOString();

    return {
      id: 'demo-' + utils.uuid(),
      source: 'demo',
      studentName: input.studentName,
      destination: {
        name: input.destination.name,
        lat: input.destination.lat,
        lng: input.destination.lng
      },
      trustedContact: {
        name: input.trustedContact.name,
        phone: input.trustedContact.phone
      },
      expectedDurationMinutes: input.expectedDurationMinutes,
      checkinIntervalMinutes: input.checkinIntervalMinutes,
      startLocation: input.startLocation,
      startLocationSource: input.startLocationSource,
      startedAt: startedAt,
      expectedArrival: expectedArrival,
      nextCheckinAt: nextCheckinAt,
      lastCheckinAt: null,
      checkinCount: 0,
      safetyStatus: 'safe',
      status: 'active',
      completedAt: null
    };
  }

  function checkin(journey) {
    return {
      nextCheckinAt: new Date(
        Date.now() + journey.checkinIntervalMinutes * 60000
      ).toISOString(),
      safetyStatus: 'safe',
      checkinCount: (journey.checkinCount || 0) + 1
    };
  }

  function complete(journey) {
    return {
      status: 'completed',
      completedAt: journey.completedAt,
      checkinCount: journey.checkinCount || 0
    };
  }

  function safety(journey) {
    return {
      status: journey.safetyStatus || 'safe',
      escalationStatus: 'none',
      trustedContactNotifiedAt: null,
      missedCheckins: 0,
      lastCheckinAt: journey.lastCheckinAt || null,
      message: 'Simulated safety status in demo mode.'
    };
  }

  global.SSDemo = {
    createJourney: createJourney,
    checkin: checkin,
    complete: complete,
    safety: safety
  };
})(window);
