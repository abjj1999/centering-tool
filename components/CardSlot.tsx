"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { upload } from "@imagekit/next";
import {
  imagekitEnabled,
  optimizedUrl,
  type AuthParams,
} from "@/lib/imagekit";
import {
  computeCentering,
  gradeFor,
  fmt1,
  fmt0,
  type Centering,
  type Rect,
  type Side,
} from "@/lib/centering";
import { applyFilter, FILTER_LABELS, type FilterKind } from "@/lib/filters";

const OUTER_COLOR = "#22d3ee"; // cyan-400  — card cut edge
const INNER_COLOR = "#fb923c"; // orange-400 — picture/frame edge
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
type Handle = (typeof HANDLES)[number] | "move";
const GRAB = 14;
const MIN = 0.03;
const ZMIN = 1;
const ZMAX = 8;
const UPLOAD_MAX_DIM = 2400;
const DEFAULT_OUTER: Rect = { x1: 0.05, y1: 0.05, x2: 0.95, y2: 0.95 };
const DEFAULT_INNER: Rect = { x1: 0.17, y1: 0.17, x2: 0.83, y2: 0.83 };

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

type Status = "idle" | "uploading" | "done" | "error" | "local";
type RectName = "outer" | "inner";

interface BoxGesture { type: "box"; rect: RectName; handle: Handle; startNx: number; startNy: number; orig: Rect; }
interface PanGesture { type: "pan"; startX: number; startY: number; startPanX: number; startPanY: number; }
interface PinchGesture { type: "pinch"; startDist: number; startZoom: number; fx: number; fy: number; }
type Gesture = BoxGesture | PanGesture | PinchGesture | null;

export interface CardSlotHandle {
  getThumbnail: () => string | null;
  exportReport: () => void;
  hasImage: () => boolean;
}

interface CardSlotProps {
  side: Side;
  onResult: (c: Centering | null) => void;
}

function handlePoint(r: Rect, h: (typeof HANDLES)[number]) {
  const cx = (r.x1 + r.x2) / 2;
  const cy = (r.y1 + r.y2) / 2;
  switch (h) {
    case "nw": return { x: r.x1, y: r.y1 };
    case "n":  return { x: cx, y: r.y1 };
    case "ne": return { x: r.x2, y: r.y1 };
    case "e":  return { x: r.x2, y: cy };
    case "se": return { x: r.x2, y: r.y2 };
    case "s":  return { x: cx, y: r.y2 };
    case "sw": return { x: r.x1, y: r.y2 };
    case "w":  return { x: r.x1, y: cy };
  }
}

function resizeRect(orig: Rect, handle: Handle, dnx: number, dny: number): Rect {
  if (handle === "move") {
    const dx = clamp(dnx, -orig.x1, 1 - orig.x2);
    const dy = clamp(dny, -orig.y1, 1 - orig.y2);
    return { x1: orig.x1 + dx, y1: orig.y1 + dy, x2: orig.x2 + dx, y2: orig.y2 + dy };
  }
  const r = { ...orig };
  if (handle.includes("w")) r.x1 = clamp(orig.x1 + dnx, 0, 1);
  if (handle.includes("e")) r.x2 = clamp(orig.x2 + dnx, 0, 1);
  if (handle.includes("n")) r.y1 = clamp(orig.y1 + dny, 0, 1);
  if (handle.includes("s")) r.y2 = clamp(orig.y2 + dny, 0, 1);
  if (r.x2 - r.x1 < MIN) {
    if (handle.includes("w")) r.x1 = r.x2 - MIN; else r.x2 = r.x1 + MIN;
  }
  if (r.y2 - r.y1 < MIN) {
    if (handle.includes("n")) r.y1 = r.y2 - MIN; else r.y2 = r.y1 + MIN;
  }
  return r;
}

