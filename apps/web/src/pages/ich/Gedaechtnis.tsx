import { api, useApi } from "../../api";
import { useAssistantName } from "../../context";

/** Ich › Gedächtnis: gemerkte Fakten und eigene Regeln, nur zum Lesen (geändert wird im Chat) */
export function Gedaechtnis() {
  const name = useAssistantName();
  const notes = useApi(api.wissen).data ?? [];
  const rules = useApi(api.regeln).data ?? [];
  return (
    <>
      <p className="cap">Deine Regeln</p>
      {rules.length === 0 ? (
        <p className="meta" style={{ margin: 0 }}>
          Noch keine. Sag {name} im Chat, wie sie etwas künftig tun soll.
        </p>
      ) : (
        <div className="card glass" style={{ padding: "4px 16px" }}>
          {rules.map((r) => (
            <p key={r.id} style={{ margin: "10px 0" }}>
              {r.text}
            </p>
          ))}
        </div>
      )}
      <p className="cap">Gemerktes</p>
      {notes.length === 0 ? (
        <p className="meta" style={{ margin: 0 }}>
          Noch nichts gemerkt.
        </p>
      ) : (
        <div className="card glass">
          {notes.map((n) => (
            <div className="row static" key={n.id}>
              <span className="grow">
                <span className="ell">{n.title}</span>
                <span className="meta ell">{n.topic}</span>
              </span>
            </div>
          ))}
        </div>
      )}
      <p className="meta" style={{ margin: 0 }}>
        Ändern oder Vergessen geht im Chat; jede Änderung steht unter Aktivität und lässt sich
        rückgängig machen.
      </p>
    </>
  );
}
