/******************************************************************************
 * @fileoverview Contact Form HTTP Controller (`/api/contact`)
 *
 * Validates visitor contact submissions with `contactSchema` (Zod Zero Trust),
 * dispatches sanitized emails via `emailService.sendContactEmail`, and emits
 * official `CONTACT_AUDIT_*` / `CONTACT_ERROR_*` logs with forensic context.
 *****************************************************************************/

const { sendContactEmail } = require('../services/emailService');
const { contactSchema, maskEmail } = require('../utils/validators');
const { printConsoleError, printSecurityAudit } = require('../utils/logger');

/**
 * Handles `POST /api/contact`.
 * Validates all required fields, trims/normalizes input, and sends the message
 * to the configured site contact recipient.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
async function sendContactMessage(req, res) {
    const parsed = contactSchema.safeParse(req.body);
    if (!parsed.success) {
        const firstField = parsed.error.issues[0]?.path?.[0];
        if (firstField === 'email') {
            return res.status(400).json({
                success: false,
                messageEn: 'Please provide a valid email address.',
                messagePt: 'Por favor, informe um endereço de e-mail válido.'
            });
        }

        return res.status(400).json({
            success: false,
            messageEn: 'Please fill in all required fields within the allowed limits.',
            messagePt: 'Por favor, preencha todos os campos obrigatórios corretamente.'
        });
    }

    const { name, email, subject, message } = parsed.data;

    try {
        await sendContactEmail({ name, email, subject, message });

        printSecurityAudit(
            'CONTACT_AUDIT_MESSAGE_SENT',
            `Contact message sent from [${maskEmail(email)}]`,
            req
        );

        return res.status(200).json({
            success: true,
            messageEn: 'Your message has been sent successfully! I will contact you soon.',
            messagePt: 'Sua mensagem foi enviada com sucesso! Em breve entrarei em contato.'
        });
    } catch (error) {
        printConsoleError('CONTACT_ERROR_SEND_EMAIL', error, req);
        return res.status(500).json({
            success: false,
            messageEn:
                'An error occurred while trying to send your message. Please try again later.',
            messagePt: 'Ocorreu um erro ao tentar enviar sua mensagem. Tente novamente mais tarde.'
        });
    }
}

module.exports = {
    sendContactMessage
};
