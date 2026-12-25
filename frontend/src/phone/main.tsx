import React from "react";
import ReactDOM from "react-dom/client";
import "../index.css";
import { Outbox } from "./outbox";
import { PhoneApp } from "./PhoneApp";

// Only the built page is kept on the phone; in development the files change under the same names.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/add-sw.js", { scope: "/add" }).catch(() => {}); // without it the page still works while connected
}
void navigator.storage?.persist?.();

ReactDOM.createRoot(document.getElementById("add-root")!).render(
  <React.StrictMode>
    <PhoneApp outbox={new Outbox()} />
  </React.StrictMode>,
);
