import { useEffect, useId, useMemo, useRef, useState } from "react";
import { BrandLogo } from "../../components/BrandLogo";
import { Icon, LazyImage } from "../../components/Icons";
import { CardsSkeleton } from "../../components/loading";
import { EmptyState } from "../../components/ui";
import { BUSINESS_CONFIG } from "../../config/business";
import { COPY } from "../../copy";
import { resolveMediaUrl } from "../../shared/services/api";
import { formatINR, imageUrl } from "../../shared/utils/media";
import type { BookingItem, ProductItem, ServiceItem } from "../../types";
import {
  BRANDS_CATALOG,
  CATEGORY_PRESETS,
  getCategoryPreset,
  POPULAR_SEARCH_TAGS,
} from "../../utils/catalog";

const RECENT_SEARCH_KEY = "servigo-recent-searches";

const HOME_FAQS = [
  {
    q: "How soon can a verified technician visit?",
    a: `Same-day and next-day time slots are available across ${BUSINESS_CONFIG.city} and nearby areas between 9 AM and 6 PM.`,
  },
  ...(BUSINESS_CONFIG.verifiedClaims.showWarrantyClaim
    ? [
        {
          q: `What does the ${BUSINESS_CONFIG.verifiedClaims.warrantyDays}-day service warranty cover?`,
          a: `If the exact same issue recurs within ${BUSINESS_CONFIG.verifiedClaims.warrantyDays} days of service completion, a technician revisits at zero labor charge.`,
        },
      ]
    : []),
  {
    q: "Can I pay after inspection via UPI or Cash?",
    a: "Yes. Pay securely with UPI, cards, or other Razorpay methods enabled for your account, or pay cash on visit. Razorpay payments are verified automatically.",
  },
];

function getTimeGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return "Good morning";
  if (hr < 17) return "Good afternoon";
  return "Good evening";
}

function getRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCH_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
  } catch {
    return [];
  }
}

function saveRecentSearch(q: string) {
  const clean = q.trim();
  if (clean.length < 2) return;
  try {
    const prev = getRecentSearches().filter((x) => x.toLowerCase() !== clean.toLowerCase());
    localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify([clean, ...prev].slice(0, 5)));
  } catch {
    // ignore storage errors
  }
}

