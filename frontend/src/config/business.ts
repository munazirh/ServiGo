export interface BusinessConfig {
  brandName: string;
  city: string;
  state: string;
  regionShort: string;
  defaultPincode: string;
  subcities: string[];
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
