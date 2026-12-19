/* Admin dashboard: records, students, AM/PM settings, exports */
(function () {
  'use strict';
  const {
    sb, $, $$, escapeHtml, fmtTime12, fmtDate, todayInTz, modeHint,
    toast, fetchAll, initAuth
  } = App;

  const state = {
    settings: null,
    attendance: [],   // rows from the server (date / session filters applied)
    view: [],         // attendance after course + search filters
    students: [],
    qrStudent: null
  };

  initAuth(init);

  async function init() {
    await loadSettings();
    const today = todayInTz(state.settings.timezone);
    $('#fFrom').value = today;
    $('#fTo').value = today;
    await loadStudents();
    await loadAttendance();
  }

  // ---------------------------------------------------------------- tabs
  $$('.tabs button').forEach((b) => b.addEventListener('click', () => {
    $$('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
    $$('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.id !== 'tab-' + b.dataset.tab));
  }));

  // ------------------------------------------------------------ settings
  async function loadSettings() {
    const { data, error } = await sb.from('settings').select('*').eq('id', 1).single();
    if (error) { toast('Could not load settings: ' + error.message, 'error'); return; }
    state.settings = data;
    fillSettingsForm();
  }

  let draftMode = 'auto';
  function fillSettingsForm() {
    const s = state.settings;
    draftMode = s.mode;
    $('#sCutoff').value = s.cutoff.slice(0, 5);
    $('#sTz').value = s.timezone;
    $('#sEvent').value = s.event_name;
    renderDraftMode();
  }
  function renderDraftMode() {
    $$('#sModeSeg button').forEach((b) => b.classList.toggle('active', b.dataset.mode === draftMode));
    const cutoff = ($('#sCutoff').value || state.settings.cutoff.slice(0, 5)) + ':00';
    $('#sModeHint').textContent = modeHint({ mode: draftMode, cutoff });
  }
  $('#sModeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mode]');
    if (!b) return;
    draftMode = b.dataset.mode;
    renderDraftMode();
  });
  $('#sCutoff').addEventListener('input', renderDraftMode);

  $('#settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('#sMsg');
    msg.textContent = '';
    const tz = $('#sTz').value.trim();
    try { new Intl.DateTimeFormat('en', { timeZone: tz }); }
    catch (err) { msg.textContent = 'Unknown time zone. Use a name like Asia/Manila.'; return; }

    const { data, error } = await sb.from('settings').update({
      mode: draftMode,
      cutoff: $('#sCutoff').value + ':00',
      timezone: tz,
      event_name: $('#sEvent').value.trim() || 'Attendance'
    }).eq('id', 1).select().single();

    if (error) { msg.textContent = error.message; return; }
    state.settings = data;
    fillSettingsForm();
    toast('Settings saved', 'success');
  });

  // ---------------------------------------------------------- attendance
  async function loadAttendance() {
    const from = $('#fFrom').value;
    const to = $('#fTo').value;
    const period = $('#fPeriod').value;
    $('#attBody').innerHTML = '<tr><td colspan="9" class="empty">Loading…</td></tr>';
    try {
      state.attendance = await fetchAll(() => {
        let q = sb.from('attendance')
          .select('id, scan_date, scan_time, period, students(student_id, full_name, course, year_level)')
          .order('scan_date', { ascending: false })
          .order('scan_time', { ascending: false })
          .order('id', { ascending: false });
        if (from) q = q.gte('scan_date', from);
        if (to) q = q.lte('scan_date', to);
        if (period) q = q.eq('period', period);
        return q;
      });
    } catch (err) {
      toast('Could not load attendance: ' + err.message, 'error');
      state.attendance = [];
    }
    renderAttendance();
  }

  function renderAttendance() {
    const course = $('#fCourse').value;
    const q = $('#fSearch').value.trim().toLowerCase();

    state.view = state.attendance.filter((r) => {
      const s = r.students || {};
      if (course && s.course !== course) return false;
      if (q && !(`${s.full_name} ${s.student_id}`.toLowerCase().includes(q))) return false;
      return true;
    });

    const v = state.view;
    $('#stTotal').textContent = v.length;
    $('#stUnique').textContent = new Set(v.map((r) => r.students && r.students.student_id)).size;
    $('#stAm').textContent = v.filter((r) => r.period === 'AM').length;
    $('#stPm').textContent = v.filter((r) => r.period === 'PM').length;

    const body = $('#attBody');
    if (!v.length) {
      body.innerHTML = '<tr><td colspan="9" class="empty">No attendance records for these filters.</td></tr>';
      return;
    }
    body.innerHTML = v.map((r, i) => {
      const s = r.students || {};
      return `<tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(fmtDate(r.scan_date))}</td>
        <td>${escapeHtml(fmtTime12(r.scan_time))}</td>
        <td><span class="badge ${r.period}">${r.period}</span></td>
        <td>${escapeHtml(s.student_id)}</td>
        <td>${escapeHtml(s.full_name)}</td>
        <td>${escapeHtml(s.course)}</td>
        <td>${escapeHtml(s.year_level)}</td>
        <td class="col-actions"><button class="btn danger sm" data-del-att="${r.id}" type="button">Delete</button></td>
      </tr>`;
    }).join('');
  }

  $('#attBody').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-del-att]');
    if (!btn) return;
    if (!confirm('Delete this attendance record?')) return;
    const id = Number(btn.dataset.delAtt);
    const { error } = await sb.from('attendance').delete().eq('id', id);
    if (error) { toast('Delete failed: ' + error.message, 'error'); return; }
    state.attendance = state.attendance.filter((r) => r.id !== id);
    renderAttendance();
    toast('Record deleted', 'success', 1800);
  });

  ['fFrom', 'fTo', 'fPeriod'].forEach((id) => $('#' + id).addEventListener('change', loadAttendance));
  $('#fCourse').addEventListener('change', renderAttendance);
  $('#fSearch').addEventListener('input', renderAttendance);
  $('#btnRefresh').addEventListener('click', async () => { await loadStudents(); await loadAttendance(); });
  $('#btnToday').addEventListener('click', () => {
    const t = todayInTz(state.settings.timezone);
    $('#fFrom').value = t; $('#fTo').value = t;
    loadAttendance();
  });
  $('#btnAll').addEventListener('click', () => {
    $('#fFrom').value = ''; $('#fTo').value = '';
    loadAttendance();
  });

  function fillCourseFilter() {
    const sel = $('#fCourse');
    const keep = sel.value;
    const courses = [...new Set(state.students.map((s) => s.course))].sort((a, b) => a.localeCompare(b));
    sel.innerHTML = '<option value="">All courses</option>' +
      courses.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    sel.value = courses.includes(keep) ? keep : '';
  }

  // ------------------------------------------------------------- students
  async function loadStudents() {
    try {
      state.students = await fetchAll(() => sb.from('students').select('*').order('full_name'));
    } catch (err) {
      toast('Could not load students: ' + err.message, 'error');
      state.students = [];
    }
    fillCourseFilter();
    renderStudents();
  }

  function renderStudents() {
    const q = $('#stSearch').value.trim().toLowerCase();
    const list = state.students.filter((s) =>
      !q || `${s.full_name} ${s.student_id} ${s.course}`.toLowerCase().includes(q));
    $('#stCount').textContent = state.students.length;

    const body = $('#stBody');
    if (!list.length) {
      body.innerHTML = '<tr><td colspan="6" class="empty">No students found.</td></tr>';
      return;
    }
    body.innerHTML = list.map((s) => `<tr>
      <td>${escapeHtml(s.student_id)}</td>
      <td>${escapeHtml(s.full_name)}</td>
      <td>${escapeHtml(s.course)}</td>
      <td>${escapeHtml(s.year_level)}</td>
      <td>${escapeHtml(new Date(s.created_at).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }))}</td>
      <td style="text-align:right">
        <button class="btn ghost sm" data-qr="${s.id}" type="button">QR</button>
        <button class="btn danger sm" data-del-st="${s.id}" type="button">Delete</button>
      </td>
    </tr>`).join('');
  }
  $('#stSearch').addEventListener('input', renderStudents);

  $('#stBody').addEventListener('click', async (e) => {
    const qrBtn = e.target.closest('[data-qr]');
    const delBtn = e.target.closest('[data-del-st]');

    if (qrBtn) {
      openQr(state.students.find((s) => s.id === qrBtn.dataset.qr));
    } else if (delBtn) {
      const s = state.students.find((x) => x.id === delBtn.dataset.delSt);
      if (!s) return;
      if (!confirm(`Delete ${s.full_name}? Their attendance records will be deleted too.`)) return;
      const { error } = await sb.from('students').delete().eq('id', s.id);
      if (error) { toast('Delete failed: ' + error.message, 'error'); return; }
      toast('Student deleted', 'success', 1800);
      await loadStudents();
      await loadAttendance();
    }
  });

  // ------------------------------------------------------------ QR dialog
  const dlg = $('#qrDialog');

  function openQr(s) {
    if (!s) return;
    state.qrStudent = s;
    $('#dName').textContent = s.full_name;
    $('#dMeta').textContent = `${s.student_id} · ${s.course} · ${s.year_level}`;
    QRHelper.render($('#dQr'), s.qr_token, 240);
    dlg.showModal();
  }
  $('#dClose').addEventListener('click', () => dlg.close());
  $('#dDownload').addEventListener('click', () => {
    if (state.qrStudent) QRHelper.downloadCard($('#dQr'), state.qrStudent);
  });
  $('#dRegen').addEventListener('click', async () => {
    const s = state.qrStudent;
    if (!s) return;
    if (!confirm('Issue a new QR for this student? The old QR will stop working.')) return;
    const { data, error } = await sb.rpc('regenerate_qr', { p_student: s.id });
    if (error) { toast('Could not re-issue: ' + error.message, 'error'); return; }
    s.qr_token = data;
    QRHelper.render($('#dQr'), s.qr_token, 240);
    toast('New QR issued. Download and give it to the student.', 'success');
  });

  // -------------------------------------------------------------- exports
  function exportRows() {
    return state.view.map((r, i) => {
      const s = r.students || {};
      return {
        '#': i + 1,
        'Date': r.scan_date,
        'Time': fmtTime12(r.scan_time),
        'Session': r.period,
        'Student ID': s.student_id || '',
        'Full Name': s.full_name || '',
        'Course': s.course || '',
        'Year': s.year_level || ''
      };
    });
  }

  function summaryRows() {
    const map = new Map();
    state.view.forEach((r) => {
      const s = r.students || {};
      const key = s.student_id;
      if (!map.has(key)) {
        map.set(key, {
          'Student ID': s.student_id, 'Full Name': s.full_name, 'Course': s.course,
          'Year': s.year_level, 'AM Count': 0, 'PM Count': 0, 'Total': 0
        });
      }
      const row = map.get(key);
      row[r.period + ' Count'] += 1;
      row.Total += 1;
    });
    return [...map.values()].sort((a, b) => a['Full Name'].localeCompare(b['Full Name']));
  }

  function fileBase() {
    const title = (state.settings.event_name || 'Attendance').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Attendance';
    const from = $('#fFrom').value || 'all';
    const to = $('#fTo').value || 'all';
    return from === to ? `${title}_${from}` : `${title}_${from}_to_${to}`;
  }

  function csvCell(v) {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;          // block spreadsheet formula injection
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function saveBlob(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  $('#btnCsv').addEventListener('click', () => {
    const rows = exportRows();
    if (!rows.length) return toast('Nothing to export for these filters.', 'error');
    const headers = Object.keys(rows[0]);
    const lines = [headers.map(csvCell).join(',')]
      .concat(rows.map((r) => headers.map((h) => csvCell(r[h])).join(',')));
    // BOM so Excel opens UTF-8 names correctly
    saveBlob(fileBase() + '.csv', new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  });

  $('#btnXlsx').addEventListener('click', () => {
    const rows = exportRows();
    if (!rows.length) return toast('Nothing to export for these filters.', 'error');
    if (!window.XLSX) return toast('Excel library failed to load. Check your connection.', 'error');

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 5 }, { wch: 12 }, { wch: 12 }, { wch: 9 }, { wch: 16 }, { wch: 30 }, { wch: 12 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance');

    const ws2 = XLSX.utils.json_to_sheet(summaryRows());
    ws2['!cols'] = [{ wch: 16 }, { wch: 30 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 8 }];
    XLSX.utils.book_append_sheet(wb, ws2, 'Summary');

    XLSX.writeFile(wb, fileBase() + '.xlsx');
  });

  $('#btnPrint').addEventListener('click', () => {
    if (!state.view.length) return toast('Nothing to print for these filters.', 'error');
    const from = $('#fFrom').value, to = $('#fTo').value, p = $('#fPeriod').value;
    $('#phTitle').textContent = state.settings.event_name || 'Attendance';
    $('#phSub').textContent =
      `${from ? fmtDate(from) : 'All dates'}${to && to !== from ? ' – ' + fmtDate(to) : ''}` +
      `  ·  ${p ? p + ' session' : 'AM + PM'}  ·  ${state.view.length} records`;
    window.print();   // choose "Save as PDF" as the destination for a PDF copy
  });
})();
