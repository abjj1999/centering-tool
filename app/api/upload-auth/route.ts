import { getUploadAuthParams } from "@imagekit/next/server";

// Returns short-lived upload credentials so the browser can upload directly to
// ImageKit without ever seeing the private key. Returns 501 when unconfigured
// so the client can fall back to local-only mode.
export async function GET() {
  const privateKey = process.env.IMAGEKIT_PRIVATE_KEY;
  const publicKey = process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY;

  if (!privateKey || !publicKey) {
    return Response.json(
      { error: "ImageKit is not configured." },
      { status: 501 }
    );
  }

  try {
    const { token, expire, signature } = getUploadAuthParams({
      privateKey,
      publicKey,
    });
    return Response.json({ token, expire, signature, publicKey });
  } catch {
    return Response.json(
      { error: "Failed to generate upload credentials." },
      { status: 500 }
    );
  }
}
