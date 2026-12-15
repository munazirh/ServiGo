import { useCallback, useEffect, useId, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Icon } from "../../components/Icons";
import { GearLoader } from "../../components/loading";
import { BUSINESS_CONFIG, isServiceableLocation } from "../../config/business";
import {
  reverseGeocodeCoordinates,
  type ReverseGeocodedLocation,
} from "../../shared/services/api";

export type ReverseGeocodedAddress = ReverseGeocodedLocation;

export interface GpsPinResult {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  googleMapsLink: string;
  reverseAddress?: ReverseGeocodedAddress | null;
}

export const DEFAULT_SERVICE_COORDS = {
  latitude: 24.8255,
  longitude: 87.2135,
};

export function buildGoogleMapsLink(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

export function formatCoordPair(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export function reverseGeocodePin(
  lat: number,
  lng: number
): Promise<ReverseGeocodedAddress | null> {
  return reverseGeocodeCoordinates(lat, lng, BUSINESS_CONFIG.city, BUSINESS_CONFIG.state);
}

export function sampleHighAccuracyLocation(options?: {
  timeoutMs?: number;
  targetAccuracyMeters?: number;
}): Promise<{ latitude: number; longitude: number; accuracyMeters: number | null }> {
  const timeoutMs = options?.timeoutMs ?? 6000;
  const targetAccuracy = options?.targetAccuracyMeters ?? 25;

  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("GPS location is not supported on this browser."));
      return;
    }

    let settled = false;
    let watchId: number | null = null;
    let best: { latitude: number; longitude: number; accuracyMeters: number | null } | null =
      null;

    const cleanup = () => {
      if (watchId !== null && typeof navigator.geolocation.clearWatch === "function") {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
      window.clearTimeout(overallTimer);
      window.clearTimeout(sampleWindowTimer);
    };

    const finishWithBest = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (best) {
        resolve(best);
      } else {
        reject(new Error("Could not lock your GPS coordinates."));
      }
    };

    const overallTimer = window.setTimeout(() => {
      if (best) {
        finishWithBest();
      } else {
        settled = true;
        cleanup();
        reject(new Error("GPS signal timed out. Please drop your pin on the map."));
      }
    }, timeoutMs);

    // After getting a fix, wait briefly (up to 1.8s) for a sharper accuracy sample
    const sampleWindowTimer = window.setTimeout(() => {
      if (best) finishWithBest();
    }, 2400);

    const onPos = (pos: GeolocationPosition) => {
      if (settled) return;
      const lat = Number(pos.coords.latitude.toFixed(6));
      const lng = Number(pos.coords.longitude.toFixed(6));
      const acc = Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null;

      if (!best || (acc !== null && (best.accuracyMeters === null || acc < best.accuracyMeters))) {
        best = { latitude: lat, longitude: lng, accuracyMeters: acc };
      }
      if (acc !== null && acc <= targetAccuracy) {
        finishWithBest();
      }
    };

    const onErr = (err: GeolocationPositionError) => {
      if (settled) return;
      if (best) {
        finishWithBest();
        return;
      }
      settled = true;
      cleanup();
      const msg =
        err.code === err.PERMISSION_DENIED
          ? "Location permission denied. Allow location access or drop a pin on the map."
          : "Unable to detect GPS coordinates right now. Drop a pin on the map instead.";
      reject(new Error(msg));
    };

    if (typeof navigator.geolocation.watchPosition === "function") {
      watchId = navigator.geolocation.watchPosition(onPos, onErr, {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 0,
      });
    } else {
      navigator.geolocation.getCurrentPosition(onPos, onErr, {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 0,
      });
    }
  });
}

