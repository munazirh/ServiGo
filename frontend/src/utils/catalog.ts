export interface CategoryPreset {
  id: string;
  name: string;
  subtitle: string;
  image: string;
  color: string;
}

export const CATEGORY_PRESETS: CategoryPreset[] = [
  {
    id: "ac",
    name: "AC",
    subtitle: "Repair & service",
    image: "/assets/ac-service.png",
    color: "#e8f5ff",
  },
  {
    id: "fridge",
    name: "Fridge",
    subtitle: "Cooling experts",
    image:
      "https://images.unsplash.com/photo-1571175443880-49e1d25b2bc5?auto=format&fit=crop&w=500&q=85",
    color: "#eef0ff",
  },
  {
    id: "washer",
    name: "Washing machine",
    subtitle: "All models",
    image:
      "https://images.unsplash.com/photo-1626806819282-2c1dc01a5e0c?auto=format&fit=crop&w=500&q=85",
    color: "#f0f9f4",
  },
  {
    id: "geyser",
    name: "Geyser",
    subtitle: "Repair & install",
    image:
      "https://images.unsplash.com/photo-1584622650111-993a426fbf0a?auto=format&fit=crop&w=500&q=85",
    color: "#fff3ea",
  },
  {
    id: "microwave",
    name: "Microwave",
    subtitle: "Quick fixes",
    image:
      "https://images.unsplash.com/photo-1574269909862-7e1d70bb8078?auto=format&fit=crop&w=500&q=85",
    color: "#fff5ed",
  },
  {
    id: "tv",
    name: "Television",
    subtitle: "Screen & sound",
    image:
      "https://images.unsplash.com/photo-1593784991095-a205069470b6?auto=format&fit=crop&w=500&q=85",
    color: "#f4efff",
  },
];

export const OFFERS = [
  { label: "FIRST SERVICE", title: "Flat ₹150 off", code: "FIRST150", tone: "blue" },
  { label: "AC CARE", title: "Service at ₹499", code: "COOL499", tone: "lime" },
];

export const SERVICE_AREA_SUBCITIES = [
  "Godda Town",
  "Mahagama",
  "Poriyahat",
  "Pathargama",
  "Basantrai",
  "Lalmatia",
  "Urjanagar",
];

export const TIME_SLOTS = [
  { label: "9:00 AM", value: "09:00" },
  { label: "10:00 AM", value: "10:00" },
  { label: "11:30 AM", value: "11:30" },
  { label: "2:00 PM", value: "14:00" },
  { label: "4:30 PM", value: "16:30" },
  { label: "6:00 PM", value: "18:00" },
];

export function getCategoryPreset(category: string): CategoryPreset {
  const key = String(category || "").toLowerCase().trim();
  const found = CATEGORY_PRESETS.find((c) => c.id === key || key.includes(c.id));
  return (
    found || {
      id: key || "general",
      name: category ? category.toUpperCase() : "Service",
      subtitle: "Verified experts",
      image: "/assets/ac-service.png",
      color: "#e8f5ef",
    }
  );
}

export function statusToTone(
  status?: string
): "green" | "amber" | "blue" | "red" {
  switch (status) {
    case "assigned":
    case "in_progress":
    case "approved":
      return "green";
    case "completed":
    case "resolved":
    case "closed":
      return "blue";
    case "cancelled":
    case "rejected":
    case "urgent":
      return "red";
    default:
      return "amber";
  }
}

export function formatBookingStatus(status?: string): string {
  if (!status) return "Pending";
  return status.replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
}

export function getInitials(name?: string): string {
  const parts = String(name || "SG")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "SG";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
