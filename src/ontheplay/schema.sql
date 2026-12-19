-- OnThePlay Phase 1 schema (SQLite).

CREATE TABLE IF NOT EXISTS cards (
    oracle_id      TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    mana_cost      TEXT,
    cmc            REAL NOT NULL DEFAULT 0,
    type_line      TEXT,
    colors         TEXT NOT NULL DEFAULT '',   -- card colors, WUBRG order, e.g. 'WU'
    color_identity TEXT NOT NULL DEFAULT '',   -- color identity, WUBRG order
    image_uri      TEXT,
    scryfall_uri   TEXT,
    price_usd      REAL,                       -- Scryfall paper USD, NULL if unpriced
    price_tix      REAL,                       -- Scryfall MTGO tix, NULL if unpriced
    pauper_legal   INTEGER NOT NULL DEFAULT 1 CHECK (pauper_legal IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_cards_name ON cards(name);

CREATE TABLE IF NOT EXISTS tournaments (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    external_id  TEXT NOT NULL,
    name         TEXT NOT NULL,
    format       TEXT NOT NULL,
    source       TEXT NOT NULL CHECK (source IN ('MTGO', 'MELEE', 'TOPDECK', 'CARDSREALM')),
    date         TEXT NOT NULL,                -- ISO date, YYYY-MM-DD
    player_count INTEGER NOT NULL DEFAULT 0,
    has_pairings INTEGER NOT NULL DEFAULT 0 CHECK (has_pairings IN (0, 1)),
    UNIQUE (source, external_id)
);
CREATE INDEX IF NOT EXISTS idx_tournaments_format_date ON tournaments(format, date);

CREATE TABLE IF NOT EXISTS archetypes (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    format         TEXT NOT NULL,
    name           TEXT NOT NULL,
    color_identity TEXT NOT NULL DEFAULT '',
    is_active      INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    UNIQUE (format, name)
);

CREATE TABLE IF NOT EXISTS decklists (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    player_name   TEXT NOT NULL,
    archetype_id  INTEGER REFERENCES archetypes(id),
    wins          INTEGER,
    losses        INTEGER,
    draws         INTEGER,
    standing      INTEGER,
    raw_json      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_decklists_tournament ON decklists(tournament_id);
CREATE INDEX IF NOT EXISTS idx_decklists_archetype ON decklists(archetype_id);

CREATE TABLE IF NOT EXISTS decklist_cards (
    decklist_id  INTEGER NOT NULL REFERENCES decklists(id) ON DELETE CASCADE,
    oracle_id    TEXT NOT NULL REFERENCES cards(oracle_id),
    quantity     INTEGER NOT NULL CHECK (quantity > 0),
    is_sideboard INTEGER NOT NULL DEFAULT 0 CHECK (is_sideboard IN (0, 1)),
    PRIMARY KEY (decklist_id, oracle_id, is_sideboard)
);
CREATE INDEX IF NOT EXISTS idx_decklist_cards_oracle ON decklist_cards(oracle_id);

CREATE TABLE IF NOT EXISTS matches (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    tournament_id   INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    round_number    INTEGER NOT NULL,
    player_a_deck_id INTEGER NOT NULL REFERENCES decklists(id) ON DELETE CASCADE,
    player_b_deck_id INTEGER NOT NULL REFERENCES decklists(id) ON DELETE CASCADE,
    winner_deck_id  INTEGER REFERENCES decklists(id) ON DELETE CASCADE,
    is_draw         INTEGER NOT NULL DEFAULT 0 CHECK (is_draw IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_matches_tournament ON matches(tournament_id);
