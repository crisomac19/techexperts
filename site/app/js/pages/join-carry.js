// Runs before anything else on /app/join/ (a plain script, blocking): takes the invite code out of the address bar at once and
// keeps it only in sessionStorage (hl.carry.invite), so it never reaches the server log, a Referer, history or a later page. ADR 0005 section 5.
(function () {
  try {
    var m = /(?:^|[#&])code=([^&]*)/.exec(location.hash.slice(1));
    if (m) {
      var code = decodeURIComponent(m[1]).trim();
      if (/^[A-Za-z0-9 -]{1,40}$/.test(code)) sessionStorage.setItem("hl.carry.invite", code);
    }
  } catch (e) { /* storage blocked or bad escape: the person types the code */ }
  if (location.hash || location.search) history.replaceState(null, "", location.pathname);
})();
