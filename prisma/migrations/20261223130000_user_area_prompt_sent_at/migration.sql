-- When an account with no usable area was emailed to choose one. Additive and
-- nullable, with no backfill: every existing account starts as "not yet asked".
ALTER TABLE "users" ADD COLUMN "areaPromptSentAt" TIMESTAMP(3);
