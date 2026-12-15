export interface BusinessConfig {
  brandName: string;
  city: string;
  state: string;
  regionShort: string;
  defaultPincode: string;
  subcities: string[];
  serviceableCities: string[];
  serviceablePincodePrefixes: string[];
  serviceAreaCenter: { latitude: number; longitude: number };
  maxServiceRadiusKm: number;
  helplineDisplay: string;
  helplineTel: string;
  whatsappNumber: string;
  upiId: string;
  supportHours: string;
  /**
   * Owner confirmation flags — keep false until the business owner confirms exact
   * commercial policies, rating averages, completed counts, or promotional offers.
   * When false, UI hides unverified marketing claims and renders only live DB facts.
   */
  verifiedClaims: {
    showAggregateRating: boolean;
    aggregateRatingValue: string;
    showCompletedJobsClaim: boolean;
    completedJobsClaimValue: string;
    showWarrantyClaim: boolean;
    warrantyDays: number;
    showOffers: boolean;
  };
  offers: Array<{ label: string; title: string; code: string; tone: "blue" | "lime" }>;
}

export const BUSINESS_CONFIG: BusinessConfig = {
  brandName: "ServiGo",
  city: "Godda",
  state: "Jharkhand",
  regionShort: "Godda, JH",
  defaultPincode: "814133",
  subcities: [
    "Godda Town",
    "Mahagama",
    "Poriyahat",
    "Pathargama",
    "Basantrai",
    "Lalmatia",
    "Urjanagar",
  ],
  serviceableCities: [
    "godda",
    "mahagama",
    "poriyahat",
    "poreyahat",
    "pathargama",
    "basantrai",
    "lalmatia",
    "urjanagar",
    "boarijor",
    "boarijore",
    "meherma",
    "thakurgangti",
    "sundarpahari",
  ],
  serviceablePincodePrefixes: ["8141"],
  serviceAreaCenter: { latitude: 24.8255, longitude: 87.2135 },
  maxServiceRadiusKm: 45,
  helplineDisplay: "+91 79705 03756",
  helplineTel: "+917970503756",
  whatsappNumber: "917970503756",
  upiId: "7970503756@ybl",
  supportHours: "8:00 AM to 9:00 PM daily",
  verifiedClaims: {
    showAggregateRating: false,
    aggregateRatingValue: "",
    showCompletedJobsClaim: false,
    completedJobsClaimValue: "",
    showWarrantyClaim: false,
    warrantyDays: 0,
    showOffers: false,
  },
  offers: [],
};

export const NOT_AVAILABLE_HERE_MSG =
  "Sorry, we are not available here. ServiGo currently serves Godda & nearby areas (Godda Town, Mahagama, Poriyahat, Pathargama, Basantrai, Lalmatia, Urjanagar).";

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function isServiceableLocation(input: {
  city?: string;
  pincode?: string;
  latitude?: number | null;
  longitude?: number | null;
}): { ok: boolean; reason?: string } {
  const pin = String(input.pincode || "").trim();
  if (
    /^\d{6}$/.test(pin) &&
    !BUSINESS_CONFIG.serviceablePincodePrefixes.some((p) => pin.startsWith(p))
  ) {
    return { ok: false, reason: NOT_AVAILABLE_HERE_MSG };
  }
  const cityNorm = String(input.city || "").trim().toLowerCase();
  if (
    cityNorm &&
    !BUSINESS_CONFIG.serviceableCities.some((allowed) => cityNorm.includes(allowed))
  ) {
    return { ok: false, reason: NOT_AVAILABLE_HERE_MSG };
  }
  if (typeof input.latitude === "number" && typeof input.longitude === "number") {
    const km = distanceKm(
      input.latitude,
      input.longitude,
      BUSINESS_CONFIG.serviceAreaCenter.latitude,
      BUSINESS_CONFIG.serviceAreaCenter.longitude
    );
    if (km > BUSINESS_CONFIG.maxServiceRadiusKm) {
      return { ok: false, reason: NOT_AVAILABLE_HERE_MSG };
    }
  }
  return { ok: true };
}
