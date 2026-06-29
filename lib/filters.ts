// Client-side image filters that reveal surface defects on a card photo.
// All run on an offscreen canvas capped to MAX_DIM so they stay fast even while
// the user drags the strength slider.

export type FilterKind = "none" | "highpass" | "edge" | "mono";

export const FILTER_LABELS: Record<FilterKind, string> = {
  none: "Centering",
  highpass: "Surface defects",
  edge: "Scratches / edges",
  mono: "Whitening",
};

const MAX_DIM = 1200;

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

function workCanvas(img: HTMLImageElement) {
  const scale = Math.min(1, MAX_DIM / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  return { canvas, ctx, w, h };
}

/**
 * Returns a processed canvas, or null for "none" / on failure (e.g. a tainted
 * cross-origin image where pixels can't be read).
 */
export function applyFilter(
  img: HTMLImageElement,
  kind: FilterKind,
  strength: number
): HTMLCanvasElement | null {
  if (kind === "none") return null;
  const work = workCanvas(img);
  if (!work) return null;
  const { canvas, ctx, w, h } = work;

  let src: ImageData;
  try {
    src = ctx.getImageData(0, 0, w, h);
  } catch {
    return null; // tainted canvas
  }
  const s = src.data;

  if (kind === "mono") {
    // Grayscale + contrast stretch — exaggerates edge whitening and tone shifts.
    const c = 1 + strength / 40;
    for (let i = 0; i < s.length; i += 4) {
      const lum = 0.299 * s[i] + 0.587 * s[i + 1] + 0.114 * s[i + 2];
      const v = clamp255((lum - 128) * c + 128);
      s[i] = s[i + 1] = s[i + 2] = v;
    }
    ctx.putImageData(src, 0, 0);
    return canvas;
  }

  if (kind === "highpass") {
    // High-pass relief: original minus a blurred copy, amplified. Reveals fine
    // surface texture — scratches, print lines, dimples, dust.
    const blur = document.createElement("canvas");
    blur.width = w;
    blur.height = h;
    const bctx = blur.getContext("2d", { willReadFrequently: true });
    if (!bctx) return null;
    bctx.filter = `blur(${1 + strength / 20}px)`;
    bctx.drawImage(canvas, 0, 0);
    const b = bctx.getImageData(0, 0, w, h).data;

    const amp = 1 + strength / 8;
    const out = ctx.createImageData(w, h);
    const o = out.data;
    for (let i = 0; i < s.length; i += 4) {
      const ls = 0.299 * s[i] + 0.587 * s[i + 1] + 0.114 * s[i + 2];
      const lb = 0.299 * b[i] + 0.587 * b[i + 1] + 0.114 * b[i + 2];
      const v = clamp255(128 + (ls - lb) * amp);
      o[i] = o[i + 1] = o[i + 2] = v;
      o[i + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
    return canvas;
  }

  if (kind === "edge") {
    // Sobel gradient magnitude — outlines scratches, creases, and edge wear.
    const gray = new Float32Array(w * h);
    for (let i = 0, p = 0; i < s.length; i += 4, p++) {
      gray[p] = 0.299 * s[i] + 0.587 * s[i + 1] + 0.114 * s[i + 2];
    }
    const out = ctx.createImageData(w, h);
    const o = out.data;
    const k = strength / 50;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        const tl = gray[idx - w - 1], tc = gray[idx - w], tr = gray[idx - w + 1];
        const ml = gray[idx - 1], mr = gray[idx + 1];
        const bl = gray[idx + w - 1], bc = gray[idx + w], br = gray[idx + w + 1];
        const gx = tr + 2 * mr + br - (tl + 2 * ml + bl);
        const gy = bl + 2 * bc + br - (tl + 2 * tc + tr);
        const mag = clamp255(Math.sqrt(gx * gx + gy * gy) * k);
        const di = idx * 4;
        o[di] = o[di + 1] = o[di + 2] = mag;
        o[di + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
    return canvas;
  }

  return null;
}
