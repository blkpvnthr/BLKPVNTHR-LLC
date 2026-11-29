-- Security fix (IDOR): revisions must not trust a client-supplied storage path.
-- version.js records the server-issued upload path here; finalize.js consumes it
-- (and ignores any client path), so a document can only be bound to an object this
-- server actually minted an upload URL for.
alter table documents.documents add column if not exists pending_path text;
