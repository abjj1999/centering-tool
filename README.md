# Card Centering Tool

Upload the front and back of a trading card, align two overlay boxes to the
card's outer cut and inner frame, and the app measures the **centering** the same
way graders (PSA / BGS / TAG) do — comparing border widths into ratios like
`52 / 48`, where `50 / 50` is perfect. It also gives a PSA-style centering-grade
estimate.

## Features

- **Front + back panels** with drag-and-drop, file picker, and **mobile camera** capture.
- **Dual-rectangle overlay** — cyan = card edge, orange = frame edge — with 8 resize
  handles each, plus drag-to-move.
- **Live centering math**: Left/Right and Top/Bottom ratios + a per-side grade.
- **Overall grade** combining front (strict) and back (looser) tolerances.
- **Straighten / rotate** controls (fine ±15° slider + 90° turns) for crooked photos.
- **Export annotated PNG** of each card.
- **Saved gradings** history (stored locally in your browser).
- **ImageKit optimization**: uploads are served as auto-format/quality, resized
  images. Works without ImageKit too — it falls back to the local file.

## Getting started

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## ImageKit setup (optional)

The app runs fine without ImageKit. To turn on cloud optimization + storage:

1. Create a free account at [imagekit.io](https://imagekit.io) and open
   **Developer options → API keys**.
2. Copy `.env.local.example` to `.env.local` and fill in:
   - `NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY`
   - `NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT`
   - `IMAGEKIT_PRIVATE_KEY` (server-only)
3. Restart `npm run dev`.

The browser fetches short-lived upload credentials from `/api/upload-auth`
(which uses the private key server-side), then uploads directly to ImageKit.

## How it works

- Boxes are stored in canvas-normalized coordinates, so the centering ratios are
  resolution-independent and the overlay stays put when the window resizes.
- Centering math lives in [`lib/centering.ts`](lib/centering.ts); the interactive
  editor is [`components/CardSlot.tsx`](components/CardSlot.tsx).
- The measuring canvas prefers the CORS-enabled ImageKit image when available and
  falls back to the local file, so PNG export is always allowed (never tainted).

## Tech

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · `@imagekit/next`.
