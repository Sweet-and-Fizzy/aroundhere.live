import prisma from '../../utils/prisma'
import { createPrismaRegionStore } from '../../services/regions/store'
import { llmService } from '../../services/llm'
import { resolveRegionForVenue } from '../../services/regions/resolve'
import { geocodeAddress, buildFullAddress } from '../../services/geocoding'
import { freeVenueSlug, venueSlugBase } from '../../utils/venue-slug'

export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  const { venueData } = body

  if (!venueData?.name || !venueData?.website) {
    throw createError({
      statusCode: 400,
      message: 'Name and website are required',
    })
  }

  let latitude: number | null = venueData.latitude ?? null
  let longitude: number | null = venueData.longitude ?? null
  if (latitude == null || longitude == null) {
    const fullAddress = buildFullAddress(venueData)
    const geocoded = fullAddress ? await geocodeAddress(fullAddress) : null
    if (geocoded) {
      latitude = geocoded.lat
      longitude = geocoded.lng
    }
  }

  const { regionId } = await resolveRegionForVenue(
    { store: createPrismaRegionStore(prisma), llm: llmService },
    { city: venueData.city, state: venueData.state, latitude, longitude },
  )
  const region = { id: regionId }

  // Unique across the whole site, not only within the venue's region
  const slug = await freeVenueSlug(prisma, venueSlugBase(venueData.name))

  // Create venue
  const venue = await prisma.venue.create({
    data: {
      name: venueData.name,
      slug,
      regionId: region.id,
      latitude,
      longitude,
      website: venueData.website,
      address: venueData.address || null,
      city: venueData.city || null,
      state: venueData.state || null,
      postalCode: venueData.postalCode || null,
      phone: venueData.phone || null,
      description: venueData.description || null,
      venueType: venueData.venueType || 'OTHER',
      capacity: venueData.capacity || null,
      logoUrl: venueData.logoUrl || null,
      imageUrl: venueData.imageUrl || null,
      isActive: true,
    },
  })

  try {
    await createPrismaRegionStore(prisma).recomputeRegionStats([region.id])
  } catch (err) {
    console.warn('[Regions] recomputeRegionStats failed after venue commit:', err)
  }

  return {
    success: true,
    venue,
  }
})
