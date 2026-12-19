/**
 * @fileoverview Article reading page entry point.
 * Resolves shared article metadata from `.single-article` once and wires
 * TOC scrollspy, bookmarking, reactions, comment timestamps, comment composer,
 * session reauthentication, and inline comment editing/deletion modules.
 */

import { initArticleToc } from './article/toc.js';
import { initEditorialTips } from './article/editorial-tips.js';
import { initCodeIdeComponents } from './components/code-ide.js';
import { initArticleSaveButton, initArticleReactions } from './article/engagement.js';
import { formatLocalCommentDates, initEditedBadgeTooltips } from './article/comment-dates.js';
import { initCommentComposer } from './article/comment-composer.js';
import { initReauthModal } from './article/comment-reauth.js';
import { initCommentActions } from './article/comment-actions.js';

/**
 * Extracts normalized article routing and authentication metadata from the
 * `.single-article` root container.
 *
 * @returns {{ categorySlug: string, articleSlug: string, articleApiBase: string, authState: string, loginUrl: string }}
 */
function resolveArticleContext() {
    const articleEl = document.querySelector('.single-article');
    const categorySlug = articleEl?.dataset.categorySlug || '';
    const articleSlug = articleEl?.dataset.articleSlug || '';

    const articleApiBase =
        categorySlug && articleSlug
            ? `/api/articles/${encodeURIComponent(categorySlug)}/${encodeURIComponent(articleSlug)}`
            : window.location.pathname
                  .replace(/\/+$/, '')
                  .replace(/^\/artigos\//, '/api/articles/');

    return {
        categorySlug,
        articleSlug,
        articleApiBase,
        authState: articleEl?.dataset.authState || 'guest',
        loginUrl: articleEl?.dataset.loginUrl || '/login'
    };
}

/**
 * Makes horizontally scrollable code blocks and table wrappers keyboard-focusable
 * (WCAG 2.1.1) so keyboard-only users can scroll wide technical content.
 */
function initKeyboardScrollRegions() {
    const body = document.querySelector('.article-body');
    if (!body) return;

    body.querySelectorAll('pre').forEach((pre) => {
        if (!pre.hasAttribute('tabindex')) {
            pre.setAttribute('tabindex', '0');
            pre.setAttribute('role', 'region');
            pre.setAttribute('aria-label', 'Bloco de código rolável');
        }
    });

    body.querySelectorAll('.article-table-wrapper').forEach((wrapper) => {
        if (!wrapper.hasAttribute('tabindex')) {
            wrapper.setAttribute('tabindex', '0');
            wrapper.setAttribute('role', 'region');
            wrapper.setAttribute('aria-label', 'Tabela rolável');
        }
    });
}

document.addEventListener('DOMContentLoaded', () => {
    const articleContext = resolveArticleContext();

    initKeyboardScrollRegions();
    initEditorialTips();
    initCodeIdeComponents();
    formatLocalCommentDates();
    initArticleToc();
    initArticleSaveButton(articleContext);
    initArticleReactions(articleContext);
    initEditedBadgeTooltips();

    const reauthPrompt = initReauthModal();
    initCommentComposer({
        articleApiBase: articleContext.articleApiBase,
        requestReauthentication: reauthPrompt.requestReauthentication
    });

    initCommentActions(articleContext);
});
