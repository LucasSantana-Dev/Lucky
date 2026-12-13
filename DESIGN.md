# Lucky design

The full brand language (cat, lockups, wordmark, banners) lives in
`packages/frontend/branding/BRANDING_GUIDE.md`; the decision is
`decisions/2026-10-07-brand-retro-maneki-edo-purple.md`; the diagnosis and owner picks are in
`docs/design/identity-brief.md`. This file is the short contract every surface builds against.

## Identity

- **Source:** the owner's picks on 2026-10-07 from a board of human-made maneki-neko work
  (Rick Calzi, Zellene Guanlao, Jesslin Lee), after rejecting the neon system as "generic AI".
- **Theme:** flat retro Japanese print maneki-neko.
- **Genre reference (form only):** mid-century Japanese screen-print and matchbox labels: two
  or three spot inks on cream paper, one thick ink line.
- **Exclusions:** neon, glow, gradients, sparkles, drop shadows, 3D, glassmorphism, red-and-gold
  as the signature, agent-drawn SVG cats, retyping the wordmark in a font.
- **Signature family:** the winking cat (ink-oval open eye), the Edo purple sun disc, the custom
  LUCKY lettering, the katakana ラッキー.

## Tokens

Surfaces use only these. Contrast is against Cream unless noted.

| Token       | HEX       | Use                                                    |
| ----------- | --------- | ------------------------------------------------------ |
| Edo purple  | `#52387B` | signature: sun disc, dark field, katakana, links (7.7) |
| Ink         | `#211D2E` | outlines, wordmark and text on light (13.3)            |
| Vermilion   | `#B83A24` | small accents, eyebrows; never large fields (4.6)      |
| Gold        | `#C9922E` | koban and decoration only; never text (2.2)            |
| Cream paper | `#F3E6CB` | light background; text on Edo purple (7.7 there)       |

Type: the LUCKY wordmark is `packages/frontend/branding/source/wordmark.svg` (never a font).
In images (banners, social preview, recap card, year recap): Dela Gothic One for eyebrows, numbers,
URLs and ラッキー; Manrope 600 for body. On the site and dashboard: Manrope only (400 to 800, titles
at 800); no second display face (owner decision, 2026-12-13).
Heading rhythm: Manrope's space is narrow (0.20em), so titles keep tracking light (display -0.02em,
h1 -0.015em, h2 -0.01em, 0 below 20px) and add word-spacing (0.04 to 0.05em) to keep words apart.
Gaps: eyebrow to title 6px, title to subtitle 8px, heading to content 16 to 24px, sections 48px.
The top bar does not repeat the page title from lg up (the H1 is right below it).

Shapes: square ink frames and full circles (the sun disc); flat fills; one ink stroke weight per
piece. No rounded-rectangle cards with soft shadows.

## Surfaces

| Surface                                             | Status                                                                                                                                           |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Banners, social preview, og-image, avatar, app icon | built by `cat_cutout.py` and `banners.py`                                                                                                        |
| Weekly recap card (`packages/render`)               | to redraw in this language before 2026-10-11 18:00 UTC                                                                                           |
| Site and dashboard UI                               | owner chose "player escuro" on 2026-11-29 and the streaming-app layout on 2026-12-13 (see below) |

## Site and dashboard: streaming-app layout

Approved by the owner on 2026-12-13 after rejecting an editorial pass (square ink frames, Dela
Gothic numbers, cream text) as "too editorial, not dynamic". Reference for form: Spotify and YouTube
Music web players. Identity stays Lucky's: Edo purple brand, the cat in the menu, no gradients or glow.

- Shell: near-black canvas (`#0d0b12`) with rounded panels (`rounded-xl`, `#18151f`) for the menu
  and the content; 8 px gap between panels from `lg` up.
- Player bar fixed at the bottom of every logged-in page: track and vote on the left, shuffle,
  previous, play/pause, skip and repeat with progress in the middle, queue and volume on the right.
- Icons: lucide only, the same set across menu, player and titles.
- Filters, periods and toggles in the page are pill chips, not tabs or selects.
- The now-playing header takes its color from the cover, read in the browser; a fixed palette
  color when the cover cannot be read. No backend image processing.
- Rollout: 4 PRs in one deploy batch (base shell, music pages, admin, public site).
