(function (global) {
  'use strict';

  var HRS_SERVICE_UUID = 0x180d;
  var HRS_MEASUREMENT_UUID = 0x2a37;

  /**
   * Bluetooth Heart Rate Service 1.0 (0x2A37) packet decoder.
   * Respects DataView byteOffset and validates bounds before every read.
   */
  function parseHeartRateMeasurement(dataView) {
    if (!dataView || typeof dataView.getUint8 !== 'function' || dataView.byteLength < 2) {
      return { ok: false, error: 'truncated' };
    }
    var flags = dataView.getUint8(0);
    var isUint16 = (flags & 0x01) !== 0;
    var contactBits = (flags >> 1) & 0x03;
    var contactSupported = (contactBits & 0x02) !== 0;
    var contact = contactSupported ? ((contactBits & 0x01) !== 0 ? 'detected' : 'lost') : 'unsupported';
    var hasEnergy = (flags & 0x08) !== 0;
    var hasRr = (flags & 0x10) !== 0;
    var offset = 1;

    var bpm = 0;
    if (isUint16) {
      if (offset + 2 > dataView.byteLength) return { ok: false, error: 'truncated_bpm16' };
      bpm = dataView.getUint16(offset, true);
      offset += 2;
    } else {
      bpm = dataView.getUint8(offset);
      offset += 1;
    }

    var energyKj = null;
    if (hasEnergy) {
      if (offset + 2 > dataView.byteLength) return { ok: false, error: 'truncated_energy' };
      energyKj = dataView.getUint16(offset, true);
      offset += 2;
    }

    var rrMs = [];
    if (hasRr) {
      while (offset + 2 <= dataView.byteLength) {
        var rawRr = dataView.getUint16(offset, true);
        rrMs.push(Math.round((rawRr * 1000) / 1024));
        offset += 2;
      }
      if (offset !== dataView.byteLength) {
        return { ok: false, error: 'truncated_rr' };
      }
    }

    if (bpm <= 0) {
      return { ok: true, bpm: 0, rrMs: rrMs, energyKj: energyKj, contact: contact, quality: 'zero' };
    }
    if (contact === 'lost') {
      return { ok: true, bpm: bpm, rrMs: rrMs, energyKj: energyKj, contact: contact, quality: 'no_contact' };
    }
    return { ok: true, bpm: bpm, rrMs: rrMs, energyKj: energyKj, contact: contact, quality: 'valid' };
  }

  function detectCapabilities(nav, isSecure) {
    var safeNav = nav || (typeof navigator !== 'undefined' ? navigator : null);
    var ua = safeNav && typeof safeNav.userAgent === 'string' ? safeNav.userAgent : '';
    var isIos = /iPad|iPhone|iPod/i.test(ua);
    var isTelegram = /Telegram/i.test(ua) || Boolean(global.Telegram && global.Telegram.WebApp && global.Telegram.WebApp.initData);
    var secure = typeof isSecure === 'boolean' ? isSecure : Boolean(global.isSecureContext !== false);
    var hasBleApi = Boolean(safeNav && safeNav.bluetooth && typeof safeNav.bluetooth.requestDevice === 'function');

    if (!secure) {
      return { bleSupported: false, isIos: isIos, isTelegram: isTelegram, reason: 'insecure_context' };
    }
    if (!hasBleApi) {
      return {
        bleSupported: false,
        isIos: isIos,
        isTelegram: isTelegram,
        reason: isIos ? 'ios_no_web_bluetooth' : (isTelegram ? 'telegram_webview_no_ble' : 'api_unavailable')
      };
    }
    return { bleSupported: true, isIos: isIos, isTelegram: isTelegram, reason: 'ok' };
  }

  function createBleHeartRateAdapter(options) {
    var opts = options || {};
    var nav = opts.navigator || (typeof navigator !== 'undefined' ? navigator : null);
    var listeners = new Set();
    var device = null;
    var characteristic = null;
    var connected = false;
    var sequence = 0;
    var connectionEpoch = 0;
    var disposed = false;

    function notify(event) {
      listeners.forEach(function (fn) {
        try { fn(event); } catch (_) {}
      });
    }

    function onValueChanged(event) {
      if (disposed || !event || !event.target || !event.target.value) return;
      var parsed = parseHeartRateMeasurement(event.target.value);
      sequence += 1;
      notify({
        type: 'sample',
        sample: {
          schema: 1,
          source: 'ble-hrs',
          connectionEpoch: connectionEpoch,
          sequence: sequence,
          receivedAtMs: Date.now(),
          bpm: parsed.ok ? parsed.bpm : 0,
          rrMs: parsed.ok ? parsed.rrMs : [],
          contact: parsed.ok ? parsed.contact : 'unsupported',
          quality: parsed.ok ? parsed.quality : 'corrupt'
        }
      });
    }

    function onDisconnected() {
      connected = false;
      if (disposed) return;
      notify({ type: 'disconnected', connectionEpoch: connectionEpoch });
    }

    async function attachGatt(targetDevice, epoch) {
      var server = await targetDevice.gatt.connect();
      if (disposed || epoch !== connectionEpoch) {
        try { server.disconnect(); } catch (_) {}
        return false;
      }
      var service = await server.getPrimaryService(HRS_SERVICE_UUID);
      if (disposed || epoch !== connectionEpoch) return false;
      var char = await service.getCharacteristic(HRS_MEASUREMENT_UUID);
      if (disposed || epoch !== connectionEpoch) return false;
      characteristic = char;
      characteristic.addEventListener('characteristicvaluechanged', onValueChanged);
      await characteristic.startNotifications();
      if (disposed || epoch !== connectionEpoch) {
        try { await characteristic.stopNotifications(); } catch (_) {}
        return false;
      }
      connected = true;
      notify({ type: 'connected', connectionEpoch: epoch, source: 'ble-hrs' });
      return true;
    }

    async function connectFromUserGesture() {
      if (disposed) return { ok: false, reason: 'disposed' };
      var caps = detectCapabilities(nav);
      if (!caps.bleSupported) return { ok: false, reason: caps.reason };
      connectionEpoch += 1;
      var epoch = connectionEpoch;
      try {
        var reqDevice = await nav.bluetooth.requestDevice({
          filters: [{ services: [HRS_SERVICE_UUID] }]
        });
        if (disposed || epoch !== connectionEpoch) return { ok: false, reason: 'cancelled' };
        await cleanupDevice(false);
        device = reqDevice;
        device.addEventListener('gattserverdisconnected', onDisconnected);
        var attached = await attachGatt(device, epoch);
        return attached ? { ok: true, connectionEpoch: epoch } : { ok: false, reason: 'superseded' };
      } catch (err) {
        if (err && (err.name === 'NotFoundError' || err.name === 'AbortError')) {
          return { ok: false, reason: 'cancelled' };
        }
        return { ok: false, reason: 'connect_failed', message: String(err && err.message || err) };
      }
    }

    async function reconnect() {
      if (disposed || !device || !device.gatt) return { ok: false, reason: 'no_device' };
      connectionEpoch += 1;
      var epoch = connectionEpoch;
      try {
        var attached = await attachGatt(device, epoch);
        return attached ? { ok: true, connectionEpoch: epoch } : { ok: false, reason: 'superseded' };
      } catch (err) {
        return { ok: false, reason: 'reconnect_failed', message: String(err && err.message || err) };
      }
    }

    async function cleanupDevice(forgetDevice) {
      if (characteristic) {
        try { characteristic.removeEventListener('characteristicvaluechanged', onValueChanged); } catch (_) {}
        try { if (connected) await characteristic.stopNotifications(); } catch (_) {}
        characteristic = null;
      }
      if (device) {
        try { device.removeEventListener('gattserverdisconnected', onDisconnected); } catch (_) {}
        try { if (device.gatt && device.gatt.connected) device.gatt.disconnect(); } catch (_) {}
        if (forgetDevice) device = null;
      }
      connected = false;
    }

    return {
      source: 'ble-hrs',
      capabilities: function () { return detectCapabilities(nav); },
      connectFromUserGesture: connectFromUserGesture,
      reconnect: reconnect,
      subscribe: function (fn) {
        listeners.add(fn);
        return function () { listeners.delete(fn); };
      },
      disconnect: function () {
        connectionEpoch += 1;
        return cleanupDevice(false);
      },
      forget: function () {
        connectionEpoch += 1;
        return cleanupDevice(true);
      },
      dispose: function () {
        disposed = true;
        connectionEpoch += 1;
        listeners.clear();
        return cleanupDevice(true);
      }
    };
  }

  function createSyntheticHeartRateAdapter() {
    var listeners = new Set();
    var timerId = 0;
    var connectionEpoch = 0;
    var sequence = 0;
    var step = 0;
    var disposed = false;

    function notify(event) {
      listeners.forEach(function (fn) {
        try { fn(event); } catch (_) {}
      });
    }

    function stopTimer() {
      if (timerId) {
        clearInterval(timerId);
        timerId = 0;
      }
    }

    function emitSample() {
      if (disposed || !timerId) return;
      step += 1;
      // Realistic steady-state interval oscillation between ~118 and ~156 BPM (preview only)
      var bpm = Math.round(136 + Math.sin(step * 0.24) * 18 + Math.cos(step * 0.65) * 3);
      sequence += 1;
      notify({
        type: 'sample',
        sample: {
          schema: 1,
          source: 'synthetic-demo',
          connectionEpoch: connectionEpoch,
          sequence: sequence,
          receivedAtMs: Date.now(),
          bpm: bpm,
          rrMs: [Math.round(60000 / bpm)],
          contact: 'detected',
          quality: 'valid'
        }
      });
    }

    return {
      source: 'synthetic-demo',
      capabilities: function () { return { bleSupported: true, isSynthetic: true, reason: 'demo' }; },
      connectFromUserGesture: async function () {
        if (disposed) return { ok: false, reason: 'disposed' };
        stopTimer();
        connectionEpoch += 1;
        step = 0;
        notify({ type: 'connected', connectionEpoch: connectionEpoch, source: 'synthetic-demo' });
        timerId = setInterval(emitSample, 1000);
        emitSample();
        return { ok: true, connectionEpoch: connectionEpoch };
      },
      reconnect: async function () {
        return { ok: false, reason: 'not_applicable' };
      },
      subscribe: function (fn) {
        listeners.add(fn);
        return function () { listeners.delete(fn); };
      },
      disconnect: async function () {
        connectionEpoch += 1;
        stopTimer();
        notify({ type: 'disconnected', connectionEpoch: connectionEpoch });
      },
      forget: async function () {
        connectionEpoch += 1;
        stopTimer();
      },
      dispose: async function () {
        disposed = true;
        connectionEpoch += 1;
        stopTimer();
        listeners.clear();
      }
    };
  }

  global.CINDYBluetoothHrAdapterV1 = Object.freeze({
    HRS_SERVICE_UUID: HRS_SERVICE_UUID,
    HRS_MEASUREMENT_UUID: HRS_MEASUREMENT_UUID,
    parseHeartRateMeasurement: parseHeartRateMeasurement,
    detectCapabilities: detectCapabilities,
    createBleHeartRateAdapter: createBleHeartRateAdapter,
    createSyntheticHeartRateAdapter: createSyntheticHeartRateAdapter
  });
})(typeof window !== 'undefined' ? window : globalThis);
