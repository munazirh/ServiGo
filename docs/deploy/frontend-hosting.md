# ServiGo Frontend Hosting & Security Headers Guide

Recommended HTTP headers for static hosting (Vercel `vercel.json`, Netlify `_headers`, Cloudflare Pages, or Nginx) serving the Vite production build from `frontend/build`.

> Note: These headers are documented here for host-level enforcement and are not forced via meta tags during local dev so hot-reload / dev tools remain uninterrupted.

## 1. Content-Security-Policy (Recommended Baseline)

```http
Content-Security-Policy:
  default-src 'self';
  script-src 'self';
  style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
  font-src 'self' https://fonts.gstatic.com data:;
  img-src 'self' data: blob: https://res.cloudinary.com https://api.qrserver.com;
  connect-src 'self' https://*.onrender.com wss://*.onrender.com https://res.cloudinary.com https://*.ingest.sentry.io;
  frame-ancestors 'none';
  base-uri 'self';
  form-action 'self';
  object-src 'none';
```

### Adjustment Notes
- Replace `https://*.onrender.com` / `wss://*.onrender.com` with your exact API custom domain (e.g. `https://api.servigo.me wss://api.servigo.me`) once configured.
- If Cloudinary direct browser uploads are enabled via signed presets, keep `https://res.cloudinary.com` (and `https://api.cloudinary.com` if direct unsigned/signed upload is triggered from browser; currently uploads go through `/api/admin/uploads/*`).
- Remove `https://api.qrserver.com` once QR generation moves to an in-browser QR SVG library or self-hosted endpoint.

## 2. Companion Security Headers

```http
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: geolocation=(self), camera=(), microphone=(), payment=()
Strict-Transport-Security: max-age=31536000; includeSubDomains
```

## 3. Caching Policy

- **`/index.html` and `/manifest.json`**:
  ```http
  Cache-Control: no-cache, no-store, must-revalidate
  ```
  Ensures browsers always pick up newly deployed Vite hashed bundles cleanly without stale HTML referencing old chunk URLs.
- **Hashed build assets (`/assets/*`)**:
  ```http
  Cache-Control: public, max-age=31536000, immutable
  ```
- **Static brand images / icons (`/favicon.ico`, `/favicon.svg`, `/favicon-16x16.png`, `/favicon-32x32.png`, `/apple-touch-icon.png`, `/android-chrome-192x192.png`, `/android-chrome-512x512.png`, `/maskable-512x512.png`, `/safari-pinned-tab.svg`, `/og-image.png`)**:
  ```http
  Cache-Control: public, max-age=604800, stale-while-revalidate=86400
  ```
  Ensure `{ "handle": "filesystem" }` (or static precedence) executes **before** any SPA catch-all rewrite to `/index.html` so social crawlers (WhatsApp, X, LinkedIn) and browsers receive the raw icon/image MIME types (`200`) rather than HTML.

## 4. Vercel Example (`frontend/vercel.json`)

```json
{
  "version": 2,
  "builds": [
    {
      "src": "package.json",
      "use": "@vercel/static-build",
      "config": { "distDir": "build" }
    }
  ],
  "routes": [
    {
      "src": "/(favicon\\.ico|favicon\\.svg|favicon-16x16\\.png|favicon-32x32\\.png|apple-touch-icon\\.png|android-chrome-192x192\\.png|android-chrome-512x512\\.png|maskable-512x512\\.png|safari-pinned-tab\\.svg|og-image\\.png)",
      "headers": {
        "Cache-Control": "public, max-age=604800, stale-while-revalidate=86400"
      },
      "continue": true
    },
    {
      "src": "/manifest\\.json",
      "headers": {
        "Cache-Control": "no-cache, must-revalidate"
      },
      "continue": true
    },
    { "handle": "filesystem" },
    { "src": "/(.*)", "dest": "/index.html" }
  ]
}
```
