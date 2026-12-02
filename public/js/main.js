/******************************************************************************
 * NAVEGAÇÃO GLOBAL, BUSCA E MENU DE CONTA
 * Inicialização centralizada e desacoplada dos componentes de header.ejs:
 * gaveta mobile, dock de categorias, tooltips de auth, dropdown de perfil e
 * modal global de pesquisa.
 *****************************************************************************/

import { createModalController } from './ui/modal.js';


/*---------------------------------------------------------------------------*/
/* Ponto de entrada e orquestração entre os componentes do cabeçalho          */
/*---------------------------------------------------------------------------*/
document.addEventListener('DOMContentLoaded', () => {
    const DESKTOP_BREAKPOINT = 1032;
    const EXPANDED_AUTH_BTN_BREAKPOINT = 1350;
    const desktopMediaQuery = window.matchMedia(`(min-width: ${DESKTOP_BREAKPOINT}px)`);
    const expandedAuthBtnMediaQuery = window.matchMedia(`(min-width: ${EXPANDED_AUTH_BTN_BREAKPOINT}px)`);

    const profileController = initProfileDropdown();
    const searchModalController = initSearchModal({
        onBeforeOpen: () => profileController.close()
    });

    initHeaderNavigation(desktopMediaQuery, {
        isSearchModalOpen: () => searchModalController.isOpen(),
        onBeforeOpenDrawer: () => profileController.close()
    });
    initAuthButtonsTooltip(expandedAuthBtnMediaQuery);
    highlightActiveCategory();
});


/*---------------------------------------------------------------------------*/
/* Navegação principal (#mainNavBar), acordeão mobile e dock de categorias    */
/*---------------------------------------------------------------------------*/
/**
 * Configura a gaveta lateral mobile, o sub-menu acordeão de Artigos, a dock de
 * categorias e o gerenciamento de foco/inert do conteúdo principal da página.
 *
 * @param {MediaQueryList} desktopMediaQuery - Media query do breakpoint desktop (>= 1032px).
 * @param {object} [callbacks] - Integrações desacopladas com perfil e modal de busca.
 * @param {() => boolean} [callbacks.isSearchModalOpen] - Indica se o modal de busca está aberto.
 * @param {() => void} [callbacks.onBeforeOpenDrawer] - Callback disparado ao abrir a gaveta mobile.
 */
