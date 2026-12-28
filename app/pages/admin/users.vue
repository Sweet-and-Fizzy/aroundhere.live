<script setup lang="ts">
definePageMeta({
  middleware: 'admin',
})

const { user: currentUser } = useUserSession()

const { data: response, refresh } = await useFetch('/api/admin/users')
const users = computed(() => response.value?.users || [])

const saving = ref<string | null>(null)

async function updateRole(userId: string, newRole: string) {
  saving.value = userId
  try {
    await $fetch(`/api/admin/users/${userId}`, {
      method: 'PUT',
      body: { role: newRole },
    })
    refresh()
  } catch (error: any) {
    alert(error.data?.message || 'Failed to update role')
  } finally {
    saving.value = null
  }
}

async function toggleActive(userId: string, isActive: boolean) {
  saving.value = userId
  try {
    await $fetch(`/api/admin/users/${userId}`, {
      method: 'PUT',
      body: { isActive },
    })
    refresh()
  } catch (error: any) {
    alert(error.data?.message || 'Failed to update user')
  } finally {
    saving.value = null
  }
}

function formatDate(date: string) {
  return new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

useSeoMeta({
  title: 'Admin - Users',
  description: 'Manage users and roles',
})
</script>

<template>
  <div class="px-4 py-8 max-w-5xl mx-auto">
    <div class="flex justify-between items-center mb-6">
      <h1 class="text-3xl font-bold">
        Users
      </h1>
      <span class="text-sm text-mute">
        {{ users.length }} user{{ users.length === 1 ? '' : 's' }}
      </span>
    </div>

    <div class="border border-line rounded-lg overflow-x-auto">
      <table class="min-w-full divide-y divide-line">
        <thead class="bg-soft">
          <tr>
            <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
              User
            </th>
            <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
              Role
            </th>
            <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
              Status
            </th>
            <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
              Joined
            </th>
          </tr>
        </thead>
        <tbody class="bg-paper divide-y divide-line">
          <tr
            v-for="user in users"
            :key="user.id"
            :class="{ 'opacity-50': !user.isActive }"
          >
            <td class="px-6 py-4 whitespace-nowrap">
              <div class="flex items-center">
                <div>
                  <div class="font-medium text-ink">
                    {{ user.displayName || user.email }}
                  </div>
                  <div
                    v-if="user.displayName"
                    class="text-sm text-mute"
                  >
                    {{ user.email }}
                  </div>
                  <div
                    v-if="user.id === currentUser?.id"
                    class="text-xs text-ink"
                  >
                    (you)
                  </div>
                </div>
              </div>
            </td>
            <td class="px-6 py-4 whitespace-nowrap">
              <select
                :value="user.role"
                :disabled="saving === user.id || user.id === currentUser?.id"
                class="text-sm border-[1.5px] border-ink bg-paper placeholder:text-mute rounded px-2 py-1 disabled:opacity-50 disabled:cursor-not-allowed"
                @change="(e) => updateRole(user.id, (e.target as HTMLSelectElement).value)"
              >
                <option value="ADMIN">
                  Admin
                </option>
                <option value="MODERATOR">
                  Moderator
                </option>
                <option value="USER">
                  User
                </option>
              </select>
            </td>
            <td class="px-6 py-4 whitespace-nowrap">
              <div class="flex items-center gap-2">
                <span
                  class="px-2 py-1 text-xs font-medium rounded"
                  :class="user.isActive ? 'bg-soft text-ink' : 'bg-paper ring-1 ring-inset ring-danger text-danger'"
                >
                  {{ user.isActive ? 'Active' : 'Inactive' }}
                </span>
                <button
                  v-if="user.id !== currentUser?.id"
                  :disabled="saving === user.id"
                  class="text-xs text-mute hover:text-ink disabled:opacity-50"
                  @click="toggleActive(user.id, !user.isActive)"
                >
                  {{ user.isActive ? 'Deactivate' : 'Activate' }}
                </button>
              </div>
            </td>
            <td class="px-6 py-4 whitespace-nowrap text-sm text-mute">
              {{ formatDate(user.createdAt) }}
            </td>
          </tr>
          <tr v-if="users.length === 0">
            <td
              colspan="4"
              class="px-6 py-8 text-center text-mute"
            >
              No users found.
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="mt-6 text-sm text-mute">
      <p><strong>Roles:</strong></p>
      <ul class="list-disc list-inside mt-1">
        <li><strong>Admin</strong> - Full access, can manage users and assign roles</li>
        <li><strong>Moderator</strong> - Can access admin pages to manage venues and scrapers</li>
        <li><strong>User</strong> - Standard user, no admin access</li>
      </ul>
    </div>
  </div>
</template>
