ALTER TABLE "Board" ADD COLUMN "generation" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Whiteboard" ADD COLUMN "generation" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "BoardVersion" (
    "boardId" TEXT NOT NULL REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "revision" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "author" TEXT,
    "label" TEXT NOT NULL,
    "contents" JSONB NOT NULL,
    CONSTRAINT "BoardVersion_pkey" PRIMARY KEY ("boardId", "revision")
);

CREATE TABLE "WhiteboardVersion" (
    "whiteboardId" TEXT NOT NULL REFERENCES "Whiteboard"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "revision" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "author" TEXT,
    "label" TEXT NOT NULL,
    "document" BYTEA,
    CONSTRAINT "WhiteboardVersion_pkey" PRIMARY KEY ("whiteboardId", "revision")
);

CREATE FUNCTION vibeboard_history_contents(schema_name TEXT, board_id TEXT) RETURNS JSONB
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
    contents JSONB;
BEGIN
    EXECUTE format($query$
        WITH tasks AS (SELECT * FROM %1$I."Task" WHERE "boardId" = $1)
        SELECT jsonb_build_object(
            'tasks', COALESCE((SELECT jsonb_agg(to_jsonb(t) - 'boardId' - 'workspaceId' ORDER BY t."positionedAt", t.id) FROM tasks t), '[]'::jsonb),
            'assignments', COALESCE((SELECT jsonb_agg(to_jsonb(a) - 'workspaceId' ORDER BY a."taskId", a."userId")
                FROM %1$I."TaskAssignee" a JOIN tasks t ON t.id = a."taskId"), '[]'::jsonb),
            'comments', COALESCE((SELECT jsonb_agg(to_jsonb(c) - 'id' ORDER BY c."createdAt", c.id)
                FROM %1$I."TaskComment" c JOIN tasks t ON t.id = c."taskId"), '[]'::jsonb)
        )
    $query$, schema_name) INTO contents USING board_id;
    RETURN contents;
END;
$$;

INSERT INTO "BoardVersion" ("boardId", "revision", "label", "contents")
SELECT id, revision, 'History enabled', vibeboard_history_contents(current_schema(), id) FROM "Board";

INSERT INTO "WhiteboardVersion" ("whiteboardId", "revision", "label", "document")
SELECT id, revision, 'History enabled', document FROM "Whiteboard";

CREATE FUNCTION vibeboard_capture_board_version() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
    latest INTEGER;
    actor TEXT := NULLIF(current_setting('vibeboard.history_actor', true), '');
    label TEXT := COALESCE(NULLIF(current_setting('vibeboard.history_label', true), ''),
        CASE WHEN TG_OP = 'INSERT' THEN 'Board created' ELSE 'Board updated' END);
BEGIN
    -- Several task changes can update the same board in one transaction.
    -- Snapshot the final revision once, after assignments and comments are in place.
    EXECUTE format('SELECT revision FROM %I."Board" WHERE id = $1', TG_TABLE_SCHEMA)
        INTO latest USING NEW.id;
    IF latest IS NULL OR latest <> NEW.revision THEN RETURN NULL; END IF;

    EXECUTE format(
        'INSERT INTO %1$I."BoardVersion" ("boardId", revision, author, label, contents)
         VALUES ($1, $2, (SELECT COALESCE(name, email) FROM %1$I."User" WHERE id = $3), $4, %1$I.vibeboard_history_contents($5, $1))
         ON CONFLICT DO NOTHING', TG_TABLE_SCHEMA
    ) USING NEW.id, NEW.revision, actor, label, TG_TABLE_SCHEMA;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER vibeboard_board_version
AFTER INSERT OR UPDATE OF revision ON "Board"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION vibeboard_capture_board_version();

CREATE FUNCTION vibeboard_capture_whiteboard_version() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
    actor TEXT := NULLIF(current_setting('vibeboard.history_actor', true), '');
    label TEXT := COALESCE(NULLIF(current_setting('vibeboard.history_label', true), ''),
        CASE WHEN TG_OP = 'INSERT' THEN 'Whiteboard created' ELSE 'Canvas updated' END);
BEGIN
    EXECUTE format(
        'INSERT INTO %1$I."WhiteboardVersion" ("whiteboardId", revision, author, label, document)
         VALUES ($1, $2, (SELECT COALESCE(name, email) FROM %1$I."User" WHERE id = $3), $4, $5)
         ON CONFLICT DO NOTHING', TG_TABLE_SCHEMA
    ) USING NEW.id, NEW.revision, actor, label, NEW.document;
    RETURN NULL;
END;
$$;

CREATE TRIGGER vibeboard_whiteboard_version
AFTER INSERT OR UPDATE OF revision ON "Whiteboard"
FOR EACH ROW EXECUTE FUNCTION vibeboard_capture_whiteboard_version();
