import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(frontendRoot, "..");
const backendRoot = path.join(repoRoot, "backend");

function fail(msg) {
  console.error(`\n[api-contract-check] FAIL: ${msg}\n`);
  process.exit(1);
}

// 1. Parse Express route mounts in backend/app.js
const appSource = fs.readFileSync(path.join(backendRoot, "app.js"), "utf8");
const varToFile = new Map();
for (const m of appSource.matchAll(/const\s+(\w+)\s*=\s*require\(["']\.\/routes\/([^"']+)["']\)/g)) {
  const fileName = m[2].endsWith(".js") ? m[2] : `${m[2]}.js`;
  varToFile.set(m[1], fileName);
}

const fileToMount = new Map();
for (const m of appSource.matchAll(/app\.use\(\s*["']([^"']+)["']\s*,\s*(\w+)\s*\)/g)) {
  const file = varToFile.get(m[2]);
  if (file) fileToMount.set(file, m[1].replace(/\/+$/, ""));
}

const backendRoutes = [];
const routesRoot = path.join(backendRoot, "routes");

function collectMountedRouteFiles(entryFile) {
  const files = [];
  const visited = new Set();
  const visit = (file) => {
    const resolvedFile = path.resolve(file);
    if (visited.has(resolvedFile) || !fs.existsSync(resolvedFile)) return;
    visited.add(resolvedFile);
    const source = fs.readFileSync(resolvedFile, "utf8");
    files.push({ file: resolvedFile, source });

    for (const match of source.matchAll(/require\(["'](\.[^"']+)["']\)/g)) {
      const dependency = path.resolve(path.dirname(resolvedFile), match[1]);
      const dependencyFile = dependency.endsWith(".js") ? dependency : `${dependency}.js`;
      const relative = path.relative(routesRoot, dependencyFile);
      if (relative.startsWith("..") || path.isAbsolute(relative)) continue;
      visit(dependencyFile);
    }
  };

  visit(entryFile);
  return files;
}

