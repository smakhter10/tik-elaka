import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import "./fonts";
import { VfxDevPage } from "./components/vfx/VfxDevPage";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <VfxDevPage />
  </React.StrictMode>,
);