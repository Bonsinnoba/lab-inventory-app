CREATE TABLE IF NOT EXISTS server_resource_retention_rules (
    project_id uuid NOT NULL,
    file_group text NOT NULL CHECK (file_group IN ('all','pdf','image','video')),
    expires_at timestamptz,
    scope_kind text NOT NULL DEFAULT 'project' CHECK (scope_kind IN ('project','folder','file')),
    include_future boolean NOT NULL DEFAULT false,
    PRIMARY KEY (project_id, file_group)
);

ALTER TABLE server_resource_retention_rules
    ADD COLUMN IF NOT EXISTS scope_kind text NOT NULL DEFAULT 'project' CHECK (scope_kind IN ('project','folder','file')),
    ADD COLUMN IF NOT EXISTS include_future boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS server_resource_retention_members (
    project_id uuid NOT NULL,
    file_group text NOT NULL,
    resource_id uuid NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    PRIMARY KEY (project_id, file_group, resource_id),
    FOREIGN KEY (project_id, file_group)
      REFERENCES server_resource_retention_rules(project_id, file_group) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS server_resource_retention_member_resource
    ON server_resource_retention_members(resource_id);

CREATE OR REPLACE FUNCTION enforce_server_resource_retention() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM server_resource_retention_members m
        JOIN server_resource_retention_rules r USING (project_id, file_group)
        WHERE m.resource_id = OLD.id
          AND (r.expires_at IS NULL OR r.expires_at > statement_timestamp())
    ) OR EXISTS (
        WITH RECURSIVE ancestry AS (
            SELECT OLD.id AS id, OLD.parent_resource_id AS parent_id,
                   OLD.project_id AS project_id, OLD.note_id AS note_id, 1 AS depth
            UNION ALL
            SELECT p.id,p.parent_resource_id,p.project_id,p.note_id,a.depth+1
            FROM ancestry a JOIN resources p ON p.id=a.parent_id WHERE a.depth<32
        )
        SELECT 1 FROM ancestry a
        LEFT JOIN notes n ON n.id=a.note_id
        JOIN server_resource_retention_rules r ON
            (r.scope_kind='folder' AND r.project_id=a.id)
            OR (r.scope_kind='project' AND r.project_id IN (a.project_id,n.project_id))
        WHERE r.include_future
          AND (r.expires_at IS NULL OR r.expires_at > statement_timestamp())
          AND (OLD.kind='folder' OR r.file_group='all' OR r.file_group=
            CASE WHEN OLD.kind='link' AND OLD.local_media_path IS NOT NULL THEN 'video' ELSE OLD.file_type::text END)
    ) THEN
        RAISE EXCEPTION 'Resource is protected by server retention'
            USING ERRCODE = 'P0001', CONSTRAINT = 'labos_resource_retention_hold';
    END IF;
    RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS block_retained_resource_delete ON resources;
CREATE TRIGGER block_retained_resource_delete
    BEFORE DELETE ON resources FOR EACH ROW EXECUTE FUNCTION enforce_server_resource_retention();
