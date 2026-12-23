"""Card-name normalization shared by the Scryfall seeder and the ingester."""

from __future__ import annotations

import re
import unicodedata

_FACE_SEPARATOR = re.compile(r"\s*/{1,2}\s*")
_WHITESPACE = re.compile(r"\s+")
_APOSTROPHES = str.maketrans({"\u2019": "'", "\u2018": "'", "\u02bc": "'", "`": "'"})

# Through the Omenpaths (Scryfall set:om1) printed names that differ from the
# Marvel's Spider-Man oracle name. Double-faced cards also map each printed face
# and the combined printed name. Cards that kept the same name, such as Shock,
# are omitted. Source: Scryfall printed_name, matching
# https://mtg.wiki/page/Through_the_Omenpaths
OMENPATHS_PRINTED_TO_ORACLE: dict[str, str] = {
    'A Most Helpful Weaver': 'Origin of Spider-Man',
    'A Trail of Teacups': "Kraven's Last Hunt",
    'Ademi of the Silkchutes': 'Spectacular Spider-Man',
    'Aggressive Symbiosis': 'Alien Symbiosis',
    'Alenni, Brood Recruiter': 'Silk, Web Weaver',
    'Alessos and Pras, Acrobats': 'Spider-Man India',
    'Ancestral Carvings': 'Pictures of Spider-Man',
    "Angler's Shield": 'Biorganic Carapace',
    'Arachnomania': 'Spider-Verse',
    'Arala, Hedron Scaler': 'Beetle, Legacy Criminal',
    "Archangler's Skyrod": 'Web-Shooters',
    'Argyr, Tidal Spinner': 'Spider-Byte, Web Warden',
    'Bane-Marked Leonin': 'Venomized Cat',
    'Basil, Cabaretti Loudmouth': 'Flash Thompson, Spider-Fan',
    'Bayo, Irritable Instructor': 'Electro, Assaulting Battery',
    'Belion, the Parched': 'Hydro-Man, Fluid Felon',
    'Borys, the Spider Rider': 'Scarlet Spider, Ben Reilly',
    'Brako, Heartless Hunter': 'Kraven the Hunter',
    'Cactarantula Saddle': 'Spider-Suit',
    'Caldaia Brawlers': 'Inner Demons Gangsters',
    'Cam and Farrik, Havoc Duo': 'Hobgoblin, Mantled Marauder',
    'Carlo, Suave Schemer': 'Prowler, Clawed Thief',
    'Carriage of Dreams': 'Passenger Ferry',
    'Chizak, Apex Arachnosaur': 'Spider-Rex, Daring Dino',
    'Chosen by Valgavoth': 'With Great Power . . .',
    'Cirina Bargainspinner': 'Sun-Spider, Nimble Webber',
    'Clandestine Work': 'Risky Research',
    "Confessor's Bindings": 'Rent Is Due',
    'Crash, Reckless Endrider': 'Shriek, Treblemaker',
    'Cren of the Spider Brood': 'Miles Morales // Ultimate Spider-Man',
    'Cren, Undercity Dreamer': 'Miles Morales // Ultimate Spider-Man',
    'Cren, Undercity Dreamer // Cren of the Spider Brood': 'Miles Morales // Ultimate Spider-Man',
    'Crime-Scene Instructor': 'Selfless Police Captain',
    'Cruel Caracals': "Kraven's Cats",
    'Damning Caress': "Venom's Hunger",
    'Darval, Whose Web Protects': 'Spider-Man, Web-Slinger',
    'Data Scrubber': 'Mechanical Mobster',
    'Deathflame Burst': "Electro's Bolt",
    'Demera, Soul of a Spider': 'Mary Jane Watson',
    'Desecrex, Gift of Servitude': 'Carnage, Crimson Chaos',
    'Detect Intrusion': 'Spider-Sense',
    'Diligent Webkeepers': 'Web-Warriors',
    'Dreadfang, Loathed by Fans': 'Kraven, Proud Predator',
    'Drix Interception': 'Amazing Acrobatics',
    'Druneth, Reviver of the Hive': 'Jackal, Genius Geneticist',
    "Duskmourn's Claim": 'Parker Luck',
    'Eccentric Arachnologist': 'Guy in the Chair',
    'Egrix the Bile Bulwark': 'Gwenom, Remorseless',
    'Error-9, Viral Node': 'Living Brain, Mechanical Marvel',
    'Exclusive Nightclub': 'Oscorp Industries',
    'Eztli of the Thousand Moons': 'Starling, Aerial Ally',
    'Fateweaver': 'Radioactive Spider',
    'Favored Fighter': 'Professional Wrestler',
    'Fearsome Ridgeline': 'Daily Bugle Building',
    'Fire-Brained Scheme': "Heroes' Hangout",
    'Fizik, Etherium Mechanic': 'Iron Spider, Stark Upgrade',
    "Fleem, Goben's Creation": 'Norman Osborn // Green Goblin',
    'Freestrider Aces': 'Wild Pack Squad',
    'Full-Throttle Fanatic': 'Taxi Driver',
    'Galvanized Workforce': 'Angry Rabble',
    'Generous Betty Wray': 'Silver Sable, Mercenary Leader',
    'Giantcraft Helm': "Doc Ock's Tentacles",
    'Gloria, the Great Armorer': 'Araña, Heart of the Spider',
    'Goben, Gene-Splice Savant': 'Norman Osborn // Green Goblin',
    "Goben, Gene-Splice Savant // Fleem, Goben's Creation": 'Norman Osborn // Green Goblin',
    'Goro Rel, Scourge to Spiders': 'Spider-Slayer, Hatred Honed',
    'Hex of Undeath': 'Behold the Sinister Six!',
    'Hide in Mundanity': 'Spider-Man No More',
    'Janai and Hoppy, Roofskippers': 'Spider-Girl, Legacy Hero',
    'Kavaero, Mind-Bitten': 'Superior Spider-Man',
    'Kazuo, Ruthless Rival': 'Shocker, Unshakable',
    'Kephon, Rage Incubator': 'Stegron the Dinosaur Man',
    'King of the Coldblood Curse': "Lizard, Connors's Curse",
    'Kivni, Orb Weaver': 'Scarlet Spider, Kaine',
    'Knife Trick': 'Pumpkin Bombardment',
    'Kraza, the Swarm as One': 'Spider-Punk',
    'Kroble, Envoy of the Bog': 'Spider-Man Noir',
    'Kumonosu, the Watchful': 'SP//dr, Piloted by Peni',
    'Lavaborn Goblins': 'Raging Goblinoids',
    'Lavabrink Repels the Magmaloth': 'Maximum Carnage',
    'Lazlo, Enthusiastic Accuser': 'J. Jonah Jameson',
    'Leyline Weaver': 'Spider Manifestation',
    'Lively Leap': 'Thwip!',
    'Lost in Littjara': 'The Clone Saga',
    'Luis, Pompous Pillager': 'Morlun, Devourer of Spiders',
    'Makdee and Itla, Skysnarers': 'Spider-Woman, Stunning Savior',
    'Margot, On the Case': 'Wraith, Vicious Vigilante',
    'Merata, Neuron Hacker': 'Lady Octopus, Inspired Inventor',
    'Miasmic Mist': "Sandman's Quicksand",
    'Mothwing Shroud': 'Web Up',
    'Neach, Pinnacle Pariah': 'Doctor Octopus, Master Planner',
    'Nia, Fabled Skyclimber': 'Gwen Stacy // Ghost-Spider',
    'Nia, Skysail Storyteller': 'Gwen Stacy // Ghost-Spider',
    'Nia, Skysail Storyteller // Nia, Fabled Skyclimber': 'Gwen Stacy // Ghost-Spider',
    'Nill, Vessel of Valgavoth': 'Tombstone, Career Criminal',
    'Nu and Sumi, Career Criminals': 'Green Goblin, Revenant',
    'Obscura Alleylurkers': "Doc Ock's Henchmen",
    'Olx, Mouth to Many Eyes': 'Madame Web, Clairvoyant',
    'Opulent Valet': 'News Helicopter',
    'Orris, Last of the Web Lords': 'Ezekiel Sims, Spider-Totem',
    'Outsmart the Amateur': 'School Daze',
    'Ozor, Chronicler of Collapse': 'Doc Ock, Sinister Scientist',
    'Perfected Pastry': 'Bagel and Schmear',
    'Perilous Lunge': 'Kapow!',
    'Phantasmal Vision': "Mysterio's Phantasm",
    'Phenomena Recorder': "Peter Parker's Camera",
    'Pinnacle Research Team': 'Oscorp Research Team',
    'Principled Referee': 'Daily Bugle Reporters',
    'Qoneus, Horizon Splicer': 'The Spot, Living Portal',
    "Quint's Insight": 'Shadow of the Goblin',
    'Reality Fulcrum': 'Interdimensional Web Watch',
    'Remarkable Readings': 'Friendly Neighborhood',
    'Remorseless Coup': "The Spot's Portal",
    'Restless Razorkin': 'Superior Foes of Spider-Man',
    'Rhilex the Accursed': 'Agent Venom',
    'Rishei, Getaway Accomplice': 'Vulture, Scheming Scavenger',
    'Rizna, the Spider-Crowned': 'Spinneret and Spiderling',
    'Rouse the Swarm': 'Wall Crawl',
    'Ruzic, Booed but Victorious': 'Ultimate Green Goblin',
    'Sadistic String-Puller': 'Spider-Islanders',
    'Sarn of the Silken Throne': 'Spider-UK',
    'Scions of the Ur-Spider': 'Cosmic Spider-Man',
    'Scorvus Ames, Crimelord': 'Scorpion, Seething Striker',
    'Scuttling Spidercoach': 'Spider-Mobile',
    'Selesnya Archivist': 'Damage Control Crew',
    'Skittering Kitten': 'Masked Meower',
    "Skv'x the Augmenter": 'Symbiote Spider-Man',
    'Snatch Back': 'Whoosh!',
    'Spectral Restitching': 'Hide on the Ceiling',
    'Steelweb Surveyor': 'Spider-Bot',
    "Stitcher's Wings": 'Rocket-Powered Goblin Glider',
    'Surris, Silk-Tech Vanguard': 'Peter Parker // Amazing Spider-Man',
    'Surris, Spidersilk Innovator': 'Peter Parker // Amazing Spider-Man',
    'Surris, Spidersilk Innovator // Surris, Silk-Tech Vanguard': 'Peter Parker // Amazing Spider-Man',
    'Tarantusk, Unwisely Awoken': 'Spider-Ham, Peter Porker',
    'Tearle, Entropic Hunger': 'Morbius the Living Vampire',
    'Temple Trap': 'Steel Wrecking Ball',
    'Tethex, Gift of Malice': 'Venom, Evil Unleashed',
    'The Clutter Cluster': 'Spiders-Man, Heroic Horde',
    'The House Grows Hungry': 'The Death of Gwen Stacy',
    'The Infernus': 'Molten Man, Inferno Incarnate',
    'The Scouring Stormsoul': 'Sandman, Shifting Scoundrel',
    'The Terminus of Return': 'The Soul Stone',
    'The Watcher on the Road': 'Mysterio, Master of Illusion',
    'Through the Omenpath': 'Web of Life and Destiny',
    'Treat Trolley': 'Hot Dog Cart',
    'Uharis, the Stormspinner': 'Spider-Man 2099',
    'Vazin, Two-Faced Trickster': 'Chameleon, Master of Disguise',
    'Verilax the Havenskin': 'Anti-Venom, Horrifying Healer',
    'Vexed Bots': 'Flying Octobot',
    "Viggo, End of Ig's Crossing": 'Eddie Brock // Venom, Lethal Protector',
    "Viggo, Enforcer of Ig's Crossing": 'Eddie Brock // Venom, Lethal Protector',
    "Viggo, Enforcer of Ig's Crossing // Viggo, End of Ig's Crossing": 'Eddie Brock // Venom, Lethal Protector',
    'Vinewoven Chariot': 'Subway Train',
    'Wardens of Silverweb Summit': 'Spider-Gwen, Free Spirit',
    'Wekhdu, Midnight Hunter': 'Swarm, Being of Bees',
    'Withar, Cocoon Keeper': 'Mister Negative',
    'Wonderweave Aerialist': 'Skyward Spider',
    'Wrench, Speedway Saboteur': 'Black Cat, Cunning Thief',
    "Xecau, Predation's Shadow": 'Rhino, Barreling Brute',
    'Yera and Oski, Weaver and Guide': 'Arachne, Psionic Weaver',
    'Zan, Tunnelweb Explorer': 'Spider-Man, Brooklyn Visionary',
    'Zora, Spider Fancier': 'Aunt May',
}


