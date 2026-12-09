/** Lokale Embeddings über Ollama. Liefert null, wenn Ollama nicht erreichbar ist (Suche fällt dann auf FTS zurück). */

export interface Embedder {
  readonly model: string;
  embed(texts: string[]): Promise<Float32Array[] | null>;
}

export const EMBEDDING_DIMENSIONS = 1024;

export function ollamaEmbedder(baseUrl: string, model: string, timeoutMs = 15_000): Embedder {
  return {
    model,
    async embed(texts) {
      if (texts.length === 0) return [];
      try {
        const res = await fetch(`${baseUrl}/api/embed`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ model, input: texts, truncate: true }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) return null;
        const json = (await res.json()) as { embeddings?: number[][] };
        const vectors = json.embeddings;
        if (!vectors || vectors.length !== texts.length) return null;
        if (vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS)) return null;
        return vectors.map((v) => new Float32Array(v));
      } catch {
        return null;
      }
    },
  };
}

/** Für Tests und für Betrieb ohne Ollama. */
export const noEmbedder: Embedder = {
  model: "keins",
  async embed() {
    return null;
  },
};
