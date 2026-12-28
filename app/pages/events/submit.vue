<script setup lang="ts">
definePageMeta({
  middleware: ['auth'],
})

const toast = useToast()
const router = useRouter()
const route = useRoute()

const submitting = ref(false)
const editId = computed(() => route.query.edit as string | undefined)
const isEditMode = computed(() => !!editId.value)
const editVenueName = ref<string | null>(null)
const editReviewStatus = ref<string | null>(null)
const loadingEdit = ref(false)
const imagePreviewError = ref(false)
const uploadingImage = ref(false)
const fileInputRef = ref<HTMLInputElement | null>(null)

const form = reactive({
  title: '',
  date: '',
  showTime: '',
  doorsTime: '',
  endTime: '',
  venueId: null as string | null,
  locationName: '',
  locationAddress: '',
  locationLat: null as number | null,
  locationLng: null as number | null,
  coverCharge: '',
  ageRestriction: 'ALL_AGES',
  ticketUrl: '',
  description: '',
  imageUrl: '',
  sourceUrl: '',
  artists: [] as Array<{ id?: string; name: string }>,
  repeat: {
    enabled: false,
    frequency: 'weekly' as 'weekly' | 'biweekly',
    count: 4,
  },
})

const ageRestrictionOptions = [
  { label: 'All ages', value: 'ALL_AGES' },
  { label: '16+', value: 'SIXTEEN_PLUS' },
  { label: '18+', value: 'EIGHTEEN_PLUS' },
  { label: '21+', value: 'TWENTY_ONE_PLUS' },
]

const isValid = computed(() => {
  return form.title.trim() && form.date && form.showTime && (form.venueId || form.locationName.trim())
})

// Load existing submission for edit mode
async function loadSubmission() {
  if (!editId.value) return

  loadingEdit.value = true
  try {
    const data = await $fetch(`/api/events/${editId.value}/submission`) as any
    form.title = data.title
    form.date = data.date
    form.showTime = data.showTime
    form.doorsTime = data.doorsTime
    form.endTime = data.endTime || ''
    form.venueId = data.venueId
    form.locationName = data.locationName
    form.locationAddress = data.locationAddress
    form.locationLat = data.locationLat
    form.locationLng = data.locationLng
    form.coverCharge = data.coverCharge
    form.ageRestriction = data.ageRestriction
    form.ticketUrl = data.ticketUrl
    form.description = data.description
    form.imageUrl = data.imageUrl
    form.sourceUrl = data.sourceUrl
    form.artists = data.artists || []
    editVenueName.value = data.venueName
    editReviewStatus.value = data.reviewStatus || null
  } catch (error: any) {
    toast.add({
      title: 'Your event didn\'t load',
      description: error.data?.message || 'Please try again.',
      color: 'error',
    })
    router.push('/account/added')
  } finally {
    loadingEdit.value = false
  }
}

if (editId.value) {
  loadSubmission()
}

watch(() => form.imageUrl, () => {
  imagePreviewError.value = false
})

// Image upload
async function handleFileUpload(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return

  // Reset input so same file can be re-selected
  target.value = ''

  uploadingImage.value = true
  try {
    const formData = new FormData()
    formData.append('file', file)

    const result = await $fetch<{ url: string }>('/api/uploads/image', {
      method: 'POST',
      body: formData,
    })

    form.imageUrl = result.url
    toast.add({ title: 'Image uploaded', color: 'success' })
  } catch (error: any) {
    toast.add({
      title: 'The image didn\'t upload',
      description: error.data?.message || 'Please try again.',
      color: 'error',
    })
  } finally {
    uploadingImage.value = false
  }
}

// Recurring event date preview
const recurringDates = computed(() => {
  if (!form.repeat.enabled || !form.date) return []
  const dates: string[] = []
  const baseDate = new Date(`${form.date}T00:00:00`)
  const days = form.repeat.frequency === 'biweekly' ? 14 : 7

  for (let i = 0; i < form.repeat.count; i++) {
    const d = new Date(baseDate)
    d.setDate(d.getDate() + i * days)
    dates.push(d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))
  }
  return dates
})

