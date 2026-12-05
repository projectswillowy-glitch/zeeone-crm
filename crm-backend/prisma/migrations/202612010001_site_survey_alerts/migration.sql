-- These triggers are intentional: every enquiry write path shares the same clock.
-- Apply this migration SQL, not only `prisma db push`.
BEGIN;
ALTER TABLE "enquiry" ADD COLUMN "completedAt" TIMESTAMP(3), ADD COLUMN "surveyDueAt" TIMESTAMP(3);
ALTER TABLE "notification" ADD COLUMN "surveyEnquiryId" TEXT,
  ADD COLUMN "surveyAlertCycle" TIMESTAMP(3), ADD COLUMN "resolvedAt" TIMESTAMP(3);
ALTER TABLE "notification" ADD CONSTRAINT "notification_surveyEnquiryId_fkey"
  FOREIGN KEY ("surveyEnquiryId") REFERENCES "enquiry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "enquiry_status_surveyDueAt_idx" ON "enquiry"("status", "surveyDueAt");
CREATE INDEX "admission_enquiryId_idx" ON "admission"("enquiryId");
CREATE UNIQUE INDEX "notification_surveyEnquiryId_surveyAlertCycle_userId_key"
  ON "notification"("surveyEnquiryId", "surveyAlertCycle", "userId");

