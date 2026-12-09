import type { Contract } from "@cockpit/shared";
import { Link } from "wouter";
import { api, useApi } from "../../api";
import { useAttachProps } from "../../attach";
import { useAssistantName } from "../../context";
import { Icon } from "../../icons";
import { contractName, deadlineState, euro, listSub, monthlySum } from "./contractText";
import { dmy } from "./docFiles";

const today = () => new Date().toLocaleDateString("sv-SE");

function ContractRow({ c }: { c: Contract }) {
  const attach = useAttachProps();
  const state = deadlineState(c, today());
  const tag =
    state?.kind === "verpasst"
      ? "Frist verpasst"
      : state && c.cancelBy
        ? `Frist ${dmy(c.cancelBy).slice(0, 6)}`
        : "";
  return (
    <Link
      href={`/vertrag/${c.id}`}
      className="row"
      {...attach({ kind: "vertrag", label: contractName(c), ref: c.id })}
    >
      <span className="rowic">
        <Icon name="vertrag" />
      </span>
      <span className="grow">
        <span className="ell" style={{ fontWeight: 500 }}>
          {contractName(c)}
        </span>
        <span className="meta ell">{listSub(c)}</span>
      </span>
      {tag ? (
        <span className="meta warn" style={{ flex: "none" }}>
          {tag}
        </span>
      ) : null}
    </Link>
  );
}

/** Büro › Verträge: laufende zuerst, Summe im Monat, Fristen als Hinweis */
export function Vertraege() {
  const name = useAssistantName();
  const list = useApi(api.vertraege);
  const all = list.data ?? [];
  const rank = (c: Contract) => (c.status === "laeuft" ? 0 : c.status === "gekuendigt" ? 1 : 2);
  const sorted = [...all].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.cancelBy ?? "9999").localeCompare(b.cancelBy ?? "9999") ||
      contractName(a).localeCompare(contractName(b), "de"),
  );
  const sum = monthlySum(all);
  if (!list.data) return null;
  return (
    <>
      {sum > 0 ? (
        <p className="meta" style={{ margin: "2px 4px 0" }}>
          Zusammen {euro(sum)} im Monat
        </p>
      ) : null}
      {sorted.length > 0 ? (
        <div className="card glass">
          {sorted.map((c) => (
            <ContractRow key={c.id} c={c} />
          ))}
        </div>
      ) : null}
      <p className="meta" style={{ margin: 0, textAlign: "center" }}>
        {sorted.length === 0 ? "Noch keine Verträge. " : ""}
        Neue Verträge legt {name} an: einfach im Chat sagen, gern mit dem Vertragsdokument.
      </p>
    </>
  );
}
