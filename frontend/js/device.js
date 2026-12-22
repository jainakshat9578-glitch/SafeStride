/* Device capabilities: geolocation (on demand only), battery and connectivity. */
(function (global) {
  'use strict';

  var cfg = global.SS_CONFIG;

  function isOnline() {
    return global.navigator.onLine !== false;
  }

  function getLocation(options) {
    var settings = Object.assign({
      timeout: cfg.LOCATION_TIMEOUT_MS,
      enableHighAccuracy: false,
      maximumAge: 60000
    }, options || {});

    return new Promise(function (resolve) {
      if (!('geolocation' in global.navigator)) {
        resolve({ ok: false, reason: 'unsupported', message: 'Geolocation is not supported by this browser.' });
        return;
      }

      global.navigator.geolocation.getCurrentPosition(
        function (position) {
          resolve({
            ok: true,
            coords: {
              lat: position.coords.latitude,
              lng: position.coords.longitude,
              accuracy: position.coords.accuracy
            }
          });
        },
        function (error) {
          var reason = 'unavailable';
          var message = 'Your location could not be determined.';
          if (error.code === error.PERMISSION_DENIED) {
            reason = 'denied';
            message = 'Location permission was denied.';
          } else if (error.code === error.TIMEOUT) {
            reason = 'timeout';
            message = 'Location request timed out.';
          }
          resolve({ ok: false, reason: reason, message: message });
        },
        settings
      );
    });
  }

  var batteryManagerPromise = null;

  function getBatteryManager() {
    if (batteryManagerPromise) return batteryManagerPromise;

    if (!global.navigator.getBattery) {
      batteryManagerPromise = Promise.resolve(null);
      return batteryManagerPromise;
    }

    batteryManagerPromise = global.navigator.getBattery()
      .then(function (manager) { return manager; })
      .catch(function () { return null; });

    return batteryManagerPromise;
  }

  function readBattery() {
    return getBatteryManager().then(function (manager) {
      if (!manager) return null;
      return {
        level: Math.round(manager.level * 100),
        charging: manager.charging === true
      };
    });
  }

  function onBatteryChange(callback) {
    getBatteryManager().then(function (manager) {
      if (!manager) return;
      var notify = function () {
        callback({
          level: Math.round(manager.level * 100),
          charging: manager.charging === true
        });
      };
      manager.addEventListener('levelchange', notify);
      manager.addEventListener('chargingchange', notify);
      notify();
    });
  }

  function connectionLabel() {
    var connection = global.navigator.connection || global.navigator.mozConnection || global.navigator.webkitConnection;
    if (!connection) return null;
    return connection.effectiveType || connection.type || null;
  }

  global.SSDevice = {
    isOnline: isOnline,
    getLocation: getLocation,
    readBattery: readBattery,
    onBatteryChange: onBatteryChange,
    connectionLabel: connectionLabel
  };
})(window);
