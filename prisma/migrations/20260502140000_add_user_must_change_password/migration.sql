-- AlterTable: add mustChangePassword to User.
-- Defaults to false for existing rows (they keep their current credentials).
-- Set to true on bootstrap-admin and admin-created users (legacy plaintext
-- path) so first credential login is gated behind a self-chosen password.
ALTER TABLE "User" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;
