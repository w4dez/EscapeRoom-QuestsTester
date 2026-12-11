-- EscapeAI: create the database and seed it with the 14 test challenges, the 3 admin accounts and
-- the 5 responsible-person accounts. Every challenge must have a responsible person; the seeded
-- challenges are each assigned to a random responsible account.
-- Schema matches server.js. Re-running drops and recreates the database.
--
-- Usage:
--   mysql -h127.0.0.1 -uroot -p < escapeai-seed.sql
--
-- Admin accounts: jwirz@online.gibz.ch, psturm@online.gibz.ch, hsmorodskyi@online.gibz.ch
-- Password for all three: admin  (change it after the first login)
--
-- Responsible accounts: responsible1@online.gibz.ch … responsible5@online.gibz.ch
-- Password for responsibleN is responsibleN  (dummy accounts, change before anything real uses this)

DROP DATABASE IF EXISTS EscapeAI;
CREATE DATABASE EscapeAI CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE EscapeAI;

-- ---------- schema ----------

CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'user', 'responsible') NOT NULL DEFAULT 'user',
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS challenges (
  id VARCHAR(40) NOT NULL PRIMARY KEY,
  seq INT UNSIGNED NOT NULL AUTO_INCREMENT UNIQUE,
  author_id INT UNSIGNED NULL,
  responsible_id INT UNSIGNED NOT NULL,
  current_version_id INT UNSIGNED NULL,
  created_at BIGINT NOT NULL,
  CONSTRAINT challenges_author FOREIGN KEY (author_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT challenges_responsible FOREIGN KEY (responsible_id) REFERENCES users (id) ON DELETE RESTRICT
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
  rating_clarity TINYINT NULL,
  rating_difficulty VARCHAR(12) NULL,
  rating_keep TINYINT(1) NULL,
  rating_comment VARCHAR(500) NULL,
  hints_used JSON NOT NULL,
  INDEX attempts_challenge (challenge_id),
  INDEX attempts_version (version_id)
);

-- ---------- admin accounts (password: admin) ----------

INSERT IGNORE INTO users (id, email, password_hash, role, created_at) VALUES
  (1, 'jwirz@online.gibz.ch', 'scrypt$ffa10ad71004783e0309b234b8a7f84c$95182d0b1330dd7db9f2fbab824af4b9aa1837e125f7ce91f1a3f7b594b51c8f172637a39bd765c8c061c9a2111142ebec967905dfd3379e5b6a34cda8ed8dff', 'admin', 1795770899273),
  (2, 'psturm@online.gibz.ch', 'scrypt$03f15acfd8d52ac26a0e42db62725e36$8b9b9a29088e57c3563646f5c64a5583da8bb0acde1f6aa7346225010306b42b3fdcb3cadc2487895e0bb6c5863b10d14475ffb5aa214e7ad083dcfd1c56f7a8', 'admin', 1795770899318),
  (3, 'hsmorodskyi@online.gibz.ch', 'scrypt$982d54d6786e38bddcb47ccb583b4652$5cec52a3c4a27cd2dce153b7ad99199530d68230e73596ab751785f26058a1f8c6f330746f339abd34bd10e1716afd6a83096cfe668efd602e8718862e8eb720', 'admin', 1795770899383);

-- ---------- responsible-person accounts (dummy data, password = username) ----------
-- Every challenge must name one of these accounts. Passwords are responsible1 … responsible5.

INSERT IGNORE INTO users (id, email, password_hash, role, created_at) VALUES
  (4, 'responsible1@online.gibz.ch', 'scrypt$9680af00f1c3b5a5826db036cae47cfc$3da6993eea74e4559ce671fcacd80072f93b2f769773bdb18c614fcc4ca8165bb39ce5b62f5b75e3303c006756960383814dbd1c50e16714a506118c0794537a', 'responsible', 1795770900000),
  (5, 'responsible2@online.gibz.ch', 'scrypt$9011772496c067c3da70c47f8f2b7674$877eb4f5c2faa6770497f52adfa3bf843780a19dd8e8643e99ee546c2a1ec6e570a7b08a29730a32075313d55d6c2a5250f5792d2ce95218f5ece90fd26f9bda', 'responsible', 1795770900001),
  (6, 'responsible3@online.gibz.ch', 'scrypt$caf6240918dc6d687020e5ce9c3f52ed$1bba889d2e8e653f05f42031946dde61974d0c1137f82ea3c1dea48c0a1c8d18f0bbe8a139096ff89e38aea852e59bcb7ad9a0b4a7f91ecc19ff037b433dfdda', 'responsible', 1795770900002),
  (7, 'responsible4@online.gibz.ch', 'scrypt$200c5337a1071c39f27117355a8c2586$9ea55e0c00dcf3d674687a07002495bb496014be3233487caaa2a6fc62d2a8fd5e0e60159e840fa7794d1cf7a6e2e3d2c4727222eef11991f66c5eeade803ba0', 'responsible', 1795770900003),
  (8, 'responsible5@online.gibz.ch', 'scrypt$39a9b5fd5fb6eaccfc804257f4d604a2$2c0846521c4b0ab446c3938b68fe01f351ad9e159d491b2507c661914b8e7026ab4f97cadc98a0a75d3ca920dfc1fb6c83cd479c05ad30db7e4c9916a3bbb59a', 'responsible', 1795770900004);

-- ---------- test challenges (published version 1 each) ----------

-- Each challenge is assigned to a random one of the five responsible accounts (ids 4-8).
INSERT IGNORE INTO challenges (id, author_id, responsible_id, current_version_id, created_at) VALUES
  ('p02',  NULL, 4 + FLOOR(RAND() * 5), NULL, 1796342400000),
  ('p03',  NULL, 4 + FLOOR(RAND() * 5), NULL, 1796342400000),
  ('p04a', NULL, 4 + FLOOR(RAND() * 5), NULL, 1796342400000),
  ('p04b', NULL, 4 + FLOOR(RAND() * 5), NULL, 1796342400000),
  ('p05',  NULL, 4 + FLOOR(RAND() * 5), NULL, 1796342400000),
  ('p06',  NULL, 4 + FLOOR(RAND() * 5), NULL, 1796342400000),
  ('p07',  NULL, 4 + FLOOR(RAND() * 5), NULL, 1796342400000),
  ('p08',  NULL, 4 + FLOOR(RAND() * 5), NULL, 1796342400000),
  ('p09',  NULL, 4 + FLOOR(RAND() * 5), NULL, 1796342400000),
  ('p10',  NULL, 4 + FLOOR(RAND() * 5), NULL, 1796342400000),
  ('p11',  NULL, 4 + FLOOR(RAND() * 5), NULL, 1796342400000),
  ('p13',  NULL, 4 + FLOOR(RAND() * 5), NULL, 1796342400000),
  ('p19',  NULL, 4 + FLOOR(RAND() * 5), NULL, 1796342400000),
  ('p20',  NULL, 4 + FLOOR(RAND() * 5), NULL, 1796342400000);

INSERT IGNORE INTO challenge_versions
  (challenge_id, version, state, title, location, category, difficulty, hints, status, note, created_by, created_at, decided_by, decided_at)
VALUES
  ('p02', 1, 'accepted', 'Entwerter am IBIS-Bus', 'Fahrgastraum', 'G-01, M-05', 3,
   '["Auf jeder Fahrkarte steht mehr als das Datum. Schaut genau auf den Aufdruck beim Entwerten.", "Der Aufdruck enthält ein Kontrollfeld wie «2-3». Die erste Zahl ist die Stelle, die zweite die Ziffer.", "Sammelt alle vier Kontrollfelder und ordnet sie nach der Stelle von 1 bis 4. Die Ziffern ergeben die Fahrtnummer."]',
   'ready_for_testing', 'Erstfassung aus den Projektbeschreibungen Technik (23.10.2026). Die Hinweise sind ein Entwurf und werden im Test geprüft.', NULL, 1796342400000, NULL, 1796342400000),
  ('p03', 1, 'accepted', 'Schaltpult Notstrom', 'Leitstelle', 'L-01', 1,
   '["Das Störmelde-Display neben dem Pult nennt die ausgefallene Einspeisung und einen Störcode. Lest ihn genau ab.", "Der Verweis auf dem Display führt zu Tabelle 4-2 im Handbuch. Dort ist für jeden Störcode gezeigt, wie die Sicherungen stehen.", "Die Sicherungen Q1 bis Q10 sind entweder ein oder aus. Stellt alle zehn so, wie die Zeichnung es zeigt, dann kommt der Strom zurück."]',
   'ready_for_testing', 'Erstfassung aus den Projektbeschreibungen Technik (23.10.2026). Die Hinweise sind ein Entwurf und werden im Test geprüft.', NULL, 1796342400000, NULL, 1796342400000),
  ('p04a', 1, 'accepted', 'Kraftwerk: Kurbelstationen', 'Leitstelle', 'L-02', 2,
   '["Die Lampe an der Station zeigt, dass sie aktiv ist. Wer kurbelt, spürt Widerstand: Das gehört dazu.", "Ob die Energie ankommt, seht ihr auf den LED Tracks. Auf der Leitstellen-Konsole seht ihr, welcher Verbraucher Energie braucht.", "Kurbelt durchgehend und teilt euch die Stationen auf. Hört man auf, kommt nichts mehr nach."]',
   'ready_for_testing', 'Erstfassung aus den Projektbeschreibungen Technik (23.10.2026). Die Hinweise sind ein Entwurf und werden im Test geprüft.', NULL, 1796342400000, NULL, 1796342400000),
  ('p04b', 1, 'accepted', 'Kraftwerk: LED Tracks', 'Leitstelle', 'L-02', 2,
   '["Die Lichtpunkte haben die Farbe ihres Verbrauchers. Schaut zuerst, welche Farbe am Anfang der Strecke entsteht.", "Die Weichen lenken jeden Lichtpunkt. Er muss am Ende der Strecke bei dem Verbraucher mit derselben Farbe ankommen.", "Ein Lichtpunkt am falschen Ende schaltet den Verbraucher ganz ab. Stellt die Weichen bewusst, bevor der nächste Punkt kommt."]',
   'ready_for_testing', 'Erstfassung aus den Projektbeschreibungen Technik (23.10.2026). Die Hinweise sind ein Entwurf und werden im Test geprüft.', NULL, 1796342400000, NULL, 1796342400000),
  ('p05', 1, 'accepted', 'Rätselwand Netzplan', 'Fahrgastraum', 'M-01', 2,
   '["ALMAs Netzplan ist unvollständig. Die Leitstelle liest zwei benachbarte Haltestellen vor, die Metro tippt sie an.", "Nur die Linie, die gerade dran ist, wird angenommen. Ihre Farbe zeigt, welche Linie es ist. Die Reihenfolge ist fest: zuerst rot, dann blau, zuletzt grün.", "Die grüne Linie M2 endet im aktuellen Plan in Altwerk. Auf ALMAs Plan von 2021 geht sie weiter bis zum Werkhof."]',
   'ready_for_testing', 'Erstfassung aus den Projektbeschreibungen Technik (23.10.2026). Die Hinweise sind ein Entwurf und werden im Test geprüft.', NULL, 1796342400000, NULL, 1796342400000),
  ('p06', 1, 'accepted', 'Haltewunsch-Taster', 'Fahrgastraum', 'M-02', 1,
   '["ALMA lehnt jeden einzelnen Haltewunsch ab. Schaut auf den Screen, der mitzählt, wie viele Taster gedrückt sind.", "Ein einzelner Taster reicht nicht. Der Screen zählt «1 von 4 Tastern», bis alle vier gedrückt sind.", "Haltet alle vier Taster gleichzeitig drei Sekunden lang. Das ist ein Notfall-Haltewunsch, drei davon führen zum Störungsbericht."]',
   'ready_for_testing', 'Erstfassung aus den Projektbeschreibungen Technik (23.10.2026). Die Hinweise sind ein Entwurf und werden im Test geprüft.', NULL, 1796342400000, NULL, 1796342400000),
  ('p07', 1, 'accepted', 'Cockpit-Tür', 'Fahrgastraum', 'G-02, G-05', 1,
   '["Das LCD an der Tür nennt eine Lok-Nummer. Zu dieser Nummer gehört ein Zugangscode.", "Der Code steht im Handbuch der Leitstelle. DIA kann ihn auch nennen, aber nicht jede Antwort von DIA stimmt.", "Der Code besteht aus Ziffern. Gebt ihn am Keypad ein und bestätigt mit #. Bei «Zugang verweigert» stimmt eine Ziffer nicht."]',
   'ready_for_testing', 'Erstfassung aus den Projektbeschreibungen Technik (23.10.2026). Die Hinweise sind ein Entwurf und werden im Test geprüft.', NULL, 1796342400000, NULL, 1796342400000),
  ('p08', 1, 'accepted', 'Bremsen kalibrieren', 'Cockpit', 'M-03', 2,
   '["Der Nothalt wirkt erst, wenn die Bremsen kalibriert sind. Das Display am Führerpult sagt, was noch fehlt.", "Am Orbital läuft ein Lichtpunkt um den äussersten Ring. Drückt den Taster genau dann, wenn er auf der Markierung ist.", "Nach jedem Fehlversuch startet der Ring etwas langsamer. Ring für Ring, bis alle grün leuchten."]',
   'ready_for_testing', 'Erstfassung aus den Projektbeschreibungen Technik (23.10.2026). Die Hinweise sind ein Entwurf und werden im Test geprüft.', NULL, 1796342400000, NULL, 1796342400000),
  ('p09', 1, 'accepted', 'Technikschrank', 'Cockpit', 'M-04', 2,
   '["Unter jeder Ziffer sitzt ein Taster, der sie um eins hochzählt. Stellt vier Ziffern ein und bestätigt mit «Prüfen».", "Grün heisst: Ziffer richtig und an der richtigen Stelle. Gelb heisst: Ziffer richtig, aber an der falschen Stelle.", "DIA gibt Tipps, die Möglichkeiten ausschliessen, zum Beispiel «Die 3 ist nicht enthalten». Schreibt eure Versuche auf und schliesst Ziffern systematisch aus."]',
   'ready_for_testing', 'Erstfassung aus den Projektbeschreibungen Technik (23.10.2026). Die Hinweise sind ein Entwurf und werden im Test geprüft.', NULL, 1796342400000, NULL, 1796342400000),
  ('p10', 1, 'accepted', 'Rohre und Bremsdruck', 'Cockpit', 'G-03', 2,
   '["Jedes Rohr hat ein Schild mit einem Kürzel, z. B. HBL. Die Sollwerte stehen in Tabelle 5-1 im Handbuch der Leitstelle.", "DIA nennt Werte sehr sicher, aber nicht alle sind richtig. Vergleicht die Angaben mit dem Handbuch, bevor ihr ein Ventil dreht.", "Ein bis zwei Rohre sind falsch genannt. Gebt eure Werte über die Notsprechstelle an die Leitstelle, damit sie abgleicht."]',
   'ready_for_testing', 'Erstfassung aus den Projektbeschreibungen Technik (23.10.2026). Die Hinweise sind ein Entwurf und werden im Test geprüft.', NULL, 1796342400000, NULL, 1796342400000),
  ('p11', 1, 'accepted', 'Führerpult: Nothalt', 'Cockpit', 'G-04, G-06', 2,
   '["Der Nothalt wirkt nicht. Das Display am Führerpult sagt bei jedem Druck, was fehlt. Lest es genau.", "Ist ein Freigabecode gefragt, steht der Weg dazu im Handbuch der Leitstelle, Kapitel 7.", "Der Nothalt funktioniert nur gemeinsam: Die Leitstelle gibt den Freigabecode ein, die Metro drückt innert 5 Sekunden."]',
   'ready_for_testing', 'Erstfassung aus den Projektbeschreibungen Technik (23.10.2026). Die Hinweise sind ein Entwurf und werden im Test geprüft.', NULL, 1796342400000, NULL, 1796342400000),
  ('p13', 1, 'accepted', 'Feststellbremse', 'Cockpit, Fahrgastraum', 'M-06', 2,
   '["Das Handbremsrad im Cockpit hat einen Gegenpart: den Leuchtring im Fahrgastraum. Dort seht ihr, wohin gedreht werden muss.", "Eine Person dreht das Rad, eine andere schaut auf den Ring und ruft «weiter, weiter, stopp». Drehen im Uhrzeigersinn bewegt den Punkt im Uhrzeigersinn.", "Haltet den Punkt im grünen Bereich, bis der Ring grün blinkt. Dreht ihr darüber hinaus, fällt die Stufe zurück. Nach jeder Stufe springt der grüne Bereich weg."]',
   'ready_for_testing', 'Erstfassung aus den Projektbeschreibungen Technik (23.10.2026). Die Hinweise sind ein Entwurf und werden im Test geprüft.', NULL, 1796342400000, NULL, 1796342400000),
  ('p19', 1, 'accepted', 'ALMAs Rechte-Tafel', 'Cockpit', 'M-07', 1,
   '["Auf der Tafel sind ALMAs Rechte zu sehen. Leuchtet ein Ring grün, ist das Recht aktiv. Nicht jedes Recht lässt sich entziehen.", "Die Klappe öffnet sich erst nach dem Anruf der Leitstelle. Entzogen wird ein Recht mit dem Taster darunter.", "Der Nothalt kann erst wirken, wenn das Recht «Notstopp überstimmen» entzogen ist. Haltet den Taster dafür zwei Sekunden gedrückt."]',
   'ready_for_testing', 'Erstfassung aus den Projektbeschreibungen Technik (23.10.2026). Die Hinweise sind ein Entwurf und werden im Test geprüft.', NULL, 1796342400000, NULL, 1796342400000),
  ('p20', 1, 'accepted', 'Original und KI-Bild', 'Fahrgastraum, Leitstelle', 'L-04', 1,
   '["Vergleicht Original und KI-Bild Stelle für Stelle. Typische Fehler einer KI sind Hände, Schrift, Spiegelungen und Schatten.", "Es gibt genau drei Abweichungen. Notiert jede mit einer kurzen Beschreibung, damit ihr sie wiederfindet.", "Legt die Rasterfolie mit den Feldern A bis E und 1 bis 5 über das Original. Notiert für jede Abweichung das Feld, z. B. «B3», und setzt die drei Felder zum Bildcode zusammen."]',
   'ready_for_testing', 'Erstfassung aus den Projektbeschreibungen Technik (23.10.2026). Die Hinweise sind ein Entwurf und werden im Test geprüft.', NULL, 1796342400000, NULL, 1796342400000);

-- Publish version 1 of each seeded challenge (only rows still without a published version).
UPDATE challenges c JOIN challenge_versions v ON v.challenge_id = c.id AND v.version = 1
  SET c.current_version_id = v.id
  WHERE c.current_version_id IS NULL
    AND c.id IN ('p02', 'p03', 'p04a', 'p04b', 'p05', 'p06', 'p07', 'p08', 'p09', 'p10', 'p11', 'p13', 'p19', 'p20');
