# Domain Glossary — outOfBounds

Canonical domain vocabulary for **outOfBounds**. Source code (identifiers, modules, comments, API contracts) uses **US English**; user-facing interface labels and public URLs use **Brazilian Portuguese (PT-BR)**.

## Core Content & Taxonomy

| Domain Term (Code) | PT-BR UI Label | Definition                                                                                                                 |
| ------------------ | -------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Article**        | Artigo         | Published technical piece scoped by a unique `(categorySlug, articleSlug)` pair.                                           |
| **Category**       | Categoria      | Top-level editorial pillar (e.g., Engenharia de Software, Cibersegurança, Infra & Cloud, IA, DevSecOps e Observabilidade). |
| **Tag**            | Tag            | Cross-cutting topic badge attached to articles (`/artigos/tag/:slug`).                                                     |
| **Author**         | Autor(a)       | Registered user with an editorial profile (`authors` table) eligible to publish articles.                                  |
| **Reader**         | Leitor(a)      | Registered user who interacts with articles via bookmarks, reactions, and comments.                                        |

## Article Engagement & Reader Activity

| Domain Term (Code)           | PT-BR UI Label                                                                | Definition                                                                                                                                                                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Bookmark / Saved Article** | Artigo salvo / Salvar artigo                                                  | Toggleable reader bookmark persisted server-side (`POST /api/articles/:cat/:slug/save`).                                                                                                                                           |
| **Reaction**                 | Reação                                                                        | One of 7 mutually exclusive reader reactions on an article (`like`, `dislike`, `rocket`, `heart`, `insightful`, `fire`, `mindblown`). Selecting a new reaction replaces the previous one; clicking the active reaction removes it. |
| **Engagement**               | Engajamento                                                                   | Reader interaction state on an article page (bookmark state + reaction bar counts and active reaction).                                                                                                                            |
| **Account Activity Drawer**  | Gaveta de atividades (`Artigos salvos`, `Minhas reações`, `Meus comentários`) | Slide-over panel (`#accountActivityDrawer`) loaded globally via the header that lists and mutates the authenticated reader's saved articles, reactions, and comments.                                                              |
| **Article Event Contract**   | —                                                                             | Unidirectional `document` `CustomEvent` bus (`public/js/core/article-events.js`) emitted by the Account Activity Drawer so an open article page synchronizes its own DOM without coupling the drawer to article-page markup.       |

## Comments & Session Recovery

| Domain Term (Code)          | PT-BR UI Label              | Definition                                                                                                                                                                                                                                  |
| --------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Comment**                 | Comentário                  | Reader comment rendered via SSR on the article page. Server-rendered HTML is the sole source of truth for the comment list and empty state.                                                                                                 |
| **Comment Composer**        | Formulário de comentário    | Client module (`public/js/article/comment-composer.js`) that owns comment submission, 401 session-recovery retries, 429 cooldown countdowns, and per-article comment-limit enforcement.                                                     |
| **Comment Cooldown**        | Intervalo entre comentários | Server-enforced wait window (`retryAfterSeconds`) after posting a comment, surfaced as a live countdown on the composer submit button.                                                                                                      |
| **Comment Limit**           | Limite de comentários       | Maximum number of comments a reader may post on a single article; once reached, the composer is removed and replaced by a warning feedback message.                                                                                         |
| **Reauthentication Prompt** | Reautenticação de sessão    | Promise-based modal dialog (`public/js/article/comment-reauth.js`) that collects credentials when a `401` occurs during comment submission, returning `true` on login success or `false` on cancel without owning comment submission logic. |
