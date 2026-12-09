# ServiGo Design System (`DESIGN.md`)

> Single source of truth for ServiGo UI tokens, typography, spacing, elevation, motion, and shared primitives across Customer, Technician, Support, and Admin portals.

---

## 1. Color Palette (One Neutral + One Accent)

### Neutral Scale
| Token | Value | Role |
| --- | --- | --- |
| `--canvas` | `#f6f9f7` | App background canvas |
| `--surface` | `#ffffff` | Primary card, sidebar, dialog surface |
| `--surface-subtle` | `#f2f6f4` | Secondary panels, hover surfaces, muted pills |
| `--border` | `#dde6e2` | Card, table, and divider hairlines |
| `--border-strong` | `#c5d4ce` | Interactive borders and focused hover borders |
| `--ink` | `#12221e` | Primary headings & high-emphasis body copy |
| `--muted` | `#4c5e58` | Secondary descriptions & labels (`>= 4.5:1` contrast on white) |

### Single Brand Accent (ServiGo Forest Emerald)
| Token | Value | Role |
| --- | --- | --- |
| `--accent` | `#0a6c5b` | Primary action fill, active borders, links |
| `--accent-strong` | `#073d35` | Featured hero banners, dark CTA, footer, primary buttons |
| `--accent-soft` | `#e8f4ef` | Soft active pills, icon badges, selected states |
| `--accent-highlight` | `#d9f14d` | High-contrast lime highlight inside `--accent-strong` surfaces |

### Semantic Status Tones
| Tone | Text | Surface | Border |
| --- | --- | --- | --- |
| `success` | `#0f6d4e` | `#e7f6f0` | `#bde3d4` |
| `warning` | `#8f540c` | `#fff4df` | `#f1d69c` |
| `danger` | `#b3352b` | `#ffecea` | `#f2c2bd` |
| `info` | `#1d568f` | `#ebf3fc` | `#c3daf4` |

*(Dark-mode ready override variables are scoped under `:root[data-theme="dark"]` in `frontend/src/styles/tokens.css`.)*

---

## 2. Typography Scale

- **Font Families**: `"Inter"` (body & UI controls), `"Bricolage Grotesque"` (page & section titles), `"DM Mono"` (eyebrows, reference IDs, kickers).
- **Type Scale**:
  - `--text-2xl`: `28px` mobile / `36px` desktop (`line-height: 1.1`, weight `800`) — Hero / overview figure
  - `--text-xl`: `22px` mobile / `26px` desktop (`line-height: 1.2`, weight `800`) — PageHeading `h2`
  - `--text-lg`: `18px` (`line-height: 1.25`, weight `700`) — Section headings
  - `--text-md`: `15.5px` (`line-height: 1.35`, weight `700`) — Card titles
  - `--text-base`: `14px` (`line-height: 1.55`, weight `400/500`) — Standard body copy, inputs, buttons (mobile body floor >= 14px)
  - `--text-sm`: `13px` (`line-height: 1.45`, weight `500/600`) — Secondary metadata, helper captions, table cells
  - `--text-xs`: `12px` (`line-height: 1.35`, weight `700`) — Status badges & monospace kickers (strict >= 12px legibility floor)

---

## 3. Spacing, Radius & Elevation

- **4 / 8px Spacing Grid**: `--space-1: 4px`, `--space-2: 8px`, `--space-3: 12px`, `--space-4: 16px`, `--space-5: 20px`, `--space-6: 24px`, `--space-8: 32px`, `--space-10: 40px`.
- **Border Radii**: `--radius-sm: 8px`, `--radius-md: 12px`, `--radius-lg: 16px`, `--radius-xl: 22px`, `--radius-full: 9999px`.
- **Shadows**:
  - `--shadow-xs`: `0 1px 2px rgba(7, 61, 53, 0.04)`
  - `--shadow-sm`: `0 4px 12px rgba(7, 61, 53, 0.06)`
  - `--shadow-md`: `0 12px 28px rgba(7, 61, 53, 0.09)`
  - `--shadow-lg`: `0 22px 54px rgba(7, 61, 53, 0.16)`
  - `--focus-ring`: `0 0 0 3px rgba(10, 108, 91, 0.22)`

---

## 4. Motion & Accessibility Rules

- **Transitions**: `150ms–200ms cubic-bezier(0.2, 0.8, 0.2, 1)` animating strictly compositor `transform` and `opacity` (and non-spatial color/border changes).
- **Reduced Motion**: Wrap spatial animations inside `@media (prefers-reduced-motion: no-preference)`.
- **Touch Targets**: Interactive mobile/touch controls (`Button`, `Tabs`, `Input`, `Select`, icon buttons) enforce `min-height: 44px; min-width: 44px`.
- **Contrast**: Body copy uses `--ink` (`#12221e`) or `--muted` (`#4c5e58`) on `#ffffff`/`#f6f9f7` (`>= 4.5:1` WCAG AA).