interface CustomerHomeProps {
  userName?: string;
  services: ServiceItem[];
  products: ProductItem[];
  bookings: BookingItem[];
  loadingServices: boolean;
  catalogError?: string;
  activeCategory: string;
  onCategoryChange: (cat: string) => void;
  onOpenService: (service: ServiceItem) => void;
  onOpenCatalog: (cat?: string, searchTerm?: string) => void;
  onBook: (idOrCat?: string) => void;
  onTrack: () => void;
  onSupport: () => void;
  onRefreshServices: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function CustomerHome({
  userName,
  services,
  products,
  bookings,
  loadingServices,
  catalogError = "",
  activeCategory,
  onCategoryChange,
  onOpenService,
  onOpenCatalog,
  onBook,
  onTrack,
  onSupport,
  onRefreshServices,
  onNotify,
}: CustomerHomeProps) {
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [placeholderIdx, setPlaceholderIdx] = useState(0);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => getRecentSearches());
  const [brandsModalOpen, setBrandsModalOpen] = useState(false);
  const [brandQuery, setBrandQuery] = useState("");
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [marqueeVisible, setMarqueeVisible] = useState(true);
  const [tabHidden, setTabHidden] = useState(
    () => typeof document !== "undefined" && document.hidden
  );
  const [searchVisible, setSearchVisible] = useState(true);
  const brandsHeadingId = useId();
  const marqueeRef = useRef<HTMLDivElement | null>(null);
  const searchSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onVis = () => setTabHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observers: IntersectionObserver[] = [];
    if (marqueeRef.current) {
      const ob = new IntersectionObserver(
        (entries) => setMarqueeVisible(entries[0]?.isIntersecting ?? true),
        { threshold: 0.05 }
      );
      ob.observe(marqueeRef.current);
      observers.push(ob);
    }
    if (searchSectionRef.current) {
      const ob2 = new IntersectionObserver(
        (entries) => setSearchVisible(entries[0]?.isIntersecting ?? true),
        { threshold: 0.05 }
      );
      ob2.observe(searchSectionRef.current);
      observers.push(ob2);
    }
    return () => observers.forEach((o) => o.disconnect());
  }, []);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced || tabHidden || !searchVisible || searchFocused || query.trim().length > 0) {
      return;
    }
    const id = window.setInterval(() => {
      setPlaceholderIdx((i) => (i + 1) % COPY.rotatingHomeSearchPrompts.length);
    }, 3200);
    return () => window.clearInterval(id);
  }, [tabHidden, searchVisible, searchFocused, query]);

  const firstName = userName?.split(" ")[0] || "";
  const greeting = firstName ? `${getTimeGreeting()}, ${firstName}!` : `${getTimeGreeting()}!`;

  const searchMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return services
      .filter((s) => `${s.name} ${s.description} ${s.category}`.toLowerCase().includes(q))
      .slice(0, 5);
  }, [services, query]);

  const categoryPreviewServices = useMemo(() => {
    if (activeCategory === "all") return [];
    return services.filter((s) => s.category.toLowerCase() === activeCategory);
  }, [services, activeCategory]);

  const visibleServices = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = services.filter((s) => {
      if (activeCategory !== "all" && s.category.toLowerCase() !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return `${s.name} ${s.description} ${s.category}`.toLowerCase().includes(q);
    });
    return filtered.slice(0, q || activeCategory !== "all" ? 6 : 3);
  }, [services, activeCategory, query]);

  const bookAgainItems = useMemo(() => {
    const seen = new Set<string>();
    const list: BookingItem[] = [];
    for (const b of bookings) {
      if (b.status === "cancelled") continue;
      if (seen.has(b.serviceName)) continue;
      seen.add(b.serviceName);
      list.push(b);
      if (list.length >= 5) break;
    }
    return list;
  }, [bookings]);

  const realReviews = useMemo(
    () =>
      bookings
        .filter((b) => b.status === "completed" && typeof b.rating === "number" && b.rating > 0)
        .slice(0, 4),
    [bookings]
  );

  const brandRows = useMemo(
    () => [BRANDS_CATALOG.slice(0, 12), BRANDS_CATALOG.slice(12)],
    []
  );

  const filteredBrands = useMemo(() => {
    const q = brandQuery.trim().toLowerCase();
    if (!q) return BRANDS_CATALOG;
    return BRANDS_CATALOG.filter((b) => `${b.name} ${b.specialty}`.toLowerCase().includes(q));
  }, [brandQuery]);

  const handleApplySearch = (term: string) => {
    setQuery(term);
    saveRecentSearch(term);
    setRecentSearches(getRecentSearches());
    setSearchFocused(false);
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard?.writeText(code);
    } catch {
      // ignore clipboard restriction
    }
    setCopiedCode(code);
    onNotify(`Offer code ${code} copied!`);
    window.setTimeout(() => setCopiedCode(null), 1800);
  };

  return (
    <div>
      {/* Search Bar Above Hero */}
      <section
        ref={searchSectionRef}
        className="cust-search-section cust-search-top"
        aria-label="Search home services"
      >
        <div className="cust-search-bar">
          <Icon name="search" size={18} />
          <div className="cust-search-input-wrap">
            {!query && !searchFocused && (
              <span
                key={placeholderIdx}
                className="cust-search-placeholder-anim"
                aria-hidden="true"
              >
                {COPY.rotatingHomeSearchPrompts[placeholderIdx]}
              </span>
            )}
            <input
              type="search"
              aria-label="Search appliance services"
              placeholder={searchFocused ? COPY.rotatingHomeSearchPrompts[placeholderIdx] : ""}
              value={query}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => window.setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && query.trim()) {
                  handleApplySearch(query);
                  onOpenCatalog(activeCategory, query.trim());
                }
              }}
            />
          </div>
          {query && (
            <button
              type="button"
              className="cust-search-clear"
              aria-label="Clear search"
              onClick={() => setQuery("")}
            >
              <Icon name="close" size={15} />
            </button>
          )}
          <button
            type="button"
            className="cust-search-go"
            aria-label={query.trim() ? `Browse services matching ${query.trim()}` : "Browse all services"}
            onClick={() => {
              if (query.trim()) {
                handleApplySearch(query);
                onOpenCatalog(activeCategory, query.trim());
              } else {
                onOpenCatalog(activeCategory);
              }
            }}
          >
            <Icon name="arrow" size={17} />
          </button>
        </div>

        {(searchFocused || query.trim().length > 0) && (
          <div className="cust-search-dropdown cust-search-dropdown-float">
            {query.trim().length > 0 && (
              <div className="cust-search-results">
                <div className="cust-search-results-head">
                  <small>
                    {searchMatches.length > 0
                      ? `Matching services (${searchMatches.length})`
                      : "No direct matches"}
                  </small>
                  <button
                    type="button"
                    className="cust-link-btn"
                    onMouseDown={() => {
                      saveRecentSearch(query);
                      onOpenCatalog("all", query.trim());
                    }}
                  >
                    Browse catalog →
                  </button>
                </div>
                {searchMatches.length > 0 ? (
                  <div className="cust-search-result-list">
                    {searchMatches.map((srv) => (
                      <div key={srv._id} className="cust-search-result-item">
                        <button
                          type="button"
                          className="cust-search-result-main"
                          onMouseDown={() => {
                            saveRecentSearch(srv.name);
                            onOpenService(srv);
                          }}
                        >
                          <div className="cust-search-result-copy">
                            <b>{srv.name}</b>
                            <small className="cust-tnum">
                              {getCategoryPreset(srv.category).name} · {srv.etaMinutes || 60} mins ·{" "}
                              {formatINR(srv.price)}
                            </small>
                          </div>
                        </button>
                        <button
                          type="button"
                          className="cust-btn cust-btn-primary cust-btn-compact"
                          onMouseDown={() => {
                            saveRecentSearch(srv.name);
                            onBook(srv._id);
                          }}
                        >
                          Book
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="cust-search-empty-hint">
                    Try another appliance keyword or tap Browse catalog to view every service.
                  </p>
                )}
              </div>
            )}
            {recentSearches.length > 0 && !query.trim() && (
              <div>
                <small>Recent searches</small>
                <div className="cust-chip-row">
                  {recentSearches.map((item) => (
                    <button
                      type="button"
                      key={item}
                      className="cust-tag-chip"
                      onMouseDown={() => handleApplySearch(item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div>
              <small>Popular searches</small>
              <div className="cust-chip-row">
                {POPULAR_SEARCH_TAGS.map((tag) => (
                  <button
                    type="button"
                    key={tag}
                    className="cust-tag-chip"
                    onMouseDown={() => handleApplySearch(tag)}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Clean Photographic Hero (Unified studio-light theme across Mobile & Desktop) */}
      <section className="cust-hero" aria-label="ServiGo home care welcome">
        <div className="cust-hero-copy">
          <span className="cust-hero-kicker">
            <Icon name="shield" size={14} />{" "}
            {BUSINESS_CONFIG.verifiedClaims.showWarrantyClaim
              ? `${BUSINESS_CONFIG.verifiedClaims.warrantyDays}-DAY SERVICE WARRANTY`
              : `VERIFIED CARE · ${BUSINESS_CONFIG.city.toUpperCase()}`}
          </span>
          <h1>
            <span className="cust-hero-greet">{greeting}</span>
            <span>Repairs that feel effortless.</span>
          </h1>
          <p className="cust-hero-sub">
            Verified AC, fridge, washer, geyser &amp; RO experts at your doorstep with clear upfront rates.
          </p>
          <div className="cust-hero-actions">
            <button type="button" className="cust-btn cust-hero-cta" onClick={() => onBook()}>
              <Icon name="plus" size={16} /> Book a technician
            </button>
            <button type="button" className="cust-btn cust-btn-secondary" onClick={onTrack}>
              Track bookings
            </button>
          </div>
        </div>

        <div className="cust-hero-media">
          <picture className="cust-hero-picture">
            <source
              media="(max-width: 767px)"
              type="image/webp"
              srcSet="/assets/servigo-technician-mobile-480.webp 480w, /assets/servigo-technician-mobile-720.webp 720w"
              sizes="100vw"
            />
            <source
              media="(max-width: 767px)"
              type="image/jpeg"
              srcSet="/assets/servigo-technician-mobile-720.jpg"
            />
            <source
              media="(min-width: 768px)"
              type="image/webp"
              srcSet="/assets/servigo-technician-desktop-960.webp"
            />
            <img
              src="/assets/servigo-technician-desktop-960.jpg"
              alt="ServiGo verified appliance repair technician"
              className="cust-hero-img"
              width={960}
              height={1280}
              loading="eager"
              decoding="sync"
              fetchPriority="high"
            />
          </picture>
          <div className="cust-hero-shade" aria-hidden="true" />
        </div>
      </section>

      {/* Categories Grid */}
      <section className="cust-section" aria-label="Service categories">
        <div className="cust-section-head">
          <div>
            <h2>What needs fixing today?</h2>
            <p>Tap an appliance category to browse services</p>
          </div>
          <button
            type="button"
            className="cust-link-btn"
            onClick={() => {
              onCategoryChange("all");
              onOpenCatalog("all");
            }}
          >
            All services →
          </button>
        </div>

        <div className="cust-cat-grid">
          {CATEGORY_PRESETS.map((cat) => (
            <button
              type="button"
              key={cat.id}
              className={`cust-cat-tile ${activeCategory === cat.id ? "is-active" : ""}`}
              onClick={() =>
                onCategoryChange(activeCategory === cat.id ? "all" : cat.id)
              }
            >
              <div className="cust-cat-thumb">
                <LazyImage src={cat.image} alt={cat.name} />
              </div>
              <div>
                <b>{cat.name}</b>
                <small>{cat.subtitle}</small>
              </div>
            </button>
          ))}
        </div>

        {activeCategory !== "all" && (
          <div className="cust-cat-inline-panel" role="region" aria-label={`${getCategoryPreset(activeCategory).name} services`}>
            <div className="cust-cat-inline-head">
              <div>
                <h3>{getCategoryPreset(activeCategory).name} services</h3>
                <p>Select a service to book a verified technician right away</p>
              </div>
              <div className="cust-cat-inline-actions">
                <button
                  type="button"
                  className="cust-link-btn"
                  onClick={() => onOpenCatalog(activeCategory)}
                >
                  View all →
                </button>
                <button
                  type="button"
                  className="cust-icon-btn"
                  aria-label="Close category services"
                  onClick={() => onCategoryChange("all")}
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
            </div>
            {loadingServices ? (
              <CardsSkeleton count={2} />
            ) : categoryPreviewServices.length === 0 ? (
              <p className="cust-search-empty-hint">
                No active services in this category right now.
              </p>
            ) : (
              <div className="cust-cat-inline-grid">
                {categoryPreviewServices.map((srv) => (
                  <article className="cust-cat-inline-card" key={srv._id}>
                    <div
                      className="cust-cat-inline-info"
                      onClick={() => onOpenService(srv)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onOpenService(srv);
                        }
                      }}
                    >
                      <b>{srv.name}</b>
                      <small className="cust-tnum">
                        {srv.etaMinutes || 60} mins · {formatINR(srv.price)}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="cust-btn cust-btn-primary cust-btn-compact"
                      onClick={() => onBook(srv._id)}
                    >
                      Book now
                    </button>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Book Again (returning customers only) */}
      {bookAgainItems.length > 0 && (
        <section className="cust-section" aria-label="Book again">
          <div className="cust-section-head">
            <div>
              <h2>Book again</h2>
              <p>Quickly repeat one of your recent visits</p>
            </div>
          </div>
          <div className="cust-hscroll" tabIndex={0} role="region" aria-label="Book again services">
            {bookAgainItems.map((bk) => (
              <article className="cust-book-again-card" key={bk._id}>
                <span className="cust-service-cat">{bk.category}</span>
                <b>{bk.serviceName}</b>
                <small className="cust-tnum">{formatINR(bk.price)}</small>
                <button
                  type="button"
                  className="cust-btn cust-btn-secondary"
                  onClick={() =>
                    onBook(
                      typeof bk.service === "string"
                        ? bk.service
                        : bk.service?._id || bk.category
                    )
                  }
                >
                  Rebook
                </button>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Popular Near You Service Grid */}
      <section className="cust-section" aria-label="Popular services">
        <div className="cust-section-head">
          <div>
            <h2>
              {activeCategory === "all"
                ? "Available services"
                : `${getCategoryPreset(activeCategory).name} services`}
            </h2>
            <p>Transparent upfront pricing with verified technicians</p>
          </div>
          {activeCategory !== "all" ? (
            <button
              type="button"
              className="cust-link-btn"
              onClick={() => onCategoryChange("all")}
            >
              Clear filter
            </button>
          ) : (
            services.length > 3 && (
              <button
                type="button"
                className="cust-link-btn"
                onClick={() => onOpenCatalog("all")}
              >
                View all {services.length} services →
              </button>
            )
          )}
        </div>

        {loadingServices ? (
          <CardsSkeleton count={6} />
        ) : catalogError ? (
          <EmptyState
            icon="shield"
            title="Unable to load services"
            description={catalogError}
            action={
              <button
                type="button"
                className="cust-btn cust-btn-secondary"
                onClick={() => void onRefreshServices()}
              >
                Retry
              </button>
            }
          />
        ) : visibleServices.length === 0 ? (
          <EmptyState
            icon="search"
            title="No matching services"
            description="Try a different keyword or view our complete catalog."
            action={
              <button
                type="button"
                className="cust-btn cust-btn-secondary"
                onClick={() => {
                  setQuery("");
                  onCategoryChange("all");
                }}
              >
                Show all services
              </button>
            }
          />
        ) : (
          <div className="cust-service-grid">
            {visibleServices.map((srv) => {
              const preset = getCategoryPreset(srv.category);
              const thumb = imageUrl(resolveMediaUrl(srv.image) || preset.image, {
                w: 560,
                h: 350,
              });
              return (
                <article className="cust-service-card" key={srv._id}>
                  <div
                    className="cust-service-media"
                    onClick={() => onOpenService(srv)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onOpenService(srv);
                      }
                    }}
                  >
                    <LazyImage src={thumb} alt={srv.name} />
                    <span className="cust-eta-badge cust-tnum">
                      {srv.etaMinutes || 60} mins
                    </span>
                  </div>
                  <div className="cust-service-body">
                    <span className="cust-service-cat">{preset.name}</span>
                    <h3
                      className="cust-service-title"
                      onClick={() => onOpenService(srv)}
                    >
                      {srv.name}
                    </h3>
                    <p className="cust-service-desc">{srv.description}</p>
                    <div className="cust-service-foot">
                      <span className="cust-price-tag cust-tnum">
                        {formatINR(srv.price)}
                      </span>
                      <button
                        type="button"
                        className="cust-btn cust-btn-primary"
                        onClick={() => onBook(srv._id)}
                      >
                        Book now
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Offers Carousel (only shown when owner-confirmed offers exist) */}
      {BUSINESS_CONFIG.verifiedClaims.showOffers && BUSINESS_CONFIG.offers.length > 0 && (
        <section className="cust-section" aria-label="Offers">
          <div className="cust-section-head">
            <div>
              <h2>Offers for you</h2>
              <p>Tap a promo code to copy before checkout</p>
            </div>
          </div>
          <div className="cust-hscroll" tabIndex={0} role="region" aria-label="Offers carousel">
            {BUSINESS_CONFIG.offers.map((offer) => (
              <article className={`cust-offer-card ${offer.tone}`} key={offer.code}>
                <small>{offer.label}</small>
                <h4>{offer.title}</h4>
                <span>
                  Code: <strong className="cust-tnum">{offer.code}</strong>
                </span>
                <button
                  type="button"
                  className="cust-btn cust-btn-secondary"
                  onClick={() => void handleCopyCode(offer.code)}
                >
                  {copiedCode === offer.code ? "Copied!" : "Copy code"}
                </button>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Genuine Spare Parts */}
      {products.length > 0 && (
        <section className="cust-section" aria-label="Spare parts">
          <div className="cust-section-head">
            <div>
              <h2>Genuine spare parts</h2>
              <p>Stocked locally for faster appliance turnarounds</p>
            </div>
          </div>
          <div className="cust-hscroll" tabIndex={0} role="region" aria-label="Genuine spare parts list">
            {products.slice(0, 6).map((p) => (
              <article className="cust-book-again-card" key={p._id}>
                <span className="cust-service-cat">{p.category}</span>
                <b>{p.name}</b>
                <span className="cust-tnum">{formatINR(p.price)}</span>
                <small>
                  {p.stock > 0 ? `${p.stock} in stock` : "Restocking soon"}
                </small>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Supported Brands (GPU-composited dual-row marquee) */}
      <section className="cust-section cust-brand-section" aria-label="Supported brands">
        <div className="cust-section-head">
          <div>
            <span className="cust-hero-kicker">BRANDS WE SERVICE</span>
            <h2>Every major brand. One trusted team.</h2>
            <p>Genuine OEM spares and specialist diagnostics across leading home appliance brands.</p>
          </div>
          <button
            type="button"
            className="cust-link-btn"
            onClick={() => setBrandsModalOpen(true)}
          >
            All {BRANDS_CATALOG.length} brands →
          </button>
        </div>
        <div
          ref={marqueeRef}
          className={`cust-brand-marquee-stack ${tabHidden || !marqueeVisible ? "is-paused" : ""}`}
          aria-label="Supported appliance brands marquee"
        >
          {brandRows.map((row, rowIdx) => (
            <div className="cust-brand-marquee" key={rowIdx}>
              <div className={`cust-brand-track ${rowIdx === 1 ? "is-reverse" : ""}`}>
                {row.map((b) => (
                  <button
                    type="button"
                    key={b.id}
                    className="cust-brand-logo-card"
                    onClick={() => setBrandsModalOpen(true)}
                    title={`${b.name} — ${b.specialty}`}
                  >
                    <div className="cust-brand-logo-frame">
                      <img
                        src={b.logo}
                        alt={`${b.name} logo`}
                        loading="eager"
                        decoding="sync"
                        width={120}
                        height={46}
                      />
                    </div>
                    <span>{b.name}</span>
                  </button>
                ))}
                {row.map((b) => (
                  <div
                    key={`${b.id}-dup`}
                    className="cust-brand-logo-card"
                    aria-hidden="true"
                  >
                    <div className="cust-brand-logo-frame">
                      <img
                        src={b.logo}
                        alt=""
                        loading="eager"
                        decoding="sync"
                        width={120}
                        height={46}
                      />
                    </div>
                    <span>{b.name}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Trust Strip */}
      <section className="cust-section" aria-label="Why choose ServiGo">
        <div className="cust-trust-grid">
          <div className="cust-trust-card">
            <span className="cust-trust-icon">
              <Icon name="shield" size={18} />
            </span>
            <b>Verified Technicians</b>
            <small>Background and ID verified experts approved by Admin.</small>
          </div>
          <div className="cust-trust-card">
            <span className="cust-trust-icon">
              <Icon name="wallet" size={18} />
            </span>
            <b>Upfront Pricing</b>
            <small>Clear standard rates shown upfront before booking.</small>
          </div>
          <div className="cust-trust-card">
            <span className="cust-trust-icon">
              <Icon name="check" size={18} />
            </span>
            <b>
              {BUSINESS_CONFIG.verifiedClaims.showWarrantyClaim
                ? `${BUSINESS_CONFIG.verifiedClaims.warrantyDays}-Day Warranty`
                : "Live Status Tracking"}
            </b>
            <small>
              {BUSINESS_CONFIG.verifiedClaims.showWarrantyClaim
                ? "Covered labor revisit if the repaired fault recurs."
                : "Real-time updates from booking through completion."}
            </small>
          </div>
          <div className="cust-trust-card">
            <span className="cust-trust-icon">
              <Icon name="headset" size={18} />
            </span>
            <b>Local Support Desk</b>
            <small>
              Direct call &amp; ticket assistance in {BUSINESS_CONFIG.city}, {BUSINESS_CONFIG.state}.
            </small>
          </div>
        </div>
      </section>

      {/* Verified Reviews (ONLY if real reviews exist in customer bookings) */}
      {realReviews.length > 0 && (
        <section className="cust-section" aria-label="Your verified ratings">
          <div className="cust-section-head">
            <div>
              <h2>Your rated visits</h2>
              <p>Feedback from your completed ServiGo bookings</p>
            </div>
          </div>
          <div className="cust-grid-2">
            {realReviews.map((bk) => (
              <article className="cust-card" key={bk._id}>
                <b>{bk.serviceName}</b>
                <span className="cust-tnum">{bk.rating}/5 ★</span>
                {bk.review && <p>{bk.review}</p>}
              </article>
            ))}
          </div>
        </section>
      )}

      {/* FAQ Teaser */}
      <section className="cust-section" aria-label="Frequently asked questions">
        <div className="cust-section-head">
          <div>
            <h2>Quick answers</h2>
            <p>Common questions about visits, warranty &amp; payment</p>
          </div>
          <button type="button" className="cust-link-btn" onClick={onSupport}>
            More help →
          </button>
        </div>
        <div className="cust-form-grid">
          {HOME_FAQS.map((item, idx) => (
            <div className="cust-faq-item" key={item.q}>
              <button
                type="button"
                className="cust-faq-q"
                aria-expanded={openFaqIdx === idx}
                onClick={() => setOpenFaqIdx(openFaqIdx === idx ? null : idx)}
              >
                <span>{item.q}</span>
                <Icon name="chevron" size={16} />
              </button>
              {openFaqIdx === idx && <p className="cust-faq-a">{item.a}</p>}
            </div>
          ))}
        </div>
      </section>

      <footer className="cust-footer">
        <div className="cust-footer-brand">
          <BrandLogo variant="horizontal" tone="dark" size="sm" decorative />
          <span>
            © {new Date().getFullYear()} {BUSINESS_CONFIG.brandName} Home Services · {BUSINESS_CONFIG.city}, {BUSINESS_CONFIG.state}
          </span>
        </div>
        <span>Support: {BUSINESS_CONFIG.helplineDisplay}</span>
      </footer>

      {/* All Brands Modal Sheet */}
      {brandsModalOpen && (
        <div
          className="cust-wizard-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBrandsModalOpen(false);
          }}
        >
          <div
            className="cust-wizard-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby={brandsHeadingId}
          >
            <div className="cust-wizard-head">
              <h2 id={brandsHeadingId}>All Supported Brands ({BRANDS_CATALOG.length})</h2>
              <button
                type="button"
                className="cust-icon-btn"
                aria-label="Close brands"
                onClick={() => setBrandsModalOpen(false)}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <div className="cust-wizard-body">
              <div className="cust-field">
                <label htmlFor="cust-brand-filter">Search brands</label>
                <input
                  id="cust-brand-filter"
                  type="search"
                  className="cust-input"
                  placeholder={COPY.placeholders.brandFilter}
                  value={brandQuery}
                  onChange={(e) => setBrandQuery(e.target.value)}
                />
              </div>
              <div className="cust-brand-grid">
                {filteredBrands.map((b) => (
                  <div className="cust-brand-card" key={b.id}>
                    <LazyImage src={b.logo} alt={`${b.name} logo`} />
                    <div>
                      <b>{b.name}</b>
                      <small>{b.specialty}</small>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
