"""Trimmed, hand-built payloads shaped like the live MTGO, Melee and TopDeck responses."""

import json


def mtgo_card(name, qty, side=False):
    return {"qty": str(qty), "sideboard": str(side).lower(),
            "card_attributes": {"card_name": name, "rarity": "COMMON"}}


def mtgo_deck(login, player, main, side):
    return {"loginid": str(login), "tournamentid": "12862637", "player": player,
            "main_deck": [mtgo_card(n, q) for n, q in main],
            "sideboard_deck": [mtgo_card(n, q, True) for n, q in side]}


BOLT_MAIN = [("Lightning Bolt", 4), ("Mountain", 20)]
ISLAND_MAIN = [("Counterspell", 4), ("Island", 20)]
SIDE = [("Pyroblast", 3)]


def mtgo_challenge_data():
    players = [(1, "Ana"), (2, "Bruno"), (3, "Cleo"), (4, "Dmitri")]
    return {
        "event_id": "12862637", "description": "Pauper Challenge 32",
        "starttime": "2026-12-18 14:00:00.0", "format": "CPAUPER", "type": "TOURNAMENT",
        "site_name": "pauper-challenge-32-2026-12-1812862637",
        "decklists": [mtgo_deck(i, n, BOLT_MAIN if i % 2 else ISLAND_MAIN, SIDE) for i, n in players],
        "brackets": [
            {"index": 0, "matches": [{"players": [
                {"loginid": 1, "player": "Ana", "wins": 2, "losses": 1, "winner": True},
                {"loginid": 2, "player": "Bruno", "wins": 1, "losses": 2, "winner": False}]}]},
            {"index": 1, "matches": [
                {"players": [{"loginid": 1, "player": "Ana", "wins": 2, "losses": 0, "winner": True},
                             {"loginid": 3, "player": "Cleo", "wins": 0, "losses": 2, "winner": False}]},
                {"players": [{"loginid": 2, "player": "Bruno", "wins": 2, "losses": 1, "winner": True},
                             {"loginid": 4, "player": "Dmitri", "wins": 1, "losses": 2, "winner": False}]}]},
        ],
        "standings": [{"loginid": str(i), "login_name": n, "rank": str(i), "score": str(15 - 3 * i)}
                      for i, n in players],
        "winloss": [{"loginid": "1", "wins": "6", "losses": "1"}, {"loginid": "2", "wins": "5", "losses": "2"},
                    {"loginid": "3", "wins": "4", "losses": "3"}, {"loginid": "4", "wins": "3", "losses": "4"}],
    }


def mtgo_league_data(day="2026-12-17"):
    def deck(i, name):
        return {"loginid": str(i), "player": name, "wins": {"wins": "5", "losses": "0"},
                "main_deck": [mtgo_card(n, q) for n, q in BOLT_MAIN],
                "sideboard_deck": [mtgo_card(n, q, True) for n, q in SIDE]}
    return {"playeventid": "11345", "name": "Pauper League", "publish_date": day,
            "site_name": f"pauper-league-{day}11345", "decklists": [deck(1, "Eve"), deck(2, "Farid")]}


def mtgo_page(data):
    return ("<html><script>window.MTGO.decklists.data = " + json.dumps(data) + ";\n"
            "window.MTGO.decklists.type = 'tournament';</script></html>")


MTGO_LISTING = (
    '<ul><li><a href="/decklist/pauper-challenge-32-2026-12-1812862637">x</a></li>'
    '<li><a href="/decklist/pauper-league-2026-12-1711345">x</a></li>'
    '<li><a href="/decklist/pauper-league-2026-12-1911345">today</a></li>'
    '<li><a href="/decklist/modern-challenge-32-2026-12-1812862638">other</a></li>'
    '<li><a href="/decklist/pauper-challenge-16-2026-11-0112859000">old</a></li></ul>'
)

