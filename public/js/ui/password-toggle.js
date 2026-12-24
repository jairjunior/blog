/**
 * @fileoverview Accessible password visibility toggle controller.
 * Synchronizes input type ("password" / "text"), SVG icon nodes via DOM APIs
 * (zero `innerHTML`), `aria-label`, `title`, and `aria-pressed` state across
 * all `.password-wrapper` groups.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const OPEN_EYE_PATH =
    'M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z';

const CLOSED_EYE_PATH =
    'M20 9C20 9 19.6797 9.66735 19 10.5144M12 14C10.392 14 9.04786 13.5878 7.94861 13M12 14C13.608 14 14.9521 13.5878 16.0514 13M12 14V17.5M4 9C4 9 4.35367 9.73682 5.10628 10.6448M7.94861 13L5 16M7.94861 13C6.6892 12.3266 5.75124 11.4228 5.10628 10.6448M16.0514 13L18.5 16M16.0514 13C17.3818 12.2887 18.3535 11.3202 19 10.5144M5.10628 10.6448L2 12M19 10.5144L22 12';

/* ==========================================================================
 * SVG Icon Builder
 * ========================================================================== */

/**
 * Builds the open-eye or closed-eye SVG element safely via DOM APIs.
 *
 * @param {boolean} isPasswordVisible - Whether password text is currently shown.
 * @returns {SVGSVGElement}
 */
function createToggleEyeIcon(isPasswordVisible, doc = document) {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');

    const path = doc.createElementNS(SVG_NS, 'path');
    if (isPasswordVisible) {
        path.setAttribute('d', OPEN_EYE_PATH);
    } else {
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        path.setAttribute('d', CLOSED_EYE_PATH);
    }

    svg.appendChild(path);
    return svg;
}

/* ==========================================================================
 * Public Initializer
 * ========================================================================== */

/**
 * Binds click listeners idempotently to password toggle buttons inside
 * `.password-wrapper` containers within the given DOM root.
 *
 * @param {Document | HTMLElement} [root=document] - Root container to query.
 * @returns {{ destroy: () => void }} Cleanup handle that aborts bound listeners.
 */
export function initPasswordVisibilityToggles(root = document) {
    const AbortControllerCtor =
        (typeof window !== 'undefined' && window.AbortController) || AbortController;
    const controller = new AbortControllerCtor();
    const passwordGroups = root.querySelectorAll('div.password-wrapper');
    const boundButtons = [];

    passwordGroups.forEach((passwordGroup) => {
        const inputElement = passwordGroup.querySelector(
            'input[type="password"], input[type="text"]'
        );
        const toggleBtn = passwordGroup.querySelector('button.btn-toggle-password');
        if (!inputElement || !toggleBtn || toggleBtn.dataset.toggleBound === 'true') return;

        toggleBtn.dataset.toggleBound = 'true';
        boundButtons.push(toggleBtn);

        // Ensure screen readers have an explicit initial toggle state before interaction
        if (!toggleBtn.hasAttribute('aria-pressed')) {
            toggleBtn.setAttribute('aria-pressed', 'false');
        }

        toggleBtn.addEventListener(
            'click',
            () => {
                const willShowPassword = inputElement.type === 'password';
                inputElement.type = willShowPassword ? 'text' : 'password';
                toggleBtn.replaceChildren(
                    createToggleEyeIcon(willShowPassword, toggleBtn.ownerDocument || document)
                );

                const label = willShowPassword ? 'Ocultar senha' : 'Visualizar senha';
                toggleBtn.setAttribute('aria-label', label);
                toggleBtn.setAttribute('title', label);
                toggleBtn.setAttribute('aria-pressed', String(willShowPassword));
            },
            { signal: controller.signal }
        );
    });

    return {
        destroy: () => {
            controller.abort();
            boundButtons.forEach((btn) => {
                delete btn.dataset.toggleBound;
            });
        }
    };
}
