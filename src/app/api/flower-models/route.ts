import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';

export const dynamic = 'force-dynamic';

/**
 * Lists GLB files actually present in `public/models/flowers/` so the client
 * only invokes `useGLTF` for models that exist (avoiding 404s and error overlays).
 */
export async function GET() {
  try {
    const dir = path.join(process.cwd(), 'public', 'models', 'flowers');
    if (!fs.existsSync(dir)) {
      return NextResponse.json({ available: [] });
    }
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith('.glb'))
      .map((f) => `/models/flowers/${f}`);
    return NextResponse.json({ available: files });
  } catch {
    return NextResponse.json({ available: [] });
  }
}
