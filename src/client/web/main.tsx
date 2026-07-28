import { createRoot } from "react-dom/client";

import { App } from "./App";
import { LocaleProvider } from "./LocaleProvider";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("BlockLingo WebUI root element is missing");
}

createRoot(rootElement).render(
  <LocaleProvider>
    <App />
  </LocaleProvider>,
);
