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

const contactHoneypot = createHoneypotGuard({
    eventName: 'CONTACT_WARN_ANTIBOT_TRIGGERED',
    status: 200,
    body: {
        success: true,
        messageEn: 'Your message has been sent successfully! I will contact you soon.',
        messagePt: 'Sua mensagem foi enviada com sucesso! Em breve entrarei em contato.'
    }
});

router.post('/', contactLimiter, contactHoneypot, contactController.sendContactMessage);

module.exports = router;
