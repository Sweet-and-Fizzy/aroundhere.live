<script setup lang="ts">
import { reportReasonLabel, type ReportKind } from '~~/shared/utils/reports'

definePageMeta({
  middleware: 'admin',
})

const toast = useToast()
const route = useRoute()
// Event or venue reports; the staff notice for a venue report links here with ?kind=venue
const router = useRouter()
const kind = ref<ReportKind>(route.query.kind === 'venue' ? 'venue' : 'event')
watch(kind, (value) => {
  router.replace({ query: { ...route.query, kind: value === 'venue' ? 'venue' : undefined } })
})
const statusFilter = ref('OPEN')
const adminNote = ref('')
const actioningId = ref<string | null>(null)

const { data: response, refresh } = await useFetch('/api/admin/reports', {
  query: computed(() => ({ status: statusFilter.value, kind: kind.value })),
  watch: [statusFilter, kind],
})

const reports = computed(() => response.value?.items as any[] || [])
const pagination = computed(() => response.value?.pagination)

// What the report is about: its page and its name
function subject(report: any): { to: string, name: string } {
  return report.venue
    ? { to: `/venues/${report.venue.slug}`, name: report.venue.name }
    : { to: `/events/${report.event.slug}`, name: report.event.title }
}

// Each report's own kind, not the switch's, which can change before the list does
function kindOf(report: any): ReportKind {
  return report.venue ? 'venue' : 'event'
}

async function updateReport(id: string, status: 'RESOLVED' | 'DISMISSED', reportKind: ReportKind) {
  actioningId.value = id
  try {
    await $fetch(`/api/admin/reports/${id}`, {
      method: 'PATCH',
      body: { status, adminNote: adminNote.value || undefined, kind: reportKind },
    })
    adminNote.value = ''
    toast.add({ title: `Report ${status.toLowerCase()}`, color: 'success' })
    refresh()
  } catch (error: any) {
    toast.add({ title: 'Error', description: error.data?.message || 'Failed to update report', color: 'error' })
  } finally {
    actioningId.value = null
  }
}

function formatDate(date: string) {
  return new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

useSeoMeta({ title: 'Admin - Reports' })
</script>

<template>
  <div class="px-4 py-8 max-w-4xl mx-auto">
    <h1 class="text-3xl font-bold mb-6">
      Reports
    </h1>

    <div class="flex gap-2 mb-3">
      <UButton
        v-for="option in (['event', 'venue'] as const)"
        :key="option"
        :color="kind === option ? 'primary' : 'neutral'"
        :variant="kind === option ? 'solid' : 'outline'"
        size="sm"
        @click="kind = option"
      >
        {{ option === 'event' ? 'Events' : 'Venues' }}
      </UButton>
    </div>

    <!-- Status Filter -->
    <div class="flex gap-2 mb-6">
      <UButton
        v-for="status in ['OPEN', 'RESOLVED', 'DISMISSED']"
        :key="status"
        :color="statusFilter === status ? 'primary' : 'neutral'"
        :variant="statusFilter === status ? 'solid' : 'outline'"
        size="sm"
        @click="statusFilter = status;"
      >
        {{ status.charAt(0) + status.slice(1).toLowerCase() }}
      </UButton>
    </div>

    <div
      v-if="reports.length === 0"
      class="text-center py-12 text-gray-500"
    >
      No {{ statusFilter.toLowerCase() }} {{ kind }} reports
    </div>

    <div
      v-else
      class="space-y-4"
    >
      <UCard
        v-for="report in reports"
        :key="report.id"
      >
        <div class="flex flex-col sm:flex-row sm:items-start gap-4">
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-2 mb-1">
              <NuxtLink
                :to="subject(report).to"
                class="font-medium text-primary-600 hover:text-primary-700 truncate"
              >
                {{ subject(report).name }}
              </NuxtLink>
              <UBadge
                color="warning"
                variant="soft"
                size="sm"
              >
                {{ reportReasonLabel(kindOf(report), report.reason) }}
              </UBadge>
            </div>
            <p
              v-if="report.message"
              class="text-sm text-gray-600 mb-2"
            >
              {{ report.message }}
            </p>
            <div class="text-xs text-gray-500 flex gap-3">
              <span>{{ report.user?.email || 'Anonymous' }}</span>
              <span>{{ formatDate(report.createdAt) }}</span>
            </div>
          </div>

          <div
            v-if="statusFilter === 'OPEN'"
            class="flex items-center gap-2 flex-shrink-0"
          >
            <UButton
              color="success"
              variant="soft"
              size="xs"
              :loading="actioningId === report.id"
              @click="updateReport(report.id, 'RESOLVED', kindOf(report))"
            >
              Resolve
            </UButton>
            <UButton
              color="neutral"
              variant="soft"
              size="xs"
              :loading="actioningId === report.id"
              @click="updateReport(report.id, 'DISMISSED', kindOf(report))"
            >
              Dismiss
            </UButton>
          </div>
        </div>
      </UCard>
    </div>

    <div
      v-if="pagination && pagination.hasMore"
      class="mt-6 text-center"
    >
      <p class="text-sm text-gray-500">
        Showing {{ reports.length }} of {{ pagination.total }}
      </p>
    </div>
  </div>
</template>
