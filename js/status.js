/* Student self-service: scan / upload your own QR to see your time in */
(function () {
  'use strict';
  const { sb, $, escapeHtml, fmtTime12, fmtDate, toast } = App;

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let scanner = null;
  let camOn = false;
  let token = null;      // kept in memory only, never stored

  const msg = (t) => { $('#lookupMsg').textContent = t || ''; };

  function getScanner() {
    if (!scanner) {
      scanner = new Html5Qrcode('reader', {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        verbose: false
      });
    }
    return scanner;
  }

  function tokenFromText(text) {
    if (!text || !text.startsWith(QRHelper.PREFIX)) return null;
    const t = text.slice(QRHelper.PREFIX.length).trim();
    return UUID_RE.test(t) ? t : null;
  }

  async function stopCamera() {
    if (scanner && camOn) { try { await scanner.stop(); } catch (e) { /* already stopped */ } }
    camOn = false;
    $('#camBtn').textContent = 'Scan my QR with the camera';
  }

  async function startCamera() {
    msg('');
    try {
      await getScanner().start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: (w, h) => { const s = Math.floor(Math.min(w, h) * 0.7); return { width: s, height: s }; } },
        async (text) => {
          const t = tokenFromText(text);
          if (!t) { msg('That is not an attendance QR code.'); return; }
          await stopCamera();
          lookup(t);
        },
        () => {}
      );
      camOn = true;
      $('#camBtn').textContent = 'Stop camera';
    } catch (err) {
      const name = (err && (err.name || err.message || String(err))) + '';
      if (/NotAllowed|Permission/i.test(name)) msg('Camera permission was denied. Allow camera access, or upload your QR image instead.');
      else if (/NotFound|no camera/i.test(name)) msg('No camera found. Upload your QR image instead.');
      else if (!window.isSecureContext) msg('The camera needs HTTPS. Upload your QR image instead.');
      else msg('Could not start the camera: ' + name);
    }
  }

  $('#camBtn').addEventListener('click', () => { if (camOn) stopCamera(); else startCamera(); });

  $('#qrFile').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    msg('');
    if (camOn) await stopCamera();
    try {
      const text = await getScanner().scanFile(file, false);
      const t = tokenFromText(text);
      if (!t) { msg('That image is not an attendance QR code.'); return; }
      lookup(t);
    } catch (err) {
      msg('Could not read a QR code in that image. Try a clearer picture, or use the camera.');
    }
  });

  async function lookup(t) {
    if (!sb) { msg('The system is not configured yet. Please tell your administrator.'); return; }
    msg('Looking you up…');
    const { data, error } = await sb.rpc('my_attendance', { p_token: t });
    if (error) { msg('Something went wrong: ' + error.message); return; }
    if (!data || data.status !== 'ok') {
      msg('This QR code is not recognized. It may have been replaced. Ask the staff for a new one.');
      return;
    }
    msg('');
    token = t;
    render(data);
  }

  function render(d) {
    $('#stName').textContent = d.full_name;
    $('#stMeta').textContent = `${d.student_id ? 'ID ' + d.student_id : 'No Student ID yet'}  •  ${d.course}  •  ${d.year_level}${d.section ? '  •  Section ' + d.section : ''}`;
    $('#stToday').textContent = '· ' + fmtDate(d.today);

    // group records by date -> { AM: time, PM: time }
    const byDate = new Map();
    d.records.forEach((r) => {
      if (!byDate.has(r.scan_date)) byDate.set(r.scan_date, {});
      byDate.get(r.scan_date)[r.period] = r.scan_time;
    });

    const today = byDate.get(d.today) || {};
    setBox('Am', today.AM);
    setBox('Pm', today.PM);

    const dates = Array.from(byDate.keys()).sort().reverse();
    $('#stHistory').innerHTML = dates.length
      ? dates.map((day) => {
          const row = byDate.get(day);
          const cell = (t) => t ? escapeHtml(fmtTime12(t)) : '<span class="muted">—</span>';
          return `<tr><td>${escapeHtml(fmtDate(day))}</td><td>${cell(row.AM)}</td><td>${cell(row.PM)}</td></tr>`;
        }).join('')
      : '<tr><td colspan="3" class="empty">No attendance recorded yet.</td></tr>';

    $('#pinNote').textContent = d.has_pin
      ? 'A recovery PIN is set. You can change it here.'
      : 'No recovery PIN yet. Set one so you can get a new QR yourself if you lose this one.';
    $('#pinMsg').textContent = '';
    $('#stNote').textContent = `Times are shown in ${d.timezone}. Showing your most recent records.`;
    $('#lookupView').classList.add('hidden');
    $('#resultView').classList.remove('hidden');
  }

  function setBox(which, time) {
    $('#time' + which).textContent = time ? fmtTime12(time) : 'Not yet';
    $('#box' + which).classList.toggle('done', !!time);
  }

  $('#refreshBtn').addEventListener('click', async () => {
    if (!token) return;
    const { data, error } = await sb.rpc('my_attendance', { p_token: token });
    if (error || !data || data.status !== 'ok') { toast('Could not refresh.', 'error'); return; }
    render(data);
    toast('Updated', 'success', 1500);
  });

  $('#pinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!token) return;
    const pin = $('#newPin').value.trim();
    if (!/^\d{4,6}$/.test(pin)) { $('#pinMsg').textContent = 'PIN must be 4 to 6 digits.'; return; }
    const { data, error } = await sb.rpc('set_recovery_pin', { p_token: token, p_pin: pin });
    if (error || !data || !data.ok) {
      $('#pinMsg').textContent = (data && data.message) || 'Could not save the PIN. Please try again.';
      return;
    }
    $('#newPin').value = '';
    $('#pinNote').textContent = 'A recovery PIN is set. You can change it here.';
    $('#pinMsg').textContent = 'PIN saved. Remember it.';
  });

  $('#againBtn').addEventListener('click', () => {
    token = null;
    $('#resultView').classList.add('hidden');
    $('#lookupView').classList.remove('hidden');
    msg('');
  });

  window.addEventListener('beforeunload', () => { if (camOn && scanner) scanner.stop().catch(() => {}); });

  // Link from the registration page: status.html#<token>  (the hash is never sent to a server)
  const h = decodeURIComponent((location.hash || '').slice(1));
  if (UUID_RE.test(h)) {
    history.replaceState(null, '', location.pathname + location.search);
    lookup(h);
  }
})();
