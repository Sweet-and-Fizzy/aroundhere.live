import { configDefaults, defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  test: {
    environment: 'happy-dom',
    globals: true,
    // Browser tests in e2e/ run with Playwright (npm run test:browser), not here
    exclude: [...configDefaults.exclude, 'e2e/**', '.nuxt/**', '.output/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['server/**/*.ts'],
      exclude: [
        'server/**/*.test.ts',
        'server/**/__tests__/**',
        'server/api/**', // API tests will be integration tests
        'node_modules/**',
      ],
    },
    // Separate test environments
    pool: 'forks', // Use forks for isolated test execution
    poolOptions: {
      forks: {
        singleFork: false,
      },
    },
  },
  resolve: {
    alias: {
      // Nuxt's alias for the project root, used by app code that imports from shared/
      '~~': fileURLToPath(new URL('./', import.meta.url)),
      '~': fileURLToPath(new URL('./', import.meta.url)),
      '@': fileURLToPath(new URL('./', import.meta.url)),
    },
  },
})
