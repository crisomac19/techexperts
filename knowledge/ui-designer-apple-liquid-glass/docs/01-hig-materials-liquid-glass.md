# HIG: materials and Liquid Glass

Source (fetched 2026-12-07): Apple Human Interface Guidelines, Materials: https://developer.apple.com/design/human-interface-guidelines/materials

## What the HIG says

- Apple platforms have two kinds of material: **Liquid Glass** and **standard materials**.
- Liquid Glass "forms a distinct functional layer for controls and navigation elements, like tab bars and sidebars, that floats above the content layer". Content scrolls and peeks through underneath while controls stay legible.
- **Don't use Liquid Glass in the content layer.** Use standard materials there (iOS offers ultra-thin, thin, regular (default) and thick). The exception: transient controls in the content layer, such as sliders and toggles, take on a glass look while someone is using them.
- **Use Liquid Glass sparingly.** Limit it to the most important functional elements. Overuse distracts from the content.
- Two variants:
  - **Regular** blurs and adjusts the luminosity of what's behind it. Use it when the background could hurt legibility, or when the component holds a lot of text (alerts, sidebars, popovers). **Scroll edge effects** add more blur and lower the opacity of the content behind.
  - **Clear** is highly translucent. **Only use it over visually rich backgrounds** such as photos and video. Over bright content, consider a **dark dimming layer at 35% opacity**.
- Both variants respond to system settings: the user's preferred glass look, **Reduce Transparency** and **Increase Contrast**.
- Use vibrant colors on top of materials for legibility. Consider contrast when you combine blur and vibrancy.

## Translating to the web (Hearthlist PWA)

| HIG concept | CSS approach |
|---|---|
| Regular glass (tab bar, nav bar, sheets) | `background: color-mix(in srgb, var(--surface) 72%, transparent); backdrop-filter: blur(20px) saturate(160%);` plus a 1px inner highlight border |
| Clear glass (controls over job photos) | Lower opacity plus `rgb(15 30 51 / .35)` dimming when the photo is bright |
| Scroll edge effect | A gradient mask at the top and bottom edges of the scroll container |
| Reduce Transparency | `@media (prefers-reduced-transparency: reduce)` swaps in an opaque surface. Where the media query isn't supported, `@supports not (backdrop-filter: blur(1px))` falls back to opaque too. |
| Increase Contrast | `@media (prefers-contrast: more)`: opaque surface plus a solid border |

- Glass goes only on the **tab bar, top navigation bar, sheets and floating action buttons**. Job cards and lists are content: solid surfaces.
- Measure text contrast against the **worst case behind the glass**, not the average (`examples/01-glass-contrast-check`).
