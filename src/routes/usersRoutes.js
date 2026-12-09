/******************************************************************************
 * @fileoverview Users API Routes (`/api/users`)
 *
 * Applies declarative RBAC, anti-IDOR (`requireSelfOrAdmin`), and Zod body
 * validation across all user endpoints.
 *****************************************************************************/

const express = require('express');
const router = express.Router();
const usersController = require('../controllers/usersController');
const {
    requireAuth,
    requireRole,
    requireSelfOrAdmin
} = require('../middlewares/authorizeMiddleware');
const { validateBody } = require('../middlewares/validateMiddleware');
const { updateUserSchema } = require('../utils/validators');

const validateUserUpdateBody = validateBody(updateUserSchema, {
    messageEn: 'Please provide valid profile information.',
    messagePt: 'Por favor, informe dados de perfil válidos.'
});

router.get('/', requireAuth, requireRole('admin'), usersController.getAllUsers);
router.get('/profile', requireAuth, usersController.getProfile);
router.get('/:id', requireAuth, requireSelfOrAdmin('id'), usersController.getUserById);
router.put(
    '/:id',
    requireAuth,
    requireSelfOrAdmin('id'),
    validateUserUpdateBody,
    usersController.updateUser
);

module.exports = router;
