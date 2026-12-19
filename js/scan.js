/* Camera scanner: reads a QR and records attendance automatically */
(function () {
  'use strict';
  const {
    sb, $, $$, escapeHtml, fmtTime12, fmtDate, todayInTz, nowTimeInTz,
    currentPeriod, modeHint, toast, initAuth
  } = App;

  const COOLDOWN_MS = 4000;   // ignore the same QR for this long after a scan
  const RESET_MS = 5000;      // result panel goes back to "Ready" after this long

  let settings = null;
  let scanner = null;
  let running = false;
  let busy = false;
  let lastText = '';
  let lastAt = 0;
  let resetTimer = null;
  let audioCtx = null;
  const recent = [];
  const counts = { AM: 0, PM: 0 };

  initAuth(init);

  async function init() {
    await loadSettings();
    renderMode();
    tickClock();
    setInterval(tickClock, 1000);
    await loadCounts();
    await listCameras();
    startScanner();   // auto-start; the browser will ask for camera permission
  }

  // ---------- settings / AM-PM mode ----------
  async function loadSettings() {
    const { data, error } = await sb.from('settings').select('*').eq('id', 1).single();
    if (error) {
      toast('Could not load settings: ' + error.message, 'error');
      settings = { mode: 'auto', cutoff: '12:00:00', timezone: 'Asia/Manila' };
      return;
    }
    settings = data;
  }

  function renderMode() {
    $$('#modeSeg button').forEach((b) => b.classList.toggle('active', b.dataset.mode === settings.mode));
    $('#modeHint').textContent = modeHint(settings);
  }

  $('#modeSeg').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-mode]');
    if (!btn || btn.dataset.mode === settings.mode) return;
    const { data, error } = await sb.from('settings').update({ mode: btn.dataset.mode }).eq('id', 1).select().single();
    if (error) { toast('Could not change mode: ' + error.message, 'error'); return; }
    settings = data;
    renderMode();
    tickClock();
    toast('Mode set to ' + (settings.mode === 'auto' ? 'Auto' : settings.mode), 'success', 1800);
  });

  function tickClock() {
    if (!settings) return;
    const t = nowTimeInTz(settings.timezone);       // 24h 'HH:MM:SS'
    $('#clock').textContent = fmtTime12(t);
    $('#clockDate').textContent = fmtDate(todayInTz(settings.timezone)) + '  ·  ' + settings.timezone;
    const p = currentPeriod(settings, t);
    const pill = $('#periodPill');
    pill.textContent = p;
    pill.className = 'period-pill ' + p;
  }

  async function loadCounts() {
    const day = todayInTz(settings.timezone);
    for (const p of ['AM', 'PM']) {
      const { count } = await sb.from('attendance')
        .select('id', { count: 'exact', head: true })
        .eq('scan_date', day).eq('period', p);
      counts[p] = count || 0;
    }
    renderCounts();
  }
  function renderCounts() {
    $('#cntAm').textContent = counts.AM;
    $('#cntPm').textContent = counts.PM;
  }

  // ---------- camera ----------
  async function listCameras() {
    const sel = $('#cameraSelect');
    sel.innerHTML = '<option value="">Default camera</option>';
    try {
      const cams = await Html5Qrcode.getCameras();
      cams.forEach((c, i) => {
        const o = document.createElement('option');
        o.value = c.id;
        o.textContent = c.label || 'Camera ' + (i + 1);
        sel.appendChild(o);
      });
      const back = cams.find((c) => /back|rear|environment/i.test(c.label));
      if (back) sel.value = back.id;
    } catch (err) {
      /* permission not granted yet - the Start button will ask again */
    }
  }

  async function startScanner() {
    const msg = $('#camMsg');
    msg.textContent = '';
    try {
      if (!scanner) {
        scanner = new Html5Qrcode('reader', {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false
        });
      }
      if (running) await stopScanner();

      const deviceId = $('#cameraSelect').value;
      await scanner.start(
        deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: (w, h) => {
            const s = Math.floor(Math.min(w, h) * 0.7);
            return { width: s, height: s };
          }
        },
        onScan,
        () => {}
      );
      running = true;
      $('#camToggle').textContent = 'Stop camera';
      if ($('#cameraSelect').options.length <= 1) listCameras();
    } catch (err) {
      running = false;
      $('#camToggle').textContent = 'Start camera';
      const name = (err && (err.name || err.message || String(err))) + '';
      if (/NotAllowed|Permission/i.test(name)) {
        msg.textContent = 'Camera permission was denied. Allow camera access in your browser settings, then press Start camera.';
      } else if (/NotFound|no camera/i.test(name)) {
        msg.textContent = 'No camera was found on this device.';
      } else if (!window.isSecureContext) {
        msg.textContent = 'Camera access needs HTTPS (or localhost). Open this page over a secure connection.';
      } else {
        msg.textContent = 'Could not start the camera: ' + name;
      }
    }
  }

  async function stopScanner() {
    if (scanner && running) {
      try { await scanner.stop(); } catch (e) { /* already stopped */ }
    }
    running = false;
    $('#camToggle').textContent = 'Start camera';
  }

  $('#camToggle').addEventListener('click', () => {
    ensureAudio();
    if (running) stopScanner(); else startScanner();
  });
  $('#cameraSelect').addEventListener('change', () => { if (running) startScanner(); });

  // ---------- scanning ----------
  async function onScan(text) {
    const now = Date.now();
    if (busy) return;
    if (text === lastText && now - lastAt < COOLDOWN_MS) return;
    lastText = text;
    lastAt = now;

    if (!text.startsWith(QRHelper.PREFIX)) return showResult({ status: 'invalid' });
    const token = text.slice(QRHelper.PREFIX.length).trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) {
      return showResult({ status: 'invalid' });
    }

    busy = true;
    try {
      const { data, error } = await sb.rpc('record_attendance', { p_token: token });
      if (error) throw error;
      showResult(data);
    } catch (err) {
      showResult({ status: 'error', message: err.message });
    } finally {
      busy = false;
    }
  }

  $('#manualForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    ensureAudio();
    const id = $('#manualId').value.trim();
    if (!id || busy) return;
    busy = true;
    try {
      const { data, error } = await sb.rpc('record_attendance_manual', { p_student_id: id });
      if (error) throw error;
      showResult(data);
      if (data.status === 'ok' || data.status === 'duplicate') $('#manualId').value = '';
    } catch (err) {
      showResult({ status: 'error', message: err.message });
    } finally {
      busy = false;
    }
  });

  // ---------- feedback ----------
  function showResult(r) {
    const box = $('#result');
    const icon = $('#resIcon');
    const title = $('#resTitle');
    const name = $('#resName');
    const meta = $('#resMeta');
    clearTimeout(resetTimer);

    if (r.status === 'ok') {
      box.className = 'result ok';
      icon.textContent = '✓';
      title.textContent = `Recorded · ${r.period}`;
      name.textContent = r.full_name;
      meta.textContent = `${r.student_id} · ${r.course} · ${r.year_level}${r.section ? ' ' + r.section : ''} · ${fmtTime12(r.scan_time)}`;
      counts[r.period] += 1;
      renderCounts();
      beep('ok');
    } else if (r.status === 'duplicate') {
      box.className = 'result dup';
      icon.textContent = '!';
      title.textContent = `Already recorded · ${r.period}`;
      name.textContent = r.full_name;
      meta.textContent = `${r.student_id} · first scanned at ${fmtTime12(r.scan_time)}`;
      beep('warn');
    } else {
      box.className = 'result bad';
      icon.textContent = '✕';
      if (r.status === 'invalid') {
        title.textContent = 'Not recognized';
        name.textContent = 'This QR / ID is not registered';
        meta.textContent = '';
      } else if (r.status === 'unauthorized') {
        title.textContent = 'Not allowed';
        name.textContent = 'Your account cannot record attendance';
        meta.textContent = '';
      } else {
        title.textContent = 'Error';
        name.textContent = 'Could not record attendance';
        meta.textContent = r.message || '';
      }
      beep('bad');
    }

    pushRecent(r);
    resetTimer = setTimeout(resetResult, RESET_MS);
  }

  function resetResult() {
    $('#result').className = 'result';
    $('#resIcon').textContent = '▦';
    $('#resTitle').textContent = 'Ready';
    $('#resName').textContent = "Point a student's QR at the camera";
    $('#resMeta').textContent = '';
  }

  function pushRecent(r) {
    if (r.status !== 'ok' && r.status !== 'duplicate' && r.status !== 'invalid') return;
    recent.unshift(r);
    if (recent.length > 15) recent.pop();
    $('#recent').innerHTML = recent.map((x) => {
      if (x.status === 'invalid') {
        return `<li><div class="who"><b><span class="dot bad"></span>Unrecognized code</b></div><span class="muted small">—</span></li>`;
      }
      const cls = x.status === 'ok' ? '' : 'dup';
      const note = x.status === 'ok' ? fmtTime12(x.scan_time) : 'duplicate';
      return `<li>
        <div class="who"><b><span class="dot ${cls}"></span>${escapeHtml(x.full_name)}</b>
          <span class="muted small">${escapeHtml(x.student_id)} · ${escapeHtml(x.course)}${x.section ? ' · ' + escapeHtml(x.section) : ''}</span></div>
        <div style="text-align:right"><span class="badge ${x.period}">${x.period}</span>
          <div class="muted small">${escapeHtml(note)}</div></div>
      </li>`;
    }).join('');
  }

  function ensureAudio() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) { /* audio not available */ }
  }

  function beep(kind) {
    try {
      ensureAudio();
      if (!audioCtx) return;
      const seq = kind === 'ok' ? [[880, 0.12]] : kind === 'warn' ? [[520, 0.12], [520, 0.12]] : [[220, 0.25]];
      let t = audioCtx.currentTime;
      seq.forEach(([freq, dur]) => {
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = 'sine';
        o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g).connect(audioCtx.destination);
        o.start(t);
        o.stop(t + dur + 0.02);
        t += dur + 0.08;
      });
    } catch (e) { /* ignore */ }
  }

  window.addEventListener('beforeunload', () => { if (running) scanner.stop().catch(() => {}); });
})();
