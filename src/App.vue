<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import { useAuthStore } from './stores/auth'
import { useTheme } from './composables/useTheme'

/* ---------- Sidebar navigation ---------- */

type NavItem = {
  label: string
  /** Route the link opens. */
  to: string
  /** Routes that highlight this item, so viewer pages still mark "Documents" as current. */
  matches: string[]
  /** 24×24 stroke icon path. */
  icon: string
}

const NAV_ITEMS: NavItem[] = [
  {
    label: 'Upload',
    to: 'upload',
    matches: ['upload'],
    icon: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  },
  {
    label: 'Documents',
    to: 'document-manager',
    matches: ['document-manager', 'view-file', 'view-document', 'view-spreadsheet'],
    icon: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  },
  {
    label: 'Recent',
    to: 'recent-files',
    matches: ['recent-files'],
    // Clock face.
    icon: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  },
]

const SIGN_OUT_ICON = 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

/** Whether the current page belongs to a sidebar item. */
function isCurrent(item: NavItem) {
  return item.matches.includes(String(route.name))
}

async function signOut() {
  await auth.signOut()
  await router.push({ name: 'sign-in' })
}

/* ---------- Theme toggle ---------- */

const { theme, toggleTheme } = useTheme()

/** Icon-only button, so the label names the action for screen readers and the hover tooltip. */
const themeToggleLabel = computed(() =>
  theme.value === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
)
</script>

<template>
  <div class="app-shell" :class="auth.isAuthenticated ? 'is-signed-in' : 'is-guest'">
    <header class="topbar">
      <strong class="brand">Docnalyze</strong>
      <div class="topbar-actions">
        <nav v-if="!auth.isAuthenticated" class="guest-nav" aria-label="Account">
          <RouterLink to="/sign-in">Sign in</RouterLink>
          <RouterLink to="/sign-up">Sign up</RouterLink>
        </nav>
        <button
          type="button"
          class="theme-toggle"
          :aria-label="themeToggleLabel"
          :title="themeToggleLabel"
          @click="toggleTheme"
        >
          <!-- Shows the theme you'd switch to: a moon in light mode, a sun in dark mode. -->
          <svg
            v-if="theme === 'light'"
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
          </svg>
          <svg
            v-else
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="4" />
            <path
              d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
            />
          </svg>
        </button>
      </div>
    </header>

    <div v-if="auth.isAuthenticated" class="workspace">
      <aside class="sidebar">
        <nav class="sidebar-nav" aria-label="Main">
          <RouterLink
            v-for="item in NAV_ITEMS"
            :key="item.to"
            :to="{ name: item.to }"
            class="sidebar-link"
            :class="{ current: isCurrent(item) }"
            :aria-current="isCurrent(item) ? 'page' : undefined"
          >
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path :d="item.icon" />
            </svg>
            {{ item.label }}
          </RouterLink>
        </nav>
        <button type="button" class="sidebar-link sign-out" @click="signOut">
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path :d="SIGN_OUT_ICON" />
          </svg>
          Sign out
        </button>
      </aside>
      <div class="content">
        <RouterView />
      </div>
    </div>

    <div v-else class="guest-content">
      <RouterView />
    </div>
  </div>
</template>

<style scoped>
/* ---------- Shell ---------- */

.app-shell {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
}

/*
 * Signed in, the shell is exactly one screen tall: the sidebar stays put and only the content
 * scrolls. Viewer pages fill the content area with height: 100%.
 */
.app-shell.is-signed-in {
  height: 100vh;
}

.workspace {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 14rem minmax(0, 1fr);
}

.content {
  min-width: 0;
  min-height: 0;
  padding: 0 1.5rem;
  overflow: auto;
}

.guest-content {
  width: 100%;
  max-width: 960px;
  margin: 0 auto;
  padding: 0 1rem;
}

/* ---------- Top bar: red with white text ---------- */

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.75rem 1.5rem;
  color: var(--color-nav-text);
  background: var(--color-nav-background);
}

.brand {
  font-size: 1.25rem;
  font-weight: 600;
  color: var(--color-nav-text);
}

.topbar-actions,
.guest-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.guest-nav a {
  padding: 0.25rem 0.5rem;
  border-radius: 4px;
  color: var(--color-nav-text);
}

@media (hover: hover) {
  .guest-nav a:hover {
    background-color: var(--color-nav-hover);
  }
}

.guest-nav a:focus-visible {
  outline: 2px solid var(--color-nav-text);
  outline-offset: 2px;
}

.guest-nav a.router-link-exact-active {
  font-weight: 600;
  background-color: var(--color-nav-hover);
}

/* Light/dark toggle: a round icon button in the top bar's white-on-red style. */
.theme-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.25rem;
  height: 2.25rem;
  padding: 0;
  color: var(--color-nav-text);
  background: none;
  border: none;
  border-radius: 50%;
  cursor: pointer;
  transition: background-color 0.15s;
}

@media (hover: hover) {
  .theme-toggle:hover {
    background-color: var(--color-nav-hover);
  }
}

.theme-toggle:focus-visible {
  outline: 2px solid var(--color-nav-text);
  outline-offset: 2px;
}

/* ---------- Sidebar ---------- */

.sidebar {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  /* No side padding: option backgrounds run edge to edge. */
  padding: 1rem 0;
  background: var(--color-background); /* same as the page content */
  border-right: 1px solid var(--color-border);
  overflow-y: auto;
}

.sidebar-nav {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

/* Shared by the nav links and the Sign out button. Overrides the global green link style. */
.sidebar-link {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  padding: 0.625rem 1.25rem;
  font: inherit;
  font-weight: 500;
  color: var(--color-text);
  text-align: left;
  background: none;
  border: none;
  border-radius: 0;
  cursor: pointer;
  transition:
    background-color 0.15s,
    color 0.15s;
}

/* Hover: a light red tint, so the solid red stays reserved for the current page. */
@media (hover: hover) {
  .sidebar-link:hover {
    color: var(--color-sidebar-hover-text);
    background-color: var(--color-sidebar-hover);
  }
}

.sidebar-link:focus-visible {
  outline: 2px solid var(--color-button-primary);
  outline-offset: -2px;
}

/* Current page: solid red with white text, the same colours as the top bar. */
.sidebar-link.current,
.sidebar-link.current:hover {
  font-weight: 600;
  color: var(--color-nav-text);
  background-color: var(--color-nav-background);
}

.sign-out {
  margin-top: auto;
}

/* ---------- Phone width: the sidebar becomes a row of links under the top bar ---------- */

@media (max-width: 768px) {
  .workspace {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
  }

  .sidebar {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem;
    padding: 0.5rem 1rem;
    border-right: none;
    border-bottom: 1px solid var(--color-border);
  }

  .sidebar-nav {
    flex-direction: row;
    flex-wrap: wrap;
  }

  .sidebar-link {
    width: auto;
    padding: 0.5rem 0.75rem;
    border-radius: 6px;
  }

  .sign-out {
    margin-top: 0;
    margin-left: auto;
  }

  .topbar,
  .content {
    padding-left: 1rem;
    padding-right: 1rem;
  }
}
</style>
