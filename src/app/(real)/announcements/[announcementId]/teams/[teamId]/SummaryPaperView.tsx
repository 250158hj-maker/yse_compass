"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";

// SC-12 の概要の紙面。サーバーで組んだ 1 ページの PDF（概要集と同じ部品）を、pdfjs でキャンバスに描く。
const MAX_W = 794; // A4 の実寸
const RATIO = 841.89 / 595.28;

const toBytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

export function SummaryPaperView({ data, label }: { data: string; label: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.min(MAX_W, Math.floor(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!width) return;
    let stale = false;
    let destroy: (() => void) | null = null;
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const task = pdfjs.getDocument({ data: toBytes(data) });
      destroy = () => void task.destroy();
      const page = await (await task.promise).getPage(1);
      const viewport = page.getViewport({ scale: (width / 595.28) * (window.devicePixelRatio || 1) });
      const off = document.createElement("canvas");
      off.width = Math.round(viewport.width);
      off.height = Math.round(viewport.height);
      await page.render({ canvas: off, viewport }).promise;
      const canvas = canvasRef.current;
      if (stale || !canvas) return;
      canvas.width = off.width;
      canvas.height = off.height;
      canvas.getContext("2d")!.drawImage(off, 0, 0);
    })().catch(() => {
      if (!stale) setFailed(true);
    });
    return () => {
      stale = true;
      destroy?.();
    };
  }, [data, width]);

  // 小さい画面では字が小さいので、PDF のまま別のタブで開いて拡大できるようにする。
  function openPdf() {
    const url = URL.createObjectURL(new Blob([toBytes(data)], { type: "application/pdf" }));
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  return (
    <div ref={boxRef}>
      {failed ? (
        <p className="text-sm text-slate-500">紙面を表示できませんでした。下の「文字で読む」を開いてください。</p>
      ) : (
        <div className="mx-auto border border-slate-300 bg-white shadow-sm" style={{ width: width || "100%", height: width ? width * RATIO : undefined }}>
          <canvas ref={canvasRef} role="img" aria-label={label} style={{ width: "100%", height: "100%" }} />
        </div>
      )}
      <div className="mt-3 flex justify-end">
        <Button type="button" variant="secondary" onClick={openPdf}>
          PDF で開く
        </Button>
      </div>
    </div>
  );
}
