/******************************************************************************
 * @fileoverview Server-Side Rendered (EJS) Views Routes
 *
 * Maps public GET pages, article/category views, and authentication/verification
 * flows. Applies rate limiting on `/verificar-conta` to protect token/DB lookups.
 * Note: the legacy comment POST route remains mounted temporarily until Step 9
 * migrates comment creation to `/api/articles/:categorySlug/:articleSlug/comments`.
 *****************************************************************************/

const express = require('express');
const router = express.Router();
const viewsController = require('../controllers/viewsController');
const commentsController = require('../controllers/commentsController');
const { verifyAccountLinkLimiter } = require('../middlewares/rateLimiters');

// Public and authentication GET views
router.get('/', viewsController.renderHomePage);
router.get('/sobre', viewsController.renderAboutPage);
router.get('/contato', viewsController.renderContactPage);

router.get('/cadastrar', viewsController.renderRegisterPage);
router.get('/login', viewsController.renderLoginPage);
router.get('/recuperar-senha', viewsController.renderForgotPasswordPage);
router.get('/alterar-senha', viewsController.renderResetPasswordPage);
router.get('/informacoes-para-verificar-conta', viewsController.renderAccountVerifyInformationPage);
router.get('/verificar-conta', verifyAccountLinkLimiter, viewsController.renderAccountVerifyPage);

router.get('/artigos', viewsController.renderArticlesPage);
router.get('/artigos/:categorySlug', viewsController.renderCategoryPage);
router.get('/artigos/:categorySlug/:articleSlug', viewsController.renderArticleBySlugs);

// Temporary legacy route — migrated to `/api/articles/:categorySlug/:articleSlug/comments` in Step 9
router.post('/artigos/:categorySlug/:articleSlug/comments', commentsController.postComment);

module.exports = router;
