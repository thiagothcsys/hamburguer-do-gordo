import React from "react";
import { createRoot } from "react-dom/client";
import Home from "./pages/Home";
import Admin from "./pages/Admin";
import Motoboy from "./pages/Motoboy";
import "./styles.css";

const path = location.pathname.replace(/\/+$/, "") || "/";
const Page = path === "/admin" ? Admin : path === "/motoboy" ? Motoboy : Home;

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Page />
  </React.StrictMode>
);
