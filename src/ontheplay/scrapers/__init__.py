"""Direct scrapers for Pauper events newer than the fbettega decklist cache.

Each adapter reads public pages (or, for TopDeck, its free documented API when a key
is supplied), turns an event into the same JSON shape the cache uses, and writes it
under a git-ignored directory. `ontheplay scrape` then loads those files through the
normal ingest, skipping events the database already has. No HTML is stored.
"""
