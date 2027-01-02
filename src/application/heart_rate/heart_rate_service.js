(function (global) {
  'use strict';

  var STALE_AFTER_MS = 5000;
  var BACKOFF_MS = [1000, 2000, 4000, 8000];

  function createHeartRateService(options) {
    var opts = options || {};
    var adapterApi = opts.adapterApi || global.CINDYBluetoothHrAdapterV1;
    var nowFn = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
    var setTimeoutFn = typeof opts.setTimeout === 'function' ? opts.setTimeout : setTimeout;
    var clearTimeoutFn = typeof opts.clearTimeout === 'function' ? opts.clearTimeout : clearTimeout;

    var state = 'IDLE'; // UNAVAILABLE | IDLE | SELECTING | CONNECTING | WAITING_SIGNAL | LIVE | STALE | DISCONNECTED | RECONNECTING
    var source = 'none';
    var bpm = null;
    var lastSampleAt = 0;
    var lastReason = '';
    var orbPulseEnabled = true;
    var activeAdapter = null;
    var unsubAdapter = null;
    var activeEpoch = 0;
    var generation = 0;
    var staleTimer = 0;
    var reconnectTimer = 0;
    var reconnectAttempt = 0;
    var manualDisconnect = false;
    var listeners = new Set();

    function getCapabilities() {
      if (!adapterApi || typeof adapterApi.detectCapabilities !== 'function') {
        return { bleSupported: false, isIos: false, isTelegram: false, reason: 'adapter_missing' };
      }
      return adapterApi.detectCapabilities();
    }

    function snapshot() {
      return {
        state: state,
        source: source,
        bpm: state === 'LIVE' ? bpm : null,
        lastReason: lastReason,
        orbPulseEnabled: orbPulseEnabled,
        capabilities: getCapabilities()
      };
    }

    function emitState() {
      var snap = snapshot();
      listeners.forEach(function (fn) {
        try { fn(snap); } catch (_) {}
      });
    }

    function clearTimers() {
      if (staleTimer) { clearTimeoutFn(staleTimer); staleTimer = 0; }
      if (reconnectTimer) { clearTimeoutFn(reconnectTimer); reconnectTimer = 0; }
    }

    function scheduleStaleCheck(gen) {
      if (staleTimer) clearTimeoutFn(staleTimer);
      staleTimer = setTimeoutFn(function () {
        staleTimer = 0;
        if (gen !== generation) return;
        if (state === 'LIVE' && nowFn() - lastSampleAt >= STALE_AFTER_MS) {
          state = 'STALE';
          bpm = null;
          emitState();
        }
      }, STALE_AFTER_MS);
    }

    function teardownAdapter(forget) {
      clearTimers();
      if (unsubAdapter) {
        try { unsubAdapter(); } catch (_) {}
        unsubAdapter = null;
      }
      var old = activeAdapter;
      activeAdapter = null;
      if (old) {
        try {
          if (forget && typeof old.forget === 'function') old.forget();
          else if (typeof old.disconnect === 'function') old.disconnect();
        } catch (_) {}
      }
    }

    function scheduleReconnect(gen) {
      if (manualDisconnect || !activeAdapter || source !== 'ble-hrs') return;
      if (reconnectAttempt >= BACKOFF_MS.length) {
        state = 'DISCONNECTED';
        lastReason = 'reconnect_exhausted';
        emitState();
        return;
      }
      var delay = BACKOFF_MS[reconnectAttempt];
      reconnectAttempt += 1;
      state = 'RECONNECTING';
      emitState();
      reconnectTimer = setTimeoutFn(async function () {
        reconnectTimer = 0;
        if (gen !== generation || manualDisconnect || !activeAdapter) return;
        var res = await activeAdapter.reconnect();
        if (gen !== generation || manualDisconnect) return;
        if (res && res.ok) {
          activeEpoch = res.connectionEpoch || activeEpoch;
          state = 'WAITING_SIGNAL';
          reconnectAttempt = 0;
          emitState();
        } else {
          scheduleReconnect(gen);
        }
      }, delay);
    }

    function bindAdapterEvents(adapter, gen) {
      unsubAdapter = adapter.subscribe(function (event) {
        if (gen !== generation || !event) return;
        if (event.type === 'connected') {
          activeEpoch = event.connectionEpoch || activeEpoch;
          state = 'WAITING_SIGNAL';
          bpm = null;
          lastReason = '';
          reconnectAttempt = 0;
          emitState();
          return;
        }
        if (event.type === 'disconnected') {
          if (staleTimer) { clearTimeoutFn(staleTimer); staleTimer = 0; }
          bpm = null;
          if (manualDisconnect || source !== 'ble-hrs') {
            state = 'IDLE';
            emitState();
          } else {
            state = 'DISCONNECTED';
            emitState();
            scheduleReconnect(gen);
          }
          return;
        }
        if (event.type === 'sample' && event.sample) {
          var s = event.sample;
          if (activeEpoch && s.connectionEpoch && s.connectionEpoch !== activeEpoch) return;
          if (s.quality !== 'valid' || !(Number(s.bpm) > 0)) {
            if (state === 'LIVE') {
              state = 'STALE';
              bpm = null;
              emitState();
            }
            return;
          }
          bpm = Math.round(Number(s.bpm));
          lastSampleAt = nowFn();
          state = 'LIVE';
          lastReason = '';
          scheduleStaleCheck(gen);
          emitState();
        }
      });
    }

    async function startWithAdapter(adapter, kind) {
      teardownAdapter(false);
      generation += 1;
      var gen = generation;
      manualDisconnect = false;
      reconnectAttempt = 0;
      activeEpoch = 0;
      activeAdapter = adapter;
      source = kind;
      bpm = null;
      lastReason = '';
      state = kind === 'ble-hrs' ? 'SELECTING' : 'CONNECTING';
      bindAdapterEvents(adapter, gen);
      emitState();

      var res = await adapter.connectFromUserGesture();
      if (gen !== generation) return res;
      if (!res || !res.ok) {
        var reason = (res && res.reason) || 'connect_failed';
        teardownAdapter(false);
        source = 'none';
        bpm = null;
        if (reason === 'cancelled') {
          state = 'IDLE';
          lastReason = '';
        } else if (reason === 'api_unavailable' || reason === 'ios_no_web_bluetooth' || reason === 'telegram_webview_no_ble' || reason === 'insecure_context') {
          state = 'UNAVAILABLE';
          lastReason = reason;
        } else {
          state = 'IDLE';
          lastReason = reason;
        }
        emitState();
        return res || { ok: false, reason: reason };
      }
      activeEpoch = res.connectionEpoch || activeEpoch;
      if (state === 'SELECTING' || state === 'CONNECTING') {
        state = 'WAITING_SIGNAL';
        emitState();
      }
      return res;
    }

    return {
      connectBle: async function () {
        var caps = getCapabilities();
        if (!caps.bleSupported) {
          state = 'UNAVAILABLE';
          lastReason = caps.reason;
          emitState();
          return { ok: false, reason: caps.reason };
        }
        var adapter = adapterApi.createBleHeartRateAdapter();
        return startWithAdapter(adapter, 'ble-hrs');
      },
      startDemo: async function () {
        if (!adapterApi || typeof adapterApi.createSyntheticHeartRateAdapter !== 'function') {
          return { ok: false, reason: 'adapter_missing' };
        }
        var adapter = adapterApi.createSyntheticHeartRateAdapter();
        return startWithAdapter(adapter, 'synthetic-demo');
      },
      disconnect: function () {
        manualDisconnect = true;
        generation += 1;
        teardownAdapter(false);
        source = 'none';
        bpm = null;
        lastReason = '';
        state = 'IDLE';
        emitState();
      },
      setOrbPulseEnabled: function (enabled) {
        orbPulseEnabled = Boolean(enabled);
        emitState();
      },
      getState: snapshot,
      subscribe: function (fn) {
        listeners.add(fn);
        try { fn(snapshot()); } catch (_) {}
        return function () { listeners.delete(fn); };
      },
      dispose: function () {
        manualDisconnect = true;
        generation += 1;
        teardownAdapter(true);
        listeners.clear();
      }
    };
  }

  global.CINDYHeartRateServiceV1 = Object.freeze({
    STALE_AFTER_MS: STALE_AFTER_MS,
    BACKOFF_MS: BACKOFF_MS,
    createHeartRateService: createHeartRateService
  });
})(typeof window !== 'undefined' ? window : globalThis);
