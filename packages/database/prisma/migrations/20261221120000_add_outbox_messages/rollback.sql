-- Rolling this back discards every delivery record, including actions that
-- were committed but not yet published. Run it only with the API and the
-- workers stopped, after confirming no row is still PENDING or PUBLISHING.
DROP TABLE IF EXISTS "outbox_messages";

DROP TYPE IF EXISTS "OutboxStatus";
