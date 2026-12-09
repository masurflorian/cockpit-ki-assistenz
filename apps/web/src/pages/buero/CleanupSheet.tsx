import type { MailAccount, MailCleanupPreview } from "@cockpit/shared";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { api, bumpData } from "../../api";
import { useToast } from "../../context";
import { BottomSheet } from "../../shell/BottomSheet";

/** Postfach aufräumen: Vorschau mit Zahlen, dann archivieren (nie löschen; Rückgängig in der Aktivität) */
export function CleanupSheet({ account, onClose }: { account: MailAccount; onClose: () => void }) {
  const toast = useToast();
  const [pre, setPre] = useState<MailCleanupPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .aufraeumenVorschau(account.id)
      .then((p) => {
        setPre(p);
        setChecked(Object.fromEntries(p.groups.map((g) => [g.key, g.checked && g.count > 0])));
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Hat nicht geklappt"));
  }, [account.id]);

  const picked = (pre?.groups ?? []).filter((g) => checked[g.key]);
  const total = picked.reduce((n, g) => n + g.count, 0);
  const run = async () => {
    if (!pre?.token) return;
    setBusy(true);
    try {
      const r = await api.aufraeumen(
        account.id,
        pre.token,
        picked.map((g) => g.key),
      );
      toast(`${r.archived} Mails archiviert · Rückgängig unter Aktivität`);
      bumpData();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Hat nicht geklappt");
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      title="Postfach aufräumen"
      sub={account.name}
      onClose={onClose}
      foot={
        pre?.canArchive ? (
          <>
            <button className="btn" type="button" disabled={busy || total === 0} onClick={run}>
              {busy ? "Archiviert …" : `${total} Mails archivieren`}
            </button>
            <p className="meta" style={{ margin: "8px 0 0", textAlign: "center" }}>
              Nichts wird gelöscht: Die Mails liegen danach unter „Alle Nachrichten“.
            </p>
          </>
        ) : undefined
      }
    >
      {error ? (
        <p className="note warnbox" role="alert">
          {error}
        </p>
      ) : null}
      {!pre && !error ? <p className="meta">Zählt …</p> : null}
      {pre && !pre.canArchive ? (
        <p className="note warnbox">
          Zum Archivieren braucht Cockpit ein zusätzliches Recht von Google.{" "}
          <Link href="/ich/google">Google neu verbinden</Link>
        </p>
      ) : null}
      {pre?.canArchive ? (
        <>
          {pre.groups.map((g) => (
            <label key={g.key} className="cleanrow">
              <input
                type="checkbox"
                checked={Boolean(checked[g.key])}
                disabled={g.count === 0}
                onChange={(e) => setChecked({ ...checked, [g.key]: e.target.checked })}
              />
              <span className="grow">
                <strong>{g.label}</strong>
                <span className="meta" style={{ display: "block" }}>
                  {g.hint}
                </span>
              </span>
              <span className="meta">
                {g.count}
                {g.capped ? "+" : ""}
              </span>
            </label>
          ))}
          <p className="meta">Mit Stern markierte und wichtige Mails bleiben im Posteingang.</p>
          {pre.unsubscribe.length > 0 ? (
            <>
              <p className="cap">Newsletter abbestellen (selbst, auf der Seite des Absenders)</p>
              {pre.unsubscribe.map((u) => (
                <a
                  key={u.url}
                  className="row"
                  href={u.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span className="grow ell">{u.sender}</span>
                  <span className="meta">abmelden</span>
                </a>
              ))}
            </>
          ) : null}
        </>
      ) : null}
    </BottomSheet>
  );
}
