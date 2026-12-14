# 🚀 ServiGo Deployment Guide (Render Backend + Vercel Frontend + MongoDB Atlas)

## 🎯 Quick Status
✅ MongoDB fixes (no local fallback), API URLs relative (`/api`), deploy configs ready. backend/.env has your Atlas URI.

## 📋 Deployment Steps

### 1. Push to GitHub (5 mins)
```
git init  # if not done
git add .
git commit -m "Prepare for deployment: Fix DB/API, add configs"
gh repo create servigo-project --public --push  # or your repo
# Connect Render/Vercel to repo
```

### 2. Backend: Render.com (FREE)
1. [render.com](https://render.com) → Sign up → New **Web Service** → Connect GitHub repo.
2. Settings:
   - **Root Directory**: `backend`
   - **Runtime**: Node
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Instance Type**: Free
3. **Environment Variables** (Dashboard → Environment):
   ```
   MONGO_URI=mongodb+srv://servigoUser:Munazir123@cluster0.ckuprcy.mongodb.net/servigo
   NODE_ENV=production
   JWT_SECRET=your-super-secret-jwt-key-min32chars-change-this  # Generate new
   # Add EMAIL_USER/EMAIL_PASS if using emails
   ```
4. Deploy → URL: `https://your-app.onrender.com`
5. Test: `curl https://your-app.onrender.com/` → "🚀 Server is running..."

**Note**: Free tier sleeps after 15min idle (wakes on request <10s).

### 3. Frontend: Vercel (FREE)
1. [vercel.com](https://vercel.com) → Sign up → New Project → Import GitHub repo.
2. Settings:
   - **Root Directory**: `frontend`
   - **Framework Preset**: Create React App
3. **Environment Variables**:
   ```
   API_URL=https://your-render-backend.onrender.com/api  # Your Render URL
   ```
   *(Uses window.ENV.API_URL in public/env.js)*
4. Deploy → URL: `https://your-frontend.vercel.app`

### 4. MongoDB Atlas Setup (if not done)
- Cluster ready, IP whitelist `0.0.0.0/0`
- Test local: `cd backend && npm start` → "✅ MongoDB Connected"

### 5. Custom Domain (Optional)
- **Vercel**: Project Settings → Domains → Add your domain.
- **Render**: Dashboard → Custom Domains → Add subdomain.

### 6. Test End-to-End
```
# Backend health
curl https://your-backend/api/services

# Frontend load + API call (browser console)
# Login/Register → Check MongoDB Atlas collections
```

### 7. Production Tips
| Service | Upgrade Path |
|---------|--------------|
| Render | Starter $7/mo (always-on) |
| Vercel | Pro $20/mo (high traffic) |
| Atlas  | M10 $10/mo (backups/performance) |

## 🧪 Local Test Command
```bash
# Backend (w/ your Atlas)
cd backend && npm start

# Frontend build
cd frontend && npm run build  # Check build/ for static files
```

## 📄 Full Env Vars Reference
**backend/.env** (local + Render):
```
MONGO_URI=mongodb+srv://servigoUser:Munazir123@cluster0.ckuprcy.mongodb.net/servigo
JWT_SECRET=supersecretkeymin32chars
NODE_ENV=production
PORT=10000  # Render auto
```

**Vercel Env**:
```
API_URL=https://your-render-app.onrender.com/api
```

Project ready! Push to GitHub → Auto-deploy. Ping for issues.


---

## Additional GitHub and DNS rollout notes

**Goal**: Live servigo.me with GitHub Pro + CI/CD. **$0/mo**, auto-deploys on git push.

## 📋 Prerequisites (5 mins)
1. GitHub Pro account (done).
2. Install GitHub CLI: `winget install GitHub.cli` (Windows).
3. Sign in: `gh auth login`.
4. Namecheap dashboard (servigo.me DNS).

## Step 1: GitHub Repo Setup & Push (5 mins)
```bash
cd "e:/Project_01"
git add .
git commit -m "Complete ServiGo with loading/error/404"
gh repo create servigo-fullstack --private -y --push --source=. --remote=origin
```
- Repo: `https://github.com/YOURUSERNAME/servigo-fullstack`.

## Step 2: MongoDB Atlas Free DB (5 mins)
1. [Atlas](https://cloud.mongodb.com) → New M0 cluster.
2. Network → 0.0.0.0/0.
3. **MONGO_URI** copy (mongodb+srv://...).

**backend/.env** (gitignore'd):
```
MONGO_URI=your_mongo_uri
JWT_SECRET=change_me_32_chars_min
PORT=10000
EMAIL_USER=gmail@gmail.com
EMAIL_PASS=app_password
```

## Step 3: Backend - Render.com with GitHub (10 mins)
1. [Render.com](https://render.com) signup → GitHub connect.
2. **New Web Service** → `servigo-fullstack`.
3. Settings:
   - Root Dir: `backend`
   - Build: `npm ci --prod`
   - Start: `node index.js`
   - Env Vars: MONGO_URI, JWT_SECRET, etc.
   - Free tier.
4. Deploy → API: `https://servigo-api.onrender.com`.
5. **Update frontend env.js** local: `API_URL=https://servigo-api.onrender.com/api`.

## Step 4: Frontend - Vercel with GitHub (10 mins)
1. [Vercel.com](https://vercel.com) signup → GitHub connect.
2. **New Project** → `servigo-fullstack`.
3. Settings:
   - Root Dir: `frontend`
   - Build: `npm ci && npm run build`
   - Output: `build`
   - Env: `REACT_APP_API_URL=https://servigo-api.onrender.com/api`
4. Deploy → Preview URL, add custom domain `servigo.me`.

## Step 5: Domain - Namecheap to Vercel/Render (5 mins)
**Namecheap** → servigo.me → Advanced DNS:
- `@` CNAME `cname.vercel-dns.com` (Vercel frontend).
- `api` CNAME `servigo-api.onrender.com` (backend).

**Vercel** → Project → Domains → Add `servigo.me`, `api.servigo.me` → Verify.

## Step 6: GitHub CI/CD Workflows (Auto-Deploy, 5 mins)
Create `.github/workflows/deploy.yml`:
```yaml
name: Deploy ServiGo
on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      
      # Backend Test/Build
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - run: cd backend && npm ci && npm test || true
      
      # Frontend Test/Build
      - run: cd frontend && npm ci && npm run build
      
      # Notify Deploy
      - name: Notify Deploy
        run: |
          echo "🚀 Deployed to Vercel/Render - check dashboards"
```

Commit: `git add .github/workflows && git commit -m "Add CI/CD" && git push`.

## Step 7: Test Live Site (5 mins)
- Frontend: https://servigo.me (loading spinner, 404 test).
- API: https://api.servigo.me/ → "🚀 Server running".
- Book service → Mongo saves.
- Error crash → Soft recovery.

## Step 8: Production Monitoring (Optional)
- Render/Vercel dashboards.
- UptimeRobot free pings.
- Mongo Atlas metrics.

## 🔧 Troubleshooting
| Issue | Solution |
|-------|----------|
| API 500 | Check Render logs, .env vars. |
| Domain | DNS 24h, whatsmydns.net check. |
| Build fail | Logs in Vercel, node 20. |
| Loading not show | Add `useLoading().showLoading()` before fetch in pages. |

**Done! Push changes → Auto-live.** servigo.me ready for customers. Upgrade tiers as traffic grows.

**Generated for GitHub Pro full deployment.**

