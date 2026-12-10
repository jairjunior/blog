/******************************************************************************
 * @fileoverview Root Express Router Aggregator
 *
 * Mounts JSON API routers under `/api/*` and server-side rendered (EJS) view
 * routes under `/`.
 *****************************************************************************/

const express = require('express');
const router = express.Router();

// JSON API routes
router.use('/api/auth', require('./authRoutes'));
router.use('/api/account', require('./accountRoutes'));
router.use('/api/users', require('./usersRoutes'));
router.use('/api/articles', require('./articlesRoutes'));
router.use('/api/comments', require('./commentsRoutes'));
router.use('/api/contact', require('./contactRoutes'));

// Server-side rendered (EJS) view routes
router.use('/', require('./viewsRoutes'));

module.exports = router;
