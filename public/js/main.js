/******************************************************************************
 * Função para mostrar/colapsar o menu lateral do site (versão mobile).
 * Esse comportamento é ativado pelo Burger Button.
 *****************************************************************************/
document.addEventListener("DOMContentLoaded", () => {
    const mainNavBar = document.getElementById('mainNavBar');
    const burgerButton = document.getElementById('burgerButton');
    const articlesToggleButton = document.getElementById('articlesToggleButton');
    const inertTargets = document.querySelectorAll('[data-drawer-inert-target]');
    const desktopMediaQuery = window.matchMedia(`(min-width: 1032px)`);

    if (!mainNavBar || !burgerButton || inertTargets.length === 0) return

    // Função que altera o estado dos botões caso o viewport
    const syncInertWithViewport = () => {
        const isDesktop = desktopMediaQuery.matches;
        const isMenuOpen = navbar.classList.contains('is-open');

        inertTargets.forEach((element) => {
            element.inert = !isDesktop && isMenuOpen;
        });

        mainNavBar.inert = isDesktop ? false : !isMenuOpen;
    }

    // Escuta o evento de mudança no viewport
    desktopMediaQuery.addEventListener('change', syncInertWithViewport);

    // Se não estiver no desktop, o menu .main-navbar deve começar inerte, pois está engavetado.
    if (!desktopMediaQuery.matches) {
        mainNavBar.inert = true;
    }

    // Altera o estado dos elementos com base na variável isOpen
    // Se isOpen = true, quer dizer que o menu está aberto e precisa ser fechado.
    const toggleMenuState = (isOpen) => {
        mainNavBar.classList.toggle('menu-open', !isOpen);
        mainNavBar.inert = isOpen;
        inertTargets.forEach((element) => {
            element.inert = !isOpen;
        });
        burgerButton.classList.toggle('btn-hamburger-x', !isOpen);
        const label = isOpen ? 'Fechar menu principal' : 'Abrir menu principal';
        burgerButton.setAttribute('aria-label', label);
        burgerButton.setAttribute('aria-expanded', !isOpen);
        if (isOpen){
            burgerButton.focus();
        } else {
            articlesToggleButton.focus();
        }
    }

    // Alterna o menu ao clicar no botão hambúrguer
    burgerButton.addEventListener('click', (event) => {
        event.stopPropagation();
        const isOpen = mainNavBar.classList.contains('menu-open');
        toggleMenuState(isOpen);
    });

    // Fechar ao clicar fora do menu
    document.addEventListener('click', (event) => {
        const isMenuOpen = mainNavBar.classList.contains('menu-open');
        if (isMenuOpen && !mainNavBar.contains(event.target) && !burgerButton.contains(event.target)) {
            toggleMenuState(true);
        }
    });

    // Fechar ao apertar a tecla ESC
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && mainNavBar.classList.contains('menu-open')) {
            toggleMenuState(true);
        }
    });

});


/****************************************************************************** 
/ Função para abrir/fechar o modal de busca.
******************************************************************************/
document.addEventListener('DOMContentLoaded', () => {
    const topSearchButton = document.getElementById('topSearchBtnLoggedUser') || document.getElementById('topSearchBtnNoUser');
    const searchModal = document.getElementById('searchModal');
    const searchCloseBtn = document.getElementById('searchCloseBtn');
    const searchModalInput = document.getElementById('searchModalInput');

    if (topSearchButton && searchModal) {
        // Abrir modal ao clicar no ícone da lupa
        topSearchButton.addEventListener('click', (e) => {
            e.preventDefault();
            searchModal.classList.add('active');
            searchModal.setAttribute('aria-hidden', false);
            document.body.style.overflow = 'hidden'; // Impede o scroll da página de fundo
            setTimeout(() => {
                if (searchModalInput) searchModalInput.focus(); // Foca automaticamente no input
            }, 100);
        });
        // Função para fechar o modal
        const closeSearchModal = () => {
            if (topSearchButton) {
                topSearchButton.focus();
            }
            searchModal.classList.remove('active');
            searchModal.setAttribute('aria-hidden', true);
            document.body.style.overflow = '';
        };
        // Evento click no botão "X"
        if (searchCloseBtn) {
            searchCloseBtn.addEventListener('click', closeSearchModal);
        }
        // Evento click fora do modal
        searchModal.addEventListener('click', (event) => {
            if (event.target === searchModal) {
                closeSearchModal();
            }
        });
        // Evento tecla ESC
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && searchModal.classList.contains('active')) {
                closeSearchModal();
            }
        });
    }
});


/****************************************************************************** 
/ Função para abertura/fechamento do Dropdown Menu ao clicar na foto.
/ Ao clicar fora ou ao pressionar ESC
******************************************************************************/
document.addEventListener('DOMContentLoaded', () => {
    const profileToggleBtn = document.getElementById('profileToggleBtn');
    const dropdownMenu = document.getElementById('profileDropdown');

    if (profileToggleBtn && dropdownMenu) {
        const closeDropdownMenu = () => {
            dropdownMenu.classList.remove('active');
            profileToggleBtn.setAttribute('aria-expanded', 'false');
        }
        // Abre menu dropdown ao clicar no botão/foto de perfil
        profileToggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            dropdownMenu.classList.toggle('active');
            const isExpanded = dropdownMenu.classList.contains('active');
            profileToggleBtn.setAttribute('aria-expanded', isExpanded);
        });
        // Fecha menu dropdown ao clicar fora
        document.addEventListener('click', (e) => {
            if (!dropdownMenu.contains(e.target) && !profileToggleBtn.contains(e.target)) {
                closeDropdownMenu();
            }
        });
        // Fecha menu dropdown ao apertar tecla ESC
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                closeDropdownMenu();
            }
        });
    }
});


