import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(import.meta.url);
const {
  createCanvas,
  DOMMatrix,
  ImageData,
  Path2D,
} = require("@napi-rs/canvas");
Object.assign(globalThis, { DOMMatrix, ImageData, Path2D });
const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
const [input, output, mode] = process.argv.slice(2);
if (!input || !output)
  throw new Error("PDF input and output directory are required.");
await mkdir(output, { recursive: true, mode: 0o700 });
const pdfRoot = path.dirname(require.resolve("pdfjs-dist/package.json"));
const pdf = await getDocument({
  data: new Uint8Array(await readFile(input)),
  useSystemFonts: true,
  isEvalSupported: false,
  standardFontDataUrl: path.join(pdfRoot, "standard_fonts/"),
}).promise;
try {
  if (pdf.numPages > 120)
    throw new Error(
      "Choose a PDF with at most 120 pages for this first version.",
    );
  const pages = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number);
    const content = await page.getTextContent();
    const text = content.items
      .filter((item) => "str" in item)
      .map((item) => item.str + (item.hasEOL ? "\n" : " "))
      .join("")
      .trim();
    const operators = mode === "text" ? null : await page.getOperatorList();
    const visualOperations = new Set([
      OPS.paintImageXObject,
      OPS.paintInlineImageXObject,
      OPS.shadingFill,
      OPS.constructPath,
    ]);
    const hasVisualContent = operators?.fnArray.some((operation) =>
      visualOperations.has(operation),
    );
    let image;
    if (
      mode !== "text" &&
      (mode === "annotated" || text.length < 40 || hasVisualContent)
    ) {
      const viewport = page.getViewport({
        scale: Math.min(2, 1400 / page.getViewport({ scale: 1 }).width),
      });
      const canvas = createCanvas(
        Math.ceil(viewport.width),
        Math.ceil(viewport.height),
      );
      await page.render({
        canvasContext: canvas.getContext("2d"),
        canvas,
        viewport,
      }).promise;
      image = `page-${number}.jpg`;
      await writeFile(
        path.join(output, image),
        canvas.toBuffer("image/jpeg", 82),
        { mode: 0o600 },
      );
    }
    pages.push({ page: number, text, image });
    page.cleanup();
  }
  await writeFile(path.join(output, "pages.json"), JSON.stringify(pages), {
    mode: 0o600,
  });
} finally {
  await pdf.destroy();
}
