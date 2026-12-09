/******************************************************************************
 * @fileoverview Contact API Routes (`/api/contact`)
 *
 * Enforces the `docs/product/business-rules.md` rate limit (max 2 messages per IP
 * every 15 minutes) via `contactLimiter` before dispatching to `contactController`.
 *****************************************************************************/

const express = require('express');
const router = express.Router();
const contactController = require('../controllers/contactController');
const { contactLimiter } = require('../middlewares/rateLimiters');
const { createHoneypotGuard } = require('../middlewares/honeypotMiddleware');
const { CONTACT_SUCCESS_RESPONSE } = require('../utils/publicResponses');

const contactHoneypot = createHoneypotGuard({
    eventName: 'CONTACT_WARN_ANTIBOT_TRIGGERED',
    status: 200,
    body: CONTACT_SUCCESS_RESPONSE
});

router.post('/', contactLimiter, contactHoneypot, contactController.sendContactMessage);

module.exports = router;
