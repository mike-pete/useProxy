import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { configureProxy } from "@mike.pete/useproxy";
import { App } from "./app";
import "./index.css";
import { DEFAULT_PORT } from "./ui";

// The hosted demo is a production build, where the connector is off unless the app opts in.
// It looks for a server on the default port, so the URL needs no ?useProxy=.
configureProxy({ enabled: true, port: DEFAULT_PORT });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
