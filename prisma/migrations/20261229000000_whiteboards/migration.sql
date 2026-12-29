CREATE TABLE "Whiteboard" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" VARCHAR(70) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "document" BYTEA,
    CONSTRAINT "Whiteboard_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Whiteboard_workspaceId_createdAt_idx" ON "Whiteboard"("workspaceId", "createdAt");
ALTER TABLE "Whiteboard" ADD CONSTRAINT "Whiteboard_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE FUNCTION vibeboard_notify_whiteboard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
    PERFORM pg_notify('vibeboard_whiteboard', NEW."id");
    RETURN NULL;
END;
$$;

CREATE TRIGGER vibeboard_whiteboard_changed
AFTER UPDATE OF "revision" ON "Whiteboard"
FOR EACH ROW EXECUTE FUNCTION vibeboard_notify_whiteboard();