async function handleSubmit() {
  if (!isValid.value) return

  submitting.value = true
  try {
    if (isEditMode.value) {
      const result = await $fetch(`/api/events/${editId.value}/submission`, {
        method: 'PATCH',
        body: {
          title: form.title,
          date: form.date,
          showTime: form.showTime,
          doorsTime: form.doorsTime || undefined,
          endTime: form.endTime || undefined,
          coverCharge: form.coverCharge || undefined,
          ageRestriction: form.ageRestriction,
          ticketUrl: form.ticketUrl || undefined,
          description: form.description || undefined,
          imageUrl: form.imageUrl || undefined,
          sourceUrl: form.sourceUrl || undefined,
          artists: form.artists,
        },
      })

      if ((result as any).resubmitted) {
        toast.add({
          title: 'Changes saved, waiting for review',
          description: 'We check changes like these before they are listed.',
          color: 'warning',
        })
        router.push('/account/added')
      } else {
        toast.add({
          title: 'Changes saved',
          description: 'Your event has been updated.',
          color: 'success',
        })
        router.push(`/events/${(result as any).event.slug}`)
      }
    } else {
      const submitBody: Record<string, any> = {
        title: form.title,
        date: form.date,
        showTime: form.showTime,
        doorsTime: form.doorsTime || undefined,
        venueId: form.venueId || undefined,
        locationName: form.locationName || undefined,
        locationAddress: form.locationAddress || undefined,
        locationLat: form.locationLat || undefined,
        locationLng: form.locationLng || undefined,
        coverCharge: form.coverCharge || undefined,
        ageRestriction: form.ageRestriction,
        ticketUrl: form.ticketUrl || undefined,
        description: form.description || undefined,
        imageUrl: form.imageUrl || undefined,
        sourceUrl: form.sourceUrl || undefined,
        artists: form.artists.length > 0 ? form.artists : undefined,
      }

      if (form.repeat.enabled && form.repeat.count >= 2) {
        submitBody.repeat = {
          frequency: form.repeat.frequency,
          count: form.repeat.count,
        }
      }

      const result = await $fetch('/api/events/submit', {
        method: 'POST',
        body: submitBody,
      }) as any

      if (result.events && result.events.length > 1) {
        toast.add({
          title: `${result.events.length} events submitted`,
          description: 'We will email you when they are approved.',
          color: 'success',
        })
      } else {
        toast.add({
          title: 'Event submitted',
          description: 'We will email you when it is approved.',
          color: 'success',
        })
      }

      router.push(`/events/${result.event.slug}`)
    }
  } catch (error: any) {
    toast.add({
      title: isEditMode.value ? 'Your changes didn\'t save' : 'Your event wasn\'t submitted',
      description: error.data?.message || 'Please try again.',
      color: 'error',
    })
  } finally {
    submitting.value = false
  }
}

useSeoMeta({
  title: isEditMode.value ? 'Edit your event - AroundHere.live' : 'Submit an event - AroundHere.live',
  description: 'Submit an event to be listed on AroundHere.live',
})
</script>

