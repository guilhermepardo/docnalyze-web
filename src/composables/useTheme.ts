import { ref, watch } from 'vue'

export type Theme = 'light' | 'dark'

/** localStorage key; index.html reads the same key before first paint to avoid a light flash. */
const STORAGE_KEY = 'docnalyze-theme'

/** Read the saved choice, falling back to the OS preference. Storage can throw in private mode. */
function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // Storage blocked: fall through to the OS preference.
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/**
 * Apply the theme to <html>: `data-theme` switches our tokens in base.css, and `e-dark-mode`
 * switches Syncfusion Material 3's variables. Both sit on <html> so popups appended to <body>
 * inherit them too.
 */
function applyTheme(theme: Theme) {
  const root = document.documentElement
  root.dataset.theme = theme
  root.classList.toggle('e-dark-mode', theme === 'dark')
}

/** Shared across components, so every caller sees the same theme. */
const theme = ref<Theme>(initialTheme())
applyTheme(theme.value)

watch(theme, (value) => {
  applyTheme(value)
  try {
    localStorage.setItem(STORAGE_KEY, value)
  } catch {
    // Not saved; the choice still applies until the page reloads.
  }
})

/** The current light/dark theme and a toggle for the navbar switch. */
export function useTheme() {
  function toggleTheme() {
    theme.value = theme.value === 'dark' ? 'light' : 'dark'
  }

  return { theme, toggleTheme }
}
