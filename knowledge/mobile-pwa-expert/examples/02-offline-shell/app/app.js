const status = document.getElementById("status");
status.textContent = navigator.onLine ? "Online" : "Offline: showing saved jobs";
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/app/sw.js", { scope: "/app/" });
}
