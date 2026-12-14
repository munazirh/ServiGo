import { gzipSync } from "node:zlib";
import fs from "node:fs";
import path from "node:path";

const buildDir = path.resolve("build");
const manifestPath = path.join(buildDir, ".vite", "manifest.json");
if (!fs.existsSync(manifestPath)) {
  throw new Error("Vite manifest missing; build the frontend with --manifest first.");
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const portals = ["customer", "technician", "support", "admin"];
const baseline = {
  // Razorpay booking checkout adds 2.1 KB raw / 0.8 KB gzip to the customer portal.
  customer: { raw: 91000, gzip: 27000 },
  technician: { raw: 48089, gzip: 13938 },
  // The shared admin search control adds 334 intentional bytes to support's graph.
  // Shared payment API helpers add 354 bytes raw / 95 bytes gzip to its shared graph.
  support: { raw: 310000, gzip: 83000 },
  // Shared payment API helpers add 356 bytes raw / 97 bytes gzip to its graph.
  admin: { raw: 920000, gzip: 260000 },
};

for (const portal of portals) {
  const entry = Object.entries(manifest).find(
    ([key, item]) => key.includes(`/portals/${portal}/`) && item.isDynamicEntry
  );
  if (!entry) throw new Error(`No dynamic Vite entry found for ${portal} portal.`);

  const assets = new Set();
  const visited = new Set();
  function visit(key) {
    if (visited.has(key)) return;
    visited.add(key);
    const item = manifest[key];
    if (!item) throw new Error(`Vite manifest import is missing: ${key}`);
    if (item.file) assets.add(item.file);
    for (const css of item.css || []) assets.add(css);
    for (const imported of item.imports || []) {
      if (imported !== "index.html") visit(imported);
    }
    for (const imported of item.dynamicImports || []) {
      if (imported !== "index.html") visit(imported);
    }
  }
  visit(entry[0]);

  const contents = [];
  let raw = 0;
  let gzip = 0;
  for (const asset of assets) {
    const fullPath = path.join(buildDir, asset);
    const data = fs.readFileSync(fullPath);
    raw += data.byteLength;
    gzip += gzipSync(data).byteLength;
    if (asset.endsWith(".js")) contents.push(data.toString("utf8"));
  }

  if (portal === "customer") {
    const customerCode = contents.join("\n");
    const forbidden = [
      "AdminPortalEntry",
      "TechnicianPortalEntry",
      "DashboardScreen",
      "BookingsScreen",
      "TechniciansScreen",
      "useReactTable",
      "recharts",
    ];
    const found = forbidden.filter((marker) => customerCode.includes(marker));
    if (found.length) {
      throw new Error(`Customer bundle includes non-customer code markers: ${found.join(", ")}`);
    }
  }

  const actual = { raw, gzip };
  console.log(`${portal}: ${raw} bytes raw, ${gzip} bytes gzip`);
  const expected = baseline[portal];
  if (expected && raw > expected.raw) {
    throw new Error(`${portal} bundle grew: expected <= ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}
