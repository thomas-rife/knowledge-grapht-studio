'use client';
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { PDFPageProxy, PDFDocumentLoadingTask, TextLayer } from 'pdfjs-dist';
import pdfPackage from 'pdfjs-dist/package.json';
import type { Material, PdfFocus } from '@/lib/types';
import { getFileUrl } from '@/lib/library';
import { Icon } from '@/components/ui/icon';

type PDFJS = typeof import('pdfjs-dist');
type DocumentView = { engine: PDFJS; pages: PDFPageProxy[] };
const assets = `/pdfjs/${pdfPackage.version}/`;

// Shared by floating Workspace windows and read-only quick previews.
export function WorkspacePDF({ material, focus }: { material: Material; focus: PdfFocus | null }) {
  const [documentView, setDocumentView] = useState<DocumentView | null>(null);
  const [sourceURL, setSourceURL] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [pageInput, setPageInput] = useState('1');
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    let active = true, task: PDFDocumentLoadingTask | undefined;
    setDocumentView(null); setSourceURL(''); setError('');
    void (async () => {
      try {
        // Load the library's native ES module, avoiding Next's wrapping of PDF.js's own bundle.
        const [engine, signedURL]: [PDFJS, string] = await Promise.all([import(/* webpackIgnore: true */ `${assets}pdf.min.mjs`), getFileUrl(material)]);
        if (!active) return;
        setSourceURL(signedURL);
        const response = await fetch(signedURL, { signal: controller.signal });
        if (!response.ok) throw new Error(`PDF download failed (${response.status}).`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (!active) return;
        engine.GlobalWorkerOptions.workerSrc = `${assets}pdf.worker.min.mjs`;
        task = engine.getDocument({ data: bytes, cMapUrl: `${assets}cmaps/`, cMapPacked: true, standardFontDataUrl: `${assets}standard_fonts/`, wasmUrl: `${assets}wasm/`, isEvalSupported: false });
        const pdf = await task.promise;
        const pages = await Promise.all(Array.from({ length: pdf.numPages }, (_, index) => pdf.getPage(index + 1)));
        if (active) setDocumentView({ engine, pages });
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : 'Unable to read this PDF.');
      }
    })();
    return () => { active = false; controller.abort(); void task?.destroy().catch(() => {}); };
  }, [material.id, material.storage_key, attempt]);

  function jump(value: number) {
    if (!documentView || !Number.isFinite(value)) return;
    const page = Math.max(1, Math.min(documentView.pages.length, Math.round(value)));
    setPageInput(String(page));
    const target = scroller.current?.querySelector<HTMLElement>(`[data-pdf-page="${page}"]`);
    if (target) scroller.current?.scrollTo({ top: target.offsetTop - 8 });
  }
  useEffect(() => {
    if (documentView && focus?.materialId === material.id) jump(focus.page);
    // A source citation is an explicit page navigation, not a response to scrolling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentView, focus?.nonce, material.id]);

  return <div className="workspace-pdf" aria-label={`${material.title} PDF reader`}>
    <div className="workspace-pdf-toolbar">
      <form onSubmit={(event) => { event.preventDefault(); jump(Number(pageInput)); }}><label>Page <input aria-label={`Go to page in ${material.title}`} inputMode="numeric" value={pageInput} disabled={!documentView} onChange={(event) => setPageInput(event.target.value)}/></label><span>/ {documentView?.pages.length ?? '—'}</span><button disabled={!documentView} type="submit">Go</button></form>
      <span className="workspace-pdf-fit">Fit width</span>
      <button type="button" className="icon-button" aria-label={`Reload ${material.title} PDF`} title="Reload PDF" onClick={() => setAttempt((value) => value + 1)}><Icon name="restore" size={13}/></button>
      {sourceURL && <a className="icon-button" href={sourceURL} target="_blank" rel="noreferrer" aria-label={`Open ${material.title} PDF in new tab`} title="Open original PDF"><Icon name="external" size={13}/></a>}
    </div>
    {error ? <div className="workspace-pdf-message" role="alert"><strong>Unable to display this PDF</strong><p>{error}</p><button className="secondary-button" onClick={() => setAttempt((value) => value + 1)}>Try again</button></div>
      : !documentView ? <div className="workspace-pdf-message" role="status">Loading PDF…</div>
      : <div className="workspace-pdf-pages" ref={scroller} tabIndex={0} aria-label={`Pages of ${material.title}`}>{documentView.pages.map((page) => <PDFPage key={page.pageNumber} page={page} engine={documentView.engine} scroller={scroller}/>)}</div>}
  </div>;
}

function PDFPage({ page, engine, scroller }: { page: PDFPageProxy; engine: PDFJS; scroller: RefObject<HTMLDivElement | null> }) {
  const host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), text = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false), [width, setWidth] = useState(0), [error, setError] = useState('');
  const natural = page.getViewport({ scale: 1 });
  useEffect(() => {
    if (!host.current) return;
    const intersection = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { root: scroller.current, rootMargin: '600px 0px' });
    const resize = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    intersection.observe(host.current); resize.observe(host.current);
    return () => { intersection.disconnect(); resize.disconnect(); };
  }, [scroller]);
  useEffect(() => {
    if (!canvas.current || !text.current) return;
    const output = canvas.current, textHost = text.current;
    textHost.replaceChildren();
    if (!visible || width < 1) { output.width = 0; output.height = 0; return; }
    let active = true, layer: TextLayer | undefined;
    const viewport = page.getViewport({ scale: width / natural.width });
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const scratch = document.createElement('canvas');
    scratch.width = Math.ceil(viewport.width * pixelRatio); scratch.height = Math.ceil(viewport.height * pixelRatio);
    const render = page.render({ canvas: scratch, viewport, transform: [pixelRatio, 0, 0, pixelRatio, 0, 0] });
    setError('');
    void render.promise.then(async () => {
      if (!active) return;
      output.width = scratch.width; output.height = scratch.height;
      output.getContext('2d')?.drawImage(scratch, 0, 0);
      const content = await page.getTextContent();
      if (!active) return;
      textHost.style.setProperty('--total-scale-factor', String(viewport.scale));
      layer = new engine.TextLayer({ textContentSource: content, container: textHost, viewport });
      await layer.render();
    }).catch((failure) => {
      if (active && failure?.name !== 'RenderingCancelledException') setError('This page could not be rendered. Reload the PDF to retry.');
    }).finally(() => { scratch.width = 0; scratch.height = 0; });
    return () => { active = false; render.cancel(); layer?.cancel(); textHost.replaceChildren(); };
  }, [page, engine, visible, width, natural.width]);
  return <div ref={host} className="workspace-pdf-page" data-pdf-page={page.pageNumber} style={{ aspectRatio: `${natural.width} / ${natural.height}` } as CSSProperties} aria-label={`Page ${page.pageNumber}`}><canvas ref={canvas} aria-hidden="true"/><div ref={text} className="workspace-pdf-text"/>{error && <p className="workspace-pdf-page-error" role="alert">{error}</p>}</div>;
}
