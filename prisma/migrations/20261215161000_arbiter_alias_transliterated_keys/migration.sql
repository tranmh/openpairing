-- D5.8 (docs/plans/arbiter-case-decisions.md): the arbiter identity key
-- ArbiterAlias."normalizedName" moves to the transliterating rule of
-- normalizeArbiterName (src/lib/arbiter/normalize.ts): "Weiß" and "Weiss"
-- become one arbiter ("weiss"), "Müller" → "mueller", "Øster" → "oster",
-- non-Latin letters stay in the key.
--
-- Data migration only, no schema change. Runs as one transaction (one
-- multi-statement script): it either re-keys every row or changes nothing.
--
-- Per stored raw name (each element of "rawNames") the new key is computed
-- by "_d58_arbiter_key", the SQL twin of normalizeArbiterName. A row's raw
-- names may now fall under different keys (old "gro" held "Groß" and "Gro":
-- now "gross" and "gro"), and raw names of different rows may meet under one
-- key ("weiss"). Raw names are regrouped by new key:
--   * one row per new key; its raw names are the union, the surviving row's
--     own first, then by row age, first occurrence kept;
--   * survivor = the row (whose first raw name lands in the group) claimed
--     first, then oldest, then smallest id; a group without one gets a new
--     row with a deterministic id; rows that survive nowhere are deleted
--     (their raw names live on in the groups);
--   * a group carries its one claiming user (userId, the earliest claimedAt);
--     a row split in two leaves both parts claimed by the same user;
--   * conflict: if a group would join rows claimed by two different users,
--     or would take the key a left-alone row keeps, every row in it is left
--     untouched (old key, raw names, claim) — repeated until stable. The app
--     still finds those rows by their old key (legacyArbiterKey).
-- Nothing else references ArbiterAlias (only its own userId → User), and
-- tournaments are matched by "chiefArbiter" IN "rawNames", so no other table
-- changes. A final check aborts (rolls back) if any raw name or claim would
-- be lost.

LOCK TABLE "ArbiterAlias" IN SHARE ROW EXCLUSIVE MODE;

CREATE FUNCTION "_d58_arbiter_key"(raw text) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE
  s text;
  prev text;
BEGIN
  IF raw IS NULL OR raw = '' THEN RETURN ''; END IF;
  -- format characters removed
  s := regexp_replace(raw, '[­؜᠎​-‏‪-‮⁠-⁤⁦-⁯﻿]', '', 'g');
  -- white space (JavaScript \s) as one plain space, trimmed
  s := regexp_replace(s, '[\u0009\u000a\u000b\u000c\u000d    -     　]', ' ', 'g');
  s := btrim(s, ' ');
  IF s = '' THEN RETURN ''; END IF;
  -- stacked title prefixes
  LOOP
    prev := s;
    s := btrim(regexp_replace(s, '^ *(?:[Dd][Rr]\.|[Dd][Rr]|[Ii][Aa]|[Ff][Aa]|[Nn][Aa]|[Ff][Ii]|[Ff][Tt]|[Gg][Mm]|[Ww][Gg][Mm]|[Ii][Mm]|[Ww][Ii][Mm]|[Ff][Mm]|[Ww][Ff][Mm]|[Cc][Mm]|[Ww][Cc][Mm])(?= )', ''), ' ');
    EXIT WHEN s = prev OR s = '';
  END LOOP;
  IF s = '' THEN RETURN ''; END IF;
  -- transliterate (src/lib/slug.ts): NFC, lowercase, German letters, other letters, NFD, accents dropped
  s := lower(normalize(s, NFC) COLLATE "und-x-icu");
  s := replace(s, 'ä', 'ae');
  s := replace(s, 'ö', 'oe');
  s := replace(s, 'ü', 'ue');
  s := replace(s, 'ß', 'ss');
  s := replace(s, 'ẞ', 'ss');
  s := translate(s, 'øłđðħıŀ', 'olddhil');
  s := replace(s, 'æ', 'ae');
  s := replace(s, 'œ', 'oe');
  s := replace(s, 'þ', 'th');
  s := normalize(s, NFD);
  s := regexp_replace(s, '[̀-ͯ]', '', 'g');
  -- separators as one dash, none at either end
  s := regexp_replace(s, '[\u0001-/:-`{-¿×÷ʰ-˿ -⁯⸀-⹿　-〿・＀-／：-＠［-｀｛-･]+', '-', 'g');
  s := regexp_replace(s, '^-+|-+$', '', 'g');
  RETURN normalize(s, NFC);
END
$fn$;

-- one row per (alias, raw name)
CREATE TEMP TABLE "_d58_src" AS
SELECT a."id" AS alias_id, a."normalizedName" AS old_key, a."userId" AS user_id,
       a."claimedAt" AS claimed_at, a."createdAt" AS created_at,
       r.raw, r.ord, "_d58_arbiter_key"(r.raw) AS new_key
FROM "ArbiterAlias" a
CROSS JOIN LATERAL unnest(a."rawNames") WITH ORDINALITY AS r(raw, ord)
WHERE r.raw IS NOT NULL;

-- a raw name without a key of its own keeps its row's key
UPDATE "_d58_src" SET new_key = old_key WHERE new_key = '';

-- rows left untouched: no raw name at all, then the conflicts
CREATE TEMP TABLE "_d58_skip" (alias_id text PRIMARY KEY);
INSERT INTO "_d58_skip"
SELECT a."id" FROM "ArbiterAlias" a
WHERE NOT EXISTS (SELECT 1 FROM "_d58_src" s WHERE s.alias_id = a."id");

