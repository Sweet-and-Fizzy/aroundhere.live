// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },

  // TypeScript - include DOM types for scrapers that use page.evaluate()
  typescript: {
    tsConfig: {
      compilerOptions: {
        lib: ['ESNext', 'DOM', 'DOM.Iterable'],
      },
    },
  },

  // SSR for SEO
  ssr: true,

  // App configuration
  app: {
    // Add build hash to asset filenames for cache busting
    buildAssetsDir: '/_nuxt/',

    head: {
      title: 'AroundHere.live',
      htmlAttrs: {
        lang: 'en',
      },
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'description', content: 'Music, comedy, theater and other events at local venues, listed by day.' },
        // Open Graph defaults
        { property: 'og:type', content: 'website' },
        { property: 'og:site_name', content: 'AroundHere.live' },
        { property: 'og:locale', content: 'en_US' },
        // Twitter Card defaults
        { name: 'twitter:card', content: 'summary_large_image' },
        // Theme color for mobile browsers
        { name: 'theme-color', content: '#111827' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'icon', type: 'image/x-icon', href: '/favicon.ico', sizes: '48x48' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700;12..96,800&family=Instrument+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400;1,600&display=swap' },
      ],
      script: [
        {
          innerHTML: `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','GTM-WDNTCPR6');`,
        },
      ],
      noscript: [
        {
          innerHTML: `<iframe src="https://www.googletagmanager.com/ns.html?id=GTM-WDNTCPR6" height="0" width="0" style="display:none;visibility:hidden"></iframe>`,
          tagPosition: 'bodyOpen',
        },
      ],
    },
  },

  // Runtime config for environment variables
  runtimeConfig: {
    // Server-only
    databaseUrl: process.env.DATABASE_URL,
    emailFrom: process.env.EMAIL_FROM || '"AroundHere.live" <whatsup@aroundhere.live>',
    superAdminEmail: process.env.SUPER_ADMIN_EMAIL,
    // Empty-string defaults keep these keys in the built config so Nitro can
    // override them at runtime via NUXT_R2_* env vars (the CI image is built
    // without R2 credentials).
    r2AccountId: process.env.R2_ACCOUNT_ID || '',
    r2AccessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    r2SecretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
    r2BucketName: process.env.R2_BUCKET_NAME || '',
    r2PublicUrl: process.env.R2_PUBLIC_URL || '',
    // Session configuration for nuxt-auth-utils
    // Note: password is set via NUXT_SESSION_PASSWORD env variable at runtime
    // @ts-expect-error password is required by SessionConfig but provided via env
    session: {
      maxAge: 60 * 60 * 24 * 30, // 30 days in seconds
      cookie: {
        sameSite: 'lax',
      },
    },
    // Public (exposed to client)
    public: {
      regionName: 'Western Massachusetts',
      // The area shown when a visitor's own has not been found (yet): a region slug.
      // Override with NUXT_PUBLIC_DEFAULT_AREA_SLUG.
      defaultAreaSlug: 'pioneer-valley',
      siteUrl: process.env.NUXT_PUBLIC_SITE_URL || 'https://aroundhere.live',
      // Set at runtime via NUXT_PUBLIC_CARTO_API_KEY; restrict the key to our domains in CARTO's dashboard
      cartoApiKey: '',
    },
  },

  modules: ['@nuxt/ui', '@nuxtjs/mdc', 'nuxt-auth-utils'],

  // Follow the device's light or dark setting unless the visitor chooses one
  colorMode: {
    preference: 'system',
    fallback: 'light',
    // Not the default name: the old site saved "light" under that on every device,
    // which nobody chose
    storageKey: 'aroundhere-color-mode',
  },

  // Nuxt UI configuration
  ui: {
    theme: {
      colors: ['red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose', 'gray', 'neutral', 'primary', 'secondary', 'success', 'info', 'warning', 'error'],
    },
  },

  // Vite configuration for cache busting
  vite: {
    build: {
      // Generate unique hashes for each build to bust cache
      rollupOptions: {
        output: {
          // Add content hash to chunk filenames
          chunkFileNames: '_nuxt/[name].[hash].js',
          entryFileNames: '_nuxt/[name].[hash].js',
          assetFileNames: '_nuxt/[name].[hash].[ext]',
        },
      },
    },
  },

  routeRules: {
    // The account area is private and unindexed; see app/pages/account.vue
    '/account/**': { ssr: false },
  },

  // Nitro configuration for production
  nitro: {
    compressPublicAssets: true,
    // Set cache headers for static assets
    routeRules: {
      '/_nuxt/**': {
        headers: {
          'cache-control': 'public, max-age=31536000, immutable', // 1 year for hashed assets
        },
      },
      '/api/**': {
        headers: {
          'cache-control': 'no-cache, no-store, must-revalidate', // Never cache API
        },
      },
    },
  },
})