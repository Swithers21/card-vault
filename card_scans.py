#!/usr/bin/env python3
"""Pictures of the Market's Japanese and Korean chase cards: Yugipedia's scan of each card's own print.

The daily GitHub workflow runs this after ocg_market.py. For the chase cards in ocg-market.js that have no photo that
loads (BIGWEB's photo server doesn't answer from outside Japan, some shops have none), it finds the scan of that exact
print on Yugipedia (same set, same language, same rarity, the right version of a Manga-Style or Overframe card),
downloads a small copy into card-scans/, and points ocg-market.js and ocg-cards.js at it, so the website shows it
without asking BIGWEB or Yugipedia. The cards with no photo at all come first (no English print either), then the
others, newest sets first; a few hundred a night until all are done.

Yugipedia asks for at most one request a second and for sites to keep their own copy of the pictures they use rather
than loading them from Yugipedia each time, so that is what this does: the folder is kept between runs (a picture is
never downloaded twice), a card Yugipedia has no scan of is asked again only after two weeks, and the pictures are
shrunk to the size the website shows them at. Each is downloaded as Yugipedia keeps it and shrunk here: its admins
asked for that, rather than asking Yugipedia for a small copy (making those isn't for scripts: such a request is
refused). Being bigger, fewer are downloaded a night.

English tokens and field center cards too (TCGplayer's photos of those are often missing, or the wrong card's): a
token by its card number, from its set's English gallery; a field center card, which has no number, by its card's name
among Yugipedia's files (that one marked a similar photo, as it may be another print of the same field center). The
ones TCGplayer has no photo of come first, then the rest (for when its photo turns out to be wrong). card-scans/en.json
says which TCGplayer product has which scan, for the new Card Vault (next/tools/build_scans.py).

    python card_scans.py            (the workflow; CARDVAULT_SCANS_MAX pictures at most, CARDVAULT_SCANS_MINUTES minutes)
"""
import io
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
MARKET_FILE = os.environ.get("CARDVAULT_OCG_OUT", os.path.join(HERE, "ocg-market.js"))
CARDS_FILE = os.environ.get("CARDVAULT_OCG_CARDS", os.path.join(HERE, "ocg-cards.js"))
TCG_FILE = os.environ.get("CARDVAULT_TCG_DATA", os.path.join(HERE, "tcgplayer-data.js"))
OUT_DIR = os.environ.get("CARDVAULT_SCANS_DIR", os.path.join(HERE, "card-scans"))
YUGIPEDIA = os.environ.get("YUGIPEDIA_API", "https://yugipedia.com/api.php")
MAX_DOWNLOADS = int(os.environ.get("CARDVAULT_SCANS_MAX", "300"))          # pictures per run (each as Yugipedia keeps it, so not too many); the rest come the next time
MAX_MINUTES = float(os.environ.get("CARDVAULT_SCANS_MINUTES", "12"))
API_PAUSE = float(os.environ.get("CARDVAULT_SCANS_API_PAUSE", "1.1"))      # seconds between Yugipedia's API answers
IMG_PAUSE = float(os.environ.get("CARDVAULT_SCANS_IMG_PAUSE", "1.0"))      # ...and between pictures (Yugipedia asks for one a second)
WIDTH = 200                 # pixels wide: the Market shows them at about 100, twice that for sharp screens
RETRY_MISSES_DAYS = 14      # a card with no scan yet is looked for again after this long
BLOCKED_AFTER = 6           # failures in a row from Yugipedia: the rest waits for the next run
# (the same name Yugipedia was asked to let in by: its name, and where to find whose it is)
USER_AGENT = "CardVault/1.0 (personal Yu-Gi-Oh! collection tracker; https://github.com/Swithers21/card-vault)"
INDEX_VERSION = 1

# Yugipedia's short names for rarities in its file names ("DarkMagician-YAC1-JP-UR.png")
RARITY_CODES = {
    "Common": ["C"], "Rare": ["R"], "Super Rare": ["SR"], "Ultra Rare": ["UR"], "Secret Rare": ["ScR"], "Ultimate Rare": ["UtR"],
    "Ghost Rare": ["GR"], "Starlight Rare": ["StR"], "Collector's Rare": ["CR"], "Quarter Century Secret Rare": ["QCScR"],
    "Prismatic Secret Rare": ["PScR"], "Platinum Secret Rare": ["PlScR"], "Platinum Rare": ["PlR"], "Gold Rare": ["GUR"],
    "Gold Secret Rare": ["GScR"], "Premium Gold Rare": ["PGR"], "Short Print": ["SP"], "Super Short Print": ["SSP"],
    "Shatterfoil Rare": ["SHR"], "Starfoil Rare": ["SFR"], "Mosaic Rare": ["MSR"], "Normal Parallel Rare": ["NPR"],
    "Super Parallel Rare": ["SPR"], "Ultra Parallel Rare": ["UPR"], "Extra Secret Rare": ["EScR", "ExScR"], "20th Secret Rare": ["20ScR"],
    "10000 Secret Rare": ["10000ScR"], "Holographic Rare": ["HGR"], "Millennium Rare": ["MLR"], "Rush Rare": ["RR"],
    "Gold Rush Rare": ["GRR"], "Over Rush Rare": ["ORR"], "Grand Master Rare": ["GMR"], "Prismatic Collector's Rare": ["PCR"],
    "Prismatic Ultimate Rare": ["PUR"], "Secret Parallel Rare": ["SePR"], "Extra Secret Parallel Rare": ["EScPR"],
}
REGIONS = {"EN", "NA", "EU", "AE", "JP", "JA", "KR", "TC", "SC", "FR", "DE", "IT", "PT", "SP"}
NOT_A_PHOTO = {"VG", "NC", "ARTWORK"}          # video-game renders and artwork crops aren't photos of real cards
# (what a token's file name ends with that isn't who's on it: "Token-TKN5-EN-SR-UE-BastionandWaterDragon.png")
NOT_A_TOKEN_NAME = {"MangaStyle", "Monochrome", "Color", "Reprint"}
MANGA = re.compile(r"\s*\(manga (monochrome|color)\)\s*$", re.I)
# (the new Card Vault's: a token, a field center card, by name)
TOKEN_NAME = re.compile(r"^(?:art )?token\s*(?::|\(|$)|\btoken(?:\s*\([^()]*\))*$", re.I)
CENTER_NAME = re.compile(r"\bfield center\b", re.I)
# (TCGplayer files its tokens with no number, field center cards among them, with its sealed products: one whose name
# says it's a token, not a box of them, as next/tools/build_data.py tells them apart)
SEALED_TOKEN = re.compile(r"\btokens?\b", re.I)
NOT_TOKEN = re.compile(r"\b(box|pack|case|tin|deck|bundle|collection|display|set of|lot)\b", re.I)
# the way English tokens and field center cards are looked up: when it changes, the ones not found before (and the
# English sets' galleries kept) are looked up again. 2: an English set's galleries are by edition, "(TCG-EN-1E)";
# 3: a token's file name says who's on it last; a card number's own page; 4: a field center card in its set's
# Miscellaneous Gallery (only the field center cards looked up again); 5: its Premiere! event's page too, and the log
# of the pages read (the field center cards looked up again, once more)
EN_LOOK = 5
EN_EDITIONS = ["1E", "UE", "LE"]
OVERFRAME = re.compile(r"\s*\(overframe\)\s*$", re.I)



def window_value(body):
    """The value after "window.NAME =": the data itself, or JSON.parse("...") around it (tcgplayer-data.js, read faster that way)."""
    body = body.strip()
    if body.endswith(";"):
        body = body[:-1].rstrip()
    if body.startswith("JSON.parse(") and body.endswith(")"):
        return json.loads(json.loads(body[len("JSON.parse("):-1]))
    return json.loads(body)

def say(text):
    print(text, flush=True)


def today():
    return date.today().isoformat()


def days_since(day):
    try:
        return (date.today() - date.fromisoformat(str(day)[:10])).days
    except ValueError:
        return 9999


# ------------------------------------------------------------------ names and files
def loose(text):
    """A name's letters and digits, the way Yugipedia's file names spell it ("Blue-Eyes White Dragon" -> blueeyeswhitedragon)."""
    s = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]", "", s.lower())


