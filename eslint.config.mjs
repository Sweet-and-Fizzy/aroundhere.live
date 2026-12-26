import js from '@eslint/js'
import typescript from '@typescript-eslint/eslint-plugin'
import typescriptParser from '@typescript-eslint/parser'
import vue from 'eslint-plugin-vue'
import prettier from 'eslint-config-prettier'

// Nuxt auto-imports these globals
const nuxtGlobals = {
  // Vue
  ref: 'readonly',
  computed: 'readonly',
  watch: 'readonly',
  watchEffect: 'readonly',
  onMounted: 'readonly',
  onUnmounted: 'readonly',
  onBeforeMount: 'readonly',
  onBeforeUnmount: 'readonly',
  reactive: 'readonly',
  toRef: 'readonly',
  toRefs: 'readonly',
  defineProps: 'readonly',
  defineEmits: 'readonly',
  defineExpose: 'readonly',
  withDefaults: 'readonly',
  // Nuxt client
  useColorMode: 'readonly',
  useRoute: 'readonly',
  useRouter: 'readonly',
  useFetch: 'readonly',
  useAsyncData: 'readonly',
  useLazyFetch: 'readonly',
  useLazyAsyncData: 'readonly',
  useHead: 'readonly',
  useSeoMeta: 'readonly',
  useRuntimeConfig: 'readonly',
  useNuxtApp: 'readonly',
  useState: 'readonly',
  navigateTo: 'readonly',
  refreshNuxtData: 'readonly',
  $fetch: 'readonly',
  useEvents: 'readonly',
  useToast: 'readonly',
  // Nuxt auth utils
  useUserSession: 'readonly',
  getUserSession: 'readonly',
  setUserSession: 'readonly',
  clearUserSession: 'readonly',
  // Nuxt route/page macros
  defineNuxtRouteMiddleware: 'readonly',
  definePageMeta: 'readonly',
  // Nuxt server
  defineEventHandler: 'readonly',
  defineNuxtConfig: 'readonly',
  defineAppConfig: 'readonly',
  readBody: 'readonly',
  getRouterParam: 'readonly',
  createError: 'readonly',
  setResponseHeaders: 'readonly',
  getQuery: 'readonly',
  // Browser globals
  setTimeout: 'readonly',
  clearTimeout: 'readonly',
  setInterval: 'readonly',
  clearInterval: 'readonly',
  console: 'readonly',
  window: 'readonly',
  document: 'readonly',
  EventSource: 'readonly',
  alert: 'readonly',
  confirm: 'readonly',
  fetch: 'readonly',
  URLSearchParams: 'readonly',
  HTMLElement: 'readonly',
  FocusEvent: 'readonly',
  Node: 'readonly',
  HTMLImageElement: 'readonly',
  HTMLAnchorElement: 'readonly',
  HTMLButtonElement: 'readonly',
  sessionStorage: 'readonly',
  localStorage: 'readonly',
  ResizeObserver: 'readonly',
  requestAnimationFrame: 'readonly',
  AbortSignal: 'readonly',
  // Node.js globals (for server files)
  process: 'readonly',
  NodeJS: 'readonly',
  URL: 'readonly',
  // Nuxt server utilities
  setHeader: 'readonly',
  getHeader: 'readonly',
  defineNitroPlugin: 'readonly',
  // Auto-imported utilities
  stripHtmlAndClean: 'readonly',
  sendMagicLinkEmail: 'readonly',
  sendPasswordResetEmail: 'readonly',
  eventLocationName: 'readonly',
  eventLocationCity: 'readonly',
  afterSignInPath: 'readonly',
  afterAreaChosenPath: 'readonly',
  areaGateTarget: 'readonly',
  areaStepSave: 'readonly',
  areaPreselection: 'readonly',
  areaStepItems: 'readonly',
  areaSampleHeading: 'readonly',
  areaSampleCount: 'readonly',
  areaSampleExpander: 'readonly',
  areaSamplePreview: 'readonly',
  areaSampleUpcoming: 'readonly',
  areaStepSplit: 'readonly',
  deviceArea: 'readonly',
  weeklyListingDays: 'readonly',
  areaSampleQuery: 'readonly',
  resolveNeedsArea: 'readonly',
  // nuxt-auth-utils OAuth handlers
  defineOAuthGoogleEventHandler: 'readonly',
  // h3 utilities
  sendRedirect: 'readonly',
  // Custom composables
  useCurrentRegion: 'readonly',
  useArea: 'readonly',
  useMapRemount: 'readonly',
  useEventListLoader: 'readonly',
  useEventFacets: 'readonly',
  useSidebarSections: 'readonly',
  useAccountArea: 'readonly',
  useGenreLabels: 'readonly',
  useEventTypeLabels: 'readonly',
  useLocationFilter: 'readonly',
  useFavorites: 'readonly',
  useSignInAction: 'readonly',
  useEventFilters: 'readonly',
  useEventTime: 'readonly',
  useEventAttendance: 'readonly',
  useChat: 'readonly',
  useLocalStorage: 'readonly',
  getLocalStorage: 'readonly',
  useFilterState: 'readonly',
  formatDateParam: 'readonly',
  parseDateParam: 'readonly',
  setLocalStorage: 'readonly',
  removeLocalStorage: 'readonly',
  getLocalStorageWithTTL: 'readonly',
  setLocalStorageWithTTL: 'readonly',
  // Browser/DOM globals
  KeyboardEvent: 'readonly',
  Event: 'readonly',
  HTMLInputElement: 'readonly',
  HTMLSelectElement: 'readonly',
  GeolocationPosition: 'readonly',
  navigator: 'readonly',
  Response: 'readonly',
  FormData: 'readonly',
  // Nitro/h3 server utilities
  readMultipartFormData: 'readonly',
}

export default [
  js.configs.recommended,
  prettier,
  {
    ignores: [
      'node_modules/**',
      '.nuxt/**',
      '.output/**',
      'dist/**',
      '.git/**',
      'scripts/scrapers/**', // Scraper code runs in sandboxed environment with injected globals
    ],
  },
  // TypeScript files
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parser: typescriptParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
      globals: nuxtGlobals,
    },
    plugins: {
      '@typescript-eslint': typescript,
    },
    rules: {
      ...typescript.configs.recommended.rules,
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      'no-unused-vars': 'off', // Use TypeScript's version
    },
  },
  // Vue files - use flat config from eslint-plugin-vue
  ...vue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: {
      parserOptions: {
        parser: typescriptParser,
      },
      globals: nuxtGlobals,
    },
    plugins: {
      '@typescript-eslint': typescript,
    },
    rules: {
      'vue/multi-word-component-names': 'off',
      'vue/no-v-html': 'warn',
      'vue/require-default-prop': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': 'error',
    },
  },
]
