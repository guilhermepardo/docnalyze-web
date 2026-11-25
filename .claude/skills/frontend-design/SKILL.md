---
name: frontend-design
description: Design and build UI in the Docnalyze web app (Vue 3 + TypeScript + Syncfusion Material 3) so it matches the existing look and code conventions. Use when creating or restyling a view, component, dialog, toolbar, context menu, icon, or any visual change under src/.
---

# Frontend design for Docnalyze

Build new UI so it looks and reads like the code already in `src/`. Before designing, open the closest existing view (usually `src/views/DocumentManagerView.vue` or `src/views/ViewFileView.vue`) and copy its structure, naming, and states.

## Stack

- Vue 3 single-file components with `<script setup lang="ts">`; Pinia stores in `src/stores/`; routes in `src/router/index.ts` (lazy `() => import(...)`, `meta.requiresAuth` for signed-in pages).
- Syncfusion EJ2 Vue components with the **Material 3** theme. Import each component's theme CSS at the top of the view that uses it, e.g. `import '@syncfusion/ej2-material3-theme/styles/treegrid/index.css'`. Register feature modules with `provide('<component>', [...])`.
- API calls only through `src/services/*` (axios instance in `src/utils/http.ts`). Turn errors into text with `apiErrorMessage()` from `src/utils/errors.ts`.
- Formatting: Prettier, no semicolons, single quotes, 100 columns. Run `npx vue-tsc --build` and `npx eslint <files>` before finishing.

## Prefer Syncfusion over hand-built widgets

| Need | Use |
|---|---|
| Buttons | `class="e-btn"` (`e-primary` for the main action) on a native `<button type="button">` |
| Text inputs | native `<input class="e-input">` |
| Modals / confirmations | `DialogComponent` from `@syncfusion/ej2-vue-popups`: `:is-modal="true"`, `:show-close-icon="true"`, `:close-on-escape="true"`, buttons via `:buttons` (Cancel first, primary action last) |
| Tree / table data | `TreeGridComponent`, templates via `template="nameTemplate"` + `<template #nameTemplate="{ data }">` |
| Row actions | the grid's context menu: `contextMenuItems` with `target` classes (`.file-row`, `.folder-row`) set in `onRowDataBound` |
| Document viewing | `ej2-vue-pdfviewer`, `ej2-vue-documenteditor`, `ej2-vue-spreadsheet` (one view each) |

When overriding Syncfusion styles, scope them under the view's root class with `:deep()`, e.g. `.document-manager :deep(.e-treegrid .e-rowcell)`. Add a comment saying why. If an override depends on Syncfusion internals, say to re-check it when upgrading.

## Layout

- The app is a centred column (`#app`: `max-width: 960px`, `padding: 0 1rem`) under the header in `App.vue`.
- Each view's root is `<main class="<view-name>">` with `padding: 2rem 0` (full-height viewers: flex column, `height: 100vh`, `padding: 1rem 0`).
- The top of a view is a `.toolbar`: `display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 1rem; margin-bottom: 1rem`. The title is an `h1`, and actions go in a `.toolbar-actions` flex group with `gap: 0.5rem`. Viewer pages start the toolbar with a back link `&larr; Documents` to `document-manager`, and long titles are cut with an ellipsis plus a `title` tooltip.
- Spacing is in `rem` (0.4 / 0.5 / 1 / 1.5 / 2). Icon sizes are in `px`.
- Keep it working down to phone width: let toolbars wrap and never force a horizontal scroll.

## Colour, type, and theme

- Use the semantic tokens from `src/assets/base.css` (`--color-background`, `--color-background-soft`, `--color-background-mute`, `--color-border`, `--color-border-hover`, `--color-heading`, `--color-text`). They already switch for `prefers-color-scheme: dark`. Don't hardcode greys for text, borders, or surfaces.
- Status colours used today: error `#c0392b`, success `#1e7b34`, info `#2e86c1`, muted secondary text `#6b6b6b`, link accent `hsla(160, 100%, 37%, 1)`. Reuse these instead of adding new ones. If a new colour is needed, add it as a token in `base.css` with a dark-mode value.
- Body text is Inter / system stack, 15px, line-height 1.6 (from `base.css`); don't add web fonts. Headings stay modest: `h1` in toolbars is about 1.25rem.
- File-type colours are fixed and come from `src/components/FileIcon.vue`: PDF `#d93025`, Word `#185abd`, Excel `#107c41`. Folders are `#e8a317`. Always render file icons with `<FileIcon :type="...">`; never duplicate its SVG.

## States every view must show

Plain inline paragraphs above the content, in this order:

```vue
<p v-if="error" class="error" role="alert">{{ error }}</p>
<p v-if="notice" class="notice" role="status">{{ notice }}</p>
<p v-if="loading">Loading…</p>
<p v-if="!loading && !error && items.length === 0" class="empty">No folders or files yet.</p>
```

- Use one `ref('')` per message. Clear `error` when the user starts a new action.
- Message text is a plain sentence that names the item: `Could not open "${name}": ${apiErrorMessage(e)}`, `"${name}" is still being processed. Try again in a moment.`
- Progress text ends with a real ellipsis character (`Loading…`, `Moving…`, `Opening the uploader…`).
- Disable buttons while their action runs (`:disabled="loading || saving"`) and guard handlers against double submits.
- Errors raised inside a dialog show in the dialog (`dialogError`), not on the page.

## Accessibility

- Decorative SVGs get `aria-hidden="true"`; buttons have visible text (no icon-only buttons without an `aria-label`).
- Every input has a `<label for>`; forms submit on Enter (`@submit.prevent`).
- Use `role="alert"` for errors and `role="status"` for success or info.
- Text cut with an ellipsis carries the full text in `title`.

## Code style for UI work

- Top-level `type` aliases describe row and view models (e.g. `DocumentRow`). Lookup tables are `Record<Union, ...>` constants in UPPER_SNAKE_CASE (e.g. `VIEW_ROUTES`, `FILE_TYPES`).
- Group long scripts into sections with `/* ---------- Section ---------- */` comments.
- Write a short JSDoc on each function and each non-obvious ref, saying *why*, not what.
- Scoped `<style scoped>` per component. Use global CSS only in `src/assets/`. Shared form styling for auth pages lives in `src/assets/auth-form.css`.
- Extract a component into `src/components/` only when a second view needs it.

## Before finishing

1. `npx vue-tsc --build` and `npx eslint <changed files>` pass.
2. Check the empty, loading, error, and success states, plus the narrow (phone-width) layout.
3. Check dark mode: nothing new is hardcoded against a light background. Note that the Syncfusion Material 3 theme is light-only, so call out any contrast problems instead of hacking around them.
4. If the dev server is available, look at the change in the browser (`/run`); otherwise say it was not checked visually.
