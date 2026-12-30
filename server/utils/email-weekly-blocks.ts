/**
 * Copy and small helpers for the weekly email. Kept out of email.ts so they can
 * be tested without constructing the Resend client.
 */
import type { Prisma } from '@prisma/client'
import type { RegionSummary } from '../services/recommendations/listing-region'
import { CHOOSE_AREA_PATH } from '../../shared/utils/chooseArea'
import { USABLE_AREA } from './account-area'
import { aside, escapeHtml, link, note } from './email-look'

// Under a week by enough that someone reached by a rerun a day or so late is
// still due the next Wednesday
const COOLDOWN_MS = 5 * 24 * 60 * 60 * 1000
const SEND_PAUSE_MS = 600

/**
 * An address counts as confirmed once its owner has proved it is theirs, or
 * once the account has already had a weekly email (accounts from before
 * addresses were confirmed). Artist alerts go by the same rule.
 */
export const CONFIRMED_ADDRESS = {
  OR: [{ emailVerified: true }, { lastRecommendationSent: { not: null } }],
} satisfies Prisma.UserWhereInput

/**
 * Who the scheduled run writes to. A first email needs a confirmed address,
 * since accounts are created before anyone proves they own the address. An
 * account with a usable area is due the weekly email once a week. One with
 * none is asked once to choose an area, and then left alone until it has one.
 */
export function weeklyRecipientWhere(now: Date): Prisma.UserWhereInput {
  return {
    enableRecommendations: true,
    isActive: true,
    AND: [
      CONFIRMED_ADDRESS,
      {
        OR: [
          {
            region: USABLE_AREA,
            OR: [
              { lastRecommendationSent: null },
              { lastRecommendationSent: { lt: new Date(now.getTime() - COOLDOWN_MS) } },
            ],
          },
          {
            areaPromptSentAt: null,
            OR: [{ regionId: null }, { region: { isNot: USABLE_AREA } }],
          },
        ],
      },
    ],
  }
}

/** Resend rejects bursts, and a rejected send would wait until next week. */
export function pauseBetweenSends(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, SEND_PAUSE_MS))
}

export function firstEmailIntro(regionName: string | null): string {
  const whatWeSend = regionName
    ? `Every Wednesday we send event listings for ${regionName}, plus picks based on what you like.`
    : 'Every Wednesday we send picks based on what you like.'
  return `Welcome to the AroundHere.live Wednesday email. ${whatWeSend} You're getting this because you have an AroundHere.live account. You can unsubscribe any time with the link at the bottom of this email.`
}

export function renderFirstEmailIntro(regionName: string | null): string {
  return aside(firstEmailIntro(regionName === null ? null : escapeHtml(regionName)))
}

// The one email an account with no area gets, asking it to choose
export const AREA_PROMPT_SUBJECT = 'Choose your area for the Wednesday email'
export const AREA_PROMPT_LINE = "Pick your area and we'll send what's happening there each Wednesday."
export const AREA_PROMPT_LINK = 'Choose your area'

export function areaPromptUrl(baseUrl: string): string {
  return `${baseUrl}${CHOOSE_AREA_PATH}`
}

const inWords = (names: string[]) => new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(names)

const AREA_NOTE_LINK = 'Change or add areas'

function areaNoteCopy(areaName: string, alsoCovers: string[]): { lead: string; link: string } {
  return alsoCovers.length > 0
    ? { lead: `Listings for ${areaName}. Picks and artists you follow also cover ${inWords(alsoCovers)}.`, link: AREA_NOTE_LINK }
    : { lead: `Listings for ${areaName}.`, link: AREA_NOTE_LINK }
}

// An account with an area is told which one each week, any others it follows,
// and where to change them. `areaName` is the area as written in a sentence.
export function renderAreaNote(areaName: string, baseUrl: string, alsoCovers: string[] = []): string {
  const copy = areaNoteCopy(areaName, alsoCovers)
  return note(`${escapeHtml(copy.lead)} ${link(`${baseUrl}/account/profile`, copy.link)}`)
}

export function areaNoteText(areaName: string, baseUrl: string, alsoCovers: string[] = []): string {
  const copy = areaNoteCopy(areaName, alsoCovers)
  return `${copy.lead} ${copy.link}: ${baseUrl}/account/profile`
}

/** The same week in the other areas an account follows: a link for each. */
export interface OtherArea { name: string; path: string }
const OTHER_AREAS_LEAD = 'This week in your other areas:'

export function renderOtherAreas(areas: OtherArea[], listUrl: (path: string) => string): string {
  if (areas.length === 0) return ''
  return note(`${OTHER_AREAS_LEAD} ${areas.map(area => link(listUrl(area.path), escapeHtml(area.name))).join(', ')}`)
}

export function otherAreasText(areas: OtherArea[], listUrl: (path: string) => string): string {
  return [OTHER_AREAS_LEAD, ...areas.map(area => `${area.name}: ${listUrl(area.path)}`)].join('\n')
}

function interestsNoteCopy(hasTasteProfile: boolean): { lead: string; link: string } {
  return hasTasteProfile
    ? { lead: 'Picks not quite right?', link: 'Update your interests' }
    : { lead: 'Want picks chosen for you?', link: "Tell us what you're into" }
}

function renderInterestsNote(hasTasteProfile: boolean, baseUrl: string): string {
  const copy = interestsNoteCopy(hasTasteProfile)
  return note(`${copy.lead} ${link(`${baseUrl}/account/likes`, copy.link)}`)
}

export function interestsNoteText(hasTasteProfile: boolean, baseUrl: string): string {
  const { lead, link } = interestsNoteCopy(hasTasteProfile)
  return `${lead} ${link}: ${baseUrl}/account/likes`
}

/** HTML blocks for one email. A block that shouldn't show is an empty string. */
export function weeklyEmailBlocks(
  data: { isFirstEmail?: boolean; areaName: string; alsoCovers?: string[]; hasTasteProfile: boolean },
  hasListings: boolean,
  baseUrl: string,
): { intro: string; interestsNote: string } {
  return {
    intro: data.isFirstEmail ? renderFirstEmailIntro(hasListings ? data.areaName : null) : '',
    // The line naming the area sits quietly beside the interests note
    interestsNote: `${renderInterestsNote(data.hasTasteProfile, baseUrl)}${renderAreaNote(data.areaName, baseUrl, data.alsoCovers)}`,
  }
}

/** What the listings hold, by the kinds of event the person chose, and where to change that. */
export function listingsNote(chosenKinds: string[]): { about: string; ask: string; link: string } {
  if (chosenKinds.length === 0) {
    return { about: 'Everything coming up around your area this week.', ask: 'Only want some kinds of event?', link: 'Choose them' }
  }
  const about = chosenKinds.every(kind => kind === 'MUSIC')
    ? 'All the music around your area this week.'
    : 'Music, plus the kinds of event you chose.'
  return { about, ask: '', link: 'Change the kinds' }
}

/** The state behind a send or skip, so a log line alone can explain it. */
export function describeRun(input: {
  hasTaste: boolean
  ranked: number
  region: RegionSummary | null
  listings: number
}): string {
  const region = input.region?.name ?? 'none'
  return `taste=${input.hasTaste ? 'yes' : 'no'} ranked=${input.ranked} region=${region} listings=${input.listings}`
}

// The one line under a pick in the text email. The note describes the show, so
// it stands in for the event summary instead of following it.
export function pickDetailLine(note: string | undefined, summary: string | null | undefined): string {
  return note || summary || ''
}
