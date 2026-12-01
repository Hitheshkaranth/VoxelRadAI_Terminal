-- Optional passcode on a share link: the server generates a 6-digit code, stores only its scrypt hash and returns the
-- code once. Opening the link then needs the code, rate-limited per link. NULL keeps the link-only behaviour.
ALTER TABLE share_grants ADD COLUMN IF NOT EXISTS passcode_hash text;
