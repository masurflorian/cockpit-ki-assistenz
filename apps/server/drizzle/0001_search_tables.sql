-- Suchindizes für das Wissen. rowid = knowledge_chunks.id.
-- Virtuelle Tabellen kennen keine Fremdschlüssel: Pflege ausschließlich über den Wissens-Service.
CREATE VIRTUAL TABLE `knowledge_fts` USING fts5(text, tokenize = 'unicode61 remove_diacritics 2');
--> statement-breakpoint
-- 1024 Dimensionen = bge-m3. Anderes Modell mit anderer Dimension braucht eine neue Migration + Neuindexierung.
CREATE VIRTUAL TABLE `knowledge_vec` USING vec0(embedding float[1024] distance_metric=cosine);
