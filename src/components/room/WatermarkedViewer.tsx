"use client";

import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui/Button";
import ui from "@/components/ui/ui.module.css";
import { loadPdfjs } from "@/components/viewer/pdfjs";
import v from "@/components/viewer/viewer.module.css";
import { DASH, integer, percent } from "@/lib/format";
import { drawWatermark } from "./watermark-canvas";
import s from "./room.module.css";

/** Canvas pixel budget: keeps sharp rendering under mobile Safari's canvas size limit. */
const MAX_CANVAS_PIXELS = 12_000_000;
/** Portrait pages fit the width up to this many CSS pixels, then scroll: readable, never giant. */
const MAX_PORTRAIT_WIDTH = 920;

type Size = { width: number; height: number };

/**
 * Data room viewer for PDFs and images. Pages and images are drawn to a canvas with the
 * viewer's email burned in as a diagonal watermark; the file is fetched once through the
 * room's audited view route.
 */
export function WatermarkedViewer({
  roomHref,
  src,
  kind,
  label,
  watermark,
  downloadHref,
}: {
  roomHref: string;
  /** The audited view route; it redirects to a short-lived storage URL. */
  src: string;
  kind: "pdf" | "image";
  label: string;
  watermark: string;
  /** Present only when the grant allows downloads. */
  downloadHref: string | null;
}) {
  return (
    <div className={v.shell}>
      <header className={v.bar}>
        <div className={s.viewerHead}>
          <Link href={roomHref} className={s.back} aria-label="Back to the data room">
            <Chevron direction="left" />
            <span>Data room</span>
          </Link>
          <h1 className={s.viewerTitle}>{label}</h1>
        </div>
        <div className={v.barEnd}>
          <span className={v.notice}>Watermarked with your email</span>
          {downloadHref ? (
            <a className={`${ui.btn} ${ui.secondary}`} href={downloadHref}>
              Download
            </a>
          ) : null}
        </div>
      </header>
      {kind === "pdf" ? <PdfView src={src} watermark={watermark} /> : <ImageView src={src} watermark={watermark} label={label} />}
    </div>
  );
}

function useBoxSize(ref: RefObject<HTMLElement | null>): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setSize((prev) => (Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1 ? prev : { width, height }));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/** A canvas sized for the screen's pixel density, within the pixel budget. */
function sizedCanvas(cssWidth: number, cssHeight: number, label: string): { canvas: HTMLCanvasElement; ratio: number } {
  const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, cssWidth * cssHeight)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(cssWidth * ratio);
  canvas.height = Math.floor(cssHeight * ratio);
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", label);
  return { canvas, ratio };
}

// ---------- PDF ----------

type PdfLoad =
  | { status: "loading"; progress: number | null }
  | { status: "ready"; doc: PDFDocumentProxy }
  | { status: "error" };

