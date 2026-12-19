/* =====================================================================
   Shared helpers + Supabase client   (exposes window.App)
   ===================================================================== */
(function () {
  'use strict';

  const cfg = window.APP_CONFIG || {};
  const configured = !!(
    cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY &&
    !/YOUR_/.test(cfg.SUPABASE_URL) && !/YOUR_/.test(cfg.SUPABASE_ANON_KEY)
  );

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const escapeHtml = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));

  /** 'HH:MM[:SS]' (24h) -> '1:05:09 PM' */
  function fmtTime12(t) {
    if (!t) return '';
    const [h, m, s] = String(t).split(':');
    let hh = parseInt(h, 10);
    const suffix = hh >= 12 ? 'PM' : 'AM';
    hh = hh % 12 || 12;
    return `${hh}:${m}${s !== undefined ? ':' + s.slice(0, 2) : ''} ${suffix}`;
  }

  /** 'YYYY-MM-DD' -> 'Dec 19, 2026' */
  function fmtDate(d) {
    if (!d) return '';
    const [y, m, day] = String(d).split('-').map(Number);
    return new Date(y, m - 1, day).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  /** Today's date (YYYY-MM-DD) in a given IANA time zone. */
  function todayInTz(tz) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
  }

  /** Current local time 'HH:MM:SS' (24h) in a given IANA time zone. */
  function nowTimeInTz(tz) {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).format(new Date());
  }

  /** Mirrors the database rule so the UI can preview the active session. */
  function currentPeriod(settings, timeStr) {
    if (!settings) return 'AM';
    if (settings.mode === 'AM' || settings.mode === 'PM') return settings.mode;
    return timeStr < settings.cutoff ? 'AM' : 'PM';
  }

  function modeHint(settings) {
    if (!settings) return '';
    if (settings.mode === 'AM') return 'Manual: every scan is stamped AM.';
    if (settings.mode === 'PM') return 'Manual: every scan is stamped PM.';
    return `Auto: scans before ${fmtTime12(settings.cutoff.slice(0, 5))} are stamped AM, from then on PM.`;
  }

  // ---- Supabase client ----------------------------------------------
  let sb = null;
  if (configured && window.supabase) {
    sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    let msg = '';
    if (!configured) {
      msg = '<strong>Setup needed:</strong> open <code>js/config.js</code> and paste your Supabase Project URL and anon key.';
    } else if (!sb) {
      msg = '<strong>Could not load the Supabase library.</strong> Check your internet connection and reload.';
    }
    if (msg) {
      const b = document.createElement('div');
      b.className = 'banner warn';
      b.innerHTML = msg;
      document.body.prepend(b);
    }
  });

  // ---- UI helpers ----------------------------------------------------
  function toast(message, type = 'info', ms = 3500) {
    let box = $('#toasts');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toasts';
      document.body.appendChild(box);
    }
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 300);
    }, ms);
  }

  /** Download every row of a query (Supabase returns max 1000 per request). */
  async function fetchAll(buildQuery) {
    const size = 1000;
    let from = 0;
    let all = [];
    for (;;) {
      const { data, error } = await buildQuery().range(from, from + size - 1);
      if (error) throw error;
      all = all.concat(data);
      if (data.length < size) break;
      from += size;
    }
    return all;
  }

  /**
   * Staff sign-in gate. Page needs: #authLoading, #loginView, #loginForm,
   * #loginError and #appView. `onReady` runs once after a verified admin signs in.
   */
  function initAuth(onReady) {
    const loading = $('#authLoading');
    const loginView = $('#loginView');
    const appView = $('#appView');
    const errBox = $('#loginError');
    let started = false;

    const show = (which) => {
      loading.classList.toggle('hidden', which !== 'loading');
      loginView.classList.toggle('hidden', which !== 'login');
      appView.classList.toggle('hidden', which !== 'app');
    };

    if (!sb) {
      show('login');
      errBox.textContent = configured
        ? 'Supabase library failed to load.'
        : 'Supabase is not configured yet (see js/config.js).';
      return;
    }

    async function check() {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) { show('login'); return; }

      const { data: ok, error } = await sb.rpc('is_admin');
      if (error || ok !== true) {
        await sb.auth.signOut();
        errBox.textContent = error
          ? 'Could not verify this account: ' + error.message
          : 'This account is not authorized. Ask the administrator to add you.';
        show('login');
        return;
      }

      $$('.js-user').forEach((el) => { el.textContent = session.user.email; });
      show('app');
      if (!started) {
        started = true;
        onReady(session.user);
      }
    }

    $('#loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.textContent = '';
      const btn = $('button[type=submit]', e.target);
      btn.disabled = true;
      const { error } = await sb.auth.signInWithPassword({
        email: $('#loginEmail').value.trim(),
        password: $('#loginPassword').value
      });
      btn.disabled = false;
      if (error) { errBox.textContent = error.message; return; }
      await check();
    });

    $$('.js-logout').forEach((b) => b.addEventListener('click', async () => {
      await sb.auth.signOut();
      location.reload();
    }));

    show('loading');
    check();
  }

  window.App = {
    sb, configured, $, $$, escapeHtml, fmtTime12, fmtDate,
    todayInTz, nowTimeInTz, currentPeriod, modeHint,
    toast, fetchAll, initAuth
  };
})();