function initHeaderNavigation(
    desktopMediaQuery,
    { isSearchModalOpen = () => false, onBeforeOpenDrawer = () => {} } = {}
) {
    const mainNavBar = document.getElementById('mainNavBar');
    const burgerButton = document.getElementById('burgerButton');
    const articlesToggleButton = document.getElementById('articlesToggleButton');
    const mobileArticlesSubmenu = document.getElementById('mobileArticlesSubmenu');
    const articlesChevron = articlesToggleButton?.querySelector('.main-navbar-button-chevron');

    const categoryDock = document.getElementById('categoryDock');
    const categoryNavbar = document.getElementById('categoryNavbar');
    const categoryNavbarContent = document.getElementById('categoryNavbarContent');
    const categoryToggleBtn = document.getElementById('categoryToggleBtn');

    const inertTargets = document.querySelectorAll('[data-drawer-inert-target]');
    const mainElement = document.querySelector('main');
    const footerElement = document.querySelector('footer.site-footer');

    if (!mainNavBar || !burgerButton || !articlesToggleButton) return;

    /** Retorna o primeiro elemento focalizável visível dentro da gaveta mobile. */
    const getFirstDrawerFocusable = () => {
        return mainNavBar.querySelector('a[href], button:not([disabled]), input:not([disabled])');
    };

    /** Aplica/remove blur(2px) e atributo inert em <main> e <footer>. */
    const setPageContentLocked = (isLocked) => {
        const effectiveInert = isLocked || isSearchModalOpen();

        if (mainElement) {
            mainElement.inert = effectiveInert;
            mainElement.classList.toggle('is-blurred', isLocked);
        }
        if (footerElement) {
            footerElement.inert = effectiveInert;
            footerElement.classList.toggle('is-blurred', isLocked);
        }
    };

    /** Controla o sub-menu acordeão de Artigos dentro da gaveta lateral (mobile). */
    const setMobileSubmenuState = (shouldOpen) => {
        if (!mobileArticlesSubmenu) return;

        mobileArticlesSubmenu.hidden = !shouldOpen;
        mobileArticlesSubmenu.inert = !shouldOpen;

        if (!desktopMediaQuery.matches) {
            articlesToggleButton.setAttribute('aria-expanded', String(shouldOpen));
            if (articlesChevron) {
                articlesChevron.classList.toggle('rotate-upwards', shouldOpen);
            }
        }
    };

    /** Controla abertura/fechamento da dock de categorias (#categoryDock). */
    const setCategoryDockState = (shouldOpen, { restoreFocus = false } = {}) => {
        if (!categoryDock || !categoryNavbar || !categoryNavbarContent) return;

        categoryDock.classList.toggle('is-open', shouldOpen);
        categoryNavbarContent.inert = !shouldOpen;

        if (categoryToggleBtn) {
            const label = shouldOpen ? 'Fechar menu de categorias' : 'Abrir menu de categorias';
            categoryToggleBtn.setAttribute('aria-expanded', String(shouldOpen));
            categoryToggleBtn.setAttribute('aria-label', label);
            categoryToggleBtn.setAttribute('title', label);
        }

        // No desktop, o botão Artigos é o controlador principal da dock
        if (desktopMediaQuery.matches) {
            articlesToggleButton.setAttribute('aria-expanded', String(shouldOpen));
            if (articlesChevron) {
                articlesChevron.classList.toggle('rotate-upwards', shouldOpen);
            }
        }

        const isDrawerOpen = mainNavBar.classList.contains('is-open');
        setPageContentLocked(shouldOpen || isDrawerOpen);

        if (shouldOpen) {
            const firstCategoryLink = categoryNavbarContent.querySelector('a[href]');
            if (firstCategoryLink) firstCategoryLink.focus();
        } else if (restoreFocus) {
            if (desktopMediaQuery.matches) {
                articlesToggleButton.focus();
            } else if (categoryToggleBtn) {
                categoryToggleBtn.focus();
            }
        }
    };

    /** Controla abertura/fechamento da gaveta lateral mobile (#mainNavBar). */
    const setMobileDrawerState = (shouldOpen, { restoreFocus = true } = {}) => {
        if (desktopMediaQuery.matches && shouldOpen) return;

        if (shouldOpen && categoryDock?.classList.contains('is-open')) {
            setCategoryDockState(false);
        }
        if (shouldOpen) {
            onBeforeOpenDrawer();
        }

        mainNavBar.classList.toggle('is-open', shouldOpen);
        mainNavBar.inert = desktopMediaQuery.matches ? false : !shouldOpen;

        inertTargets.forEach((element) => {
            element.inert = !desktopMediaQuery.matches && shouldOpen;
        });

        const isDockOpen = Boolean(categoryDock?.classList.contains('is-open'));
        setPageContentLocked(shouldOpen || isDockOpen);
        document.body.classList.toggle('drawer-open', shouldOpen);

        burgerButton.classList.toggle('is-open', shouldOpen);
        const burgerLabel = shouldOpen ? 'Fechar menu principal' : 'Abrir menu principal';
        burgerButton.setAttribute('aria-label', burgerLabel);
        burgerButton.setAttribute('title', burgerLabel);
        burgerButton.setAttribute('aria-expanded', String(shouldOpen));

        if (!shouldOpen) {
            setMobileSubmenuState(false);
        }

        if (shouldOpen) {
            const firstFocusable = getFirstDrawerFocusable();
            if (firstFocusable) firstFocusable.focus();
        } else if (restoreFocus && !desktopMediaQuery.matches) {
            burgerButton.focus();
        }
    };

    /** Sincroniza acessibilidade (inert / aria-controls) ao carregar ou cruzar 1032px. */
    const syncViewportState = () => {
        const isDesktop = desktopMediaQuery.matches;

        setMobileDrawerState(false, { restoreFocus: false });
        setCategoryDockState(false);
        setMobileSubmenuState(false);

        if (isDesktop) {
            mainNavBar.inert = false;
            if (!isSearchModalOpen()) {
                inertTargets.forEach((element) => {
                    element.inert = false;
                });
            }
            if (categoryToggleBtn) categoryToggleBtn.inert = true;
            articlesToggleButton.setAttribute('aria-controls', 'categoryNavbar');
            articlesToggleButton.setAttribute('aria-expanded', 'false');
        } else {
            mainNavBar.inert = true;
            if (categoryToggleBtn) categoryToggleBtn.inert = false;
            articlesToggleButton.setAttribute('aria-controls', 'mobileArticlesSubmenu');
            articlesToggleButton.setAttribute('aria-expanded', 'false');
        }

        if (categoryNavbarContent) {
            categoryNavbarContent.inert = true;
        }
        if (mobileArticlesSubmenu) {
            mobileArticlesSubmenu.inert = true;
        }
    };

    syncViewportState();
    desktopMediaQuery.addEventListener('change', syncViewportState);

    burgerButton.addEventListener('click', (event) => {
        event.stopPropagation();
        const isCurrentlyOpen = mainNavBar.classList.contains('is-open');
        setMobileDrawerState(!isCurrentlyOpen, { restoreFocus: isCurrentlyOpen });
    });

    articlesToggleButton.addEventListener('click', (event) => {
        event.stopPropagation();

        if (desktopMediaQuery.matches) {
            const isDockOpen = Boolean(categoryDock?.classList.contains('is-open'));
            setCategoryDockState(!isDockOpen, { restoreFocus: isDockOpen });
        } else if (mobileArticlesSubmenu) {
            const isSubmenuOpen = !mobileArticlesSubmenu.hidden;
            setMobileSubmenuState(!isSubmenuOpen);
        }
    });

    if (categoryToggleBtn && categoryDock) {
        categoryToggleBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            if (desktopMediaQuery.matches) return;

            const isDockOpen = categoryDock.classList.contains('is-open');
            setCategoryDockState(!isDockOpen, { restoreFocus: isDockOpen });
        });
    }

    document.addEventListener('click', (event) => {
        if (!desktopMediaQuery.matches && mainNavBar.classList.contains('is-open')) {
            if (!mainNavBar.contains(event.target) && !burgerButton.contains(event.target)) {
                setMobileDrawerState(false, { restoreFocus: false });
            }
        }

        if (categoryDock?.classList.contains('is-open')) {
            const clickedInsideDock = categoryDock.contains(event.target);
            const clickedArticlesBtn = articlesToggleButton.contains(event.target);
            if (!clickedInsideDock && !clickedArticlesBtn) {
                setCategoryDockState(false, { restoreFocus: false });
            }
        }
    });

    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;

        if (!desktopMediaQuery.matches && mainNavBar.classList.contains('is-open')) {
            setMobileDrawerState(false, { restoreFocus: true });
            return;
        }

        if (categoryDock?.classList.contains('is-open')) {
            setCategoryDockState(false, { restoreFocus: true });
        }
    });
}


