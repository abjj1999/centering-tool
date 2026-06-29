// Client-safe ImageKit helpers. NEXT_PUBLIC_* vars are inlined at build time.

export const IK_PUBLIC_KEY = process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY ?? "";
export const IK_URL_ENDPOINT = process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT ?? "";

/** True when both public ImageKit values are present, so uploads can happen. */
export const imagekitEnabled = Boolean(IK_PUBLIC_KEY && IK_URL_ENDPOINT);

interface UrlOpts {
  width?: number;
  quality?: number;
}

/**
 * Build an optimized delivery URL from a stored filePath.
 * `f-auto` serves WebP/AVIF where supported; `q-*` controls quality.
 */
export function optimizedUrl(filePath: string, opts: UrlOpts = {}): string {
  if (!IK_URL_ENDPOINT) return filePath;
  const tr = [`q-${opts.quality ?? 85}`, "f-auto"];
  if (opts.width) tr.push(`w-${opts.width}`);
  const base = IK_URL_ENDPOINT.replace(/\/$/, "");
  const path = filePath.startsWith("/") ? filePath : `/${filePath}`;
  return `${base}${path}?tr=${tr.join(",")}`;
}

export interface AuthParams {
  token: string;
  expire: number;
  signature: string;
  publicKey: string;
}
