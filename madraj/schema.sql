PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS albums (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, source TEXT NOT NULL CHECK(source IN ('club','fans')),
 title TEXT NOT NULL, city TEXT NOT NULL, caption TEXT NOT NULL, cover TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('published','pending','rejected','hidden')),
 reason TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, rev INTEGER NOT NULL DEFAULT 1,
 consent INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS by_state ON albums(status,created);
CREATE INDEX IF NOT EXISTS by_owner ON albums(owner,created);
CREATE TABLE IF NOT EXISTS photos (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, album TEXT REFERENCES albums(id) ON DELETE SET NULL,
 position INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, retired INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS photos_of ON photos(album,position);
CREATE INDEX IF NOT EXISTS upload_time ON photos(owner,created);
CREATE TABLE IF NOT EXISTS hearts (
 photo TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE, fan TEXT NOT NULL,
 PRIMARY KEY(photo,fan)
);
CREATE TABLE IF NOT EXISTS winners (
 week TEXT PRIMARY KEY, photo TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
 name TEXT NOT NULL, city TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS version_guard (valid INTEGER CHECK(valid=1));
