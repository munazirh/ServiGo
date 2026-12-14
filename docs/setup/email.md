# ServiGo Email OTP & Delivery Setup Guide (`docs/setup/email.md`)

ServiGo uses **Email-only 6-digit OTP verification** for new account activation (`signup_verify`) and password recovery (`password_reset`). No SMS or phone OTP is used anywhere in the platform.

---

## 1. Choosing an Email Provider (`EMAIL_PROVIDER`)

Cloud platforms such as Render often block or throttle outbound SMTP ports (`25`, `465`, `587`). **HTTPS API providers (`resend` or `brevo`) are strongly recommended for production.**

| `EMAIL_PROVIDER` | Transport | When to Use | Required Secret |
| :--- | :--- | :--- | :--- |
| **`resend`** *(Recommended)* | HTTPS REST API (`api.resend.com`, 8s timeout + 1 retry) | Production on Render / Vercel / Fly / Docker | `RESEND_API_KEY` |
| **`brevo`** | HTTPS REST API (`api.brevo.com`, 8s timeout + 1 retry) | Alternative high-deliverability HTTPS relay | `BREVO_API_KEY` |
| **`smtp`** *(Default fallback)* | Nodemailer SMTP | Local testing or self-hosted VPS with open SMTP ports | `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS` |

---

## 2. Verifying `servigo.me` Domain & DNS Records

To prevent OTP emails from landing in spam or failing DMARC checks, verify `servigo.me` inside your chosen provider's dashboard (Resend or Brevo) and publish these DNS records at your domain registrar / Cloudflare DNS:

1. **SPF (`TXT` record on `@` or provider subdomain)**:
   - Include your provider's SPF mechanism (e.g., for Resend return-path subdomain `send.servigo.me`, add the exact `MX` and `TXT "v=spf1 include:amazonses.com ~all"` records given by the Resend dashboard; for Brevo use `include:spf.brevo.com`).
2. **DKIM (`TXT` or `CNAME` records)**:
   - Publish the provider's RSA public-key `TXT` records (e.g., `resend._domainkey.servigo.me`) so receiving mail servers cryptographically verify every `noreply@servigo.me` message.
3. **DMARC (`TXT` record on `_dmarc.servigo.me`)**:
   ```text
   Name:  _dmarc
   Type:  TXT
   Value: v=DMARC1; p=quarantine; rua=mailto:dmarc@servigo.me; adkim=r; aspf=r;
   ```
   *(Start with `p=none` while testing, then move to `p=quarantine` / `p=reject` after verifying SPF + DKIM pass in Gmail/Outlook headers.)*

---

## 3. Environment Variables Reference

### Local Development (`backend/.env`)
```env
NODE_ENV=development
OTP_SECRET=local_dev_otp_secret_please_replace_with_32_plus_chars
EMAIL_PROVIDER=smtp
EMAIL_FROM=ServiGo <noreply@servigo.me>
OTP_RESET_ALLOWED_ROLES=customer,technician
# When EMAIL_USER / EMAIL_PASS are left empty in NODE_ENV=development,
# codes print safely in the local dev terminal ([DEV EMAIL OTP]) only.
```

### Production Hosting (Render Dashboard)
```env
NODE_ENV=production
OTP_SECRET=<random secret, at least 32 chars> # REQUIRED for production
EMAIL_PROVIDER=resend                         # resend | brevo | smtp
EMAIL_FROM=ServiGo <noreply@servigo.me>
RESEND_API_KEY=<your_resend_api_key>          # or BREVO_API_KEY if EMAIL_PROVIDER=brevo
OTP_RESET_ALLOWED_ROLES=customer,technician   # admin & support are always excluded
```

The Render Blueprint generates `OTP_SECRET` as a 256-bit random value. For an existing Render service that is not synced from the Blueprint, add a random secret of at least 32 characters in the Render Environment settings before deploying.

> **Production Safety Rule**: If `NODE_ENV=production` and provider credentials are missing, OTP endpoints return `503 EMAIL_NOT_CONFIGURED`. Plaintext codes are **never** printed to production logs. If provider delivery fails, the just-created OTP token is voided and the API returns `503 EMAIL_SEND_FAILED`.

---

## 4. Testing with a Real Inbox

1. Configure `EMAIL_PROVIDER=resend` (with your verified `servigo.me` sender domain + `RESEND_API_KEY`) or a test SMTP inbox (e.g., Mailtrap / Ethereal / Resend test mode).
2. Request a password reset OTP:
   ```bash
   curl -X POST http://localhost:5001/api/auth/otp/request \
     -H "Content-Type: application/json" \
     -d '{"email":"your-real-inbox@gmail.com","purpose":"password_reset"}'
   ```
3. Confirm you receive the branded **ServiGo Security** email with a 6-digit code ("Valid for 10 minutes").
4. Open the verified email's **"Show original"** / raw headers and confirm:
   - `SPF: PASS`
   - `DKIM: PASS` (`d=servigo.me`)
   - `DMARC: PASS`
5. Enter the 6 digits inside the UI (`LoginPanel` -> *Forgot password?* or post-signup verification) to verify completion end-to-end.
When deploying through the repository's Render Blueprint, `OTP_SECRET` is generated as a 256-bit random value. For an existing Render service not synced from the Blueprint, add a random secret of at least 32 characters in the Render Environment settings before deploying.