CREATE FUNCTION crm_site_survey_is_done(notes TEXT, admission_status TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE payload JSONB;
BEGIN
  IF admission_status = 'CANCELLED' THEN RETURN FALSE; END IF;
  -- A completed installation also proves that the survey step has been passed.
  IF admission_status = 'COMPLETED' THEN RETURN TRUE; END IF;
  BEGIN payload := notes::JSONB;
  EXCEPTION WHEN invalid_text_representation THEN RETURN FALSE;
  END;
  RETURN COALESCE(payload->>'timelineStep' IN (
    'SURVEY_COMPLETED', 'DOCUMENTS_VERIFIED', 'MATERIAL_DISPATCHED',
    'INSTALLATION_IN_PROGRESS', 'INSTALLED'
  ), FALSE);
END;
$$;
CREATE FUNCTION crm_track_enquiry_completion() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status"::TEXT = 'COMPLETED' THEN
    IF TG_OP = 'INSERT' THEN
      NEW."completedAt" := timezone('UTC', clock_timestamp());
    ELSIF OLD."status"::TEXT IS DISTINCT FROM 'COMPLETED' THEN
      NEW."completedAt" := timezone('UTC', clock_timestamp());
    ELSE
      NEW."completedAt" := OLD."completedAt";
    END IF;
    NEW."surveyDueAt" := NEW."completedAt" + INTERVAL '72 hours';
  ELSE
    NEW."completedAt" := NULL;
    NEW."surveyDueAt" := NULL;
  END IF;
  RETURN NEW;
END;
$$;
-- No trustworthy historical completion timestamp exists in the old schema.
-- Give existing completed enquiries a full 72 hours from rollout, never updatedAt.
UPDATE "enquiry" SET "completedAt" = timezone('UTC', CURRENT_TIMESTAMP),
  "surveyDueAt" = timezone('UTC', CURRENT_TIMESTAMP) + INTERVAL '72 hours'
WHERE "status"::TEXT = 'COMPLETED';
CREATE TRIGGER enquiry_completion_clock BEFORE INSERT OR UPDATE ON "enquiry"
FOR EACH ROW EXECUTE FUNCTION crm_track_enquiry_completion();

CREATE FUNCTION crm_resolve_enquiry_survey_alerts() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status"::TEXT <> 'COMPLETED' OR OLD."completedAt" IS DISTINCT FROM NEW."completedAt" THEN
    UPDATE "notification" SET "resolvedAt" = timezone('UTC', clock_timestamp()),
      "isRead" = TRUE, "updatedAt" = timezone('UTC', clock_timestamp())
    WHERE "surveyEnquiryId" = NEW.id AND "resolvedAt" IS NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER enquiry_resolve_survey_alerts AFTER UPDATE ON "enquiry"
FOR EACH ROW EXECUTE FUNCTION crm_resolve_enquiry_survey_alerts();

CREATE FUNCTION crm_resolve_submitted_survey_alerts() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."enquiryId" IS NOT NULL AND crm_site_survey_is_done(NEW."additionalNotes", NEW."status"::TEXT) THEN
    -- Serialize submission with the worker; an in-flight alert is resolved on commit.
    PERFORM 1 FROM "enquiry" WHERE id = NEW."enquiryId" FOR UPDATE;
    UPDATE "notification" SET "resolvedAt" = timezone('UTC', clock_timestamp()),
      "isRead" = TRUE, "updatedAt" = timezone('UTC', clock_timestamp())
    WHERE "surveyEnquiryId" = NEW."enquiryId" AND "resolvedAt" IS NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER admission_resolve_survey_alerts AFTER INSERT OR UPDATE ON "admission"
FOR EACH ROW EXECUTE FUNCTION crm_resolve_submitted_survey_alerts();

CREATE FUNCTION crm_process_site_survey_alerts(check_time TIMESTAMP DEFAULT timezone('UTC', clock_timestamp()))
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE enquiry_ids TEXT[]; notified_count INT; resolved_count INT;
BEGIN
  -- Concurrent/retried scheduler requests cannot duplicate work.
  IF NOT pg_try_advisory_xact_lock(61201, 1) THEN
    RETURN jsonb_build_object('notified', 0, 'resolved', 0, 'skipped', TRUE);
  END IF;
  -- Consistent lock ordering with status/submission triggers; skip in-flight edits.
  SELECT array_agg(id) INTO enquiry_ids FROM (
    SELECT e.id FROM "enquiry" e
    WHERE (e."status"::TEXT = 'COMPLETED' AND e."surveyDueAt" <= check_time)
      OR EXISTS (SELECT 1 FROM "notification" n WHERE n."surveyEnquiryId" = e.id AND n."resolvedAt" IS NULL)
    ORDER BY e.id FOR UPDATE OF e SKIP LOCKED
  ) locked;

  UPDATE "notification" n SET "resolvedAt" = check_time, "isRead" = TRUE, "updatedAt" = check_time
  FROM "enquiry" e
  WHERE e.id = n."surveyEnquiryId" AND e.id = ANY(enquiry_ids) AND n."resolvedAt" IS NULL
    AND (e."status"::TEXT <> 'COMPLETED' OR e."completedAt" IS DISTINCT FROM n."surveyAlertCycle"
      OR EXISTS (SELECT 1 FROM "admission" a WHERE a."enquiryId" = e.id AND crm_site_survey_is_done(a."additionalNotes", a."status"::TEXT))
      OR NOT EXISTS (SELECT 1 FROM "user" u WHERE u.id = n."userId" AND u."isActive" AND NOT COALESCE(u.banned, FALSE)
        AND (u.id = e."assignedToUserId" OR (e."branchId" IS NOT NULL AND u.branch = e."branchId" AND lower(trim(u.role)) IN ('manager', 'branch manager')))));
  GET DIAGNOSTICS resolved_count = ROW_COUNT;

  INSERT INTO "notification" (id, "userId", title, message, type, link, "isRead", "createdAt", "updatedAt", "surveyEnquiryId", "surveyAlertCycle")
  SELECT 'survey_' || md5(e.id || ':' || e."completedAt"::TEXT || ':' || u.id), u.id,
    'Site survey overdue',
    'No completed site survey has been recorded for ' || e."candidateName" || ' within 3 days of enquiry completion.',
    'GENERAL', '/enquiries/' || e.id, FALSE, check_time, check_time, e.id, e."completedAt"
  FROM "enquiry" e JOIN "user" u ON u."isActive" AND NOT COALESCE(u.banned, FALSE)
    AND (u.id = e."assignedToUserId" OR (e."branchId" IS NOT NULL AND u.branch = e."branchId" AND lower(trim(u.role)) IN ('manager', 'branch manager')))
  WHERE e.id = ANY(enquiry_ids) AND e."status"::TEXT = 'COMPLETED' AND e."surveyDueAt" <= check_time
    AND NOT EXISTS (SELECT 1 FROM "admission" a WHERE a."enquiryId" = e.id AND crm_site_survey_is_done(a."additionalNotes", a."status"::TEXT))
  ON CONFLICT ("surveyEnquiryId", "surveyAlertCycle", "userId") DO UPDATE
    SET "resolvedAt" = NULL, "isRead" = FALSE, "createdAt" = EXCLUDED."createdAt", "updatedAt" = EXCLUDED."updatedAt",
      message = EXCLUDED.message
    WHERE "notification"."resolvedAt" IS NOT NULL;
  GET DIAGNOSTICS notified_count = ROW_COUNT;
  RETURN jsonb_build_object('notified', notified_count, 'resolved', resolved_count, 'skipped', FALSE);
END;
$$;
COMMIT;
