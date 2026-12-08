// Offline and back-online banners. Being offline never logs anyone out; the wording says what still works.
import { setBanner, clearBanner } from "./banner.mjs";

export function watchConnection({ offlineText, onChange } = {}) {
  let wasOffline = false;
  const apply = () => {
    const online = navigator.onLine !== false;
    if (!online) {
      wasOffline = true;
      clearBanner("online");
      setBanner("offline", "offline", offlineText);
    } else {
      clearBanner("offline");
      if (wasOffline) {
        wasOffline = false;
        setBanner("online", "success", "You're back online.");
        setTimeout(() => clearBanner("online"), 5000);
      }
    }
    onChange?.(online);
  };
  window.addEventListener("online", apply);
  window.addEventListener("offline", apply);
  if (navigator.onLine === false) apply();
}