DO $loop$
DECLARE added integer;
BEGIN
  LOOP
    INSERT INTO "_d58_skip"
    SELECT DISTINCT s.alias_id
    FROM "_d58_src" s
    WHERE s.alias_id NOT IN (SELECT alias_id FROM "_d58_skip")
      AND s.new_key IN (
        SELECT l.new_key FROM "_d58_src" l
        WHERE l.alias_id NOT IN (SELECT alias_id FROM "_d58_skip")
        GROUP BY l.new_key
        HAVING count(DISTINCT l.user_id) > 1
        UNION
        SELECT a."normalizedName" FROM "ArbiterAlias" a
        JOIN "_d58_skip" k ON k.alias_id = a."id"
      )
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS added = ROW_COUNT;
    EXIT WHEN added = 0;
  END LOOP;
END
$loop$;

CREATE TEMP TABLE "_d58_live" AS
SELECT * FROM "_d58_src" WHERE alias_id NOT IN (SELECT alias_id FROM "_d58_skip");

-- each row's home group: the key of its first raw name
CREATE TEMP TABLE "_d58_home" AS
SELECT DISTINCT ON (alias_id) alias_id, new_key, user_id, created_at
FROM "_d58_live" ORDER BY alias_id, ord;

CREATE TEMP TABLE "_d58_group" AS
SELECT g.new_key,
       COALESCE(
         (SELECT h.alias_id FROM "_d58_home" h WHERE h.new_key = g.new_key
          ORDER BY (h.user_id IS NULL), h.created_at, h.alias_id LIMIT 1),
         'd58' || substr(md5('arbiter-alias:' || g.new_key), 1, 22)
       ) AS row_id,
       (SELECT max(l.user_id) FROM "_d58_live" l WHERE l.new_key = g.new_key) AS user_id,
       (SELECT min(l.claimed_at) FROM "_d58_live" l
        WHERE l.new_key = g.new_key AND l.user_id IS NOT NULL) AS claimed_at,
       (SELECT min(l.created_at) FROM "_d58_live" l WHERE l.new_key = g.new_key) AS created_at
FROM (SELECT DISTINCT new_key FROM "_d58_live") g;

ALTER TABLE "_d58_group" ADD COLUMN raw_names text[];
UPDATE "_d58_group" g SET raw_names = (
  SELECT array_agg(x.raw ORDER BY x.rk)
  FROM (
    SELECT o.raw, min(o.rk) AS rk
    FROM (
      SELECT l.raw,
             row_number() OVER (ORDER BY (l.alias_id = g.row_id) DESC, l.created_at, l.alias_id, l.ord) AS rk
      FROM "_d58_live" l WHERE l.new_key = g.new_key
    ) o
    GROUP BY o.raw
  ) x
);

-- rows that survive nowhere
DELETE FROM "ArbiterAlias"
WHERE "id" IN (SELECT alias_id FROM "_d58_live")
  AND "id" NOT IN (SELECT row_id FROM "_d58_group");

-- surviving rows that change: park their keys first (keys never hold '~'),
-- so a swap of keys between rows never meets the unique index
UPDATE "ArbiterAlias" a SET "normalizedName" = '~d58~' || a."id"
FROM "_d58_group" g
WHERE a."id" = g.row_id
  AND (a."normalizedName" IS DISTINCT FROM g.new_key
       OR a."rawNames" IS DISTINCT FROM g.raw_names
       OR a."userId" IS DISTINCT FROM g.user_id
       OR a."claimedAt" IS DISTINCT FROM g.claimed_at
       OR a."createdAt" IS DISTINCT FROM g.created_at);

UPDATE "ArbiterAlias" a SET
  "normalizedName" = g.new_key,
  "rawNames" = g.raw_names,
  "userId" = g.user_id,
  "claimedAt" = g.claimed_at,
  "createdAt" = g.created_at,
  "updatedAt" = CURRENT_TIMESTAMP
FROM "_d58_group" g
WHERE a."id" = g.row_id AND a."normalizedName" LIKE '~d58~%';

INSERT INTO "ArbiterAlias" ("id", "normalizedName", "rawNames", "userId", "claimedAt", "createdAt", "updatedAt")
SELECT g.row_id, g.new_key, g.raw_names, g.user_id, g.claimed_at, g.created_at, CURRENT_TIMESTAMP
FROM "_d58_group" g
WHERE NOT EXISTS (SELECT 1 FROM "ArbiterAlias" a WHERE a."id" = g.row_id);

-- nothing lost: every stored raw name still sits in a row with the same claim
DO $check$
DECLARE missing integer;
BEGIN
  SELECT count(*) INTO missing
  FROM "_d58_src" s
  WHERE NOT EXISTS (
    SELECT 1 FROM "ArbiterAlias" a
    WHERE s.raw = ANY (a."rawNames")
      AND (s.user_id IS NULL OR a."userId" = s.user_id)
  );
  IF missing > 0 THEN
    RAISE EXCEPTION 'D5.8 arbiter alias re-key would lose % raw name(s) or claim(s)', missing;
  END IF;
END
$check$;

DROP TABLE "_d58_group", "_d58_home", "_d58_live", "_d58_skip", "_d58_src";
DROP FUNCTION "_d58_arbiter_key"(text);