<template>
  <div class="mx-auto max-w-2xl py-4 text-ink sm:py-8">
    <h1 class="font-display text-3xl font-bold leading-tight sm:text-4xl">
      {{ isEditMode ? 'Edit your event' : 'Submit an event' }}
    </h1>
    <p
      v-if="!isEditMode"
      class="mt-3 text-mute"
    >
      We check each event before it's listed, usually within 24 hours, and email you when it's approved.
    </p>
    <p
      v-else-if="editReviewStatus === 'APPROVED'"
      class="mt-4 rounded-md border-l-4 border-ink bg-soft px-4 py-3"
    >
      Changes to the description, links or price show right away. If you change the title, date, time or artists, we check it again first.
    </p>

    <div
      v-if="loadingEdit"
      class="mt-8 h-40 animate-pulse rounded-lg bg-soft motion-reduce:animate-none"
      role="status"
      aria-label="Loading your event"
    />

    <form
      v-else
      class="mt-8 space-y-10"
      @submit.prevent="handleSubmit"
    >
      <section
        class="space-y-5"
        aria-labelledby="submit-event"
      >
        <h2
          id="submit-event"
          class="text-2xl font-bold"
        >
          The event
        </h2>

        <UFormField
          label="Title"
          required
        >
          <UInput
            v-model="form.title"
            placeholder="Jazz night with The Quartet"
          />
        </UFormField>

        <div class="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <UFormField
            label="Date"
            required
            class="col-span-2 sm:col-span-1"
          >
            <UInput
              v-model="form.date"
              type="date"
            />
          </UFormField>
          <UFormField
            label="Starts"
            required
            class="col-span-2 sm:col-span-1"
          >
            <UInput
              v-model="form.showTime"
              type="time"
            />
          </UFormField>
          <UFormField label="Doors">
            <UInput
              v-model="form.doorsTime"
              type="time"
            />
          </UFormField>
          <UFormField label="Ends">
            <UInput
              v-model="form.endTime"
              type="time"
            />
          </UFormField>
        </div>

        <div v-if="!isEditMode">
          <USwitch
            v-model="form.repeat.enabled"
            label="It repeats"
          />
          <div
            v-if="form.repeat.enabled"
            class="mt-4 space-y-3"
          >
            <div class="grid grid-cols-2 gap-4">
              <UFormField label="How often">
                <USelect
                  v-model="form.repeat.frequency"
                  class="w-full"
                  :items="[
                    { label: 'Every week', value: 'weekly' },
                    { label: 'Every 2 weeks', value: 'biweekly' },
                  ]"
                />
              </UFormField>
              <UFormField label="How many times">
                <UInput
                  v-model.number="form.repeat.count"
                  type="number"
                  :min="2"
                  :max="8"
                  required
                />
              </UFormField>
            </div>
            <p
              v-if="recurringDates.length > 0"
              class="text-sm text-mute"
            >
              This adds {{ recurringDates.length }} events: {{ recurringDates.join(', ') }}.
            </p>
          </div>
        </div>

        <div>
          <p
            id="submit-artists"
            class="mb-1 text-sm font-medium"
          >
            Artists
          </p>
          <ArtistSearchInput
            v-model="form.artists"
            role="group"
            aria-labelledby="submit-artists"
          />
          <p class="mt-1 text-sm text-mute">
            If anyone is performing. Put the headliner first.
          </p>
        </div>

        <UFormField label="Description">
          <UTextarea
            v-model="form.description"
            :rows="4"
          />
        </UFormField>
      </section>

      <section
        class="space-y-5"
        aria-labelledby="submit-where"
      >
        <h2
          id="submit-where"
          class="text-2xl font-bold"
        >
          Where it is
        </h2>
        <UFormField
          v-if="isEditMode && (editVenueName || form.locationName)"
          label="Venue"
          help="The venue can't be changed. If it moved, submit it as a new event."
        >
          <UInput
            :model-value="editVenueName || form.locationName"
            disabled
          />
        </UFormField>
        <VenueAutocomplete
          v-else
          @update:venue-id="form.venueId = $event"
          @update:location-name="form.locationName = $event"
          @update:location-address="form.locationAddress = $event"
          @update:location-lat="form.locationLat = $event"
          @update:location-lng="form.locationLng = $event"
        />
      </section>

      <section
        class="space-y-5"
        aria-labelledby="submit-more"
      >
        <h2
          id="submit-more"
          class="text-2xl font-bold"
        >
          Tickets, links and a picture
        </h2>
        <div class="grid grid-cols-2 gap-4">
          <UFormField label="Price">
            <UInput
              v-model="form.coverCharge"
              placeholder="$10, or Free"
            />
          </UFormField>
          <UFormField label="Ages">
            <USelect
              v-model="form.ageRestriction"
              class="w-full"
              :items="ageRestrictionOptions"
            />
          </UFormField>
        </div>
        <UFormField label="Ticket link">
          <UInput
            v-model="form.ticketUrl"
            type="url"
            placeholder="https://"
          />
        </UFormField>
        <UFormField
          label="Event page"
          help="The venue's or organizer's own page about it, if there is one."
        >
          <UInput
            v-model="form.sourceUrl"
            type="url"
            placeholder="https://"
          />
        </UFormField>

        <div>
          <UFormField
            label="Picture"
            help="Paste a link to an image, or upload one up to 5 MB."
          >
            <div class="flex flex-wrap gap-2">
              <UInput
                v-model="form.imageUrl"
                type="url"
                placeholder="https://"
                class="min-w-0 flex-1 basis-56"
              />
              <UButton
                color="neutral"
                variant="outline"
                :loading="uploadingImage"
                @click="fileInputRef?.click()"
              >
                Upload
              </UButton>
            </div>
          </UFormField>
          <input
            ref="fileInputRef"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            class="hidden"
            @change="handleFileUpload"
          >
          <img
            v-if="form.imageUrl && !imagePreviewError"
            :src="form.imageUrl"
            alt="Your picture"
            class="mt-3 max-h-48 rounded-lg object-cover"
            @error="imagePreviewError = true"
          >
          <p
            v-else-if="form.imageUrl"
            role="alert"
            class="mt-2 text-sm text-danger"
          >
            That link doesn't open as an image. Use the address of the image itself, which usually ends in .jpg or .png. Google Drive share links don't work.
          </p>
        </div>
      </section>

      <div class="flex flex-wrap items-center gap-3 border-t border-line pt-6">
        <UButton
          type="submit"
          size="lg"
          :loading="submitting"
          :disabled="!isValid"
        >
          {{ isEditMode ? 'Save changes' : 'Submit for review' }}
        </UButton>
        <UButton
          color="neutral"
          variant="ghost"
          size="lg"
          :to="isEditMode ? '/account/added' : '/'"
        >
          Cancel
        </UButton>
        <p
          v-if="!isValid"
          class="w-full text-sm text-mute"
        >
          Add a title, date, start time and place to {{ isEditMode ? 'save' : 'submit' }} it.
        </p>
      </div>
    </form>
  </div>
</template>
