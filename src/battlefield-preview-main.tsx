import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import "./fonts";
import { BattlefieldPreview } from "./components/battlefield/BattlefieldPreview";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BattlefieldPreview />
  </React.StrictMode>,
);
