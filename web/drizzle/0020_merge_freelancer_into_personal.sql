-- "Freelancer or creator" was folded into "personal": the same person paid by
-- friends and by clients. The column is plain text, so only the rows move.
UPDATE "users" SET "account_type" = 'personal' WHERE "account_type" = 'freelancer';
