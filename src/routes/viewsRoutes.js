/******************************************************************************
 * @fileoverview Server-Side Rendered (EJS) Views Routes
 *
 * Maps public GET pages, article/category views, and authentication/verification
 * flows to domain-focused controllers (`publicViewsController`, `authViewsController`).
 * Dedicated strictly to SSR GET rendering; all JSON mutations live under `/api/*`.
 *****************************************************************************/

const express = require('express');
const router = express.Router();
const publicViewsController = require('../controllers/publicViewsController');
const authViewsController = require('../controllers/authViewsController');
const accountController = require('../controllers/accountController');
const { redirectIfAuthenticated } = require('../middlewares/authorizeMiddleware');
const { verifyAccountLinkLimiter } = require('../middlewares/rateLimiters');
const { validateArticleSlugsParam } = require('../middlewares/validateMiddleware');

const { createStaticPageRenderer } = publicViewsController;

// Public editorial, institutional, and compliance GET views
router.get('/', publicViewsController.renderHomePage);
router.get('/sobre', createStaticPageRenderer('about'));
router.get('/contato', createStaticPageRenderer('contact'));
router.get('/privacidade', createStaticPageRenderer('privacy'));
router.get('/termos', createStaticPageRenderer('terms'));
router.get('/seguranca', createStaticPageRenderer('security'));
router.get('/.well-known/security.txt', publicViewsController.renderSecurityTxt);

// Authentication & account lifecycle GET views
router.get('/cadastrar', redirectIfAuthenticated, authViewsController.renderRegisterPage);
router.get('/login', redirectIfAuthenticated, authViewsController.renderLoginPage);
router.get(
    '/recuperar-senha',
    redirectIfAuthenticated,
    authViewsController.renderForgotPasswordPage
);
router.get('/alterar-senha', authViewsController.renderResetPasswordPage);
router.get(
    '/informacoes-para-verificar-conta',
    authViewsController.renderAccountVerifyInformationPage
);
router.get(
    '/verificar-conta',
    verifyAccountLinkLimiter,
    authViewsController.renderAccountVerifyPage
);

// Reader account settings SSR views
router.get('/conta', accountController.redirectToAccountInfo);
router.get('/conta/informacoes', accountController.renderAccountInfoPage);

// Editorial listing, search, tag & reading views (static sub-routes must precede :categorySlug)
router.get('/artigos', publicViewsController.renderArticlesPage);
router.get('/artigos/busca', publicViewsController.renderSearchPage);
router.get('/artigos/tag/:tagSlug', publicViewsController.renderTagPage);
router.get('/artigos/:categorySlug', publicViewsController.renderCategoryPage);
router.get(
    '/artigos/:categorySlug/:articleSlug',
    validateArticleSlugsParam({ mode: 'ssr' }),
    publicViewsController.renderArticleBySlugs
);

module.exports = router;
