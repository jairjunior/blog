# 5. Adopt Private WebP Avatar Pipeline and Global Reader Activity Drawer

## Status

Accepted

## Context

Phase 4.4 introduces self-service reader account management (`/conta/informacoes`), custom profile image uploads, built-in preset avatars, LGPD self-service account deletion, and personal activity history (saved articles, reactions, and comments).

Two key architectural tensions shaped this delivery:
- **Untrusted Image Uploads (CWE-434 / CWE-22 / Privacy):** Serving user-uploaded binaries directly from `public/` exposes the application to stored XSS/polyglot payloads, predictable file enumeration, EXIF/GPS metadata leakage, and decompression bombs. At the same time, readers who do not upload a photo should have curated built-in presets (with exclusive presets incentivizing email verification) and a consistent initial-letter fallback across the entire UI.
- **Reader Activity UX Without Route Proliferation:** Creating separate full-page views for saved articles, reactions, and comments adds navigation friction while reading. A single global slide-over drawer accessible from the header dropdown lets verified readers browse, filter, paginate, and manage their saved items, reactions, and comments without leaving the current article.

## Decision

1. **Private Media Storage & Sanitization Pipeline (`multer` + `sharp`):**
   - Store custom uploaded avatars **outside `public/`** in `storage/avatars/` (configurable via `AVATARS_DIR`, gitignored) under unpredictable UUID v4 `.webp` filenames, and track 24 curated `256×256` WebP presets in `storage/avatars/presets/` (11 basic presets for all authenticated users + 13 exclusive presets requiring email verification, enforced server-side).
   - Accept multipart uploads strictly in memory (`multer.memoryStorage()`, 2 MB max, MIME allowlist) and re-encode every image through `sharp` (with input pixel limits against decompression bombs) into a clean `256×256` WebP file, stripping 100% of EXIF/GPS metadata and neutralizing polyglots.
   - Serve managed avatars exclusively via `GET /media/avatars/:filename` with strict allowlist/UUID path-containment validation (CWE-22), `Content-Type: image/webp`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'`, 1-year `immutable` caching for UUID uploads, and 1-day revalidated caching for static presets, while preserving backward-compatible fallback resolution for legacy `/img/profiles/*` records.
2. **Dedicated Account Page + Global Left Slide-Over Activity Drawer:**
   - Consolidate self-service account mutations (avatar management, free name edits, password-gated email updates with verification reset, password changes with security alert emails, and the LGPD Danger Zone protecting `admin` and `authors` accounts) onto `/conta/informacoes`, backed by modular frontend ES modules (`public/js/account/*`) and `/api/account/*`.
   - Expose Saved Articles, My Reactions (defaulting to positive reactions with `Todas` and per-reaction filters), and My Comments via a global left slide-over drawer (`#accountActivityDrawer`) that stays disabled for unverified users, uses inline delete confirmation for comments, and synchronizes open article DOM state immediately on mutations.

## Consequences

- **Positive:** Eliminates untrusted file execution and EXIF privacy leaks in `public/`; enforces tiered preset permissions and LGPD self-deletion atomically in the backend; keeps reader activity management one click away from any page without extra SSR routes; shrinks preset assets dramatically (~158 KB total across 24 WebP avatars).
- **Trade-offs:** Adds two focused production dependencies (`multer` and `sharp`, the latter including native image-processing binaries); local filesystem storage in `storage/avatars/` fits single-node VPS hosting today and will require migrating to S3-compatible object storage if the platform scales horizontally across multiple nodes in the future.
