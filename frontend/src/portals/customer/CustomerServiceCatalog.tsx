import { useEffect, useMemo, useState } from "react";
import { Icon, LazyImage } from "../../components/Icons";
import { ThemedSelect } from "../../components/ThemedSelect";
import { CardsSkeleton } from "../../components/loading";
import { EmptyState } from "../../components/ui";
import { BUSINESS_CONFIG } from "../../config/business";
import { COPY } from "../../copy";
import { resolveMediaUrl } from "../../shared/services/api";
import { formatINR, imageUrl } from "../../shared/utils/media";
import type { ServiceItem } from "../../types";
import { CATEGORY_PRESETS, getCategoryPreset } from "../../utils/catalog";

interface CustomerServiceCatalogProps {
  services: ServiceItem[];
  loading: boolean;
  selectedService: ServiceItem | null;
  activeCategory: string;
  initialSearch?: string;
  onCategoryChange: (cat: string) => void;
  onSelectService: (srv: ServiceItem | null) => void;
  onBook: (serviceId: string) => void;
  onBackHome: () => void;
}

const INCLUDED_CHECKS = [
  "Complete appliance inspection & fault diagnosis",
  "Verified ServiGo technician with protective toolkit",
  ...(BUSINESS_CONFIG.verifiedClaims.showWarrantyClaim
    ? [
        `${BUSINESS_CONFIG.verifiedClaims.warrantyDays}-day labor revisit warranty on the same fault`,
      ]
    : []),
  "Upfront standard rates with transparent invoice",
];

const SERVICE_FAQS = [
  {
    q: "Are spare parts included in the base visit fee?",
    a: "Standard service, gas checks, or cleaning labor is covered in the shown price. If a replacement part is needed, the technician shares the rate before installing.",
  },
  {
    q: "Can I cancel if my plans change?",
    a: "Yes, pending bookings can be cancelled anytime online before technician dispatch.",
  },
];

