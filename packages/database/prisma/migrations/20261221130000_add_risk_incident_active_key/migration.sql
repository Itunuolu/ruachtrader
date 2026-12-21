-- One active incident per policy and rule, enforced by the database.
-- Evaluations used to look for an active incident and then create one, which
-- two concurrent evaluations could both do. The key is null once an incident
-- is resolved or dismissed, so history is unlimited; nulls do not collide in
-- a unique index.

ALTER TABLE "risk_incidents" ADD COLUMN "activeKey" TEXT;

-- Give the key to the oldest active incident of each policy and rule. A
-- newer duplicate from before this constraint keeps its status and history;
-- it is simply not the incident later evaluations find.
UPDATE "risk_incidents" AS incident
SET "activeKey" = incident."policyId"::text || ':' || incident."incidentType"
FROM (
  SELECT DISTINCT ON ("policyId", "incidentType") "id"
  FROM "risk_incidents"
  WHERE "status" IN ('OPEN', 'ACKNOWLEDGED', 'ESCALATED')
  ORDER BY "policyId", "incidentType", "createdAt", "id"
) AS keeper
WHERE incident."id" = keeper."id";

CREATE UNIQUE INDEX "risk_incidents_activeKey_key" ON "risk_incidents"("activeKey");