/****************************************************************************** 
/ Função para destacar a categoria selecionada.
******************************************************************************/
document.addEventListener("DOMContentLoaded", () => {
    const currentPath = window.location.pathname;
    const segments = currentPath.split('/');
    const targetIndex = segments.indexOf('artigos');
    if (targetIndex !== -1) {
        var urlCategory;
        if (segments[targetIndex + 1]) {
            urlCategory = '/' + segments[targetIndex + 1];
        } else {
            urlCategory = '';
        }
        const navLinks = document.querySelectorAll(".category-navbar li a");
        navLinks.forEach(link => {
            const linkHref = link.getAttribute("href");
            if (linkHref === `/artigos${urlCategory}` ) {
                link.closest(".category-navbar li").classList.add("active");
            }
        });
    } /* else if (segments[1] === '') {
        const homeLink = document.querySelector('.category-navbar li a[href="/"]');
        homeLink.closest(".category-navbar li").classList.add("active");
    }*/
});



/******************************************************************************
 * Função para controlar o menu de categorias (abrir e fechar)
 *****************************************************************************/
document.addEventListener('DOMContentLoaded', () => {
    const dock = document.getElementById('categoryDock');
    const categoryToggleBtn = document.getElementById('categoryToggleBtn');
    const navbar = document.getElementById('categoryNavbar');
    const btnArticles = document.getElementById('btnArticles');
    const btnArticlesChevron = document.querySelector('#btnArticles .btn-articles-chevron');
    const mainElement = document.querySelector('main');
    const DESKTOP_BREAKPOINT = 1032;
    const desktopQuery = window.matchMedia(`(min-width: ${DESKTOP_BREAKPOINT}px)`);

    if (!dock || !categoryToggleBtn || !navbar || !btnArticles || !btnArticlesChevron || !mainElement) return;

    // Pega primeiro link do Menu de Categorias
    const firstCategoryLink = document.querySelector('#categoryNavbar ul li:nth-child(1) a');

    // Em telas grandes, a aba do Menu de Categorias já começa inerte.
    if (desktopQuery.matches) {
        categoryToggleBtn.tabIndex = -1;
    }

    // Função auxiliar para abrir/fechar (toggle) o Menu de Categorias
    const toggleCategoryBar = (forceState) => {
        const shouldOpen = typeof forceState === 'boolean'
            ? forceState
            : !dock.classList.contains('is-open');

        dock.classList.toggle('is-open', shouldOpen);
        mainElement.classList.toggle('is-blurred', shouldOpen);
        const shouldNotBeFocusable =  !shouldOpen && desktopQuery.matches;
        categoryToggleBtn.tabIndex = shouldNotBeFocusable ? -1 : 0;

        const label = shouldOpen ? 'Fechar menu de categorias' : 'Abrir menu de categorias'
        categoryToggleBtn.setAttribute('aria-expanded', String(shouldOpen));
        categoryToggleBtn.setAttribute('aria-label', label);
        categoryToggleBtn.setAttribute('title', label);
        
        // Se necessário, inverte o chevron/carrot do link "Artigos" do menu superior
        // Isso porque o usuário pode abrir o Menu de Categorias pelo link e fechar 
        // apertando ESC ou clicando fora.
        let isChevronUpwards = btnArticlesChevron.classList.contains('rotate-upwards');
        if (!shouldOpen && isChevronUpwards) {
            btnArticlesChevron.classList.toggle('rotate-upwards', shouldOpen);
        }

        // Quando
        if (shouldOpen) {
            firstCategoryLink.focus();
        }
    }

    // Abre/fecha o menu de categorias ao clicar no Botão/Link de Artigos do menu superior
    btnArticles.addEventListener('click', () => {
        btnArticlesChevron.classList.toggle('rotate-upwards');
        toggleCategoryBar();
    });

    // Abre/Fecha Menu de Categorias ao clicar na aba senoidal
    categoryToggleBtn.addEventListener('click', () => {
        toggleCategoryBar();
        btnArticles.focus();
    });

    // Fecha Menu de Categorias ao apertar ESC
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && dock.classList.contains('is-open')) {
            toggleCategoryBar(false);
            btnArticles.focus();
        }
    });

    // Fecha Menu de Categorias ao clicar fora
    document.addEventListener('click', (event) => {
        if (!dock.classList.contains('is-open')) return;

        const clickedInsideDock = dock.contains(event.target);
        const clickedcategoryToggleBtn = categoryToggleBtn.contains(event.target);
        const clickedArticlesBtn = btnArticles.contains(event.target);
        if (!clickedInsideDock && !clickedcategoryToggleBtn && !clickedArticlesBtn) {
            toggleCategoryBar(false);
        }
    });

});