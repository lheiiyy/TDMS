# Design tokens (FS-15-FIX)

Source: the approved Claude Design prototype (Handover §1), read by Leo's Claude session on 2026-12-03 and written in issue #120. All colours are tokens in `apps/web/src/index.css` (one file); `apps/web/src/theme.test.ts` checks text contrast 4.5:1 or better and the focus ring 3:1 or better, in light and dark. Light and dark follow the system setting; there is no manual switch. Navigation (sidebar, rail, bottom bar, More sheet) is dark in both modes.

## Colour tokens

| Token (`--tdms-*`)             | Light                 | Dark                  | Use                                                                                                                        |
| ------------------------------ | --------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| canvas                         | `#f4f5ef`             | `#1a1a12`             | main background                                                                                                            |
| surface                        | `#ffffff`             | `#26261b`             | card, input background (dark value derived)                                                                                |
| ink                            | `#1b1d16`             | `#ffffff`             | title and body text                                                                                                        |
| ink-secondary                  | `#5c6254`             | `#b9bca6`             | secondary text                                                                                                             |
| ink-muted                      | `#6b7163`             | `#a3a68f`             | muted text (dark value derived)                                                                                            |
| eyebrow                        | `#5d7210`             | `#c8dc2e`             | eyebrow text                                                                                                               |
| line                           | `#eceee6`             | `#3a3a2a`             | card border (dark value derived)                                                                                           |
| input-line                     | `#d6d8cd`             | `#4a4a38`             | input border (dark value derived)                                                                                          |
| accent                         | `#c8dc2e`             | same                  | active navigation item and primary button fill; never text on a light background                                           |
| on-accent                      | `#17170f`             | same                  | text on the accent (weight 800 on buttons)                                                                                 |
| secondary-line / secondary-ink | `#d6d8cd` / `#4a5043` | `#4a4a38` / `#d4d6c4` | secondary button (white, 1.5 px border)                                                                                    |
| danger                         | `#b3261e`             | `#ff8a80`             | errors                                                                                                                     |
| warning                        | `#ffb020`             | same                  | fill or icon only, never text                                                                                              |
| nav                            | `#1d1d14`             | same                  | sidebar background                                                                                                         |
| nav-ink                        | `#d4d6c4`             | same                  | navigation text and icons                                                                                                  |
| nav-label                      | `#8d907a`             | same                  | group label (10.5 px, 800, uppercase, 0.09 em); the prototype's `#7d806b` is 4.18:1 on `nav`, so `#8d907a` (5.2:1) is used |
| nav-line                       | `#2e2e22`             | same                  | separator, hover on navigation                                                                                             |
| focus                          | `#4a5a0c`             | `#c8dc2e`             | focus ring on the canvas and cards                                                                                         |
| nav-focus                      | `#c8dc2e`             | same                  | focus ring inside the dark navigation                                                                                      |

Known limits: the input border is a prototype value and is below 3:1 against its surface in both modes (the field is also marked by its label and shape); the dark input border `#4a4a38` is likewise about 1.7:1. Not a text pair, so not tested.

## Shapes and type

- Navigation items: radius 11 px, text 14 px weight 600, icons 21 px. The height is the 44 px touch minimum (the prototype's 42 px is rounded up because the existing e2e check requires 44 by 44 px targets).
- Buttons: radius 8 px (small), 12 px (primary and secondary, full width). Inputs: radius 12 px.
- Figtree (variable, Latin) for all text; JetBrains Mono (variable, Latin) for IDs (the Employee ID field).

## Sources and licences

| Item                                  | Source                                                                                                                                           | Licence                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Figtree                               | npm `@fontsource-variable/figtree` 5.3.0 (`figtree-latin-wght-normal.woff2`, bundled by Vite)                                                    | SIL Open Font License 1.1 (`LICENSE` in the package)                |
| JetBrains Mono                        | npm `@fontsource-variable/jetbrains-mono` 5.3.0 (`jetbrains-mono-latin-wght-normal.woff2`)                                                       | SIL Open Font License 1.1                                           |
| Material Symbols Rounded (weight 400) | path data from the one-off tarball `@material-symbols/svg-400` 0.50.0, committed as strings in `apps/web/src/shell/icons.tsx` (not a dependency) | Apache License 2.0, notice in `apps/web/src/shell/ICONS-LICENSE.md` |

No request to an outside server is made at run time: fonts and icons are served by the app.

## Screenshots

`docs/screens/fs-15-fix/`, Chromium only, 360, 768 and 1280 px, light and dark. Refresh with `FS15FIX_UPDATE_SCREENS=1 npm run e2e -w apps/web -- --project=chromium`.
