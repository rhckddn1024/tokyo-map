-- 그룹 목록에서 가입 신청하기, 후기와 별점을 넣습니다.
-- door가 ask면 그룹 사람이 수락해야 들어오고, open이면 바로 들어옵니다.
ALTER TABLE groups ADD COLUMN door TEXT NOT NULL DEFAULT 'ask';

CREATE TABLE asks (
  grp  TEXT NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  user TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  at   TEXT NOT NULL,
  PRIMARY KEY (grp, user)
);

CREATE TABLE reviews (
  id     TEXT PRIMARY KEY,
  user   TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  place  TEXT NOT NULL,
  stars  INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  body   TEXT NOT NULL DEFAULT '',
  photos TEXT NOT NULL DEFAULT '[]',
  been   TEXT,
  made   TEXT NOT NULL,
  at     TEXT NOT NULL,
  UNIQUE (user, place)
);
CREATE INDEX reviews_made ON reviews (made);
