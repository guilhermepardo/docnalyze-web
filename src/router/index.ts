import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

declare module 'vue-router' {
  interface RouteMeta {
    /** Only signed-in users can open the page; others go to the sign-in page. */
    requiresAuth?: boolean
    /** Only signed-out users can open the page; signed-in users go to the upload page. */
    guestOnly?: boolean
  }
}

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      redirect: { name: 'upload' },
    },
    {
      path: '/sign-in',
      name: 'sign-in',
      component: () => import('../views/SignInView.vue'),
      meta: { guestOnly: true },
    },
    {
      path: '/sign-up',
      name: 'sign-up',
      component: () => import('../views/SignUpView.vue'),
      meta: { guestOnly: true },
    },
    {
      path: '/upload',
      name: 'upload',
      component: () => import('../views/UploadView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/documents',
      name: 'document-manager',
      component: () => import('../views/DocumentManagerView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/recent',
      name: 'recent-files',
      component: () => import('../views/RecentFilesView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/documents/:fileId/view',
      name: 'view-file',
      component: () => import('../views/ViewFileView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/documents/:fileId/document',
      name: 'view-document',
      component: () => import('../views/ViewDocumentView.vue'),
      meta: { requiresAuth: true },
    },
    {
      // The removed Excel viewer: links to it are emailed when Excel files are shared.
      path: '/documents/:fileId/spreadsheet',
      redirect: { name: 'recent-files', query: {} },
    },
  ],
})

router.beforeEach((to) => {
  const auth = useAuthStore()

  if (to.meta.requiresAuth && !auth.isAuthenticated) {
    return { name: 'sign-in', query: { redirect: to.fullPath } }
  }
  if (to.meta.guestOnly && auth.isAuthenticated) {
    return { name: 'upload' }
  }
})

export default router
