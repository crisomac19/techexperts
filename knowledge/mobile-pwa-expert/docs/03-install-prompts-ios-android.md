# Install prompts on Android and iOS

Sources (fetched 2026-12-07):
- MDN, Trigger installation from your PWA: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Trigger_install_prompt
- web.dev, Installation prompt: https://web.dev/learn/pwa/installation-prompt
- MDN, Making PWAs installable (browser support): https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
- WebKit, Web Push for Web Apps on iOS and iPadOS (Feb 2023): https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/

## Android and desktop Chromium: `beforeinstallprompt`

- The event is **non-standard and only in Chromium-based browsers** (MDN warning). It is "not supported on iOS".
- The pattern (MDN, web.dev):
  1. Render an Install button with `hidden`.
  2. In `beforeinstallprompt`: call `event.preventDefault()` (this stops the browser's mini-infobar), save the event, and unhide the button.
  3. On click: `await deferred.prompt()`. The result's `outcome` is `"accepted"` or `"dismissed"`. web.dev also reads `deferred.userChoice`.
  4. `prompt()` can be called **only once per event**. Clear the saved event and hide the button afterwards.
  5. Listen for `appinstalled` and hide the button: the user may install through the browser's own UI.
- The event does not fire when the app is already installed, fails the install criteria, or can't be installed on this device (kiosk mode, missing permissions).
- Good places to offer install: after a key journey is done (web.dev's examples are completing an order or signing up), or in a side menu. Not on first load.
- On Android, only Chrome on devices with Google Mobile Services and Samsung Internet install a real **WebAPK**: a launcher entry, an app-switcher entry and a settings entry. Firefox, Edge, Opera and others add a browser-badged shortcut instead. (MDN)

## iOS and iPadOS

- There is no programmatic prompt. Users install from the **Share menu, then Add to Home Screen**. On iOS 16.4+ this works in Safari, Chrome, Edge, Firefox and Orion; before 16.4 it was Safari only. (MDN)
- A site whose manifest has `display: standalone` or `fullscreen` opens as a web app from the Home Screen icon, with its own App Switcher entry. Without a manifest (or the web-app-capable meta tag) it is saved as a bookmark that opens in the default browser. (WebKit)
- **Web Push on iOS 16.4+ works only for Home Screen web apps**, and the permission request must come from a direct user action, such as tapping a Subscribe button. Users manage the permission per app in Settings. Notifications integrate with Focus. You don't need an Apple Developer Program membership. Allow `*.push.apple.com` if you control push endpoints. (WebKit)
- The Badging API (`setAppBadge`, `clearAppBadge`) works for Home Screen web apps. The badge shows once notification permission is granted. (WebKit)
- If no icons are provided, iOS 16.4 generates a monogram icon. An `apple-touch-icon` takes precedence over manifest icons. (WebKit)

## Fallback UI

Show manual install instructions only when the page is in a browser, not when it is already installed (web.dev):

```css
#installInstructions { display: none }
@media (display-mode: browser) { #installInstructions { display: block } }
```

## What this means for Hearthlist

- On Android, show the in-app "Install Hearthlist" button after the first job is created, never on first launch. Hide it on `appinstalled`.
- On iOS, show a short sheet ("Tap Share, then Add to Home Screen") only in browser display mode, and only when the user taps "Get reminders on this phone". Reminders on iPhone need the installed app.
- Ask for push permission only inside the installed app, from a button tap (Wren's push-permission journey).
- Example: `examples/03-install-button/` is the install-button module, with a Playwright test that fires a synthetic `beforeinstallprompt`.