export function CustomerServiceCatalog({
  services,
  loading,
  selectedService,
  activeCategory,
  initialSearch = "",
  onCategoryChange,
  onSelectService,
  onBook,
  onBackHome,
}: CustomerServiceCatalogProps) {
  const [search, setSearch] = useState(initialSearch);
  useEffect(() => {
    setSearch(initialSearch);
  }, [initialSearch]);
  const [sortBy, setSortBy] = useState<"default" | "price-asc" | "price-desc" | "eta">(
    "default"
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = services.filter((s) => {
      if (activeCategory !== "all" && s.category.toLowerCase() !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return `${s.name} ${s.description} ${s.category}`.toLowerCase().includes(q);
    });
    if (sortBy === "price-asc") {
      return [...list].sort((a, b) => a.price - b.price);
    }
    if (sortBy === "price-desc") {
      return [...list].sort((a, b) => b.price - a.price);
    }
    if (sortBy === "eta") {
      return [...list].sort((a, b) => (a.etaMinutes || 60) - (b.etaMinutes || 60));
    }
    return list;
  }, [services, activeCategory, search, sortBy]);

  if (selectedService) {
    const preset = getCategoryPreset(selectedService.category);
    const heroImg = imageUrl(
      resolveMediaUrl(selectedService.image) || preset.image,
      { w: 960, h: 540 }
    );
    return (
      <section aria-label="Service details">
        <button
          type="button"
          className="cust-btn cust-btn-ghost"
          onClick={() => onSelectService(null)}
        >
          <Icon name="back" size={16} /> Back to services
        </button>

        <article className="cust-card">
          <div className="cust-detail-hero">
            <div className="cust-service-media">
              <LazyImage src={heroImg} alt={selectedService.name} />
              <span className="cust-eta-badge cust-tnum">
                Estimated arrival: {selectedService.etaMinutes || 60} mins
              </span>
            </div>

            <div className="cust-detail-hero-info">
              <span className="cust-service-cat">{preset.name}</span>
              <h2>{selectedService.name}</h2>
              <p>{selectedService.description}</p>

              <div className="cust-price-summary-box">
                <div>
                  <small>Standard upfront rate</small>
                  <div className="cust-price-tag cust-tnum">
                    {formatINR(selectedService.price)}
                  </div>
                </div>
                {BUSINESS_CONFIG.verifiedClaims.showWarrantyClaim && (
                  <span>{BUSINESS_CONFIG.verifiedClaims.warrantyDays}-day warranty included</span>
                )}
              </div>
            </div>
          </div>

          <div>
            <h3>What&apos;s included</h3>
            <ul>
              {INCLUDED_CHECKS.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>

          <div>
            <h3>Service FAQs</h3>
            <div className="cust-form-grid">
              {SERVICE_FAQS.map((item) => (
                <div className="cust-faq-item" key={item.q}>
                  <div className="cust-faq-q">
                    <span>{item.q}</span>
                  </div>
                  <p className="cust-faq-a">{item.a}</p>
                </div>
              ))}
            </div>
          </div>
        </article>

        <div className="cust-sticky-bar">
          <div>
            <small>{selectedService.name}</small>
            <div className="cust-price-tag cust-tnum">
              {formatINR(selectedService.price)}
            </div>
          </div>
          <button
            type="button"
            className="cust-btn cust-btn-primary"
            onClick={() => onBook(selectedService._id)}
          >
            Book now
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Service catalog">
      <nav className="cust-breadcrumb" aria-label="Breadcrumb">
        <button type="button" className="cust-breadcrumb-link" onClick={onBackHome}>
          Home
        </button>
        <span aria-hidden="true">›</span>
        <span>All services</span>
      </nav>

      <div className="cust-section-head">
        <div>
          <h2>Explore Home Services</h2>
          <p>Filter by appliance category, arrival speed, or upfront price</p>
        </div>
        <button type="button" className="cust-link-btn" onClick={onBackHome}>
          ← Back home
        </button>
      </div>

      <div className="cust-form-grid cust-form-grid-2 cust-catalog-controls">
        <div className="cust-field">
          <label htmlFor="cust-cat-search">Search catalog</label>
          <input
            id="cust-cat-search"
            type="search"
            className="cust-input"
            placeholder={COPY.placeholders.catalogSearch}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="cust-field">
          <label htmlFor="cust-cat-sort">Sort by</label>
          <ThemedSelect
            id="cust-cat-sort"
            label="Sort by"
            value={sortBy}
            options={[
              { value: "default", label: "Default order" },
              { value: "price-asc", label: "Price: Low to High" },
              { value: "price-desc", label: "Price: High to Low" },
              { value: "eta", label: "Fastest ETA" },
            ]}
            onChange={(val) =>
              setSortBy(val as "default" | "price-asc" | "price-desc" | "eta")
            }
          />
        </div>
      </div>

      <div className="cust-tab-row">
        <button
          type="button"
          className={`cust-tag-chip ${activeCategory === "all" ? "is-active" : ""}`}
          onClick={() => onCategoryChange("all")}
        >
          All
        </button>
        {CATEGORY_PRESETS.map((c) => (
          <button
            type="button"
            key={c.id}
            className={`cust-tag-chip ${activeCategory === c.id ? "is-active" : ""}`}
            onClick={() => onCategoryChange(c.id)}
          >
            {c.name}
          </button>
        ))}
      </div>

      {loading ? (
        <CardsSkeleton count={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="search"
          title="No services matched"
          description="Clear search or category filters to see all available services."
          action={
            <button
              type="button"
              className="cust-btn cust-btn-secondary"
              onClick={() => {
                setSearch("");
                onCategoryChange("all");
              }}
            >
              Reset filters
            </button>
          }
        />
      ) : (
        <div className="cust-service-grid">
          {filtered.map((srv) => {
            const preset = getCategoryPreset(srv.category);
            const img = imageUrl(resolveMediaUrl(srv.image) || preset.image, {
              w: 560,
              h: 350,
            });
            return (
              <article className="cust-service-card" key={srv._id}>
                <div
                  className="cust-service-media"
                  onClick={() => onSelectService(srv)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectService(srv);
                    }
                  }}
                >
                  <LazyImage src={img} alt={srv.name} />
                  <span className="cust-eta-badge cust-tnum">
                    {srv.etaMinutes || 60} mins
                  </span>
                </div>
                <div className="cust-service-body">
                  <span className="cust-service-cat">{preset.name}</span>
                  <h3
                    className="cust-service-title"
                    onClick={() => onSelectService(srv)}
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
  );
}