MELEE_EVENT = {"id": 523965, "name": "BRISTOL PAUPER LEAGUE: SPRING ", "startDate": "2026-12-10T18:00:00Z",
               "status": "Ended", "formatString": "Pauper", "enrolledPlayerCount": 4}
MELEE_VIEW = (
    '<input name="DecklistEnabled" type="hidden" value="true" />'
    '<div id="standings-round-selector-container">'
    '<button class="btn round-selector" data-id="11" data-name="Round 1" data-is-completed="True">Round 1</button>'
    '<button class="btn round-selector" data-id="12" data-name="Round 2" data-is-completed="True">Round 2</button>'
    '</div><div id="pairings-round-selector-container">'
    '<button class="btn round-selector" data-id="11" data-name="Round 1" data-is-started="True">Round 1</button>'
    '</div>'
)
G1, G2, G3 = ("00000000-0000-0000-0000-00000000000%d" % i for i in (1, 2, 3))


def melee_player(name):
    return {"Players": [{"DisplayName": name, "Username": name.lower()}]}


def melee_standing(rank, name, guid, record):
    return {"Rank": rank, "Team": melee_player(name), "MatchRecord": record, "Points": 3 * rank,
            "Decklists": [{"DecklistId": guid, "DecklistName": "Boros Aggro", "Format": "Pauper"}] if guid else []}


MELEE_STANDINGS = [melee_standing(1, "Ana", G1, "2-0-0"), melee_standing(2, "Bruno", G2, "1-1-0"),
                   melee_standing(3, "Cleo", G3, "0-1-1"), melee_standing(4, "NoDeck", None, "0-2-0")]


def melee_match(a, b, wa, wb, draws=0, has_result=True):
    comp = lambda n, w: {"Team": melee_player(n), "GameWins": w, "Decklists": []}
    return {"Competitors": [comp(a, wa), comp(b, wb)], "HasResult": has_result, "GameDraws": draws}


MELEE_ROUND_1 = [melee_match("Ana", "Bruno", 2, 1), melee_match("Cleo", "NoDeck", 1, 1, draws=1),
                 {"Competitors": [{"Team": melee_player("Bye"), "GameWins": 2}], "HasResult": True}]
MELEE_ROUND_2 = [melee_match("Ana", "Cleo", 2, 0), melee_match("Bruno", "NoDeck", 2, 1, has_result=False)]

DECK_PAGE = ('<html><pre class="d-none" id="decklist-text">MainDeck&#xA;4 Lightning Bolt&#xA;20 Mountain'
             '&#xA;&#xA;Sideboard&#xA;3 Pyroblast</pre></html>')


def topdeck_event():
    return {
        "TID": "abc123", "tournamentName": "Weekly Pauper", "startDate": 1796000000,
        "game": "Magic: The Gathering", "format": "Pauper",
        "standings": [
            {"name": "Ana", "id": "a", "decklist": "~~Mainboard~~\n4 Lightning Bolt\n20 Mountain\n\n"
                                                     "~~Sideboard~~\n3 Pyroblast", "wins": 3, "draws": 0, "losses": 0},
            {"name": "Bruno", "id": "b", "decklist": "https://moxfield.com/decks/xyz", "wins": 1, "draws": 0, "losses": 2},
            {"name": "Cleo", "id": "c", "decklist": None, "wins": 0, "draws": 0, "losses": 3},
        ],
        "rounds": [{"round": 1, "tables": [
            {"table": 1, "players": [{"name": "Ana", "id": "a"}, {"name": "Bruno", "id": "b"}],
             "winner": "Ana", "winner_games": 2, "loser_games": 1, "status": "Completed"},
            {"table": 2, "players": [{"name": "Cleo", "id": "c"}], "winner": "Cleo", "status": "Completed"},
            {"table": 3, "players": [{"name": "Cleo", "id": "c"}, {"name": "Dan", "id": "d"}],
             "winner": "Draw", "status": "Completed"}]}],
    }
