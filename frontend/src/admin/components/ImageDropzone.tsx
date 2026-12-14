import { useRef, useState } from "react";
import { Icon } from "../../components/Icons";
import { resolveMediaUrl, uploadServiceImage } from "../../shared/services/api";

interface ImageDropzoneProps {
  value: string;
  onChange: (url: string) => void;
  onNotify: (msg: string, isError?: boolean) => void;
  label?: string;
}

export function ImageDropzone({
  value,
  onChange,
  onNotify,
  label = "Media image",
}: ImageDropzoneProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);

  const handleFile = async (file?: File | null) => {
    if (!file) return;
    setUploading(true);
    try {
      const res = await uploadServiceImage(file);
      onChange(res.imageUrl);
      onNotify("Image uploaded successfully.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Image upload failed",
        true
      );
    } finally {
      setUploading(false);
    }
  };

  const resolvedPreview = value ? resolveMediaUrl(value) : "";

  return (
    <div className="adm-field">
      <span>{label}</span>
      <div
        className={`adm-dropzone ${dragging ? "is-drag" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files?.[0];
          void handleFile(f);
        }}
      >
        {resolvedPreview ? (
          <img src={resolvedPreview} alt="Upload preview" className="adm-dz-preview" />
        ) : (
          <div className="adm-dz-empty">
            <Icon name="grid" size={20} />
            <span>Drop an image here or browse</span>
          </div>
        )}
        <div className="adm-dz-actions">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="adm-sr-only"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
          <button
            type="button"
            className="adm-secondary-btn"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
          >
            {uploading ? "Uploading..." : "Upload file"}
          </button>
          {value && (
            <button
              type="button"
              className="adm-ghost-btn"
              onClick={() => onChange("")}
            >
              Clear
            </button>
          )}
        </div>
      </div>
      <input
        type="text"
        aria-label={`${label} URL`}
        placeholder="Or paste /assets/... or https://... image URL"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
