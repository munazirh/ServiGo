import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../components/Icons";
import { LazyImage } from "../../components/loading";
import { resolveMediaUrl } from "../../services/api";
import {
  AdminApiError,
  uploadAdminImageWithProgress,
} from "../services/adminApiClient";
import { TextInput } from "./FormControls";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_DIMENSION = 1600;
const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif",
]);

interface CropState {
  file: File;
  bitmap: ImageBitmap;
  zoom: number;
  offsetX: number;
  offsetY: number;
}

interface ImageUploaderProps {
  value: string;
  publicId?: string;
  kind?: "services" | "products" | "avatars";
  label?: string;
  onChange: (url: string, publicId?: string) => void;
  onUploadingChange?: (uploading: boolean) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

async function decodeOrientedBitmap(file: File): Promise<ImageBitmap> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      return await createImageBitmap(file);
    }
  }
  throw new Error("Browser image decoder is unavailable.");
}

async function compressBitmapToFile({
  bitmap,
  fileName,
  crop,
}: {
  bitmap: ImageBitmap;
  fileName: string;
  crop?: { zoom: number; offsetX: number; offsetY: number } | null;
}): Promise<File> {
  const srcW = bitmap.width;
  const srcH = bitmap.height;

  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  let targetW = srcW;
  let targetH = srcH;

  if (crop) {
    // 4:3 crop window based on zoom and normalized offsets (-1..1)
    const targetRatio = 4 / 3;
    const srcRatio = srcW / srcH;
    if (srcRatio > targetRatio) {
      sh = srcH / crop.zoom;
      sw = sh * targetRatio;
    } else {
      sw = srcW / crop.zoom;
      sh = sw / targetRatio;
    }
    const maxShiftX = Math.max(0, (srcW - sw) / 2);
    const maxShiftY = Math.max(0, (srcH - sh) / 2);
    sx = Math.max(0, Math.min(srcW - sw, (srcW - sw) / 2 + crop.offsetX * maxShiftX));
    sy = Math.max(0, Math.min(srcH - sh, (srcH - sh) / 2 + crop.offsetY * maxShiftY));
    targetW = Math.min(MAX_DIMENSION, Math.round(sw));
    targetH = Math.round(targetW / targetRatio);
  } else {
    const scale = Math.min(1, MAX_DIMENSION / Math.max(srcW, srcH));
    targetW = Math.max(1, Math.round(srcW * scale));
    targetH = Math.max(1, Math.round(srcH * scale));
  }

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable.");
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, targetW, targetH);

  const exportBlob = (mime: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));

  let blob = await exportBlob("image/webp", 0.82);
  let ext = "webp";
  if (!blob || blob.type !== "image/webp") {
    blob = await exportBlob("image/jpeg", 0.84);
    ext = "jpg";
  }
  if (!blob) throw new Error("Could not compress selected image.");
  if (blob.size > MAX_UPLOAD_BYTES) {
    blob = await exportBlob(ext === "webp" ? "image/webp" : "image/jpeg", 0.68);
  }
  if (!blob || blob.size > MAX_UPLOAD_BYTES) {
    throw new Error("Compressed image still exceeds 5 MB limit.");
  }

  const baseName = fileName.replace(/\.[^.]+$/, "") || "upload";
  return new File([blob], `${baseName}.${ext}`, { type: blob.type });
}

