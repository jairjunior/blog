/******************************************************************************
 * @fileoverview Server-Side Rendered (EJS) Views Routes
 *
 * Maps public GET pages, article/category views, and authentication/verification
 * flows. Dedicated strictly to SSR GET rendering; all JSON mutations live under `/api/*`.
 *****************************************************************************/

const express = require('express');
const router = express.Router();
const viewsController = require('../controllers/viewsController');
const { verifyAccountLinkLimiter } = require('../middlewares/rateLimiters');

// Public and authentication GET views
router.get('/', viewsController.renderHomePage);
router.get('/sobre', viewsController.renderAboutPage);
router.get('/contato', viewsController.renderContactPage);
router.get('/privacidade', viewsController.renderPrivacyPage);
router.get('/termos', viewsController.renderTermsPage);
router.get('/seguranca', viewsController.renderSecurityPage);
router.get('/.well-known/security.txt', viewsController.renderSecurityTxt);

router.get('/cadastrar', viewsController.renderRegisterPage);
router.get('/login', viewsController.renderLoginPage);
router.get('/recuperar-senha', viewsController.renderForgotPasswordPage);
router.get('/alterar-senha', viewsController.renderResetPasswordPage);
router.get('/informacoes-para-verificar-conta', viewsController.renderAccountVerifyInformationPage);
router.get('/verificar-conta', verifyAccountLinkLimiter, viewsController.renderAccountVerifyPage);

router.get('/artigos', viewsController.renderArticlesPage);
router.get('/artigos/:categorySlug', viewsController.renderCategoryPage);
router.get('/artigos/:categorySlug/:articleSlug', viewsController.renderArticleBySlugs);

module.exports = router;
