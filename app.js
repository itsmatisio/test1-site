(function () {
  var STORAGE_KEY = 'browser_tester_sample';
  var activeStreamTimer = null;
  var activeObjectUrl = null;

  var state = {
    env: [],
    display: [],
    features: [],
    mediaImages: [],
    videoCodecs: [],
    audioCodecs: [],
    permissions: [],
    benchmark: {
      jsMs: null,
      domMs: null,
      fps: null
    },
    filter: 'all'
  };

  function byId(id) {
    return document.getElementById ? document.getElementById(id) : null;
  }

  function safeRun(fn, fallback) {
    try {
      return fn();
    } catch (e) {
      return fallback;
    }
  }

  function nowMs() {
    if (window.performance && typeof window.performance.now === 'function') {
      return window.performance.now();
    }
    return new Date().getTime();
  }

  function addEvent(node, type, handler) {
    if (!node) return;
    if (node.addEventListener) {
      node.addEventListener(type, handler, false);
    } else if (node.attachEvent) {
      node.attachEvent('on' + type, handler);
    } else {
      node['on' + type] = handler;
    }
  }

  function clearNode(node) {
    if (!node) return;
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function setText(node, text) {
    if (!node) return;
    if (typeof node.textContent !== 'undefined') {
      node.textContent = text;
    } else {
      node.innerText = text;
    }
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (typeof text === 'string' && text !== '') {
      setText(node, text);
    }
    return node;
  }

  function addClass(node, cls) {
    if (!node) return;
    var current = node.className || '';
    if ((' ' + current + ' ').indexOf(' ' + cls + ' ') === -1) {
      node.className = current ? current + ' ' + cls : cls;
    }
  }

  function removeClass(node, cls) {
    if (!node || !node.className) return;
    var parts = node.className.split(/\s+/);
    var kept = [];
    for (var i = 0; i < parts.length; i += 1) {
      if (parts[i] && parts[i] !== cls) kept.push(parts[i]);
    }
    node.className = kept.join(' ');
  }

  function getViewportSize() {
    var w = window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || (document.body && document.body.clientWidth) || 0;
    var h = window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || (document.body && document.body.clientHeight) || 0;
    return { width: w, height: h };
  }

  function inspectWebGL() {
    return safeRun(function () {
      var canvas = document.createElement('canvas');
      if (!canvas || !canvas.getContext) {
        return { supported: false, label: 'Brak wsparcia Canvas/WebGL' };
      }
      var gl = canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      if (!gl) {
        return { supported: false, label: 'Brak wsparcia WebGL' };
      }
      var version = (window.WebGL2RenderingContext && gl instanceof window.WebGL2RenderingContext) ? 'WebGL 2.0' : 'WebGL 1.0';
      var debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      var renderer = debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      return { supported: true, label: version + ' (' + renderer + ')' };
    }, { supported: false, label: 'Brak wsparcia WebGL' });
  }

  function testWebStorage(storageName) {
    return safeRun(function () {
      var storage = window[storageName];
      if (!storage) return false;
      var probeKey = '__browser_probe__';
      storage.setItem(probeKey, '1');
      var ok = storage.getItem(probeKey) === '1';
      storage.removeItem(probeKey);
      return ok;
    }, false);
  }

  function detectCompatibilityEra() {
    if (!document.getElementById) return 'Klasyczna (lata 90. / przed DOM)';
    if (!window.XMLHttpRequest && !window.JSON) return 'Starsza (IE 5–6 / wczesne lata 2000.)';
    if (!document.addEventListener || !window.JSON) return 'Starsza (IE 7–8 / ES3)';
    if (!window.fetch || !window.Promise) return 'Przejściowa (IE 9–11 / wczesny HTML5)';
    return 'Nowoczesna (ES6+ / HTML5)';
  }

  function collectEnvironmentInfo() {
    var uaData = navigator.userAgentData;
    var browserLabel = navigator.userAgent || (navigator.appName + ' ' + navigator.appVersion);
    if (uaData && uaData.brands && uaData.brands.length) {
      var brands = [];
      for (var i = 0; i < uaData.brands.length; i += 1) {
        brands.push(uaData.brands[i].brand + ' ' + uaData.brands[i].version);
      }
      browserLabel = brands.join(', ');
    }

    var platform = (uaData && uaData.platform) ? uaData.platform : (navigator.platform || 'Nieznana');
    var cores = navigator.hardwareConcurrency ? (navigator.hardwareConcurrency + ' wątki') : 'Brak danych';
    var memory = navigator.deviceMemory ? ('~' + navigator.deviceMemory + ' GB') : 'Brak danych';
    var timezone = safeRun(function () {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    }, 'Nieznana');
    var secureCtx = (typeof window.isSecureContext === 'boolean')
      ? (window.isSecureContext ? 'Tak' : 'Nie')
      : (window.location.protocol === 'https:' ? 'Tak' : 'Nie (stary silnik)');

    state.env = [
      { label: 'Generacja przeglądarki', value: detectCompatibilityEra() },
      { label: 'Przeglądarka / UA', value: browserLabel, mono: true },
      { label: 'Platforma', value: platform },
      { label: 'Język główny', value: navigator.language || navigator.userLanguage || 'Brak danych' },
      { label: 'Strefa czasowa', value: timezone },
      { label: 'Rdzenie CPU', value: cores },
      { label: 'Pamięć RAM (przybliżona)', value: memory },
      { label: 'Obsługa Cookies', value: navigator.cookieEnabled ? 'Włączone' : 'Wyłączone / brak danych' },
      { label: 'Kontekst bezpieczny (HTTPS/localhost)', value: secureCtx }
    ];
  }

  function collectDisplayInfo() {
    var webgl = inspectWebGL();
    var vp = getViewportSize();
    var darkPref = (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'Ciemny' : 'Jasny / domyślny';
    var reducedMotion = (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'Tak' : 'Nie';
    var touchPoints = (typeof navigator.maxTouchPoints === 'number') ? navigator.maxTouchPoints : 0;
    var scrW = (window.screen && screen.width) ? screen.width : '?';
    var scrH = (window.screen && screen.height) ? screen.height : '?';
    var depth = (window.screen && screen.colorDepth) ? (screen.colorDepth + ' bit') : 'Brak danych';

    state.display = [
      { label: 'Rozdzielczość ekranu', value: scrW + ' × ' + scrH + ' px' },
      { label: 'Okno przeglądarki (Viewport)', value: vp.width + ' × ' + vp.height + ' px' },
      { label: 'Skala pikseli (DPR)', value: (window.devicePixelRatio || 1) + 'x' },
      { label: 'Głębia kolorów', value: depth },
      { label: 'Preferowany motyw systemu', value: darkPref },
      { label: 'Redukcja animacji', value: reducedMotion },
      { label: 'Punkty dotyku', value: touchPoints > 0 ? ('Tak (' + touchPoints + ')') : 'Brak / mysz' },
      { label: 'Akceleracja WebGL', value: webgl.label, mono: true }
    ];
  }

  var FEATURE_CHECKS = [
    {
      name: 'LocalStorage',
      description: 'Trwały zapis danych klucz–wartość po stronie klienta.',
      check: function () { return testWebStorage('localStorage'); }
    },
    {
      name: 'SessionStorage',
      description: 'Tymczasowy zapis danych dla bieżącej karty przeglądarki.',
      check: function () { return testWebStorage('sessionStorage'); }
    },
    {
      name: 'IndexedDB',
      description: 'Lokalna baza danych NoSQL do większych zbiorów danych.',
      check: function () { return 'indexedDB' in window && window.indexedDB !== null; }
    },
    {
      name: 'Fetch API',
      description: 'Nowoczesny interfejs do wykonywania zapytań sieciowych HTTP.',
      check: function () { return typeof window.fetch === 'function'; }
    },
    {
      name: 'XMLHttpRequest (AJAX)',
      description: 'Klasyczne zapytania HTTP w tle (IE 7+, starsze wersje używały ActiveX).',
      check: function () { return typeof window.XMLHttpRequest === 'function' || typeof window.XMLHttpRequest === 'object'; }
    },
    {
      name: 'WebSockets',
      description: 'Dwukierunkowa komunikacja w czasie rzeczywistym z serwerem.',
      check: function () { return typeof window.WebSocket === 'function'; }
    },
    {
      name: 'Service Worker',
      description: 'Obsługa trybu offline i powiadomień w tle (wymaga HTTPS/localhost).',
      check: function () { return 'serviceWorker' in navigator; }
    },
    {
      name: 'WebAssembly (Wasm)',
      description: 'Uruchamianie kodu binarnego o wysokiej wydajności w przeglądarce.',
      check: function () { return typeof window.WebAssembly === 'object'; }
    },
    {
      name: 'Canvas 2D',
      description: 'Rysowanie grafiki rastrowej 2D bezpośrednio w elemencie <canvas>.',
      check: function () {
        return safeRun(function () {
          var c = document.createElement('canvas');
          return Boolean(c && c.getContext && c.getContext('2d'));
        }, false);
      }
    },
    {
      name: 'WebGL',
      description: 'Renderowanie grafiki 3D i akceleracja GPU w przeglądarce.',
      check: function () { return inspectWebGL().supported; }
    },
    {
      name: 'HTML5 Video & Audio',
      description: 'Natywne odtwarzanie mediów bez wtyczek typu Flash/QuickTime.',
      check: function () {
        return safeRun(function () {
          var v = document.createElement('video');
          return Boolean(v && typeof v.canPlayType === 'function');
        }, false);
      }
    },
    {
      name: 'Clipboard API',
      description: 'Asynchroniczny dostęp do kopiowania i wklejania ze schowka.',
      check: function () { return Boolean(navigator.clipboard); }
    }
  ];

  function collectFeatureChecks() {
    var list = [];
    for (var i = 0; i < FEATURE_CHECKS.length; i += 1) {
      var item = FEATURE_CHECKS[i];
      list.push({
        name: item.name,
        description: item.description,
        supported: safeRun(item.check, false)
      });
    }
    state.features = list;
  }

  function formatCanPlay(result) {
    if (result === 'probably') return { text: 'Tak (probably)', cls: 'text-bg-success' };
    if (result === 'maybe') return { text: 'Częściowo (maybe)', cls: 'text-bg-warning' };
    return { text: 'Nie / brak wsparcia', cls: 'text-bg-danger' };
  }

  function collectMediaCodecs() {
    var videoEl = safeRun(function () { return document.createElement('video'); }, null);
    var audioEl = safeRun(function () { return document.createElement('audio'); }, null);

    var videoSupportBadge = byId('video-support-badge');
    var audioSupportBadge = byId('audio-support-badge');

    var hasVideo = Boolean(videoEl && typeof videoEl.canPlayType === 'function');
    var hasAudio = Boolean(audioEl && typeof audioEl.canPlayType === 'function');

    if (videoSupportBadge) {
      videoSupportBadge.className = 'badge ' + (hasVideo ? 'text-bg-success' : 'text-bg-danger');
      setText(videoSupportBadge, hasVideo ? 'HTML5 <video> OK' : 'Brak HTML5 <video>');
    }
    if (audioSupportBadge) {
      audioSupportBadge.className = 'badge ' + (hasAudio ? 'text-bg-success' : 'text-bg-danger');
      setText(audioSupportBadge, hasAudio ? 'HTML5 <audio> OK' : 'Brak HTML5 <audio>');
    }

    var videoProbes = [
      { label: 'MP4 (H.264 / AVC)', mime: 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"' },
      { label: 'WebM (VP8)', mime: 'video/webm; codecs="vp8, vorbis"' },
      { label: 'WebM (VP9)', mime: 'video/webm; codecs="vp9"' },
      { label: 'MP4 (AV1)', mime: 'video/mp4; codecs="av01.0.04M.08"' },
      { label: 'Ogg (Theora)', mime: 'video/ogg; codecs="theora"' }
    ];

    var audioProbes = [
      { label: 'WAV (PCM)', mime: 'audio/wav; codecs="1"' },
      { label: 'MP3 (MPEG)', mime: 'audio/mpeg' },
      { label: 'AAC (MP4)', mime: 'audio/mp4; codecs="mp4a.40.2"' },
      { label: 'Ogg (Vorbis)', mime: 'audio/ogg; codecs="vorbis"' },
      { label: 'WebM (Opus)', mime: 'audio/webm; codecs="opus"' }
    ];

    state.videoCodecs = [];
    for (var i = 0; i < videoProbes.length; i += 1) {
      var vRes = hasVideo ? safeRun(function () { return videoEl.canPlayType(videoProbes[i].mime); }, '') : '';
      state.videoCodecs.push({ label: videoProbes[i].label, result: vRes });
    }

    state.audioCodecs = [];
    for (var j = 0; j < audioProbes.length; j += 1) {
      var aRes = hasAudio ? safeRun(function () { return audioEl.canPlayType(audioProbes[j].mime); }, '') : '';
      state.audioCodecs.push({ label: audioProbes[j].label, result: aRes });
    }
  }

  function renderCodecTable(tbodyId, rows) {
    var tbody = byId(tbodyId);
    if (!tbody) return;
    clearNode(tbody);

    for (var i = 0; i < rows.length; i += 1) {
      var tr = el('tr');
      var tdName = el('td', 'small', rows[i].label);
      var tdStatus = el('td');
      var meta = formatCanPlay(rows[i].result);
      tdStatus.appendChild(el('span', 'badge ' + meta.cls, meta.text));
      tr.appendChild(tdName);
      tr.appendChild(tdStatus);
      tbody.appendChild(tr);
    }
  }

  function inspectMediaImages() {
    var probes = [
      { id: 'img-test-gif', statusId: 'status-img-gif', name: 'GIF (animowany)' },
      { id: 'img-test-bmp', statusId: 'status-img-bmp', name: 'BMP' },
      { id: 'img-test-jpg', statusId: 'status-img-jpg', name: 'JPEG' },
      { id: 'img-test-png', statusId: 'status-img-png', name: 'PNG (alfa)' },
      { id: 'img-test-svg', statusId: 'status-img-svg', name: 'SVG' }
    ];

    state.mediaImages = [];

    function updateSummary() {
      var okCount = 0;
      for (var k = 0; k < state.mediaImages.length; k += 1) {
        if (state.mediaImages[k].ok) okCount += 1;
      }
      var summaryNode = byId('media-images-summary');
      if (summaryNode) {
        setText(summaryNode, 'Załadowano poprawnie: ' + okCount + ' / ' + probes.length);
      }
    }

    function applyStatus(entry, imgEl, badgeEl) {
      var loadedOk = Boolean(imgEl && imgEl.complete && (typeof imgEl.naturalWidth === 'undefined' || imgEl.naturalWidth > 0));
      entry.ok = loadedOk;
      if (badgeEl) {
        badgeEl.className = 'badge ' + (loadedOk ? 'text-bg-success' : 'text-bg-danger');
        if (loadedOk) {
          var dims = (imgEl.naturalWidth && imgEl.naturalHeight)
            ? (' (' + imgEl.naturalWidth + '×' + imgEl.naturalHeight + ')')
            : '';
          setText(badgeEl, 'Wyświetlono OK' + dims);
        } else {
          setText(badgeEl, 'Błąd / brak wsparcia');
        }
      }
      updateSummary();
      renderSummary();
    }

    for (var i = 0; i < probes.length; i += 1) {
      (function (probe) {
        var imgEl = byId(probe.id);
        var badgeEl = byId(probe.statusId);
        var entry = { name: probe.name, ok: false };
        state.mediaImages.push(entry);

        if (!imgEl) return;

        if (imgEl.complete) {
          applyStatus(entry, imgEl, badgeEl);
        } else {
          addEvent(imgEl, 'load', function () {
            applyStatus(entry, imgEl, badgeEl);
          });
          addEvent(imgEl, 'error', function () {
            entry.ok = false;
            if (badgeEl) {
              badgeEl.className = 'badge text-bg-danger';
              setText(badgeEl, 'Błąd ładowania');
            }
            updateSummary();
            renderSummary();
          });
        }
      })(probes[i]);
    }
  }

  function collectPermissions(done) {
    var names = [
      { key: 'notifications', label: 'Powiadomienia' },
      { key: 'geolocation', label: 'Geolokalizacja' },
      { key: 'clipboard-read', label: 'Odczyt schowka' },
      { key: 'camera', label: 'Kamera' },
      { key: 'microphone', label: 'Mikrofon' }
    ];

    if (!navigator.permissions || !navigator.permissions.query) {
      state.permissions = [];
      for (var i = 0; i < names.length; i += 1) {
        state.permissions.push({ label: names[i].label, state: 'unsupported' });
      }
      done();
      return;
    }

    state.permissions = [];
    var remaining = names.length;

    function finishOne(index, permState) {
      state.permissions[index] = { label: names[index].label, state: permState };
      remaining -= 1;
      if (remaining === 0) done();
    }

    for (var j = 0; j < names.length; j += 1) {
      (function (idx, permKey) {
        try {
          var p = navigator.permissions.query({ name: permKey });
          if (p && typeof p.then === 'function') {
            p.then(
              function (status) { finishOne(idx, status.state); },
              function () { finishOne(idx, 'unsupported'); }
            );
          } else {
            finishOne(idx, 'unsupported');
          }
        } catch (e) {
          finishOne(idx, 'unsupported');
        }
      })(j, names[j].key);
    }
  }

  function renderKeyValueTable(tbodyId, rows) {
    var tbody = byId(tbodyId);
    if (!tbody) return;
    clearNode(tbody);

    for (var i = 0; i < rows.length; i += 1) {
      var row = rows[i];
      var tr = el('tr');
      var th = el('th', 'fw-normal text-body-secondary w-50 ps-3', row.label);
      var td = el('td', 'pe-3 ' + (row.mono ? 'mono-value' : ''), row.value);
      tr.appendChild(th);
      tr.appendChild(td);
      tbody.appendChild(tr);
    }
  }

  function renderOnlineBadge() {
    var badge = byId('online-badge');
    var online = (typeof navigator.onLine === 'boolean') ? navigator.onLine : true;
    if (badge) {
      badge.className = 'badge ' + (online ? 'text-bg-success' : 'text-bg-danger');
      setText(badge, online ? 'Online' : 'Offline');
    }
    var vp = getViewportSize();
    setText(byId('viewport-badge'), vp.width + '×' + vp.height);
  }

  function renderFeatures() {
    var grid = byId('features-grid');
    if (!grid) return;
    clearNode(grid);

    var filtered = [];
    for (var i = 0; i < state.features.length; i += 1) {
      var f = state.features[i];
      if (state.filter === 'pass' && !f.supported) continue;
      if (state.filter === 'fail' && f.supported) continue;
      filtered.push(f);
    }

    if (filtered.length === 0) {
      grid.appendChild(el('div', 'col-12 text-center text-body-secondary py-3', 'Brak wyników dla wybranego filtra.'));
      return;
    }

    for (var j = 0; j < filtered.length; j += 1) {
      var feature = filtered[j];
      var col = el('div', 'col-sm-6 col-xl-4');
      var card = el('div', 'card h-100 feature-card');
      var body = el('div', 'card-body d-flex flex-column justify-content-between gap-2');

      var header = el('div', 'd-flex justify-content-between align-items-start gap-2');
      var title = el('h3', 'h6 mb-0', feature.name);
      var badge = el(
        'span',
        'badge ' + (feature.supported ? 'text-bg-success' : 'text-bg-danger'),
        feature.supported ? 'Obsługiwane' : 'Brak wsparcia'
      );
      header.appendChild(title);
      header.appendChild(badge);

      var desc = el('p', 'small text-body-secondary mb-0', feature.description);
      body.appendChild(header);
      body.appendChild(desc);
      card.appendChild(body);
      col.appendChild(card);
      grid.appendChild(col);
    }
  }

  function renderPermissions() {
    var list = byId('permissions-list');
    if (!list) return;
    clearNode(list);

    var badgeMap = {
      granted: { cls: 'text-bg-success', text: 'Przyznane' },
      prompt: { cls: 'text-bg-warning', text: 'Zapyta przed użyciem' },
      denied: { cls: 'text-bg-danger', text: 'Zablokowane' },
      unsupported: { cls: 'text-bg-secondary', text: 'Nieobsługiwane / brak danych' }
    };

    for (var i = 0; i < state.permissions.length; i += 1) {
      var perm = state.permissions[i];
      var li = el('li', 'list-group-item d-flex justify-content-between align-items-center px-0');
      var label = el('span', '', perm.label);
      var meta = badgeMap[perm.state] || badgeMap.unsupported;
      var badge = el('span', 'badge ' + meta.cls, meta.text);
      li.appendChild(label);
      li.appendChild(badge);
      list.appendChild(li);
    }
  }

  function renderSummary() {
    var passedFeatures = 0;
    for (var i = 0; i < state.features.length; i += 1) {
      if (state.features[i].supported) passedFeatures += 1;
    }
    var failedFeatures = state.features.length - passedFeatures;

    var passedImages = 0;
    for (var j = 0; j < state.mediaImages.length; j += 1) {
      if (state.mediaImages[j].ok) passedImages += 1;
    }
    var failedImages = state.mediaImages.length - passedImages;

    var deniedPerms = 0;
    var warnPerms = 0;
    for (var k = 0; k < state.permissions.length; k += 1) {
      if (state.permissions[k].state === 'denied') deniedPerms += 1;
      if (state.permissions[k].state === 'prompt') warnPerms += 1;
    }
    var insecureWarn = (window.isSecureContext === false || window.location.protocol === 'http:') ? 1 : 0;

    setText(byId('summary-passed'), String(passedFeatures + passedImages));
    setText(byId('summary-warn'), String(warnPerms + insecureWarn));
    setText(byId('summary-failed'), String(failedFeatures + failedImages + deniedPerms));
  }

  function measureFPS(durationMs, callback) {
    if (!window.requestAnimationFrame) {
      callback(null);
      return;
    }
    var frames = 0;
    var start = nowMs();

    function tick() {
      frames += 1;
      var elapsed = nowMs() - start;
      if (elapsed >= durationMs) {
        callback(Math.round((frames * 1000) / elapsed));
        return;
      }
      window.requestAnimationFrame(tick);
    }

    window.requestAnimationFrame(tick);
  }

  function runBenchmark() {
    var btn = byId('benchmark-btn');
    var progressWrap = byId('benchmark-progress-wrap');
    var progressBar = byId('benchmark-progress');
    var note = byId('bench-note');

    btn.disabled = true;
    removeClass(progressWrap, 'd-none');
    progressBar.style.width = '20%';
    setText(note, 'Trwa test obliczeń JavaScript...');

    setTimeout(function () {
      // 1. Test obliczeń JS (zgodny z ES3)
      var jsStart = nowMs();
      var arr = [];
      for (var i = 0; i < 30000; i += 1) {
        arr.push({ id: i, val: (i * 7919) % 10000 });
      }
      arr.sort(function (a, b) { return a.val - b.val; });
      if (window.JSON && window.JSON.stringify && window.JSON.parse) {
        var serialized = window.JSON.stringify(arr.slice(0, 1500));
        window.JSON.parse(serialized);
      }
      var jsMs = Math.round((nowMs() - jsStart) * 10) / 10;

      setText(byId('bench-js'), jsMs + ' ms');
      progressBar.style.width = '55%';
      setText(note, 'Trwa test manipulacji DOM...');

      setTimeout(function () {
        // 2. Test DOM
        var domStart = nowMs();
        var sandbox = document.createElement('div');
        sandbox.style.position = 'absolute';
        sandbox.style.left = '-9999px';
        sandbox.style.visibility = 'hidden';
        for (var j = 0; j < 1000; j += 1) {
          var item = document.createElement('span');
          setText(item, 'node-' + j);
          sandbox.appendChild(item);
        }
        document.body.appendChild(sandbox);
        var dummy = sandbox.offsetHeight;
        if (sandbox.parentNode) sandbox.parentNode.removeChild(sandbox);
        var domMs = Math.round((nowMs() - domStart) * 10) / 10 + (dummy < 0 ? 0 : 0);

        setText(byId('bench-dom'), domMs + ' ms');
        progressBar.style.width = '75%';
        setText(note, 'Trwa pomiar FPS (~750 ms)...');

        measureFPS(750, function (fps) {
          setText(byId('bench-fps'), fps !== null ? (fps + ' FPS') : 'Brak rAF');
          progressBar.style.width = '100%';
          state.benchmark = { jsMs: jsMs, domMs: domMs, fps: fps };
          setText(note, 'Benchmark zakończony. Niższy czas (ms) i wyższe FPS oznaczają lepszą wydajność.');

          setTimeout(function () {
            addClass(progressWrap, 'd-none');
            progressBar.style.width = '0%';
            btn.disabled = false;
          }, 350);
        });
      }, 30);
    }, 30);
  }

  function startCanvasVideoStream() {
    var video = byId('video-player');
    var note = byId('video-status-note');
    if (!video || !video.canPlayType) {
      setText(note, 'Ta przeglądarka nie obsługuje HTML5 <video>.');
      return;
    }

    var canvas = document.createElement('canvas');
    if (!canvas || !canvas.getContext || typeof canvas.captureStream !== 'function') {
      setText(note, 'Przeglądarka nie obsługuje canvas.captureStream(). Wybierz własny plik wideo obok.');
      return;
    }

    if (activeStreamTimer) {
      clearInterval(activeStreamTimer);
      activeStreamTimer = null;
    }
    if (activeObjectUrl && window.URL && URL.revokeObjectURL) {
      URL.revokeObjectURL(activeObjectUrl);
      activeObjectUrl = null;
    }

    canvas.width = 320;
    canvas.height = 180;
    var ctx = canvas.getContext('2d');
    var frame = 0;

    function drawFrame() {
      frame += 1;
      ctx.fillStyle = '#141923';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Pasy testowe
      var colors = ['#0d6efd', '#198754', '#0dcaf0', '#ffc107', '#dc3545'];
      for (var i = 0; i < colors.length; i += 1) {
        ctx.fillStyle = colors[i];
        ctx.fillRect(i * 64, 0, 64, 24);
      }

      // Ruchomy obiekt
      var x = (frame * 4) % (canvas.width - 40);
      ctx.fillStyle = '#0dcaf0';
      ctx.fillRect(x, 70, 40, 40);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText('TEST VIDEO STREAM', 16, 56);
      ctx.font = '13px monospace';
      ctx.fillText('Klatka: ' + frame, 16, 152);
    }

    drawFrame();
    activeStreamTimer = setInterval(drawFrame, 33);

    try {
      var stream = canvas.captureStream(30);
      video.src = '';
      video.srcObject = stream;
      video.play();
      setText(note, 'Odtwarzanie testowego strumienia wideo wygenerowanego lokalnie w Canvas.');
    } catch (e) {
      setText(note, 'Nie udało się uruchomić strumienia wideo: ' + e.message);
    }
  }

  function bindMediaFileInput() {
    var input = byId('media-file-input');
    var video = byId('video-player');
    var audio = byId('audio-player');
    var note = byId('video-status-note');
    if (!input) return;

    addEvent(input, 'change', function () {
      if (!input.files || !input.files.length) return;
      if (!window.URL || !URL.createObjectURL) {
        setText(note, 'Twoja przeglądarka nie obsługuje URL.createObjectURL dla lokalnych plików.');
        return;
      }

      var file = input.files[0];
      if (activeStreamTimer) {
        clearInterval(activeStreamTimer);
        activeStreamTimer = null;
      }
      if (activeObjectUrl) {
        URL.revokeObjectURL(activeObjectUrl);
      }
      activeObjectUrl = URL.createObjectURL(file);

      if (file.type && file.type.indexOf('audio/') === 0 && audio) {
        audio.src = activeObjectUrl;
        audio.play();
        setText(note, 'Załadowano plik audio do odtwarzacza audio: ' + file.name);
      } else if (file.type && file.type.indexOf('image/') === 0) {
        setText(note, 'Wybrano plik obrazu: ' + file.name + ' (' + Math.round(file.size / 1024) + ' KB).');
      } else if (video) {
        video.srcObject = null;
        video.src = activeObjectUrl;
        video.play();
        setText(note, 'Załadowano plik wideo: ' + file.name);
      }
    });
  }

  function exportReport() {
    if (!window.JSON || !window.JSON.stringify) {
      window.alert('Twoja przeglądarka nie obsługuje JSON.stringify.');
      return;
    }

    var payload = {
      generatedAt: new Date().toUTCString(),
      environment: state.env,
      display: state.display,
      mediaImages: state.mediaImages,
      videoCodecs: state.videoCodecs,
      audioCodecs: state.audioCodecs,
      features: state.features,
      permissions: state.permissions,
      benchmark: state.benchmark
    };

    var jsonText = window.JSON.stringify(payload, null, 2);

    if (window.Blob && window.URL && URL.createObjectURL) {
      var blob = new Blob([jsonText], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var link = document.createElement('a');
      link.href = url;
      link.download = 'raport-przegladarki-' + new Date().getTime() + '.json';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      return;
    }

    var wrap = byId('json-fallback-wrap');
    var out = byId('json-fallback-output');
    if (wrap && out) {
      removeClass(wrap, 'd-none');
      out.value = jsonText;
    }
  }

  function setInteractiveStatus(message, variant) {
    var box = byId('interactive-status');
    if (!box) return;
    box.className = 'alert alert-' + (variant || 'secondary') + ' mt-3 mb-0 py-2 small';
    setText(box, message);
  }

  function bindInteractiveTests() {
    var input = byId('storage-input');

    addEvent(byId('storage-save-btn'), 'click', function () {
      try {
        if (!window.localStorage) {
          setInteractiveStatus('localStorage nie jest obsługiwane przez tę przeglądarkę.', 'warning');
          return;
        }
        var value = input.value;
        window.localStorage.setItem(STORAGE_KEY, value);
        var readBack = window.localStorage.getItem(STORAGE_KEY);
        if (readBack === value) {
          setInteractiveStatus('Zapisano i odczytano z localStorage: "' + readBack + '"', 'success');
        } else {
          setInteractiveStatus('Zapisano wartość, ale odczyt zwrócił inną treść.', 'warning');
        }
      } catch (err) {
        setInteractiveStatus('Błąd localStorage: ' + err.message, 'danger');
      }
    });

    addEvent(byId('storage-clear-btn'), 'click', function () {
      try {
        if (!window.localStorage) return;
        window.localStorage.removeItem(STORAGE_KEY);
        setInteractiveStatus('Wpis testowy został usunięty z localStorage.', 'info');
      } catch (err) {
        setInteractiveStatus('Nie udało się wyczyścić localStorage: ' + err.message, 'danger');
      }
    });

    addEvent(byId('clipboard-test-btn'), 'click', function () {
      if (!navigator.clipboard || !navigator.clipboard.writeText) {
        setInteractiveStatus('Clipboard API jest niedostępne w tym kontekście (wymaga HTTPS lub localhost).', 'warning');
        return;
      }
      navigator.clipboard.writeText(input.value).then(
        function () {
          setInteractiveStatus('Skopiowano do schowka: "' + input.value + '"', 'success');
        },
        function (err) {
          setInteractiveStatus('Odmowa lub błąd kopiowania: ' + err.message, 'danger');
        }
      );
    });
  }

  function bindThemeToggle() {
    var btn = byId('theme-toggle');
    var icon = byId('theme-icon');
    var root = document.documentElement;

    addEvent(btn, 'click', function () {
      var current = root.getAttribute('data-bs-theme');
      var next = current === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-bs-theme', next);
      if (icon) {
        icon.className = next === 'dark' ? 'bi bi-sun' : 'bi bi-moon-stars';
      }
    });
  }

  function bindFilters() {
    if (!document.querySelectorAll) return;
    var buttons = document.querySelectorAll('[data-filter]');
    for (var i = 0; i < buttons.length; i += 1) {
      (function (btn) {
        addEvent(btn, 'click', function () {
          for (var j = 0; j < buttons.length; j += 1) {
            removeClass(buttons[j], 'active');
          }
          addClass(btn, 'active');
          state.filter = btn.getAttribute('data-filter');
          renderFeatures();
        });
      })(buttons[i]);
    }
  }

  function runAllDiagnostics() {
    collectEnvironmentInfo();
    collectDisplayInfo();
    collectFeatureChecks();
    collectMediaCodecs();
    inspectMediaImages();

    renderOnlineBadge();
    renderKeyValueTable('env-table-body', state.env);
    renderKeyValueTable('display-table-body', state.display);
    renderCodecTable('video-codecs-body', state.videoCodecs);
    renderCodecTable('audio-codecs-body', state.audioCodecs);
    renderFeatures();

    collectPermissions(function () {
      renderPermissions();
      renderSummary();
    });
  }

  function init() {
    bindThemeToggle();
    bindFilters();
    bindInteractiveTests();
    bindMediaFileInput();

    addEvent(byId('run-all-btn'), 'click', runAllDiagnostics);
    addEvent(byId('benchmark-btn'), 'click', runBenchmark);
    addEvent(byId('export-btn'), 'click', exportReport);
    addEvent(byId('video-stream-btn'), 'click', startCanvasVideoStream);

    addEvent(window, 'resize', function () {
      collectDisplayInfo();
      renderKeyValueTable('display-table-body', state.display);
      renderOnlineBadge();
    });
    addEvent(window, 'online', renderOnlineBadge);
    addEvent(window, 'offline', renderOnlineBadge);

    runAllDiagnostics();
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    init();
  } else {
    addEvent(window, 'load', init);
  }
})();
