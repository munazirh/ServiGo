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

- **`/index.html` and `/manifest.webmanifest`**:
  ```http
  Cache-Control: no-cache, no-store, must-revalidate
  ```
  Ensures browsers always pick up newly deployed Vite hashed bundles cleanly without stale HTML referencing old chunk URLs.
- **Hashed build assets (`/assets/*`)**:
  ```http
  Cache-Control: public, max-age=31536000, immutable
  ```
- **Static brand images / icons (`/assets/*.png`, `/icons/*`, `/favicon*`)**:
  ```http
  Cache-Control: public, max-age=604800, stale-while-revalidate=86400
  ```

## 4. Vercel Example (`frontend/vercel.json`)

```json
{
  "rewrites": [
    { "source": "/(.*)", "destination": "/index.html" }
  ],
  "headers": [
    {
      "source": "/assets/(.*)",
      "headers": [
        { "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }
      ]
    },
    {
      "source": "/index.html",
      "headers": [
        { "key": "Cache-Control", "value": "no-cache, no-store, must-revalidate" }
      ]
    }
  ]
}
```
