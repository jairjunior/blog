# 4. Standardize Editorial Domain Naming and LGPD/Archive Integrity Policies

## Status

Accepted

## Context

During the early iterations of **outOfBounds**, persistence queries and internal service contracts mixed legacy blogging terminology (`posts`) with the platform's editorial domain (`articles`). In addition, legacy relational rules allowed cascading deletions that conflicted with two core product and compliance requirements:
- **LGPD Privacy by Design:** Deleting a reader account must preserve technical discussion context by anonymizing previously published comments rather than erasing community conversations.
- **Editorial Archive Preservation:** Removing an author profile or editorial category must never cascade-delete published articles or leave published content orphaned and unreachable.

As the platform prepares for reader engagement features (reactions, saved articles, tags, and a self-service reader area), we needed consistent domain terminology across application layers and clear integrity guarantees while keeping concrete database schemas and migration scripts private outside the public repository.

## Decision

We standardize the editorial domain model and data-integrity policies across the application and private persistence layer:
1. **Ubiquitous Editorial Naming:** Adopt `articles` as the single canonical domain term across persistence models, domain services, controllers, audit logs, and tests, retiring legacy `posts` naming.
2. **Archive-Safe Referential Integrity:** Enforce non-cascading deletion restrictions across the editorial ownership chain (articles -> author profiles -> user accounts) and primary categories, paired with defensive application-layer query fallbacks so published articles remain resilient against missing profile metadata.
3. **LGPD-Safe Comment Anonymization:** Decouple published comments from deleted user accounts so comments remain visible under an anonymized display label (*"Usuário removido"*), while explicitly blocking edit/delete ownership checks for anonymized records except for `admin` moderation.
4. **Bounded Engagement & Private Schema Governance:** Standardize article engagement around a single selectable reaction per user per article and bookmarking support, while keeping concrete SQL schemas and incremental migrations strictly outside public version control (`.gitignore`).

## Consequences

- **Positive:** Eliminates terminology drift between code and domain rules; structurally prevents accidental loss of published articles or orphaned content; makes LGPD comment anonymization enforced end-to-end across persistence, service authorization, and SSR rendering; establishes clean foundations for upcoming engagement and reader-area phases.
- **Trade-offs:** Restrictive deletion policies require explicit administrative reassignment before an author account with published articles can be removed (to be handled gracefully in the upcoming reader-area account deletion flow); keeping SQL scripts private requires disciplined local/staging migration tracking outside Git.
