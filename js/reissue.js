/* Student re-issues their own QR (name + class details + recovery PIN) */
(function () {
  'use strict';
  const { sb, $, toast } = App;

  const form = $('#reForm');
  const btn = $('#reBtn');
  const errBox = $('#reError');
  let current = null;
  const DEFAULT_SECTIONS = 8;
  let sectionCounts = {};

  const letters = (n) => Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i));

  async function loadSectionCounts() {
    if (!sb) return;
    const { data } = await sb.from('year_sections').select('year_level, section_count');
    (data || []).forEach((r) => { sectionCounts[r.year_level] = r.section_count; });
  }

  function fillSections() {
    const sel = $('#section');
    const year = $('#year').value;
    if (!year) {
      sel.innerHTML = '<option value="" disabled selected>Year first…</option>';
      sel.disabled = true;
      return;
    }
    const n = sectionCounts[year] || DEFAULT_SECTIONS;
    sel.innerHTML = '<option value="" disabled selected>Select…</option>' +
      letters(n).map((l) => `<option value="${l}">Section ${l}</option>`).join('');
    sel.disabled = false;
  }

  $('#year').addEventListener('change', fillSections);
  loadSectionCounts().then(fillSections);

  const fail = (m) => { errBox.textContent = m; };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.textContent = '';
    if (btn.disabled) return;
    if (!sb) return fail('The system is not configured yet. Please tell your administrator.');

    const full_name = $('#fullName').value.replace(/\s+/g, ' ').trim();
    const student_id = $('#studentId').value.trim();
    const course = $('#course').value;
    const year = $('#year').value;
    const section = $('#section').value;
    const pin = $('#pin').value.trim();

    if (full_name.length < 2) return fail('Please enter your full name.');
    if (!course || !year || !section) return fail('Please choose your course, year level and section.');
    if (!/^\d{4,6}$/.test(pin)) return fail('Your recovery PIN is 4 to 6 digits.');

    btn.disabled = true;
    btn.textContent = 'Checking…';

    const { data, error } = await sb.rpc('reissue_my_qr', {
      p_full_name: full_name,
      p_student_id: student_id || null,
      p_course: course,
      p_year: year,
      p_section: section,
      p_pin: pin
    });

    btn.disabled = false;
    btn.textContent = 'Get my new QR';

    if (error) return fail('Something went wrong: ' + error.message);
    if (!data || !data.ok) {
      if (data && data.error === 'locked') {
        return fail('Too many wrong attempts. Please try again in 15 minutes, or ask the attendance staff.');
      }
      if (data && data.error === 'invalid_input') return fail(data.message);
      return fail('We could not verify these details. Check your name, course, year, section and PIN. If you never set a recovery PIN, ask the attendance staff to re-issue your QR.');
    }

    show(data);
  });

  function show(data) {
    current = data;
    $('#pin').value = '';
    $('#statusBtn').href = 'status.html#' + encodeURIComponent(data.qr_token);
    QRHelper.render($('#qrBox'), data.qr_token, 260);
    $('#outName').textContent = data.full_name;
    $('#outMeta').textContent = `${data.student_id ? 'ID ' + data.student_id : 'No Student ID yet'}  •  ${data.course}  •  ${data.year_level}  •  Section ${data.section}`;
    $('#formView').classList.add('hidden');
    $('#successView').classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  $('#dlBtn').addEventListener('click', () => {
    if (!current) return;
    if (!QRHelper.downloadCard($('#qrBox'), current)) {
      toast('Could not build the image. Take a screenshot instead.', 'error');
    }
  });
})();
