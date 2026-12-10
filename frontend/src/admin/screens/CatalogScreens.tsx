import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../components/Icons";
import { ConfirmDialog } from "../../components/ui";
import {
  createAdminService,
  createProduct,
  deleteProduct,
  resolveMediaUrl,
  toggleAdminService,
  updateAdminService,
  updateProduct,
} from "../../services/api";
import type { ProductItem, ServiceItem } from "../../types";
import { CATEGORY_PRESETS, getCategoryPreset } from "../../utils/catalog";
import { AdminPageHeader } from "../components/AdminShell";
import { Drawer } from "../components/Drawer";
import { ImageDropzone } from "../components/ImageDropzone";
import type { AdminNavParams } from "../types";
import { formatINRFull } from "../utils/format";

// ==================== SERVICES SCREEN ====================
interface ServicesScreenProps {
  services: ServiceItem[];
  params: AdminNavParams;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function ServicesScreen({
  services,
  params,
  onRefresh,
  onNotify,
}: ServicesScreenProps) {
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [search, setSearch] = useState<string>(params.search || "");
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [quickPrice, setQuickPrice] = useState<string>("");
  const [drawerOpen, setDrawerOpen] = useState(params.action === "new");
  const [editingService, setEditingService] = useState<ServiceItem | null>(null);
  const [busy, setBusy] = useState(false);

  // Drawer form state
  const [name, setName] = useState("");
  const [category, setCategory] = useState("ac");
  const [price, setPrice] = useState("");
  const [etaMinutes, setEtaMinutes] = useState("45");
  const [description, setDescription] = useState("");
  const [image, setImage] = useState("");

  useEffect(() => {
    if (params.search !== undefined) setSearch(params.search);
  }, [params.search]);

  useEffect(() => {
    if (params.action === "new") {
      openNewDrawer();
    }
  }, [params.action]);

  const categories = useMemo(() => {
    const map = new Map<string, number>();
    services.forEach((s) => {
      map.set(s.category, (map.get(s.category) || 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [services]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return services.filter((s) => {
      if (categoryFilter !== "all" && s.category !== categoryFilter) return false;
      if (!q) return true;
      return [s.name, s.category, s.description].join(" ").toLowerCase().includes(q);
    });
  }, [services, categoryFilter, search]);

  const selectedList = useMemo(
    () => filtered.filter((s) => selectedIds[s._id]),
    [filtered, selectedIds]
  );

  function openNewDrawer() {
    setEditingService(null);
    setName("");
    setCategory(CATEGORY_PRESETS[0]?.id || "ac");
    setPrice("");
    setEtaMinutes("45");
    setDescription("");
    setImage("");
    setDrawerOpen(true);
  }

  function openEditDrawer(srv: ServiceItem) {
    setEditingService(srv);
    setName(srv.name);
    setCategory(srv.category);
    setPrice(String(srv.price));
    setEtaMinutes(String(srv.etaMinutes || 45));
    setDescription(srv.description || "");
    setImage(srv.image || "");
    setDrawerOpen(true);
  }

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericPrice = Number(price);
    if (!name.trim() || !Number.isFinite(numericPrice) || numericPrice <= 0) {
      onNotify("Valid service name and positive price are required.", true);
      return;
    }
    setBusy(true);
    try {
      const payload = {
        name: name.trim(),
        category,
        price: numericPrice,
        etaMinutes: Number(etaMinutes) || 45,
        description: description.trim() || `${name.trim()} service`,
        image: image.trim() || undefined,
      };
      if (editingService) {
        await updateAdminService(editingService._id, payload);
        onNotify("Service updated.");
      } else {
        await createAdminService(payload);
        onNotify("Service added to catalog.");
      }
      setDrawerOpen(false);
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to save service",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (srv: ServiceItem) => {
    setBusy(true);
    try {
      await toggleAdminService(srv._id);
      onNotify(`${srv.name} ${srv.isActive ? "paused" : "activated"}.`);
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to toggle service",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  const handleQuickPriceSave = async (srv: ServiceItem) => {
    const val = Number(quickPrice);
    if (!Number.isFinite(val) || val <= 0) {
      setEditingPriceId(null);
      return;
    }
    setBusy(true);
    try {
      await updateAdminService(srv._id, { price: val });
      onNotify(`Updated price for ${srv.name}.`);
      setEditingPriceId(null);
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Price update failed",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  const handleBulkToggle = async (targetActive: boolean) => {
    const targets = selectedList.filter((s) => s.isActive !== targetActive);
    if (targets.length === 0) return;
    setBusy(true);
    try {
      for (const s of targets) {
        await toggleAdminService(s._id);
      }
      onNotify(
        `${targetActive ? "Activated" : "Paused"} ${targets.length} services.`
      );
      setSelectedIds({});
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Bulk toggle failed",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="adm-screen">
      <AdminPageHeader
        title="Service Catalog"
        description={`${services.filter((s) => s.isActive).length} active of ${services.length} total services with inline price & visibility control.`}
        actions={
          <button
            type="button"
            className="adm-primary-btn"
            onClick={openNewDrawer}
          >
            <Icon name="plus" size={15} />
            <span>Add service</span>
          </button>
        }
      />

      <section className="adm-toolbar-card">
        <div className="adm-view-tabs" role="tablist" aria-label="Service layout mode">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "grid"}
            className={viewMode === "grid" ? "is-active" : ""}
            onClick={() => setViewMode("grid")}
          >
            Grid
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "table"}
            className={viewMode === "table" ? "is-active" : ""}
            onClick={() => setViewMode("table")}
          >
            Table
          </button>
        </div>

        <div className="adm-toolbar-filters">
          <div className="adm-search-box">
            <Icon name="search" size={15} />
            <input
              type="search"
              aria-label="Search services"
              placeholder="Search service name, description..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="adm-status-chips" role="group" aria-label="Category filter">
          <button
            type="button"
            className={`adm-filter-chip ${categoryFilter === "all" ? "is-active" : ""}`}
            onClick={() => setCategoryFilter("all")}
          >
            <span>All</span>
            <strong className="tnum">{services.length}</strong>
          </button>
          {categories.map(([cat, cnt]) => (
            <button
              key={cat}
              type="button"
              className={`adm-filter-chip ${categoryFilter === cat ? "is-active" : ""}`}
              onClick={() => setCategoryFilter(cat)}
            >
              <span>{getCategoryPreset(cat).name || cat}</span>
              <strong className="tnum">{cnt}</strong>
            </button>
          ))}
        </div>
      </section>

      {selectedList.length > 0 && (
        <div className="adm-bulk-bar">
          <strong className="tnum">{selectedList.length} selected</strong>
          <div className="adm-bulk-controls">
            <button
              type="button"
              className="adm-secondary-btn"
              disabled={busy}
              onClick={() => handleBulkToggle(true)}
            >
              Activate selected
            </button>
            <button
              type="button"
              className="adm-secondary-btn"
              disabled={busy}
              onClick={() => handleBulkToggle(false)}
            >
              Pause selected
            </button>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <section className="adm-panel-card">
          <div className="adm-panel-empty">No services match your search.</div>
        </section>
      ) : viewMode === "grid" ? (
        <div className="adm-catalog-grid">
          {filtered.map((srv) => {
            const imgSrc = resolveMediaUrl(
              srv.image || getCategoryPreset(srv.category).image
            );
            return (
              <article className="adm-catalog-card" key={srv._id}>
                <div className="adm-cat-media">
                  <img src={imgSrc} alt={srv.name} />
                  <label className="adm-card-check">
                    <input
                      type="checkbox"
                      className="adm-checkbox"
                      aria-label={`Select ${srv.name}`}
                      checked={Boolean(selectedIds[srv._id])}
                      onChange={() =>
                        setSelectedIds((p) => ({ ...p, [srv._id]: !p[srv._id] }))
                      }
                    />
                  </label>
                  <span
                    className={`adm-vis-badge ${srv.isActive ? "is-on" : "is-off"}`}
                  >
                    {srv.isActive ? "Active" : "Paused"}
                  </span>
                </div>
                <div className="adm-cat-body">
                  <span className="adm-mono adm-cat-kicker">{srv.category}</span>
                  <h4>{srv.name}</h4>
                  <p>{srv.description}</p>
                  <div className="adm-cat-price-row">
                    {editingPriceId === srv._id ? (
                      <div className="adm-inline-edit">
                        <input
                          type="number"
                          aria-label={`Price for ${srv.name}`}
                          value={quickPrice}
                          onChange={(e) => setQuickPrice(e.target.value)}
                        />
                        <button
                          type="button"
                          className="adm-mini-btn"
                          onClick={() => handleQuickPriceSave(srv)}
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="adm-price-chip tnum"
                        title="Click to quick-edit price"
                        onClick={() => {
                          setEditingPriceId(srv._id);
                          setQuickPrice(String(srv.price));
                        }}
                      >
                        {formatINRFull(srv.price)} · Edit price
                      </button>
                    )}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={srv.isActive}
                      aria-label={`Toggle ${srv.name}`}
                      className={`adm-switch ${srv.isActive ? "is-on" : ""}`}
                      onClick={() => handleToggle(srv)}
                    >
                      <span />
                    </button>
                  </div>
                  <div className="adm-cat-actions">
                    <button
                      type="button"
                      className="adm-secondary-btn"
                      onClick={() => openEditDrawer(srv)}
                    >
                      Edit details
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <section className="adm-table-card">
          <div className="adm-table-scroll">
            <table className="adm-data-table tnum">
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Category</th>
                  <th>ETA</th>
                  <th>Price</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((srv) => (
                  <tr key={srv._id}>
                    <td>
                      <b>{srv.name}</b>
                    </td>
                    <td>{srv.category}</td>
                    <td>{srv.etaMinutes || 45} min</td>
                    <td>{formatINRFull(srv.price)}</td>
                    <td>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={srv.isActive}
                        className={`adm-switch ${srv.isActive ? "is-on" : ""}`}
                        onClick={() => handleToggle(srv)}
                      >
                        <span />
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="adm-secondary-btn"
                        onClick={() => openEditDrawer(srv)}
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Service Add/Edit Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingService ? "Edit service" : "Add service"}
        subtitle={
          editingService
            ? `Updating ${editingService.name}`
            : "Create a new appliance repair or maintenance service"
        }
        footer={
          <>
            <button
              type="button"
              className="adm-secondary-btn"
              onClick={() => setDrawerOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="adm-service-form"
              className="adm-primary-btn"
              disabled={busy}
            >
              {busy ? "Saving..." : editingService ? "Save changes" : "Create service"}
            </button>
          </>
        }
      >
        <form id="adm-service-form" className="adm-form-stack" onSubmit={handleSaveService}>
          <label className="adm-field">
            <span>Service name *</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Split AC Foam-Jet Servicing"
            />
          </label>
          <div className="adm-form-grid-2">
            <label className="adm-field">
              <span>Category *</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORY_PRESETS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="adm-field">
              <span>Price (INR) *</span>
              <input
                type="number"
                required
                min={1}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </label>
          </div>
          <label className="adm-field">
            <span>Estimated duration (minutes)</span>
            <input
              type="number"
              min={10}
              value={etaMinutes}
              onChange={(e) => setEtaMinutes(e.target.value)}
            />
          </label>
          <label className="adm-field">
            <span>Description</span>
            <textarea
              rows={3}
              className="adm-textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Clear scope of work included in visit..."
            />
          </label>
          <ImageDropzone value={image} onChange={setImage} onNotify={onNotify} />
        </form>
      </Drawer>
    </div>
  );
}

// ==================== PRODUCTS SCREEN ====================
interface ProductsScreenProps {
  products: ProductItem[];
  params: AdminNavParams;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function ProductsScreen({
  products,
  params,
  onRefresh,
  onNotify,
}: ProductsScreenProps) {
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");
  const [search, setSearch] = useState(params.search || "");
  const [stockFilter, setStockFilter] = useState<string>(params.status || "all");
  const [drawerOpen, setDrawerOpen] = useState(params.action === "new");
  const [editingProduct, setEditingProduct] = useState<ProductItem | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ProductItem | null>(null);
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState("");
  const [category, setCategory] = useState("Spare parts");
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("10");
  const [description, setDescription] = useState("");
  const [image, setImage] = useState("");
  const [isFeatured, setIsFeatured] = useState(false);

  useEffect(() => {
    if (params.status) setStockFilter(params.status);
  }, [params.status]);

  useEffect(() => {
    if (params.action === "new") openNewDrawer();
  }, [params.action]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (stockFilter === "low-stock" && (p.stock ?? 0) > 5) return false;
      if (!q) return true;
      return [p.name, p.category, p.description || ""].join(" ").toLowerCase().includes(q);
    });
  }, [products, search, stockFilter]);

  const lowStockCount = useMemo(
    () => products.filter((p) => (p.stock ?? 0) <= 5).length,
    [products]
  );

  function openNewDrawer() {
    setEditingProduct(null);
    setName("");
    setCategory("Spare parts");
    setPrice("");
    setStock("10");
    setDescription("");
    setImage("");
    setIsFeatured(false);
    setDrawerOpen(true);
  }

  function openEditDrawer(prod: ProductItem) {
    setEditingProduct(prod);
    setName(prod.name);
    setCategory(prod.category || "Spare parts");
    setPrice(String(prod.price));
    setStock(String(prod.stock ?? 0));
    setDescription(prod.description || "");
    setImage(prod.images?.[0] || "");
    setIsFeatured(Boolean(prod.isFeatured));
    setDrawerOpen(true);
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericPrice = Number(price);
    const numericStock = Number(stock);
    if (!name.trim() || !Number.isFinite(numericPrice) || numericPrice <= 0) {
      onNotify("Valid product name and positive price are required.", true);
      return;
    }
    setBusy(true);
    try {
      const payload = {
        name: name.trim(),
        category: category.trim() || "Spare parts",
        price: numericPrice,
        stock: Math.max(0, Number.isFinite(numericStock) ? numericStock : 0),
        description: description.trim(),
        images: image.trim() ? [image.trim()] : [],
        isFeatured,
      };
      if (editingProduct) {
        await updateProduct(editingProduct._id, payload);
        onNotify("Product updated.");
      } else {
        await createProduct(payload);
        onNotify("Product added.");
      }
      setDrawerOpen(false);
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to save product",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  const handleQuickStock = async (prod: ProductItem, delta: number) => {
    const nextStock = Math.max(0, (prod.stock ?? 0) + delta);
    setBusy(true);
    try {
      await updateProduct(prod._id, { stock: nextStock });
      onNotify(`Stock for ${prod.name} set to ${nextStock}.`);
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Stock update failed",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (prod: ProductItem) => {
    setBusy(true);
    try {
      await deleteProduct(prod._id);
      onNotify(`Deleted product ${prod.name}.`);
      setConfirmDelete(null);
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to delete product",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="adm-screen">
      <AdminPageHeader
        title="Parts & Products Inventory"
        description={`${products.length} listed SKU items · ${lowStockCount} low-stock alerts (<= 5 units).`}
        actions={
          <button
            type="button"
            className="adm-primary-btn"
            onClick={openNewDrawer}
          >
            <Icon name="plus" size={15} />
            <span>Add product</span>
          </button>
        }
      />

      <section className="adm-toolbar-card">
        <div className="adm-view-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "grid"}
            className={viewMode === "grid" ? "is-active" : ""}
            onClick={() => setViewMode("grid")}
          >
            Grid
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "table"}
            className={viewMode === "table" ? "is-active" : ""}
            onClick={() => setViewMode("table")}
          >
            Table
          </button>
        </div>

        <div className="adm-toolbar-filters">
          <div className="adm-search-box">
            <Icon name="search" size={15} />
            <input
              type="search"
              aria-label="Search products"
              placeholder="Search SKU, part name, category..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="adm-status-chips">
          <button
            type="button"
            className={`adm-filter-chip ${stockFilter === "all" ? "is-active" : ""}`}
            onClick={() => setStockFilter("all")}
          >
            <span>All items</span>
            <strong className="tnum">{products.length}</strong>
          </button>
          <button
            type="button"
            className={`adm-filter-chip ${stockFilter === "low-stock" ? "is-active" : ""}`}
            onClick={() => setStockFilter("low-stock")}
          >
            <span>Low stock (&lt;=5)</span>
            <strong className="tnum">{lowStockCount}</strong>
          </button>
        </div>
      </section>

      {filtered.length === 0 ? (
        <section className="adm-panel-card">
          <div className="adm-panel-empty">
            No products listed yet.
            <button type="button" className="adm-primary-btn" onClick={openNewDrawer}>
              Add first product
            </button>
          </div>
        </section>
      ) : viewMode === "grid" ? (
        <div className="adm-catalog-grid">
          {filtered.map((prod) => {
            const isLow = (prod.stock ?? 0) <= 5;
            const imgSrc = prod.images?.[0]
              ? resolveMediaUrl(prod.images[0])
              : "/assets/services/ac.png";
            return (
              <article className="adm-catalog-card" key={prod._id}>
                <div className="adm-cat-media">
                  <img src={imgSrc} alt={prod.name} />
                  <span className={`adm-vis-badge ${isLow ? "is-warn" : "is-on"}`}>
                    {isLow ? `Low stock (${prod.stock})` : `${prod.stock} in stock`}
                  </span>
                </div>
                <div className="adm-cat-body">
                  <span className="adm-mono adm-cat-kicker">{prod.category}</span>
                  <h4>{prod.name}</h4>
                  <p>{prod.description || "Genuine appliance spare or kit."}</p>
                  <div className="adm-cat-price-row tnum">
                    <strong className="adm-sku-price">{formatINRFull(prod.price)}</strong>
                    <div className="adm-stock-stepper">
                      <button
                        type="button"
                        className="adm-mini-btn"
                        disabled={busy || (prod.stock ?? 0) <= 0}
                        aria-label={`Decrease stock for ${prod.name}`}
                        onClick={() => handleQuickStock(prod, -1)}
                      >
                        −
                      </button>
                      <span>{prod.stock}</span>
                      <button
                        type="button"
                        className="adm-mini-btn"
                        disabled={busy}
                        aria-label={`Increase stock for ${prod.name}`}
                        onClick={() => handleQuickStock(prod, 1)}
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <div className="adm-cat-actions">
                    <button
                      type="button"
                      className="adm-secondary-btn"
                      onClick={() => openEditDrawer(prod)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="adm-danger-ghost-btn"
                      onClick={() => setConfirmDelete(prod)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <section className="adm-table-card">
          <div className="adm-table-scroll">
            <table className="adm-data-table tnum">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Category</th>
                  <th>Price</th>
                  <th>Stock</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((prod) => (
                  <tr key={prod._id}>
                    <td>
                      <b>{prod.name}</b>
                    </td>
                    <td>{prod.category}</td>
                    <td>{formatINRFull(prod.price)}</td>
                    <td>
                      <span
                        className={`adm-status-pill ${
                          (prod.stock ?? 0) <= 5 ? "st-cancelled" : "st-completed"
                        }`}
                      >
                        {prod.stock} units
                      </span>
                    </td>
                    <td className="adm-row-btns">
                      <button
                        type="button"
                        className="adm-secondary-btn"
                        onClick={() => openEditDrawer(prod)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="adm-danger-ghost-btn"
                        onClick={() => setConfirmDelete(prod)}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingProduct ? "Edit product" : "Add product"}
        subtitle="Manage price, inventory stock, and media"
        footer={
          <>
            <button
              type="button"
              className="adm-secondary-btn"
              onClick={() => setDrawerOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="adm-product-form"
              className="adm-primary-btn"
              disabled={busy}
            >
              {busy ? "Saving..." : editingProduct ? "Save product" : "Create product"}
            </button>
          </>
        }
      >
        <form id="adm-product-form" className="adm-form-stack" onSubmit={handleSave}>
          <label className="adm-field">
            <span>Product name *</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="adm-form-grid-2">
            <label className="adm-field">
              <span>Category</span>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
            </label>
            <label className="adm-field">
              <span>Price (INR) *</span>
              <input
                type="number"
                required
                min={1}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </label>
          </div>
          <label className="adm-field">
            <span>Stock units *</span>
            <input
              type="number"
              required
              min={0}
              value={stock}
              onChange={(e) => setStock(e.target.value)}
            />
          </label>
          <label className="adm-field">
            <span>Description</span>
            <textarea
              rows={3}
              className="adm-textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <ImageDropzone value={image} onChange={setImage} onNotify={onNotify} />
          <label className="adm-check-inline">
            <input
              type="checkbox"
              className="adm-checkbox"
              checked={isFeatured}
              onChange={(e) => setIsFeatured(e.target.checked)}
            />
            <span>Feature in marketplace showcase</span>
          </label>
        </form>
      </Drawer>

      {confirmDelete && (
        <ConfirmDialog
          open={true}
          title={`Delete ${confirmDelete.name}?`}
          message="This removes the product permanently from your catalog."
          confirmLabel="Delete product"
          danger
          busy={busy}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => handleDelete(confirmDelete)}
        />
      )}
    </div>
  );
}
