import { useEffect, useState } from "react";
import { api, type NotificationSettings, useApi } from "../../api";
import { useToast } from "../../context";

function Switch({
  on,
  label,
  onChange,
}: {
  on: boolean;
  label: string;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="kv">
      <span>{label}</span>
      <button
        className={`sw${on ? " on" : ""}`}
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={() => onChange(!on)}
      >
        <span className="swt" />
      </button>
    </div>
  );
}

function Time({
  value,
  label,
  onChange,
}: {
  value: string;
  label: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="kv">
      <span>{label}</span>
      <input
        className="inp"
        type="time"
        value={value}
        style={{ width: 120 }}
        onChange={(e) => e.target.value && onChange(e.target.value)}
      />
    </label>
  );
}

/** Ich › Benachrichtigungen: was wann kommt, Ruhezeit, Geräte */
export function Benachrichtigungen() {
  const loaded = useApi(api.pushEinstellungen);
  const status = useApi(api.pushStatus);
  const toast = useToast();
  const [s, setS] = useState<NotificationSettings | null>(null);
  useEffect(() => {
    if (loaded.data) setS(loaded.data);
  }, [loaded.data]);
  if (!s) return null;
  const save = async (next: NotificationSettings) => {
    setS(next);
    try {
      setS(await api.pushEinstellungenSpeichern(next));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Nicht gespeichert");
    }
  };
  const test = async () => {
    try {
      const r = await api.pushTest();
      toast(r.sent ? `Test an ${r.sent} Gerät gesendet` : "Kein Gerät erreicht");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };
  const devices = status.data?.devices ?? [];
  return (
    <>
      <div className="card glass" style={{ padding: "4px 16px" }}>
        <Switch
          label="Tagesüberblick"
          on={s.overview.on}
          onChange={(on) => void save({ ...s, overview: { ...s.overview, on } })}
        />
        {s.overview.on ? (
          <Time
            label="Uhrzeit"
            value={s.overview.time}
            onChange={(time) => void save({ ...s, overview: { ...s.overview, time } })}
          />
        ) : null}
        <Switch
          label="Termin-Erinnerung"
          on={s.events.on}
          onChange={(on) => void save({ ...s, events: { ...s.events, on } })}
        />
        <Switch
          label="Vertragsfristen"
          on={s.deadlines.on}
          onChange={(on) => void save({ ...s, deadlines: { ...s.deadlines, on } })}
        />
        <Switch
          label="Wichtige neue Mails"
          on={s.mails ?? true}
          onChange={(mails) => void save({ ...s, mails })}
        />
        <Switch
          label="Erinnerungen auf Zuruf"
          on={s.reminders?.on ?? true}
          onChange={(on) => void save({ ...s, reminders: { on } })}
        />
        <Switch
          label="Abends: Essen gekocht?"
          on={s.mealAsk?.on ?? true}
          onChange={(on) => void save({ ...s, mealAsk: { time: s.mealAsk?.time ?? "21:30", on } })}
        />
        {(s.mealAsk?.on ?? true) ? (
          <Time
            label="Uhrzeit"
            value={s.mealAsk?.time ?? "21:30"}
            onChange={(time) => void save({ ...s, mealAsk: { on: true, time } })}
          />
        ) : null}
        <Switch
          label="Ruhezeit"
          on={s.quiet.on}
          onChange={(on) => void save({ ...s, quiet: { ...s.quiet, on } })}
        />
        {s.quiet.on ? (
          <>
            <Time
              label="von"
              value={s.quiet.from}
              onChange={(from) => void save({ ...s, quiet: { ...s.quiet, from } })}
            />
            <Time
              label="bis"
              value={s.quiet.to}
              onChange={(to) => void save({ ...s, quiet: { ...s.quiet, to } })}
            />
          </>
        ) : null}
        <Switch
          label="Inhalt verbergen"
          on={s.hideContent}
          onChange={(hideContent) => void save({ ...s, hideContent })}
        />
      </div>
      <p className="meta" style={{ margin: 0 }}>
        Mit „Inhalt verbergen“ steht nur „Neue Nachricht“ auf dem Sperrbildschirm.
      </p>
      <p className="cap">Geräte</p>
      <div className="card glass" style={{ padding: "4px 16px" }}>
        {devices.length === 0 ? (
          <p className="meta">
            Noch kein Gerät angemeldet. Öffne Cockpit als App auf dem Home-Bildschirm.
          </p>
        ) : (
          devices.map((d) => (
            <div className="kv" key={d.id}>
              <span className="grow">
                {d.label}
                {d.lastError ? (
                  <span className="meta warn" style={{ display: "block" }}>
                    Fehler: {d.lastError}
                  </span>
                ) : null}
              </span>
              <button
                className="btn btn2"
                type="button"
                style={{ minHeight: 36 }}
                onClick={() => void api.pushGeraetEntfernen(d.id).then(() => status.refresh())}
              >
                Entfernen
              </button>
            </div>
          ))
        )}
      </div>
      {devices.length > 0 ? (
        <button className="btn btn2" type="button" onClick={() => void test()}>
          Test senden
        </button>
      ) : null}
    </>
  );
}
