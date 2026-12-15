// A page navigation drops focus. A link that opens a pushed page (Ask Tim) carries data-return-focus="<key>"; a click on it leaves a one-shot flag
// in this tab's sessionStorage, and the page we come back to focuses the element with the same key, once, then clears the flag.
const KEY = "hl.data.focus";
const store = () => { try { return window.sessionStorage; } catch { return null; } };

/** Call once per page that has such links. */
export function watchReturnFocus() {
  document.addEventListener("click", (e) => {
    const k = e.target.closest?.("[data-return-focus]")?.dataset.returnFocus;
    if (k) { try { store()?.setItem(KEY, k); } catch { /* blocked */ } }
  }, true);
}

/** Focus the element marked for `key` if the flag is set (and clear it either way). Returns true when focus moved. */
export function restoreReturnFocus(key) {
  const s = store();
  let flag = null; try { flag = s?.getItem(KEY); } catch { /* blocked */ }
  if (flag !== key) return false;
  const el = document.querySelector(`[data-return-focus="${key}"]`);
  if (!el) return false; // keep the flag: the element may render later
  try { s.removeItem(KEY); } catch { /* blocked */ }
  el.focus({ preventScroll: false });
  return true;
}
