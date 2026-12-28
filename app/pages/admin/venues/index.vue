<script setup lang="ts">
import { scraperToRun } from '~/lib/venueScraper'

definePageMeta({
  middleware: 'admin',
})

const { data: response, refresh } = await useFetch('/api/admin/venues')
const { data: hardcodedData } = await useFetch('/api/agent/hardcoded-scrapers')

const venues = computed(() => response.value?.venues || [])
const hardcodedScraperSlugs = computed(() => new Set(hardcodedData.value?.slugs || []))

const toRun = (venue: any) => scraperToRun(venue, hardcodedScraperSlugs.value)

function formatDate(date: string | null) {
  if (!date) return 'Never'
  return new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function getScraperStatusClass(venue: any) {
  if (toRun(venue) === 'built-in') return 'bg-soft text-ink'
  if (!venue.scraper) return 'bg-soft text-mute'
  if (!venue.scraper.isActive) return 'bg-soft text-mute'
  if (venue.scraper.consecutiveFailures > 0) return 'bg-paper ring-1 ring-inset ring-danger text-danger'
  if (venue.scraper.lastRunStatus === 'success') return 'bg-soft text-ink'
  return 'bg-marker text-on-marker'
}

function getScraperStatusText(venue: any) {
  if (toRun(venue) === 'built-in') return 'Built in'
  if (!venue.scraper) return '+ Scraper'
  if (!venue.scraper.isActive) return 'Disabled'
  if (venue.scraper.consecutiveFailures > 0) {
    return `Failed (${venue.scraper.consecutiveFailures}x)`
  }
  if (venue.scraper.lastRunAt) {
    return venue.scraper.lastRunStatus === 'success' ? 'OK' : venue.scraper.lastRunStatus || 'Unknown'
  }
  return 'Not run yet'
}

async function deleteVenue(id: string, name: string) {
  if (!confirm(`Are you sure you want to delete "${name}"? This cannot be undone.`)) {
    return
  }

  try {
    await $fetch(`/api/admin/venues/${id}`, { method: 'DELETE' })
    refresh()
  } catch (error: any) {
    alert(`Failed to delete: ${error.message}`)
  }
}

// Track which scrapers are currently running
const runningScrapers = ref<Set<string>>(new Set())

async function runScraper(sourceId: string, venueName: string) {
  if (runningScrapers.value.has(sourceId)) return

  runningScrapers.value.add(sourceId)

  try {
    const result = await $fetch('/api/agent/run-scraper', {
      method: 'POST',
      body: { sourceId },
      timeout: 200000,
    }) as any

    if (result.success) {
      const filteredMsg = result.filteredCount ? `, Filtered: ${result.filteredCount}` : ''
      const updatedMsg = result.updatedCount ? `, Updated: ${result.updatedCount}` : ''
      alert(`Scraped ${result.eventCount} events for ${venueName}.\nSaved: ${result.savedCount}, Skipped: ${result.skippedCount}${updatedMsg}${filteredMsg}`)
    } else {
      alert(`Scraper failed: ${result.error}`)
    }
    refresh()
  } catch (error: any) {
    alert(`Failed to run scraper: ${error.message}`)
  } finally {
    runningScrapers.value.delete(sourceId)
  }
}

async function runHardcodedScraper(venueSlug: string, venueName: string) {
  const key = `hardcoded-${venueSlug}`
  if (runningScrapers.value.has(key)) return

  runningScrapers.value.add(key)

  try {
    const result = await $fetch('/api/agent/run-hardcoded-scraper', {
      method: 'POST',
      body: { venueSlug },
      timeout: 200000,
    }) as any

    if (result.success) {
      const filteredMsg = result.filteredCount ? `, Filtered: ${result.filteredCount}` : ''
      const updatedMsg = result.updatedCount ? `, Updated: ${result.updatedCount}` : ''
      alert(`Scraped ${result.eventCount} events for ${venueName}.\nSaved: ${result.savedCount}, Skipped: ${result.skippedCount}${updatedMsg}${filteredMsg}`)
    } else {
      alert(`Scraper failed: ${result.error}`)
    }
    refresh()
  } catch (error: any) {
    alert(`Failed to run scraper: ${error.message}`)
  } finally {
    runningScrapers.value.delete(key)
  }
}

function isScraperRunning(venue: any): boolean {
  if (venue.scraper?.id && runningScrapers.value.has(venue.scraper.id)) return true
  if (hardcodedScraperSlugs.value.has(venue.slug) && runningScrapers.value.has(`hardcoded-${venue.slug}`)) return true
  return false
}

useSeoMeta({
  title: 'Admin - Venues',
  description: 'Manage venues',
})
</script>

<template>
  <div class="px-4 py-8 max-w-6xl mx-auto">
    <div class="flex justify-between items-center mb-6">
      <h1 class="text-3xl font-bold">
        Venues
      </h1>
      <UButton to="/admin/scrapers">
        Add venue
      </UButton>
    </div>

    <div class="border border-line rounded-lg overflow-hidden">
      <div class="overflow-x-auto">
        <table class="min-w-full divide-y divide-line">
          <thead class="bg-soft">
            <tr>
              <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
                Name
              </th>
              <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
                Location
              </th>
              <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
                Status
              </th>
              <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
                Scraper
              </th>
              <th class="px-6 py-3 text-right text-mute text-sm font-semibold">
                Actions
              </th>
            </tr>
          </thead>
          <tbody class="bg-paper divide-y divide-line">
            <tr
              v-for="venue in venues"
              :key="venue.id"
            >
              <td class="px-6 py-4 whitespace-nowrap">
                <div class="font-medium text-ink">
                  {{ venue.name }}
                </div>
                <div
                  v-if="venue.website"
                  class="text-sm text-mute max-w-48 truncate"
                >
                  <a
                    :href="venue.website"
                    target="_blank"
                    class="hover:underline"
                    :title="venue.website"
                  >{{ venue.website.replace(/^https?:\/\//, '') }}</a>
                </div>
              </td>
              <td class="px-6 py-4 whitespace-nowrap text-sm text-mute">
                <div>{{ venue.city }}, {{ venue.state }}</div>
                <div
                  v-if="venue.latitude && venue.longitude"
                  class="text-xs text-ink"
                >
                  Geocoded
                </div>
                <div
                  v-else
                  class="text-xs text-ink"
                >
                  Not geocoded
                </div>
              </td>
              <td class="px-6 py-4 whitespace-nowrap">
                <span
                  class="px-2 py-1 text-xs font-medium rounded"
                  :class="venue.isActive ? 'bg-soft text-ink' : 'bg-paper ring-1 ring-inset ring-danger text-danger'"
                >
                  {{ venue.isActive ? 'Active' : 'Inactive' }}
                </span>
              </td>
              <td class="px-6 py-4 whitespace-nowrap">
                <NuxtLink
                  :to="`/admin/scrapers?venueId=${venue.id}`"
                  class="inline-block"
                >
                  <span
                    class="px-2 py-1 text-xs font-medium rounded hover:opacity-80 cursor-pointer"
                    :class="getScraperStatusClass(venue)"
                  >
                    {{ getScraperStatusText(venue) }}
                  </span>
                </NuxtLink>
                <div
                  v-if="venue.scraper?.lastRunAt && toRun(venue) === 'attached'"
                  class="text-xs text-mute mt-1"
                >
                  {{ formatDate(venue.scraper.lastRunAt) }}
                </div>
              </td>
              <td class="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                <div class="flex justify-end gap-2">
                  <!-- Run Scraper button (AI-generated scraper) -->
                  <button
                    v-if="venue.scraper && toRun(venue) === 'attached'"
                    :disabled="isScraperRunning(venue)"
                    class="p-1.5 text-ink rounded hover:bg-marker hover:text-on-marker disabled:opacity-50 disabled:cursor-wait"
                    :title="isScraperRunning(venue) ? 'Running...' : 'Run scraper'"
                    @click="runScraper(venue.scraper.id, venue.name)"
                  >
                    <UIcon
                      :name="isScraperRunning(venue) ? 'i-heroicons-arrow-path' : 'i-heroicons-play'"
                      :class="['w-5 h-5', isScraperRunning(venue) ? 'animate-spin' : '']"
                    />
                  </button>
                  <!-- Run Scraper button (hardcoded scraper) -->
                  <button
                    v-else-if="toRun(venue) === 'built-in'"
                    :disabled="isScraperRunning(venue)"
                    class="p-1.5 text-ink rounded hover:bg-marker hover:text-on-marker disabled:opacity-50 disabled:cursor-wait"
                    :title="isScraperRunning(venue) ? 'Running...' : 'Run hardcoded scraper'"
                    @click="runHardcodedScraper(venue.slug, venue.name)"
                  >
                    <UIcon
                      :name="isScraperRunning(venue) ? 'i-heroicons-arrow-path' : 'i-heroicons-play'"
                      :class="['w-5 h-5', isScraperRunning(venue) ? 'animate-spin' : '']"
                    />
                  </button>
                  <NuxtLink
                    :to="`/venues/${venue.slug}`"
                    class="p-1.5 text-ink rounded hover:bg-marker hover:text-on-marker"
                    title="View venue"
                  >
                    <UIcon
                      name="i-heroicons-eye"
                      class="w-5 h-5"
                    />
                  </NuxtLink>
                  <NuxtLink
                    :to="`/admin/venues/${venue.id}/edit`"
                    class="p-1.5 text-ink rounded hover:bg-marker hover:text-on-marker"
                    title="Edit venue"
                  >
                    <UIcon
                      name="i-heroicons-pencil-square"
                      class="w-5 h-5"
                    />
                  </NuxtLink>
                  <button
                    class="p-1.5 text-danger rounded hover:bg-danger hover:text-paper"
                    title="Delete venue"
                    @click="deleteVenue(venue.id, venue.name)"
                  >
                    <UIcon
                      name="i-heroicons-trash"
                      class="w-5 h-5"
                    />
                  </button>
                </div>
              </td>
            </tr>
            <tr v-if="venues.length === 0">
              <td
                colspan="5"
                class="px-6 py-8 text-center text-mute"
              >
                No venues found.
                <NuxtLink
                  to="/admin/scrapers"
                  class="look-link"
                >
                  Add one
                </NuxtLink>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>
