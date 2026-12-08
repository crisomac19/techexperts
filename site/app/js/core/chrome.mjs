// Small bits of shell behaviour Sable asked for (docs/design/visual/app.md section 4).
// 1. The nav bar turns to glass only once content scrolls under it: an IntersectionObserver on a sentinel sets data-scrolled.
// 2. WCAG 2.4.11: when the on-screen keyboard resizes the visual viewport, keep the focused field in view.
export function initNavbar() {
  const bar = document.querySelector(".navbar");
  const sentinel = document.querySelector("[data-scroll-sentinel]");
  if (!bar || !sentinel || !("IntersectionObserver" in window)) return;
  new IntersectionObserver(([entry]) => { bar.dataset.scrolled = entry.isIntersecting ? "false" : "true"; }).observe(sentinel);
}

export function initKeyboardScroll() {
  const vv = window.visualViewport;
  if (!vv) return;
  let timer;
  vv.addEventListener("resize", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const el = document.activeElement;
      if (el && el.matches("input, textarea, select, [contenteditable]")) el.scrollIntoView({ block: "center" });
    }, 100); // let the keyboard finish animating
  });
}

export function initChrome() { initNavbar(); initKeyboardScroll(); }
