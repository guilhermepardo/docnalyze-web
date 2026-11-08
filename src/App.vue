<script setup lang="ts">
import { RouterLink, RouterView, useRouter } from 'vue-router'
import { useAuthStore } from './stores/auth'

const auth = useAuthStore()
const router = useRouter()

async function signOut() {
  await auth.signOut()
  await router.push({ name: 'sign-in' })
}
</script>

<template>
  <header>
    <strong class="brand">Docnalyze</strong>
    <nav>
      <template v-if="auth.isAuthenticated">
        <RouterLink to="/upload">Upload</RouterLink>
        <RouterLink to="/documents">Document Manager</RouterLink>
        <a href="#" @click.prevent="signOut">Sign out</a>
      </template>
      <template v-else>
        <RouterLink to="/sign-in">Sign in</RouterLink>
        <RouterLink to="/sign-up">Sign up</RouterLink>
      </template>
    </nav>
  </header>

  <RouterView />
</template>

<style scoped>
header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 1rem 0;
  border-bottom: 1px solid var(--color-border);
}

.brand {
  font-size: 1.25rem;
  color: var(--color-heading);
}

nav {
  display: flex;
  gap: 1rem;
}

nav a.router-link-exact-active {
  color: var(--color-text);
}
</style>