function createPinIcon() {
  return L.divIcon({
    className: "cust-map-pin-icon",
    html: `<span class="cust-map-pin-dot" aria-hidden="true"><span class="cust-map-pin-core"></span></span>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  });
}

interface LocationMapModalProps {
  open: boolean;
  initialLat?: number | null;
  initialLng?: number | null;
  initialAccuracy?: number | null;
  onClose: () => void;
  onConfirm: (result: GpsPinResult & { applyAddress: boolean }) => void;
}

export function LocationMapModal({
  open,
  initialLat,
  initialLng,
  initialAccuracy,
  onClose,
  onConfirm,
}: LocationMapModalProps) {
  const titleId = useId();
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  const startLat = typeof initialLat === "number" ? initialLat : DEFAULT_SERVICE_COORDS.latitude;
  const startLng = typeof initialLng === "number" ? initialLng : DEFAULT_SERVICE_COORDS.longitude;

  const [lat, setLat] = useState(startLat);
  const [lng, setLng] = useState(startLng);
  const [accuracy, setAccuracy] = useState<number | null>(initialAccuracy ?? null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [geoErr, setGeoErr] = useState("");
  const [reverseBusy, setReverseBusy] = useState(false);
  const [reverseAddr, setReverseAddr] = useState<ReverseGeocodedAddress | null>(null);
  const [applyAddress, setApplyAddress] = useState(true);

  const runReverseLookup = useCallback(async (nextLat: number, nextLng: number) => {
    setReverseBusy(true);
    const addr = await reverseGeocodePin(nextLat, nextLng);
    setReverseAddr(addr);
    setReverseBusy(false);
  }, []);

  const updatePin = useCallback(
    (nextLat: number, nextLng: number, nextAccuracy: number | null = null, pan = true) => {
      const roundedLat = Number(nextLat.toFixed(6));
      const roundedLng = Number(nextLng.toFixed(6));
      setLat(roundedLat);
      setLng(roundedLng);
      setAccuracy(nextAccuracy);
      if (markerRef.current) {
        markerRef.current.setLatLng([roundedLat, roundedLng]);
      }
      if (pan && mapInstanceRef.current) {
        mapInstanceRef.current.setView([roundedLat, roundedLng], Math.max(mapInstanceRef.current.getZoom(), 16));
      }
      void runReverseLookup(roundedLat, roundedLng);
    },
    [runReverseLookup]
  );

  // Sync coordinates when reopened
  useEffect(() => {
    if (!open) return;
    const initLat = typeof initialLat === "number" ? initialLat : DEFAULT_SERVICE_COORDS.latitude;
    const initLng = typeof initialLng === "number" ? initialLng : DEFAULT_SERVICE_COORDS.longitude;
    setLat(initLat);
    setLng(initLng);
    setAccuracy(initialAccuracy ?? null);
    setGeoErr("");
    void runReverseLookup(initLat, initLng);
  }, [open, initialLat, initialLng, initialAccuracy, runReverseLookup]);

  // Mount Leaflet map instance while modal is open
  useEffect(() => {
    if (!open || !mapElRef.current) return;

    const map = L.map(mapElRef.current, {
      center: [startLat, startLng],
      zoom: 16,
      zoomControl: true,
      attributionControl: true,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    const marker = L.marker([startLat, startLng], {
      draggable: true,
      icon: createPinIcon(),
    }).addTo(map);

    marker.on("dragend", () => {
      const pos = marker.getLatLng();
      updatePin(pos.lat, pos.lng, null, false);
    });

    map.on("click", (evt: L.LeafletMouseEvent) => {
      updatePin(evt.latlng.lat, evt.latlng.lng, null, false);
    });

    mapInstanceRef.current = map;
    markerRef.current = marker;

    const invalidateTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 140);

    return () => {
      window.clearTimeout(invalidateTimer);
      map.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
    };
    // Initialize map cleanly once per modal open; coordinates update via marker/map refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Escape closes map modal
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const handleRecenterGps = async () => {
    setGeoErr("");
    setGpsBusy(true);
    try {
      const res = await sampleHighAccuracyLocation({ timeoutMs: 7000, targetAccuracyMeters: 20 });
      updatePin(res.latitude, res.longitude, res.accuracyMeters, true);
    } catch (err) {
      setGeoErr(err instanceof Error ? err.message : "Could not detect GPS location.");
    } finally {
      setGpsBusy(false);
    }
  };

  if (!open) return null;

  const mapsLink = buildGoogleMapsLink(lat, lng);
  const pinServiceable = isServiceableLocation({
    latitude: lat,
    longitude: lng,
    city: reverseAddr?.city,
    pincode: reverseAddr?.pincode,
  });

  return (
    <div
      className="cust-modal-backdrop cust-map-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
    >
      <div className="cust-map-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="cust-wizard-head">
          <div>
            <small className="cust-step-eyebrow">PRECISE DOORSTEP PIN</small>
            <h3 id={titleId} className="cust-wizard-title">
              Pin Visit Location on Map
            </h3>
          </div>
          <button
            type="button"
            className="cust-icon-btn"
            aria-label="Close map picker"
            onClick={onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="cust-map-body">
          <div className="cust-map-toolbar">
            <button
              type="button"
              className="cust-btn cust-btn-soft"
              disabled={gpsBusy}
              onClick={() => void handleRecenterGps()}
            >
              {gpsBusy ? (
                <>
                  <GearLoader size="sm" inline /> Detecting GPS...
                </>
              ) : (
                <>
                  <Icon name="location" size={16} /> Re-center to my GPS
                </>
              )}
            </button>
            <span className="cust-coord-pill">
              {reverseBusy ? "Updating address..." : "Pin placed ✓"}
            </span>
          </div>

          {(geoErr || !pinServiceable.ok) && (
            <p className="cust-inline-error" role="alert">
              {geoErr || pinServiceable.reason}
            </p>
          )}

          <div className="cust-map-stage">
            <div ref={mapElRef} className="cust-map-canvas" aria-label="Interactive location map" />
            <p className="cust-map-hint">
              Tap anywhere on the map or drag the green pin to your exact gate/building.
            </p>
          </div>

          <div className="cust-map-address-box">
            <div className="cust-map-address-head">
              <b>Detected map address</b>
              <a
                href={mapsLink}
                target="_blank"
                rel="noopener noreferrer"
                className="cust-inline-link"
              >
                Preview in Google Maps
              </a>
            </div>
            <p className="cust-map-address-text">
              {reverseBusy
                ? "Looking up street & landmark from coordinates..."
                : reverseAddr?.displayName ||
                  "Exact coordinates pinned. Street details stay editable on the form."}
            </p>
            <label className="cust-save-addr-row">
              <input
                type="checkbox"
                checked={applyAddress}
                onChange={(e) => setApplyAddress(e.target.checked)}
              />
              <span>Update address fields from this pin</span>
            </label>
          </div>
        </div>

        <div className="cust-wizard-foot">
          <button type="button" className="cust-btn cust-btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="cust-btn cust-btn-primary"
            onClick={() =>
              onConfirm({
                latitude: lat,
                longitude: lng,
                accuracyMeters: accuracy,
                googleMapsLink: mapsLink,
                reverseAddress: reverseAddr,
                applyAddress,
              })
            }
          >
            Confirm Pin Location
          </button>
        </div>
      </div>
    </div>
  );
}