def parse_file(title):
    """"File:DarkMagician-YAC1-JP-UR-MangaStyle-Monochrome.png" -> {name, set, region, rarity, extra, file}; None for a
    file that isn't a card scan."""
    file = re.sub(r"^File:", "", str(title or "")).strip()
    stem, dot, ext = file.rpartition(".")
    if not dot or ext.lower() not in ("png", "jpg", "jpeg", "gif", "webp"):
        return None
    parts = stem.split("-")
    for i in range(2, len(parts)):
        if parts[i] in REGIONS:
            out = {"file": file, "name": loose("".join(parts[:i - 1])), "set": parts[i - 1].upper(), "region": parts[i],
                   "rarity": parts[i + 1] if i + 1 < len(parts) else "", "extra": parts[i + 2:]}
            # (a token's file says who's on it last, "Token-TKN5-EN-SR-UE-BastionandWaterDragon.png": the card "Token (Bastion
            # and "Water Dragon")")
            if out["name"] == "token":
                who = [x for x in out["extra"] if re.search(r"[a-z]", x) and x not in NOT_A_TOKEN_NAME]
                if who:
                    out["name"] = "token" + loose(who[-1])
                    out["extra"] = [x for x in out["extra"] if x != who[-1]]
            if any(x.upper() in NOT_A_PHOTO for x in [out["rarity"]] + out["extra"]):
                return None
            return out
    return None


def wanted(rarity):
    """What a print's scan is called: (rarity codes, style), style "" plain, "EA" Overframe (extended art), "Monochrome" /
    "Color" a Manga-Style version."""
    r = str(rarity or "").strip()
    m = MANGA.search(r)
    style = m.group(1).capitalize() if m else "EA" if OVERFRAME.search(r) else ""
    base = OVERFRAME.sub("", MANGA.sub("", r)).strip()
    return RARITY_CODES.get(base, []), style


def style_of(f):
    extra = f["extra"]
    if "MangaStyle" in extra:
        return "Color" if "Color" in extra else "Monochrome"
    return "EA" if "EA" in extra else ""


def best_file(files, name, region, rarity):
    """The scan of this print among a gallery's files: same name and language; the same version (a Manga-Style card's
    black-and-white or colour, never the other; an Overframe card's extended art, else its usual art); the same rarity
    when there is a scan of it, else another rarity's (the same artwork). None when there's none."""
    key = loose(name)
    if not key:
        return None
    codes, style = wanted(rarity)
    best, best_score = None, None
    for f in files:
        if f["name"] != key or f["region"] != region:
            continue
        s = style_of(f)
        if s != style:
            if not (style == "EA" and s == ""):      # (only an Overframe card falls back to its usual art)
                continue
        score = (1 if s == style else 0, 1 if f["rarity"] in codes else 0, 0 if f["rarity"] == "OP" else 1,
                 0 if any(re.fullmatch(r"\d+|AA|Alt", x) for x in f["extra"]) else 1)
        if best_score is None or score > best_score:
            best, best_score = f, score
    return best


def gallery_names(wikitext):
    """{card number: English name} from a set gallery's wiki text ("YAC1-JP001; Exodia the Obliterator; Ultra Rare")."""
    out = {}
    for line in str(wikitext or "").splitlines():
        parts = [x.strip() for x in line.split("//")[0].split(";")]
        if len(parts) >= 2 and re.fullmatch(r"(?:RD/)?[A-Z0-9]+-[A-Z]{0,2}[A-Z]?\d+[A-Z]?", parts[0].upper()) and parts[1]:
            out.setdefault(parts[0].upper(), re.sub(r"\s*\(Rush Duel\)$", "", parts[1]))
    return out


def scan_key(number, rarity):
    return str(number).upper() + "|" + str(rarity or "").strip().lower()


def scan_file_name(region, number, rarity, ext):
    slug = re.sub(r"[^a-z0-9]+", "-", str(rarity or "").lower()).strip("-") or "card"
    num = re.sub(r"[^A-Za-z0-9_-]", "", str(number).upper().replace("/", "_"))
    return ("%s-%s-%s.%s" % (region, num, slug, ext)).lower()


# ------------------------------------------------------------------ the website's files
def read_js(path, name):
    with open(path, "r", encoding="utf-8") as handle:
        text = handle.read()
    at = text.index("window." + name)
    head = text[:at]
    return head, window_value(text[text.index("=", at) + 1:])


