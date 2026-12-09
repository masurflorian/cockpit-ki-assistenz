import type { Document } from "@cockpit/shared";
import { useState } from "react";
import { api, bumpData, useApi } from "../../api";
import { useToast } from "../../context";
import { Line } from "../../icons";
import { BottomSheet } from "../../shell/BottomSheet";
import { nameParts } from "./docFiles";

const MISSING_LABEL = { art: "Art", sender: "Absender", date: "Datum", person: "Person" } as const;

export const joinName = (p: { date: string; art: string; sender: string; person: string }) => {
  const base = [p.date, p.art, p.sender]
    .map((x) => x.trim())
    .filter(Boolean)
    .join(" ");
  return p.person.trim() ? `${base || "Dokument"} – ${p.person.trim()}` : base || "Dokument";
};

/**
 * Name nach Schema mit einzeln änderbaren Bausteinen (Datum, Art, Absender, Person), aus dem Vorschlag oder
 * dem bisherigen Namen. Absender und Person lassen sich tauschen; auf Wunsch merkt sich die App die Änderung
 * für künftige Dokumente (Absender-Name, „Mein Name“). Der Name darf auch frei geschrieben werden.
 */
export function NameSheet({ doc, onClose }: { doc: Document; onClose: () => void }) {
  const toast = useToast();
  const s = doc.suggestion;
  const parsed = nameParts(doc.name);
  const cfg = useApi(api.benennung);
  const [date, setDate] = useState(s ? (s.date ?? "") : (parsed?.date ?? ""));
  const [art, setArt] = useState(s ? (s.art ?? "") : (parsed?.art ?? ""));
  const [sender, setSender] = useState(s ? (s.sender ?? "") : (parsed?.sender ?? ""));
  const [person, setPerson] = useState(s ? (s.person ?? "") : (parsed?.person ?? ""));
  const [free, setFree] = useState<string | null>(s || parsed ? null : doc.name);
  // Was das Modell für Absender und Person lieferte (beim Tauschen wandert es mit): die Basis fürs Merken
  const [senderOrigin, setSenderOrigin] = useState(s ? (s.sender ?? s.raw?.absender ?? "") : "");
  const [personOrigin, setPersonOrigin] = useState(s ? (s.person ?? s.raw?.person ?? "") : "");
  const [swapped, setSwapped] = useState(false);
  const [rememberSender, setRememberSender] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [busy, setBusy] = useState(false);

  const name = free ?? joinName({ date, art, sender, person });
  const edit = (fn: (v: string) => void) => (v: string) => {
    fn(v);
    setFree(null);
  };
  const types = cfg.data?.types ?? [];
  const category = types.find((t) => t.art === art)?.category ?? s?.category ?? doc.category;
  const recognized = senderOrigin.trim();
  const senderChanged = !!sender.trim() && !!recognized && sender.trim() !== recognized;
  const personChanged = !!person.trim() && person.trim() !== personOrigin.trim();
  const offerOwnName = !!s && !!person.trim() && (swapped || personChanged);
  const ownEmpty = !cfg.data?.ownName;

  const save = async () => {
    setBusy(true);
    try {
      await api.dokumentAendern(doc.id, {
        name: name.trim(),
        ...(free === null ? { category } : {}),
        ...(s ? { dismissSuggestion: true as const } : {}),
      });
      if (cfg.data && ((rememberSender && senderChanged) || (rememberMe && offerOwnName))) {
        const rules = Object.fromEntries(cfg.data.types.map((t) => [t.art, t.rule]));
        const aliases = { ...cfg.data.senderAliases };
        if (rememberSender && senderChanged) aliases[recognized] = sender.trim();
        await api.benennungSpeichern(
          rules,
          cfg.data.privateCategories,
          aliases,
          rememberMe && offerOwnName ? person.trim() : cfg.data.ownName,
        );
      }
      bumpData();
      toast("Name gespeichert");
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    } finally {
      setBusy(false);
    }
  };

  const check = (on: boolean, set: (v: boolean) => void, text: string) => (
    <button className="row" type="button" aria-pressed={on} onClick={() => set(!on)}>
      <span className={`chk${on ? " on" : ""}`} aria-hidden="true">
        {on ? <Line name="check" /> : null}
      </span>
      <span className="grow">{text}</span>
    </button>
  );

  return (
    <BottomSheet
      title={s ? "Namensvorschlag" : "Umbenennen"}
      onClose={onClose}
      foot={
        <button className="btn" type="button" disabled={busy || !name.trim()} onClick={save}>
          {s ? "Übernehmen" : "Speichern"}
        </button>
      }
    >
      <div className="form">
        <label className="flabel">
          <span className="meta">Name</span>
          <input
            className="inp"
            value={name}
            maxLength={160}
            onChange={(e) => setFree(e.target.value)}
          />
        </label>
        {s?.missing && s.missing.length > 0 ? (
          <p className="meta" style={{ margin: 0 }}>
            Nicht sicher im Dokument gefunden, deshalb nicht im Namen:{" "}
            {s.missing.map((m) => MISSING_LABEL[m]).join(", ")}.
          </p>
        ) : null}
        <div className="namegrid">
          <label className="flabel">
            <span className="meta">Datum</span>
            <input
              className="inp"
              value={date}
              placeholder="JJJJ-MM-TT"
              onChange={(e) => edit(setDate)(e.target.value)}
            />
          </label>
          <label className="flabel">
            <span className="meta">Art</span>
            <select className="sel2" value={art} onChange={(e) => edit(setArt)(e.target.value)}>
              <option value="">–</option>
              {art && !types.some((t) => t.art === art) ? <option value={art}>{art}</option> : null}
              {types.map((t) => (
                <option key={t.art} value={t.art}>
                  {t.art}
                </option>
              ))}
            </select>
          </label>
          <label className="flabel">
            <span className="meta">Absender</span>
            <input
              className="inp"
              value={sender}
              onChange={(e) => edit(setSender)(e.target.value)}
            />
          </label>
          <label className="flabel">
            <span className="meta">Person</span>
            <input
              className="inp"
              value={person}
              onChange={(e) => edit(setPerson)(e.target.value)}
            />
          </label>
        </div>
        <button
          type="button"
          className="btn btn2"
          onClick={() => {
            setSender(person);
            setPerson(sender);
            setSenderOrigin(personOrigin);
            setPersonOrigin(senderOrigin);
            setSwapped((x) => !x);
            setFree(null);
          }}
        >
          Absender und Person tauschen
        </button>
        {s?.raw ? (
          <p className="meta" style={{ margin: 0 }}>
            Modell lieferte: Art {s.raw.art || "–"} · Absender {s.raw.absender || "–"} · Datum{" "}
            {s.raw.datum || "–"} · Person {s.raw.person || "–"}
          </p>
        ) : null}
        {senderChanged
          ? check(
              rememberSender,
              setRememberSender,
              `Künftig immer: „${recognized}“ heißt „${sender.trim()}“`,
            )
          : null}
        {offerOwnName && ownEmpty
          ? check(
              rememberMe,
              setRememberMe,
              `„${person.trim()}“ ist mein Name (Absender und Person werden künftig richtig sortiert)`,
            )
          : null}
      </div>
    </BottomSheet>
  );
}
