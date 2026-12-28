import prisma from '../utils/prisma'
import { sitemapPaths, sitemapXml } from '../utils/sitemap'

/** Every public page, for search engines. robots.txt says where it is. */
export default defineEventHandler(async (event) => {
  const xml = sitemapXml(useRuntimeConfig(event).public.siteUrl, await sitemapPaths(prisma))
  setHeader(event, 'Content-Type', 'application/xml; charset=utf-8')
  setHeader(event, 'Cache-Control', 'public, max-age=3600')
  return xml
})