/*---------------------------------------------------------------------------*/
/* Gerencia tooltips dos botões Criar Conta e Entrar conforme o viewport      */
/*---------------------------------------------------------------------------*/
/**
 * Remove o atributo title quando o rótulo textual já está visível (>= 1350px)
 * e o restaura no modo compacto de ícones (< 1350px).
 *
 * @param {MediaQueryList} expandedAuthBtnMediaQuery - Media query do breakpoint >= 1350px.
 */
function initAuthButtonsTooltip(expandedAuthBtnMediaQuery) {
    const authButtons = [
        document.getElementById('topCreateAccountBtn'),
        document.getElementById('topLoginBtn')
    ].filter(Boolean);

    if (authButtons.length === 0) return;

    /** Sincroniza o atributo title de cada botão de autenticação com o viewport. */
    const syncAuthTooltips = () => {
        const isExpanded = expandedAuthBtnMediaQuery.matches;

        authButtons.forEach((button) => {
            const compactTitle = button.dataset.compactTitle || button.getAttribute('title');
            if (!compactTitle) return;

            if (isExpanded) {
                button.removeAttribute('title');
            } else {
                button.setAttribute('title', compactTitle);
            }
        });
    };

    syncAuthTooltips();
    expandedAuthBtnMediaQuery.addEventListener('change', syncAuthTooltips);
}


/*---------------------------------------------------------------------------*/
/* Modal de busca global (#searchModal)                                       */
/*---------------------------------------------------------------------------*/
/**
 * Inicializa o controlador do modal global de pesquisa usando o módulo de UI.
 *
 * @param {object} [options] - Callbacks de coordenação do cabeçalho.
 * @param {() => void} [options.onBeforeOpen] - Executado imediatamente antes de abrir o modal.
 * @returns {{ isOpen: () => boolean }} API mínima para consulta de estado.
 */
