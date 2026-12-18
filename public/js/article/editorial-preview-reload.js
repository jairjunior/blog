/**
 * @fileoverview Dev-only SSE live-reload client for `npm run dev:editorial`.
 * Loaded exclusively when `EDITORIAL_PREVIEW=true` in `development`. Subscribes
 * to `/dev/editorial-reload?slug=<slug>` and reloads the browser tab whenever
 * `drafts/<slug>.html` is saved on disk.
 */

const articleEl = document.querySelector('.single-article');
const previewSlug = articleEl?.dataset.articleSlug || '';

if (previewSlug && typeof window.EventSource === 'function') {
    const source = new window.EventSource(
        `/dev/editorial-reload?slug=${encodeURIComponent(previewSlug)}`
    );

    source.addEventListener('reload', () => {
        source.close();
        window.location.reload();
    });

    window.addEventListener('beforeunload', () => {
        source.close();
    });
}
