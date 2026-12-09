import { Component, type ReactNode } from "react";

/**
 * Fängt Fehler eines einzelnen Elements im Chat-Verlauf ab (z. B. eine Karte mit Daten aus einer älteren
 * Fassung). Ohne das würde ein kaputtes Element den ganzen Chat und die App leeren.
 */
export class PartBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("Chat-Element konnte nicht angezeigt werden", error);
  }

  render() {
    if (this.state.failed)
      return <div className="stat">Dieses Element lässt sich nicht mehr anzeigen.</div>;
    return this.props.children;
  }
}
