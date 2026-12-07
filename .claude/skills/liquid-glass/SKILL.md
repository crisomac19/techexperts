---
name: liquid-glass
description: "Hearthlist's Apple-style Liquid Glass visual language for the web: translucent layered materials for bars, sheets and floating controls, depth and motion, mapped to Hearthlist brand tokens, with contrast, reduced-transparency, reduced-motion and performance safeguards. Use when designing or styling surfaces, navigation chrome or motion."
metadata:
  roster-id: S26
---

# Liquid Glass, Hearthlist edition

Liquid Glass is the translucent, layered material Apple introduced across its platforms in 2025. We borrow the **feel** (light, depth, content-first chrome), not Apple's assets: no SF Symbols or Apple UI images.

## Where glass goes
Only on **chrome that floats above content**: tab bar, top navigation bar on scroll, bottom sheets, the floating "+ Add job" button, toasts. **Content stays solid**: job cards, forms, photos, text blocks.

## CSS recipe
```css
:root {
  --glass-bg: rgb(255 255 255 / 0.72);
  --glass-bg-dark: rgb(15 30 51 / 0.72);   /* Dark Blue #0F1E33 */
  --glass-border: rgb(255 255 255 / 0.45);
  --glass-tint: rgb(42 111 127 / 0.08);    /* Hearth Teal wash */
  --glass-blur: 20px;
}
.glass { background: linear-gradient(var(--glass-tint), var(--glass-tint)), var(--glass-bg);
  -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(160%);
  backdrop-filter: blur(var(--glass-blur)) saturate(160%);
  border: 1px solid var(--glass-border); box-shadow: 0 8px 24px rgb(15 30 51 / 0.12); }
@supports not (backdrop-filter: blur(1px)) { .glass { background: #FFFFFF; } }
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) { .glass { background: #FFFFFF; backdrop-filter: none; } }
@media (prefers-reduced-motion: reduce) { .glass { transition: none; } }
```
(`prefers-reduced-transparency` isn't supported everywhere; the solid fallbacks cover the rest.)

## Contrast safeguards (WCAG 2.2 AA)
- Text on glass needs **4.5:1 against the worst-case content behind it**. Test over a white card, a dark photo and the brand gradient. If it fails, raise opacity (≥ 0.85) or add a solid label backing.
- Icons and focus rings on glass: 3:1. The 2 px Hearth Teal focus ring stays visible on every glass surface.

## Depth and motion
Two or three elevation levels at most. Motion: 150–250 ms ease-out, springy only for small confirmations (claim, check-off). Everything non-essential is off under reduced motion.

## Performance
Few blurred layers at once (blur is expensive on phones); don't blur large scrolling areas; test on a mid-range Android.

## Deliverables
Component specs in `docs/design/` (states, sizes, tokens used, contrast results) and the CSS in `site/app/css/`.
