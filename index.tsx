/// <reference types="vite/client" />
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/card-art.css";
import "./styles/card-colors.css";
import "./styles/card-motifs.css";
import "./styles/effects.css";
import "./styles/layouts/game-desktop.css";
import "./styles/responsive/phone.css";

const container = document.getElementById("root");
const root = createRoot(container!);
root.render(<App />);

// Offline play (games against the computer, and card art on the owner's devices)
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