def write_js(path, head, name, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        handle.write(head)
        handle.write("window." + name + " = ")
        json.dump(data, handle, ensure_ascii=False, separators=(",", ":"))
        handle.write(";\n")
    os.replace(tmp, path)


def shop_photo_works(img):
    """A chase card's photo from its shop that loads: Fullahead's, not BIGWEB's (whose server doesn't answer from outside
    Japan) nor a shop's "no image" picture."""
    u = str(img or "")
    return u.startswith("https://") and "image.bigweb.co.jp" not in u and "nonimg" not in u


def tcg_photo_names(path=TCG_FILE):
    """The names of the cards TCGplayer has a photo of (any printing): the website shows that English photo when the shop
    has none, so those wait until the cards with nothing at all are done."""
    try:
        _, data = read_js(path, "TCG_DATA")
    except (OSError, ValueError):
        return set()
    out = set()
    for row in data.get("products") or []:
        if len(row) > 6 and row[6] == 1:
            continue
        if len(row) > 7 and row[7] == 1:
            continue
        out.add(loose(re.sub(r"(\s*\([^()]*\))+\s*$", "", str(row[2] or ""))))
    return out


def targets(market, index, photo_names):
    """The chase cards to find a scan for, in order: no photo at all first (or only the English print's when that looks
    different: a Manga-Style or Overframe version, a Rush Duel card), then the ones showing the English print's photo,
    newest sets first. [(priority, region, set row, card)]"""
    out = []
    for region in ("jp", "kr"):
        for s in market.get(region) or []:
            for c in s[5] if len(s) > 5 and isinstance(s[5], list) else []:
                if not isinstance(c, list) or len(c) < 6:
                    continue
                key = scan_key(c[0], c[2])
                if key in index["scans"] or shop_photo_works(c[5]):
                    continue
                if key in index["miss"] and days_since(index["miss"][key]) < RETRY_MISSES_DAYS:
                    continue
                # (the English print's photo the website shows instead is the wrong picture for a Manga-Style or
                # Overframe version, or a Rush Duel card: those count as having none)
                looks_different = bool(wanted(c[2])[1]) or str(c[0]).upper().startswith("RD/")
                prio = 1 if loose(c[1]) in photo_names and not looks_different else 0
                out.append((prio, region, s, c))
    out.sort(key=lambda t: str(t[2][2] or "") if len(t[2]) > 2 else "", reverse=True)   # (newest sets first...)
    out.sort(key=lambda t: t[0])                                                           # (...within each priority)
    return out


def point_files_at_scans(market, cards, index, out_dir):
    """ocg-market.js's chase cards and ocg-cards.js's rows that have a scan get "scan:<file>" for a photo."""
    have = {k: v["f"] for k, v in index["scans"].items() if os.path.isfile(os.path.join(out_dir, v["f"]))}
    n_market = n_cards = 0
    for region in ("jp", "kr"):
        for s in market.get(region) or []:
            for c in s[5] if len(s) > 5 and isinstance(s[5], list) else []:
                f = have.get(scan_key(c[0], c[2])) if isinstance(c, list) and len(c) >= 6 else None
                if f:
                    c[5] = "scan:" + f
                    n_market += 1
    if cards:
        rar = cards.get("rar") or []
        for region, tag in (("jp", "-JP"), ("kr", "-KR")):
            for row in cards.get(region) or []:
                prefix = str(row[0])
                for c in row[2] if len(row) > 2 and isinstance(row[2], list) else []:
                    t = str(c[0] or "")
                    number = prefix + "-" + t[1:] if t.startswith("*") else prefix + tag + t
                    for x in c[2] if len(c) > 2 and isinstance(c[2], list) else []:
                        f = have.get(scan_key(number, rar[x[0]] if isinstance(x[0], int) and x[0] < len(rar) else ""))
                        if f and len(x) > 3:
                            x[3] = "scan:" + f
                            n_cards += 1
    return n_market, n_cards


# ------------------------------------------------------------------ Yugipedia
class Blocked(Exception):
    pass


class Web:
    def __init__(self, deadline):
        self.deadline = deadline
        self.last = {}
        self.streak = 0
        self.requests = 0
        self.failed = 0

    def time_left(self):
        return self.deadline - time.time()

    def fetch(self, url, pause, accept="application/json", limit=3_000_000):
        if self.streak >= BLOCKED_AFTER:
            raise Blocked("Yugipedia: %d failures in a row" % self.streak)
        host = urllib.parse.urlsplit(url).netloc
        wait = self.last.get(host, 0) + pause - time.time()
        if wait > 0:
            time.sleep(wait)
        self.last[host] = time.time()
        self.requests += 1
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Api-User-Agent": USER_AGENT, "Accept": accept})
        try:
            with urllib.request.urlopen(req, timeout=40) as res:
                body = res.read(limit + 1)
                kind = res.headers.get("Content-Type", "")
        except urllib.error.HTTPError as err:
            self.failed += 1
            if err.code in (403, 429):
                # (Yugipedia said no, or slow down: asked again on the next run, not straight away)
                self.streak = BLOCKED_AFTER
                raise Blocked("Yugipedia refused (HTTP %d)" % err.code)
            self.streak += 1
            raise IOError(str(err)[:120])
        except (urllib.error.URLError, OSError) as err:
            self.streak += 1
            self.failed += 1
            raise IOError(str(err)[:120])
        self.streak = 0
        return body, kind

    def api(self, **params):
        params.update(format="json", formatversion="2")
        body, _ = self.fetch(YUGIPEDIA + "?" + urllib.parse.urlencode(params), API_PAUSE)
        return json.loads(body.decode("utf-8", "replace"))


def gallery_titles(web, number, region):
    """Yugipedia's gallery pages for the set a card number is in: its list page "Set Card Lists:X (OCG-JP)" has a gallery
    "Set Card Galleries:X (OCG-JP)" next to it (an English set's: "(TCG-EN)")."""
    j = web.api(action="ask", query="[[Card number::%s]]|?Card number|limit=20" % number)
    results = (j.get("query") or {}).get("results") or {}
    tag = "(TCG-EN)" if region == "en" else "(OCG-%s)" % ("JP" if region == "jp" else "KR")
    titles = []
    for key, row in (results.items() if isinstance(results, dict) else enumerate(results)):
        title = str((row or {}).get("fulltext") or (key if isinstance(key, str) else "")).split("#", 1)[0].strip()
        if title.startswith("Set Card Lists:") and title.endswith(tag):
            g = "Set Card Galleries:" + title[len("Set Card Lists:"):]
            if g not in titles:
                titles.append(g)
    titles = titles[:3]
    if region != "en" or not titles:
        return titles
    # (an English set's galleries are one per edition: "Set Card Galleries:X (TCG-EN-1E)", "(TCG-EN-UE)", "(TCG-EN-LE)";
    # the ones Yugipedia has, 1st Edition first)
    ask = [t[:-len("(TCG-EN)")] + "(TCG-EN-%s)" % ed for t in titles for ed in EN_EDITIONS] + titles
    j = web.api(action="query", titles="|".join(ask))
    have = {str(p.get("title") or "") for p in (j.get("query") or {}).get("pages") or [] if not p.get("missing") and not p.get("invalid")}
    for n in (j.get("query") or {}).get("normalized") or []:
        if n.get("to") in have:
            have.add(n.get("from"))
    return [t for t in ask if t in have]


def read_gallery(web, title):
    """A gallery page's card scans (parsed file names) and its {card number: English name}."""
    files, cont = [], {}
    for _ in range(6):
        j = web.api(action="query", prop="images", titles=title, imlimit="500", **cont)
        for p in (j.get("query") or {}).get("pages") or []:
            for im in p.get("images") or []:
                f = parse_file(im.get("title"))
                if f:
                    files.append(f)
        c = j.get("continue") or {}
        if not c.get("imcontinue"):
            break
        cont = {"imcontinue": c["imcontinue"]}
    names = {}
    if files:
        j = web.api(action="query", prop="revisions", rvprop="content", rvslots="main", titles=title)
        pages = (j.get("query") or {}).get("pages") or []
        rev = ((pages[0] if pages else {}).get("revisions") or [{}])[0] or {}
        names = gallery_names(rev.get("content") or ((rev.get("slots") or {}).get("main") or {}).get("content") or "")
    return files, names


def image_urls(web, files):
    """{file: its address} for up to 50 files a request: the picture as Yugipedia keeps it, shrunk here (a small copy
    asked of Yugipedia, iiurlwidth, is refused: its admins asked for iiprop=url and the shrinking done on our end)."""
    out = {}
    for i in range(0, len(files), 50):
        batch = files[i:i + 50]
        j = web.api(action="query", prop="imageinfo", iiprop="url", titles="|".join("File:" + f for f in batch))
        for p in (j.get("query") or {}).get("pages") or []:
            info = (p.get("imageinfo") or [{}])[0] or {}
            url = info.get("url") or ""
            if url.startswith("https://"):
                out[re.sub(r"^File:", "", p.get("title") or "")] = url
    return out


def shrink(body):
    """A small JPEG of a picture (Yugipedia's scans are PNGs, ten times the size), on the website's dark background where
    the card's corners are see-through. Without Pillow the picture is kept as it came."""
    try:
        from PIL import Image
    except ImportError:
        return None
    try:
        im = Image.open(io.BytesIO(body))
        im.load()
    except Exception:
        return None
    if im.width > WIDTH:
        im = im.resize((WIDTH, max(1, round(im.height * WIDTH / im.width))), Image.LANCZOS)
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        back = Image.new("RGB", im.size, (22, 18, 15))
        back.paste(im, mask=im.split()[-1])
        im = back
    elif im.mode != "RGB":
        im = im.convert("RGB")
    out = io.BytesIO()
    im.save(out, "JPEG", quality=80, optimize=True, progressive=True)
    return out.getvalue()


PICTURE_MOST = 12_000_000   # (bytes: a scan as Yugipedia keeps it, a big PNG; anything bigger isn't one)


def download(web, url, out_dir, name_without_ext):
    body, kind = web.fetch(url, IMG_PAUSE, accept="image/*", limit=PICTURE_MOST)
    if len(body) > PICTURE_MOST or not (body.startswith(b"\x89PNG") or body.startswith(b"\xff\xd8") or body[:6] in (b"GIF89a", b"GIF87a") or body[8:12] == b"WEBP"):
        return None
    small = shrink(body)
    if small:
        body, ext = small, "jpg"
    else:
        ext = "png" if body.startswith(b"\x89PNG") else "jpg" if body.startswith(b"\xff\xd8") else "gif" if body.startswith(b"GIF") else "webp"
    file = name_without_ext + "." + ext
    path = os.path.join(out_dir, file)
    with open(path + ".tmp", "wb") as handle:
        handle.write(body)
    os.replace(path + ".tmp", path)
    return file


# ------------------------------------------------------------------ the kept index
def read_index(out_dir):
    try:
        with open(os.path.join(out_dir, "index.json"), "r", encoding="utf-8") as handle:
            idx = json.load(handle)
    except (OSError, ValueError):
        idx = {}
    if not isinstance(idx, dict) or idx.get("v") != INDEX_VERSION:
        idx = {}
    idx = {"v": INDEX_VERSION, "scans": dict(idx.get("scans") or {}), "miss": dict(idx.get("miss") or {}), "sets": dict(idx.get("sets") or {}),
           "en": idx.get("en") if isinstance(idx.get("en"), int) else 0}
    # (a picture that isn't in the folder any more, say the kept folder was lost, is fetched again)
    idx["scans"] = {k: v for k, v in idx["scans"].items() if isinstance(v, dict) and v.get("f") and os.path.isfile(os.path.join(out_dir, v["f"]))}
    return idx


def write_index(out_dir, idx):
    path = os.path.join(out_dir, "index.json")
    with open(path + ".tmp", "w", encoding="utf-8") as handle:
        json.dump(idx, handle, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    os.replace(path + ".tmp", path)


def tidy_folder(out_dir, idx):
    """Pictures no card uses any more are removed."""
    used = {v["f"] for v in idx["scans"].values()} | {"index.json", "en.json", CT_FILE, SETS_FILE}
    removed = 0
    for f in os.listdir(out_dir):
        if f not in used and not f.endswith(".tmp"):
            try:
                os.remove(os.path.join(out_dir, f))
                removed += 1
            except OSError:
                pass
    return removed


# ------------------------------------------------------------------ main
# ------------------------------------------------------------------ English tokens and field centers
def english_kind(name, number):
    """"center" for a field center card, "token" for a token, else None (TCGplayer's names and numbers)."""
    if CENTER_NAME.search(name):
        return "center"
    return "token" if TOKEN_NAME.search(name) or re.match(r"^TKN\d*-", number, re.I) else None


def center_card(name):
    """The card a field center card shows: "Official Judge Field Center Token: Ash Blossom & Joyous Spring (2019)" ->
    "Ash Blossom & Joyous Spring"."""
    t = name.split(":", 1)[1] if ":" in name else re.sub(r"\b(?:official|judge|field center|token|card)\b", " ", name, flags=re.I)
    return re.sub(r"(\s*\([^()]*\))+\s*$", "", t).strip()


def english_key(kind, name, number, rarity):
    """A token's or field center card's key in the index: by number when it has one, else by the card it shows."""
    if number:
        return scan_key(number, rarity)
    return ("center|" if kind == "center" else "token|") + loose(center_card(name) if kind == "center" else name)


def english_products(path):
    """TCGplayer's tokens and field center cards: [(product id, kind, name, number, rarity, has a photo, set date, set name)]."""
    try:
        _, data = read_js(path, "TCG_DATA")
    except (OSError, ValueError):
        return []
    groups, rar, out = data.get("groups") or [], data.get("rarities") or [], []
    for row in data.get("products") or []:
        if not isinstance(row, list) or len(row) < 5:
            continue
        name, number = str(row[2] or ""), str(row[3] or "").upper()
        # (a sealed product: only a token or field center card TCGplayer files with them, never a box of them)
        if len(row) > 6 and row[6] == 1 and (not SEALED_TOKEN.search(name) or NOT_TOKEN.search(name)):
            continue
        kind = english_kind(name, number)
        if not kind:
            continue
        rarity = rar[row[4]] if isinstance(row[4], int) and 0 <= row[4] < len(rar) else ""
        g = groups[row[1]] if isinstance(row[1], int) and 0 <= row[1] < len(groups) else []
        out.append((row[0], kind, name, number, rarity, not (len(row) > 7 and row[7] == 1), str(g[3]) if len(g) > 3 and g[3] else "",
                    str(g[1]) if len(g) > 1 and g[1] else ""))
    return out


def english_targets(products, index):
    """The tokens and field center cards to look for, each key once: TCGplayer has no photo of them first, then the rest,
    newest sets first. [(has a photo, key, kind, name, number, rarity, set name)]"""
    seen, out = set(), []
    for pid, kind, name, number, rarity, photo, day, group in sorted(products, key=lambda t: t[6], reverse=True):
        key = english_key(kind, name, number, rarity)
        if key in seen or key in index["scans"] or (key in index["miss"] and days_since(index["miss"][key]) < RETRY_MISSES_DAYS):
            continue
        seen.add(key)
        out.append((photo, key, kind, name, number, rarity, group))
    out.sort(key=lambda t: t[0])
    return out


def name_keys(text):
    """A name the ways Yugipedia's file names may spell it: "&" left out ("AshBlossomJoyousSpring") or said ("Token
    (Pegasus and "Toon Summoned Skull")" -> TokenPegasusandToonSummonedSkull)."""
    return [k for k in dict.fromkeys([loose(text), loose(re.sub(r"\s*&\s*", " and ", str(text or "")))]) if k]


def search_files(web, kind, name, seen=None):
    """A field center card's (or a token's) scans among Yugipedia's files, by the card it shows: the files whose names
    have the card's name in them and say what it is ("FieldCenter", "Token"), English ones first. `seen`, if given,
    gets the file names Yugipedia gave (for the log)."""
    card = center_card(name) if kind == "center" else re.sub(r"^token\s*:\s*|\s*token$", "", name, flags=re.I)
    keys, mark = name_keys(card), "fieldcenter" if kind == "center" else "token"
    if not keys or len(keys[0]) < 3:
        return []
    j = web.api(action="query", list="search", srnamespace="6", srsearch=('"field center" ' if kind == "center" else "token ") + card, srlimit="20")
    out = []
    for hit in (j.get("query") or {}).get("search") or []:
        title = re.sub(r"^File:", "", str(hit.get("title") or ""))
        if seen is not None:
            seen.append(title)
        stem, dot, ext = title.rpartition(".")
        flat = loose(stem)
        if dot and ext.lower() in ("png", "jpg", "jpeg", "webp") and any(k in flat for k in keys) and mark in flat \
                and not any(x in NOT_A_PHOTO for x in stem.upper().split("-")):
            out.append(title)
    out.sort(key=lambda t: (0 if re.search(r"-(EN|NA|EU)(-|\.)", t) else 1, len(t)))
    return out


# (TCGplayer's sets that aren't Yugipedia's: the page with the same things)
MISC_SETS = {"yu-gi-oh! day promos": "Yu-Gi-Oh! Day", "judge promotional cards": "Judge Program"}


def center_sets(name, group):
    """The sets and events a field center card may be in on Yugipedia: the one its name says ("Field Center Token: Darkuriboh
    (Maze of Muertos)"), TCGplayer's set for it, and for a judge's one the Judge Program."""
    out = []
    m = re.search(r"\(([^()]+)\)\s*$", name)
    if m:
        out.append(m.group(1).strip())
    if group:
        out.append(MISC_SETS.get(group.lower(), group))
    if re.search(r"\bjudge\b", name, re.I):
        out.append("Judge Program")
    return [x for x in dict.fromkeys(out) if x]


def read_misc(web, title):
    """A Miscellaneous Gallery page's pictures: [(file, its caption)] (a set's field center cards, boxes, mats...)."""
    files, cont = [], {}
    for _ in range(4):
        j = web.api(action="query", prop="images", titles=title, imlimit="500", **cont)
        for p in (j.get("query") or {}).get("pages") or []:
            for im in p.get("images") or []:
                files.append(re.sub(r"^File:", "", str(im.get("title") or "")))
        c = j.get("continue") or {}
        if not c.get("imcontinue"):
            break
        cont = {"imcontinue": c["imcontinue"]}
    if not files:
        return []
    j = web.api(action="query", prop="revisions", rvprop="content", rvslots="main", titles=title)
    pages = (j.get("query") or {}).get("pages") or []
    rev = ((pages[0] if pages else {}).get("revisions") or [{}])[0] or {}
    text = rev.get("content") or ((rev.get("slots") or {}).get("main") or {}).get("content") or ""
    caps = {}
    for line in text.splitlines():
        m = re.match(r"\s*(?:File:|Image:)?([^|\n<>]+?\.(?:png|jpe?g|gif|webp))\s*\|(.*)$", line, re.I)
        if m:
            caps[m.group(1).strip().replace("_", " ")] = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]|''+|[{}]", r"\1", m.group(2))
    return [(f, caps.get(f, caps.get(f.replace("_", " "), ""))) for f in files]


def misc_center_file(items, card):
    """A field center card's picture among a set's miscellaneous pictures: one whose file name or caption has the card's
    name and says it's a field center card, English first; None if there's none."""
    keys = name_keys(card)
    hits = []
    for f, cap in items:
        stem, dot, ext = f.rpartition(".")
        flat = loose(stem) + "|" + loose(cap)
        if dot and ext.lower() in ("png", "jpg", "jpeg", "webp") and any(k in flat for k in keys) \
                and "fieldcenter" in flat:
            hits.append(f)
    hits.sort(key=lambda t: (0 if re.search(r"-(EN|NA|EU)(-|\.)", t) else 1, len(t)))
    return hits[0] if hits else None


def center_from_galleries(web, name, group, cache, note=None):
    """A field center card's picture in the Miscellaneous Gallery (or on the page) of the set or event it's from; `note`,
    if given, gets what was found (for the log)."""
    card = center_card(name)
    sets = center_sets(name, group)
    if not sets or len(name_keys(card)[0] if name_keys(card) else "") < 3:
        return None
    # (its set's Miscellaneous Gallery, the set's or event's own page, and the set's Premiere! event's)
    ask = [t for s in sets for t in ("Miscellaneous Gallery:" + s, s) + (() if re.search(r"premiere|judge|day", s, re.I) else (s + " Premiere! event",))]
    unknown = [t for t in ask if t not in cache]
    if unknown:
        j = web.api(action="query", titles="|".join(unknown))
        have = {str(p.get("title") or "") for p in (j.get("query") or {}).get("pages") or [] if not p.get("missing") and not p.get("invalid")}
        for n in (j.get("query") or {}).get("normalized") or []:
            if n.get("to") in have:
                have.add(n.get("from"))
        for t in unknown:
            cache[t] = None if t not in have else False
    seen = []
    for t in ask:
        if cache[t] is None:
            continue
        if cache[t] is False:
            cache[t] = read_misc(web, t)
        f = misc_center_file(cache[t], card)
        if f:
            return f
        near = [x for x, cap in cache[t] if any(k in loose(x) + loose(cap) for k in name_keys(card))]
        seen.append("%s: %d pictures%s" % (t, len(cache[t]), ", naming it " + ", ".join(near[:2]) if near else ""))
    if note is not None:
        note.append("; ".join(seen) if seen else "no gallery for " + ", ".join(sets))
    return None


def card_page_file(web, number, names, rarity):
    """The picture of a card on its own Yugipedia page (its card number leads there): (file, True when it's the English
    print of this card number), or (None, False)."""
    j = web.api(action="query", prop="images", titles=number, redirects="1", imlimit="100")
    files = [f for p in (j.get("query") or {}).get("pages") or [] for f in (parse_file(im.get("title")) for im in p.get("images") or []) if f]
    if not files:
        return None, False
    keys = {k for n in names if n for k in name_keys(n)}
    mine = [f for f in files if f["name"] in keys] or files
    prefix = number.split("-")[0].upper()
    for region in ("EN", "NA", "EU"):
        for f in mine:
            if f["region"] == region and f["set"] == prefix:
                hit = best_file([x for x in mine if x["set"] == prefix], f["name"], region, rarity)
                return (hit or f)["file"], True
    for region in ("EN", "NA", "EU"):
        for f in mine:
            if f["region"] == region:
                return f["file"], False
    return mine[0]["file"], False


def center_pages_line(misc, found):
    """The log's line on the field center cards: how many were found, and the pages looked at (for tuning the matching):
    each one read, how many pictures it has and the names of those that look like field center cards; the ones Yugipedia
    hasn't."""
    read = [(t, v) for t, v in misc.items() if isinstance(v, list)]
    gone = [t for t, v in misc.items() if v is None and not t.startswith("Miscellaneous Gallery:")]
    looks = lambda f, cap: re.search(r"field|center|centre|-FC", f + " " + cap, re.I)
    parts = ["%s (%d pictures%s)" % (t, len(v), "; field center ones: " + ", ".join(f for f, cap in v if looks(f, cap))[:300]
                                     if any(looks(f, cap) for f, cap in v) else "") for t, v in read]
    return "Field center cards: %d found this run. Pages read: %s. Not on Yugipedia: %s" % (
        found, "; ".join(parts)[:1500] or "none", ", ".join(gone)[:400] or "none")


def english_pass(web, idx, todo, budget, out_dir, galleries, why=None, misc=None):
    """Finds and fetches the scans of English tokens and field center cards, up to `budget` of them: (new, missed).
    `why`, if given, gets a few words on each one not found (for the log)."""
    got = missed = 0
    plan, similar = [], set()
    misc = {} if misc is None else misc
    for photo, key, kind, name, number, rarity, group in todo:
        if got + len(plan) >= budget or web.time_left() < 60:
            break
        f = None
        if number:
            sid = "en:" + number.split("-")[0]
            known = idx["sets"].get(sid) or {}
            titles = known.get("g") if known.get("g") is not None and days_since(known.get("t")) < 60 else None
            if titles is None:
                titles = gallery_titles(web, number, "en")
                idx["sets"][sid] = {"g": titles, "t": today()}
            files, names = [], {}
            for t in titles:
                if t not in galleries:
                    galleries[t] = read_gallery(web, t)
                files.extend(galleries[t][0])
                names.update(galleries[t][1])
            hit = None
            for english in dict.fromkeys(x for x in [names.get(number), name, re.sub(r"\s*&\s*", " and ", name)] if x):
                hit = best_file(files, english, "EN", rarity) or best_file(files, english, "NA", rarity) or best_file(files, english, "EU", rarity)
                if hit:
                    break
            f = hit["file"] if hit else None
            note = "no English set list" if not titles else "%d gallery pictures, none of it" % len(files)
            # (not in its set's gallery yet: the pictures on its own page, its card number's; an English one of this print
            # if there is one, else another printing's, a similar photo)
            if not f:
                own, exact = card_page_file(web, number, [names.get(number), name, re.sub(r"\s*&\s*", " and ", name)], rarity)
                if own:
                    f = own
                    if not exact:
                        similar.add(key)
                else:
                    note += "; nothing on its page"
        # (a field center card: in the Miscellaneous Gallery of the set or event it's from)
        center_note = []
        if not f and kind == "center":
            f = center_from_galleries(web, name, group, misc, center_note)
        # (no number, or nothing on its page: Yugipedia's files of it by name, a similar photo)
        seen = []
        if not f and (kind == "center" or not number):
            found = search_files(web, kind, name, seen)
            if found:
                f = found[0]
                similar.add(key)
        if not f:
            idx["miss"][key] = today()
            missed += 1
            if why is not None:
                why.append("%s (%s)" % (number or center_card(name) if kind == "center" else number or name,
                                        note if number else "; ".join(center_note + ["search: " + (", ".join(seen[:3]) or "nothing")])))
            continue
        kept = next((v for v in idx["scans"].values() if v.get("src") == f), None)
        if kept:
            idx["scans"][key] = {"f": kept["f"], "src": f, "t": today(), "en": 1, "similar": 1 if key in similar else 0}
            idx["miss"].pop(key, None)
            continue
        slug = number or (kind + "-" + loose(center_card(name) if kind == "center" else name)[:60])
        plan.append((key, f, "en", slug, rarity))
        if len(plan) >= 50:
            got += fetch_plan(web, plan, idx, out_dir)
            plan = []
    if plan:
        got += fetch_plan(web, plan, idx, out_dir)
    for key in similar:
        if key in idx["scans"]:
            idx["scans"][key]["similar"] = 1
            idx["scans"][key]["en"] = 1
    return got, missed


def write_english_map(out_dir, products, idx):
    """card-scans/en.json: {TCGplayer product id: [scan file, 1 if a similar photo (found by name)]}."""
    have = {k: v for k, v in idx["scans"].items() if os.path.isfile(os.path.join(out_dir, v["f"]))}
    out = {}
    for pid, kind, name, number, rarity, photo, day, group in products:
        v = have.get(english_key(kind, name, number, rarity))
        if v:
            out[str(pid)] = [v["f"], 1 if v.get("similar") else 0]
    path = os.path.join(out_dir, "en.json")
    with open(path + ".tmp", "w", encoding="utf-8") as handle:
        json.dump({"v": 1, "scans": out}, handle, separators=(",", ":"), sort_keys=True)
    os.replace(path + ".tmp", path)
    return len(out)


def run(market_file=MARKET_FILE, cards_file=CARDS_FILE, out_dir=OUT_DIR, tcg_file=TCG_FILE, max_downloads=MAX_DOWNLOADS, minutes=MAX_MINUTES):
    if not os.path.isfile(market_file):
        say("No ocg-market.js yet: nothing to do.")
        return 0
    os.makedirs(out_dir, exist_ok=True)
    m_head, market = read_js(market_file, "OCG_MARKET")
    c_head, cards = (None, None)
    if os.path.isfile(cards_file):
        try:
            c_head, cards = read_js(cards_file, "OCG_CARDS")
        except ValueError:
            c_head, cards = None, None
    idx = read_index(out_dir)
    todo = targets(market, idx, tcg_photo_names(tcg_file))
    total_todo = len(todo)
    web = Web(time.time() + minutes * 60)
    galleries, set_files = {}, {}
    got = missed = 0
    stopped = ""
    # (English tokens and field center cards: those TCGplayer has no photo of before anything else; the rest after the
    # Japanese and Korean cards)
    en_products = english_products(tcg_file)
    if idx["en"] != EN_LOOK:
        # (looked up a better way now: the ones not found before, and the English sets' galleries, looked up again; from
        # 3 to 4, only the field center cards)
        for pid, kind, name, number, rarity, photo, day, group in en_products:
            if idx["en"] < 3 or kind == "center":
                idx["miss"].pop(english_key(kind, name, number, rarity), None)
        if idx["en"] < 3:
            idx["sets"] = {k: v for k, v in idx["sets"].items() if not k.startswith("en:")}
        idx["en"] = EN_LOOK
    en_todo = english_targets(en_products, idx)
    en_got = en_missed = 0
    why, misc = [], {}
    centers_before = sum(1 for k in idx["scans"] if k.startswith("center|"))
    try:
        g, m = english_pass(web, idx, [t for t in en_todo if not t[0]], max_downloads, out_dir, galleries, why, misc)
        en_got, en_missed = en_got + g, en_missed + m
        write_index(out_dir, idx)
    except Blocked as err:
        stopped = str(err) + "; the rest wait for the next run"
    except (IOError, ValueError) as err:
        stopped = "Yugipedia didn't answer (%s); the rest wait for the next run" % err
    # (what Yugipedia hasn't, field center cards above all: CardTrader's catalog, with your CardTrader token)
    token = os.environ.get("CARDTRADER_TOKEN", "").strip()
    ct_line = "CardTrader: no token set up (the CARDTRADER_TOKEN secret), skipped"
    if token:
        ct_note = []
        try:
            g, nb = cardtrader_pass(token, idx, en_products, out_dir, min(web.deadline, time.time() + CT_MINUTES * 60), ct_note)
            ct_line = "CardTrader: %d new pictures (%d by TCGplayer's number); %s" % (g, nb, "; ".join(ct_note) or "nothing to look for")
        except Blocked as err:
            ct_line = "CardTrader: " + str(err)
        except (IOError, ValueError) as err:
            ct_line = "CardTrader didn't answer (%s); tried again next run" % err
        write_index(out_dir, idx)
    # (what's in each set's packs, boxes and decks, for openings: a few sets' Yugipedia pages)
    sets_line = ""
    if not stopped:
        names = set_targets(tcg_file)
        try:
            r, np, nd, known = sets_pass(web, names, out_dir)
            sets_line = "Set breakdowns from Yugipedia: %d read this run (%d with cards per pack, %d with a deck's size); %d of %d sets known" % (r, np, nd, known, len(names))
        except Blocked as err:
            stopped = str(err)
        except (IOError, ValueError) as err:
            sets_line = "Set breakdowns: Yugipedia didn't answer (%s); tried again next run" % err
    if stopped:
        todo = []
    max_downloads = max(0, max_downloads - en_got)

    def files_for(region, s, number):
        """The scans of a set's galleries, read once a run ({set id: (files, names)})."""
        sid = region + ":" + str(s[0])
        if sid in set_files:
            return set_files[sid]
        known = idx["sets"].get(sid) or {}
        titles = known.get("g") if known.get("g") and days_since(known.get("t")) < 60 else None
        if titles is None:
            titles = gallery_titles(web, number, region)
            idx["sets"][sid] = {"g": titles, "t": today()}
        files, names = [], {}
        for t in titles:
            if t not in galleries:
                galleries[t] = read_gallery(web, t)
            files.extend(galleries[t][0])
            names.update(galleries[t][1])
        set_files[sid] = (files, names)
        return set_files[sid]

    def jp_twin_set(prefix):
        return next((s for s in market.get("jp") or [] if str(s[0]) == prefix), None)

    plan = []   # (key, file to fetch, region, number, rarity)
    try:
        for prio, region, s, c in todo:
            if len(plan) + got >= max_downloads or web.time_left() < 60:
                stopped = "the rest wait for the next run"
                break
            number, name, rarity = str(c[0]).upper(), str(c[1] or ""), str(c[2] or "")
            key = scan_key(number, rarity)
            files, names = files_for(region, s, number)
            english = names.get(number) or name
            f = best_file(files, english, "JP" if region == "jp" else "KR", rarity)
            save_as = (region, number)
            if not f and region == "kr":
                # (a Korean print with no scan of its own: the Japanese print of the same number, the same artwork)
                twin = number.replace("-KR", "-JP", 1)
                done = idx["scans"].get(scan_key(twin, rarity))
                if done:
                    idx["scans"][key] = dict(done, twin=True)
                    continue
                js = jp_twin_set(str(s[0]))
                if js:
                    jfiles, jnames = files_for("jp", js, twin)
                    f = best_file(jfiles, jnames.get(twin) or english, "JP", rarity)
                    save_as = ("jp", twin)    # (kept under the Japanese print's name: one picture for both)
            if not f:
                idx["miss"][key] = today()
                missed += 1
                continue
            kept = next((v for v in idx["scans"].values() if v.get("src") == f["file"]), None)
            if kept:   # (the same scan, already kept for another print: a Korean card and its Japanese twin)
                idx["scans"][key] = {"f": kept["f"], "src": f["file"], "t": today()}
                idx["miss"].pop(key, None)
                continue
            plan.append((key, f["file"], save_as[0], save_as[1], rarity))
            # (fetch in batches of 50: one request for 50 addresses)
            if len(plan) >= 50:
                got += fetch_plan(web, plan, idx, out_dir)
                plan = []
                write_index(out_dir, idx)
        if plan:
            got += fetch_plan(web, plan, idx, out_dir)
        if not stopped:
            g, m = english_pass(web, idx, [t for t in en_todo if t[0]], max(0, max_downloads - got), out_dir, galleries, why, misc)
            en_got, en_missed = en_got + g, en_missed + m
    except Blocked as err:
        stopped = str(err) + "; the rest wait for the next run"
    except (IOError, ValueError) as err:
        stopped = "Yugipedia didn't answer (%s); the rest wait for the next run" % err
    write_index(out_dir, idx)
    removed = tidy_folder(out_dir, idx)
    n_market, n_cards = point_files_at_scans(market, cards, idx, out_dir)
    n_english = write_english_map(out_dir, en_products, idx)
    write_js(market_file, m_head, "OCG_MARKET", market)
    if cards is not None:
        write_js(cards_file, c_head, "OCG_CARDS", cards)
    say(ct_line)
    if sets_line:
        say(sets_line)
    if misc:
        say(center_pages_line(misc, sum(1 for k in idx["scans"] if k.startswith("center|")) - centers_before))
    if why:
        say("English tokens and field centers not found on Yugipedia (a few): " + "; ".join(why[:8]))
    say("Card scans: %d new, %d with no scan on Yugipedia yet, %d kept in all (%d chase cards and %d list rows use them), %d of %d still to look for; "
        "English tokens and field centers: %d new, %d with no scan on Yugipedia yet, %d of their printings with a scan, %d still to look for%s%s. %d requests."
        % (got, missed, len(idx["scans"]), n_market, n_cards, max(0, total_todo - got - missed), total_todo,
           en_got, en_missed, n_english, max(0, len(en_todo) - en_got - en_missed),
           ", %d unused removed" % removed if removed else "", "; " + stopped if stopped else "", web.requests))
    return 0


# ------------------------------------------------------------------ CardTrader: what Yugipedia hasn't
# CardTrader's catalog (its "blueprints") has field center cards, with a picture and, often, TCGplayer's number for the
# same thing. Read with the token from your CardTrader account (a GitHub secret, CARDTRADER_TOKEN): only ever read, never
# anything bought, sold or listed. Its catalog is read a few expansions a night and kept in card-scans/cardtrader.json.
CARDTRADER = "https://api.cardtrader.com/api/v2"
CT_PAUSE = 1.0           # (seconds between requests to CardTrader)
CT_READS = 150           # (expansions read a run)
CT_FRESH_DAYS = 90       # (an expansion read again after this long)
CT_MINUTES = 5           # (the most of a run CardTrader gets)
CT_FILE = "cardtrader.json"
CT_KEEP = re.compile(r"field cent(er|re)|\btoken\b", re.I)    # (the catalog's things kept: field center cards, tokens)


class CardTrader:
    """CardTrader's API, read only: the token goes in the Authorization header to CardTrader's API and nowhere else (never
    in an address, never to a picture's host, never in the log)."""

    def __init__(self, token, deadline):
        self.token = token
        self.deadline = deadline
        self.last = 0.0
        self.requests = 0

    def time_left(self):
        return self.deadline - time.time()

    def _open(self, url, auth, accept, limit):
        wait = self.last + CT_PAUSE - time.time()
        if wait > 0:
            time.sleep(wait)
        self.last = time.time()
        self.requests += 1
        headers = {"User-Agent": USER_AGENT, "Accept": accept}
        if auth:
            headers["Authorization"] = "Bearer " + self.token
        req = urllib.request.Request(url, headers=headers, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                return res.read(limit + 1)
        except urllib.error.HTTPError as err:
            if auth and err.code in (401, 403):
                raise Blocked("CardTrader didn't accept the token (HTTP %d): make a new one in CardTrader's settings and "
                              "put it in the CARDTRADER_TOKEN secret" % err.code)
            if err.code == 429:
                raise Blocked("CardTrader asked to slow down (HTTP 429)")
            raise IOError("HTTP %d" % err.code)
        except (urllib.error.URLError, OSError) as err:
            raise IOError(str(err)[:120])

    def get(self, path, **params):
        url = CARDTRADER + path + ("?" + urllib.parse.urlencode(params) if params else "")
        return json.loads(self._open(url, True, "application/json", 80_000_000).decode("utf-8", "replace"))

    def picture(self, url):
        return self._open(url, False, "image/*", PICTURE_MOST)


def read_ct(out_dir):
    try:
        with open(os.path.join(out_dir, CT_FILE), encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, ValueError):
        data = {}
    return {"v": 1, "game": data.get("game"), "read": dict(data.get("read") or {}), "items": dict(data.get("items") or {})}


def write_ct(out_dir, data):
    path = os.path.join(out_dir, CT_FILE)
    with open(path + ".tmp", "w", encoding="utf-8") as handle:
        json.dump(data, handle, separators=(",", ":"), sort_keys=True)
    os.replace(path + ".tmp", path)


def ct_read_catalog(ct, data, wanted_sets, note):
    """Reads more of CardTrader's Yu-Gi-Oh! catalog into `data`: the expansions not read yet (or not lately), those a
    field center card we're after is from first, then the newest. Returns how many were read."""
    if not data.get("game"):
        games = ct.get("/games")
        games = games.get("array", games) if isinstance(games, dict) else games
        data["game"] = next((g.get("id") for g in games or [] if "yugioh" in loose(str(g.get("name") or "") + str(g.get("display_name") or ""))), None)
        if not data["game"]:
            note.append("no Yu-Gi-Oh! in CardTrader's games")
            return 0
    exps = ct.get("/expansions")
    exps = [e for e in (exps if isinstance(exps, list) else []) if e.get("game_id") == data["game"] and e.get("id")]
    wanted = {loose(w) for w in wanted_sets if w}
    due = [e for e in exps if days_since(data["read"].get(str(e["id"]))) >= CT_FRESH_DAYS]
    due.sort(key=lambda e: (0 if any(w and (w in loose(e.get("name")) or loose(e.get("name")) in w) for w in wanted)
                            or re.search(r"promo|judge|token|premiere", str(e.get("name") or ""), re.I) else 1, -int(e["id"])))
    n = 0
    for e in due[:CT_READS]:
        if ct.time_left() < 30:
            break
        bps = ct.get("/blueprints/export", expansion_id=e["id"])
        for b in bps if isinstance(bps, list) else []:
            name = str(b.get("name") or "")
            if b.get("id") and b.get("image_url") and CT_KEEP.search(name):
                data["items"][str(b["id"])] = [name, str(b["image_url"]), str(e.get("name") or ""), str(b.get("tcg_player_id") or "")]
        data["read"][str(e["id"])] = today()
        n += 1
    note.append("%d of %d expansions read" % (len(data["read"]), len(exps)))
    return n


def ct_match(data, kind, name, pid, group):
    """The catalog's picture of a token or field center card: (blueprint id, its picture, similar). By TCGplayer's number,
    the same thing; else, for a field center card, by its name ("Justice Hunters: "Yummy★Snatchy" Field Center Card"), the
    same thing when its set matches too, a similar photo when not."""
    for bid, (bname, img, exp, tcg) in data["items"].items():
        if tcg and tcg == str(pid):
            return bid, img, 0
    if kind != "center":
        return None
    keys = name_keys(center_card(name))
    if not keys or len(keys[0]) < 3:
        return None
    sets = [loose(x) for x in center_sets(name, group)]
    hits = []
    for bid, (bname, img, exp, tcg) in data["items"].items():
        flat = loose(bname)
        if "fieldcent" in flat and any(k in flat for k in keys):
            same_set = any(x and (x in flat or x == loose(exp)) for x in sets)
            hits.append((0 if same_set else 1, len(bname), bid, img))
    if not hits:
        return None
    hits.sort()
    return hits[0][2], hits[0][3], hits[0][0]


def cardtrader_pass(token, idx, en_products, out_dir, deadline, note):
    """Pictures from CardTrader's catalog for the field center cards (and tokens Yugipedia hasn't) still without one: (new
    pictures, how many matched by TCGplayer's number)."""
    ct = CardTrader(token, deadline)
    data = read_ct(out_dir)
    want = []
    for pid, kind, name, number, rarity, photo, day, group in sorted(en_products, key=lambda t: t[5]):
        key = english_key(kind, name, number, rarity)
        if key in idx["scans"] or not (kind == "center" or key in idx["miss"]):
            continue
        want.append((key, kind, name, pid, group))
    got = by_number = 0
    try:
        if want:
            ct_read_catalog(ct, data, [s for _, kind, name, _, group in want for s in center_sets(name, group)], note)
        done = set()
        for key, kind, name, pid, group in want:
            if key in done or key in idx["scans"] or ct.time_left() < 15:
                continue
            m = ct_match(data, kind, name, pid, group)
            if not m:
                continue
            bid, img, similar = m
            src = "cardtrader:" + bid
            kept = next((v for v in idx["scans"].values() if v.get("src") == src), None)
            if kept:
                idx["scans"][key] = {"f": kept["f"], "src": src, "t": today(), "en": 1, "similar": similar}
            else:
                url = urllib.parse.urljoin("https://www.cardtrader.com/", img)
                if not url.startswith("https://"):
                    continue
                try:
                    body = ct.picture(url)
                except IOError:
                    continue
                if len(body) > PICTURE_MOST or not (body.startswith(b"\x89PNG") or body.startswith(b"\xff\xd8") or body[8:12] == b"WEBP"):
                    continue
                small = shrink(body)
                ext = "jpg" if small or body.startswith(b"\xff\xd8") else "png" if body.startswith(b"\x89PNG") else "webp"
                file = "ct-%s.%s" % (re.sub(r"[^0-9]", "", bid)[:12] or "x", ext)
                path = os.path.join(out_dir, file)
                with open(path + ".tmp", "wb") as handle:
                    handle.write(small or body)
                os.replace(path + ".tmp", path)
                idx["scans"][key] = {"f": file, "src": src, "t": today(), "en": 1, "similar": similar}
                got += 1
            idx["miss"].pop(key, None)
            done.add(key)
            if data["items"][bid][3] == str(pid):
                by_number += 1
    finally:
        write_ct(out_dir, data)
    return got, by_number


# ------------------------------------------------------------------ what's in each set's packs, boxes and decks
# Read from each set's Yugipedia page ("Each pack contains 9 cards", "Each Booster Box contains 24 packs", "1
# Preconstructed Deck of 45 cards", "Each of the 3 preconstructed Decks"), for the new app's openings: how many cards a
# pack or deck has, so it moves on to the next one by itself, and how many packs a box has. A few sets a night, kept in
# card-scans/sets.json; looked at again after half a year (a page that said nothing: after a month).
SETS_FILE = "sets.json"
SET_READS = 120          # (set pages read a run)
SET_FRESH_DAYS = 180
SET_RETRY_DAYS = 30
NUMBER_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
                "eleven": 11, "twelve": 12, "fifteen": 15, "eighteen": 18, "twenty": 20, "twenty-four": 24, "thirty-six": 36}
_NUM = r"(\d{1,3}|" + "|".join(sorted(NUMBER_WORDS, key=len, reverse=True)) + ")"
PACK_SIZE = [re.compile(p, re.I) for p in (
    r"\b(?:each|every|a|one)\s+(?:booster\s+|mega\s+|bonus\s+|premium\s+)?pack\s+(?:of\s+[^.\n]{0,40}?\s+)?(?:contains|includes|has|consists of)\s+" + _NUM + r"\s+cards",
    r"\b" + _NUM + r"[\s-]+cards?\s+(?:per|in each|in every|in a)\s+(?:booster\s+|mega\s+)?pack",
    r"\b" + _NUM + r"-card\s+(?:booster\s+|mega\s+|bonus\s+)?packs?",
    r"\|\s*(?:cards[ _]per[ _]pack|pack[ _]size)\s*=\s*" + _NUM)]
BOX_SIZE = [re.compile(p, re.I) for p in (
    r"\b(?:each|every|a|one)\s+(?:booster\s+)?(?:box|display)\s+(?:contains|includes|has|consists of)\s+" + _NUM + r"\s+(?:booster\s+|mega\s+)?packs",
    r"\b" + _NUM + r"\s+(?:booster\s+|mega\s+)?packs\s+(?:per|in each|in every|in a)\s+(?:booster\s+)?(?:box|display)",
    r"\|\s*(?:packs[ _]per[ _]box|box[ _]size)\s*=\s*" + _NUM)]
DECK_SIZE = [re.compile(p, re.I) for p in (
    r"\bdeck\s+of\s+" + _NUM + r"\s+cards",
    r"\b" + _NUM + r"[\s-]+card\s+(?:main\s+)?deck\b",
    r"\bcontains\s+" + _NUM + r"\s+cards\s+in\s+total",
    r"\b(?:each|every)\s+(?:pre-?constructed\s+)?deck\s+(?:contains|includes|has)\s+" + _NUM + r"\s+cards")]
DECK_COUNT = re.compile(r"\b(?:each of the\s+)?" + _NUM + r"\s+(?:different\s+|themed\s+)?(?:pre-?constructed\s+|ready-to-play\s+)?decks\b", re.I)
LOOKS_LIKE_DECKS = re.compile(r"\b(deck|decks)\b", re.I)


def _num(t):
    t = str(t).lower()
    return NUMBER_WORDS.get(t) if t in NUMBER_WORDS else int(t) if t.isdigit() else None


def plain_text(wikitext):
    """A page's wikitext as words: links as their words, no bold or italics, no references."""
    t = re.sub(r"<ref[^>]*?/>|<ref[^>]*>.*?</ref>", " ", wikitext or "", flags=re.S | re.I)
    t = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", t)
    return re.sub(r"'{2,}", "", t)


def read_breakdown(name, wikitext):
    """What a set's page says is in its packs, boxes and decks: {pack, box, deck, decks} (each a number, or None)."""
    t = plain_text(wikitext)
    out = {"pack": None, "box": None, "deck": None, "decks": None}
    for key, pats, lo, hi in (("pack", PACK_SIZE, 1, 20), ("box", BOX_SIZE, 2, 60)):
        for pat in pats:
            m = pat.search(t)
            n = _num(m.group(1)) if m else None
            if n and lo <= n <= hi:
                out[key] = n
                break
    # (a deck's size and how many decks: only where it's a deck, or decks, it sells)
    if LOOKS_LIKE_DECKS.search(name) or re.search(r"pre-?constructed", t, re.I):
        for pat in DECK_SIZE:
            m = pat.search(t)
            n = _num(m.group(1)) if m else None
            if n and 20 <= n <= 80:
                out["deck"] = n
                break
        m = DECK_COUNT.search(t)
        n = _num(m.group(1)) if m else None
        if n and 1 <= n <= 6:
            out["decks"] = n
        elif out["deck"]:
            out["decks"] = 1
    return out


def set_targets(tcg_file):
    """TCGplayer's sets with sealed product (boxes, packs, decks, tins), newest first: [set name]."""
    try:
        _, data = read_js(tcg_file, "TCG_DATA")
    except (OSError, ValueError):
        return []
    groups, have = data.get("groups") or [], set()
    for row in data.get("products") or []:
        if isinstance(row, list) and len(row) > 6 and row[6] == 1 and isinstance(row[1], int) and 0 <= row[1] < len(groups):
            name = str(row[2] or "")
            if not (SEALED_TOKEN.search(name) and not NOT_TOKEN.search(name)) and not CENTER_NAME.search(name):
                have.add(row[1])
    sets = sorted((groups[i] for i in have), key=lambda g: str(g[3] if len(g) > 3 and g[3] else ""), reverse=True)
    return [str(g[1]) for g in sets if len(g) > 1 and g[1]]


def read_sets(out_dir):
    try:
        with open(os.path.join(out_dir, SETS_FILE), encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, ValueError):
        data = {}
    return {"v": 1, "sets": dict(data.get("sets") or {})}


def write_sets(out_dir, data):
    path = os.path.join(out_dir, SETS_FILE)
    with open(path + ".tmp", "w", encoding="utf-8") as handle:
        json.dump(data, handle, separators=(",", ":"), sort_keys=True, ensure_ascii=False)
    os.replace(path + ".tmp", path)


def sets_pass(web, names, out_dir):
    """Reads more sets' Yugipedia pages for what's in their packs, boxes and decks: (read, with a pack size, with a deck
    size, known in all)."""
    data = read_sets(out_dir)
    due = []
    for name in names:
        had = data["sets"].get(name)
        if not had or days_since(had.get("t")) >= (SET_FRESH_DAYS if any(had.get(k) for k in ("pack", "box", "deck")) else SET_RETRY_DAYS):
            due.append(name)
    read = packs = decks = 0
    try:
        for name in due[:SET_READS]:
            if web.time_left() < 60:
                break
            j = web.api(action="query", prop="revisions", rvprop="content", rvslots="main", titles=name, redirects="1")
            pages = (j.get("query") or {}).get("pages") or []
            page = pages[0] if pages else {}
            rev = ((page.get("revisions") or [{}])[0]) or {}
            text = rev.get("content") or ((rev.get("slots") or {}).get("main") or {}).get("content") or ""
            got = read_breakdown(name, text) if text and not page.get("missing") else {"pack": None, "box": None, "deck": None, "decks": None}
            got["t"] = today()
            data["sets"][name] = got
            read += 1
            packs += 1 if got["pack"] else 0
            decks += 1 if got["deck"] else 0
    finally:
        write_sets(out_dir, data)
    known = sum(1 for v in data["sets"].values() if any(v.get(k) for k in ("pack", "box", "deck")))
    return read, packs, decks, known


def fetch_plan(web, plan, idx, out_dir):
    urls = image_urls(web, sorted({f for _, f, _, _, _ in plan}))
    got = 0
    fetched = {}
    for key, f, region, number, rarity in plan:
        url = urls.get(f)
        if not url:
            idx["miss"][key] = today()
            continue
        if f in fetched:
            file = fetched[f]
        else:
            try:
                file = download(web, url, out_dir, scan_file_name(region, number, rarity, "x")[:-2])
            except IOError:
                if web.streak >= BLOCKED_AFTER:
                    raise Blocked("Yugipedia: %d failures in a row" % web.streak)
                continue
            fetched[f] = file
            if file:
                got += 1
        if file:
            idx["scans"][key] = {"f": file, "src": f, "t": today()}
            idx["miss"].pop(key, None)
        else:
            idx["miss"][key] = today()
    return got


if __name__ == "__main__":
    try:
        sys.exit(run())
    except KeyboardInterrupt:
        sys.exit(1)
