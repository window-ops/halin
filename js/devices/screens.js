/* Keep the Life: device screens. A reader or phone screen keeps the real
   part's proportions and scrolls a long page; when its page is only a little
   longer than the screen, the screen grows to fit instead, so a few lines
   never hide behind a scrollbar. */
(function (K) {
  "use strict";
  var SLACK = 0.25; /* grow when the page is at most a quarter longer than the screen */
  function fit() {
    K.$$(".coil-screen, .ph-screen").forEach(function (s) {
      s.classList.remove("cs-grow");
      s.style.minHeight = "";
      if (K.body.classList.contains("fit-size")) return;
      /* a phone scrolls its page between the status bar and the gesture bar */
      var box = s.querySelector(".ph-body") || s;
      var over = box.scrollHeight - box.clientHeight;
      if (over > 1 && over <= s.clientHeight * SLACK) {
        s.style.minHeight = s.offsetHeight + "px";
        s.classList.add("cs-grow");
      }
    });
  }
  var t = 0;
  /* measured once a drawer has finished moving, so the measuring never
     lands in the middle of an animation */
  function later() { clearTimeout(t); t = setTimeout(fit, 320); }
  window.addEventListener("resize", later);
  document.addEventListener("toggle", later, true);
  new MutationObserver(later).observe(K.body, { attributes: true, attributeFilter: ["class"] });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  fit();
  /* Open all screens: every folded screen and document opens, its caption
     loses the arrow and no longer folds it. Turned off again, each one goes
     back to how it was before. */
  var apps = K.$$("details.app");
  var before = null;
  K.openAll = function (on) {
    if (on) {
      before = apps.map(function (d) { return d.open; });
      apps.forEach(function (d) { d.open = true; });
    } else if (before) {
      apps.forEach(function (d, i) { d.open = before[i]; });
      before = null;
    }
  };
  apps.forEach(function (d) {
    d.querySelector("summary").addEventListener("click", function (e) {
      if (K.body.classList.contains("open-all")) e.preventDefault();
    });
  });
})(window.KeepTheLife);
