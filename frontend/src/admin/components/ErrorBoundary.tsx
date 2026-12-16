import React from "react";
import { BrandLogo } from "../../components/BrandLogo";
import { Icon } from "../../components/Icons";
import { AdminApiError } from "../services/adminApiClient";
import { copyTextToClipboard } from "../utils/format";

interface ErrorBoundaryProps {
  scope?: string;
  onReset?: () => void;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorId: string;
  message: string;
}

export class SectionErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorId: "", message: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const id = `ERR-${Date.now().toString(36).toUpperCase()}`;
    return {
      hasError: true,
      errorId: id,
      message: error?.message || "Unexpected rendering issue.",
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    if (import.meta.env.DEV) {
      console.error(`[Admin ErrorBoundary: ${this.props.scope || "section"}]`, error, info);
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <section className="adm-state-box is-error" role="alert">
          <BrandLogo variant="horizontal" tone="dark" size="sm" className="portal-error-brand" />
          <div className="adm-state-icon">
            <Icon name="shield" size={22} />
          </div>
          <h3>{this.props.scope || "Section"} couldn&apos;t load</h3>
          <p>{this.state.message}</p>
          <div className="adm-state-actions">
            <button
              type="button"
              className="adm-secondary-btn"
              onClick={() => copyTextToClipboard(this.state.errorId)}
            >
              Copy ID ({this.state.errorId})
            </button>
            <button
              type="button"
              className="adm-primary-btn"
              onClick={() => {
                this.setState({ hasError: false, errorId: "", message: "" });
                this.props.onReset?.();
              }}
            >
              Reload section
            </button>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}

export function AdminErrorCard({
  error,
  onRetry,
  title = "Unable to load data",
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
}) {
  const apiErr = error instanceof AdminApiError ? error : null;
  const errCode = apiErr?.code || "ERR";
  const reqId = apiErr?.requestId || errCode;

  return (
    <section className="adm-state-box is-error" role="alert">
      <BrandLogo variant="horizontal" tone="dark" size="sm" className="portal-error-brand" />
      <div className="adm-state-icon">
        <Icon name="shield" size={22} />
      </div>
      <h3>{title}</h3>
      <p>
        {apiErr?.message ||
          (error instanceof Error ? error.message : "Unexpected error occurred.")}
      </p>
      <div className="adm-state-actions">
        <button
          type="button"
          className="adm-secondary-btn"
          onClick={() => copyTextToClipboard(reqId)}
        >
          Copy error ID ({reqId.slice(0, 12)})
        </button>
        {onRetry && (
          <button type="button" className="adm-primary-btn" onClick={onRetry}>
            Retry
          </button>
        )}
      </div>
    </section>
  );
}

export function AdminEmptyCard({
  title,
  description,
  ctaLabel,
  onCta,
}: {
  title: string;
  description: string;
  ctaLabel?: string;
  onCta?: () => void;
}) {
  return (
    <section className="adm-state-box">
      <div className="adm-state-icon">
        <Icon name="tools" size={22} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {ctaLabel && onCta && (
        <button type="button" className="adm-primary-btn" onClick={onCta}>
          {ctaLabel}
        </button>
      )}
    </section>
  );
}
