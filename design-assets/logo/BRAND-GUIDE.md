# ServiGo Brand Identity Guide

> **ServiGo** — *Repair. Track. Relax.*  
> Doorstep Home Appliance Care Marketplace · Godda, Jharkhand

---

## 1. Brand Mark & Lockups

ServiGo's primary emblem is the **S-Gear** (Concept A): an architectural 8-tooth precision gear housing a balanced geometric **S** monogram and a kinetic lime orbital arc (`#d9f14d`), visually paired with the outlined **Bricolage Grotesque Bold** wordmark.

| Asset Variant | Source File | Usage |
| :--- | :--- | :--- |
| **Symbol (Color)** | `servigo-symbol.svg` | Light canvas (`#f7faf8`, `#ffffff`), app rails (`72px`), technician/customer topbars |
| **Symbol (Light/White)** | `servigo-symbol-white.svg` | Dark forest (`#073d35`), brand green (`#0a6c5b`), photo overlays |
| **Symbol (Mono Dark / Current)** | `servigo-symbol-mono-dark.svg`, `servigo-symbol-mono.svg` | Embossing, receipts, CSS/HTML masks |
| **Horizontal Lockup** | `servigo-logo-horizontal.svg` (`-white`, `-mono-dark`, `-mono`) | Headers, footers, login panels, checkout cards, print banners, signboards |
| **Stacked Lockup** | `servigo-logo-stacked.svg` (`-white`, `-mono-dark`, `-mono`) | Square social avatars, uniform chests, packaging badges |
| **Favicon & Tab Icons** | `favicon.svg`, `favicon.ico`, `favicon-16x16.png`, `favicon-32x32.png`, `safari-pinned-tab.svg` | Browser tabs & pinned tabs (light + dark OS chrome themes) |
| **PWA & Mobile Icons** | `apple-touch-icon.png`, `android-chrome-192x192.png`, `android-chrome-512x512.png`, `maskable-512x512.png` | Home screen install icons & email avatar header |
| **Social Share Card** | `og-image.png` (`1200×630` from `og-image.svg`) | WhatsApp, Facebook, X/Twitter, and LinkedIn link previews |

---

## 2. Clear Space & Minimum Sizes

- **Clear Space**: Maintain clear space equal to at least **`0.25×` the symbol height** (i.e. `16px` grid margin around a `64px` symbol) on all four sides of any lockup.
- **Minimum Screen Sizes**:
  - **Symbol only**: minimum **`16 × 16 px`** (browser favicons, dense rails).
  - **Horizontal lockup**: minimum **`96 px` wide** (≈ `24 px` high). Below `96 px` width, switch to the symbol only.
  - **Stacked lockup**: minimum **`80 px` wide** (≈ `52 px` high).
- **Minimum Physical Print Sizes**:
  - Symbol ≥ `12 mm`; Horizontal lockup ≥ `40 mm` wide.

---

## 3. Color Palette & Contrast Rules

| Token | Hex | Role |
| :--- | :--- | :--- |
| **Forest** (`--brand-dark`) | `#073d35` | Primary emblem fill, `"Servi"` wordmark on light backgrounds, favicon/app-icon tile background |
| **Brand Green** (`--brand`) | `#0a6c5b` | `"Go"` wordmark on light surfaces, active brand surfaces |
| **Lime** (`--lime`) | `#d9f14d` | Kinetic gear orbital arc accent & `"Go"` wordmark **only on dark (`#073d35` / `#0a6c5b`) backgrounds** |
| **Soft Green** (`--soft-green`) | `#e8f5ef` | Subtle UI badge washes behind dark symbols |
| **Canvas** (`--canvas`) | `#f7faf8` | Default light background canvas |
| **Ink** (`--ink`) | `#13231f` | Monochrome dark ink alternative |

### Contrast & Placement Rules
- **Never** set light lime (`#d9f14d`) wordmarks directly on white or `#f7faf8` light canvas. On light surfaces, `"ServiGo"` always uses **Forest `#073d35` + Brand Green `#0a6c5b`**.
- On dark `#073d35` or `#0a6c5b` surfaces, switch to the **`-white.svg`** variant (`#ffffff` + `#d9f14d`).
- Inside `BrandLogo`, font paths are baked to pure vectors so wordmark shapes remain crisp without requiring local font installs.

---

## 4. Do's and Don'ts

- **Do** use the official SVG master files (`servigo-symbol*.svg`, `servigo-logo-horizontal*.svg`, `servigo-logo-stacked*.svg`) directly for print and digital.
- **Do** preserve the exact aspect ratio when scaling.
- **Don't** add drop shadows, outer glows, bevels, or gradients to the symbol.
- **Don't** substitute another font for `"ServiGo"` or rotate the gear/S inside static badges (only `GearLoader` animates rotation while loading).
- **Don't** place the full-color dark emblem over low-contrast dark photos without a scrim or switching to `-white.svg`.

---

## 5. Vendor Guidance: Signboards, Uniforms & Vehicle Stickers

When sending artwork to local signboard shops, T-shirt/shirt printers, or bike/van vinyl decal cutters:
- **Always share the vector `.svg` files** from `design-assets/logo/` — **never** send PNG screenshots.
- **Recommended lockup**: Use **`servigo-logo-horizontal.svg`** (or **`servigo-logo-horizontal-white.svg`** on dark emerald green shirts/boards) for shop fascia boards, technician shirt chests/backs, ID cards, and service-kit bags.
- **Single-color vinyl / embroidery**: Use **`servigo-logo-horizontal-mono-dark.svg`** (or `-white` variant converted to 1-color cut) so multi-tone arcs aren't misregistered on stitch machines.

---

## 6. Regenerating Web & Mobile Rasters

Whenever a master `.svg` in `design-assets/logo/` is edited, regenerate all `frontend/public/` PNG and ICO icons deterministically by running from the repository root (`ServiGo-main`):

```bash
node scripts/generate-brand-assets.mjs
```

This script re-builds `favicon.svg` (enforcing `< 2 KB`), `favicon.ico` (16/32/48 multi-size), `favicon-16x16.png`, `favicon-32x32.png`, `apple-touch-icon.png`, `android-chrome-192x192.png`, `android-chrome-512x512.png`, `maskable-512x512.png`, `safari-pinned-tab.svg`, and `og-image.png`.
