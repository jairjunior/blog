/******************************************************************************
 * @fileoverview Contact API Routes (`/api/contact`)
 *
 * Enforces the `docs/business-rules.md` rate limit (max 2 messages per IP
 * every 15 minutes) via `contactLimiter` before dispatching to `contactController`.
 *****************************************************************************/

const express = require('express');
const router = express.Router();
const contactController = require('../controllers/contactController');
const { contactLimiter } = require('../middlewares/rateLimiters');

router.post('/', contactLimiter, contactController.sendContactMessage);

module.exports = router;