/** Downscale large photos before uploading so the upload is fast. */
async function blobForUpload(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) return file;
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new window.Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const max = Math.max(im.naturalWidth, im.naturalHeight);
    if (max <= UPLOAD_MAX_DIM) return file;
    const scale = UPLOAD_MAX_DIM / max;
    const c = document.createElement("canvas");
    c.width = Math.round(im.naturalWidth * scale);
    c.height = Math.round(im.naturalHeight * scale);
    c.getContext("2d")?.drawImage(im, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((res) =>
      c.toBlob(res, "image/jpeg", 0.92)
    );
    return blob ?? file;
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const btn =
  "rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm text-slate-200 transition-colors hover:border-cyan-500 disabled:opacity-40";

const CardSlot = forwardRef<CardSlotHandle, CardSlotProps>(function CardSlot(
  { side, onResult },
  ref
) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [outer, setOuter] = useState<Rect>(DEFAULT_OUTER);
  const [inner, setInner] = useState<Rect>(DEFAULT_INNER);
  const [quarter, setQuarter] = useState(0);
  const [fine, setFine] = useState(0);
  const [cssW, setCssW] = useState(0);
  const [status, setStatus] = useState<Status>("idle");
  const [progress, setProgress] = useState(0);
  const [ikPath, setIkPath] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [filter, setFilter] = useState<FilterKind>("none");
  const [filterStrength, setFilterStrength] = useState(60);
  const [processed, setProcessed] = useState<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [selected, setSelected] = useState<RectName | null>("inner");

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const localUrlRef = useRef<string | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef<Gesture>(null);
  const stateRef = useRef({ cssW: 0, cssH: 0, zoom: 1, panX: 0, panY: 0 });
  const zoomToRef = useRef<(z: number, cx: number, cy: number) => void>(() => {});
  const renderSceneRef = useRef<
    ((ctx: CanvasRenderingContext2D, W: number, H: number, z: number, px: number, py: number) => void) | null
  >(null);

  const centering = useMemo(() => computeCentering(outer, inner), [outer, inner]);
  const grade = useMemo(() => gradeFor(centering.worst, side), [centering, side]);

  const effAspect = img
    ? quarter % 2 === 0
      ? img.naturalWidth / img.naturalHeight
      : img.naturalHeight / img.naturalWidth
    : 1;
  const cssH = cssW ? cssW / effAspect : 0;

  const invX = (px: number) => (cssW * zoom ? (px - pan.x) / (cssW * zoom) : 0);
  const invY = (py: number) => (cssH * zoom ? (py - pan.y) / (cssH * zoom) : 0);

  useEffect(() => {
    onResult(img ? centering : null);
  }, [centering, img, onResult]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setCssW(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (localUrlRef.current) URL.revokeObjectURL(localUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (!img || filter === "none") {
      setProcessed(null);
      return;
    }
    let cancelled = false;
    const id = requestAnimationFrame(() => {
      if (cancelled) return;
      setProcessed(applyFilter(img, filter, filterStrength));
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(id);
    };
  }, [img, filter, filterStrength]);

  // ---- pan / zoom helpers ----
  const setPanClamped = useCallback(
    (x: number, y: number, z: number, w: number, h: number) => {
      setPan({ x: clamp(x, w - w * z, 0), y: clamp(y, h - h * z, 0) });
    },
    []
  );

  const zoomTo = (z2: number, cx: number, cy: number) => {
    z2 = clamp(z2, ZMIN, ZMAX);
    const fx = (cx - pan.x) / zoom;
    const fy = (cy - pan.y) / zoom;
    setZoom(z2);
    setPanClamped(cx - fx * z2, cy - fy * z2, z2, cssW, cssH);
  };
  zoomToRef.current = zoomTo;

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  // Native (non-passive) wheel so we can preventDefault page scroll.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      const { cssW: W, zoom: z } = stateRef.current;
      if (!W) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      zoomToRef.current(z * factor, e.clientX - rect.left, e.clientY - rect.top);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [img]);

  // ---- rendering ----
  const renderScene = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    z: number,
    panX: number,
    panY: number
  ) => {
    ctx.clearRect(0, 0, W, H);
    const source = filter !== "none" && processed ? processed : img;
    if (!img || !source) return;

    // Backdrop (rotated, contain-fit) under the view transform.
    const w0 = img.naturalWidth;
    const h0 = img.naturalHeight;
    const theta = ((quarter * 90 + fine) * Math.PI) / 180;
    const cos = Math.abs(Math.cos(theta));
    const sin = Math.abs(Math.sin(theta));
    const s = Math.min(W / (w0 * cos + h0 * sin), H / (w0 * sin + h0 * cos));
    ctx.save();
    ctx.translate(panX, panY);
    ctx.scale(z, z);
    ctx.translate(W / 2, H / 2);
    ctx.rotate(theta);
    ctx.drawImage(source, (-w0 * s) / 2, (-h0 * s) / 2, w0 * s, h0 * s);
    ctx.restore();

    // Centering lines show only in the "Centering" view; inspect filters show
    // the clean image so surface defects aren't obscured.
    if (filter !== "none") return;

    // Overlays — mapped to screen, constant on-screen sizes.
    const X = (nx: number) => panX + nx * W * z;
    const Y = (ny: number) => panY + ny * H * z;
    const ox1 = X(outer.x1), oy1 = Y(outer.y1), ox2 = X(outer.x2), oy2 = Y(outer.y2);
    const ix1 = X(inner.x1), iy1 = Y(inner.y1), ix2 = X(inner.x2), iy2 = Y(inner.y2);

    ctx.save();
    ctx.beginPath();
    ctx.rect(ox1, oy1, ox2 - ox1, oy2 - oy1);
    ctx.rect(ix1, iy1, ix2 - ix1, iy2 - iy1);
    ctx.fillStyle = "rgba(34, 211, 238, 0.16)";
    ctx.fill("evenodd");
    ctx.restore();

    ctx.lineWidth = selected === "outer" ? 3 : 2;
    ctx.strokeStyle = OUTER_COLOR;
    ctx.strokeRect(ox1, oy1, ox2 - ox1, oy2 - oy1);
    ctx.lineWidth = selected === "inner" ? 3 : 2;
    ctx.strokeStyle = INNER_COLOR;
    ctx.strokeRect(ix1, iy1, ix2 - ix1, iy2 - iy1);

    drawHandles(ctx, outer, OUTER_COLOR, X, Y);
    drawHandles(ctx, inner, INNER_COLOR, X, Y);

    const c = computeCentering(outer, inner);
    drawLabel(ctx, `${fmt0(c.leftPct)}%`, (ox1 + ix1) / 2, (oy1 + oy2) / 2, W, H);
    drawLabel(ctx, `${fmt0(c.rightPct)}%`, (ix2 + ox2) / 2, (oy1 + oy2) / 2, W, H);
    drawLabel(ctx, `${fmt0(c.topPct)}%`, (ox1 + ox2) / 2, (oy1 + iy1) / 2, W, H);
    drawLabel(ctx, `${fmt0(c.botPct)}%`, (ox1 + ox2) / 2, (iy2 + oy2) / 2, W, H);
  };
  renderSceneRef.current = renderScene;

  const drawHandles = (
    ctx: CanvasRenderingContext2D,
    r: Rect,
    color: string,
    X: (n: number) => number,
    Y: (n: number) => number
  ) => {
    const sz = 5;
    ctx.fillStyle = color;
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.lineWidth = 1;
    for (const h of HANDLES) {
      const p = handlePoint(r, h);
      ctx.beginPath();
      ctx.rect(X(p.x) - sz, Y(p.y) - sz, sz * 2, sz * 2);
      ctx.fill();
      ctx.stroke();
    }
  };

  const drawLabel = (
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    W: number,
    H: number
  ) => {
    ctx.font = "600 13px ui-sans-serif, system-ui, sans-serif";
    const w = ctx.measureText(text).width + 12;
    const h = 20;
    const lx = clamp(x - w / 2, 2, W - w - 2);
    const ly = clamp(y - h / 2, 2, H - h - 2);
    ctx.fillStyle = "rgba(8, 14, 22, 0.82)";
    ctx.beginPath();
    ctx.roundRect(lx, ly, w, h, 6);
    ctx.fill();
    ctx.fillStyle = "#e8eef6";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText(text, lx + w / 2, ly + h / 2 + 0.5);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !img || !cssW) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.height = `${cssH}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderScene(ctx, cssW, cssH, zoom, pan.x, pan.y);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [img, outer, inner, quarter, fine, cssW, cssH, filter, processed, zoom, pan, selected]);

  // keep refs fresh for the native wheel handler
  stateRef.current = { cssW, cssH, zoom, panX: pan.x, panY: pan.y };

  // ---- image loading ----
  const loadLocal = useCallback((url: string) => {
    const im = new window.Image();
    im.onload = () => setImg(im);
    im.src = url;
  }, []);

  const loadOptimized = useCallback((url: string) => {
    const im = new window.Image();
    im.crossOrigin = "anonymous";
    im.onload = () => setImg(im);
    im.onerror = () => {};
    im.src = url;
  }, []);

  const handleFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith("image/")) return;
      if (localUrlRef.current) URL.revokeObjectURL(localUrlRef.current);
      const url = URL.createObjectURL(file);
      localUrlRef.current = url;
      setOuter(DEFAULT_OUTER);
      setInner(DEFAULT_INNER);
      setQuarter(0);
      setFine(0);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setSelected("inner");
      setIkPath(null);
      setProgress(0);
      loadLocal(url);

      if (!imagekitEnabled) {
        setStatus("local");
        return;
      }
      setStatus("uploading");
      try {
        const authRes = await fetch("/api/upload-auth");
        if (!authRes.ok) {
          setStatus("local");
          return;
        }
        const auth = (await authRes.json()) as AuthParams;
        const body = await blobForUpload(file);
        const res = await upload({
          file: body,
          fileName: file.name || `card-${side}.jpg`,
          publicKey: auth.publicKey,
          token: auth.token,
          signature: auth.signature,
          expire: auth.expire,
          folder: "/card-centering",
          useUniqueFileName: true,
          onProgress: (e) => {
            if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100));
          },
        });
        if (res.filePath) {
          setIkPath(res.filePath);
          setStatus("done");
          loadOptimized(optimizedUrl(res.filePath, { width: 1600 }));
        } else {
          setStatus("done");
        }
      } catch (err) {
        console.error("ImageKit upload failed:", err);
        setStatus("error");
      }
    },
    [loadLocal, loadOptimized, side]
  );

  // ---- imperative API ----
  useImperativeHandle(
    ref,
    () => ({
      hasImage: () => !!img,
      exportReport: () => {
        const render = renderSceneRef.current;
        const { cssW: W, cssH: H } = stateRef.current;
        if (!render || !W || !H) return;
        const up = 2;
        const off = document.createElement("canvas");
        off.width = Math.round(W * up);
        off.height = Math.round(H * up);
        const octx = off.getContext("2d");
        if (!octx) return;
        octx.setTransform(up, 0, 0, up, 0, 0);
        render(octx, W, H, 1, 0, 0); // always export the full fit view
        off.toBlob((blob) => {
          if (!blob) return;
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = `centering-${side}.png`;
          a.click();
          URL.revokeObjectURL(a.href);
        }, "image/png");
      },
      getThumbnail: () => {
        if (ikPath) return optimizedUrl(ikPath, { width: 220, quality: 70 });
        const render = renderSceneRef.current;
        const { cssW: W, cssH: H } = stateRef.current;
        if (!render || !W || !H) return null;
        const tw = 220;
        const scale = tw / W;
        const off = document.createElement("canvas");
        off.width = tw;
        off.height = Math.round(H * scale);
        const octx = off.getContext("2d");
        if (!octx) return null;
        octx.setTransform(scale, 0, 0, scale, 0, 0);
        render(octx, W, H, 1, 0, 0);
        try {
          return off.toDataURL("image/jpeg", 0.6);
        } catch {
          return null;
        }
      },
    }),
    [img, ikPath, side]
  );

  // ---- pointer interaction ----
  const hitTest = (px: number, py: number) => {
    const X = (nx: number) => pan.x + nx * cssW * zoom;
    const Y = (ny: number) => pan.y + ny * cssH * zoom;
    let best: { rect: RectName; handle: Handle } | null = null;
    let bestD = GRAB;
    for (const [name, r] of [["inner", inner], ["outer", outer]] as const) {
      for (const h of HANDLES) {
        const p = handlePoint(r, h);
        const d = Math.hypot(X(p.x) - px, Y(p.y) - py);
        if (d <= bestD) {
          bestD = d;
          best = { rect: name, handle: h };
        }
      }
    }
    if (best) return best;
    const nx = invX(px);
    const ny = invY(py);
    const inside = (r: Rect) => nx >= r.x1 && nx <= r.x2 && ny >= r.y1 && ny <= r.y2;
    if (inside(inner)) return { rect: "inner" as RectName, handle: "move" as Handle };
    if (inside(outer)) return { rect: "outer" as RectName, handle: "move" as Handle };
    return null;
  };

  const localPoint = (e: React.PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { px: e.clientX - rect.left, py: e.clientY - rect.top };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.focus();
    const { px, py } = localPoint(e);
    pointersRef.current.set(e.pointerId, { x: px, y: py });
    try { canvas.setPointerCapture(e.pointerId); } catch {}

    if (pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const mx = (pts[0].x + pts[1].x) / 2;
      const my = (pts[0].y + pts[1].y) / 2;
      gestureRef.current = {
        type: "pinch",
        startDist: dist,
        startZoom: zoom,
        fx: (mx - pan.x) / zoom,
        fy: (my - pan.y) / zoom,
      };
      return;
    }

    const hit = filter === "none" ? hitTest(px, py) : null;
    if (hit) {
      setSelected(hit.rect);
      gestureRef.current = {
        type: "box",
        rect: hit.rect,
        handle: hit.handle,
        startNx: invX(px),
        startNy: invY(py),
        orig: { ...(hit.rect === "inner" ? inner : outer) },
      };
    } else if (zoom > 1) {
      gestureRef.current = { type: "pan", startX: px, startY: py, startPanX: pan.x, startPanY: pan.y };
    } else {
      gestureRef.current = null;
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { px, py } = localPoint(e);
    if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, { x: px, y: py });
    const g = gestureRef.current;

    if (!g) {
      const hit = filter === "none" ? hitTest(px, py) : null;
      canvas.style.cursor = hit
        ? hit.handle === "move" ? "move" : "pointer"
        : zoom > 1 ? "grab" : filter === "none" ? "crosshair" : "default";
      return;
    }

    if (g.type === "pinch") {
      if (pointersRef.current.size < 2) return;
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const mx = (pts[0].x + pts[1].x) / 2;
      const my = (pts[0].y + pts[1].y) / 2;
      const z2 = clamp((g.startZoom * dist) / g.startDist, ZMIN, ZMAX);
      setZoom(z2);
      setPanClamped(mx - g.fx * z2, my - g.fy * z2, z2, cssW, cssH);
      return;
    }

    if (g.type === "pan") {
      canvas.style.cursor = "grabbing";
      setPanClamped(g.startPanX + (px - g.startX), g.startPanY + (py - g.startY), zoom, cssW, cssH);
      return;
    }

    // box
    const next = resizeRect(g.orig, g.handle, invX(px) - g.startNx, invY(py) - g.startNy);
    if (g.rect === "inner") setInner(next); else setOuter(next);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (canvas) { try { canvas.releasePointerCapture(e.pointerId); } catch {} }
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 0) {
      gestureRef.current = null;
    } else if (gestureRef.current?.type === "pinch") {
      const pt = [...pointersRef.current.values()][0];
      gestureRef.current = zoom > 1
        ? { type: "pan", startX: pt.x, startY: pt.y, startPanX: pan.x, startPanY: pan.y }
        : null;
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomTo(zoom * 1.25, cssW / 2, cssH / 2); return; }
    if (e.key === "-" || e.key === "_") { e.preventDefault(); zoomTo(zoom / 1.25, cssW / 2, cssH / 2); return; }
    if (e.key === "0") { e.preventDefault(); resetView(); return; }
    if (filter !== "none" || !selected) return;
    const step = e.shiftKey ? 0.01 : 0.0025;
    let dx = 0, dy = 0;
    if (e.key === "ArrowLeft") dx = -step;
    else if (e.key === "ArrowRight") dx = step;
    else if (e.key === "ArrowUp") dy = -step;
    else if (e.key === "ArrowDown") dy = step;
    else return;
    e.preventDefault();
    const r = selected === "inner" ? inner : outer;
    const moved = resizeRect(r, "move", dx, dy);
    if (selected === "inner") setInner(moved); else setOuter(moved);
  };

  // ---- view ----
  const title = side === "front" ? "Front" : "Back";

  const statusBadge = (() => {
    switch (status) {
      case "uploading": return <span className="text-cyan-400">Optimizing… {progress}%</span>;
      case "done": return <span className="text-emerald-400">✓ Optimized via ImageKit</span>;
      case "error": return <span className="text-amber-400">Upload failed — using local</span>;
      case "local": return <span className="text-slate-500">Local image</span>;
      default: return null;
    }
  })();

  const seg = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm transition-colors ${
      active
        ? "bg-cyan-600/30 text-cyan-200 ring-1 ring-cyan-500"
        : "bg-slate-800 text-slate-300 hover:bg-slate-700"
    }`;

  return (
    <article className="rounded-2xl border border-slate-700/60 bg-slate-900/60 p-4 shadow-xl">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold">{title}</h2>
        <div className="text-xs">{statusBadge}</div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }}
      />

      <div ref={containerRef} className="w-full">
        {img ? (
          <div className="overflow-hidden rounded-lg border border-slate-700 bg-[#0b111b]">
            <canvas
              ref={canvasRef}
              tabIndex={0}
              className="block w-full touch-none outline-none focus:ring-2 focus:ring-cyan-600/50"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onKeyDown={onKeyDown}
            />
          </div>
        ) : (
          <div
            role="button"
            tabIndex={0}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click(); }}
            onDragEnter={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragOver={(e) => e.preventDefault()}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) handleFile(f);
            }}
            className={`flex w-full cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-14 text-center transition-colors ${
              dragOver ? "border-cyan-500 bg-slate-800/70" : "border-slate-700 bg-slate-800/40 hover:border-cyan-600"
            }`}
          >
            <span className="text-3xl text-cyan-400">⬆</span>
            <span className="mt-2 font-semibold text-slate-200">Drop the {title.toUpperCase()} image here</span>
            <span className="mt-1 text-sm text-slate-400">or click to choose a file</span>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); cameraInputRef.current?.click(); }}
              className="mt-4 rounded-lg border border-slate-600 px-3 py-1.5 text-xs text-slate-300 hover:border-cyan-500"
            >
              📷 Use camera
            </button>
          </div>
        )}
      </div>

      {img && (
        <>
          {/* Zoom */}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button className={btn} onClick={() => zoomTo(zoom / 1.25, cssW / 2, cssH / 2)} aria-label="Zoom out">−</button>
            <span className="w-14 text-center text-sm tabular-nums text-slate-300">{Math.round(zoom * 100)}%</span>
            <button className={btn} onClick={() => zoomTo(zoom * 1.25, cssW / 2, cssH / 2)} aria-label="Zoom in">+</button>
            <button className={btn} onClick={resetView}>Fit</button>
            <span className="text-xs text-slate-500">scroll / pinch to zoom · drag background to pan · arrow keys nudge</span>
          </div>

          {/* Rotation */}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button className={btn} onClick={() => { setQuarter((q) => (q + 3) % 4); resetView(); }}>⟲ 90°</button>
            <button className={btn} onClick={() => { setQuarter((q) => (q + 1) % 4); resetView(); }}>⟳ 90°</button>
            <label className="flex items-center gap-2 text-sm text-slate-300">
              Straighten
              <input type="range" min={-15} max={15} step={0.5} value={fine} onChange={(e) => setFine(parseFloat(e.target.value))} className="w-28" />
              <span className="w-10 tabular-nums text-slate-400">{fine.toFixed(1)}°</span>
            </label>
          </div>

          <div className="mt-2 flex flex-wrap gap-2">
            <button className={btn} onClick={() => { setOuter(DEFAULT_OUTER); setInner(DEFAULT_INNER); }}>Reset lines</button>
            <button className={btn} onClick={() => { setFine(0); setQuarter(0); resetView(); }}>Reset rotation</button>
            <button className={btn} onClick={() => fileInputRef.current?.click()}>Change image</button>
          </div>

          {/* Inspect modes */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-sm text-slate-400">🔍 View:</span>
            {(Object.keys(FILTER_LABELS) as FilterKind[]).map((k) => (
              <button key={k} onClick={() => setFilter(k)} className={seg(filter === k)}>
                {FILTER_LABELS[k]}
              </button>
            ))}
            {filter !== "none" && (
              <label className="ml-1 flex items-center gap-2 text-sm text-slate-300">
                Strength
                <input type="range" min={10} max={100} step={1} value={filterStrength} onChange={(e) => setFilterStrength(parseInt(e.target.value, 10))} className="w-24" />
              </label>
            )}
          </div>

          <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
            <div className="rounded-lg bg-slate-800/60 p-3">
              <dt className="text-xs text-slate-400">Left / Right</dt>
              <dd className="mt-1 font-mono text-base font-bold tabular-nums">{fmt1(centering.leftPct)} / {fmt1(centering.rightPct)}</dd>
            </div>
            <div className="rounded-lg bg-slate-800/60 p-3">
              <dt className="text-xs text-slate-400">Top / Bottom</dt>
              <dd className="mt-1 font-mono text-base font-bold tabular-nums">{fmt1(centering.topPct)} / {fmt1(centering.botPct)}</dd>
            </div>
            <div className="rounded-lg bg-slate-800/60 p-3">
              <dt className="text-xs text-slate-400">Estimate</dt>
              <dd className={`mt-1 text-base font-bold ${grade.color}`}>{grade.grade}</dd>
            </div>
          </dl>
        </>
      )}
    </article>
  );
});

export default CardSlot;
