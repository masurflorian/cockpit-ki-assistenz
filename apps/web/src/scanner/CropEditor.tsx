import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { type Corners, isConvexQuad, type Point, toPixelCorners } from "./imageOps";

const CORNER_NAMES = ["oben links", "oben rechts", "unten rechts", "unten links"] as const;
/** Lupe: Durchmesser, Vergrößerung, Abstand über dem Finger (laut Entwurf) */
const LOUPE = 96;
const LOUPE_ZOOM = 2;
const LOUPE_LIFT = 40;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Ecke `index` auf `p` setzen, wenn das Viereck danach noch gültig ist (konvex, Ecken nicht überkreuzt).
 * Sonst bleibt alles, wie es war.
 */
export function moveCorner(
  corners: Corners,
  index: number,
  p: Point,
  width: number,
  height: number,
): Corners {
  const next = corners.map((c, i) =>
    i === index ? { x: clamp01(p.x), y: clamp01(p.y) } : c,
  ) as Corners;
  return isConvexQuad(toPixelCorners(next, width, height)) ? next : corners;
}

/**
 * Zuschneiden mit vier Griffen: Tippfläche 44, sichtbar 22, Blattkante 2,5 px, außerhalb abgedunkelt, Lupe beim
 * Ziehen. Ecken sind relativ (0 bis 1) zum Bild. Pfeiltasten verschieben den fokussierten Griff um 1 Pixel.
 * Geändert wird erst beim Loslassen (`onChange`), damit Miniaturen nicht bei jeder Bewegung neu gerechnet werden.
 */
export function CropEditor({
  src,
  width,
  height,
  corners,
  onChange,
}: {
  src: string;
  /** Pixelmaße des Vorschaubilds */
  width: number;
  height: number;
  corners: Corners;
  onChange: (corners: Corners) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Corners>(corners);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [dragging, setDragging] = useState<number | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    if (dragging === null) setDraft(corners);
  }, [corners, dragging]);

  // Bild in den verfügbaren Platz einpassen (Seitenverhältnis bleibt)
  useEffect(() => {
    const el = stage.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const fitToStage = () => {
      const scale = Math.min(el.clientWidth / width, el.clientHeight / height);
      if (scale > 0 && Number.isFinite(scale)) setSize({ w: width * scale, h: height * scale });
    };
    fitToStage();
    const ro = new ResizeObserver(fitToStage);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width, height]);

  const relative = (e: PointerEvent): Point => {
    const r = box.current?.getBoundingClientRect();
    if (!r || r.width === 0 || r.height === 0) return { x: 0, y: 0 };
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  const onPointerDown = (i: number) => (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragging(i);
  };
  const onPointerMove = (i: number) => (e: PointerEvent<HTMLButtonElement>) => {
    if (dragging !== i) return;
    setDraft((d) => moveCorner(d, i, relative(e), width, height));
  };
  const onPointerUp = (i: number) => (e: PointerEvent<HTMLButtonElement>) => {
    if (dragging !== i) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    setDragging(null);
    onChange(draftRef.current);
  };
  const onKeyDown = (i: number) => (e: KeyboardEvent<HTMLButtonElement>) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      e.key
    ];
    if (!step) return;
    e.preventDefault();
    const c = draftRef.current[i] as Point;
    const next = moveCorner(
      draftRef.current,
      i,
      { x: c.x + (step[0] as number) / width, y: c.y + (step[1] as number) / height },
      width,
      height,
    );
    setDraft(next);
    onChange(next);
  };

  const pts = draft.map((p) => `${p.x * width},${p.y * height}`).join(" ");
  const active = dragging === null ? null : (draft[dragging] as Point);

  return (
    <div className="scan-stage" ref={stage}>
      <div
        className="scan-crop"
        ref={box}
        style={size ? { width: size.w, height: size.h } : { aspectRatio: `${width} / ${height}` }}
      >
        <img className="scan-crop-img" src={src} alt="Seite zum Zuschneiden" draggable={false} />
        <svg
          className="scan-crop-svg"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            className="scan-crop-shade"
            fillRule="evenodd"
            d={`M0 0H${width}V${height}H0Z M${pts.replaceAll(" ", " L")}Z`}
          />
          <polygon className="scan-crop-edge" points={pts} />
        </svg>
        {draft.map((p, i) => (
          <button
            key={CORNER_NAMES[i]}
            type="button"
            className={`scan-handle${dragging === i ? " scan-handle-active" : ""}`}
            style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
            aria-label={`Ecke ${CORNER_NAMES[i]} verschieben`}
            onPointerDown={onPointerDown(i)}
            onPointerMove={onPointerMove(i)}
            onPointerUp={onPointerUp(i)}
            onPointerCancel={onPointerUp(i)}
            onKeyDown={onKeyDown(i)}
          >
            <span className="scan-handle-dot" />
          </button>
        ))}
        {active && size ? (
          <div
            className="scan-loupe"
            aria-hidden="true"
            style={{
              left: active.x * size.w - LOUPE / 2,
              top: active.y * size.h - LOUPE - LOUPE_LIFT,
              backgroundImage: `url(${src})`,
              backgroundSize: `${size.w * LOUPE_ZOOM}px ${size.h * LOUPE_ZOOM}px`,
              backgroundPosition: `${LOUPE / 2 - active.x * size.w * LOUPE_ZOOM}px ${
                LOUPE / 2 - active.y * size.h * LOUPE_ZOOM
              }px`,
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
