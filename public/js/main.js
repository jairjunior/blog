/******************************************************************************
 * NAVEGAÇÃO GLOBAL, BUSCA E MENU DE CONTA
 * Inicialização centralizada dos componentes presentes em header.ejs.
 *****************************************************************************/
document.addEventListener('DOMContentLoaded', () => {
    const DESKTOP_BREAKPOINT = 1032;
    const EXPANDED_AUTH_BTN_BREAKPOINT = 1350;
    const desktopMediaQuery = window.matchMedia(`(min-width: ${DESKTOP_BREAKPOINT}px)`);
    const expandedAuthBtnMediaQuery = window.matchMedia(`(min-width: ${EXPANDED_AUTH_BTN_BREAKPOINT}px)`);

    initHeaderNavigation(desktopMediaQuery);
    initAuthButtonsTooltip(expandedAuthBtnMediaQuery);
    initSearchModal();
    initProfileDropdown();
    highlightActiveCategory();
});


/*---------------------------------------------------------------------------*/
/* Gerencia o menu principal (#mainNavBar), o sub-menu acordeão mobile, a    */
/* dock de categorias (#categoryDock) e o bloqueio de foco (inert) + blur.   */
/*---------------------------------------------------------------------------*/
function initHeaderNavigation(desktopMediaQuery) {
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

    // Retorna o primeiro elemento interativo visível dentro da gaveta mobile
    const getFirstDrawerFocusable = () => {
        return mainNavBar.querySelector('a[href], button:not([disabled]), input:not([disabled])');
    };

    // Aplica/remove blur(2px) e inert no conteúdo principal (<main> e <footer>)
    const setPageContentLocked = (isLocked) => {
        const isSearchModalOpen = Boolean(document.getElementById('searchModal')?.classList.contains('is-open'));
        const effectiveInert = isLocked || isSearchModalOpen;

        if (mainElement) {
            mainElement.inert = effectiveInert;
            mainElement.classList.toggle('is-blurred', isLocked);
        }
        if (footerElement) {
            footerElement.inert = effectiveInert;
            footerElement.classList.toggle('is-blurred', isLocked);
        }
    };

    // Controla o sub-menu acordeão de Artigos dentro da gaveta lateral (apenas mobile)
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

    // Controla a abertura/fechamento da dock de categorias (#categoryDock)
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

        // Mantém <main> e <footer> desfocados e inertes enquanto a dock ou a gaveta estiver aberta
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

    // Controla abertura/fechamento da gaveta lateral mobile (#mainNavBar)
    const setMobileDrawerState = (shouldOpen, { restoreFocus = true } = {}) => {
        // Nunca mantém a gaveta em modo aberto no desktop
        if (desktopMediaQuery.matches && shouldOpen) return;

        // Fecha a dock de categorias e o dropdown de perfil antes de abrir a gaveta
        if (shouldOpen && categoryDock?.classList.contains('is-open')) {
            setCategoryDockState(false);
        }
        if (shouldOpen) {
            const profileDropdown = document.getElementById('profileDropdown');
            const profileToggleBtn = document.getElementById('profileToggleBtn');
            if (profileDropdown?.classList.contains('is-open')) {
                profileDropdown.classList.remove('is-open');
                profileDropdown.inert = true;
                profileToggleBtn?.setAttribute('aria-expanded', 'false');
            }
        }

        mainNavBar.classList.toggle('is-open', shouldOpen);
        mainNavBar.inert = desktopMediaQuery.matches ? false : !shouldOpen;

        // Torna inertes todos os botões do topo, logo, banner e categoryDock quando a gaveta abre
        inertTargets.forEach((element) => {
            element.inert = !desktopMediaQuery.matches && shouldOpen;
        });

        // Aplica/remove blur(2px) e inert no <main> e <footer>
        const isDockOpen = Boolean(categoryDock?.classList.contains('is-open'));
        setPageContentLocked(shouldOpen || isDockOpen);
        document.body.classList.toggle('drawer-open', shouldOpen);

        // Atualiza estado visual e acessível do Burger Button (único botão clicável no topo ao abrir)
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

    // Sincroniza acessibilidade (inert / aria-controls / layout) ao carregar ou redimensionar o viewport
    const syncViewportState = () => {
        const isDesktop = desktopMediaQuery.matches;

        // Reseta estados transitórios ao cruzar o breakpoint de 1032px para evitar foco/elementos presos
        setMobileDrawerState(false, { restoreFocus: false });
        setCategoryDockState(false);
        setMobileSubmenuState(false);

        if (isDesktop) {
            mainNavBar.inert = false;
            if (!document.getElementById('searchModal')?.classList.contains('is-open')) {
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

    // Inicialização e listener para mudanças de largura da tela
    syncViewportState();
    desktopMediaQuery.addEventListener('change', syncViewportState);

    // Clique no Burger Button (apenas mobile)
    burgerButton.addEventListener('click', (event) => {
        event.stopPropagation();
        const isCurrentlyOpen = mainNavBar.classList.contains('is-open');
        setMobileDrawerState(!isCurrentlyOpen, { restoreFocus: isCurrentlyOpen });
    });

    // Clique no botão Artigos (Desktop: abre categoryDock | Mobile: abre acordeão interno)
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

    // Clique na aba senoidal de categorias (visível apenas no mobile)
    if (categoryToggleBtn && categoryDock) {
        categoryToggleBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            if (desktopMediaQuery.matches) return;

            const isDockOpen = categoryDock.classList.contains('is-open');
            setCategoryDockState(!isDockOpen, { restoreFocus: isDockOpen });
        });
    }

    // Fecha gaveta mobile ou dock de categorias ao clicar fora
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

    // Fecha gaveta mobile ou dock de categorias ao pressionar ESC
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
/* Remove o atributo title dos botões Criar Conta e Entrar quando o texto     */
/* visível já está sendo exibido (>= 1350px), mantendo-o apenas no modo ícone.*/
/*---------------------------------------------------------------------------*/
function initAuthButtonsTooltip(expandedAuthBtnMediaQuery) {
    const authButtons = [
        document.getElementById('topCreateAccountBtn'),
        document.getElementById('topLoginBtn')
    ].filter(Boolean);

    if (authButtons.length === 0) return;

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
/* Gerencia abertura e fechamento do modal de busca global (#searchModal).    */
/*---------------------------------------------------------------------------*/
function initSearchModal() {
    const searchTriggers = [
        document.getElementById('topSearchBtnLoggedUser'),
        document.getElementById('topSearchBtnNoUser')
    ].filter(Boolean);

    const searchModal = document.getElementById('searchModal');
    const searchCloseBtn = document.getElementById('searchCloseBtn');
    const searchModalInput = document.getElementById('searchModalInput');
    const siteHeader = document.querySelector('header.site-header');
    const mainElement = document.querySelector('main');
    const footerElement = document.querySelector('footer.site-footer');

    if (searchTriggers.length === 0 || !searchModal) return;

    let lastTriggerButton = null;
    searchModal.inert = true;

    const getBackgroundSections = () => {
        const headerSiblings = siteHeader
            ? Array.from(siteHeader.children).filter((child) => child !== searchModal)
            : [];
        return [...headerSiblings, mainElement, footerElement].filter(Boolean);
    };

    const setModalState = (shouldOpen) => {
        // Fecha o dropdown de perfil caso esteja aberto ao abrir o modal de busca
        if (shouldOpen) {
            const profileDropdown = document.getElementById('profileDropdown');
            const profileToggleBtn = document.getElementById('profileToggleBtn');
            if (profileDropdown?.classList.contains('is-open')) {
                profileDropdown.classList.remove('is-open');
                profileDropdown.inert = true;
                profileToggleBtn?.setAttribute('aria-expanded', 'false');
            }
        }

        searchModal.classList.toggle('is-open', shouldOpen);
        searchModal.setAttribute('aria-hidden', String(!shouldOpen));
        searchModal.inert = !shouldOpen;
        document.body.classList.toggle('modal-open', shouldOpen);

        searchTriggers.forEach((btn) => {
            btn.setAttribute('aria-expanded', String(shouldOpen));
        });

        getBackgroundSections().forEach((el) => {
            el.inert = shouldOpen;
        });

        if (shouldOpen) {
            setTimeout(() => {
                searchModalInput?.focus();
            }, 80);
        } else if (lastTriggerButton) {
            lastTriggerButton.focus();
            lastTriggerButton = null;
        }
    };

    searchTriggers.forEach((triggerBtn) => {
        triggerBtn.addEventListener('click', (event) => {
            event.preventDefault();
            lastTriggerButton = triggerBtn;
            setModalState(true);
        });
    });

    if (searchCloseBtn) {
        searchCloseBtn.addEventListener('click', () => setModalState(false));
    }

    searchModal.addEventListener('click', (event) => {
        if (event.target === searchModal) {
            setModalState(false);
        }
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && searchModal.classList.contains('is-open')) {
            setModalState(false);
        }
    });
}


/*---------------------------------------------------------------------------*/
/* Gerencia abertura e fechamento do menu dropdown de perfil (#profileDropdown).*/
/*---------------------------------------------------------------------------*/
function initProfileDropdown() {
    const profileToggleBtn = document.getElementById('profileToggleBtn');
    const dropdownMenu = document.getElementById('profileDropdown');

    if (!profileToggleBtn || !dropdownMenu) return;

    dropdownMenu.inert = true;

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
}


/*---------------------------------------------------------------------------*/
/* Destaca a categoria ativa na dock e no sub-menu mobile conforme a URL atual.*/
/*---------------------------------------------------------------------------*/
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
