"use client";

import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { Button } from "@/components/ui/Button";
import ui from "@/components/ui/ui.module.css";
import { DASH, integer, percent } from "@/lib/format";
import { loadPdfjs } from "./pdfjs";
import { ViewTracker } from "./view-tracker";
import { ViewerBrand } from "./ViewerFrame";
import s from "./viewer.module.css";

type Load =
  | { status: "loading"; progress: number | null }
  | { status: "ready"; doc: PDFDocumentProxy }
  | { status: "error" };

/** Canvas pixel budget: keeps sharp rendering under mobile Safari's canvas size limit. */
const MAX_CANVAS_PIXELS = 12_000_000;
const SWIPE_MIN_PX = 48;

/**
 * Public deck viewer: renders one page at a time with pdf.js, fitted to the screen, with
 * button, keyboard (arrows, Page Up/Down, Home, End) and swipe navigation. Time on each
 * page is reported by ViewTracker.
 */
export function DeckViewer({
  slug,
  company,
  allowDownload,
}: {
  slug: string;
  company: string;
  allowDownload: boolean;
}) {
  const [load, setLoad] = useState<Load>({ status: "loading", progress: null });
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [renderFailed, setRenderFailed] = useState(false);
  const [renderAttempt, setRenderAttempt] = useState(0);
  const [pageText, setPageText] = useState("");
  const fitRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const trackerRef = useRef<ViewTracker | null>(null);
  const swipeRef = useRef<{ x: number; y: number } | null>(null);

  const pageCount = load.status === "ready" ? load.doc.numPages : null;

  // Load the document.
  useEffect(() => {
    let cancelled = false;
    let destroy: (() => Promise<void>) | null = null;
    loadPdfjs()
      .then(async (pdfjs) => {
        if (cancelled) return;
        // One full request: each range request would be a separately audited fetch.
        const task = pdfjs.getDocument({ url: `/d/${slug}/file`, disableRange: true });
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
  }, [slug, attempt]);

  // Track viewing time once the deck is on screen. Navigation is off until then, so it starts on page 1.
  const ready = load.status === "ready";
  useEffect(() => {
    if (!ready) return;
    const tracker = new ViewTracker(slug, 1);
    trackerRef.current = tracker;
    tracker.start();
    return () => {
      tracker.stop();
      trackerRef.current = null;
    };
  }, [ready, slug]);

  useEffect(() => {
    trackerRef.current?.setPage(page);
  }, [page]);

  // Measure the space the page can fill.
  useEffect(() => {
    const el = fitRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setSize((prev) =>
        Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1 ? prev : { width, height },
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Render the current page into a fresh canvas, then swap it in, so the old page stays until the new one is ready.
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
      const scale = Math.min(size.width / base.width, size.height / base.height);
      const cssWidth = Math.floor(base.width * scale);
      const cssHeight = Math.floor(base.height * scale);
      const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, cssWidth * cssHeight)));
      const viewport = pdfPage.getViewport({ scale: scale * ratio });

      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", `Page ${page} of ${doc.numPages}`);

      task = pdfPage.render({ canvas, viewport });
      await task.promise;
      if (cancelled) return;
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
  }, [load, page, size, renderAttempt]);

  const goTo = useCallback(
    (target: number) => {
      if (!pageCount) return;
      setPage(Math.min(pageCount, Math.max(1, target)));
    },
    [pageCount],
  );

  // Keyboard navigation anywhere on the page, except while typing in a field.
  useEffect(() => {
    if (!pageCount) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable='true']")) return;
      const target = pageForKey(e.key, page, pageCount);
      if (target === null) return;
      e.preventDefault();
      goTo(target);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goTo, page, pageCount]);

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    swipeRef.current = e.pointerType === "touch" ? { x: e.clientX, y: e.clientY } : null;
  };
  const onPointerUp = (e: PointerEvent<HTMLElement>) => {
    const start = swipeRef.current;
    swipeRef.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > Math.abs(dy) * 1.5) goTo(page + (dx < 0 ? 1 : -1));
  };

  return (
    <div className={s.shell}>
      <header className={s.bar}>
        <ViewerBrand company={company} />
        <div className={s.barEnd}>
          <span className={s.notice}>{company} sees time spent per page</span>
          {allowDownload ? (
            <a className={`${ui.btn} ${ui.secondary}`} href={`/d/${slug}/download`}>
              Download PDF
            </a>
          ) : null}
        </div>
      </header>

      <main className={s.stage} onPointerDown={onPointerDown} onPointerUp={onPointerUp} aria-label="Deck">
        <div ref={fitRef} className={s.fit}>
          <div ref={hostRef} className={s.pageHost} />
          {load.status === "loading" ? (
            <div className={s.status} role="status">
              <b>Opening deck</b>
              {load.progress != null ? (
                <>
                  <div className={s.progress} aria-hidden="true">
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
            <div className={s.status} role="alert">
              <b>{load.status === "error" ? "The deck didn’t load" : "This page didn’t display"}</b>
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

      <nav className={s.controls} aria-label="Pages">
        <div className={s.controlsRow}>
          <button
            type="button"
            className={s.navButton}
            onClick={() => goTo(page - 1)}
            disabled={!pageCount || page <= 1}
            aria-label="Previous page"
          >
            <Chevron direction="left" />
          </button>
          <span className={`${s.indicator} num`} aria-hidden="true">
            {pageCount ? `${integer(page)} / ${integer(pageCount)}` : DASH}
          </span>
          <span className="visually-hidden" aria-live="polite">
            {pageCount ? `Page ${page} of ${pageCount}` : ""}
          </span>
          <button
            type="button"
            className={s.navButton}
            onClick={() => goTo(page + 1)}
            disabled={!pageCount || page >= pageCount}
            aria-label="Next page"
          >
            <Chevron direction="right" />
          </button>
          <span className={s.keys} aria-hidden="true">
            Use ← → to turn pages
          </span>
        </div>
      </nav>
    </div>
  );
}

function pageForKey(key: string, page: number, pageCount: number): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
    case "PageDown":
      return page + 1;
    case "ArrowLeft":
    case "ArrowUp":
    case "PageUp":
      return page - 1;
    case "Home":
      return 1;
    case "End":
      return pageCount;
    default:
      return null;
  }
}

function Chevron({ direction }: { direction: "left" | "right" }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={direction === "left" ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
    </svg>
  );
}
