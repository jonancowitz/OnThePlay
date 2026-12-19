from ontheplay.scryfall import card_to_row, load_bulk_file, order_colors, seed_cards

from conftest import SCRYFALL_FIXTURE


def test_only_legal_cards_are_stored(seeded):
    names = {r["name"] for r in seeded.execute("SELECT name FROM cards")}
    assert "Lightning Bolt" in names
    assert "Black Lotus" not in names and "Tarmogoyf" not in names
    assert seeded.execute("SELECT COUNT(*) FROM cards WHERE pauper_legal != 1").fetchone()[0] == 0


def test_row_fields(seeded):
    row = seeded.execute("SELECT * FROM cards WHERE name = 'Lightning Bolt'").fetchone()
    assert row["mana_cost"] == "{R}" and row["cmc"] == 1
    assert row["colors"] == "R" and row["color_identity"] == "R"
    assert row["image_uri"].endswith("Lightning_Bolt.jpg")
    assert row["scryfall_uri"].startswith("https://scryfall.com/")
    assert row["price_usd"] == 0.83 and row["price_tix"] == 0.02


def test_multiface_card_falls_back_to_face_data():
    card = next(c for c in load_bulk_file(SCRYFALL_FIXTURE) if c["name"].startswith("Delver"))
    row = card_to_row(card)
    assert row["colors"] == "U"
    assert row["mana_cost"] == "{U}"
    assert row["image_uri"].endswith("Delver_front.jpg")


def test_cheapest_printing_fills_missing_oracle_prices(seeded):
    from ontheplay.scryfall import apply_printing_prices, cheapest_printing_prices

    printings = [
        {"oracle_id": "e0a09013-0738-5395-b07f-873115b97fb9", "prices": {"usd": "1.50", "tix": "0.10"}},
        {"oracle_id": "e0a09013-0738-5395-b07f-873115b97fb9", "prices": {"usd": "0.40", "tix": "0.01"}},
    ]
    apply_printing_prices(seeded, cheapest_printing_prices(printings))
    row = seeded.execute("SELECT price_usd, price_tix FROM cards WHERE name = 'Lightning Bolt'").fetchone()
    assert row["price_usd"] == 0.40 and row["price_tix"] == 0.01


def test_colors_are_in_wubrg_order():
    assert order_colors(["R", "U", "W"]) == "WUR"
    assert order_colors(None) == ""


def test_reseed_is_idempotent_and_marks_newly_illegal(seeded, pauper):
    cards = load_bulk_file(SCRYFALL_FIXTURE)
    before = seeded.execute("SELECT COUNT(*) FROM cards").fetchone()[0]
    stats = seed_cards(seeded, cards, pauper)
    assert seeded.execute("SELECT COUNT(*) FROM cards").fetchone()[0] == before
    assert stats.cards_stored == before

    banned = next(c for c in cards if c["name"] == "Lightning Bolt")
    banned["legalities"] = {"pauper": "banned"}
    stats = seed_cards(seeded, cards, pauper)
    assert stats.cards_marked_illegal == 1
    row = seeded.execute("SELECT pauper_legal FROM cards WHERE name = 'Lightning Bolt'").fetchone()
    assert row["pauper_legal"] == 0


def test_bulk_file_formats_all_load(tmp_path):
    import gzip
    import json

    from ontheplay.scryfall import iter_bulk_file

    cards = load_bulk_file(SCRYFALL_FIXTURE)
    jsonl = "\n".join(json.dumps(c) for c in cards) + "\n"
    (tmp_path / "a.jsonl").write_text(jsonl)
    with gzip.open(tmp_path / "b.jsonl.gz", "wt") as fh:
        fh.write(jsonl)
    with gzip.open(tmp_path / "c.json.gz", "wt") as fh:
        json.dump(cards, fh)
    for name in ("a.jsonl", "b.jsonl.gz", "c.json.gz"):
        assert len(list(iter_bulk_file(tmp_path / name))) == len(cards)


def test_download_prefers_json_then_jsonl(tmp_path):
    import gzip

    from ontheplay.scryfall import download_bulk

    class Resp:
        def __init__(self, payload=None, body=b""):
            self.payload, self.body = payload, body

        def raise_for_status(self):
            pass

        def json(self):
            return self.payload

        def iter_content(self, chunk_size):
            yield self.body

        def __enter__(self):
            return self

        def __exit__(self, *a):
            pass

    class Session:
        def __init__(self, index, body):
            self.index, self.body, self.urls = index, body, []

        def get(self, url, **kw):
            self.urls.append(url)
            return Resp(self.index) if "bulk-data" in url else Resp(body=self.body)

    body = gzip.compress(b'{"oracle_id": "x"}\n')
    sess = Session({"jsonl_download_uri": "https://data.example/o.jsonl.gz"}, body)
    path = download_bulk(tmp_path, session=sess)
    assert path.name == "oracle-cards.jsonl.gz" and path.read_bytes() == body
    assert download_bulk(tmp_path, session=sess) == path  # fresh copy reused, no new requests
    assert len(sess.urls) == 2

    sess2 = Session({"download_uri": "https://data.example/o.json"}, b"[]")
    assert download_bulk(tmp_path / "other", session=sess2).name == "oracle-cards.json"
