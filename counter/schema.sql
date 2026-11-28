-- BizDoc visitor counter: daily totals only. No IP addresses, no visitor IDs.
CREATE TABLE IF NOT EXISTS views (
  day  TEXT NOT NULL,            -- YYYY-MM-DD (UTC)
  path TEXT NOT NULL,            -- e.g. /bizdoc/app/
  n    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path)
);
CREATE TABLE IF NOT EXISTS refs (
  day  TEXT NOT NULL,
  host TEXT NOT NULL,            -- the site a visitor came from, e.g. google.com
  n    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, host)
);
CREATE TABLE IF NOT EXISTS countries (
  day     TEXT NOT NULL,
  country TEXT NOT NULL,         -- two-letter code, e.g. NP
  n       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, country)
);
