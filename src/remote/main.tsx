import { createRoot } from "react-dom/client";
import RemoteApp from "./RemoteApp";
import "../styles/fonts.css";
import "../styles/tokens.css";
import "./RemoteApp.css";
import "../styles/pluginExtensions.css";

void document.fonts.load('400 13px Allo');
createRoot(document.getElementById("root")!).render(<RemoteApp />);
