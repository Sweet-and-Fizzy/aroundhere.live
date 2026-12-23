-- A venue's address (slug) becomes unique across the whole site, not only within
-- its region, so /venues/<slug> and a scraper's venue can only mean one place.
-- This fails, changing nothing, if two venues already share an address.
DROP INDEX "venues_regionId_slug_key";
CREATE UNIQUE INDEX "venues_slug_key" ON "venues"("slug");
