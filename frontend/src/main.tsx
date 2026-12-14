import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import "./index.css";
import "./styles/ui.css";
import "./components/loading/loading.css";
import "./styles/customer.css";
import App from "./App";
import { initFrontendSentry } from "./utils/sentry";

initFrontendSentry();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
