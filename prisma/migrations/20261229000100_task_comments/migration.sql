CREATE TABLE "TaskComment" (
    "id" UUID NOT NULL,
    "taskId" TEXT NOT NULL,
    "authorId" TEXT,
    "body" VARCHAR(2000) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedAt" TIMESTAMP(3),
    CONSTRAINT "TaskComment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TaskComment_taskId_createdAt_id_idx" ON "TaskComment"("taskId", "createdAt", "id");
CREATE INDEX "TaskComment_authorId_idx" ON "TaskComment"("authorId");
ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_taskId_fkey"
    FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_authorId_fkey"
    FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE FUNCTION vibeboard_notify_task_comment() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
    task_id TEXT := CASE WHEN TG_OP = 'DELETE' THEN OLD."taskId" ELSE NEW."taskId" END;
    board_id TEXT;
BEGIN
    EXECUTE format('SELECT "boardId" FROM %I."Task" WHERE "id" = $1', TG_TABLE_SCHEMA)
        INTO board_id USING task_id;
    IF board_id IS NOT NULL THEN
        EXECUTE format('UPDATE %I."Board" SET "revision" = "revision" + 1 WHERE "id" = $1', TG_TABLE_SCHEMA)
            USING board_id;
        PERFORM pg_notify('vibeboard_board', board_id);
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER vibeboard_task_comment_changed
AFTER INSERT OR UPDATE OR DELETE ON "TaskComment"
FOR EACH ROW EXECUTE FUNCTION vibeboard_notify_task_comment();
