import { useEffect, useState } from "react";
import { api, useApi } from "../../api";
import { useToast } from "../../context";
import { CATEGORY_LABEL } from "../../docAreas";

/** Ich › Dokumente: dein Name für Dokumentnamen und welche Kategorien privat sind */
export function DokumenteEinstellungen() {
  const toast = useToast();
  const loaded = useApi(api.benennung);
  const [own, setOwn] = useState("");
  const [priv, setPriv] = useState<string[]>([]);
  useEffect(() => {
    if (loaded.data) {
      setOwn(loaded.data.ownName);
      setPriv(loaded.data.privateCategories);
    }
  }, [loaded.data]);
  const d = loaded.data;
  if (!d) return null;
  const save = async (ownName: string, privateCategories: string[]) => {
    try {
      await api.benennungSpeichern(
        Object.fromEntries(d.types.map((t) => [t.art, t.rule])),
        privateCategories,
        d.senderAliases,
        ownName,
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : "Nicht gespeichert");
    }
  };
  const cats = [...new Set(d.types.map((t) => t.category))];
  return (
    <div className="form">
      <label className="flabel">
        <span className="meta">Mein Name (Vorname Nachname)</span>
        <input
          className="inp"
          value={own}
          maxLength={80}
          onChange={(e) => setOwn(e.target.value)}
          onBlur={() => void save(own, priv)}
        />
      </label>
      <p className="cap">Privat (Frieda liest nie)</p>
      <div className="card glass" style={{ padding: "4px 16px" }}>
        {cats.map((c) => (
          <label key={c} className="kv">
            <span>{CATEGORY_LABEL[c] ?? c}</span>
            <input
              type="checkbox"
              checked={priv.includes(c)}
              style={{ width: 22, height: 22, accentColor: "var(--accent)" }}
              onChange={(e) => {
                const next = e.target.checked ? [...priv, c] : priv.filter((x) => x !== c);
                setPriv(next);
                void save(own, next);
              }}
            />
          </label>
        ))}
      </div>
      <p className="meta" style={{ margin: 0 }}>
        Wie Namen aus Datum, Art, Absender und Person entstehen, passt du beim Umbenennen eines
        Dokuments an.
      </p>
    </div>
  );
}
