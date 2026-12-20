import { useEffect, useRef, useState } from 'react';
import { File } from 'lucide-react';
import type { Resource } from '../api/resources';
import { isTauriRuntime } from '../lib/runtime';
import { localFileUrl } from '../api/resource-uploads';
import { openLocalPdfRange, LOCAL_PDF_OPTIONS } from '../api/local-pdf-range';
import { pdfThumbKey, createLimiter, ThumbnailCache } from '../lib/pdfThumbs';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';

GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

const THUMB_WIDTH = 440;
const limit = createLimiter(2);
const cache = new ThumbnailCache(120);

async function renderFirstPage(resource: Resource): Promise<string> {
  const url = localFileUrl(resource.id);
  if (!url) throw new Error('This PDF has not been copied to this device yet.');
  const controller = new AbortController();
  let rangeError: Error | null = null;
  const transport = await openLocalPdfRange(url, controller.signal, error => { rangeError = error; });
  try {
    if (rangeError) throw rangeError;
    const doc = await getDocument({ range: transport, ...LOCAL_PDF_OPTIONS } as Parameters<typeof getDocument>[0]).promise;
    try {
      const page = await doc.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: THUMB_WIDTH / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      await page.render({ canvas, viewport }).promise;
      return canvas.toDataURL('image/jpeg', 0.82);
    } finally {
      await doc.destroy();
    }
  } finally {
    transport.abort();
    controller.abort();
  }
}

/** Lazy first-page PDF thumbnail for resource cards. Renders only while visible,
 *  only for copies verified on this PC, at most two renders at a time, and
 *  caches the small image per resource revision. Any failure shows the icon. */
export default function ResourcePdfThumb({ resource }: { resource: Resource }) {
  const key = pdfThumbKey(resource.id, resource.updated_at);
  const [src, setSrc] = useState<string | null>(() => cache.get(key) ?? null);
  const [failed, setFailed] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const attempted = useRef<string | null>(null);

  useEffect(() => {
    setSrc(cache.get(key) ?? null);
    setFailed(false);
    attempted.current = null;
  }, [key]);

  useEffect(() => {
    if (src || failed || attempted.current === key) return;
    if (!isTauriRuntime() || resource.local_file_available !== true || resource.kind !== 'file') { setFailed(true); return; }
    const element = host.current;
    const start = () => {
      if (attempted.current === key) return;
      attempted.current = key;
      void limit(() => renderFirstPage(resource))
        .then(dataUrl => { cache.set(key, dataUrl); setSrc(dataUrl); })
        .catch(() => setFailed(true));
    };
    if (!element || typeof IntersectionObserver === 'undefined') { start(); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); start(); }
    }, { rootMargin: '200px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [key, src, failed, resource]);

  return (
    <div ref={host} className="w-full h-full flex items-center justify-center bg-surface-raised overflow-hidden">
      {src
        ? <img src={src} alt="" className="w-full h-full object-cover" />
        : failed
          ? <File size={48} className="text-status-warn" />
          : <File size={48} className="text-status-warn opacity-40" />}
    </div>
  );
}
