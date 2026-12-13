import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  createTicket,
  resolveMediaUrl,
  seedServices,
  submitBookingReview,
  updateBookingStatus,
} from "../services/api";
import type {
  BookingItem,
  ProductItem,
  ServiceItem,
  TicketCategory,
  TicketItem,
  TicketPriority,
} from "../types";
import {
  BRANDS_CATALOG,
  CATEGORY_PRESETS,
  formatBookingStatus,
  getCategoryPreset,
  getInitials,
  OFFERS,
  POPULAR_SEARCH_TAGS,
  statusToTone,
} from "../utils/catalog";
import { Icon, InlineSpinner, LazyImage, ListSkeletonRows, CatalogSkeletonGrid, StatusPill } from "./Icons";
import { NativeDialog } from "./NativeDialog";
import { Button, ConfirmDialog, EmptyState } from "./ui";

const SEARCH_PLACEHOLDERS = [
  "Search 'Split AC foam-jet servicing'...",
  "Search 'Gas refill R32 / cooling check'...",
  "Search 'Front-load washing machine'...",
  "Search 'RO 5-stage filter change'...",
  "Search 'Geyser thermostat or install'...",
  "Search 'Fridge inverter or compressor'...",
];

const CATEGORY_SYNONYMS: Record<string, string[]> = {
  ac: ["air conditioner", "cooling", "split", "window", "inverter ac", "gas", "duct", "blower"],
  fridge: ["refrigerator", "freezer", "frost", "ice", "double door", "single door", "gasket"],
  washer: ["washing machine", "laundry", "drum", "spin", "drain", "front load", "top load"],
  geyser: ["water heater", "hot water", "instant", "storage", "heating element", "thermostat"],
  microwave: ["oven", "grill", "convection", "magnetron", "turntable", "heating"],
  tv: ["television", "led", "oled", "qled", "smart tv", "backlight", "screen", "wall mount", "hdmi"],
  ro: ["water purifier", "filter", "membrane", "tds", "uv", "kent", "aquaguard"],
  chimney: ["kitchen chimney", "hood", "hob", "burner", "suction", "baffle", "exhaust", "duct"],
};

function scoreSearchMatch(srv: ServiceItem, rawQuery: string): number {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return 1;
  const tokens = q.split(/\s+/).filter(Boolean);
  const nameLower = srv.name.toLowerCase();
  const descLower = srv.description.toLowerCase();
  const catKey = srv.category.toLowerCase();
  const preset = getCategoryPreset(catKey);
  const presetText = `${preset.name} ${preset.subtitle}`.toLowerCase();
  const synonyms = (CATEGORY_SYNONYMS[catKey] || []).join(" ").toLowerCase();
  const haystack = `${nameLower} ${descLower} ${catKey} ${presetText} ${synonyms}`;

  if (!tokens.every((tok) => haystack.includes(tok))) return 0;

  let score = 0;
  for (const tok of tokens) {
    const wordRe = new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i");
    if (nameLower.includes(tok)) score += wordRe.test(nameLower) ? 120 : 60;
    if (descLower.includes(tok)) score += wordRe.test(descLower) ? 45 : 15;
    if (catKey === tok || presetText.includes(tok)) score += 35;
    if (synonyms.includes(tok)) score += 10;
  }
  return score;
}

function matchesSearchQuery(srv: ServiceItem, rawQuery: string): boolean {
  return scoreSearchMatch(srv, rawQuery) > 0;
}

