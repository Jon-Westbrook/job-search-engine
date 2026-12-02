-- Saved/Analysis was a temporary triage pipeline, not an application outcome.
-- Remove that obsolete state and its event trail while keeping real application records.
UPDATE jobs SET availability_status = 'closed' WHERE closed_at IS NOT NULL;

DROP TRIGGER application_events_no_delete;

DELETE FROM imports
WHERE application_id IN (SELECT id FROM applications WHERE status = 'saved');

DELETE FROM application_events
WHERE application_id IN (SELECT id FROM applications WHERE status = 'saved');

UPDATE jobs
SET stage = 'inbox'
WHERE stage = 'analysis';

DELETE FROM applications WHERE status = 'saved';

UPDATE applications SET origin = 'manual' WHERE origin = 'progress';
UPDATE applications SET stage = 'tracked';

CREATE TRIGGER application_events_no_delete BEFORE DELETE ON application_events
BEGIN SELECT RAISE(ABORT, 'application_events is append-only'); END;
