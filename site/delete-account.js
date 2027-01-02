// The web page for deleting a SameWay account without the app
// (delete-account.html). It signs the person in with the same SMS code as
// the app, then calls the delete-account Supabase function, which deletes
// the account of whoever is signed in. Nothing is kept in the browser.
/* global supabase, SAMEWAY_CONFIG */
(function () {
  'use strict';

  // Same rules as src/lib/phone.ts in the app: Ghana mobile numbers only.
  function toGhanaPhone(input) {
    var trimmed = String(input).trim();
    if (/[^\d\s()+.-]/.test(trimmed)) return null;
    var hasPlus = trimmed.charAt(0) === '+';
    var digits = trimmed.replace(/\D/g, '');
    var national;
    if (hasPlus || digits.indexOf('233') === 0) {
      if (digits.indexOf('233') !== 0) return null;
      national = digits.slice(3);
      if (national.length === 10 && national.charAt(0) === '0') national = national.slice(1);
    } else if (digits.length === 10 && digits.charAt(0) === '0') {
      national = digits.slice(1);
    } else {
      national = digits;
    }
    return /^[25]\d{8}$/.test(national) ? '+233' + national : null;
  }

  if (typeof module !== 'undefined') {
    module.exports = { toGhanaPhone: toGhanaPhone };
    return;
  }

  var client = supabase.createClient(SAMEWAY_CONFIG.supabaseUrl, SAMEWAY_CONFIG.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  var phone = null;

  function el(id) {
    return document.getElementById(id);
  }
  function show(id) {
    ['step-phone', 'step-code', 'step-confirm', 'step-done'].forEach(function (step) {
      el(step).hidden = step !== id;
    });
  }
  function busy(button, isBusy) {
    button.disabled = isBusy;
  }
  var GENERIC = 'Something went wrong. Check your connection and try again.';

  el('send-code').addEventListener('click', function () {
    var button = el('send-code');
    el('phone-error').textContent = '';
    phone = toGhanaPhone(el('phone').value);
    if (!phone) {
      el('phone-error').textContent = 'Type a Ghana mobile number, for example 024 123 4567.';
      return;
    }
    busy(button, true);
    client.auth
      // shouldCreateUser false: this page never makes a new account.
      .signInWithOtp({ phone: phone, options: { shouldCreateUser: false } })
      .then(
        function (result) {
          busy(button, false);
          if (result.error) {
            // The same answer whether or not the number has an account.
            el('phone-error').textContent =
              'We could not send a code to that number. Check it is the number you signed up with.';
            return;
          }
          show('step-code');
          el('code').focus();
        },
        function () {
          busy(button, false);
          el('phone-error').textContent = GENERIC;
        },
      );
  });

  el('check-code').addEventListener('click', function () {
    var button = el('check-code');
    var code = el('code').value.replace(/\D/g, '');
    el('code-error').textContent = '';
    if (code.length !== 6) {
      el('code-error').textContent = 'The code has 6 digits.';
      return;
    }
    busy(button, true);
    client.auth.verifyOtp({ phone: phone, token: code, type: 'sms' }).then(
      function (result) {
        busy(button, false);
        if (result.error || !result.data.session) {
          el('code-error').textContent =
            'That code is wrong or too old. Go back and send a new one.';
          return;
        }
        el('who').textContent = 'You are signed in with ' + el('phone').value.trim() + '.';
        show('step-confirm');
      },
      function () {
        busy(button, false);
        el('code-error').textContent = GENERIC;
      },
    );
  });

  el('delete').addEventListener('click', function () {
    var button = el('delete');
    el('delete-error').textContent = '';
    busy(button, true);
    client.functions.invoke('delete-account', { body: {} }).then(
      function (result) {
        var status = result.error && result.error.context && result.error.context.status;
        // 401: the account is already gone (an earlier try deleted it).
        if (!result.error || status === 401) {
          client.auth.signOut({ scope: 'local' });
          show('step-done');
          return;
        }
        busy(button, false);
        var status = result.error.context && result.error.context.status;
        el('delete-error').textContent =
          status === 409
            ? 'You still drive riders on a coming ride or a regular ride. Cancel or end it in the app first, so they are told, then try again.'
            : 'Your account could not be deleted. Please try again, or email the SameWay team.';
      },
      function () {
        busy(button, false);
        el('delete-error').textContent = GENERIC;
      },
    );
  });
})();
