import { useEffect, useRef, useState } from "react";
import { useParams } from "wouter";
import {
  api,
  bumpData,
  type LetterFields,
  type LetterModel,
  type LetterPart,
  useApi,
} from "../../api";
import { useToast } from "../../context";
import { Line } from "../../icons";
import { useDesktop } from "../../shell/desktop";
import { TopBar } from "../../shell/Shell";
import { contractName } from "./contractText";

/** Vorschau erst laden, wenn eine Weile nicht getippt wurde */
export const PREVIEW_DELAY_MS = 300;

const today = () => new Date().toLocaleDateString("sv-SE");

function Part({ part }: { part: LetterPart }) {
  if (part.kind === "gap") return <span className="letter-gap">{part.label}</span>;
  if (part.kind === "em") return <u className="letter-em">{part.text}</u>;
  return <>{part.text}</>;
}

/** Der Brief wie gedruckt (Papierfarbe). Lücken sind schraffiert. */
export function LetterSheet({ model }: { model: LetterModel }) {
  return (
    <div className="letter-frame">
      <article className="letter-sheet" aria-label="Brief (Vorschau)">
        {model.blocks.map((b, i) => {
          const key = `${b.kind}-${i}`;
          if (b.kind === "space") return <div key={key} className="letter-space" />;
          // biome-ignore lint/suspicious/noArrayIndexKey: Teile eines Blocks haben eine feste Reihenfolge und keine eigene ID
          const parts = b.parts.map((p, j) => <Part key={`${key}-${j}`} part={p} />);
          if (b.kind === "paragraph")
            return (
              <p key={key} className="letter-p">
                {parts}
              </p>
            );
          return (
            <div key={key} className={`letter-line letter-${b.role}`}>
              {parts}
            </div>
          );
        })}
      </article>
    </div>
  );
}

