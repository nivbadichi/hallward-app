/* The small window for the person's key. It asks the core for four things and no other:
   key_state, key_keep, key_remove, key_close. It never gets the key back: the answer to each
   is only [kept, date].
   This window and the town page share one origin, so this file reads and writes no browser
   storage and no channel between pages, and prints nothing anywhere. */
(function () {
  'use strict';
  var T = window.__TAURI__;
  var core = T && T.core && typeof T.core.invoke === 'function' ? T.core : null;
  function $(id) { return document.getElementById(id); }
  var field = $('field'), save = $('save'), reveal = $('show'), busy = false;

  function say(text) { $('said').textContent = text || ''; $('saidKept').textContent = text || ''; }
  function why(e) { return typeof e === 'string' && e ? e : 'The app could not answer.'; }

  /* every change of state starts from an empty field that shows dots, never from what was there */
  function hide() {
    field.value = '';
    field.type = 'password';
    reveal.textContent = 'Show';
    reveal.setAttribute('aria-pressed', 'false');
  }

  /* state is [kept, date or null] */
  function show(state) {
    var kept = !!(state && state[0]);
    hide();
    $('asking').hidden = kept;
    $('kept').hidden = !kept;
    save.hidden = kept;
    $('remove').hidden = !kept;
    $('done').hidden = !kept;
    $('close').hidden = kept;
    save.disabled = true;
    if (kept) {
      $('when').textContent = 'Kept on ' + (state[1] || 'an unknown day') + '.';
      $('done').focus();
    } else {
      field.focus();
    }
  }

  function ask(name, args) {
    busy = true; save.disabled = true; $('remove').disabled = true; say('');
    return core.invoke(name, args).then(function (state) { busy = false; $('remove').disabled = false; show(state); },
      function (e) { busy = false; $('remove').disabled = false; save.disabled = !field.value.trim(); say(why(e)); if (!$('asking').hidden) field.focus(); });
  }

  function close() { if (core) core.invoke('key_close').catch(function () {}); }

  if (!core) {
    $('nocore').hidden = false; $('close').hidden = true;
    return;
  }

  field.addEventListener('input', function () { save.disabled = busy || !field.value.trim(); say(''); });
  field.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !save.disabled) { e.preventDefault(); save.click(); } });
  /* a field takes a pasted key across two lines and joins them without a word; so a paste with a line break inside is refused here */
  field.addEventListener('paste', function (e) {
    var text = e.clipboardData ? e.clipboardData.getData('text') : '';
    if (/[\r\n]/.test(text.trim())) {
      e.preventDefault();
      say('That has more than one line. Paste the key on its own.');
    }
  });
  reveal.addEventListener('click', function () {
    var on = field.type === 'password';
    field.type = on ? 'text' : 'password';
    this.textContent = on ? 'Hide' : 'Show';
    this.setAttribute('aria-pressed', on ? 'true' : 'false');
    field.focus();
  });
  save.addEventListener('click', function () {
    if (busy || !field.value.trim()) return;
    var typed = field.value;
    field.value = '';
    ask('key_keep', { key: typed });
  });
  $('remove').addEventListener('click', function () { if (!busy) ask('key_remove'); });
  $('close').addEventListener('click', close);
  $('done').addEventListener('click', close);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); close(); } });
  window.addEventListener('pagehide', hide);

  core.invoke('key_state').then(show, function (e) { show([false, null]); say(why(e)); });
})();
