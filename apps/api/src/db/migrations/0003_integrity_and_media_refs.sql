CREATE TABLE IF NOT EXISTS "published_content_media" (
	"organization_id" uuid NOT NULL,
	"content_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	CONSTRAINT "published_content_media_organization_id_content_id_media_id_pk" PRIMARY KEY("organization_id","content_id","media_id")
);
--> statement-breakpoint
ALTER TABLE "content_revisions" ADD CONSTRAINT "uq_revisions_id_content_org" UNIQUE("id","content_id","organization_id");--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "uq_media_assets_id_org" UNIQUE("id","organization_id");--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "uq_webhook_endpoints_id_org" UNIQUE("id","organization_id");--> statement-breakpoint
ALTER TABLE "webhook_deliveries" DROP CONSTRAINT IF EXISTS "webhook_deliveries_endpoint_id_webhook_endpoints_id_fk";
--> statement-breakpoint
ALTER TABLE "published_content_media" ADD CONSTRAINT "fk_pub_content_media_content_org" FOREIGN KEY ("content_id","organization_id") REFERENCES "public"."contents"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_content_media" ADD CONSTRAINT "fk_pub_content_media_asset_org" FOREIGN KEY ("media_id","organization_id") REFERENCES "public"."media_assets"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_pub_content_media_org_media" ON "published_content_media" USING btree ("organization_id","media_id");--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "fk_webhook_deliveries_endpoint_org" FOREIGN KEY ("endpoint_id","organization_id") REFERENCES "public"."webhook_endpoints"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_api_keys_org_created" ON "api_keys" USING btree ("organization_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_localizations_org_published" ON "content_localizations" USING btree ("organization_id","locale","slug") WHERE "content_localizations"."status" = 'published';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_revisions_document_gin" ON "content_revisions" USING gin ("document_json" jsonb_path_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_contents_org_published" ON "contents" USING btree ("organization_id","published_revision_id") WHERE "contents"."published_revision_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_locales_org_default" ON "locales" USING btree ("organization_id") WHERE "locales"."is_default" = true;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_media_assets_org_created" ON "media_assets" USING btree ("organization_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_member_roles_org_member" ON "member_roles" USING btree ("organization_id","organization_member_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_role_permissions_org_role" ON "role_permissions" USING btree ("organization_id","role_id");--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "chk_webhook_deliveries_status" CHECK ("webhook_deliveries"."status" IN ('pending', 'delivered', 'failed'));--> statement-breakpoint
ALTER TABLE "contents" ADD CONSTRAINT "fk_contents_current_revision" FOREIGN KEY ("current_revision_id","id","organization_id") REFERENCES "public"."content_revisions"("id","content_id","organization_id") ON DELETE no action ON UPDATE no action DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "contents" ADD CONSTRAINT "fk_contents_published_revision" FOREIGN KEY ("published_revision_id","id","organization_id") REFERENCES "public"."content_revisions"("id","content_id","organization_id") ON DELETE no action ON UPDATE no action DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "published_content_media" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "published_content_media" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_published_content_media" ON "published_content_media";--> statement-breakpoint
CREATE POLICY "tenant_isolation_published_content_media" ON "published_content_media"
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "published_content_media" TO cms_app;--> statement-breakpoint
CREATE OR REPLACE FUNCTION lookup_api_key_by_hash(p_key_hash TEXT)
RETURNS TABLE (
  id UUID,
  organization_id UUID,
  scopes_json JSONB
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT k.id, k.organization_id, k.scopes_json
  FROM api_keys k
  JOIN organizations o ON o.id = k.organization_id
  WHERE k.key_hash = p_key_hash
    AND k.revoked_at IS NULL
    AND (k.expires_at IS NULL OR k.expires_at > NOW())
    AND o.status = 'active'
  LIMIT 1;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION lookup_api_key_by_hash(TEXT) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION lookup_api_key_by_hash(TEXT) TO cms_app;--> statement-breakpoint
INSERT INTO "published_content_media" ("organization_id", "content_id", "media_id")
SELECT DISTINCT c.organization_id, c.id, m.id
FROM "contents" c
JOIN "content_revisions" r ON r.id = c.published_revision_id AND r.organization_id = c.organization_id
JOIN "media_assets" m ON m.organization_id = c.organization_id
WHERE c.published_revision_id IS NOT NULL
  AND (
    r.document_json @> jsonb_build_object('blocks', jsonb_build_array(jsonb_build_object('type', 'image', 'data', jsonb_build_object('mediaId', m.id::text))))
    OR EXISTS (
      SELECT 1
      FROM jsonb_each(COALESCE(r.metadata_json -> 'localizations', '{}'::jsonb)) AS loc
      WHERE (loc.value -> 'document') @> jsonb_build_object('blocks', jsonb_build_array(jsonb_build_object('type', 'image', 'data', jsonb_build_object('mediaId', m.id::text))))
    )
  )
ON CONFLICT DO NOTHING;