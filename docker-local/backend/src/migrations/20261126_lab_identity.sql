CREATE TABLE IF NOT EXISTS lab_identity (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0)
);

INSERT INTO lab_identity (name) VALUES ('LabOS') ON CONFLICT (singleton) DO NOTHING;
