-- 가족 5명 고정을 없애고 계정, 그룹, 찜, 메모, 갔던 곳을 추가합니다.
-- 예전 일정은 지우지 않고 events_v1에 남깁니다.
DROP INDEX events_date;
ALTER TABLE events RENAME TO events_v1;

CREATE TABLE users (
  id      TEXT PRIMARY KEY,
  login   TEXT NOT NULL UNIQUE,
  pass    TEXT NOT NULL,
  recover TEXT NOT NULL,
  name    TEXT NOT NULL,
  color   INTEGER NOT NULL,
  made    TEXT NOT NULL
);

CREATE TABLE sessions (
  id    TEXT PRIMARY KEY,
  user  TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  until TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions (user);

CREATE TABLE groups (
  id    TEXT PRIMARY KEY,
  name  TEXT NOT NULL,
  code  TEXT NOT NULL UNIQUE,
  owner TEXT NOT NULL REFERENCES users (id),
  rev   INTEGER NOT NULL DEFAULT 0,
  made  TEXT NOT NULL
);

CREATE TABLE members (
  grp    TEXT NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  user   TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  share  INTEGER NOT NULL DEFAULT 0,
  joined TEXT NOT NULL,
  PRIMARY KEY (grp, user)
);
CREATE INDEX members_user ON members (user);

CREATE TABLE events (
  id    TEXT PRIMARY KEY,
  grp   TEXT NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  date  TEXT NOT NULL CHECK (date BETWEEN '2027-01-07' AND '2027-02-06'),
  start TEXT,
  min   INTEGER NOT NULL CHECK (min BETWEEN 5 AND 1440),
  title TEXT NOT NULL,
  place TEXT,
  memo  TEXT NOT NULL DEFAULT '',
  gone  INTEGER NOT NULL DEFAULT 0,
  rev   INTEGER NOT NULL,
  by    TEXT NOT NULL,
  at    TEXT NOT NULL
);
CREATE INDEX events_day ON events (grp, date, start);

CREATE TABLE favs (
  user  TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  place TEXT NOT NULL,
  at    TEXT NOT NULL,
  PRIMARY KEY (user, place)
);

CREATE TABLE notes (
  id   TEXT PRIMARY KEY,
  user TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  at   TEXT NOT NULL
);
CREATE INDEX notes_user ON notes (user, at);

CREATE TABLE posts (
  id   TEXT PRIMARY KEY,
  grp  TEXT NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  user TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  made TEXT NOT NULL,
  at   TEXT NOT NULL
);
CREATE INDEX posts_grp ON posts (grp, made);

CREATE TABLE comments (
  id   TEXT PRIMARY KEY,
  post TEXT NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  user TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  made TEXT NOT NULL
);
CREATE INDEX comments_post ON comments (post, made);

CREATE TABLE likes (
  post TEXT NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  user TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  PRIMARY KEY (post, user)
);

CREATE TABLE visits (
  id    TEXT PRIMARY KEY,
  user  TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  date  TEXT NOT NULL,
  start TEXT NOT NULL,
  end   TEXT NOT NULL,
  lat   REAL,
  lng   REAL,
  place TEXT,
  name  TEXT NOT NULL DEFAULT '',
  hide  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX visits_day ON visits (user, date, start);
