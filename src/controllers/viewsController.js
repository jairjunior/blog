/******************************************************************************
 * @fileoverview Server-Side Rendered (EJS) Page Views Controller
 *
 * Handles GET requests for public pages, article/category listings, and
 * authentication/account lifecycle views:
 * - Delegates token validation & account activation to `authService`
 * - Enforces OWASP/NIST-aligned verification behavior (renews session cookie
 *   only when already authenticated as the same user; never auto-logs in)
 * - Supports anti-enumeration post-registration display via signed `verifyContext`
 * - Validates route slugs and internal `redirectTo` targets (CWE-601)
 *****************************************************************************/

const env = require('../config/env');
const articleModel = require('../models/articleModel');
const categoryModel = require('../models/categoryModel');
const commentModel = require('../models/commentModel');
const authService = require('../services/authService');
const articleEngagementService = require('../services/articleEngagementService');
const commentService = require('../services/commentService');
const {
    setAuthCookie,
    readVerifyContextCookie,
    clearVerifyContextCookie
} = require('../utils/authUtils');
const { slugSchema, getSafeRedirectTarget, maskEmail } = require('../utils/validators');
const { renderSafeCommentMarkdown, formatCommentDatePt } = require('../utils/commentMarkdown');
const { printConsoleError, printConsoleWarning, printSecurityAudit } = require('../utils/logger');

const HOME_LATEST_ARTICLES_LIMIT = 3;
const ALL_ARTICLES_PAGE_LIMIT = 18;

/**
 * Renders the home page (`GET /`) with the latest published articles.
 */
