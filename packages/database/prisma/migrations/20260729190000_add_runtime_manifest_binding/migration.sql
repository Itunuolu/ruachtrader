-- Bind each assigned terminal instance to one service-published immutable runtime manifest.
ALTER TABLE "terminal_instances"
  ADD COLUMN "runtimeManifestDigest" TEXT,
  ADD COLUMN "runtimeManifestGeneration" INTEGER;

ALTER TABLE "terminal_instances"
  ADD CONSTRAINT "terminal_instances_runtime_manifest_binding_check"
  CHECK (
    (
      "runtimeManifestDigest" IS NULL
      AND "runtimeManifestGeneration" IS NULL
    )
    OR
    (
      "runtimeManifestDigest" IS NOT NULL
      AND "runtimeManifestGeneration" IS NOT NULL
      AND
      "runtimeManifestDigest" ~ '^[0-9a-f]{64}$'
      AND "runtimeManifestGeneration" > 0
    )
  );

CREATE INDEX "terminal_instances_runtimeManifestDigest_idx"
  ON "terminal_instances"("runtimeManifestDigest");