def normalize_name(name: str) -> str:
    """Canonical lookup key for a card name.

    Strips diacritics, folds case, unifies apostrophes and whitespace, and
    renders multi-face separators ("Fire/Ice", "Fire // Ice") as " // ".
    """
    text = unicodedata.normalize("NFKD", name)
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = text.translate(_APOSTROPHES).casefold()
    text = _WHITESPACE.sub(" ", text).strip()
    return _FACE_SEPARATOR.sub(" // ", text)


_OMENPATHS_BY_KEY = {
    normalize_name(printed): oracle for printed, oracle in OMENPATHS_PRINTED_TO_ORACLE.items()
}


def omenpaths_oracle_name(name: str) -> str | None:
    """Oracle name for a Through the Omenpaths printed name, if it differs."""
    return _OMENPATHS_BY_KEY.get(normalize_name(name))


def canonical_card_name(name: str) -> str:
    """Oracle name when `name` is an Omenpaths printed alias, otherwise `name`."""
    return omenpaths_oracle_name(name) or name


def name_keys(name: str) -> list[str]:
    """Lookup keys for a card: the full normalized name, then each face."""
    full = normalize_name(name)
    keys = [full]
    if " // " in full:
        keys.extend(face for face in full.split(" // ") if face)
    return keys


class CardIndex:
    """Maps normalized card names (full name or any face) to oracle ids."""

    def __init__(self) -> None:
        self._full: dict[str, str] = {}
        self._faces: dict[str, str] = {}

    def add(self, name: str, oracle_id: str) -> None:
        keys = name_keys(name)
        self._full.setdefault(keys[0], oracle_id)
        for face in keys[1:]:
            self._faces.setdefault(face, oracle_id)

    def _lookup_keys(self, name: str) -> str | None:
        for key in name_keys(name):
            if key in self._full:
                return self._full[key]
        for key in name_keys(name):
            if key in self._faces:
                return self._faces[key]
        return None

    def lookup(self, name: str) -> str | None:
        mapped = omenpaths_oracle_name(name)
        if mapped is not None:
            found = self._lookup_keys(mapped)
            if found is not None:
                return found
        return self._lookup_keys(name)

    def known_keys(self) -> set[str]:
        """Every normalized full name and face name in the index."""
        return set(self._full) | set(self._faces)

    def __len__(self) -> int:
        return len(self._full)

    @classmethod
    def from_connection(cls, conn) -> "CardIndex":
        index = cls()
        for row in conn.execute("SELECT oracle_id, name FROM cards"):
            index.add(row[1], row[0])
        return index
