import { createRoot } from "react-dom/client";
import RemoteApp from "./RemoteApp";
import "./RemoteApp.css";
import "../styles/pluginExtensions.css";

createRoot(document.getElementById("root")!).render(<RemoteApp />);
