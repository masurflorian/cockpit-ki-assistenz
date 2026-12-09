import { useLocation } from "wouter";
import { Einkauf } from "./Einkauf";
import { Rezepte } from "./Rezepte";
import { Woche } from "./Woche";

/** Inhalt des Reiters unter /essen/:reiter (die Reiter selbst zeichnet die Themenseite) */
export function EssenTab() {
  const [path] = useLocation();
  const tab = path.split("/")[2] ?? "einkauf";
  if (tab === "woche") return <Woche />;
  if (tab === "rezepte") return <Rezepte />;
  return <Einkauf />;
}
