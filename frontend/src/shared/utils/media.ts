export function imageUrl(
  rawUrl?: string,
  opts: { w?: number; h?: number; fit?: "fill" | "fit" | "limit" } = {}
): string {
  const url = String(rawUrl || "").trim();
  if (!url) return "";
  const match = url.match(/^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/i);
  if (!match) return url;
  const [, prefix, rest] = match;
  if (/^(f_|q_|w_|h_|c_)/.test(rest.split("/")[0] || "")) return url;
  const parts = ["f_auto", "q_auto"];
  if (opts.w) parts.push(`w_${Math.round(opts.w)}`);
  if (opts.h) parts.push(`h_${Math.round(opts.h)}`);
  if (opts.w || opts.h) parts.push(`c_${opts.fit || "fill"}`);
  return `${prefix}${parts.join(",")}/${rest}`;
}

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₹${Math.round(safe).toLocaleString("en-IN")}`;
}
