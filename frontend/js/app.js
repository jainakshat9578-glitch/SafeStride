/* SafeStride application controller. */
(function (global) {
  'use strict';

  var cfg = global.SS_CONFIG;
  var utils = global.SSUtils;
  var store = global.SSStorage;
  var device = global.SSDevice;
  var api = global.SSApi;
  var demo = global.SSDemo;
  var ui = global.SSUI;

  var state = {
    view: 'dashboard',
    journey: null,
    lastCompleted: null,
    history: [],
    remoteHistory: [],
    profile: { studentName: '', contactName: '', contactPhone: '' },
    demoMode: false,
    backendReachable: null,
    safety: null,
    battery: null,
    online: true,
    queue: [],
    syncing: false,
    replaceConfirmed: false,
    location: { status: 'idle', coords: null, accuracy: null },
    map: null,
    mapJourneyId: null,
    tickCount: 0
  };

  var VIEW_TITLES = {
    dashboard: 'Dashboard',
    start: 'Start journey',
    active: 'Active journey',
    complete: 'Journey complete',
    history: 'Journey history'
  };

  function init() {
    ui.init();

    state.journey = store.loadCurrentJourney();
    state.lastCompleted = store.loadLastCompleted();
    state.history = store.loadHistory();
    state.profile = Object.assign({ studentName: '', contactName: '', contactPhone: '' }, store.loadProfile());
    state.demoMode = store.isDemoMode();
    state.queue = store.loadQueue();
    state.online = device.isOnline();

    populateDestinations();
    restoreProfileToForm();
    bindEvents();

    renderChrome();
    renderDashboard();
    renderActiveJourney();
    renderHistory();
    renderQueueUI();
    updateCountdown();
    navigate('dashboard');

    refreshBattery();
    device.onBatteryChange(function (battery) {
      state.battery = battery;
      renderBattery();
    });

    refreshBackendStatus();
    loadRemoteHistory(false);

    if (state.journey && state.journey.status === 'active') {
      refreshJourneyDetails();
      refreshSafety();
    }

    global.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        updateCountdown();
        renderActiveJourney();
      }
    });
  }

  function bindEvents() {
    document.addEventListener('click', function (event) {
      var routeTrigger = event.target.closest('[data-route]');
      if (routeTrigger) {
        event.preventDefault();
        navigate(routeTrigger.getAttribute('data-route'));
      }
    });

    utils.$('#hero-start-btn').addEventListener('click', function () { navigate('start'); });
    utils.$('#hero-active-btn').addEventListener('click', function () { navigate('active'); });
    utils.$('#active-empty-start-btn').addEventListener('click', function () { navigate('start'); });
    utils.$('#form-cancel-btn').addEventListener('click', function () { navigate('dashboard'); });
    utils.$('#journey-form').addEventListener('submit', handleJourneySubmit);
    utils.$('#detect-location-btn').addEventListener('click', function () {
      requestStartLocation(false);
    });
    utils.$('#checkin-btn').addEventListener('click', handleCheckin);
    utils.$('#complete-journey-btn').addEventListener('click', handleCompleteJourney);
    utils.$('#completion-dashboard-btn').addEventListener('click', function () { navigate('dashboard'); });
    utils.$('#history-refresh-btn').addEventListener('click', function () {
      var button = utils.$('#history-refresh-btn');
      ui.setButtonLoading(button, true, 'Refreshing…');
      loadRemoteHistory(true).then(function () {
        ui.setButtonLoading(button, false);
      });
    });

    utils.$('#sync-now-btn').addEventListener('click', syncQueue);
    utils.$('#sync-banner-btn').addEventListener('click', syncQueue);
    utils.$('#mode-toggle-btn').addEventListener('click', function () {
      toggleDemoMode(!state.demoMode);
    });
    utils.$('#demo-banner-exit').addEventListener('click', function () {
      toggleDemoMode(false);
    });

    global.addEventListener('online', function () {
      state.online = true;
      renderChrome();
      renderDashboard();
      renderActiveJourney();
      ui.showToast('Connection restored. SafeStride will sync pending actions.', 'success');
      refreshBackendStatus();
      syncQueue();
      loadRemoteHistory(false);
    });

    global.addEventListener('offline', function () {
      state.online = false;
      renderChrome();
      renderDashboard();
      renderActiveJourney();
      ui.showToast('You are offline. New check-ins will be stored on this device.', 'info');
    });

    global.addEventListener('safestride:queue-changed', function () {
      state.queue = store.loadQueue();
      renderQueueUI();
      renderDashboard();
    });

    global.addEventListener('safestride:storage-error', function () {
      ui.showToast('Browser storage is unavailable. Pending actions may not survive a reload.', 'error');
    });
  }

  /* ------------------------------ Navigation ------------------------------ */

  function navigate(view) {
    if (!VIEW_TITLES[view]) view = 'dashboard';
    state.view = view;

    Object.keys(VIEW_TITLES).forEach(function (name) {
      var section = utils.$('#view-' + name);
      if (section) section.hidden = name !== view;
    });

    utils.$all('.nav-item').forEach(function (item) {
      item.classList.toggle('active', item.getAttribute('data-route') === view);
    });

    utils.$('#page-title').textContent = VIEW_TITLES[view];

    if (view === 'dashboard') renderDashboard();
    if (view === 'active') {
      renderActiveJourney();
      global.setTimeout(function () {
        if (state.view === 'active') renderMapIfNeeded();
      }, 60);
    }
    if (view === 'history') renderHistory();
    if (view === 'complete') renderCompletion();

    global.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ------------------------------- Rendering ------------------------------ */

  function renderChrome() {
    var netPill = utils.$('#net-pill');
    netPill.classList.toggle('online', state.online);
    netPill.classList.toggle('offline', !state.online);
    utils.$('#net-pill-text').textContent = state.online ? 'Online' : 'Offline';
    utils.$('#offline-banner').hidden = state.online;
    utils.$('#demo-banner').hidden = !state.demoMode;
    utils.$('#demo-pill').hidden = !state.demoMode;

    var backendText = 'Backend: checking…';
    if (state.backendReachable === true) backendText = 'Backend: connected';
    if (state.backendReachable === false) backendText = 'Backend: unreachable';
    utils.$('#backend-pill-text').textContent = backendText;
    utils.$('#backend-pill').classList.toggle('online', state.backendReachable === true);
    utils.$('#backend-pill').classList.toggle('offline', state.backendReachable === false);

    utils.$('#mode-toggle-btn').textContent = state.demoMode ? 'Exit demo mode' : 'Switch to demo mode';
    utils.$('#sidebar-mode-label').textContent = state.demoMode
      ? 'Demo mode — simulated data'
      : 'Live backend data';
  }

  function renderDashboard() {
    var name = state.profile.studentName.trim();
    var greeting = utils.greetingForHour(new Date().getHours());
    utils.$('#welcome-heading').textContent = greeting + (name ? ', ' + name.split(/\s+/)[0] : '') + '.';

    var journey = activeJourney();
    var journeyBadge = utils.$('#dashboard-journey-badge');
    var journeyTitle = utils.$('#dashboard-journey-title');
    var journeyMeta = utils.$('#dashboard-journey-meta');
    var activeButton = utils.$('#hero-active-btn');
    var startButton = utils.$('#hero-start-btn');

    if (journey) {
      journeyBadge.className = 'badge badge-safe';
      journeyBadge.innerHTML = '<span class="status-dot pulse"></span> Journey active';
      journeyTitle.textContent = journey.destination.name;
      journeyMeta.textContent = 'Started ' + utils.formatTime(journey.startedAt) +
        ' · arrival expected ' + utils.formatTime(journey.expectedArrival);
      activeButton.hidden = false;
      startButton.textContent = 'Start another journey';
    } else {
      journeyBadge.className = 'badge badge-neutral';
      journeyBadge.textContent = 'No active journey';
      journeyTitle.textContent = 'Ready when you are';
      journeyMeta.textContent = 'No journey in progress.';
      activeButton.hidden = true;
      startButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg> Start journey';
    }

    renderSafetySummary();
    renderNetworkSummary();
    renderBattery();
    renderPreviousJourney();
    renderQueueUI();
    updateCountdown();
  }

  function renderSafetySummary() {
    var orb = utils.$('#dashboard-safety-orb');
    var title = utils.$('#dashboard-safety-title');
    var meta = utils.$('#dashboard-safety-meta');
    var journey = activeJourney();
    var status = 'idle';

    orb.className = 'safety-orb';

    if (journey) {
      status = currentSafetyStatus();
      if (status === 'safe') {
        orb.classList.add('safe');
        title.textContent = 'You are safe';
        meta.textContent = journey.source === 'demo'
          ? 'Simulated safety status in demo mode.'
          : 'Based on your latest check-in and backend safety status.';
      } else if (status === 'escalated' || status === 'emergency') {
        orb.classList.add('danger');
        title.textContent = 'Escalation active';
        // SafeStride sends no SMS, call or email. Say exactly what exists.
        meta.textContent = 'An escalation record has been created. No external notification has been sent. Open the active journey for details.';
      } else if (status === 'attention') {
        orb.classList.add('warn');
        title.textContent = 'Needs attention';
        meta.textContent = (state.safety && state.safety.recommendedAction) ||
          'Open the active journey to review the safety assessment.';
      } else if (status === 'check_in_due' || status === 'due') {
        orb.classList.add('warn');
        title.textContent = 'Check-in due';
        meta.textContent = 'Confirm you are safe to keep your journey on track.';
      } else {
        title.textContent = 'Journey in progress';
        meta.textContent = journey.source === 'backend' && !state.online
          ? 'Offline. Safety status will refresh when you reconnect.'
          : 'Waiting for the next safety update.';
      }
    } else {
      title.textContent = 'All quiet';
      meta.textContent = 'Safety status appears during an active journey.';
    }
  }

  function renderNetworkSummary() {
    var value = utils.$('#dashboard-network-value');
    var meta = utils.$('#dashboard-network-meta');
    var connection = device.connectionLabel();

    value.textContent = state.online ? 'Online' : 'Offline';
    if (!state.online) {
      meta.textContent = 'Check-ins are stored locally until you reconnect.';
    } else if (state.demoMode) {
      meta.textContent = 'Demo mode is active. Actions are simulated locally.';
    } else {
      meta.textContent = 'Check-ins will be sent immediately.' + (connection ? ' Connection: ' + connection + '.' : '');
    }
  }

  function renderBattery() {
    var value = utils.$('#dashboard-battery-value');
    var meta = utils.$('#dashboard-battery-meta');
    var activeValue = utils.$('#active-battery');

    if (!state.battery) {
      value.textContent = '—';
      meta.textContent = 'Battery API not available in this browser.';
      if (activeValue) activeValue.textContent = 'Not available';
      return;
    }

    value.textContent = state.battery.level + '%';
    meta.textContent = state.battery.charging ? 'Charging now.' : 'Battery level from this device.';
    if (activeValue) {
      activeValue.textContent = state.battery.level + '%' + (state.battery.charging ? ' · charging' : '');
    }
  }

  function refreshBattery() {
    device.readBattery().then(function (battery) {
      state.battery = battery;
      renderBattery();
    });
  }

  function renderPreviousJourney() {
    var container = utils.$('#previous-journey-content');
    var entries = combinedHistory();
    var last = entries[0] || state.lastCompleted;

    if (!last) {
      container.innerHTML = '<div class="empty-state" style="padding:22px 12px">' +
        '<p>No journeys yet. Your completed trips will appear here.</p></div>';
      return;
    }

    var destination = last.destinationName || (last.destination && last.destination.name) || 'Destination';
    var startedAt = last.startedAt;
    var completedAt = last.completedAt;
    var duration = last.durationMinutes !== undefined
      ? last.durationMinutes
      : utils.elapsedMinutes(startedAt, completedAt);
    var checkins = last.checkinCount === null ? null : (last.checkinCount || 0);

    container.innerHTML = '<div class="journey-row">' +
      '<div class="journey-row-main">' +
        '<div class="journey-row-title">' + utils.escapeHtml(destination) + '</div>' +
        '<div class="journey-row-meta">' +
          utils.escapeHtml(utils.formatDateTime(startedAt)) + ' · ' +
          utils.escapeHtml(utils.formatDuration(duration)) + ' · ' +
          (checkins === null ? 'check-ins not recorded' : checkins + ' check-in' + (checkins === 1 ? '' : 's')) +
        '</div>' +
      '</div>' +
      sourceBadge(last.source) +
    '</div>';
  }

  function sourceBadge(source) {
    if (source === 'demo') return '<span class="badge badge-demo">Demo data</span>';
    if (source === 'local') return '<span class="badge badge-neutral">Local</span>';
    return '<span class="badge badge-info">Backend</span>';
  }

  function statusBadge(status) {
    if (status === 'completed') return '<span class="badge badge-safe">Completed</span>';
    if (status === 'escalated') return '<span class="badge badge-danger">Escalated</span>';
    if (status === 'active') return '<span class="badge badge-info">Active</span>';
    return '<span class="badge badge-neutral">' + utils.escapeHtml(status || 'Recorded') + '</span>';
  }

  function renderActiveJourney() {
    var journey = activeJourney();
    var empty = utils.$('#active-empty');
    var content = utils.$('#active-content');

    empty.hidden = Boolean(journey);
    content.hidden = !journey;
    if (!journey) return;

    utils.$('#active-destination').textContent = journey.destination.name;
    utils.$('#active-started-meta').textContent = 'Started ' + utils.formatTime(journey.startedAt) +
      ' · ' + startSourceLabel(journey.startLocationSource) +
      (journey.source === 'demo' ? ' · simulated in demo mode' : '');

    utils.$('#active-start-time').textContent = utils.formatDateTime(journey.startedAt);
    utils.$('#active-arrival-time').textContent = utils.formatTime(journey.expectedArrival);
    utils.$('#active-checkins').textContent = String(journey.checkinCount || 0);
    utils.$('#active-network').textContent = state.online
      ? 'Online' + (device.connectionLabel() ? ' · ' + device.connectionLabel() : '')
      : 'Offline — check-ins queued';

    var safety = currentSafetyStatus();
    utils.$('#active-safety').textContent = safetyLabel(safety);

    renderContact(journey);
    renderSafetyAssessment(journey);
    renderBattery();
    updateCountdown();
  }

  var ANOMALY_LABELS = {
    missed_checkin: 'Missed check-in',
    route_deviation: 'Route deviation',
    battery_low: 'Low battery',
    network_unavailable: 'Network unavailable',
    time_deviation: 'Running late'
  };

  /*
   * Shows the backend's latest safety assessment: risk level, each detected anomaly and the
   * recommended action. Everything shown comes from the GET .../safety response. The card is
   * hidden for demo journeys and until the first real assessment arrives, so nothing is invented.
   */
  function renderSafetyAssessment(journey) {
    var card = utils.$('#assessment-card');
    var safety = state.safety;

    if (!card) return;
    if (!journey || journey.source !== 'backend' || !safety || !safety.isAssessment) {
      card.hidden = true;
      return;
    }
    card.hidden = false;

    var riskBadge = utils.$('#assessment-risk-badge');
    var riskClass = { low: 'badge-safe', medium: 'badge-warn', high: 'badge-danger' }[safety.riskLevel] || 'badge-neutral';
    riskBadge.className = 'badge ' + riskClass;
    riskBadge.textContent = (safety.riskLevel ? safety.riskLevel.charAt(0).toUpperCase() + safety.riskLevel.slice(1) + ' risk' : 'Risk unknown') +
      (safety.riskScore !== null ? ' · ' + safety.riskScore + '/100' : '');

    var list = utils.$('#assessment-anomalies');
    if (!safety.anomalies.length) {
      list.innerHTML = '<p class="field-hint">No anomalies detected in the latest assessment.</p>';
    } else {
      list.innerHTML = safety.anomalies.map(function (anomaly) {
        var severityClass = { high: 'badge-danger', medium: 'badge-warn' }[anomaly.severity] || 'badge-neutral';
        var label = ANOMALY_LABELS[anomaly.type] || anomaly.type.replace(/_/g, ' ');
        return '<div class="journey-row">' +
          '<div class="journey-row-main">' +
            '<div class="journey-row-title">' + utils.escapeHtml(label) + '</div>' +
            '<div class="journey-row-meta">' + utils.escapeHtml(anomaly.description) + '</div>' +
          '</div>' +
          '<span class="badge ' + severityClass + '">' + utils.escapeHtml(anomaly.severity) + '</span>' +
        '</div>';
      }).join('');
    }

    utils.$('#assessment-action').textContent = safety.recommendedAction || 'No recommendation available.';

    var note = utils.$('#assessment-source-note');
    var degraded = safety.assessmentSource === 'temporary_fallback';
    note.hidden = !degraded;
    note.textContent = degraded
      ? 'This is a basic fallback assessment because the safety engine was unavailable on the server.'
      : '';
  }

  function startSourceLabel(source) {
    if (source === 'gps') return 'GPS start captured';
    if (source === 'demo-fallback') return 'demo start point used';
    if (source === 'demo') return 'demo start point';
    return 'start location unavailable';
  }

  function renderContact(journey) {
    var contact = journey.trustedContact || { name: '', phone: '' };
    utils.$('#contact-avatar').textContent = utils.initials(contact.name);
    utils.$('#contact-name-display').textContent = contact.name || 'Trusted contact';
    utils.$('#contact-phone-display').textContent = contact.phone || 'No phone number';

    var escalation = state.safety && state.safety.escalationStatus;
    var box = utils.$('#escalation-box');
    var text = utils.$('#escalation-text');
    // 'escalated' = trusted-contact step reached, 'recorded' = in-app escalation record exists.
    var escalated = escalation === 'escalated' || escalation === 'recorded' ||
      escalation === 'triggered' || escalation === 'active';

    box.classList.toggle('escalated', escalated);

    if (journey.source === 'demo') {
      text.textContent = 'Demo mode: escalation is simulated and no one has been alerted.';
    } else if (escalated) {
      // SafeStride has no SMS/call/email provider, so it can only ever record an escalation.
      // "A record has been created" is stated only when the backend returned one.
      var record = state.safety.escalation;
      if (record) {
        text.textContent = (record.message ? record.message + ' ' : '') +
          'An escalation record has been created. No external notification has been sent.';
      } else {
        text.textContent = (state.safety.recommendedAction || 'Please check in to confirm you are safe.') +
          ' No external notification has been sent.';
      }
    } else if (state.safety) {
      text.textContent = 'No escalation. Your trusted contact has not been alerted.';
    } else {
      text.textContent = state.online
        ? 'Escalation status is waiting for the backend.'
        : 'Escalation status is unavailable while offline.';
    }

    var message = 'Hi ' + (contact.name || 'there') + ', this is ' +
      (journey.studentName || 'a SafeStride student') + '. I am on my SafeStride journey to ' +
      journey.destination.name + '. My latest status is ' + safetyLabel(currentSafetyStatus()) +
      '. I opened this message myself in SafeStride; please reply so I know you received it.';

    var smsLink = utils.$('#sms-link');
    var callLink = utils.$('#call-link');

    if (contact.phone) {
      smsLink.href = utils.smsHref(contact.phone, message);
      callLink.href = utils.telHref(contact.phone);
      smsLink.classList.remove('btn-ghost');
      callLink.classList.remove('btn-ghost');
      smsLink.removeAttribute('aria-disabled');
      callLink.removeAttribute('aria-disabled');
    } else {
      smsLink.href = '#';
      callLink.href = '#';
      smsLink.setAttribute('aria-disabled', 'true');
      callLink.setAttribute('aria-disabled', 'true');
    }
  }

  function renderCompletion() {
    var journey = state.lastCompleted;
    if (!journey) {
      navigate('dashboard');
      return;
    }

    utils.$('#completion-destination').textContent = journey.destination.name;
    utils.$('#completion-duration').textContent = utils.formatDuration(
      journey.durationMinutes !== undefined
        ? journey.durationMinutes
        : utils.elapsedMinutes(journey.startedAt, journey.completedAt)
    );
    utils.$('#completion-checkins').textContent = String(journey.checkinCount || 0);
    utils.$('#completion-source').textContent = journey.source === 'demo' ? 'Demo (simulated)' : 'Backend';
    utils.$('#completion-message').textContent = journey.source === 'demo'
      ? 'This demo journey is complete. It was simulated on this device and never sent to the backend.'
      : 'You have arrived. Your dashboard has been updated and this journey is now in your history.';
    utils.$('#completion-sync-note').textContent = state.completionSyncNote || '';
  }

  function renderHistory() {
    var list = utils.$('#history-list');
    var empty = utils.$('#history-empty');
    var entries = combinedHistory();

    if (!entries.length) {
      list.innerHTML = '';
      empty.hidden = false;
      return;
    }

    empty.hidden = true;
    list.innerHTML = entries.map(function (entry) {
      var duration = entry.durationMinutes !== undefined
        ? entry.durationMinutes
        : utils.elapsedMinutes(entry.startedAt, entry.completedAt);
      var checkins = entry.checkinCount === null ? 'not recorded' : (entry.checkinCount || 0);

      return '<article class="card history-item">' +
        '<div class="history-item-top">' +
          '<div>' +
            '<div class="history-item-title">' + utils.escapeHtml(entry.destinationName || 'Destination') + '</div>' +
            '<div class="journey-row-meta">' + utils.escapeHtml(utils.formatDateTime(entry.startedAt)) + '</div>' +
          '</div>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">' +
            sourceBadge(entry.source) + statusBadge(entry.status) +
          '</div>' +
        '</div>' +
        '<div class="history-item-meta">' +
          '<span>Duration: ' + utils.escapeHtml(utils.formatDuration(duration)) + '</span>' +
          '<span>Check-ins: ' + checkins + '</span>' +
          (entry.completedAt ? '<span>Completed: ' + utils.escapeHtml(utils.formatTime(entry.completedAt)) + '</span>' : '') +
        '</div>' +
      '</article>';
    }).join('');
  }

  function combinedHistory() {
    var byId = {};
    var merged = [];
    var localById = {};

    state.history.forEach(function (entry) {
      localById[entry.id] = entry;
    });

    state.remoteHistory.forEach(function (entry) {
      byId[entry.id] = true;
      // The backend list has no check-in count or measured duration. When this device
      // recorded the journey itself, use its numbers instead of showing nothing.
      var local = localById[entry.id];
      if (local) {
        entry = Object.assign({}, entry, {
          checkinCount: entry.checkinCount !== null ? entry.checkinCount : local.checkinCount,
          durationMinutes: local.durationMinutes
        });
      }
      merged.push(entry);
    });

    state.history.forEach(function (entry) {
      if (byId[entry.id]) return;
      merged.push(entry);
    });

    merged.sort(function (a, b) {
      var aTime = new Date(a.completedAt || a.startedAt || 0).getTime();
      var bTime = new Date(b.completedAt || b.startedAt || 0).getTime();
      return bTime - aTime;
    });

    return merged;
  }

  /* ------------------------------- Countdown ------------------------------ */

  function updateCountdown() {
    var journey = activeJourney();
    var value = utils.$('#countdown-value');
    var meta = utils.$('#countdown-meta');
    var block = utils.$('#countdown-block');
    var dashboardValue = utils.$('#dashboard-checkin-value');
    var dashboardMeta = utils.$('#dashboard-checkin-meta');

    if (!journey) {
      value.textContent = '—';
      dashboardValue.textContent = '—';
      dashboardMeta.textContent = 'Start a journey to schedule check-ins.';
      block.classList.remove('due');
      return;
    }

    var remaining = new Date(journey.nextCheckinAt).getTime() - Date.now();
    var due = remaining <= 0;

    block.classList.toggle('due', due);
    value.textContent = due ? 'Due now' : utils.formatCountdown(remaining);
    meta.textContent = due
      ? 'Your check-in is due. Tap “I am safe” to confirm you are okay.'
      : 'Next check-in at ' + utils.formatTime(journey.nextCheckinAt) + '. Tap “I am safe” before the timer reaches zero.';

    dashboardValue.textContent = due ? 'Due now' : utils.formatCountdown(remaining);
    dashboardMeta.textContent = due
      ? 'Open the active journey and check in.'
      : 'Scheduled for ' + utils.formatTime(journey.nextCheckinAt) + '.';
  }

  function tick() {
    state.tickCount += 1;
    updateCountdown();

    if (state.tickCount % 30 === 0 && activeJourney()) {
      refreshSafety();
    }
    if (state.tickCount % 60 === 0) {
      refreshBattery();
      refreshBackendStatus();
    }
  }

  /* ---------------------------- Form and journey --------------------------- */

  function populateDestinations() {
    var select = utils.$('#destination-select');
    cfg.DEMO_DESTINATIONS.forEach(function (destination) {
      var option = document.createElement('option');
      option.value = destination.id;
      option.textContent = destination.name + ' (demo dataset)';
      select.appendChild(option);
    });
  }

  function restoreProfileToForm() {
    utils.$('#student-name').value = state.profile.studentName || '';
    utils.$('#contact-name').value = state.profile.contactName || '';
    utils.$('#contact-phone').value = state.profile.contactPhone || '';
  }

  function setFieldError(inputId, errorId, message) {
    var input = utils.$('#' + inputId);
    var error = utils.$('#' + errorId);
    if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false');
    if (error) error.textContent = message || '';
  }

  function clearFormErrors() {
    [
      ['student-name', 'error-student-name'],
      ['destination-select', 'error-destination'],
      ['expected-duration', 'error-duration'],
      ['checkin-interval', 'error-interval'],
      ['contact-name', 'error-contact-name'],
      ['contact-phone', 'error-contact-phone']
    ].forEach(function (pair) {
      setFieldError(pair[0], pair[1], '');
    });
  }

  function validateForm() {
    clearFormErrors();
    var valid = true;

    var studentName = utils.$('#student-name').value.trim();
    var destinationId = utils.$('#destination-select').value;
    var duration = Number(utils.$('#expected-duration').value);
    var interval = Number(utils.$('#checkin-interval').value);
    var contactName = utils.$('#contact-name').value.trim();
    var contactPhone = utils.$('#contact-phone').value.trim();

    if (studentName.length < 2) {
      setFieldError('student-name', 'error-student-name', 'Enter your name (at least 2 characters).');
      valid = false;
    }
    if (!destinationId) {
      setFieldError('destination-select', 'error-destination', 'Choose a destination.');
      valid = false;
    }
    if (!isFinite(duration) || duration < 5 || duration > 240) {
      setFieldError('expected-duration', 'error-duration', 'Enter a duration between 5 and 240 minutes.');
      valid = false;
    }
    // The backend accepts check-in intervals of 5 to 60 minutes.
    if (!isFinite(interval) || interval < 5 || interval > 60) {
      setFieldError('checkin-interval', 'error-interval', 'Choose a check-in interval between 5 and 60 minutes.');
      valid = false;
    }
    if (contactName.length < 2) {
      setFieldError('contact-name', 'error-contact-name', 'Enter your trusted contact’s name.');
      valid = false;
    }
    // The backend needs exactly 10 digits. Spaces and an optional +91 are removed here.
    var phone = utils.normalizePhone(contactPhone);
    if (!phone.ok) {
      setFieldError('contact-phone', 'error-contact-phone', phone.message);
      valid = false;
    }

    return {
      valid: valid,
      values: {
        studentName: studentName,
        destination: cfg.DEMO_DESTINATIONS.filter(function (item) { return item.id === destinationId; })[0],
        expectedDurationMinutes: Math.round(duration),
        checkinIntervalMinutes: Math.round(interval),
        trustedContact: { name: contactName, phone: phone.ok ? phone.phone : contactPhone }
      }
    };
  }

  /*
   * The backend answers 422 with { error, detail, fields: [{ field, message }] }.
   * Show each message next to the form field it belongs to, in plain language.
   * Returns true if at least one message was shown on the form.
   */
  var SERVER_FIELD_MAP = {
    student_name: ['student-name', 'error-student-name', 'Enter your name (up to 100 characters).'],
    destination: ['destination-select', 'error-destination', 'Choose a destination.'],
    duration_minutes: ['expected-duration', 'error-duration', 'Enter a duration between 5 and 240 minutes.'],
    checkin_interval_minutes: ['checkin-interval', 'error-interval', 'Choose a check-in interval between 5 and 60 minutes.'],
    trusted_contact_name: ['contact-name', 'error-contact-name', 'Enter your trusted contact’s name (up to 100 characters).'],
    trusted_contact_phone: ['contact-phone', 'error-contact-phone', 'Enter a 10-digit phone number. A +91 prefix is optional.']
  };

  function showServerValidationErrors(error) {
    var fields = error && error.data && Array.isArray(error.data.fields) ? error.data.fields : [];
    var shownOnForm = 0;
    var other = [];

    fields.forEach(function (item) {
      var target = SERVER_FIELD_MAP[item.field];
      if (target) {
        setFieldError(target[0], target[1], target[2]);
        shownOnForm += 1;
      } else {
        other.push(item.field + ': ' + item.message);
      }
    });

    if (other.length) {
      ui.showToast('The server rejected the journey details. ' + other.join('; '), 'error');
    }
    return shownOnForm > 0;
  }

  function requestStartLocation(fromSubmit) {
    var button = utils.$('#detect-location-btn');
    var statusBox = utils.$('#location-status');
    var title = utils.$('#location-title');
    var text = utils.$('#location-text');

    state.location.status = 'requesting';
    statusBox.className = 'location-status';
    title.textContent = 'Requesting location…';
    text.textContent = 'Your browser may ask for permission. We only request it when needed.';
    if (!fromSubmit) ui.setButtonLoading(button, true, 'Locating…');

    return device.getLocation().then(function (result) {
      if (!fromSubmit) ui.setButtonLoading(button, false);

      if (result.ok) {
        state.location = {
          status: 'granted',
          coords: { lat: result.coords.lat, lng: result.coords.lng },
          accuracy: result.coords.accuracy
        };
        statusBox.className = 'location-status success';
        title.textContent = 'Location captured';
        text.textContent = 'Start coordinates saved for this journey (±' +
          Math.round(result.coords.accuracy || 0) + ' m). They are sent only when you start the journey.';
      } else {
        state.location = { status: result.reason, coords: null, accuracy: null };
        statusBox.className = 'location-status denied';
        title.textContent = result.reason === 'denied' ? 'Permission denied' : 'Location unavailable';
        text.textContent = result.message +
          ' You can still start: SafeStride will use the labelled demo start point and will not block your journey.';
      }

      return state.location;
    });
  }

  function ensureStartLocation() {
    if (state.location.coords) return Promise.resolve(state.location);
    if (state.location.status === 'denied' || state.location.status === 'unsupported') {
      return Promise.resolve(state.location);
    }
    return requestStartLocation(true);
  }

  function handleJourneySubmit(event) {
    event.preventDefault();
    var validation = validateForm();
    if (!validation.valid) {
      ui.showToast('Please correct the highlighted fields.', 'error');
      return;
    }

    var values = validation.values;

    if (activeJourney()) {
      if (!state.replaceConfirmed) {
        ui.confirm({
          title: 'Replace the active journey?',
          message: 'You already have a journey to ' + activeJourney().destination.name +
            ' in progress. Starting a new journey will replace it on this device.',
          confirmText: 'Replace journey',
          cancelText: 'Keep current journey',
          danger: true
        }).then(function (confirmed) {
          if (!confirmed) return;
          state.replaceConfirmed = true;
          handleJourneySubmit({ preventDefault: function () {} });
        });
        return;
      }
      state.replaceConfirmed = false;
    }

    var submitButton = utils.$('#start-journey-btn');
    ui.setButtonLoading(submitButton, true, 'Preparing journey…');

    ensureStartLocation().then(function (location) {
      var useGps = Boolean(location.coords);
      var startLocation = useGps
        ? { lat: location.coords.lat, lng: location.coords.lng }
        : { lat: cfg.DEMO_START.lat, lng: cfg.DEMO_START.lng };
      var startLocationSource = useGps ? 'gps' : 'demo-fallback';

      var localJourney = {
        id: 'pending-' + utils.uuid(),
        source: state.demoMode ? 'demo' : 'backend',
        studentName: values.studentName,
        destination: {
          name: values.destination.name,
          lat: values.destination.lat,
          lng: values.destination.lng
        },
        trustedContact: values.trustedContact,
        expectedDurationMinutes: values.expectedDurationMinutes,
        checkinIntervalMinutes: values.checkinIntervalMinutes,
        startLocation: startLocation,
        startLocationSource: startLocationSource,
        startedAt: new Date().toISOString(),
        expectedArrival: new Date(Date.now() + values.expectedDurationMinutes * 60000).toISOString(),
        nextCheckinAt: new Date(Date.now() + values.checkinIntervalMinutes * 60000).toISOString(),
        lastCheckinAt: null,
        checkinCount: 0,
        safetyStatus: 'unknown',
        status: 'active',
        completedAt: null
      };

      state.profile = {
        studentName: values.studentName,
        contactName: values.trustedContact.name,
        contactPhone: values.trustedContact.phone
      };
      store.saveProfile(state.profile);

      if (state.demoMode) {
        activateJourney(demo.createJourney(localJourney), true);
        ui.setButtonLoading(submitButton, false);
        return null;
      }

      return api.createJourney(localJourney).then(function (raw) {
        var journey = api.normalizeJourney(raw, localJourney);
        journey.startLocation = startLocation;
        journey.startLocationSource = startLocationSource;
        state.backendReachable = true;
        activateJourney(journey, false);
        ui.setButtonLoading(submitButton, false);
      }).catch(function (error) {
        ui.setButtonLoading(submitButton, false);

        if (api.isRetryable(error)) {
          state.backendReachable = false;
          renderChrome();
          ui.confirm({
            title: 'Backend unavailable',
            message: 'SafeStride could not reach the backend at ' + cfg.API_BASE_URL +
              '. You can continue in demo mode, where this journey is clearly labelled and simulated on this device. No data will be presented as backend data.',
            confirmText: 'Continue in demo mode',
            cancelText: 'Stay here'
          }).then(function (confirmed) {
            if (!confirmed) return;
            setDemoMode(true, true);
            activateJourney(demo.createJourney(localJourney), true);
          });
          return;
        }

        // 422: put each message next to its field. Anything else gets a plain toast.
        if (error && error.status === 422 && showServerValidationErrors(error)) {
          ui.showToast('Please correct the highlighted fields.', 'error');
          return;
        }

        ui.showToast(utils.errorMessage(error), 'error');
      });
    }).catch(function () {
      ui.setButtonLoading(submitButton, false);
      ui.showToast('Could not prepare the journey. Please try again.', 'error');
    });
  }

  function activateJourney(journey, isDemo) {
    state.journey = journey;
    state.safety = isDemo ? demo.safety(journey) : null;
    store.saveCurrentJourney(journey);
    renderChrome();
    renderDashboard();
    renderActiveJourney();
    navigate('active');

    if (isDemo) {
      ui.showToast('Demo journey started. This journey is simulated locally and labelled as demo data.', 'info');
    } else {
      ui.showToast('Journey started. Check in before the countdown reaches zero.', 'success');
      refreshSafety();
    }
  }

  /* -------------------------------- Check-in ------------------------------- */

  function handleCheckin() {
    var journey = activeJourney();
    if (!journey) return;

    var button = utils.$('#checkin-btn');
    var note = utils.$('#checkin-note');
    button.disabled = true;
    button.textContent = 'Checking in…';
    note.textContent = 'Requesting location once and reading available battery information…';

    Promise.all([
      device.getLocation(),
      device.readBattery()
    ]).then(function (results) {
      var locationResult = results[0];
      var battery = results[1];
      if (battery) state.battery = battery;

      var checkin = {
        checkedInAt: new Date().toISOString(),
        // Device-reported connectivity at the moment of the check-in (not proof the backend
        // is reachable). Stored with queued check-ins so a later sync reports the true state.
        networkAvailable: device.isOnline(),
        location: locationResult.ok
          ? {
              lat: locationResult.coords.lat,
              lng: locationResult.coords.lng,
              accuracy: locationResult.coords.accuracy
            }
          : null,
        battery: battery
      };

      var locationNote = locationResult.ok
        ? ''
        : ' Location was not available, so the check-in was sent without coordinates.';

      if (journey.source === 'demo') {
        var demoResult = demo.checkin(journey);
        journey.nextCheckinAt = demoResult.nextCheckinAt;
        journey.lastCheckinAt = checkin.checkedInAt;
        journey.checkinCount = demoResult.checkinCount;
        journey.safetyStatus = 'safe';
        state.safety = demo.safety(journey);
        store.saveCurrentJourney(journey);
        ui.showToast('Demo check-in recorded locally. It was not sent to the backend.' + locationNote, 'info');
        finishCheckinUI();
        return;
      }

      if (!state.online) {
        queueCheckin(journey, checkin, 'offline');
        finishCheckinUI();
        return;
      }

      api.submitCheckin(journey.id, checkin).then(function (raw) {
        var result = api.normalizeCheckin(raw);
        journey.lastCheckinAt = checkin.checkedInAt;
        journey.nextCheckinAt = result.nextCheckinAt ||
          new Date(Date.now() + journey.checkinIntervalMinutes * 60000).toISOString();
        journey.checkinCount = result.checkinCount !== null && result.checkinCount !== undefined
          ? Number(result.checkinCount)
          : (journey.checkinCount || 0) + 1;
        if (result.safetyStatus) {
          journey.safetyStatus = String(result.safetyStatus).toLowerCase();
        } else {
          journey.safetyStatus = 'safe';
        }
        state.backendReachable = true;
        store.saveCurrentJourney(journey);
        ui.showToast('Check-in received by the backend.' + locationNote, 'success');
        refreshSafety();
        finishCheckinUI();
      }).catch(function (error) {
        if (api.isRetryable(error)) {
          state.backendReachable = false;
          queueCheckin(journey, checkin, 'backend-unreachable');
        } else {
          ui.showToast(utils.errorMessage(error), 'error');
        }
        finishCheckinUI();
      });
    }).catch(function () {
      ui.showToast('Check-in could not be prepared. Please try again.', 'error');
      finishCheckinUI();
    });
  }

  function queueCheckin(journey, checkin, reason) {
    journey.lastCheckinAt = checkin.checkedInAt;
    journey.nextCheckinAt = new Date(
      Date.now() + journey.checkinIntervalMinutes * 60000
    ).toISOString();
    journey.checkinCount = (journey.checkinCount || 0) + 1;
    store.saveCurrentJourney(journey);

    store.enqueue({
      type: 'checkin',
      journeyId: journey.id,
      payload: checkin
    });
    state.queue = store.loadQueue();

    ui.showToast(
      reason === 'offline'
        ? 'You are offline. Check-in saved on this device and will sync when you reconnect.'
        : 'Backend unreachable. Check-in saved on this device and will sync automatically.',
      'info'
    );
  }

  function finishCheckinUI() {
    var button = utils.$('#checkin-btn');
    button.disabled = false;
    button.textContent = 'I AM SAFE';
    utils.$('#checkin-note').textContent = 'Requests your location once, reads battery if supported, then sends one check-in.';
    renderChrome();
    renderDashboard();
    renderActiveJourney();
    renderQueueUI();
  }

  /* ------------------------------ Completion ------------------------------ */

  function handleCompleteJourney() {
    var journey = activeJourney();
    if (!journey) return;

    ui.confirm({
      title: 'Complete this journey?',
      message: 'Confirm that you have arrived safely at ' + journey.destination.name +
        '. This will close the active journey and move it to your history.',
      confirmText: 'Yes, I arrived safely',
      cancelText: 'Not yet'
    }).then(function (confirmed) {
      if (!confirmed) return;

      var button = utils.$('#complete-journey-btn');
      ui.setButtonLoading(button, true, 'Completing…');

      var completedJourney = Object.assign({}, journey, {
        completedAt: new Date().toISOString(),
        status: 'completed'
      });

      function finalize(note) {
        state.completionSyncNote = note || '';
        completedJourney.durationMinutes = utils.elapsedMinutes(
          completedJourney.startedAt,
          completedJourney.completedAt
        );

        var entry = {
          id: completedJourney.id,
          source: completedJourney.source,
          destinationName: completedJourney.destination.name,
          studentName: completedJourney.studentName,
          startedAt: completedJourney.startedAt,
          completedAt: completedJourney.completedAt,
          durationMinutes: completedJourney.durationMinutes,
          checkinCount: completedJourney.checkinCount || 0,
          safetyStatus: completedJourney.safetyStatus,
          status: 'completed'
        };

        state.history = store.addHistoryEntry(entry);
        state.lastCompleted = completedJourney;
        store.saveLastCompleted(completedJourney);
        store.saveCurrentJourney(null);
        state.journey = null;
        state.safety = null;
        state.mapJourneyId = null;
        destroyMap();

        ui.setButtonLoading(button, false);
        renderDashboard();
        renderActiveJourney();
        renderHistory();
        renderQueueUI();
        renderCompletion();
        navigate('complete');
      }

      if (completedJourney.source === 'demo') {
        demo.complete(completedJourney);
        finalize('Demo completion: this journey was simulated locally and never sent to the backend.');
        return;
      }

      if (!state.online) {
        store.enqueue({
          type: 'complete',
          journeyId: completedJourney.id,
          payload: {
            completedAt: completedJourney.completedAt,
            checkinCount: completedJourney.checkinCount || 0
          }
        });
        finalize('You are offline. The completion is stored on this device and will sync when you reconnect.');
        return;
      }

      api.completeJourney(completedJourney).then(function () {
        state.backendReachable = true;
        finalize('Completion confirmed by the backend.');
        renderChrome();
      }).catch(function (error) {
        if (api.isRetryable(error)) {
          state.backendReachable = false;
          store.enqueue({
            type: 'complete',
            journeyId: completedJourney.id,
            payload: {
              completedAt: completedJourney.completedAt,
              checkinCount: completedJourney.checkinCount || 0
            }
          });
          finalize('Backend unreachable. The completion is stored on this device and will sync automatically.');
          renderChrome();
          return;
        }

        ui.setButtonLoading(button, false);
        ui.showToast(utils.errorMessage(error), 'error');
      });
    });
  }

  /* ---------------------------- Offline sync ------------------------------ */

  function renderQueueUI() {
    var queue = store.loadQueue();
    state.queue = queue;
    var count = queue.length;
    var hasErrors = queue.some(function (item) { return Boolean(item.lastError); });

    utils.$('#dashboard-pending-value').textContent = String(count);
    utils.$('#dashboard-pending-meta').textContent = count === 0
      ? 'Nothing waiting to synchronise.'
      : count + ' action' + (count === 1 ? '' : 's') + ' stored locally.' +
        (hasErrors ? ' Some actions need attention; they remain saved.' : ' Sync when you are online.');

    utils.$('#sync-now-btn').hidden = count === 0;
    utils.$('#sync-banner').hidden = count === 0;
    utils.$('#sync-banner-text').textContent = state.syncing
      ? 'Synchronising ' + count + ' pending action' + (count === 1 ? '' : 's') + '…'
      : count + ' pending action' + (count === 1 ? '' : 's') +
        (hasErrors ? ' could not be synced yet. They are still saved on this device.' : ' waiting to sync.');
    utils.$('#sync-banner-btn').disabled = state.syncing || !state.online;
    utils.$('#sync-banner-btn').textContent = state.syncing ? 'Syncing…' : 'Sync now';
  }

  function syncQueue() {
    if (state.syncing) return Promise.resolve();

    var queue = store.loadQueue();
    if (!queue.length) {
      ui.showToast('There are no pending actions to sync.', 'info');
      return Promise.resolve();
    }

    if (!state.online) {
      ui.showToast('You are offline. Pending actions are safe on this device and will sync later.', 'info');
      return Promise.resolve();
    }

    state.syncing = true;
    renderQueueUI();

    var succeeded = 0;
    var failed = 0;

    function processNext(index) {
      if (index >= queue.length) return Promise.resolve();

      var item = queue[index];
      var request;

      if (item.type === 'checkin') {
        request = api.submitCheckin(item.journeyId, item.payload);
      } else if (item.type === 'complete') {
        request = api.completeJourney({
          id: item.journeyId,
          completedAt: item.payload.completedAt,
          checkinCount: item.payload.checkinCount
        });
      } else {
        store.updateQueueItem(item.id, {
          lastError: 'Unknown action type. Kept for manual review.'
        });
        failed += 1;
        return processNext(index + 1);
      }

      return request.then(function () {
        store.removeQueueItem(item.id);
        succeeded += 1;
        return processNext(index + 1);
      }).catch(function (error) {
        failed += 1;
        store.updateQueueItem(item.id, {
          attempts: (item.attempts || 0) + 1,
          lastError: utils.errorMessage(error)
        });

        if (api.isRetryable(error)) {
          return null;
        }
        return processNext(index + 1);
      });
    }

    return processNext(0).then(function () {
      state.syncing = false;
      state.queue = store.loadQueue();
      renderQueueUI();
      renderDashboard();

      if (succeeded) {
        ui.showToast(
          succeeded + ' pending action' + (succeeded === 1 ? '' : 's') + ' synced with the backend.',
          'success'
        );
        refreshBackendStatus();
        if (activeJourney()) refreshSafety();
      }
      if (failed) {
        ui.showToast(
          failed + ' action' + (failed === 1 ? '' : 's') +
            ' could not be synced and remain saved on this device.',
          'error'
        );
      }
    });
  }

  /* ---------------------------- Backend refresh --------------------------- */

  function refreshBackendStatus() {
    api.ping().then(function (reachable) {
      state.backendReachable = reachable;
      renderChrome();
    });
  }

  function refreshJourneyDetails() {
    var journey = activeJourney();
    if (!journey || journey.source !== 'backend' || !state.online) return;

    api.getJourney(journey.id).then(function (raw) {
      var refreshed = api.normalizeJourney(raw, journey);
      refreshed.startLocation = journey.startLocation;
      refreshed.startLocationSource = journey.startLocationSource;
      refreshed.nextCheckinAt = refreshed.nextCheckinAt || journey.nextCheckinAt;
      state.journey = refreshed;
      state.backendReachable = true;
      store.saveCurrentJourney(refreshed);
      renderActiveJourney();
      renderDashboard();
      renderChrome();
    }).catch(function () {
      /* Background refresh is best-effort; the locally saved journey remains usable. */
    });
  }

  function refreshSafety() {
    var journey = activeJourney();
    if (!journey) return;

    if (journey.source === 'demo') {
      state.safety = demo.safety(journey);
      renderSafetySummary();
      renderActiveJourney();
      return;
    }

    if (!state.online) return;

    api.getSafety(journey.id).then(function (raw) {
      state.safety = api.normalizeSafety(raw);
      if (state.safety.status && state.safety.status !== 'unknown') {
        journey.safetyStatus = state.safety.status;
        store.saveCurrentJourney(journey);
      }
      state.backendReachable = true;
      renderChrome();
      renderSafetySummary();
      renderActiveJourney();
    }).catch(function () {
      /* Keep the last known safety state visible. */
    });
  }

  function loadRemoteHistory(showErrors) {
    if (!state.profile.studentName || !state.online) {
      renderHistory();
      return Promise.resolve();
    }

    var studentKey = state.profile.studentName.trim().toLowerCase();

    return api.getHistory().then(function (raw) {
      // GET /api/journeys returns every journey and has no student filter, so narrow it
      // here: this student's journeys only, and not the one still in progress (that one
      // has its own "Active journey" view). This is display filtering, not access control.
      state.remoteHistory = api.normalizeHistory(raw).filter(function (entry) {
        return entry.status !== 'active' &&
          String(entry.studentName || '').trim().toLowerCase() === studentKey;
      });
      state.backendReachable = true;
      renderChrome();
      renderHistory();
      renderPreviousJourney();
    }).catch(function (error) {
      if (api.isRetryable(error)) {
        state.backendReachable = false;
        renderChrome();
      }
      if (showErrors) {
        ui.showToast('Could not load backend history: ' + utils.errorMessage(error), 'error');
      }
      renderHistory();
    });
  }

  /* ------------------------------- Demo mode ------------------------------ */

  function toggleDemoMode(enabled) {
    ui.confirm({
      title: enabled ? 'Switch to demo mode?' : 'Return to live backend?',
      message: enabled
        ? 'New journeys will be simulated locally and clearly labelled as demo data. Nothing will be presented as a backend response. Your current journey, if any, keeps its original data source.'
        : 'New journeys will use the SafeStride backend at ' + cfg.API_BASE_URL +
          '. Existing demo journeys remain labelled as demo data.',
      confirmText: enabled ? 'Use demo mode' : 'Use live backend',
      cancelText: 'Cancel'
    }).then(function (confirmed) {
      if (!confirmed) return;
      setDemoMode(enabled, false);
    });
  }

  function setDemoMode(enabled, silent) {
    state.demoMode = enabled;
    store.setDemoMode(enabled);
    renderChrome();
    renderDashboard();
    renderActiveJourney();
    renderHistory();

    if (!silent) {
      ui.showToast(
        enabled
          ? 'Demo mode enabled. New journeys are simulated locally.'
          : 'Live backend mode enabled for new journeys.',
        'info'
      );
    }
  }

  /* ---------------------------------- Map --------------------------------- */

  function renderMapIfNeeded() {
    var journey = activeJourney();
    var mapElement = utils.$('#journey-map');
    var fallback = utils.$('#map-fallback');
    if (!journey || !mapElement || state.view !== 'active') return;

    var hasDestination = journey.destination.lat !== null && journey.destination.lng !== null;
    var hasStart = journey.startLocation && journey.startLocation.lat !== null && journey.startLocation.lng !== null;

    if (typeof global.L === 'undefined' || !state.online || (!hasDestination && !hasStart)) {
      fallback.hidden = false;
      fallback.textContent = !state.online
        ? 'Map tiles are unavailable offline. Your journey details are still saved on this device.'
        : 'Map could not be loaded. Journey coordinates: ' +
          (hasStart ? 'start ' + journey.startLocation.lat.toFixed(5) + ', ' + journey.startLocation.lng.toFixed(5) : 'start unavailable') +
          ' · ' +
          (hasDestination ? 'destination ' + journey.destination.lat.toFixed(5) + ', ' + journey.destination.lng.toFixed(5) : 'destination unavailable') + '.';
      mapElement.style.visibility = 'hidden';
      return;
    }

    fallback.hidden = true;
    mapElement.style.visibility = 'visible';

    if (state.map && state.mapJourneyId === journey.id) {
      state.map.invalidateSize();
      return;
    }

    if (state.map) {
      destroyMap();
    }

    var map = global.L.map(mapElement, {
      zoomControl: true,
      attributionControl: true
    });

    global.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    var points = [];

    if (hasStart) {
      var startLatLng = [journey.startLocation.lat, journey.startLocation.lng];
      global.L.marker(startLatLng, {
        icon: markerIcon('start')
      }).addTo(map).bindPopup('Journey start' + (journey.startLocationSource !== 'gps' ? ' (demo start point)' : ''));
      points.push(startLatLng);
    }

    if (hasDestination) {
      var destinationLatLng = [journey.destination.lat, journey.destination.lng];
      global.L.marker(destinationLatLng, {
        icon: markerIcon('destination')
      }).addTo(map).bindPopup(utils.escapeHtml(journey.destination.name));
      points.push(destinationLatLng);
    }

    if (points.length === 2) {
      global.L.polyline(points, {
        color: '#8b5cf6',
        weight: 4,
        opacity: 0.75,
        dashArray: '8 10'
      }).addTo(map);
      map.fitBounds(points, { padding: [42, 42], maxZoom: 16, animate: false });
    } else if (points.length === 1) {
      map.setView(points[0], 15, { animate: false });
    }

    state.map = map;
    state.mapJourneyId = journey.id;
    global.setTimeout(function () {
      if (state.map === map) map.invalidateSize();
    }, 120);
  }

  function markerIcon(type) {
    return global.L.divIcon({
      className: 'ss-marker-wrapper',
      html: '<div class="ss-marker ' + type + '"></div>',
      iconSize: [30, 30],
      iconAnchor: [15, 30],
      popupAnchor: [0, -28]
    });
  }

  function destroyMap() {
    if (!state.map) return;
    try {
      if (typeof state.map.stop === 'function') state.map.stop();
      state.map.remove();
    } catch (error) {
      console.warn('SafeStride map cleanup warning:', error);
    }
    state.map = null;
    state.mapJourneyId = null;
  }

  /* -------------------------------- Helpers ------------------------------- */

  function activeJourney() {
    return state.journey && state.journey.status === 'active' ? state.journey : null;
  }

  function currentSafetyStatus() {
    var journey = activeJourney();
    if (!journey) return 'idle';
    if (state.safety && state.safety.status && state.safety.status !== 'unknown') {
      return state.safety.status;
    }
    if (journey.safetyStatus && journey.safetyStatus !== 'unknown') {
      return journey.safetyStatus;
    }
    if (journey.nextCheckinAt && new Date(journey.nextCheckinAt).getTime() <= Date.now()) {
      return 'check_in_due';
    }
    return 'unknown';
  }

  function safetyLabel(status) {
    var labels = {
      safe: 'Safe',
      check_in_due: 'Check-in due',
      attention: 'Needs attention',
      due: 'Check-in due',
      escalated: 'Escalated',
      emergency: 'Emergency',
      completed: 'Completed',
      idle: 'No active journey',
      unknown: 'Awaiting update'
    };
    return labels[status] || (status ? status.replace(/_/g, ' ') : 'Awaiting update');
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