function PdfView({ src, watermark }: { src: string; watermark: string }) {
  const [load, setLoad] = useState<PdfLoad>({ status: "loading", progress: null });
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState(1);
  const [renderFailed, setRenderFailed] = useState(false);
  const [renderAttempt, setRenderAttempt] = useState(0);
  const [pageText, setPageText] = useState("");
  const scrollerRef = useRef<HTMLElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const size = useBoxSize(scrollerRef);

  const pageCount = load.status === "ready" ? load.doc.numPages : null;

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => Promise<void>) | null = null;
    loadPdfjs()
      .then(async (pdfjs) => {
        if (cancelled) return;
        // One full request: each range request would be a separately logged view.
        const task = pdfjs.getDocument({ url: src, disableRange: true });
        destroy = () => task.destroy();
        task.onProgress = ({ loaded, total }: { loaded: number; total: number }) => {
          if (!cancelled) setLoad({ status: "loading", progress: total > 0 ? Math.min(1, loaded / total) : null });
        };
        const doc = await task.promise;
        if (!cancelled) setLoad({ status: "ready", doc });
      })
      .catch(() => {
        if (!cancelled) setLoad({ status: "error" });
      });
    return () => {
      cancelled = true;
      void destroy?.();
    };
  }, [src, attempt]);

  // Render the page into a fresh canvas, watermark it, then swap it in.
  useEffect(() => {
    if (load.status !== "ready" || size.width === 0 || size.height === 0) return;
    const host = hostRef.current;
    if (!host) return;
    const doc = load.doc;
    let cancelled = false;
    let task: RenderTask | null = null;

    (async () => {
      const pdfPage = await doc.getPage(page);
      if (cancelled) return;
      const base = pdfPage.getViewport({ scale: 1 });
      const fitWidth = size.width / base.width;
      // Slides fit the screen; portrait documents fit the width and scroll.
      const scale =
        base.width > base.height
          ? Math.min(fitWidth, size.height / base.height)
          : Math.min(fitWidth, MAX_PORTRAIT_WIDTH / base.width);
      const { canvas, ratio } = sizedCanvas(
        Math.floor(base.width * scale),
        Math.floor(base.height * scale),
        `Page ${page} of ${doc.numPages}`,
      );
      task = pdfPage.render({ canvas, viewport: pdfPage.getViewport({ scale: scale * ratio }) });
      await task.promise;
      if (cancelled) return;
      drawWatermark(canvas, watermark, ratio);
      host.replaceChildren(canvas);
      setRenderFailed(false);

      const text = await pdfPage.getTextContent();
      if (!cancelled) setPageText(text.items.map((item) => ("str" in item ? item.str : "")).join(" ").trim());
    })().catch(() => {
      // A cancelled render rejects by design; only failures of the current render are shown.
      if (!cancelled) setRenderFailed(true);
    });

    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [load, page, size, renderAttempt, watermark]);

  const goTo = useCallback(
    (target: number) => {
      if (!pageCount) return;
      const next = Math.min(pageCount, Math.max(1, target));
      setPage(next);
      scrollerRef.current?.scrollTo({ top: 0 });
    },
    [pageCount],
  );

  // Arrow keys turn pages (vertical keys keep scrolling the page), except while typing.
  useEffect(() => {
    if (!pageCount) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable='true']")) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      goTo(page + (e.key === "ArrowRight" ? 1 : -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goTo, page, pageCount]);

  return (
    <>
      <main ref={scrollerRef} className={s.scroller} aria-label="Document">
        <div className={s.fitBox}>
          <div ref={hostRef} className={s.surface} />
          {load.status === "loading" ? (
            <div className={v.status} role="status">
              <b>Opening file</b>
              {load.progress != null ? (
                <>
                  <div className={v.progress} aria-hidden="true">
                    <i style={{ width: `${Math.round(load.progress * 100)}%` }} />
                  </div>
                  <span className="num">{percent(load.progress, { ratio: true, digits: 0 })}</span>
                </>
              ) : (
                <span>Connecting…</span>
              )}
            </div>
          ) : null}
          {load.status === "error" || renderFailed ? (
            <div className={v.status} role="alert">
              <b>{load.status === "error" ? "The file didn’t load" : "This page didn’t display"}</b>
              <p>Check your connection, then try again.</p>
              <Button
                variant="secondary"
                onClick={() => {
                  setRenderFailed(false);
                  if (load.status === "error") {
                    setLoad({ status: "loading", progress: null });
                    setAttempt((n) => n + 1);
                  } else {
                    setRenderAttempt((n) => n + 1);
                  }
                }}
              >
                Try again
              </Button>
            </div>
          ) : null}
        </div>
        {pageText ? (
          <section className="visually-hidden" aria-label={`Text on page ${page}`}>
            {pageText}
          </section>
        ) : null}
      </main>

      <nav className={v.controls} aria-label="Pages">
        <div className={v.controlsRow}>
          <button
            type="button"
            className={v.navButton}
            onClick={() => goTo(page - 1)}
            disabled={!pageCount || page <= 1}
            aria-label="Previous page"
          >
            <Chevron direction="left" />
          </button>
          <span className={`${v.indicator} num`} aria-hidden="true">
            {pageCount ? `${integer(page)} / ${integer(pageCount)}` : DASH}
          </span>
          <span className="visually-hidden" aria-live="polite">
            {pageCount ? `Page ${page} of ${pageCount}` : ""}
          </span>
          <button
            type="button"
            className={v.navButton}
            onClick={() => goTo(page + 1)}
            disabled={!pageCount || page >= pageCount}
            aria-label="Next page"
          >
            <Chevron direction="right" />
          </button>
          <span className={v.keys} aria-hidden="true">
            Use ← → to turn pages
          </span>
        </div>
      </nav>
    </>
  );
}

// ---------- image ----------

type ImageLoad = { status: "loading" } | { status: "ready"; image: HTMLImageElement } | { status: "error" };

function ImageView({ src, watermark, label }: { src: string; watermark: string; label: string }) {
  const [load, setLoad] = useState<ImageLoad>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const scrollerRef = useRef<HTMLElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const size = useBoxSize(scrollerRef);

  useEffect(() => {
    let cancelled = false;
    const image = new Image();
    image.decoding = "async";
    image.src = src;
    image.decode().then(
      () => {
        if (!cancelled) setLoad({ status: "ready", image });
      },
      () => {
        if (!cancelled) setLoad({ status: "error" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [src, attempt]);

  // Fit the image inside the screen (never enlarged past its own size) and watermark it.
  useEffect(() => {
    const host = hostRef.current;
    if (load.status !== "ready" || !host || size.width === 0 || size.height === 0) return;
    const { image } = load;
    const scale = Math.min(1, size.width / image.naturalWidth, size.height / image.naturalHeight);
    const { canvas, ratio } = sizedCanvas(
      Math.max(1, Math.floor(image.naturalWidth * scale)),
      Math.max(1, Math.floor(image.naturalHeight * scale)),
      label,
    );
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    drawWatermark(canvas, watermark, ratio);
    host.replaceChildren(canvas);
  }, [load, size, watermark, label]);

  return (
    <main ref={scrollerRef} className={s.scroller} aria-label="Image">
      <div className={s.fitBox} data-centre="true">
        <div ref={hostRef} className={s.surface} />
        {load.status === "loading" ? (
          <div className={v.status} role="status">
            <b>Opening image</b>
            <span>Connecting…</span>
          </div>
        ) : null}
        {load.status === "error" ? (
          <div className={v.status} role="alert">
            <b>The image didn’t load</b>
            <p>Check your connection, then try again.</p>
            <Button
              variant="secondary"
              onClick={() => {
                setLoad({ status: "loading" });
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </Button>
          </div>
        ) : null}
      </div>
    </main>
  );
}

function Chevron({ direction }: { direction: "left" | "right" }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={direction === "left" ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
    </svg>
  );
}
