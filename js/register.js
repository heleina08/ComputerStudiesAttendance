/* Student registration -> unique QR */
(function () {
  'use strict';
  const { sb, $, toast } = App;

  const form = $('#regForm');
  const btn = $('#regBtn');
  const errBox = $('#regError');
  let current = null; // last registration result
  const DEFAULT_SECTIONS = 8; // A-H, used if the admin's counts cannot be loaded
  let sectionCounts = {};     // { '1st Year': 8, ... } from the database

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
  // refresh counts on load so the dropdown reflects what the admin set
  loadSectionCounts().then(fillSections);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.textContent = '';
    if (btn.disabled) return;   // ignore double clicks / double Enter

    if (!sb) {
      errBox.textContent = 'The system is not configured yet. Please tell your administrator.';
      return;
    }

    const full_name = $('#fullName').value.replace(/\s+/g, ' ').trim();
    const student_id = $('#studentId').value.trim();
    const course = $('#course').value.trim();
    const year = $('#year').value;
    const section = $('#section').value;
    const pin = $('#pin').value.trim();
    const pin2 = $('#pin2').value.trim();

    if (full_name.length < 2) return fail('Please enter your full name.');
    if (student_id && student_id.length < 3) return fail('Student ID must be at least 3 characters, or leave it blank if you have none yet.');
    if (course.length < 2) return fail('Please enter your course.');
    if (!year) return fail('Please choose your year level.');
    if (!section) return fail('Please choose your section.');
    if (!/^\d{4,6}$/.test(pin)) return fail('Recovery PIN must be 4 to 6 digits.');
    if (pin !== pin2) return fail('The two PINs do not match.');

    btn.disabled = true;
    btn.textContent = 'Creating your QR…';

    const { data, error } = await sb.rpc('register_student', {
      p_full_name: full_name,
      p_course: course,
      p_year: year,
      p_student_id: student_id || null,
      p_section: section,
      p_pin: pin
    });

    btn.disabled = false;
    btn.textContent = 'Generate my QR code';

    if (error) return fail('Something went wrong: ' + error.message);
    if (!data || !data.ok) {
      if (data && data.error === 'already_registered') {
        return fail(data.reason === 'name'
          ? 'A student with this name is already registered in this course, year and section. If that is you, use "Lost your QR?" below the form, or ask the attendance staff.'
          : 'This student ID is already registered. If you lost your QR, use "Lost your QR?" below the form, or ask the attendance staff.');
      }
      return fail((data && data.message) || 'Registration failed. Please try again.');
    }

    showSuccess(data);
  });

  function fail(msg) {
    errBox.textContent = msg;
  }

  function showSuccess(data) {
    current = data;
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

  $('#againBtn').addEventListener('click', () => {
    current = null;
    $('#qrBox').innerHTML = '';
    form.reset();
    fillSections();
    $('#successView').classList.add('hidden');
    $('#formView').classList.remove('hidden');
  });
})();
