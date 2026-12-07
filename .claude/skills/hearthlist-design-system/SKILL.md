---
name: hearthlist-design-system
description: "Hearthlist's design system: brand tokens (colors, gradient, neutrals, functional colors), typography (Inter and DM Serif Display scale and weights), spacing, radius, core components, micro-interactions, dark mode and brand voice, from the product document. Use whenever choosing a color, font, size, spacing, component or wording."
metadata:
  roster-id: S27
---

# Hearthlist design system

Source: `docs/hearthlist-product-document.md` Part 3 (design system and tokens) and Part 4 (visual style guide).

## Colors
Primary: Deep Navy `#1E3A5F`, Hearth Teal `#2A6F7F`, Sage Green `#3FA796`, Soft Mint `#8CCB9B`, Honey `#F2C46D`, Coral `#F28C5B`, Terracotta `#E0674F`.
Neutrals: Dark Blue `#0F1E33` (text), Medium Gray `#5B6675`, Light Gray `#F4F6F8` (app background), Border `#E3E7EC`, White.
Functional: Success `#17804F`, Warning `#9A5B00`, Error `#C0392B`, Info `#1D6FB8`.
The warm gradient is decorative or for large display text only. No hex values outside `css/tokens.css`.

## Type
Inter for UI and body (body ≥ 16 px for reading); DM Serif Display only for big headlines and marketing moments. Scale: H3 30/1.3 Inter 600, H4 24, H5 20 Inter 500, body 16/1.6, small 14, caption 12 Inter 500. Mobile: H1 36, H2 30. Weights 400/500/600/700; tabular numerals for costs and dates.

## Spacing and radius
Spacing: 4, 8, 16, 24, 32, 48, 64 px. Radius: 2, 4, 8, 16 px, full. Cards 12 px on the landing page.

## Components (app)
Bottom tab bar (Home, Jobs, Add, Pros, Profile), job card (status, due date, room, photos, claimer initials, DIY/pro tag), bottom sheets for quick-add and filters, Snap-to-Task capture, Pro Match & Quote card, toasts, skeletons, empty states.

## Micro-interactions
Buttons: 150 ms lift, 98% press. Focus: 2 px Hearth Teal ring, 2 px offset, never removed. Check-off: Sage Green fill + 250 ms checkmark. Claim: initials pop + toast "Ryan's got the gutters." All non-essential motion off under reduced motion.

## Dark mode
Follows `prefers-color-scheme` with a Settings toggle. Surfaces Deep Navy / `#0F1E33`, text `#F4F6F8`, accents shift to Soft Mint and Honey.

## Voice
Calm, warm, plain, solution-first; never blame a partner; celebrate small wins.
