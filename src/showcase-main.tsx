import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import "./fonts";
import { CardShowcase } from "./components/cards/CardShowcase";

document.body.classList.add("te-showcase-body");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <CardShowcase />
  </React.StrictMode>,
);