// Include direct health/ready mounts from app.js
for (const m of appSource.matchAll(/app\.(get|post|put|patch|delete)\(\s*["']([^"']+)["']/gi)) {
  backendRoutes.push({ method: m[1].toUpperCase(), path: m[2] });
}

for (const [file, mount] of fileToMount.entries()) {
  const full = path.join(routesRoot, file);
  for (const { source } of collectMountedRouteFiles(full)) {
    for (const m of source.matchAll(
      /router\.(get|post|put|patch|delete)\(\s*["'`]([^"'`]+)["'`]/gi
    )) {
      const method = m[1].toUpperCase();
      const subPath = m[2] === "/" ? "" : m[2];
      const fullPath = `${mount}${subPath}` || "/";
      backendRoutes.push({ method, path: fullPath });
    }
  }
}

function normalizePath(rawPath) {
  const noQuery = rawPath.split("?")[0];
  const prefixed = noQuery.startsWith("/api") || noQuery === "/health" || noQuery === "/ready"
    ? noQuery
    : `/api${noQuery.startsWith("/") ? noQuery : `/${noQuery}`}`;
  return prefixed.replace(/\$\{[^}]+\}/g, ":param").replace(/:[A-Za-z0-9_]+/g, ":param");
}

const backendSet = new Set(
  backendRoutes.map((r) => `${r.method} ${normalizePath(r.path)}`)
);

// 2. Extract every frontend API call across the shared client and adminApiClient.ts
const frontendApiFiles = [
  path.join(frontendRoot, "src/shared/services/api.ts"),
  path.join(frontendRoot, "src/admin/services/adminApiClient.ts"),
];

const frontendCalls = [];
for (const file of frontendApiFiles) {
  const src = fs.readFileSync(file, "utf8");

  // Match apiRequest<...>(path, { method: ... }) or apiRequest(path)
  for (const m of src.matchAll(
    /(?:apiRequest|adminFetch)(?:<[^>]*>|\s)*\(\s*(?:`([^`]+)`|"([^"]+)"|'([^']+)')(?:\s*,\s*\{([\s\S]*?)\})?/g
  )) {
    const rawPath = m[1] || m[2] || m[3];
    const opts = m[4] || "";
    const methodMatch = opts.match(/method:\s*["'](GET|POST|PUT|PATCH|DELETE)["']/i);
    const method = methodMatch ? methodMatch[1].toUpperCase() : "GET";
    frontendCalls.push({ file: path.relative(repoRoot, file), method, rawPath });
  }

  // Match XMLHttpRequest .open("POST", `${...}/admin/...`)
  for (const m of src.matchAll(
    /\.open\(\s*["'](GET|POST|PUT|PATCH|DELETE)["']\s*,\s*`\$\{(?:API_BASE_URL|ADMIN_API_BASE)\}([^`]+)`/gi
  )) {
    frontendCalls.push({
      file: path.relative(repoRoot, file),
      method: m[1].toUpperCase(),
      rawPath: m[2],
    });
  }

  // Match direct fetch(`${API_BASE_URL|ADMIN_API_BASE}/...` (excluding generic ${path} inside wrapper helpers)
  for (const m of src.matchAll(
    /fetch\(\s*`\$\{(?:API_BASE_URL|ADMIN_API_BASE)\}([^`]+)`(?:\s*,\s*\{([\s\S]*?)\})?/g
  )) {
    const rawPath = m[1];
    if (rawPath === "${path}") continue;
    const opts = m[2] || "";
    const methodMatch = opts.match(/method:\s*["'](GET|POST|PUT|PATCH|DELETE)["']/i);
    frontendCalls.push({
      file: path.relative(repoRoot, file),
      method: methodMatch ? methodMatch[1].toUpperCase() : "GET",
      rawPath,
    });
  }
}

// Handle conditional query template suffix cleanly and check against backend routes
const mismatches = [];
for (const call of frontendCalls) {
  const cleanedRaw = call.rawPath
    .replace(/\$\{[a-zA-Z0-9_]+\s*\?[\s\S]*$/, "")
    .replace(/\$\{[^}]*\?\s*[^}]*:\s*[^}]*\}/g, "")
    .replace(/\$\{qs\}/g, "")
    .replace(/\$\{query\}/g, "")
    .replace(/\$\{suffix\}/g, "");
  const normalized = normalizePath(cleanedRaw);
  const sig = `${call.method} ${normalized}`;

  if (!backendSet.has(sig)) {
    mismatches.push(`${call.file}: ${call.method} ${call.rawPath} (normalized: ${sig})`);
  }
}

if (mismatches.length > 0) {
  fail(`Unmatched frontend API call(s):\n  - ${mismatches.join("\n  - ")}`);
}

// 3. Enforce mandatory security & payment contracts
const apiTs = fs.readFileSync(path.join(frontendRoot, "src/shared/services/api.ts"), "utf8");
if (!/POST\s*:\s*|method:\s*["']POST["']/.test(apiTs) || !/Idempotency-Key/.test(apiTs)) {
  fail("shared/services/api.ts must send Idempotency-Key header on POST /api/bookings.");
}
if (/function\s+resetCustomerPassword\s*\([^)]*phone\b/.test(apiTs) || /\/customer\/reset-password[\s\S]{0,160}\bphone\b/.test(apiTs)) {
  fail("Legacy phone-only reset-password contract detected in shared/services/api.ts.");
}

// 4. Verify zero direct fetch() calls outside services / adminApiClient
function walkSrc(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkSrc(p));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(p);
  }
  return out;
}

const allowedFetchFiles = new Set([
  path.normalize(path.join(frontendRoot, "src/shared/services/api.ts")),
  path.normalize(path.join(frontendRoot, "src/admin/services/adminApiClient.ts")),
]);
const strayFetches = [];
for (const file of walkSrc(path.join(frontendRoot, "src"))) {
  if (allowedFetchFiles.has(path.normalize(file))) continue;
  const content = fs.readFileSync(file, "utf8");
  if (/\bfetch\s*\(/.test(content)) {
    strayFetches.push(path.relative(repoRoot, file));
  }
}
if (strayFetches.length > 0) {
  fail(`Direct fetch() call(s) found outside central API layer: ${strayFetches.join(", ")}`);
}

console.log(
  `[api-contract-check] PASS: ${frontendCalls.length} frontend API calls matched against ${backendSet.size} backend routes; Idempotency-Key & central fetch invariants verified.`
);
