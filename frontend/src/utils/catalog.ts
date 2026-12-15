export interface CategoryPreset {
  id: string;
  name: string;
  subtitle: string;
  image: string;
  color: string;
}

export interface BrandItem {
  id: string;
  name: string;
  logo: string;
  specialty: string;
  featured?: boolean;
}

export const CATEGORY_PRESETS: CategoryPreset[] = [
  {
    id: "ac",
    name: "AC",
    subtitle: "Split, Window & Gas",
    image: "/assets/services/ac.png",
    color: "#e8f5ff",
  },
  {
    id: "fridge",
    name: "Fridge",
    subtitle: "Single & Double Door",
    image: "/assets/services/fridge.jpg",
    color: "#eef0ff",
  },
  {
    id: "washer",
    name: "Washing machine",
    subtitle: "Front & Top Load",
    image: "/assets/services/washer.jpg",
    color: "#f0f9f4",
  },
  {
    id: "geyser",
    name: "Geyser",
    subtitle: "Instant & Storage",
    image: "/assets/services/geyser.jpg",
    color: "#fff3ea",
  },
  {
    id: "microwave",
    name: "Microwave",
    subtitle: "Solo & Convection",
    image: "/assets/services/microwave.jpg",
    color: "#fff5ed",
  },
  {
    id: "tv",
    name: "Television",
    subtitle: "LED, QLED & Smart TV",
    image: "/assets/services/tv.jpg",
    color: "#f4efff",
  },
  {
    id: "ro",
    name: "RO Purifier",
    subtitle: "Filter, UV & TDS",
    image: "/assets/services/ro.jpg",
    color: "#e8fbff",
  },
  {
    id: "chimney",
    name: "Kitchen chimney",
    subtitle: "Auto-Clean & Hob",
    image: "/assets/services/chimney.jpg",
    color: "#f5f4f8",
  },
];

export const BRANDS_CATALOG: BrandItem[] = [
  { id: "samsung", name: "Samsung", logo: "/assets/brands/samsung.jpg", specialty: "AC, Fridge, Washer, TV & Microwave", featured: true },
  { id: "lg", name: "LG", logo: "/assets/brands/lg.jpg", specialty: "Dual Inverter AC, Fridge, OLED & Washer", featured: true },
  { id: "whirlpool", name: "Whirlpool", logo: "/assets/brands/whirlpool.jpg", specialty: "Fridge, Washing Machine & AC", featured: true },
  { id: "voltas", name: "Voltas", logo: "/assets/brands/voltas.jpg", specialty: "Split/Window AC & Water Coolers", featured: true },
  { id: "bosch", name: "Bosch", logo: "/assets/brands/bosch.jpg", specialty: "Front-Load Washers, Dryers & Dishwashers", featured: true },
  { id: "daikin", name: "Daikin", logo: "/assets/brands/daikin.svg", specialty: "Inverter Split & Cassette AC", featured: true },
  { id: "haier", name: "Haier", logo: "/assets/brands/haier.svg", specialty: "Refrigerator, AC, Geyser & Washer", featured: true },
  { id: "ifb", name: "IFB", logo: "/assets/brands/ifb.svg", specialty: "Front-Load Washer, Microwave & Chimney", featured: true },
  { id: "godrej", name: "Godrej", logo: "/assets/brands/godrej.svg", specialty: "AC, Refrigerator & Washing Machine" },
  { id: "panasonic", name: "Panasonic", logo: "/assets/brands/panasonic.svg", specialty: "AC, Microwave, Washer & Smart TV" },
  { id: "hitachi", name: "Hitachi", logo: "/assets/brands/hitachi.svg", specialty: "Split/Window AC & Cooling Systems" },
  { id: "bluestar", name: "Blue Star", logo: "/assets/brands/bluestar.svg", specialty: "Inverter AC & Commercial Cooling" },
  { id: "sony", name: "Sony", logo: "/assets/brands/sony.svg", specialty: "BRAVIA LED/OLED & Home Theatre" },
  { id: "lloyd", name: "Lloyd", logo: "/assets/brands/lloyd.svg", specialty: "AC, Washing Machine & LED TV" },
  { id: "carrier", name: "Carrier", logo: "/assets/brands/carrier.svg", specialty: "Split & Window Air Conditioners" },
  { id: "ogeneral", name: "O General", logo: "/assets/brands/ogeneral.svg", specialty: "Heavy-Duty Split & Window AC" },
  { id: "kent", name: "Kent", logo: "/assets/brands/kent.svg", specialty: "RO + UV Water Purifiers & Softeners" },
  { id: "aquaguard", name: "Aquaguard", logo: "/assets/brands/aquaguard.svg", specialty: "RO, UV & Copper Guard Purifiers" },
  { id: "havells", name: "Havells", logo: "/assets/brands/havells.svg", specialty: "Storage/Instant Geysers & Kitchen" },
  { id: "bajaj", name: "Bajaj", logo: "/assets/brands/bajaj.svg", specialty: "Water Heaters, Microwaves & Fans" },
  { id: "philips", name: "Philips", logo: "/assets/brands/philips.svg", specialty: "Smart TV, Audio & Home Appliances" },
  { id: "xiaomi", name: "Xiaomi", logo: "/assets/brands/xiaomi.svg", specialty: "Smart Android TV & Water Purifiers" },
  { id: "onida", name: "Onida", logo: "/assets/brands/onida.svg", specialty: "AC, Washer, Microwave & LED TV" },
  { id: "toshiba", name: "Toshiba", logo: "/assets/brands/toshiba.svg", specialty: "Smart TV, Washer & Kitchen Hoods" },
];

export const POPULAR_SEARCH_TAGS = [
  "AC servicing",
  "Gas refill",
  "Fridge",
  "Washing machine",
  "Geyser",
  "RO filter",
  "Chimney",
  "Wall mount TV",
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
  { label: "11:00 AM", value: "11:00" },
  { label: "12:00 PM", value: "12:00" },
  { label: "1:00 PM", value: "13:00" },
  { label: "2:00 PM", value: "14:00" },
  { label: "3:00 PM", value: "15:00" },
  { label: "4:00 PM", value: "16:00" },
  { label: "5:00 PM", value: "17:00" },
  { label: "6:00 PM", value: "18:00" },
  { label: "7:00 PM", value: "19:00" },
  { label: "8:00 PM", value: "20:00" },
];

export function getCategoryPreset(category: string): CategoryPreset {
  const key = String(category || "").toLowerCase().trim();
  const found = CATEGORY_PRESETS.find((c) => c.id === key || key.includes(c.id));
  return (
    found || {
      id: key || "general",
      name: category ? category.toUpperCase() : "Service",
      subtitle: "Verified experts",
      image: "/assets/services/ac.png",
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
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
