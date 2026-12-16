import { Component, type ErrorInfo, type ReactNode } from "react";
import { BrandLogo } from "../../components/BrandLogo";
import { captureFrontendException } from "../../utils/sentry";

interface Props {
  portalName: string;
  onReset?: () => void;
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorId: string;
  message: string;
}

export class PortalErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, errorId: "", message: "" };

  static getDerivedStateFromError(error: Error): State {
    const id = `ERR-${Date.now().toString(36).toUpperCase()}`;
    return {
      hasError: true,
      errorId: id,
      message: error?.message || "Unexpected rendering error.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    captureFrontendException(error);
    if (import.meta.env.DEV) {
      console.error(`[PortalErrorBoundary:${this.props.portalName}]`, error, info.componentStack);
    }
  }

  handleReload = () => {
    this.setState({ hasError: false, errorId: "", message: "" });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <section className="portal-error-card" role="alert">
        <BrandLogo variant="horizontal" tone="dark" size="sm" className="portal-error-brand" />
        <div className="portal-error-icon" aria-hidden="true">!</div>
        <h2>Unable to load {this.props.portalName}</h2>
        <p>{this.state.message}</p>
        <div className="portal-error-actions">
          <button
            type="button"
            className="cust-btn cust-btn-secondary"
            onClick={() => void navigator.clipboard?.writeText(this.state.errorId)}
          >
            Copy ID ({this.state.errorId})
          </button>
          <button type="button" className="cust-btn cust-btn-primary" onClick={this.handleReload}>
            Reload portal
          </button>
          <button
            type="button"
            className="cust-btn cust-btn-ghost"
            onClick={() => window.location.reload()}
          >
            Refresh page
          </button>
        </div>
      </section>
    );
  }
}
