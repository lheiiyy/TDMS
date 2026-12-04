# Design tokens (FS-15-FIX, FS-15-EXACT)

Source: the approved Claude Design prototype (Handover §1), read by Leo's Claude session on 2026-12-03 and written in issue #120. All colours are tokens in `apps/web/src/index.css` (one file); `apps/web/src/theme.test.ts` checks text contrast 4.5:1 or better and the focus ring and input border 3:1 or better, in light and dark; it also checks that the dark block overrides every token except the ones listed as the same in both modes (accent, on-accent, warning, the navigation tokens and the FS-15-EXACT brand tokens). The pairs in "Accepted exceptions" below are the only ones taken out of those checks. FS-15-EXACT (issue #128) matched the sign-in, change-password and shell screens to the prototype values in `docs/design/prototype-spec.md`. Light and dark follow the system setting; there is no manual switch. Navigation (sidebar, rail, bottom bar, More sheet) is dark in both modes.

## Colour tokens

| Token (`--tdms-*`)             | Light                              | Dark                           | Use                                                                                                              |
| ------------------------------ | ---------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| canvas                         | `#f4f5ef`                          | `#1a1a12`                      | main background                                                                                                  |
| surface                        | `#ffffff`                          | `#26261b`                      | card, input background (dark value derived)                                                                      |
| ink                            | `#1b1d16`                          | `#ffffff`                      | title and body text                                                                                              |
| ink-secondary                  | `#5c6254`                          | `#b9bca6`                      | secondary text                                                                                                   |
| ink-muted                      | `#6b7163`                          | `#a3a68f`                      | muted text (dark value derived)                                                                                  |
| eyebrow                        | `#5d7210`                          | `#c8dc2e`                      | eyebrow text                                                                                                     |
| line                           | `#eceee6`                          | `#3a3a2a`                      | card border (dark value derived)                                                                                 |
| input-line                     | `#d6d8cd`                          | `#4a4a38`                      | input border (prototype value; dark is the derived secondary line); accepted exception, see below                |
| accent                         | `#c8dc2e`                          | same                           | active navigation item and primary button fill; never text on a light background                                 |
| on-accent                      | `#17170f`                          | same                           | text on the accent (weight 800 on buttons)                                                                       |
| secondary-line / secondary-ink | `#d6d8cd` / `#4a5043`              | `#4a4a38` / `#d4d6c4`          | secondary button (white, 1.5 px border)                                                                          |
| danger                         | `#b3261e`                          | `#ff8a80`                      | errors                                                                                                           |
| warning                        | `#ffb020`                          | same                           | fill or icon only, never text                                                                                    |
| nav                            | `#1d1d14`                          | same                           | sidebar background                                                                                               |
| nav-ink                        | `#d4d6c4`                          | same                           | navigation text and icons                                                                                        |
| nav-label                      | `#7d806b`                          | same                           | group label (10.5 px, 800, uppercase, 0.09 em); prototype value, accepted exception (4.18:1 on `nav`), see below |
| nav-line                       | `#2e2e22`                          | same                           | separator, hover on navigation                                                                                   |
| focus                          | `#4a5a0c`                          | `#c8dc2e`                      | focus ring on the canvas and cards                                                                               |
| nav-focus                      | `#c8dc2e`                          | same                           | focus ring inside the dark navigation                                                                            |
| card-line                      | `#e3e5dc`                          | `#3a3a2a`                      | sign-in card border (dark derived)                                                                               |
| card-shadow                    | `0 10px 40px rgb(23 23 15 / 0.06)` | `0 10px 40px rgb(0 0 0 / 0.3)` | sign-in card shadow (dark derived)                                                                               |
| input-icon                     | `#8a8f80`                          | `#8d907a`                      | leading field icon, decorative (dark derived)                                                                    |
| field-hover                    | `#f1f2ec`                          | `#303022`                      | show/hide button hover (dark derived)                                                                            |
| panel                          | `#f6f7f1`                          | `#1f1f16`                      | password rule box (dark derived)                                                                                 |
| notice-bg / notice-ink         | `#fdf1dc` / `#8f5306`              | `#3a2e14` / `#ffd27a`          | notice banner (session ended) (dark derived)                                                                     |
| danger-bg                      | `#fde8e6`                          | `#3d1f1c`                      | form error box (dark derived)                                                                                    |
| success                        | `#2b6e2f`                          | `#7bd14a`                      | met-rule icon (not used yet; dark derived)                                                                       |
| link / link-hover              | `#4a6a10` / `#17170f`              | `#c8dc2e` / `#ffffff`          | text links (no link on the built screens yet; dark derived)                                                      |
| brand / brand-hover            | `#17170f` / `#2b2b1e`              | same                           | brand panel, header, bottom bar, primary button and its hover                                                    |
| brand-shade                    | `#6f9a1f`                          | same                           | inner shadow of the lime logo mark                                                                               |
| on-brand                       | `#ffffff`                          | same                           | text on `brand`                                                                                                  |
| nav-muted / nav-copy           | `#a7aa94` / `#c9cbb5`              | same                           | brand sub line and inactive bottom-bar label / brand panel paragraph                                             |
| nav-raised / nav-raised-hover  | `#26261b` / `#303022`              | same                           | account pill and menu-button hover                                                                               |
| header-ink                     | `#e8eacc`                          | same                           | short name in the account pill                                                                                   |
| nav-handle                     | `#4a4a38`                          | same                           | More sheet handle                                                                                                |

