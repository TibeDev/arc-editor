import { createRoot } from "react-dom/client";
import RemoteApp from "./RemoteApp/RemoteApp";
import "../styles/fonts.css";
import "../styles/tokens.css";
import "../styles/tailwind.css";
import "../styles/motion.css";
import "./RemoteApp/RemoteApp.css";
import "../styles/pluginExtensions.css";

void document.fonts.load('400 13px Allo');
const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Missing #root element.");
createRoot(rootElement).render(<RemoteApp />);
