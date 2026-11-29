import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";

// With cacheComponents on, this handler is prerendered at build time automatically
// (it reads no request data), so no route segment config is needed.

const FOLDER = "gallery"; // public/gallery
const IMAGE = /\.(jpe?g|png|webp|avif|gif)$/i;

export async function GET() {
  let files: string[] = [];
  try {
    files = fs
      .readdirSync(path.join(process.cwd(), "public", FOLDER))
      .filter((f) => IMAGE.test(f))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  } catch {
    // folder missing: return an empty list
  }
  return NextResponse.json(files.map((f) => `/${FOLDER}/${encodeURIComponent(f)}`));
}