export function CustomerHome({
  services,
  products,
  bookings,
  loadingServices,
  slowLoad = false,
  catalogError = "",
  activeCategory: controlledCategory,
  onCategoryChange,
  brandsOpen: controlledBrandsOpen,
  onBrandsOpenChange,
  onBook,
  onTrack,
  onSupport,
  onRefreshServices,
  onNotify,
}: {
  services: ServiceItem[];
  products: ProductItem[];
  bookings: BookingItem[];
  loadingServices: boolean;
  slowLoad?: boolean;
  catalogError?: string;
  activeCategory?: string;
  onCategoryChange?: (catId: string) => void;
  brandsOpen?: boolean;
  onBrandsOpenChange?: (open: boolean) => void;
  onBook: (idOrCategory?: string) => void;
  onTrack: () => void;
  onSupport: () => void;
  onRefreshServices: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const [localCategory, setLocalCategory] = useState("all");
  const [localBrandsOpen, setLocalBrandsOpen] = useState(false);
  const [brandQuery, setBrandQuery] = useState("");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const catalogRef = useRef<HTMLElement>(null);
  const brandsTitleId = useId();

  const handleCopyOffer = async (code: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const area = document.createElement("textarea");
        area.value = code;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
      }
    } catch {
      // Clipboard API may be blocked in non-secure contexts; still show confirmation
    }
    setCopiedCode(code);
    onNotify(`Offer code ${code} copied!`);
    window.setTimeout(() => {
      setCopiedCode((prev) => (prev === code ? null : prev));
    }, 2500);
  };

  useEffect(() => {
    if (query) return;
    const id = window.setInterval(() => {
      setPlaceholderIndex((prev) => (prev + 1) % SEARCH_PLACEHOLDERS.length);
    }, 2600);
    return () => window.clearInterval(id);
  }, [query]);

  const activeCategory = controlledCategory ?? localCategory;
  const setActiveCategory = (nextCat: string) => {
    setLocalCategory(nextCat);
    onCategoryChange?.(nextCat);
  };

  const brandsOpen = controlledBrandsOpen ?? localBrandsOpen;
  const setBrandsOpen = (nextOpen: boolean) => {
    setLocalBrandsOpen(nextOpen);
    onBrandsOpenChange?.(nextOpen);
  };

  const categoryCards = useMemo(() => {
    const map = new Map(CATEGORY_PRESETS.map((c) => [c.id, c]));
    services.forEach((srv) => {
      const cat = srv.category.toLowerCase();
      if (!map.has(cat)) {
        map.set(cat, getCategoryPreset(cat));
      }
    });
    const list = Array.from(map.values());
    if (!query.trim()) return list;
    return list.filter(
      (c) =>
        services.some((s) => s.category.toLowerCase() === c.id && matchesSearchQuery(s, query)) ||
        c.name.toLowerCase().includes(query.trim().toLowerCase()) ||
        c.subtitle.toLowerCase().includes(query.trim().toLowerCase())
    );
  }, [services, query]);

  const instantSearchResults = useMemo(() => {
    if (!query.trim()) return [];
    return services
      .map((s) => ({ srv: s, score: scoreSearchMatch(s, query) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.srv);
  }, [services, query]);

  const filteredServices = useMemo(() => {
    return services.filter((s) => {
      const matchesCat =
        activeCategory === "all" || s.category.toLowerCase() === activeCategory;
      return matchesCat && matchesSearchQuery(s, query);
    });
  }, [services, activeCategory, query]);

  const groupedCatalog = useMemo(() => {
    const groups: { id: string; name: string; items: ServiceItem[] }[] = [];
    const byCat = new Map<string, ServiceItem[]>();
    filteredServices.forEach((srv) => {
      const cat = srv.category.toLowerCase();
      const list = byCat.get(cat) || [];
      list.push(srv);
      byCat.set(cat, list);
    });
    CATEGORY_PRESETS.forEach((preset) => {
      const items = byCat.get(preset.id);
      if (items && items.length > 0) {
        groups.push({ id: preset.id, name: preset.name, items });
        byCat.delete(preset.id);
      }
    });
    byCat.forEach((items, cat) => {
      groups.push({ id: cat, name: getCategoryPreset(cat).name, items });
    });
    return groups;
  }, [filteredServices]);

  const brandRows = useMemo(
    () => [BRANDS_CATALOG.slice(0, 12), BRANDS_CATALOG.slice(12)],
    []
  );

  const filteredModalBrands = useMemo(() => {
    const q = brandQuery.trim().toLowerCase();
    if (!q) return BRANDS_CATALOG;
    return BRANDS_CATALOG.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.specialty.toLowerCase().includes(q)
    );
  }, [brandQuery]);

  const activeCategoryPreset =
    activeCategory === "all" ? null : getCategoryPreset(activeCategory);

  useEffect(() => {
    BRANDS_CATALOG.forEach((b) => {
      const img = new Image();
      img.decoding = "sync";
      img.src = b.logo;
      if (typeof img.decode === "function") {
        img.decode().catch(() => {});
      }
    });
  }, []);

  const activeBooking = useMemo(
    () =>
      bookings.find((b) => b.status === "assigned" || b.status === "pending") ||
      null,
    [bookings]
  );

  const handleSeed = async () => {
    try {
      setSeeding(true);
      await seedServices();
      await onRefreshServices();
      onNotify("Popular services are now available!");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not load popular services right now.",
        true
      );
    } finally {
      setSeeding(false);
    }
  };

  const selectAndScrollToCategory = (catId: string) => {
    setActiveCategory(catId);
    window.requestAnimationFrame(() => {
      catalogRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const renderServiceCard = (srv: ServiceItem) => {
    const preset = getCategoryPreset(srv.category);
    const img = resolveMediaUrl(srv.image) || preset.image;
    return (
      <article className="service-catalog-card" key={srv._id}>
        <div className="service-card-main">
          <div className="service-catalog-thumb">
            <LazyImage src={img} alt={srv.name} />
          </div>
          <div className="service-catalog-info">
            <span className="service-cat-tag">{preset.name}</span>
            <b>{srv.name}</b>
            <p>{srv.description}</p>
          </div>
        </div>
        <div className="service-card-foot">
          <div className="service-price-group">
            <strong>₹{srv.price}</strong>
            <span>
              <Icon name="clock" size={13} /> ETA {srv.etaMinutes || 60} min
            </span>
          </div>
          <button
            type="button"
            className="service-book-btn"
            onClick={() => onBook(srv._id)}
          >
            Book now <Icon name="arrow" size={14} />
          </button>
        </div>
      </article>
    );
  };

  return (
    <>
      <section className="search-area">
        <div className={`search-wrap ${searchFocused ? "is-focused" : ""}`}>
          <span className="search-badge" aria-hidden="true">
            <Icon name="search" size={18} />
          </span>
          <div className="search-input-stage">
            <input
              type="search"
              aria-label="Search appliance services"
              value={query}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && query.trim()) {
                  catalogRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                }
              }}
              placeholder=""
            />
            {!query && (
              <span
                key={placeholderIndex}
                className="search-animated-placeholder"
                aria-hidden="true"
              >
                {SEARCH_PLACEHOLDERS[placeholderIndex]}
              </span>
            )}
          </div>
          {query ? (
            <button
              type="button"
              className="search-clear-btn"
              aria-label="Clear search"
              onClick={() => setQuery("")}
            >
              <Icon name="close" size={16} />
              <span>Clear</span>
            </button>
          ) : (
            <button
              type="button"
              className="search-go-btn"
              onClick={() =>
                catalogRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
              }
            >
              <span>Browse</span>
              <Icon name="arrow" size={15} />
            </button>
          )}
        </div>
        <div className="search-tags" aria-label="Popular searches">
          {POPULAR_SEARCH_TAGS.map((tag) => {
            const activeTag = query.toLowerCase() === tag.toLowerCase();
            return (
              <button
                type="button"
                key={tag}
                className={activeTag ? "active" : ""}
                onClick={() => setQuery(activeTag ? "" : tag)}
              >
                {tag}
              </button>
            );
          })}
        </div>

        {query.trim() && (
          <div className="live-search-results" aria-live="polite">
            <div className="live-search-head">
              <div>
                <span className="kicker">INSTANT MATCH</span>
                <h4>Services for "{query.trim()}"</h4>
              </div>
              <button
                type="button"
                className="live-search-close"
                onClick={() => setQuery("")}
              >
                Clear search
              </button>
            </div>
            {loadingServices ? (
              <CatalogSkeletonGrid count={2} />
            ) : instantSearchResults.length === 0 ? (
              <div className="empty-mini">
                We couldn't find a match for "{query.trim()}". Try AC, Fridge, Gas, Washer, or RO.
              </div>
            ) : (
              <div className="services-catalog-grid">
                {instantSearchResults.map(renderServiceCard)}
              </div>
            )}
          </div>
        )}
      </section>

      <section className="hero">
        <LazyImage
          src="/assets/servigo-technician.png"
          alt="ServiGo appliance repair technician"
          className="hero-image"
        />
        <div className="hero-shade" />
        <div className="hero-copy">
          <span className="eyebrow">
            <Icon name="shield" size={13} /> 30-day service warranty
          </span>
          <h2>
            Repairs that feel
            <br />
            effortless.
          </h2>
          <p>Verified experts at your doorstep in 90 minutes.</p>
          <button
            type="button"
            onClick={() => onBook()}
            className="primary-button"
          >
            Book a service <Icon name="arrow" size={17} />
          </button>
        </div>
        <div className="rating-float">
          <b>4.9</b>
          <Icon name="star" size={12} />
          <small>2.4k ratings</small>
        </div>
      </section>

      <section className="trust-strip">
        <div>
          <Icon name="shield" />
          <span>
            <b>Verified</b>
            <small>professionals</small>
          </span>
        </div>
        <div>
          <Icon name="clock" />
          <span>
            <b>90 min</b>
            <small>quick arrival</small>
          </span>
        </div>
        <div>
          <Icon name="wallet" />
          <span>
            <b>Fair price</b>
            <small>no surprises</small>
          </span>
        </div>
      </section>

      <section className="section">
        <div className="section-title">
          <div>
            <span className="kicker">EXPLORE</span>
            <h3>What can we fix?</h3>
          </div>
          {activeCategory !== "all" && (
            <button type="button" onClick={() => setActiveCategory("all")}>
              Reset
            </button>
          )}
        </div>
        <div className="category-grid">
          {categoryCards.map((item) => (
            <button
              type="button"
              className={`category-card ${activeCategory === item.id ? "active" : ""}`}
              key={item.id}
              onClick={() => selectAndScrollToCategory(item.id)}
              style={{ background: item.color }}
            >
              <div className="category-image">
                <LazyImage src={item.image} alt={item.name} />
              </div>
              <b>{item.name}</b>
              <small>{item.subtitle}</small>
            </button>
          ))}
        </div>
        {categoryCards.length === 0 && (
          <div className="empty-mini">
            We couldn't find a category matching "{query}". Try another keyword.
          </div>
        )}
      </section>

      <section className="section" id="live-catalog" ref={catalogRef}>
        <div className="section-title">
          <div>
            <span className="kicker">
              {activeCategoryPreset
                ? `${activeCategoryPreset.name.toUpperCase()} SERVICES`
                : "ALL SERVICES"}
            </span>
            <h3>
              {activeCategoryPreset
                ? `${activeCategoryPreset.name} services`
                : "Available services"}
            </h3>
          </div>
          {activeCategory !== "all" && (
            <button type="button" onClick={() => setActiveCategory("all")}>
              All categories
            </button>
          )}
        </div>

        <div className="filter-chips" role="tablist" aria-label="Filter by appliance">
          <button
            type="button"
            className={activeCategory === "all" ? "active" : ""}
            onClick={() => {
              setActiveCategory("all");
            }}
          >
            All
          </button>
          {CATEGORY_PRESETS.filter((cat) =>
            services.some((s) => s.category.toLowerCase() === cat.id)
          ).map((cat) => (
            <button
              type="button"
              key={cat.id}
              className={activeCategory === cat.id ? "active" : ""}
              onClick={() => {
                setActiveCategory(cat.id);
              }}
            >
              {cat.name}
            </button>
          ))}
        </div>

        {loadingServices ? (
          <>
            {slowLoad && (
              <div className="cold-start-banner" role="status" aria-live="polite">
                <InlineSpinner size={15} />
                <span>Waking up ServiGo servers · Finding nearby experts...</span>
              </div>
            )}
            <CatalogSkeletonGrid count={4} />
          </>
        ) : catalogError && services.length === 0 ? (
          <div className="empty-mini">
            <p style={{ marginTop: 0 }}>{catalogError}</p>
            <button
              type="button"
              className="primary-pill-btn"
              onClick={() => onRefreshServices()}
            >
              Try again
            </button>
          </div>
        ) : filteredServices.length === 0 ? (
          <div className="empty-mini">
            <p style={{ marginTop: 0 }}>
              {services.length === 0
                ? "No services are listed in your area yet."
                : "No services are currently listed under this appliance category."}
            </p>
            {services.length === 0 ? (
              <button
                type="button"
                className="primary-pill-btn"
                onClick={handleSeed}
                disabled={seeding}
              >
                {seeding ? (
                  <>
                    <InlineSpinner /> Loading services...
                  </>
                ) : (
                  "Show popular services"
                )}
              </button>
            ) : (
              <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                {activeCategory !== "all" && (
                  <button
                    type="button"
                    className="primary-pill-btn"
                    onClick={() => setActiveCategory("all")}
                  >
                    View all available services
                  </button>
                )}
                {query.trim() && (
                  <button
                    type="button"
                    className="secondary-pill-btn"
                    onClick={() => setQuery("")}
                  >
                    Clear search
                  </button>
                )}
              </div>
            )}
          </div>
        ) : activeCategory === "all" && !query.trim() ? (
          <div className="catalog-groups">
            {groupedCatalog.map((group) => (
              <div className="catalog-group" key={group.id}>
                <div className="catalog-group-head">
                  <h4>{group.name}</h4>
                  <button
                    type="button"
                    onClick={() => selectAndScrollToCategory(group.id)}
                  >
                    Only {group.name}
                  </button>
                </div>
                <div className="services-catalog-grid">
                  {group.items.map(renderServiceCard)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="services-catalog-grid">
            {filteredServices.map(renderServiceCard)}
          </div>
        )}
      </section>

      <section className="section">
        <div className="section-title">
          <div>
            <span className="kicker">SAVE MORE</span>
            <h3>Offers for you</h3>
          </div>
        </div>
        <div className="offer-row offer-grid">
          {OFFERS.map((offer) => {
            const isCopied = copiedCode === offer.code;
            return (
              <article className={`offer-card ${offer.tone}`} key={offer.code}>
                <span>{offer.label}</span>
                <h4>{offer.title}</h4>
                <p>
                  Use code <b>{offer.code}</b>
                </p>
                <button
                  type="button"
                  className={isCopied ? "copied" : ""}
                  aria-label={isCopied ? `Copied ${offer.code}` : `Copy offer code ${offer.code}`}
                  onClick={() => handleCopyOffer(offer.code)}
                >
                  {isCopied ? "COPIED ✓" : "COPY"}
                </button>
              </article>
            );
          })}
        </div>
      </section>

      <section className="section">
        <div className="section-title">
          <div>
            <span className="kicker">LIVE UPDATE</span>
            <h3>Your active booking</h3>
          </div>
          <button type="button" onClick={onTrack}>
            {activeBooking ? "Track" : "View all"}
          </button>
        </div>

        {activeBooking ? (
          <button type="button" className="active-booking" onClick={onTrack}>
            <div className="booking-top">
              <div className="appliance-icon">
                <Icon name="tools" />
              </div>
              <div>
                <b>{activeBooking.serviceName}</b>
                <small>
                  #{activeBooking._id.slice(-6).toUpperCase()} ·{" "}
                  {activeBooking.date} {activeBooking.time}
                </small>
              </div>
              <StatusPill tone={statusToTone(activeBooking.status)}>
                {formatBookingStatus(activeBooking.status)}
              </StatusPill>
            </div>
            <div className="progress-line">
              <span />
              <span
                className={activeBooking.status === "assigned" ? "" : "muted"}
              />
              <span
                className={
                  activeBooking.technicianAction === "accepted" ? "" : "muted"
                }
              />
              <span className="muted" />
            </div>
            <div className="tech-row">
              <div className="tech-avatar">
                {activeBooking.technician?.name
                  ? getInitials(activeBooking.technician.name)
                  : "SG"}
              </div>
              <div>
                <b>
                  {activeBooking.technician?.name ||
                    "Assigning verified expert"}
                </b>
                <span>
                  <Icon name="location" size={12} /> {activeBooking.location}
                </span>
              </div>
              <span className="eta">₹{activeBooking.price}</span>
              <span className="round-phone">
                <Icon name="phone" size={16} />
              </span>
            </div>
          </button>
        ) : (
          <div className="empty-mini">
            No upcoming visits scheduled. Book a service anytime and track your
            expert right here.
          </div>
        )}
      </section>

      {products.length > 0 && (
        <section className="section">
          <div className="section-title">
            <div>
              <span className="kicker">GENUINE PARTS</span>
              <h3>Spares & accessories</h3>
            </div>
          </div>
          <div className="offer-row is-carousel">
            {products.slice(0, 8).map((prod) => (
              <article
                className="offer-card"
                key={prod._id}
                style={{ background: "white", borderStyle: "solid", borderColor: "var(--line)" }}
              >
                <span>{prod.category.toUpperCase()}</span>
                <h4 style={{ fontSize: 15 }}>{prod.name}</h4>
                <p>
                  <b>₹{prod.price}</b> ·{" "}
                  {prod.stock > 0 ? `${prod.stock} in stock` : "Out of stock"}
                </p>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="brand-section">
        <div className="brand-section-head">
          <div>
            <span className="kicker">BRANDS WE SERVICE</span>
            <h3>Every major brand. One trusted team.</h3>
            <p>Genuine OEM spares and specialist diagnostics across leading home appliance brands.</p>
          </div>
        </div>

        <div className="brand-marquee-stack" aria-label="Supported appliance brands marquee">
          {brandRows.map((row, rowIdx) => (
            <div className="brand-marquee" key={rowIdx}>
              <div className={`brand-track ${rowIdx === 1 ? "is-reverse" : ""}`}>
                {row.map((brand) => (
                  <button
                    type="button"
                    key={brand.id}
                    className="brand-logo-card"
                    onClick={() => setBrandsOpen(true)}
                    title={`${brand.name} — ${brand.specialty}`}
                  >
                    <div className="brand-logo-frame">
                      <img
                        src={brand.logo}
                        alt={`${brand.name} logo`}
                        className={brand.logo.endsWith(".jpg") ? "brand-logo-photo" : ""}
                        loading="eager"
                        decoding="sync"
                      />
                    </div>
                    <span>{brand.name}</span>
                  </button>
                ))}
                <div className="brand-track-clone" aria-hidden="true">
                  {row.map((brand) => (
                    <div key={`${brand.id}-clone`} className="brand-logo-card">
                      <div className="brand-logo-frame">
                        <img
                          src={brand.logo}
                          alt=""
                          className={brand.logo.endsWith(".jpg") ? "brand-logo-photo" : ""}
                          loading="eager"
                          decoding="sync"
                        />
                      </div>
                      <span>{brand.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="brand-section-foot">
          <small>
            Certified technicians & OEM parts across multi-brand appliances
          </small>
          <button
            type="button"
            className="brand-foot-link"
            onClick={() => setBrandsOpen(true)}
          >
            Explore all brands
          </button>
        </div>
      </section>

      <NativeDialog
        open={brandsOpen}
        onClose={() => setBrandsOpen(false)}
        labelledBy={brandsTitleId}
        className="center-modal"
      >
        <div className="sheet account-detail-sheet brands-modal-sheet">
          <div className="sheet-handle" />
          <div className="sheet-header">
            <button
              type="button"
              onClick={() => setBrandsOpen(false)}
              aria-label="Close all brands"
            >
              <Icon name="close" />
            </button>
            <div>
              <span>MULTI-BRAND CARE DIRECTORY</span>
              <h2 id={brandsTitleId}>All Supported Brands</h2>
            </div>
          </div>

          <div className="sheet-body account-sheet-body">
            <div className="workspace-search" style={{ marginBottom: 16 }}>
              <Icon name="search" size={18} />
              <input
                type="search"
                aria-label="Filter supported brands"
                value={brandQuery}
                onChange={(e) => setBrandQuery(e.target.value)}
                placeholder="Search brand or appliance (e.g. Daikin, Kent, Sony, IFB)..."
              />
              {brandQuery && (
                <button
                  type="button"
                  onClick={() => setBrandQuery("")}
                  aria-label="Clear brand filter"
                >
                  <Icon name="close" size={15} />
                </button>
              )}
            </div>

            <div className="all-brands-grid">
              {filteredModalBrands.map((brand, idx) => (
                <button
                  type="button"
                  key={brand.id}
                  className="all-brand-tile"
                  style={{ animationDelay: `${Math.min(idx, 12) * 28}ms` }}
                  onClick={() => {
                    setBrandsOpen(false);
                    onBook();
                  }}
                >
                  <div className="all-brand-logo-box">
                    <img
                      src={brand.logo}
                      alt={`${brand.name} official logo`}
                      className={brand.logo.endsWith(".jpg") ? "brand-logo-photo" : ""}
                    />
                  </div>
                  <b>{brand.name}</b>
                  <small>{brand.specialty}</small>
                </button>
              ))}
            </div>

            {filteredModalBrands.length === 0 && (
              <div className="empty-mini">
                No matching brand found for "{brandQuery}".
              </div>
            )}
          </div>
        </div>
      </NativeDialog>

      <section className="dark-cta">
        <span className="kicker">SERVIGO CARE</span>
        <h3>
          Appliances deserve
          <br />a longer life.
        </h3>
        <p>Book certified maintenance & repairs at transparent rates.</p>
        <button type="button" onClick={() => onBook()}>
          Book maintenance <Icon name="arrow" size={17} />
        </button>
      </section>

      <footer className="desktop-footer">
        <div>
          <div className="footer-brand-mark">
            <span>S</span>
            <div>
              <b>ServiGo</b>
              <small>Repair. Track. Relax.</small>
            </div>
          </div>
          <p>
            Professional appliance care, delivered by verified experts and
            backed by transparent service.
          </p>
        </div>
        <div>
          <b>Services</b>
          <button type="button" onClick={() => onBook("ac")}>
            AC service
          </button>
          <button type="button" onClick={() => onBook("fridge")}>
            Refrigerator
          </button>
          <button type="button" onClick={() => onBook("washer")}>
            Washing machine
          </button>
          <button type="button" onClick={() => onBook("geyser")}>
            Geyser repair
          </button>
        </div>
        <div>
          <b>Company</b>
          <button type="button" onClick={() => onBook()}>
            Book a technician
          </button>
          <button type="button" onClick={onTrack}>
            Track bookings
          </button>
          <button type="button" onClick={onSupport}>
            Customer care
          </button>
        </div>
        <div>
          <b>Support</b>
          <button type="button" onClick={onSupport}>
            Help center
          </button>
          <button type="button" onClick={onSupport}>
            30-day warranty
          </button>
          <a
            href="tel:+917970503756"
            style={{ color: "#91aaa3", fontSize: 11, textDecoration: "none" }}
          >
            +91 79705 03756
          </a>
        </div>
        <section>
          <span>© 2026 ServiGo Technologies</span>
          <span>Serving Godda and surrounding areas</span>
        </section>
      </footer>
    </>
  );
}

export function CustomerBookings({
  bookings,
  loading,
  onRefresh,
  onBookAgain,
  onNeedHelp,
  onNotify,
}: {
  bookings: BookingItem[];
  loading: boolean;
  onRefresh: () => Promise<void> | void;
  onBookAgain: (category?: string) => void;
  onNeedHelp: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const [filter, setFilter] = useState<"ongoing" | "past" | "cancelled">(
    "ongoing"
  );
  const [expandedId, setExpandedId] = useState<string>("");
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [reviewText, setReviewText] = useState("");
  const [saving, setSaving] = useState(false);
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);

  const counts = useMemo(
    () => ({
      ongoing: bookings.filter(
        (b) => b.status === "pending" || b.status === "assigned"
      ).length,
      past: bookings.filter((b) => b.status === "completed").length,
      cancelled: bookings.filter((b) => b.status === "cancelled").length,
    }),
    [bookings]
  );

  const visibleBookings = useMemo(() => {
    if (filter === "ongoing") {
      return bookings.filter(
        (b) => b.status === "pending" || b.status === "assigned"
      );
    }
    if (filter === "past") {
      return bookings.filter((b) => b.status === "completed");
    }
    return bookings.filter((b) => b.status === "cancelled");
  }, [bookings, filter]);

  const paymentStats = useMemo(() => {
    const dueCash = bookings
      .filter(
        (b) => b.status !== "cancelled" && b.paymentStatus === "pending"
      )
      .reduce((sum, b) => sum + (b.price || 0), 0);
    const paidOnline = bookings
      .filter((b) => b.paymentStatus === "paid")
      .reduce((sum, b) => sum + (b.price || 0), 0);
    return { dueCash, paidOnline };
  }, [bookings]);

  const handleSaveReview = async (bookingId: string) => {
    try {
      setSaving(true);
      await submitBookingReview(bookingId, { rating, review: reviewText.trim() });
      setReviewingId(null);
      await onRefresh();
      onNotify("Thank you! Your review has been saved.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not submit review",
        true
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async (bookingId: string) => {
    try {
      setSaving(true);
      await updateBookingStatus(bookingId, "cancelled");
      await onRefresh();
      onNotify("Booking cancelled.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Unable to cancel booking",
        true
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="page-section">
      <div className="page-heading">
        <span className="kicker">YOUR SERVICES</span>
        <h2>Bookings</h2>
        <p>Track live visits, contact technicians, and review completed repairs.</p>
      </div>

      <div className="segmented">
        <button
          type="button"
          className={filter === "ongoing" ? "active" : ""}
          onClick={() => setFilter("ongoing")}
        >
          Ongoing {counts.ongoing > 0 && <span>{counts.ongoing}</span>}
        </button>
        <button
          type="button"
          className={filter === "past" ? "active" : ""}
          onClick={() => setFilter("past")}
        >
          Past {counts.past > 0 && <span>{counts.past}</span>}
        </button>
        <button
          type="button"
          className={filter === "cancelled" ? "active" : ""}
          onClick={() => setFilter("cancelled")}
        >
          Cancelled {counts.cancelled > 0 && <span>{counts.cancelled}</span>}
        </button>
      </div>

      <article className="customer-payment-card">
        <div className="payment-card-top">
          <span>
            <Icon name="wallet" />
          </span>
          <div>
            <small>PAYMENT SUMMARY</small>
            <h3>
              ₹{paymentStats.dueCash}{" "}
              <em>pending · ₹{paymentStats.paidOnline} paid</em>
            </h3>
          </div>
          <StatusPill tone={paymentStats.dueCash > 0 ? "amber" : "green"}>
            {paymentStats.dueCash > 0 ? "Due" : "Settled"}
          </StatusPill>
        </div>
        <p>
          <Icon name="shield" size={12} /> Cash bookings are settled only after your
          service is completed.
        </p>
      </article>

      {loading ? (
        <ListSkeletonRows count={3} />
      ) : visibleBookings.length === 0 ? (
        <EmptyState
          icon="calendar"
          title={`No ${filter} bookings`}
          description="Book a verified appliance expert anytime and track arrival live here."
          action={<Button onClick={() => onBookAgain()}>Book a service</Button>}
        />
      ) : (
        visibleBookings.map((booking, index) => {
          const isExpanded =
            expandedId === booking._id || (expandedId === "" && index === 0);
          const stepIdx =
            booking.status === "completed"
              ? 4
              : booking.technicianAction === "accepted"
              ? 3
              : booking.status === "assigned"
              ? 2
              : 1;

          return (
            <article className="booking-card" key={booking._id}>
              <button
                type="button"
                className="booking-summary"
                onClick={() =>
                  setExpandedId(isExpanded ? "__none__" : booking._id)
                }
              >
                <div className="appliance-icon">
                  <Icon name="tools" />
                </div>
                <div>
                  <b>{booking.serviceName}</b>
                  <small>
                    {booking.date} {booking.time || ""} · #
                    {booking._id.slice(-6).toUpperCase()}
                  </small>
                </div>
                <StatusPill tone={statusToTone(booking.status)}>
                  {formatBookingStatus(booking.status)}
                </StatusPill>
              </button>

              {isExpanded && (
                <div className="booking-detail">
                  <div className="timeline">
                    <span className={stepIdx >= 1 ? "done" : ""} />
                    <span className={stepIdx >= 2 ? "done" : ""} />
                    <span className={stepIdx >= 3 ? "done" : ""} />
                    <span className={stepIdx >= 4 ? "done" : ""} />
                  </div>
                  <div className="detail-labels">
                    <span>Booked</span>
                    <span>Assigned</span>
                    <span>Accepted</span>
                    <span>Done</span>
                  </div>

                  <div className="assigned-row">
                    <div className="tech-avatar">
                      {booking.technician?.name
                        ? getInitials(booking.technician.name)
                        : "SG"}
                    </div>
                    <div>
                      <small>
                        {booking.technician?.name
                          ? "Assigned expert"
                          : "Address & slot"}
                      </small>
                      <b>
                        {booking.technician?.name || booking.location}
                      </b>
                      {booking.technician?.phone && (
                        <small>{booking.technician.phone}</small>
                      )}
                    </div>
                    {booking.technician?.phone && (
                      <a
                        href={`tel:${booking.technician.phone}`}
                        aria-label={`Call ${booking.technician.name}`}
                        className="round-call-link"
                      >
                        <Icon name="phone" size={18} />
                      </a>
                    )}
                  </div>

                  <div className="invoice-strip">
                    <span>
                      <Icon name="wallet" size={15} />{" "}
                      {booking.paymentMethod.toUpperCase()} ·{" "}
                      {booking.paymentStatus === "paid"
                        ? booking.paymentVerifiedAt
                          ? "paid (verified)"
                          : "paid (unverified)"
                        : booking.paymentStatus}
                    </span>
                    <b>₹{booking.price}</b>
                    {booking.address?.googleMapsLink && (
                      <a
                        href={booking.address.googleMapsLink}
                        target="_blank"
                        rel="noreferrer"
                        style={{
                          color: "var(--brand)",
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        Map ↗
                      </a>
                    )}
                  </div>

                  {booking.rating && (
                    <div
                      style={{
                        marginTop: 10,
                        padding: 10,
                        borderRadius: 10,
                        background: "white",
                        border: "1px solid var(--line)",
                      }}
                    >
                      <small style={{ color: "var(--brand)", fontWeight: 700 }}>
                        Your rating: {"★".repeat(booking.rating)}
                      </small>
                      {booking.review && (
                        <p style={{ margin: "4px 0 0", fontSize: 12 }}>
                          "{booking.review}"
                        </p>
                      )}
                    </div>
                  )}

                  {reviewingId === booking._id && (
                    <div className="inline-form-card" style={{ marginTop: 10 }}>
                      <label>Rate your service experience</label>
                      <div className="star-picker">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            type="button"
                            key={star}
                            className={rating >= star ? "active" : ""}
                            onClick={() => setRating(star)}
                          >
                            ★
                          </button>
                        ))}
                      </div>
                      <textarea
                        value={reviewText}
                        onChange={(e) => setReviewText(e.target.value)}
                        placeholder="Share feedback on technician punctuality and repair quality..."
                      />
                      <div className="card-actions">
                        <button
                          type="button"
                          onClick={() => setReviewingId(null)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="solid"
                          disabled={saving}
                          onClick={() => handleSaveReview(booking._id)}
                        >
                          {saving ? "Saving..." : "Submit review"}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="card-actions">
                    <button type="button" onClick={onNeedHelp}>
                      Get help
                    </button>
                    {booking.status === "completed" ? (
                      <button
                        type="button"
                        className="solid"
                        onClick={() => {
                          setReviewingId(booking._id);
                          setRating(booking.rating || 5);
                          setReviewText(booking.review || "");
                        }}
                      >
                        {booking.rating ? "Update review" : "Rate service"}
                      </button>
                    ) : booking.status === "pending" ? (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setCancelTargetId(booking._id)}
                      >
                        {saving && cancelTargetId === booking._id ? (
                          <>
                            <InlineSpinner size={12} /> Cancelling...
                          </>
                        ) : (
                          "Cancel booking"
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="solid"
                        onClick={() => onBookAgain(booking.category)}
                      >
                        Book again
                      </button>
                    )}
                  </div>
                </div>
              )}
            </article>
          );
        })
      )}

      <ConfirmDialog
        open={Boolean(cancelTargetId)}
        title="Cancel this booking?"
        message="This will cancel your pending repair request. You can always book a new slot anytime."
        confirmLabel="Yes, cancel booking"
        danger
        busy={saving}
        onCancel={() => setCancelTargetId(null)}
        onConfirm={async () => {
          if (!cancelTargetId) return;
          const id = cancelTargetId;
          await handleCancel(id);
          setCancelTargetId(null);
        }}
      />
    </section>
  );
}

export function CustomerTicketsPage({
  tickets,
  loading,
  ticketApiBlocked,
  onRefresh,
  onNotify,
}: {
  tickets: TicketItem[];
  loading: boolean;
  ticketApiBlocked?: boolean;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const [statusFilter, setStatusFilter] = useState("all");
  const [showComposer, setShowComposer] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<TicketCategory>("service");
  const [priority, setPriority] = useState<TicketPriority>("medium");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [apiRestricted, setApiRestricted] = useState(Boolean(ticketApiBlocked));
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  const faqs = [
    [
      "Booking and rescheduling",
      "You can cancel any pending booking directly from the Bookings tab, or contact support for instant slot changes.",
    ],
    [
      "Payments, refunds and invoices",
      "UPI and card payments are recorded immediately. Cash payments are collected after repair completion.",
    ],
    [
      "Service warranty and rework",
      "Every ServiGo repair includes a 30-day service warranty. Raise a ticket if an issue recurs.",
    ],
    [
      "How verified experts are selected",
      "Every technician undergoes ID verification and admin approval before receiving customer jobs.",
    ],
  ];

  const visibleTickets = useMemo(() => {
    if (statusFilter === "all") return tickets;
    return tickets.filter((t) => t.status === statusFilter);
  }, [tickets, statusFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      onNotify("Title and description are required.", true);
      return;
    }
    try {
      setSubmitting(true);
      await createTicket({
        title: title.trim(),
        description: description.trim(),
        category,
        priority,
      });
      setTitle("");
      setDescription("");
      setShowComposer(false);
      await onRefresh();
      onNotify("Support request sent! Our team will get back to you shortly.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not send support request";
      if (msg.toLowerCase().includes("technician only")) {
        setApiRestricted(true);
        setShowComposer(false);
        onNotify(
          "Online support is temporarily unavailable. Call +91 79705 03756 for instant help.",
          true
        );
      } else {
        onNotify(msg, true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="page-section tickets-page">
      <div className="page-heading">
        <span className="kicker">WE ARE HERE TO HELP</span>
        <h2>Support & help.</h2>
        <p>Raise a ticket or track resolutions from our support team.</p>
      </div>

      <div className="help-callout">
        <span>
          <Icon name="headset" />
        </span>
        <div>
          <b>Need urgent help?</b>
          <small>Call our service desk: +91 79705 03756</small>
        </div>
        <a
          href="tel:+917970503756"
          aria-label="Call ServiGo support"
          className="round-call-link is-lime"
        >
          <Icon name="phone" size={18} />
        </a>
      </div>

      {(apiRestricted || ticketApiBlocked) && (
        <div
          className="inline-form-card"
          style={{ background: "#fff8eb", borderColor: "#f3d59c", marginBottom: 12 }}
        >
          <b style={{ fontSize: 12, color: "#8e5b14" }}>
            Direct phone support available
          </b>
          <small style={{ color: "#7a5b2b" }}>
            Online ticket creation is temporarily unavailable. Use the call button above to reach our care team immediately.
          </small>
        </div>
      )}

      {!(apiRestricted || ticketApiBlocked) && (
        <button
          type="button"
          className="floating-action"
          style={{ marginBottom: 14, marginTop: 0 }}
          onClick={() => setShowComposer(!showComposer)}
        >
          <Icon name="ticket" size={17} />{" "}
          {showComposer ? "Close ticket form" : "Raise a new ticket"}
        </button>
      )}

      {showComposer && (
        <form className="inline-form-card" onSubmit={handleSubmit}>
          <h3>Raise a support ticket</h3>
          <label htmlFor="tk-title">
            Issue title *
            <input
              id="tk-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Technician arrival update or billing query"
              required
            />
          </label>
          <div className="inline-form-grid">
            <label htmlFor="tk-cat">
              Category
              <select
                id="tk-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as TicketCategory)}
              >
                <option value="service">Service</option>
                <option value="billing">Billing</option>
                <option value="technical">Technical</option>
                <option value="complaint">Complaint</option>
                <option value="feedback">Feedback</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label htmlFor="tk-prio">
              Priority
              <select
                id="tk-prio"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TicketPriority)}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </label>
          </div>
          <label htmlFor="tk-desc">
            Describe your issue *
            <textarea
              id="tk-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Include booking details or what went wrong..."
              required
            />
          </label>
          <button
            type="submit"
            className="primary-pill-btn"
            disabled={submitting}
          >
            {submitting ? (
              <>
                <InlineSpinner /> Submitting...
              </>
            ) : (
              "Submit ticket"
            )}
          </button>
        </form>
      )}

      <div className="filter-chips">
        {[
          ["all", "All"],
          ["open", "Open"],
          ["in_progress", "In progress"],
          ["resolved", "Resolved"],
        ].map(([val, label]) => (
          <button
            type="button"
            key={val}
            className={statusFilter === val ? "active" : ""}
            onClick={() => setStatusFilter(val)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <ListSkeletonRows count={3} />
      ) : visibleTickets.length === 0 ? (
        <EmptyState
          icon="ticket"
          title="No support tickets yet"
          description="Tap Raise a new ticket above if you need assistance with a booking."
        />
      ) : (
        visibleTickets.map((ticket) => (
          <article
            className="support-ticket-card"
            key={ticket._id}
            style={{ marginBottom: 10 }}
          >
            <div>
              <span className="priority-dot" />
              <small>
                #{ticket._id.slice(-6).toUpperCase()} ·{" "}
                {ticket.priority.toUpperCase()} · {ticket.category.toUpperCase()}
              </small>
              <StatusPill tone={statusToTone(ticket.status)}>
                {formatBookingStatus(ticket.status)}
              </StatusPill>
            </div>
            <h3>{ticket.title}</h3>
            <p>{ticket.description}</p>
            {ticket.resolution && (
              <div className="message-preview">
                <div className="tech-avatar">SG</div>
                <p>
                  <b>Support resolution</b>
                  <br />
                  {ticket.resolution}
                </p>
              </div>
            )}
          </article>
        ))
      )}

      <div className="section-title workspace-title">
        <div>
          <span className="kicker">SELF SERVICE</span>
          <h3>Popular help topics</h3>
        </div>
      </div>
      <div className="faq-list">
        {faqs.map(([q, a], idx) => (
          <div key={q}>
            <button
              type="button"
              onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
            >
              <span>{q}</span>
              <Icon name="chevron" size={17} />
            </button>
            {openFaq === idx && (
              <div
                style={{
                  padding: "0 12px 12px",
                  fontSize: 12,
                  color: "var(--muted)",
                  background: "#fbfdfc",
                }}
              >
                {a}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
