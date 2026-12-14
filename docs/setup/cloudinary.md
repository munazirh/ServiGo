# Cloudinary Image Upload Setup (`docs/setup/cloudinary.md`)

ServiGo supports direct, resized WebP/JPEG uploads to **Cloudinary** for Admin Services, Products, and Avatars.  
If Cloudinary keys are omitted, the backend safely logs a warning and falls back to saving validated images under `/uploads` on local disk.

---

## 1. Create a Free Cloudinary Account
1. Go to [https://cloudinary.com/users/register_free](https://cloudinary.com/users/register_free) and create a free Programmable Media account.
2. In your **Cloudinary Dashboard**, locate **API Environment / Product Environment Credentials**:
   - **Cloud Name** (e.g. `dservigo123`)
   - **API Key** (numeric string)
   - **API Secret** (click the eye icon to reveal; never commit this to git)

---

## 2. Configure Environment Variables

### Local Development (`backend/.env`)
Add these lines to `backend/.env`:
```env
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret
```

### Hosting Dashboard (Render / Production)
1. Open your ServiGo Backend service in the Render dashboard.
2. Navigate to **Environment → Environment Variables**.
3. Add `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`.
4. Save changes to redeploy.

The same three variables are available as `sync: false` entries in `backend/render.yaml`. Add the values in Render's Environment settings. If an API secret was pasted into a chat or screenshot, rotate it in Cloudinary before adding the replacement value.

---

## 3. Verify Your First Upload
1. Start or reload the portal and sign in as Admin.
2. Open **Catalog → Services** -> click **Add service** (or **Edit details**).
3. Drop, paste, or upload an image file (`jpeg`, `png`, `webp`, or `avif` up to 5MB).
4. Watch the determinate progress bar hit `100%` and verify the saved service image URL begins with `https://res.cloudinary.com/<your_cloud_name>/image/upload/`.
5. Thumbnails automatically receive `f_auto,q_auto` responsive sizing parameters via `imageUrl()`.

---

## 4. Security Notes
- **KYC Documents (Technician Aadhaar/PAN/Certificates)** intentionally stay out of public Cloudinary folders; see `../CHANGELOG.md` for future authenticated delivery setup.
- Replacing or soft-deleting a Service/Product automatically cleans up its previous Cloudinary `publicId` best-effort after database save succeeds.
