/* =====================================================================
   QR helpers: draw a student's QR and download it as a PNG ID card.
   Needs the qrcodejs library (global `QRCode`).
   ===================================================================== */
(function () {
  'use strict';

  // The scanner only accepts codes that start with this prefix.
  const PREFIX = 'ATT1:';

  function render(container, token, size = 260) {
    container.innerHTML = '';
    // eslint-disable-next-line no-undef
    new QRCode(container, {
      text: PREFIX + token,
      width: size,
      height: size,
      colorDark: '#0b1f33',
      colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.H
    });
  }

  function fitText(ctx, text, maxWidth, startPx, weight) {
    let px = startPx;
    do {
      ctx.font = `${weight} ${px}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      px -= 1;
    } while (ctx.measureText(text).width > maxWidth && px > 12);
  }

  /** Draws the QR + name onto a card and triggers a PNG download. */
  function downloadCard(container, info) {
    const qr = container.querySelector('canvas');
    if (!qr) return false;

    const W = 420, H = 560;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    // header band
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, '#0e7490');
    g.addColorStop(1, '#6366f1');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, 64);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 22px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ATTENDANCE QR', W / 2, 40);

    // QR
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qr, (W - 300) / 2, 92, 300, 300);

    // text
    ctx.fillStyle = '#0f172a';
    fitText(ctx, info.full_name, W - 60, 28, 800);
    ctx.fillText(info.full_name, W / 2, 440);

    ctx.fillStyle = '#334155';
    ctx.font = '600 20px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(info.student_id ? 'ID: ' + info.student_id : 'No Student ID yet', W / 2, 476);

    ctx.fillStyle = '#64748b';
    ctx.font = '500 17px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(`${info.course}  |  ${info.year_level}${info.section ? '  |  Sec. ' + info.section : ''}`, W / 2, 506);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '400 13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillText('Keep this private. Show it to the scanner for attendance.', W / 2, 538);

    c.toBlob((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'QR_' + String(info.student_id || info.full_name).replace(/[^A-Za-z0-9_-]/g, '_') + '.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }, 'image/png');
    return true;
  }

  window.QRHelper = { PREFIX, render, downloadCard };
})();
