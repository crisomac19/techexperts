// Landing page demo video: the five chapter chips seek the tour and start it.
// Progressive enhancement: without this file the video and the transcript still work.
(function () {
  'use strict';
  var video = document.getElementById('demo-video');
  if (!video) return;
  var chips = document.querySelectorAll('#demo [data-seek]');
  Array.prototype.forEach.call(chips, function (chip) {
    chip.addEventListener('click', function () {
      var t = parseFloat(chip.getAttribute('data-seek'));
      if (isNaN(t)) return;
      try { video.currentTime = t; } catch (e) { /* metadata not ready: the browser keeps the seek until it is */ }
      // A tap is a user action, so playback is allowed. If it is refused, the native controls stay available.
      var p = video.play();
      if (p && p.catch) p.catch(function () {});
      video.focus();
    });
  });
})();
