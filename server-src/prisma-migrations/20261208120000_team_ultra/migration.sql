-- TEAM Ultra (2026-12-08): TEAM seats with Centrio VPN for every employee. Additive only.
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "ultraUntil" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "autoRenewUltra" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "teamPlan" TEXT;

CREATE TABLE IF NOT EXISTS "TeamVpnAccess" (
  "id" TEXT NOT NULL, "orgId" TEXT NOT NULL, "userId" TEXT NOT NULL, "mode" TEXT NOT NULL,
  "activeKey" TEXT, "status" TEXT NOT NULL,
  "subscriptionId" TEXT, "subscriptionUrl" TEXT, "expiresAt" TIMESTAMP(3),
  "chargedUsdMinor" INTEGER NOT NULL DEFAULT 0, "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TeamVpnAccess_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TeamVpnAccess_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "TeamVpnAccess_activeKey_key" ON "TeamVpnAccess"("activeKey");
CREATE INDEX IF NOT EXISTS "TeamVpnAccess_orgId_status_idx" ON "TeamVpnAccess"("orgId", "status");
CREATE INDEX IF NOT EXISTS "TeamVpnAccess_mode_status_updatedAt_idx" ON "TeamVpnAccess"("mode", "status", "updatedAt");
