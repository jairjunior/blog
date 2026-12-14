/**
 * @fileoverview Article reading page entry point.
 * Resolves shared article metadata from `.single-article` once and wires
 * TOC scrollspy, bookmarking, reactions, comment timestamps, comment composer,
 * session reauthentication, and inline comment editing/deletion modules.
 */

import { initArticleToc } from './article/toc.js';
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

document.addEventListener('DOMContentLoaded', () => {
    const articleContext = resolveArticleContext();

    formatLocalCommentDates();
    initArticleToc();
    initArticleSaveButton(articleContext);
    initArticleReactions(articleContext);
    initEditedBadgeTooltips();

    let reauthModal = null;

    const composer = initCommentComposer({
        articleApiBase: articleContext.articleApiBase,
        onSessionExpired: (draft, triggerEl) =>
            Boolean(reauthModal?.openWithDraft(draft, triggerEl))
    });

    reauthModal = initReauthModal({
        articleApiBase: articleContext.articleApiBase,
        maxCommentsLimit: composer.maxCommentsLimit,
        returnFocusEl: composer.submitButton,
        onCooldown: composer.startCooldown,
        onLimitReached: composer.applyLimitReachedUI,
        onRetryError: composer.setFeedbackError
    });

    initCommentActions(articleContext);
});
