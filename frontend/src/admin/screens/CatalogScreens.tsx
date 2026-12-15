import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../components/Icons";
import { GearLoader, LazyImage } from "../../components/loading";
import { ConfirmDialog } from "../../components/ui";
import {
  createAdminService,
  createProduct,
  deleteProduct,
  toggleAdminService,
  updateAdminService,
  updateProduct,
} from "../../shared/services/api";
import type { ProductItem, ServiceItem } from "../../types";
import { CATEGORY_PRESETS, getCategoryPreset } from "../../utils/catalog";
import { AdminPageHeader } from "../components/AdminShell";
import { Drawer } from "../components/Drawer";
import { AdminEmptyCard } from "../components/ErrorBoundary";
import {
  NumberInput,
  SearchField,
  SelectInput,
  TextareaInput,
  TextInput,
} from "../components/FormControls";
import { ImageUploader } from "../components/ImageUploader";
import { adminApi } from "../services/adminApiClient";
import type { AdminNavParams } from "../types";
import { formatINRFull } from "../utils/format";

// ==================== SERVICES SCREEN ====================
interface ServicesScreenProps {
  services: ServiceItem[];
  params: AdminNavParams;
  actionSeq?: number;
  onConsumeAction?: () => void;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function ServicesScreen({
  services,
  params,
  actionSeq = 0,
  onConsumeAction,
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
  const [confirmDelete, setConfirmDelete] = useState<ServiceItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [imageUploading, setImageUploading] = useState(false);

  // Drawer form state + snapshot for dirty guard
  const [name, setName] = useState("");
  const [category, setCategory] = useState("ac");
  const [price, setPrice] = useState("");
  const [etaMinutes, setEtaMinutes] = useState("45");
  const [description, setDescription] = useState("");
  const [image, setImage] = useState("");
  const [imagePublicId, setImagePublicId] = useState("");
  const [nameErr, setNameErr] = useState("");
  const [priceErr, setPriceErr] = useState("");
  const [initialSnapshot, setInitialSnapshot] = useState("");

  const currentSnapshot = JSON.stringify({
    name,
    category,
    price,
    etaMinutes,
    description,
    image,
    imagePublicId,
  });
  const isDirty = drawerOpen && currentSnapshot !== initialSnapshot;

  useEffect(() => {
    if (params.search !== undefined) setSearch(params.search);
  }, [params.search]);

  useEffect(() => {
    if (params.action === "new") {
      openNewDrawer();
      onConsumeAction?.();
    }
  }, [params.action, actionSeq, onConsumeAction]);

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
    const defaultCat = CATEGORY_PRESETS[0]?.id || "ac";
    setEditingService(null);
    setName("");
    setCategory(defaultCat);
    setPrice("");
    setEtaMinutes("45");
    setDescription("");
    setImage("");
    setImagePublicId("");
    setNameErr("");
    setPriceErr("");
    setInitialSnapshot(
      JSON.stringify({
        name: "",
        category: defaultCat,
        price: "",
        etaMinutes: "45",
        description: "",
        image: "",
        imagePublicId: "",
      })
    );
    setDrawerOpen(true);
  }

  function openEditDrawer(srv: ServiceItem) {
    const sEta = String(srv.etaMinutes || 45);
    const sDesc = srv.description || "";
    const sImg = srv.image || "";
    const sPid = srv.imagePublicId || "";
    setEditingService(srv);
    setName(srv.name);
    setCategory(srv.category);
    setPrice(String(srv.price));
    setEtaMinutes(sEta);
    setDescription(sDesc);
    setImage(sImg);
    setImagePublicId(sPid);
    setNameErr("");
    setPriceErr("");
    setInitialSnapshot(
      JSON.stringify({
        name: srv.name,
        category: srv.category,
        price: String(srv.price),
        etaMinutes: sEta,
        description: sDesc,
        image: sImg,
        imagePublicId: sPid,
      })
    );
    setDrawerOpen(true);
  }

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (imageUploading) return;
    const trimmedName = name.trim();
    const numericPrice = Number(price);
    let invalid = false;
    if (!trimmedName) {
      setNameErr("Service name is required.");
      invalid = true;
    } else {
      setNameErr("");
    }
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      setPriceErr("Enter a price greater than ₹0.");
      invalid = true;
    } else {
      setPriceErr("");
    }
    if (invalid) return;

