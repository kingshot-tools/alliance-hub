/* Setup check: shows which environment this build is and whether the Supabase project answers. */
(function () {
  var cfg = window.APP_CONFIG || {};
  var set = function (id, ok, text) {
    document.getElementById('c-' + id).className = 'dot ' + (ok ? 'ok' : 'bad');
    document.getElementById('t-' + id).textContent = text;
  };
  document.getElementById('env').textContent = cfg.env || '?';
  document.getElementById('where').textContent = location.origin + location.pathname;
  if (!cfg.supabaseUrl || !cfg.supabaseKey) { set('env', false, 'config.js is missing or incomplete'); set('db', false, 'Database connection: not configured'); return; }
  set('env', true, 'Environment: ' + cfg.env);
  fetch(cfg.supabaseUrl + '/auth/v1/health', { headers: { apikey: cfg.supabaseKey } })
    .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
    .then(function () { set('db', true, 'Database connection: OK'); })
    .catch(function (e) { set('db', false, 'Database connection failed (' + e.message + '). Is the project paused?'); });
})();
