/* ************************************************************************** */
/*               CLIENT 6-LEVEL PASSWORD STRENGTH METER TESTS                 */
/* ************************************************************************** */
/* Verifies evaluatePasswordStrength(), backend-aligned isStrongPassword(),   */
/* and live DOM updates / form-reset collapse for initPasswordStrengthMeters. */
/* ************************************************************************** */

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { setupJsdom } = require('../helpers/jsdomEnv');

const STRENGTH_MODULE_URL = pathToFileURL(
    path.resolve(__dirname, '../../public/js/ui/password-strength.js')
).href;
const VALIDATORS_MODULE_URL = pathToFileURL(
    path.resolve(__dirname, '../../public/js/core/validators.js')
).href;

const FORM_HTML = `
<!DOCTYPE html>
<html lang="pt-BR">
<body>
  <form id="testPasswordForm">
    <input id="newPasswordInput" type="password" value="" />
    <div
      id="meterBox"
      class="password-strength hidden"
      data-password-strength-for="newPasswordInput"
      data-level="0"
      data-tone="none"
      aria-hidden="true"
    >
      <div
        class="password-strength-track"
        role="meter"
        aria-label="Força da senha"
        aria-valuemin="0"
        aria-valuemax="6"
        aria-valuenow="0"
      >
        <span class="password-strength-segment" data-filled="false"></span>
        <span class="password-strength-segment" data-filled="false"></span>
        <span class="password-strength-segment" data-filled="false"></span>
        <span class="password-strength-segment" data-filled="false"></span>
        <span class="password-strength-segment" data-filled="false"></span>
        <span class="password-strength-segment" data-filled="false"></span>
      </div>
      <div class="password-strength-meta" role="status" aria-live="polite">
        <span class="password-strength-label"></span>
        <span class="password-strength-hint"></span>
      </div>
    </div>
    <input id="confirmNewPasswordInput" class="form-input" type="password" value="" />
    <p
      id="matchBox"
      class="password-match-feedback hidden"
      data-password-match-for="confirmNewPasswordInput"
      data-password-match-target="newPasswordInput"
      data-state="empty"
      role="status"
      aria-live="polite"
      aria-hidden="true"
    ></p>
  </form>
</body>
</html>`;

