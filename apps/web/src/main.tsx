import { MotionConfig } from "motion/react";
import { NuqsAdapter } from "nuqs/adapters/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("Falta el elemento #root");

createRoot(root).render(
  <StrictMode>
    <NuqsAdapter>
      <MotionConfig reducedMotion="user">
        <App />
      </MotionConfig>
    </NuqsAdapter>
  </StrictMode>,
);
