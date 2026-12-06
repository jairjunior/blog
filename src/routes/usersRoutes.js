/******************************************************************************
 * @fileoverview Users API Routes (`/api/users`)
 *
 * Applies declarative RBAC and anti-IDOR route guards (`requireAuth`,
 * `requireRole('admin')`, `requireSelfOrAdmin('id')`) across all user endpoints.
 *****************************************************************************/

const express = require('express');
const router = express.Router();
const usersController = require('../controllers/usersController');
const {
    requireAuth,
    requireRole,
    requireSelfOrAdmin
} = require('../middlewares/authorizeMiddleware');

router.get('/', requireAuth, requireRole('admin'), usersController.getAllUsers);
router.get('/profile', requireAuth, usersController.getProfile);
router.get('/:id', requireAuth, requireSelfOrAdmin('id'), usersController.getUserById);
router.put('/:id', requireAuth, requireSelfOrAdmin('id'), usersController.updateUser);

module.exports = router;
