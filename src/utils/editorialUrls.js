/******************************************************************************
 * @fileoverview Canonical Editorial URL & Cover Asset Path Builders
 *
 * Single source of truth for relative paths and trusted absolute URLs across
 * SSR views, JSON-LD, email notifications, reader activity drawer, and future
 * `sitemap.xml` generation (anti-Host Header Injection via `env.appUrl`, CWE-640).
 *****************************************************************************/

const env = require('../config/env');

/**
 * Builds the canonical relative path for a published article page.
 *
 * @param {string} categorySlug - Category URL slug.
 * @param {string} articleSlug - Article URL slug.
 * @param {string} [hash=''] - Optional anchor fragment (with or without leading `#`).
 * @returns {string} Relative path (e.g., `/artigos/ciberseguranca/csp-estrita`).
 */
function buildArticlePath(categorySlug, articleSlug, hash = '') {
    const base = `/artigos/${encodeURIComponent(categorySlug)}/${encodeURIComponent(articleSlug)}`;
    if (!hash) return base;
    const normalizedHash = hash.startsWith('#') ? hash : `#${hash}`;
    return `${base}${normalizedHash}`;
}

/**
 * Builds the trusted absolute canonical URL for a published article page.
 *
 * @param {string} categorySlug - Category URL slug.
 * @param {string} articleSlug - Article URL slug.
 * @param {string} [appUrl=env.appUrl] - Trusted origin base URL.
 * @returns {string} Absolute canonical article URL.
 */
function buildArticleUrl(categorySlug, articleSlug, appUrl = env.appUrl) {
    return `${appUrl}${buildArticlePath(categorySlug, articleSlug)}`;
}

/**
 * Builds the canonical relative path for a category showcase page.
 *
 * @param {string} categorySlug - Category URL slug.
 * @returns {string} Relative path (e.g., `/artigos/engenharia-de-software`).
 */
function buildCategoryPath(categorySlug) {
    return `/artigos/${encodeURIComponent(categorySlug)}`;
}

/**
 * Builds the trusted absolute canonical URL for a category showcase page.
 *
 * @param {string} categorySlug - Category URL slug.
 * @param {string} [appUrl=env.appUrl] - Trusted origin base URL.
 * @returns {string} Absolute canonical category URL.
 */
function buildCategoryUrl(categorySlug, appUrl = env.appUrl) {
    return `${appUrl}${buildCategoryPath(categorySlug)}`;
}

/**
 * Builds the canonical relative path for a tag listing page.
 *
 * @param {string} tagSlug - Tag URL slug.
 * @returns {string} Relative path (e.g., `/artigos/tag/owasp`).
 */
function buildTagPath(tagSlug) {
    return `/artigos/tag/${encodeURIComponent(tagSlug)}`;
}

/**
 * Builds the trusted absolute canonical URL for a tag listing page.
 *
 * @param {string} tagSlug - Tag URL slug.
 * @param {string} [appUrl=env.appUrl] - Trusted origin base URL.
 * @returns {string} Absolute canonical tag URL.
 */
function buildTagUrl(tagSlug, appUrl = env.appUrl) {
    return `${appUrl}${buildTagPath(tagSlug)}`;
}

/**
 * Resolves an article `cover_image` database value into a safe relative asset
 * path, supporting both legacy flat filenames under `/img/` and structured
 * editorial paths under `/content/`.
 *
 * @param {string | null | undefined} coverImage - Stored `articles.cover_image` value.
 * @returns {string | null} Relative image path or `null` when absent.
 */
function buildArticleCoverPath(coverImage) {
    if (typeof coverImage !== 'string') return null;
    const trimmed = coverImage.trim();
    if (!trimmed) return null;

    if (trimmed.startsWith('/content/') || trimmed.startsWith('/img/')) {
        return trimmed;
    }

    return `/img/${encodeURIComponent(trimmed)}`;
}

/**
 * Resolves an article `cover_image` value into a trusted absolute Open Graph /
 * JSON-LD image URL (empty string when absent).
 *
 * @param {string | null | undefined} coverImage - Stored `articles.cover_image` value.
 * @param {string} [appUrl=env.appUrl] - Trusted origin base URL.
 * @returns {string} Absolute cover image URL or `''`.
 */
function buildArticleCoverUrl(coverImage, appUrl = env.appUrl) {
    const relPath = buildArticleCoverPath(coverImage);
    return relPath ? `${appUrl}${relPath}` : '';
}

module.exports = {
    buildArticlePath,
    buildArticleUrl,
    buildCategoryPath,
    buildCategoryUrl,
    buildTagPath,
    buildTagUrl,
    buildArticleCoverPath,
    buildArticleCoverUrl
};
