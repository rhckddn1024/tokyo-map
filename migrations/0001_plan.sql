CREATE TABLE meta (id INTEGER PRIMARY KEY CHECK (id = 1), rev INTEGER NOT NULL);
INSERT INTO meta (id, rev) VALUES (1, 0);

CREATE TABLE events (
  id    TEXT PRIMARY KEY,
  date  TEXT NOT NULL CHECK (date BETWEEN '2027-01-07' AND '2027-02-06'),
  start TEXT,
  min   INTEGER NOT NULL CHECK (min BETWEEN 5 AND 1440),
  title TEXT NOT NULL,
  place TEXT,
  memo  TEXT NOT NULL DEFAULT '',
  gone  INTEGER NOT NULL DEFAULT 0,
  rev   INTEGER NOT NULL,
  by    TEXT NOT NULL CHECK (by IN ('dad','mom','first','second','third')),
  at    TEXT NOT NULL
);
CREATE INDEX events_date ON events (date, start);
