import { createRoot } from "react-dom/client";
import App from "./App.tsx";
// Brand fonts, bundled rather than pulled from Google Fonts at runtime.
import "@fontsource/bebas-neue/400.css";
import "@fontsource/fredoka/500.css";
import "@fontsource/fredoka/600.css";
import "@fontsource/nunito/400.css";
import "@fontsource/nunito/600.css";
import "@fontsource/nunito/700.css";
import "@fontsource/nunito/800.css";
import "./index.css";

createRoot(document.getElementById("root")!).render(<App />);

// Offline: keep the app on the phone so a trip still opens with no signal.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("/offline-sw.js").catch(() => {}); });
}