    setBusy(true);
    try {
      const payload = {
        name: trimmedName,
        category,
        price: numericPrice,
        etaMinutes: Number(etaMinutes) || 45,
        description: description.trim() || `${trimmedName} service`,
        image: image.trim() || undefined,
        imagePublicId: imagePublicId.trim() || undefined,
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

  const handleSoftDeleteService = async (srv: ServiceItem) => {
    setBusy(true);
    try {
      await adminApi.softDeleteService(srv._id);
      onNotify(`Archived service ${srv.name}.`);
      setConfirmDelete(null);
      setDrawerOpen(false);
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to archive service",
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
        description={`${services.filter((s) => s.isActive).length} active of ${services.length} total services with inline price and visibility control.`}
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
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder="Search service name, description..."
            ariaLabel="Search services"
          />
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
        <AdminEmptyCard
          title="No matching services"
          description="Try clearing your search or category filter, or add a new service."
          ctaLabel="Add service"
          onCta={openNewDrawer}
        />
      ) : viewMode === "grid" ? (
        <div className="adm-catalog-grid">
          {filtered.map((srv) => {
            const imgSrc = srv.image || getCategoryPreset(srv.category).image;
            return (
              <article className="adm-catalog-card" key={srv._id}>
                <div className="adm-cat-media">
                  <LazyImage
                    src={imgSrc}
                    alt={srv.name}
                    width={400}
                    height={300}
                  />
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
                  <span className="tnum adm-cat-kicker">{srv.category}</span>
                  <h4>{srv.name}</h4>
                  <p>{srv.description}</p>
                  <div className="adm-cat-price-row">
                    {editingPriceId === srv._id ? (
                      <div className="adm-inline-edit">
                        <input
                          type="number"
                          inputMode="numeric"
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
                    <button
                      type="button"
                      className="adm-danger-ghost-btn"
                      onClick={() => setConfirmDelete(srv)}
                    >
                      Archive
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
                        aria-label={`Toggle ${srv.name}`}
                        className={`adm-switch ${srv.isActive ? "is-on" : ""}`}
                        onClick={() => handleToggle(srv)}
                      >
                        <span />
                      </button>
                    </td>
                    <td className="adm-row-btns">
                      <button
                        type="button"
                        className="adm-secondary-btn"
                        onClick={() => openEditDrawer(srv)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="adm-danger-ghost-btn"
                        onClick={() => setConfirmDelete(srv)}
                      >
                        Archive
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
        dirty={isDirty}
        onClose={() => setDrawerOpen(false)}
        title={editingService ? "Edit service" : "Add service"}
        subtitle={
          editingService
            ? `Updating ${editingService.name}`
            : "Create a new appliance repair or maintenance service"
        }
        footer={
          <>
            {editingService && (
              <button
                type="button"
                className="adm-danger-ghost-btn"
                disabled={busy || imageUploading}
                onClick={() => setConfirmDelete(editingService)}
              >
                Archive
              </button>
            )}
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
              disabled={busy || imageUploading}
            >
              {busy ? (
                <>
                  <GearLoader size="sm" />
                  <span>Saving...</span>
                </>
              ) : editingService ? (
                "Save changes"
              ) : (
                "Create service"
              )}
            </button>
          </>
        }
      >
        <form id="adm-service-form" className="adm-form-stack" noValidate onSubmit={handleSaveService}>
          <TextInput
            label="Service name"
            required
            value={name}
            error={nameErr}
            onChange={(e) => {
              setName(e.target.value);
              if (nameErr) setNameErr("");
            }}
            placeholder="e.g. Split AC Foam-Jet Servicing"
          />

          <div className="adm-form-grid-2">
            <SelectInput
              label="Category"
              required
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {CATEGORY_PRESETS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectInput>
            <NumberInput
              label="Price (INR)"
              required
              currencyPrefix="₹"
              min={1}
              value={price}
              error={priceErr}
              placeholder="499"
              onChange={(e) => {
                setPrice(e.target.value);
                if (priceErr) setPriceErr("");
              }}
            />
          </div>

          <NumberInput
            label="Estimated duration (minutes)"
            min={10}
            value={etaMinutes}
            onChange={(e) => setEtaMinutes(e.target.value)}
            helperText="Displayed to customers when choosing time slots."
          />

          <TextareaInput
            label="Description"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Clear scope of work included in visit..."
          />

          <ImageUploader
            kind="services"
            label="Service cover photo"
            value={image}
            publicId={imagePublicId}
            onChange={(nextUrl, nextPid) => {
              setImage(nextUrl);
              if (nextPid !== undefined) setImagePublicId(nextPid);
            }}
            onUploadingChange={setImageUploading}
            onNotify={onNotify}
          />
        </form>
      </Drawer>

      {confirmDelete && (
        <ConfirmDialog
          open={true}
          title={`Archive ${confirmDelete.name}?`}
          message="This hides the service from the booking catalog while preserving existing customer orders."
          confirmLabel="Archive service"
          danger
          busy={busy}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => handleSoftDeleteService(confirmDelete)}
        />
      )}
    </div>
  );
}

// ==================== PRODUCTS SCREEN ====================
interface ProductsScreenProps {
  products: ProductItem[];
  params: AdminNavParams;
  actionSeq?: number;
  onConsumeAction?: () => void;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function ProductsScreen({
  products,
  params,
  actionSeq = 0,
  onConsumeAction,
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
  const [imageUploading, setImageUploading] = useState(false);

  const [name, setName] = useState("");
  const [category, setCategory] = useState("Spare parts");
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("10");
  const [description, setDescription] = useState("");
  const [image, setImage] = useState("");
  const [imagePublicId, setImagePublicId] = useState("");
  const [isFeatured, setIsFeatured] = useState(false);
  const [nameErr, setNameErr] = useState("");
  const [priceErr, setPriceErr] = useState("");
  const [initialSnapshot, setInitialSnapshot] = useState("");

  const currentSnapshot = JSON.stringify({
    name,
    category,
    price,
    stock,
    description,
    image,
    imagePublicId,
    isFeatured,
  });
  const isDirty = drawerOpen && currentSnapshot !== initialSnapshot;

  useEffect(() => {
    if (params.status) setStockFilter(params.status);
  }, [params.status]);

  useEffect(() => {
    if (params.action === "new") {
      openNewDrawer();
      onConsumeAction?.();
    }
  }, [params.action, actionSeq, onConsumeAction]);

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
    setImagePublicId("");
    setIsFeatured(false);
    setNameErr("");
    setPriceErr("");
    setInitialSnapshot(
      JSON.stringify({
        name: "",
        category: "Spare parts",
        price: "",
        stock: "10",
        description: "",
        image: "",
        imagePublicId: "",
        isFeatured: false,
      })
    );
    setDrawerOpen(true);
  }

  function openEditDrawer(prod: ProductItem) {
    const pCat = prod.category || "Spare parts";
    const pPrice = String(prod.price);
    const pStock = String(prod.stock ?? 0);
    const pDesc = prod.description || "";
    const pImg = prod.images?.[0] || "";
    const pPid = prod.imagePublicId || "";
    const pFeat = Boolean(prod.isFeatured);
    setEditingProduct(prod);
    setName(prod.name);
    setCategory(pCat);
    setPrice(pPrice);
    setStock(pStock);
    setDescription(pDesc);
    setImage(pImg);
    setImagePublicId(pPid);
    setIsFeatured(pFeat);
    setNameErr("");
    setPriceErr("");
    setInitialSnapshot(
      JSON.stringify({
        name: prod.name,
        category: pCat,
        price: pPrice,
        stock: pStock,
        description: pDesc,
        image: pImg,
        imagePublicId: pPid,
        isFeatured: pFeat,
      })
    );
    setDrawerOpen(true);
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (imageUploading) return;
    const trimmed = name.trim();
    const numericPrice = Number(price);
    const numericStock = Number(stock);
    let invalid = false;
    if (!trimmed) {
      setNameErr("Product name is required.");
      invalid = true;
    } else {
      setNameErr("");
    }
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      setPriceErr("Enter a price greater than ₹0.");
      invalid = true;
    } else {
      setPriceErr("");
    }
    if (invalid) return;

    setBusy(true);
    try {
      const payload = {
        name: trimmed,
        category: category.trim() || "Spare parts",
        price: numericPrice,
        stock: Math.max(0, Number.isFinite(numericStock) ? numericStock : 0),
        description: description.trim(),
        images: image.trim() ? [image.trim()] : [],
        imagePublicId: imagePublicId.trim() || undefined,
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
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder="Search SKU, part name, category..."
            ariaLabel="Search products"
          />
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
        <AdminEmptyCard
          title="No products listed yet"
          description="Add spare parts or maintenance kits to track stock levels."
          ctaLabel="Add first product"
          onCta={openNewDrawer}
        />
      ) : viewMode === "grid" ? (
        <div className="adm-catalog-grid">
          {filtered.map((prod) => {
            const isLow = (prod.stock ?? 0) <= 5;
            const imgSrc = prod.images?.[0] || "/assets/services/ac.png";
            return (
              <article className="adm-catalog-card" key={prod._id}>
                <div className="adm-cat-media">
                  <LazyImage
                    src={imgSrc}
                    alt={prod.name}
                    width={400}
                    height={300}
                  />
                  <span className={`adm-vis-badge ${isLow ? "is-warn" : "is-on"}`}>
                    {isLow ? `Low stock (${prod.stock})` : `${prod.stock} in stock`}
                  </span>
                </div>
                <div className="adm-cat-body">
                  <span className="tnum adm-cat-kicker">{prod.category}</span>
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
        dirty={isDirty}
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
              disabled={busy || imageUploading}
            >
              {busy ? (
                <>
                  <GearLoader size="sm" />
                  <span>Saving...</span>
                </>
              ) : editingProduct ? (
                "Save product"
              ) : (
                "Create product"
              )}
            </button>
          </>
        }
      >
        <form id="adm-product-form" className="adm-form-stack" noValidate onSubmit={handleSave}>
          <TextInput
            label="Product name"
            required
            value={name}
            error={nameErr}
            onChange={(e) => {
              setName(e.target.value);
              if (nameErr) setNameErr("");
            }}
            placeholder="e.g. Heavy Duty AC Capacitor 35uF"
          />

          <div className="adm-form-grid-2">
            <TextInput
              label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Spare parts"
            />
            <NumberInput
              label="Price (INR)"
              required
              currencyPrefix="₹"
              min={1}
              value={price}
              error={priceErr}
              placeholder="350"
              onChange={(e) => {
                setPrice(e.target.value);
                if (priceErr) setPriceErr("");
              }}
            />
          </div>

          <NumberInput
            label="Stock units"
            required
            min={0}
            value={stock}
            onChange={(e) => setStock(e.target.value)}
            helperText="Low-stock alert appears at 5 units or below."
          />

          <TextareaInput
            label="Description"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Part specification, compatibility, warranty..."
          />

          <ImageUploader
            kind="products"
            label="Product image"
            value={image}
            publicId={imagePublicId}
            onChange={(nextUrl, nextPid) => {
              setImage(nextUrl);
              if (nextPid !== undefined) setImagePublicId(nextPid);
            }}
            onUploadingChange={setImageUploading}
            onNotify={onNotify}
          />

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
