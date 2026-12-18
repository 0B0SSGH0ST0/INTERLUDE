import { createRoot } from "react-dom/client";
import { LightChatApp } from "./features/lightchat/LightChatApp";
import "./styles.css";
const root = document.getElementById("root");
if (root) createRoot(root).render(<LightChatApp />);
