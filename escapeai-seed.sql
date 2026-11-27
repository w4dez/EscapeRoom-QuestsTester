-- EscapeAI: create the database and seed it with the 2 sample challenges and the 3 admin accounts.
-- Schema matches server.js. Safe to re-run: existing rows are left alone (INSERT IGNORE).
--
-- Usage:
--   mysql -h127.0.0.1 -uroot -p < escapeai-seed.sql
--
-- Admin accounts: jane.wirz@online.gibz.ch, paul.sturm@online.gibz.ch, hsmorodskyi@online.gibz.ch
-- Password for all three: admin  (change it after the first login)

CREATE DATABASE IF NOT EXISTS EscapeAI CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE EscapeAI;

-- ---------- schema ----------

CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'user') NOT NULL DEFAULT 'user',
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS challenges (
  id VARCHAR(40) NOT NULL PRIMARY KEY,
  seq INT UNSIGNED NOT NULL AUTO_INCREMENT UNIQUE,
  author_id INT UNSIGNED NULL,
  current_version_id INT UNSIGNED NULL,
  created_at BIGINT NOT NULL,
  CONSTRAINT challenges_author FOREIGN KEY (author_id) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS challenge_versions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  challenge_id VARCHAR(40) NOT NULL,
  version INT UNSIGNED NOT NULL,
  state ENUM('pending', 'accepted', 'rejected') NOT NULL,
  title VARCHAR(120) NOT NULL,
  location VARCHAR(120) NOT NULL,
  category VARCHAR(60) NOT NULL,
  difficulty TINYINT NOT NULL,
  estimated_minutes SMALLINT NOT NULL,
  description TEXT NOT NULL,
  instructions JSON NOT NULL,
  materials JSON NOT NULL,
  hints JSON NOT NULL,
  status VARCHAR(20) NOT NULL,
  note TEXT NOT NULL,
  created_by INT UNSIGNED NULL,
  created_at BIGINT NOT NULL,
  decided_by INT UNSIGNED NULL,
  decided_at BIGINT NULL,
  UNIQUE KEY challenge_version (challenge_id, version),
  CONSTRAINT versions_challenge FOREIGN KEY (challenge_id) REFERENCES challenges (id) ON DELETE CASCADE,
  CONSTRAINT versions_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT versions_decided_by FOREIGN KEY (decided_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS attempts (
  id CHAR(36) NOT NULL PRIMARY KEY,
  challenge_id VARCHAR(40) NOT NULL,
  version_id INT UNSIGNED NULL,
  started_at BIGINT NOT NULL,
  stopped_at BIGINT NULL,
  duration_ms BIGINT NULL,
  rating_enjoyment TINYINT NULL,
  rating_comment VARCHAR(500) NULL,
  hints_used JSON NOT NULL,
  INDEX attempts_challenge (challenge_id),
  INDEX attempts_version (version_id)
);

-- ---------- admin accounts (password: admin) ----------

INSERT IGNORE INTO users (id, email, password_hash, role, created_at) VALUES
  (1, 'jane.wirz@online.gibz.ch', 'scrypt$ffa10ad71004783e0309b234b8a7f84c$95182d0b1330dd7db9f2fbab824af4b9aa1837e125f7ce91f1a3f7b594b51c8f172637a39bd765c8c061c9a2111142ebec967905dfd3379e5b6a34cda8ed8dff', 'admin', 1795770899273),
  (2, 'paul.sturm@online.gibz.ch', 'scrypt$03f15acfd8d52ac26a0e42db62725e36$8b9b9a29088e57c3563646f5c64a5583da8bb0acde1f6aa7346225010306b42b3fdcb3cadc2487895e0bb6c5863b10d14475ffb5aa214e7ad083dcfd1c56f7a8', 'admin', 1795770899318),
  (3, 'hsmorodskyi@online.gibz.ch', 'scrypt$982d54d6786e38bddcb47ccb583b4652$5cec52a3c4a27cd2dce153b7ad99199530d68230e73596ab751785f26058a1f8c6f330746f339abd34bd10e1716afd6a83096cfe668efd602e8718862e8eb720', 'admin', 1795770899383);

-- ---------- sample challenges (published version 1 each) ----------

INSERT IGNORE INTO challenges (id, seq, author_id, current_version_id, created_at) VALUES
  ('c-lab-drawer', 1, 3, 2, 1795166528662),
  ('c-caesar', 2, NULL, 1, 1795166528662);

INSERT IGNORE INTO challenge_versions
  (id, challenge_id, version, state, title, location, category, difficulty, estimated_minutes, description,
   instructions, materials, hints, status, note, created_by, created_at, decided_by, decided_at)
VALUES
  (1, 'c-caesar', 1, 'accepted', 'Caesar''s Message', 'Room 110, Library', 'English', 1, 8,
   'An envelope contains a message encrypted with a Caesar cipher. Decode it to get the password for the next envelope.',
   '["Use the cipher wheel printout to decode the message.", "Shift each letter back by 3 positions.", "The decoded word is the password for the next envelope."]',
   '["Cipher wheel printout", "Sealed envelope"]',
   '["A shifts back to X, B to Y, C to Z."]',
   'idea', '', NULL, 1795166528662, NULL, 1795166528662),
  (2, 'c-lab-drawer', 1, 'accepted', 'The Locked Lab Drawer', 'Room 204, Chemistry', 'Chemistry', 2, 10,
   'A drawer is sealed with a 4-digit code. The clues are hidden on the periodic table posters.',
   '["Find the 4 posters on the back wall.", "Each poster has one element highlighted in red.", "Convert the atomic numbers of those elements into digits, in poster order.", "Enter the 4-digit code on the drawer lock."]',
   '["Periodic table posters", "Pen and paper"]',
   '["Atomic number = number of protons.", "Poster order is left to right."]',
   'idea', '', NULL, 1795166528662, NULL, 1795166528662);
