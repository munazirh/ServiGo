import { Component, type ErrorInfo, type ReactNode } from "react";
import { captureFrontendException } from "../../utils/sentry";

interface Props {
  portalName: string;
  onReset?: () => void;
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class PortalErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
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
    this.setState({ hasError: false, message: "" });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <section className="portal-error-card" role="alert">
        <div className="portal-error-icon" aria-hidden="true">!</div>
        <h2>Unable to load {this.props.portalName}</h2>
        <p>{this.state.message}</p>
        <div className="portal-error-actions">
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
