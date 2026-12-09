import type { Document } from "@cockpit/shared";
import { Link } from "wouter";
import { useAttachProps } from "../../attach";
import { Icon } from "../../icons";
import { dmy, docDate, fileMeta, isPrivate } from "./docFiles";

/** PDF-Symbol der Dateizeilen (Prototyp `.pdf`) */
export function PdfIcon() {
  return (
    <span className="pdf">
      <svg viewBox="0 0 40 48" aria-hidden="true">
        <path
          d="M6 2h20l10 10v32a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"
          style={{ fill: "var(--paper)" }}
        />
        <path d="M26 2v8a2 2 0 0 0 2 2h8z" style={{ fill: "var(--paper-fold)" }} />
        <rect x="0" y="27" width="26" height="12" rx="3" style={{ fill: "var(--pdf-red)" }} />
        <text
          x="13"
          y="36"
          fontSize="9"
          fontWeight="800"
          textAnchor="middle"
          style={{ fill: "#ffffff", fontFamily: "var(--font)" }}
        >
          PDF
        </text>
      </svg>
    </span>
  );
}

/** Ordner-Symbol: Bernstein für Bereiche, Türkis für Sammelordner */
export function FolderIcon({ smart }: { smart?: boolean }) {
  const v = smart ? "--folder-smart" : "--folder";
  return (
    <svg className="fsmall" viewBox="0 0 64 52" aria-hidden="true">
      <path
        d="M4 9a4 4 0 0 1 4-4h15.5l6 6H56a4 4 0 0 1 4 4v3H4z"
        style={{ fill: `var(${v}-back)` }}
      />
      <path d="M4 16h56v29a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" style={{ fill: `var(${v}-front)` }} />
    </svg>
  );
}

/** Schloss mit Text für Bildschirmleser */
export function LockMark() {
  return (
    <>
      <Icon name="lock" className="lock" />
      <span className="sr">privat</span>
    </>
  );
}

const useDocAttach = (d: Document) =>
  useAttachProps()({ kind: "dokument", label: d.name, detail: dmy(docDate(d)), ref: d.id });

/** Dateizeile: Name mit .pdf, Unterzeile Bereich · Datum · Größe, Schloss bei privat */
export function FileRow({
  doc,
  withArea = true,
  showTax = false,
}: {
  doc: Document;
  withArea?: boolean;
  showTax?: boolean;
}) {
  const attach = useDocAttach(doc);
  return (
    <Link href={`/dokument/${doc.id}`} className="row file" {...attach}>
      <PdfIcon />
      <span className="grow">
        <span className="fname">{doc.name}.pdf</span>
        <span className="meta ell" style={{ fontSize: "calc(13px * var(--text-scale))" }}>
          {fileMeta(doc, withArea)}
        </span>
      </span>
      {showTax && doc.taxRelevant ? (
        <span className="meta" style={{ flex: "none", fontSize: "calc(12px * var(--text-scale))" }}>
          Steuer
        </span>
      ) : null}
      {isPrivate(doc) ? <LockMark /> : null}
    </Link>
  );
}

/** Kachel im Raster: Seitenbild mit PDF-Marke */
export function FileTile({ doc }: { doc: Document }) {
  const attach = useDocAttach(doc);
  return (
    <Link href={`/dokument/${doc.id}`} className="ftile" {...attach}>
      <span className="thumbpage" aria-hidden="true">
        <span style={{ width: "50%" }} />
        <span style={{ width: "35%", marginBottom: 6 }} />
        <span />
        <span style={{ width: "90%" }} />
        <span style={{ width: "75%" }} />
        <span className="pdftag">PDF</span>
        {isPrivate(doc) ? (
          <span className="thumblock">
            <Icon name="lock" />
          </span>
        ) : null}
      </span>
      <span
        className="fname"
        style={{ textAlign: "center", fontSize: "calc(13px * var(--text-scale))" }}
      >
        {doc.name}
      </span>
      <span className="meta" style={{ fontSize: "calc(12px * var(--text-scale))" }}>
        {dmy(docDate(doc))}
      </span>
    </Link>
  );
}
