import { useEffect, useState } from "react";
import { api, bumpData, useApi } from "../../api";
import { useAssistantName, useToast } from "../../context";
import { Line } from "../../icons";
import { BottomSheet } from "../../shell/BottomSheet";

const RESULT: Record<string, string> = {
  verbunden: "Mit Google verbunden. Der erste Abgleich läuft gleich.",
  abgebrochen: "Anmeldung bei Google abgebrochen.",
  fehler: "Die Anmeldung bei Google hat nicht geklappt. Bitte noch einmal versuchen.",
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("de-DE", {
    day: "numeric",
    month: "numeric",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Ich › Google: Verbindung, Kalender-Auswahl (nur lesen), Abgleich, Trennen */
export function Google() {
  const name = useAssistantName();
  const toast = useToast();
  const status = useApi(api.googleStatus);
  const calendars = useApi(
    () => (status.data?.connected ? api.googleKalender() : Promise.resolve([])),
    [status.data?.connected],
  );
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState(false);

  // Rückmeldung nach der Anmeldung bei Google (?google=verbunden …), einmal
  useEffect(() => {
    const r = RESULT[new URLSearchParams(window.location.search).get("google") ?? ""];
    if (r) {
      toast(r);
      history.replaceState(null, "", window.location.pathname);
    }
  }, [toast]);

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await fn();
      bumpData();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    } finally {
      setBusy("");
    }
  };

  const s = status.data;
  if (!s) return null;
  if (!s.configured)
    return (
      <p className="meta" style={{ margin: 0 }}>
        Google ist auf dem Server noch nicht eingerichtet. Die Schritte stehen in
        docs/google-einrichten.md; danach die Google-Zugangsdaten in die .env auf dem Server.
      </p>
    );
  if (!s.connected)
    return (
      <>
        <p className="meta" style={{ margin: 0 }}>
          Verbindet Kalender und Gmail. Cockpit schreibt Termine nur in einen eigenen Kalender
          „Cockpit“, andere Kalender werden nur gelesen. Mails liest {name}, gesendet wird nie von
          allein.
        </p>
        <button
          className="btn"
          type="button"
          disabled={busy !== ""}
          onClick={() =>
            void act("connect", async () => {
              window.location.href = (await api.googleVerbinden()).url;
            })
          }
        >
          <Line name="google" />
          Mit Google verbinden
        </button>
      </>
    );

  return (
    <>
      <div className="card glass">
        <div className="kv">
          <span>Konto</span>
          <span className="ell">{s.email ?? "unbekannt"}</span>
        </div>
        <div className="kv">
          <span>Verbunden seit</span>
          <span>{s.connectedAt ? when(s.connectedAt) : "–"}</span>
        </div>
        <div className="kv">
          <span>Letzter Abgleich</span>
          <span>{s.calendar.lastSyncAt ? when(s.calendar.lastSyncAt) : "noch keiner"}</span>
        </div>
      </div>
      {s.calendar.lastError ? (
        <p className="note warnbox" role="alert">
          Fehler beim Abgleich: {s.calendar.lastError}
        </p>
      ) : null}

      <p className="cap">Kalender lesen</p>
      {(calendars.data ?? []).length > 0 ? (
        <div className="card glass">
          {(calendars.data ?? []).map((c) => (
            <button
              key={c.id}
              className="row"
              type="button"
              aria-pressed={c.enabled}
              disabled={busy !== ""}
              onClick={() =>
                void act(c.id, async () => {
                  await api.googleKalenderSetzen(c.id, !c.enabled);
                  await calendars.refresh();
                })
              }
            >
              <span className={`chk${c.enabled ? " on" : ""}`} aria-hidden="true">
                {c.enabled ? <Line name="check" /> : null}
              </span>
              <span className="grow ell">{c.name}</span>
              {c.primary ? (
                <span className="meta" style={{ flex: "none" }}>
                  Hauptkalender
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
      <p className="meta" style={{ margin: 0 }}>
        Termine aus den gewählten Kalendern erscheinen in Cockpit, nur zum Lesen. Eigene Termine
        landen im Google-Kalender „Cockpit“. Mails mit dem Label „Cockpit-privat“ sieht {name} nie.
      </p>

      <div className="btns">
        <button
          className="btn btn2"
          type="button"
          disabled={busy !== ""}
          onClick={() =>
            void act("sync", async () => {
              const r = await api.googleAbgleichen();
              await status.refresh();
              toast(
                r.skipped
                  ? `Abgleich übersprungen: ${r.skipped}`
                  : `Abgeglichen: ${r.created} neu, ${r.updated} geändert, ${r.deleted} gelöscht`,
              );
            })
          }
        >
          {busy === "sync" ? "Gleicht ab …" : "Jetzt abgleichen"}
        </button>
        <button className="btn btn3" type="button" onClick={() => setConfirm(true)}>
          Trennen
        </button>
      </div>

      {confirm ? (
        <BottomSheet
          title="Google trennen?"
          onClose={() => setConfirm(false)}
          foot={
            <>
              <button
                className="btn danger"
                type="button"
                onClick={() => {
                  setConfirm(false);
                  void act("disconnect", async () => {
                    await api.googleTrennen();
                    await status.refresh();
                    toast("Verbindung getrennt");
                  });
                }}
              >
                Trennen
              </button>
              <button className="btn btn2" type="button" onClick={() => setConfirm(false)}>
                Abbrechen
              </button>
            </>
          }
        >
          <p className="meta" style={{ margin: 0 }}>
            Kalender-Abgleich und Mails stoppen. Schon übernommene Google-Termine bleiben im
            Kalender stehen.
          </p>
        </BottomSheet>
      ) : null}
    </>
  );
}
