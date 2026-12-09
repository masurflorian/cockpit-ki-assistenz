import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";
import type { Config } from "../config.js";

/**
 * Chat-Modell über OpenRouter. Datenschutz fest in den Modell-Einstellungen:
 * nur Anbieter ohne Datenspeicherung (ZDR) und ohne Training, und nur aus der erlaubten Liste.
 */
export function createChatModel(
  config: Pick<Config, "openrouterApiKey" | "openrouterModel" | "openrouterProviders">,
  /** Anderes Modell bei sonst gleichen Datenschutz-Einstellungen (z. B. für den Recherche-Agenten) */
  modelOverride?: string,
): LanguageModel | null {
  const modelName = modelOverride ?? config.openrouterModel;
  if (!config.openrouterApiKey || !modelName) return null;
  // Leere Liste würde bei OpenRouter „alle Anbieter“ bedeuten → dann lieber gar kein Modell.
  if (config.openrouterProviders.length === 0) return null;
  const openrouter = createOpenRouter({ apiKey: config.openrouterApiKey, compatibility: "strict" });
  return openrouter(modelName, {
    // Kosten pro Antwort mitliefern lassen (für die Verbrauchsanzeige)
    usage: { include: true },
    // require_parameters: nur Anbieter, die Tool-Aufrufe wirklich unterstützen
    provider: {
      zdr: true,
      data_collection: "deny",
      require_parameters: true,
      only: config.openrouterProviders,
    },
  });
}

/**
 * Modell zum Benennen von Dokumenten (günstiges Mistral-Modell über OpenRouter). Nur der geschwärzte
 * Dokumentanfang geht hinaus. Datenschutz wie beim Chat (ZDR, keine Speicherung), aber nur bei den
 * hier genannten Anbietern (Standard: Mistral selbst).
 */
export function createNamingModel(
  config: Pick<Config, "openrouterApiKey" | "namingModel" | "namingProviders">,
): LanguageModel | null {
  if (!config.openrouterApiKey || !config.namingModel || config.namingProviders.length === 0) {
    return null;
  }
  const openrouter = createOpenRouter({ apiKey: config.openrouterApiKey, compatibility: "strict" });
  return openrouter(config.namingModel, {
    usage: { include: true },
    provider: {
      zdr: true,
      data_collection: "deny",
      require_parameters: true,
      only: config.namingProviders,
    },
  });
}