describe('client password-strength.js & validators.js — 6-Level Meter & Parity', () => {
    let evaluatePasswordStrength;
    let initPasswordStrengthMeters;
    let initPasswordMatchIndicators;
    let isStrongPassword;
    let dom;
    let cleanup;

    beforeEach(async () => {
        ({ dom, cleanup } = setupJsdom(FORM_HTML));
        ({ evaluatePasswordStrength, initPasswordStrengthMeters, initPasswordMatchIndicators } =
            await import(STRENGTH_MODULE_URL));
        ({ isStrongPassword } = await import(VALIDATORS_MODULE_URL));
    });

    afterEach(() => {
        cleanup();
    });

    it('scores levels 0 through 6 accurately and prevents padded passwords from reaching level 6', () => {
        // Level 0: empty
        const empty = evaluatePasswordStrength('');
        assert.equal(empty.level, 0);
        assert.equal(empty.tone, 'none');
        assert.equal(empty.isValid, false);

        // Level 1: danger (only 1 criterion: lowercase)
        const lvl1 = evaluatePasswordStrength('abc');
        assert.equal(lvl1.level, 1);
        assert.equal(lvl1.tone, 'danger');
        assert.equal(lvl1.label, 'Muito fraca');
        assert.equal(lvl1.isValid, false);

        // Level 2: danger (2 criteria: lowercase + uppercase)
        const lvl2 = evaluatePasswordStrength('Abc');
        assert.equal(lvl2.level, 2);
        assert.equal(lvl2.tone, 'danger');
        assert.equal(lvl2.label, 'Fraca');
        assert.equal(lvl2.isValid, false);

        // Level 3: warning (3 criteria: lowercase + uppercase + digit, missing 8+ & symbol)
        const lvl3 = evaluatePasswordStrength('Abc1');
        assert.equal(lvl3.level, 3);
        assert.equal(lvl3.tone, 'warning');
        assert.equal(lvl3.label, 'Regular');
        assert.match(lvl3.hint, /8\+ caracteres e símbolo/);
        assert.equal(lvl3.isValid, false);

        // Level 4: warning (4 criteria: 8+ + lower + upper + digit, missing symbol)
        const lvl4 = evaluatePasswordStrength('Abcdef12');
        assert.equal(lvl4.level, 4);
        assert.equal(lvl4.tone, 'warning');
        assert.equal(lvl4.label, 'Quase lá');
        assert.equal(lvl4.hint, 'Falta: símbolo.');
        assert.equal(lvl4.isValid, false);

        // Level 5: success (all 5 minimum criteria met, <= 12 chars)
        const lvl5 = evaluatePasswordStrength('Abcdef1!');
        assert.equal(lvl5.level, 5);
        assert.equal(lvl5.tone, 'success');
        assert.equal(lvl5.label, 'Forte');
        assert.equal(lvl5.isValid, true);

        // Padded long password (>12 chars) without rich variety stays at Level 5
        const padded = evaluatePasswordStrength('Aaaaaaaaaaaa1!');
        assert.equal(padded.level, 5);
        assert.equal(padded.tone, 'success');
        assert.equal(padded.isValid, true);

        // Level 6: success (>12 chars + strong variety across classes)
        const lvl6 = evaluatePasswordStrength('Tr4nsform@tive#Teal9');
        assert.equal(lvl6.level, 6);
        assert.equal(lvl6.tone, 'success');
        assert.equal(lvl6.label, 'Muito forte');
        assert.equal(lvl6.isValid, true);
    });

    it('aligns client isStrongPassword() with backend rules (password-manager symbols, 72-byte ceiling, control chars)', () => {
        // Password-manager symbols like ^, +, =, ~, (, ) must be accepted
        assert.equal(isStrongPassword('Strong^Pass+9'), true);
        assert.equal(evaluatePasswordStrength('Strong^Pass+9').level, 6);

        // Spaces alone do not satisfy the symbol requirement
        assert.equal(isStrongPassword('Strong Pass 99'), false);
        assert.equal(evaluatePasswordStrength('Strong Pass 99').level, 4);

        // ASCII control chars are rejected and forced to Level 1
        assert.equal(isStrongPassword('Strong1!\nPass'), false);
        const ctrl = evaluatePasswordStrength('Strong1!\nPass');
        assert.equal(ctrl.level, 1);
        assert.equal(ctrl.tone, 'danger');
        assert.equal(ctrl.isValid, false);

        // > 72 UTF-8 bytes (bcrypt ceiling) is rejected and forced to Level 1
        const oversized = 'Aa1!' + 'é'.repeat(36); // 4 + 72 = 76 bytes
        assert.equal(isStrongPassword(oversized), false);
        const overRes = evaluatePasswordStrength(oversized);
        assert.equal(overRes.level, 1);
        assert.equal(overRes.tone, 'danger');
        assert.match(overRes.hint, /72 bytes/);
    });

    it('updates DOM segments, ARIA meter attributes, visibility on input, and collapses on form reset', () => {
        const { document, Event } = dom.window;
        const form = document.getElementById('testPasswordForm');
        const input = document.getElementById('newPasswordInput');
        const meter = document.getElementById('meterBox');
        const track = meter.querySelector('.password-strength-track');
        const segments = meter.querySelectorAll('.password-strength-segment');
        const label = meter.querySelector('.password-strength-label');
        const hint = meter.querySelector('.password-strength-hint');

        initPasswordStrengthMeters(form);

        // Initially hidden when empty
        assert.equal(meter.classList.contains('hidden'), true);
        assert.equal(meter.getAttribute('aria-hidden'), 'true');

        // Type Level 4 password
        input.value = 'Senha123';
        input.dispatchEvent(new Event('input', { bubbles: true }));

        assert.equal(meter.classList.contains('hidden'), false);
        assert.equal(meter.getAttribute('aria-hidden'), 'false');
        assert.equal(meter.dataset.level, '4');
        assert.equal(meter.dataset.tone, 'warning');
        assert.equal(track.getAttribute('aria-valuenow'), '4');
        assert.equal(label.textContent, 'Quase lá');
        assert.equal(hint.textContent, 'Falta: símbolo.');
        assert.equal(Array.from(segments).filter((s) => s.dataset.filled === 'true').length, 4);

        // Upgrade to Level 6
        input.value = 'Tr4nsform@tive#Teal9';
        input.dispatchEvent(new Event('input', { bubbles: true }));

        assert.equal(meter.dataset.level, '6');
        assert.equal(meter.dataset.tone, 'success');
        assert.equal(label.textContent, 'Muito forte');
        assert.equal(Array.from(segments).filter((s) => s.dataset.filled === 'true').length, 6);

        // Form reset collapses the meter cleanly
        form.reset();
        assert.equal(meter.classList.contains('hidden'), true);
        assert.equal(meter.getAttribute('aria-hidden'), 'true');
        assert.equal(meter.dataset.level, '0');
        assert.equal(Array.from(segments).filter((s) => s.dataset.filled === 'true').length, 0);
    });

    it('shows live confirmation match/mismatch feedback and border state and collapses on reset', () => {
        const { document, Event } = dom.window;
        const form = document.getElementById('testPasswordForm');
        const primary = document.getElementById('newPasswordInput');
        const confirm = document.getElementById('confirmNewPasswordInput');
        const matchBox = document.getElementById('matchBox');

        initPasswordMatchIndicators(form);

        // Hidden while confirmation input is empty
        assert.equal(matchBox.classList.contains('hidden'), true);
        assert.equal(confirm.classList.contains('is-match-valid'), false);
        assert.equal(confirm.classList.contains('is-match-invalid'), false);

        // Primary filled, confirm mismatch
        primary.value = 'Abcdef1!';
        confirm.value = 'Abcdef1?';
        confirm.dispatchEvent(new Event('input', { bubbles: true }));

        assert.equal(matchBox.classList.contains('hidden'), false);
        assert.equal(matchBox.dataset.state, 'invalid');
        assert.equal(matchBox.textContent, 'As senhas não coincidem.');
        assert.equal(confirm.classList.contains('is-match-invalid'), true);
        assert.equal(confirm.classList.contains('is-match-valid'), false);

        // Confirm matches primary
        confirm.value = 'Abcdef1!';
        confirm.dispatchEvent(new Event('input', { bubbles: true }));

        assert.equal(matchBox.dataset.state, 'valid');
        assert.equal(matchBox.textContent, 'As senhas coincidem.');
        assert.equal(confirm.classList.contains('is-match-valid'), true);
        assert.equal(confirm.classList.contains('is-match-invalid'), false);

        // Editing primary while confirm is filled flips back to invalid immediately
        primary.value = 'Abcdef1!X';
        primary.dispatchEvent(new Event('input', { bubbles: true }));

        assert.equal(matchBox.dataset.state, 'invalid');
        assert.equal(confirm.classList.contains('is-match-invalid'), true);

        // Form reset collapses indicator and clears border state
        form.reset();
        assert.equal(matchBox.classList.contains('hidden'), true);
        assert.equal(matchBox.dataset.state, 'empty');
        assert.equal(confirm.classList.contains('is-match-valid'), false);
        assert.equal(confirm.classList.contains('is-match-invalid'), false);
    });
});