async function renderHomePage(req, res) {
    try {
        const latestArticles = await articleModel.getLatestArticles(HOME_LATEST_ARTICLES_LIMIT);
        return res.render('index', {
            latestArticles,
            user: res.locals.currentUser,
            currentUrl: req.originalUrl
        });
    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_HOME_PAGE', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/**
 * Renders the general articles index (`GET /artigos`) reusing the category view.
 */
async function renderArticlesPage(req, res) {
    try {
        const articles = await articleModel.getLatestArticles(ALL_ARTICLES_PAGE_LIMIT);
        return res.render('category', {
            articles,
            categoryName: 'Artigos',
            categoryDescription:
                'Todos os artigos do site outOfBounds estarão listados nesta página.',
            user: res.locals.currentUser,
            currentUrl: req.originalUrl
        });
    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_ARTICLES_PAGE', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/**
 * Renders a category listing page (`GET /artigos/:categorySlug`).
 */
async function renderCategoryPage(req, res) {
    const parsedSlug = slugSchema.safeParse(req.params.categorySlug);
    if (!parsedSlug.success) {
        return res.status(404).render('error', {
            statusCode: 404,
            errorTitle: '404: Categoria Fora de Órbita!',
            errorMessage:
                'Não encontramos essa categoria no nosso catálogo. Talvez ela tenha sido renomeada ou nunca tenha existido neste universo.'
        });
    }

    try {
        const categorySlug = parsedSlug.data;
        const category = await categoryModel.getCategoryBySlug(categorySlug);
        if (!category) {
            return res.status(404).render('error', {
                statusCode: 404,
                errorTitle: '404: Categoria Fora de Órbita!',
                errorMessage:
                    'Não encontramos essa categoria no nosso catálogo. Talvez ela tenha sido renomeada ou nunca tenha existido neste universo.'
            });
        }

        const articles = await articleModel.getArticlesByCategory(categorySlug);
        return res.render('category', {
            articles,
            categoryName: category.name,
            categoryDescription: category.description,
            user: res.locals.currentUser,
            currentUrl: req.originalUrl
        });
    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_CATEGORY_PAGE', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/**
 * Renders a single published article page (`GET /artigos/:categorySlug/:articleSlug`).
 */
async function renderArticleBySlugs(req, res) {
    const parsedCategory = slugSchema.safeParse(req.params.categorySlug);
    const parsedArticle = slugSchema.safeParse(req.params.articleSlug);
    if (!parsedCategory.success || !parsedArticle.success) {
        return res.status(404).render('error', {
            statusCode: 404,
            errorTitle: '404: Artigo Perdido no Espaço!',
            errorMessage:
                'O artigo que você procura não foi encontrado neste endereço. Ele pode ter sido movido ou o link contém algum caractere fora do lugar.'
        });
    }

    try {
        const article = await articleModel.getArticleBySlugs(
            parsedCategory.data,
            parsedArticle.data
        );
        if (!article) {
            return res.status(404).render('error', {
                statusCode: 404,
                errorTitle: '404: Artigo Perdido no Espaço!',
                errorMessage:
                    'O artigo que você procura não foi encontrado neste endereço. Ele pode ter sido movido ou o link contém algum caractere fora do lugar.'
            });
        }

        const currentUser = res.locals.currentUser;
        const isVerifiedUser = Boolean(currentUser && currentUser.isVerified === true);

        const rawComments = await commentModel.getComments(article.id);
        const comments = rawComments.map((comment) => {
            const createdInfo = formatCommentDatePt(comment.created_at);
            const updatedInfo = comment.updated_at ? formatCommentDatePt(comment.updated_at) : null;

            const createdMs = new Date(comment.created_at).getTime();
            const updatedMs = comment.updated_at ? new Date(comment.updated_at).getTime() : NaN;
            const isEdited =
                Number.isFinite(createdMs) &&
                Number.isFinite(updatedMs) &&
                updatedMs - createdMs >= 1000;

            const isAuthor =
                isVerifiedUser &&
                comment.user_id !== null &&
                Number(currentUser.id) === Number(comment.user_id);
            const isAdmin = isVerifiedUser && currentUser.role === 'admin';

            return {
                ...comment,
                formatted_content: renderSafeCommentMarkdown(comment.content),
                created_at_formatted: createdInfo.formatted,
                created_at_full: createdInfo.full,
                created_at_iso: createdInfo.iso,
                is_edited: isEdited,
                updated_at_formatted: isEdited && updatedInfo ? updatedInfo.formatted : '',
                updated_at_full: isEdited && updatedInfo ? updatedInfo.full : '',
                updated_at_iso: isEdited && updatedInfo ? updatedInfo.iso : '',
                can_edit: isAuthor,
                can_delete: isAuthor || isAdmin
            };
        });

        let commentLimitReached = false;
        if (isVerifiedUser) {
            const commentPolicy = await commentService.checkCommentCooldown(
                article.id,
                currentUser.id
            );
            commentLimitReached =
                commentPolicy.allowed === false && commentPolicy.reason === 'limit_reached';
        }

        const engagement = await articleEngagementService.getArticleEngagementState(
            article.id,
            isVerifiedUser ? currentUser.id : null
        );

        const canonicalUrl = `${env.appUrl}/artigos/${encodeURIComponent(article.category_slug)}/${encodeURIComponent(article.slug)}`;
        const ogImageUrl = article.cover_image
            ? `${env.appUrl}/img/${encodeURIComponent(article.cover_image)}`
            : '';

        return res.render('article', {
            article,
            comments,
            engagement,
            reactionCatalog: articleEngagementService.REACTION_CATALOG,
            canonicalUrl,
            ogImageUrl,
            commentLimitReached,
            maxCommentsPerArticle: commentService.MAX_COMMENTS_PER_USER_PER_ARTICLE,
            user: res.locals.currentUser,
            currentUrl: req.originalUrl
        });
    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_SINGLE_ARTICLE_PAGE', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/**
 * Renders the static About page (`GET /sobre`).
 */
function renderAboutPage(req, res) {
    return res.render('about', {
        user: res.locals.currentUser,
        currentUrl: req.originalUrl
    });
}

/**
 * Renders the static Contact page (`GET /contato`).
 */
function renderContactPage(req, res) {
    return res.render('contact', {
        user: res.locals.currentUser,
        currentUrl: req.originalUrl
    });
}

/**
 * Renders the Privacy Policy & LGPD page (`GET /privacidade`).
 */
function renderPrivacyPage(req, res) {
    return res.render('privacy', {
        user: res.locals.currentUser,
        currentUrl: req.originalUrl
    });
}

/**
 * Renders the Terms of Use page (`GET /termos`).
 */
function renderTermsPage(req, res) {
    return res.render('terms', {
        user: res.locals.currentUser,
        currentUrl: req.originalUrl
    });
}

/**
 * Renders the Security Policy & Responsible Disclosure page (`GET /seguranca`).
 */
function renderSecurityPage(req, res) {
    return res.render('security', {
        user: res.locals.currentUser,
        currentUrl: req.originalUrl
    });
}

/**
 * Serves the RFC 9116 security disclosure metadata (`GET /.well-known/security.txt`).
 */
function renderSecurityTxt(req, res) {
    const body = [
        `Contact: ${env.appUrl}/contato`,
        'Expires: 2027-12-31T23:59:59.000Z',
        'Preferred-Languages: pt-BR, en',
        `Canonical: ${env.appUrl}/.well-known/security.txt`,
        `Policy: ${env.appUrl}/seguranca`
    ].join('\n');

    res.type('text/plain; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=86400');
    return res.status(200).send(`${body}\n`);
}

/**
 * Renders the registration page (`GET /cadastrar`); redirects authenticated users home.
 */
function renderRegisterPage(_req, res) {
    if (res.locals.currentUser && !res.locals.tokenFailure) {
        return res.redirect('/');
    }
    return res.render('register');
}

/**
 * Renders the login page (`GET /login`), sanitizing the optional `redirectTo`
 * query parameter against Open Redirect attacks (CWE-601).
 */
function renderLoginPage(req, res) {
    if (res.locals.currentUser && !res.locals.tokenFailure) {
        return res.redirect('/');
    }

    const redirectTo = getSafeRedirectTarget(req.query.redirectTo, '/');
    return res.render('login', { redirectTo });
}

/**
 * Renders the password recovery request page (`GET /recuperar-senha`).
 */
function renderForgotPasswordPage(_req, res) {
    if (res.locals.currentUser && !res.locals.tokenFailure) {
        return res.redirect('/');
    }
    return res.render('forgot-password');
}

/**
 * Renders the password reset page (`GET /alterar-senha?resetToken=...`).
 * Validates the reset token via `authService` and returns HTTP 400 + `WARN`
 * when invalid/expired (reserving `ERROR` strictly for internal DB failures).
 */
async function renderResetPasswordPage(req, res) {
    const { resetToken } = req.query;
    if (!resetToken || typeof resetToken !== 'string') {
        return res.redirect('/');
    }

    try {
        const validation = await authService.validatePasswordResetToken(resetToken);

        if (!validation.valid) {
            const detail =
                validation.reason === 'email_mismatch'
                    ? `Email mismatch between token [${maskEmail(validation.tokenEmail)}] and DB [${maskEmail(validation.user.email)}].`
                    : `Reason: [${validation.reason}]`;

            printConsoleWarning(
                'AUTH_WARN_RESET_TOKEN_INVALID',
                `Password reset page token rejected. ${detail}`,
                req
            );

            return res.status(400).render('reset-password', {
                success: false,
                messageEn:
                    'The recovery link is invalid or has already expired.\nPlease submit a new request to recover your password or contact the administrator.',
                messagePt:
                    'O link de recuperação é inválido ou já expirou.\nFaça uma nova solicitação para recuperar a senha.'
            });
        }

        return res.render('reset-password', {
            success: true,
            resetToken,
            email: validation.user.email
        });
    } catch (error) {
        printConsoleError('AUTH_ERROR_RESET_PASSWORD', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/**
 * Renders email confirmation instructions (`GET /informacoes-para-verificar-conta`).
 * Supports both authenticated unverified users and short-lived post-registration
 * `verifyContext` cookies (enabling uniform anti-enumeration after `POST /register`).
 */
function renderAccountVerifyInformationPage(req, res) {
    if (res.locals.currentUser && res.locals.currentUser.isVerified === true) {
        return res.redirect('/');
    }

    const verifyContext = readVerifyContextCookie(req);
    if (req.cookies?.verifyContext) {
        clearVerifyContextCookie(res);
    }

    // Case 1: Authenticated unverified user
    if (res.locals.currentUser && res.locals.tokenFailure !== true) {
        return res.render('account-verify-info', {
            email: res.locals.currentUser.email,
            firstName: res.locals.currentUser.firstName,
            verificationEmailFailed: req.query.error === 'email_failed',
            isFirstVisitAfterRegister: Boolean(verifyContext)
        });
    }

    // Case 2: Unauthenticated visitor immediately following anti-enumeration registration
    if (verifyContext) {
        return res.render('account-verify-info', {
            email: verifyContext.email,
            firstName: verifyContext.firstName,
            verificationEmailFailed: false,
            isFirstVisitAfterRegister: true
        });
    }

    return res.redirect('/login?redirectTo=/informacoes-para-verificar-conta');
}

/**
 * Validates the 24-hour email verification token (`GET /verificar-conta`) and
 * activates the account idempotently.
 *
 * Security (OWASP ASVS V2/V3 & NIST SP 800-63B): renews `authToken` ONLY if
 * the visitor is already authenticated as the same user (`currentUser.id === user.id`);
 * never grants automatic session login from an email link.
 */
async function renderAccountVerifyPage(req, res) {
    const { verificationToken } = req.query;
    if (!verificationToken || typeof verificationToken !== 'string') {
        return res.redirect('/');
    }

    try {
        const result = await authService.verifyAccountByToken(verificationToken);

        if (result.status === 'invalid_token') {
            printConsoleWarning(
                'AUTH_WARN_VERIFICATION_TOKEN_INVALID',
                `Account verification attempted with invalid/expired token. Reason: [${result.error?.message || 'invalid'}]`,
                req
            );
            return res.status(400).render('account-verify', {
                success: false,
                messageEn:
                    'The verification link is invalid or has already expired. Please request a new verification link.',
                messagePt:
                    'O link de verificação é inválido ou já expirou. Solicite um novo link de confirmação para ativar sua conta.'
            });
        }

        if (result.status === 'user_mismatch') {
            printConsoleWarning(
                'AUTH_WARN_VERIFY_USER_NOT_FOUND',
                `Valid verification token points to missing user or mismatched email. Payload ID: [${result.decoded?.userId}]`,
                req
            );
            return res.status(400).render('account-verify', {
                success: false,
                messageEn:
                    'The verification link is invalid or no longer corresponds to an active account.',
                messagePt: 'O link de verificação é inválido ou não corresponde a uma conta ativa.'
            });
        }

        const { user } = result;
        if (result.status === 'verified') {
            printSecurityAudit(
                'AUTH_AUDIT_ACCOUNT_VERIFIED',
                `Account verified successfully. User ID: [${user.id}], Email: [${maskEmail(user.email)}]`,
                req
            );
        } else {
            printConsoleWarning(
                'AUTH_WARN_ACCOUNT_ALREADY_VERIFIED',
                `User ID: [${user.id}], Email: [${maskEmail(user.email)}] is already verified (possible email-scanner prefetch).`,
                req
            );
        }

        // Renew session cookie ONLY if the browser is already logged into this exact account
        const isSameLoggedInUser =
            Boolean(res.locals.currentUser) &&
            res.locals.tokenFailure !== true &&
            res.locals.currentUser.id === user.id;

        if (isSameLoggedInUser) {
            setAuthCookie(res, user);
        }

        return res.render('account-verify', {
            success: true,
            userName: user.first_name,
            sessionRenewed: isSameLoggedInUser
        });
    } catch (error) {
        const event =
            error.stage === 'db_update'
                ? 'AUTH_ERROR_VERIFY_ACCOUNT_DB_UPDATE'
                : 'VIEW_ERROR_VERIFY_ACCOUNT_DB_FETCH';

        printConsoleError(event, error, req);
        return res.status(500).render('account-verify', {
            success: false,
            messageEn:
                'An internal error occurred while verifying your account. Please try again later.',
            messagePt:
                'Ocorreu um erro interno ao verificar sua conta. Tente novamente em alguns instantes.'
        });
    }
}

module.exports = {
    renderRegisterPage,
    renderLoginPage,
    renderHomePage,
    renderArticlesPage,
    renderCategoryPage,
    renderArticleBySlugs,
    renderAboutPage,
    renderContactPage,
    renderPrivacyPage,
    renderTermsPage,
    renderSecurityPage,
    renderSecurityTxt,
    renderForgotPasswordPage,
    renderResetPasswordPage,
    renderAccountVerifyInformationPage,
    renderAccountVerifyPage
};