/** Kündigungsschreiben: Brief ansehen, Angaben ergänzen, als PDF speichern. Verschickt wird nie. */
export function Kuendigung() {
  const { id = "" } = useParams<{ id: string }>();
  const desktop = useDesktop();
  const toast = useToast();
  const contract = useApi(() => api.vertrag(id), [id]);
  const saved = useApi(api.brief);
  const naming = useApi(api.benennung);
  const [fields, setFields] = useState<LetterFields | null>(null);
  const [remember, setRemember] = useState(true);
  const [model, setModel] = useState<LetterModel | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const latest = useRef(0);

  // Formular einmal füllen: gemerkte Angaben, sonst „Mein Name“ aus den Dokument-Einstellungen
  const savedReady = saved.data !== null || saved.error !== null;
  const namingReady = naming.data !== null || naming.error !== null;
  useEffect(() => {
    if (fields || !contract.data || !savedReady || !namingReady) return;
    setFields({
      senderName: saved.data?.senderName || naming.data?.ownName || "",
      senderAddress: saved.data?.senderAddress ?? "",
      recipientAddress: "",
      place: "",
      date: today(),
      contractNumber: contract.data.contractNumber ?? "",
    });
  }, [fields, contract.data, saved.data, naming.data, savedReady, namingReady]);

  // Vorschau neu laden, sobald eine Weile nichts geändert wurde (die erste sofort)
  const first = model === null;
  useEffect(() => {
    if (!fields) return;
    const n = ++latest.current;
    const t = setTimeout(
      () => {
        api
          .kuendigungVorschau(id, fields)
          .then((r) => {
            if (n !== latest.current) return;
            setModel(r.model);
            setError("");
          })
          .catch((e: unknown) => {
            if (n === latest.current) setError(e instanceof Error ? e.message : "Fehler");
          });
      },
      first ? 0 : PREVIEW_DELAY_MS,
    );
    return () => clearTimeout(t);
  }, [id, fields, first]);

  const set = (patch: LetterFields) => {
    setDone("");
    setFields((f) => ({ ...f, ...patch }));
  };

  const savePdf = async () => {
    if (!fields) return;
    setBusy(true);
    setError("");
    try {
      if (remember)
        await api.briefSpeichern({
          senderName: fields.senderName?.trim() ?? "",
          senderAddress: fields.senderAddress?.trim() ?? "",
        });
      const { blob, fileName } = await api.kuendigungPdf(id, fields);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setDone(`Gespeichert als „${fileName}“.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Das PDF ließ sich nicht erstellen.");
    } finally {
      setBusy(false);
    }
  };

  const markCancelled = async () => {
    try {
      await api.vertragAendern(id, { status: "gekuendigt" });
      await contract.refresh();
      bumpData();
      toast("Steht jetzt auf „gekündigt“");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };

  if (contract.error)
    return (
      <>
        <TopBar title="Kündigung" back="/buero/vertraege" />
        <p className="meta">Diesen Vertrag gibt es nicht mehr.</p>
      </>
    );

  const showForm = desktop || editing;
  const field = (
    label: string,
    key: keyof LetterFields,
    opts: { area?: boolean; type?: string; max?: number } = {},
  ) =>
    opts.area ? (
      <label className="flabel">
        <span className="meta">{label}</span>
        <textarea
          className="inp ta"
          rows={3}
          value={fields?.[key] ?? ""}
          onChange={(e) => set({ [key]: e.target.value })}
        />
      </label>
    ) : (
      <label className="flabel">
        <span className="meta">{label}</span>
        <input
          className="inp"
          type={opts.type ?? "text"}
          maxLength={opts.max}
          value={fields?.[key] ?? ""}
          onChange={(e) =>
            opts.type === "date" && !e.target.value ? undefined : set({ [key]: e.target.value })
          }
        />
      </label>
    );

  return (
    <>
      <TopBar
        title={contract.data ? `Kündigung ${contractName(contract.data)}` : "Kündigung"}
        back={() => history.back()}
        long
      />
      <div className={desktop ? "letterwrap" : undefined}>
        <div>
          {model ? <LetterSheet model={model} /> : <p className="meta">Lädt …</p>}
          {model && model.gaps.length > 0 ? (
            <p className="meta" style={{ margin: "0 0 8px" }}>
              Noch offen: {model.gaps.join(", ")}
            </p>
          ) : null}
        </div>
        <div className="form">
          {showForm && fields ? (
            <>
              {field("Dein Name", "senderName", { max: 80 })}
              {field("Deine Anschrift (höchstens 4 Zeilen)", "senderAddress", { area: true })}
              {field("Anschrift des Anbieters", "recipientAddress", { area: true })}
              {field("Ort (optional)", "place", { max: 60 })}
              {field("Datum", "date", { type: "date" })}
              {field("Vertragsnummer", "contractNumber", { max: 80 })}
              <button
                className="row"
                type="button"
                aria-pressed={remember}
                onClick={() => setRemember(!remember)}
              >
                <span className={`chk${remember ? " on" : ""}`} aria-hidden="true">
                  {remember ? <Line name="check" /> : null}
                </span>
                <span className="grow">Name und Anschrift für nächste Briefe merken</span>
              </button>
            </>
          ) : null}
          <div className="btns">
            <button className="btn" type="button" disabled={busy || !fields} onClick={savePdf}>
              {busy ? "Erstellt …" : "Als PDF speichern"}
            </button>
            {desktop ? null : (
              <button
                className="btn btn2"
                type="button"
                aria-expanded={editing}
                onClick={() => setEditing(!editing)}
              >
                {editing ? "Fertig" : "Angaben bearbeiten"}
              </button>
            )}
            {done && contract.data?.status === "laeuft" ? (
              <button className="btn btn2" type="button" onClick={() => void markCancelled()}>
                Als gekündigt markieren
              </button>
            ) : null}
          </div>
          {done ? (
            <p className="meta ok" style={{ margin: 0 }}>
              {done}
            </p>
          ) : null}
          {error ? (
            <p className="note warnbox" role="alert">
              {error}
            </p>
          ) : null}
          <p className="meta" style={{ margin: 0, textAlign: "center" }}>
            Das Schreiben wird nicht verschickt. Du schickst es selbst.
          </p>
        </div>
      </div>
    </>
  );
}