export function ImageUploader({
  value,
  publicId = "",
  kind = "services",
  label = "Service image",
  onChange,
  onUploadingChange,
  onNotify,
}: ImageUploaderProps) {
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const cropCanvasRef = useRef<HTMLCanvasElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [localPreview, setLocalPreview] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [lastFile, setLastFile] = useState<File | null>(null);
  const [cropState, setCropState] = useState<CropState | null>(null);
  const [storageMode, setStorageMode] = useState<"cloudinary" | "local" | "">("");

  useEffect(() => {
    onUploadingChange?.(uploading);
  }, [uploading, onUploadingChange]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (localPreview) URL.revokeObjectURL(localPreview);
    };
  }, [localPreview]);

  // Draw live 4:3 crop preview on <canvas> without inline styles
  useEffect(() => {
    if (!cropState || !cropCanvasRef.current) return;
    const canvas = cropCanvasRef.current;
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { bitmap, zoom, offsetX, offsetY } = cropState;
    const targetRatio = 4 / 3;
    const srcRatio = bitmap.width / bitmap.height;
    let sw = bitmap.width;
    let sh = bitmap.height;
    if (srcRatio > targetRatio) {
      sh = bitmap.height / zoom;
      sw = sh * targetRatio;
    } else {
      sw = bitmap.width / zoom;
      sh = sw / targetRatio;
    }
    const maxShiftX = Math.max(0, (bitmap.width - sw) / 2);
    const maxShiftY = Math.max(0, (bitmap.height - sh) / 2);
    const sx = Math.max(
      0,
      Math.min(bitmap.width - sw, (bitmap.width - sw) / 2 + offsetX * maxShiftX)
    );
    const sy = Math.max(
      0,
      Math.min(bitmap.height - sh, (bitmap.height - sh) / 2 + offsetY * maxShiftY)
    );
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  }, [cropState]);

  const executeUpload = useCallback(
    async (fileToUpload: File) => {
      if (!navigator.onLine) {
        setErrorMsg("You are offline. Reconnect to upload this image.");
        return;
      }

      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;

      setErrorMsg("");
      setUploading(true);
      setProgress(5);

      const previewUrl = URL.createObjectURL(fileToUpload);
      setLocalPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return previewUrl;
      });

      try {
        const res = await uploadAdminImageWithProgress({
          file: fileToUpload,
          kind,
          signal: ac.signal,
          onProgress: (pct) => setProgress(pct),
        });
        setStorageMode(res.storage || "");
        onChange(res.secureUrl || res.url, res.publicId || "");
        onNotify(
          res.storage === "cloudinary"
            ? "Image uploaded to Cloudinary."
            : "Image uploaded to server storage."
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setErrorMsg("Upload cancelled.");
        } else if (err instanceof AdminApiError) {
          setErrorMsg(err.message);
          onNotify(err.message, true);
        } else {
          const msg = err instanceof Error ? err.message : "Upload failed.";
          setErrorMsg(msg);
          onNotify(msg, true);
        }
      } finally {
        setUploading(false);
        setProgress(0);
      }
    },
    [kind, onChange, onNotify]
  );

  const handleSelectedFile = useCallback(
    async (rawFile?: File | null, openCropFirst = false) => {
      if (!rawFile) return;
      setErrorMsg("");

      const mime = rawFile.type.toLowerCase();
      if (!ALLOWED_TYPES.has(mime) && !mime.startsWith("image/")) {
        setErrorMsg("Unsupported file type. Use JPEG, PNG, WebP, or AVIF.");
        return;
      }
      if (rawFile.size > 20 * 1024 * 1024) {
        setErrorMsg("Image is too large (max 20 MB source file).");
        return;
      }

      setLastFile(rawFile);

      try {
        const bitmap = await decodeOrientedBitmap(rawFile);
        if (openCropFirst) {
          setCropState({
            file: rawFile,
            bitmap,
            zoom: 1,
            offsetX: 0,
            offsetY: 0,
          });
          return;
        }
        const compressed = await compressBitmapToFile({
          bitmap,
          fileName: rawFile.name,
        });
        bitmap.close?.();
        setLastFile(compressed);
        await executeUpload(compressed);
      } catch (err) {
        // Fallback if createImageBitmap fails on unusual file in unit/mocked contexts
        if (rawFile.size <= MAX_UPLOAD_BYTES) {
          await executeUpload(rawFile);
        } else {
          setErrorMsg(
            err instanceof Error ? err.message : "Failed to prepare image."
          );
        }
      }
    },
    [executeUpload]
  );

  const openCropEditorForCurrentFile = async () => {
    if (!lastFile) return;
    try {
      const bitmap = await decodeOrientedBitmap(lastFile);
      setCropState({ file: lastFile, bitmap, zoom: 1, offsetX: 0, offsetY: 0 });
    } catch {
      setErrorMsg("Could not open cropper for this image.");
    }
  };

  const applyCropAndUpload = async () => {
    if (!cropState) return;
    try {
      const cropped = await compressBitmapToFile({
        bitmap: cropState.bitmap,
        fileName: cropState.file.name,
        crop: {
          zoom: cropState.zoom,
          offsetX: cropState.offsetX,
          offsetY: cropState.offsetY,
        },
      });
      cropState.bitmap.close?.();
      setCropState(null);
      setLastFile(cropped);
      await executeUpload(cropped);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Crop failed.");
    }
  };

  const resolvedRemote = value ? resolveMediaUrl(value) : "";
  const activePreview = localPreview || resolvedRemote;

  return (
    <div
      className="adm-uploader"
      onPaste={(e) => {
        const items = Array.from(e.clipboardData?.items || []);
        const imageItem = items.find((it) => it.type.startsWith("image/"));
        if (imageItem) {
          const pasted = imageItem.getAsFile();
          if (pasted) {
            e.preventDefault();
            void handleSelectedFile(pasted);
          }
        }
      }}
    >
      <label className="adm-ctrl-label" htmlFor={inputId}>
        {label}
      </label>

      {cropState ? (
        <div className="adm-uploader-crop-box">
          <div className="adm-uploader-crop-stage">
            <canvas
              ref={cropCanvasRef}
              aria-label="4 by 3 crop preview"
            />
          </div>
          <div className="adm-uploader-crop-controls">
            <label className="adm-ctrl-help">
              Zoom <b className="tnum">{cropState.zoom.toFixed(1)}x</b>
            </label>
            <input
              type="range"
              min={1}
              max={2.4}
              step={0.1}
              aria-label="Crop zoom"
              className="adm-uploader-range"
              value={cropState.zoom}
              onChange={(e) =>
                setCropState({ ...cropState, zoom: Number(e.target.value) })
              }
            />
          </div>
          <div className="adm-uploader-crop-controls">
            <label className="adm-ctrl-help">Pan X</label>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.05}
              aria-label="Crop horizontal offset"
              className="adm-uploader-range"
              value={cropState.offsetX}
              onChange={(e) =>
                setCropState({ ...cropState, offsetX: Number(e.target.value) })
              }
            />
            <label className="adm-ctrl-help">Pan Y</label>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.05}
              aria-label="Crop vertical offset"
              className="adm-uploader-range"
              value={cropState.offsetY}
              onChange={(e) =>
                setCropState({ ...cropState, offsetY: Number(e.target.value) })
              }
            />
          </div>
          <div className="adm-uploader-actions">
            <button
              type="button"
              className="adm-secondary-btn"
              onClick={() => {
                cropState.bitmap.close?.();
                setCropState(null);
              }}
            >
              Cancel crop
            </button>
            <button
              type="button"
              className="adm-primary-btn"
              onClick={() => void applyCropAndUpload()}
            >
              Apply crop &amp; upload
            </button>
          </div>
        </div>
      ) : (
        <div
          className={`adm-uploader-zone ${dragging ? "is-drag" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void handleSelectedFile(e.dataTransfer.files?.[0]);
          }}
        >
          {activePreview ? (
            <div className="adm-uploader-preview-box">
              {localPreview ? (
                <img src={localPreview} alt="Upload preview" />
              ) : (
                <LazyImage src={value} alt="Current media" width={400} height={300} />
              )}
            </div>
          ) : (
            <div className="adm-dz-empty">
              <Icon name="grid" size={22} />
              <span>Drop, paste, or upload an image (4:3, auto-compressed)</span>
            </div>
          )}

          {uploading && (
            <div className="adm-uploader-progress" role="status" aria-live="polite">
              <progress
                className="adm-uploader-meter"
                value={Math.min(100, Math.max(8, progress))}
                max={100}
              />
              <small className="tnum">Uploading... {progress}%</small>
            </div>
          )}

          <input
            ref={fileRef}
            id={inputId}
            type="file"
            accept="image/*"
            className="adm-sr-only"
            onChange={(e) => void handleSelectedFile(e.target.files?.[0])}
          />
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="adm-sr-only"
            onChange={(e) => void handleSelectedFile(e.target.files?.[0])}
          />

          <div className="adm-uploader-actions">
            {uploading ? (
              <button
                type="button"
                className="adm-danger-ghost-btn"
                onClick={() => abortRef.current?.abort()}
              >
                Cancel upload
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="adm-secondary-btn"
                  onClick={() => fileRef.current?.click()}
                >
                  {activePreview ? "Replace photo" : "Choose photo"}
                </button>
                <button
                  type="button"
                  className="adm-mini-btn adm-mobile-only"
                  onClick={() => cameraRef.current?.click()}
                >
                  Camera
                </button>
                {lastFile && (
                  <button
                    type="button"
                    className="adm-mini-btn"
                    onClick={() => void openCropEditorForCurrentFile()}
                  >
                    Crop 4:3
                  </button>
                )}
                {activePreview && (
                  <button
                    type="button"
                    className="adm-ghost-btn"
                    onClick={() => {
                      if (localPreview) URL.revokeObjectURL(localPreview);
                      setLocalPreview("");
                      setLastFile(null);
                      setStorageMode("");
                      onChange("", "");
                    }}
                  >
                    Remove
                  </button>
                )}
              </>
            )}
          </div>

          {(storageMode || publicId) && !uploading && (
            <span className="adm-uploader-badge">
              <Icon name="check" size={12} />
              <span>
                {storageMode === "cloudinary" || publicId
                  ? "Cloudinary CDN"
                  : "Local server upload"}
              </span>
            </span>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="adm-ctrl-error" role="alert">
          <Icon name="shield" size={14} />
          <span>{errorMsg}</span>
          {lastFile && !uploading && (
            <button
              type="button"
              className="adm-mini-btn"
              onClick={() => void executeUpload(lastFile)}
            >
              Retry
            </button>
          )}
        </div>
      )}

      <TextInput
        label="Or paste image URL"
        controlSize="compact"
        value={value}
        placeholder="https://res.cloudinary.com/... or /assets/..."
        onChange={(e) => {
          setLocalPreview("");
          onChange(e.target.value, publicId);
        }}
      />
    </div>
  );
}
