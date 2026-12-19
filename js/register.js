/* Student registration -> unique QR */
(function () {
  'use strict';
  const { sb, $, toast } = App;

  const form = $('#regForm');
  const btn = $('#regBtn');
  const errBox = $('#regError');
  let current = null; // last registration result

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.textContent = '';

    if (!sb) {
      errBox.textContent = 'The system is not configured yet. Please tell your administrator.';
      return;
    }

    const full_name = $('#fullName').value.replace(/\s+/g, ' ').trim();
    const student_id = $('#studentId').value.trim();
    const course = $('#course').value.trim();
    const year = $('#year').value;

    if (full_name.length < 2) return fail('Please enter your full name.');
    if (student_id.length < 3) return fail('Please enter your student ID.');
    if (course.length < 2) return fail('Please enter your course.');
    if (!year) return fail('Please choose your year level.');

    btn.disabled = true;
    btn.textContent = 'Creating your QR…';

    const { data, error } = await sb.rpc('register_student', {
      p_full_name: full_name,
      p_course: course,
      p_year: year,
      p_student_id: student_id
    });

    btn.disabled = false;
    btn.textContent = 'Generate my QR code';

    if (error) return fail('Something went wrong: ' + error.message);
    if (!data || !data.ok) {
      if (data && data.error === 'already_registered') {
        return fail('This student ID is already registered. If you lost your QR, ask the attendance staff to re-issue it.');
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
    QRHelper.render($('#qrBox'), data.qr_token, 260);
    $('#outName').textContent = data.full_name;
    $('#outMeta').textContent = `ID ${data.student_id}  •  ${data.course}  •  ${data.year_level}`;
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
    $('#successView').classList.add('hidden');
    $('#formView').classList.remove('hidden');
  });
})();