Accepted exceptions (owner decision, 2026-12-04, FS-15-EXACT, issue #128): to match the prototype exactly, these pairs stay below their WCAG 2.2 limit and are listed by name in `ACCEPTED_CONTRAST_EXCEPTIONS` in `theme.test.ts`, which checks that the list has exactly these entries and that each ratio is still the accepted one. Revisit on a real user report.

| Pair                  | Limit | Light  | Dark   |
| --------------------- | ----- | ------ | ------ |
| input-line on surface | 3:1   | 1.44:1 | 1.69:1 |
| input-line on canvas  | 3:1   | 1.32:1 | 1.94:1 |
| nav-label on nav      | 4.5:1 | 4.18:1 | 4.18:1 |

Every other pair keeps its limit. The field box shows a 3 px focus ring with `:focus-within`, so a focused field is marked by more than its border.

## Shapes and type

- Navigation items: radius 11 px, text 14 px weight 600, icons 21 px. The height is the 44 px touch minimum (the prototype's 42 px is rounded up because the existing e2e check requires 44 by 44 px targets). Hover: `brightness(1.15)`.
- Header 60 px (`--spacing-header`), sidebar 236 px (`--spacing-sidebar`), bottom bar 68 px (`--spacing-bar`); the bottom bar gives way to the rail at 760 px (`--breakpoint-md`), and the rail to the sidebar at 1024 px.
- Auth card: radius 22 px, padding 28 px. Field box: 52 px, border 1.5 px, radius 13 px. Primary button: 54 px, radius 14 px, `brand` fill with a lime arrow; secondary button 54 px, radius 14 px. Show/hide and Sign out keep a 44 px hit area (the prototype's 38 and 40 px are rounded up).
- Figtree (variable, Latin) for all text; JetBrains Mono (variable, Latin) for IDs (the Employee ID field).

## Sources and licences

| Item                                  | Source                                                                                                                                           | Licence                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Figtree                               | npm `@fontsource-variable/figtree` 5.3.0 (`figtree-latin-wght-normal.woff2`, bundled by Vite)                                                    | SIL Open Font License 1.1 (`LICENSE` in the package)                |
| JetBrains Mono                        | npm `@fontsource-variable/jetbrains-mono` 5.3.0 (`jetbrains-mono-latin-wght-normal.woff2`)                                                       | SIL Open Font License 1.1                                           |
| Material Symbols Rounded (weight 400) | path data from the one-off tarball `@material-symbols/svg-400` 0.50.0, committed as strings in `apps/web/src/shell/icons.tsx` (not a dependency) | Apache License 2.0, notice in `apps/web/src/shell/ICONS-LICENSE.md` |

No request to an outside server is made at run time: fonts and icons are served by the app.

## Screenshots

`docs/screens/fs-15-exact/` (FS-15-EXACT; `docs/screens/fs-15-fix/` keeps the FS-15-FIX set), Chromium only, 360, 768 and 1280 px, light and dark. Refresh with `FS15FIX_UPDATE_SCREENS=1 npm run e2e -w apps/web -- --project=chromium`.
