ALTER TABLE "Board" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;

CREATE FUNCTION vibeboard_notify_task() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
    board_id TEXT := CASE WHEN TG_OP = 'DELETE' THEN OLD."boardId" ELSE NEW."boardId" END;
BEGIN
    EXECUTE format('UPDATE %I."Board" SET "revision" = "revision" + 1 WHERE "id" = $1', TG_TABLE_SCHEMA) USING board_id;
    PERFORM pg_notify('vibeboard_board', board_id);
    RETURN NULL;
END;
$$;

CREATE TRIGGER vibeboard_task_changed
AFTER INSERT OR UPDATE OR DELETE ON "Task"
FOR EACH ROW EXECUTE FUNCTION vibeboard_notify_task();

CREATE FUNCTION vibeboard_notify_membership() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
    workspace_id TEXT := CASE WHEN TG_OP = 'DELETE' THEN OLD."workspaceId" ELSE NEW."workspaceId" END;
BEGIN
    EXECUTE format('UPDATE %I."Board" SET "revision" = "revision" + 1 WHERE "workspaceId" = $1', TG_TABLE_SCHEMA) USING workspace_id;
    PERFORM pg_notify('vibeboard_membership', workspace_id);
    RETURN NULL;
END;
$$;

CREATE TRIGGER vibeboard_membership_changed
AFTER INSERT OR UPDATE OR DELETE ON "Membership"
FOR EACH ROW EXECUTE FUNCTION vibeboard_notify_membership();
