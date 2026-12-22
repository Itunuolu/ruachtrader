-- Rolling this back drops the key column. Run it only with the API and the
-- workers stopped, because both read and write the column.
DROP INDEX IF EXISTS "risk_incidents_activeKey_key";

ALTER TABLE "risk_incidents" DROP COLUMN IF EXISTS "activeKey";
