CREATE TABLE IF NOT EXISTS lab_session_policy (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 version integer NOT NULL CHECK (version > 0),
 online_seconds integer NOT NULL CHECK (online_seconds BETWEEN 3600 AND 2592000),
 privileged_offline_seconds integer NOT NULL CHECK (privileged_offline_seconds BETWEEN 3600 AND 86400),
 regular_offline_seconds integer NOT NULL CHECK (regular_offline_seconds BETWEEN 3600 AND 604800),
 updated_at timestamptz NOT NULL DEFAULT now()
);