function initSearchModal({ onBeforeOpen = () => {} } = {}) {
    const searchTriggers = [
        document.getElementById('topSearchBtnLoggedUser'),
        document.getElementById('topSearchBtnNoUser')
    ].filter(Boolean);

    const searchModal = document.getElementById('searchModal');
    const searchCloseBtn = document.getElementById('searchCloseBtn');
    const searchModalInput = document.getElementById('searchModalInput');

    if (searchTriggers.length === 0 || !searchModal) {
        return { isOpen: () => false };
    }

    const syncTriggerExpanded = (isExpanded) => {
        searchTriggers.forEach((btn) => {
            btn.setAttribute('aria-expanded', String(isExpanded));
        });
    };

    const modalController = createModalController({
        modalEl: searchModal,
        openClass: 'is-open',
        initialFocusEl: searchModalInput,
        focusDelayMs: 80,
        onOpen: () => {
            onBeforeOpen();
            syncTriggerExpanded(true);
        },
        onClose: () => {
            syncTriggerExpanded(false);
        }
    });

    searchTriggers.forEach((triggerBtn) => {
        triggerBtn.addEventListener('click', (event) => {
            event.preventDefault();
            modalController.open(triggerBtn);
        });
    });

    if (searchCloseBtn) {
        searchCloseBtn.addEventListener('click', () => modalController.close({ restoreFocus: true }));
    }

    return {
        isOpen: () => modalController.isOpen()
    };
}


/*---------------------------------------------------------------------------*/
/* Menu dropdown de perfil do usuário autenticado (#profileDropdown)          */
/*---------------------------------------------------------------------------*/
/**
 * Gerencia abertura, fechamento por clique externo/ESC e estado inert do menu
 * dropdown do usuário logado.
 *
 * @returns {{ close: () => void }} Controlador para fechamento coordenado por outros componentes.
 */
function initProfileDropdown() {
    const profileToggleBtn = document.getElementById('profileToggleBtn');
    const dropdownMenu = document.getElementById('profileDropdown');

    if (!profileToggleBtn || !dropdownMenu) {
        return { close: () => {} };
    }

    dropdownMenu.inert = true;

    /** Atualiza estado aberto/fechado e foco opcional do dropdown de conta. */
    const setDropdownState = (shouldOpen, { restoreFocus = false } = {}) => {
        dropdownMenu.classList.toggle('is-open', shouldOpen);
        dropdownMenu.inert = !shouldOpen;
        profileToggleBtn.setAttribute('aria-expanded', String(shouldOpen));

        if (!shouldOpen && restoreFocus) {
            profileToggleBtn.focus();
        }
    };

    profileToggleBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        const isCurrentlyOpen = dropdownMenu.classList.contains('is-open');
        setDropdownState(!isCurrentlyOpen);
    });

    document.addEventListener('click', (event) => {
        if (dropdownMenu.classList.contains('is-open') &&
            !dropdownMenu.contains(event.target) &&
            !profileToggleBtn.contains(event.target)) {
            setDropdownState(false);
        }
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && dropdownMenu.classList.contains('is-open')) {
            setDropdownState(false, { restoreFocus: true });
        }
    });

    return {
        close: () => setDropdownState(false)
    };
}


/*---------------------------------------------------------------------------*/
/* Destaca a categoria ativa na dock e no sub-menu mobile conforme a URL atual*/
/*---------------------------------------------------------------------------*/
/**
 * Marca o link correspondente à rota /artigos/:categoria com classe .active
 * e atributo aria-current="page".
 */
function highlightActiveCategory() {
    const segments = window.location.pathname.split('/');
    const targetIndex = segments.indexOf('artigos');
    if (targetIndex === -1) return;

    const urlCategory = segments[targetIndex + 1] ? `/${segments[targetIndex + 1]}` : '';
    const targetHref = `/artigos${urlCategory}`;

    const categoryLinks = document.querySelectorAll('.category-navbar li a, .mobile-articles-submenu li a');
    categoryLinks.forEach((link) => {
        if (link.getAttribute('href') === targetHref) {
            link.closest('li')?.classList.add('active');
            link.setAttribute('aria-current', 'page');
        }
    });
}
