"""User prompt -> character design specification.

A transparent keyword grammar, not a language model: every choice it makes is written to the
spec, and words it could not use are listed in `unused` so nothing is silently ignored.
"""
import colorsys
import hashlib
import re

HAIR_COL = {'silver': '989ba8', 'white': 'cfcdca', 'platinum': 'd8cdb4', 'blonde': 'c59a55', 'golden': 'c58f3a', 'black': '15141a', 'brown': '4a2c1c', 'red': '8c2418', 'crimson': '7a1220', 'auburn': '6b2a18', 'ginger': 'a8481c', 'blue': '27457e', 'purple': '4d2c74', 'pink': 'c0708c', 'green': '2c5a40', 'grey': '77767c', 'gray': '77767c'}
EYE_COL = {'red': 'c41a22', 'crimson': 'c41a22', 'blue': '3f86c8', 'green': '4a9c5c', 'golden': 'd89a2c', 'gold': 'd89a2c', 'amber': 'cc7a22', 'purple': '8a58c8', 'violet': '8a58c8', 'brown': '6a4024', 'silver': 'a8b4c4', 'grey': '7c8894', 'gray': '7c8894'}
SKIN = {'pale': 'dbae98', 'fair': 'cf9a7e', 'tan': 'b97f5c', 'tanned': 'b97f5c', 'olive': 'b88a62', 'brown': '84523a', 'dark': '5a3526', 'ebony': '3f251c', 'grey': '8a8690', 'gray': '8a8690', 'ashen': '9a948f', 'white': 'd8cfca', 'blue': '6f8bb0', 'green': '71905f', 'red': 'a8483c', 'purple': '8a70a0'}
MAIN = {'black': '1b1a20', 'white': 'cfcac0', 'red': '7c1a1e', 'crimson': '6d1220', 'blue': '24365e', 'navy': '1a2440', 'green': '27442f', 'purple': '3f2854', 'brown': '4b3222', 'grey': '4c4d54', 'gray': '4c4d54', 'gold': '8c6526', 'teal': '1d4a4c'}
STEEL = {'gold': 'c08a3c', 'golden': 'c08a3c', 'silver': 'b4b8c0', 'black': '3a3a44', 'dark': '3a3a44', 'steel': '8a8e98', 'bronze': '8c5a34', 'copper': 'a8603c', 'obsidian': '2c2a34'}
GLOW = {'crimson': 'ff2030', 'red': 'ff2030', 'blue': '3090ff', 'cyan': '30d8ff', 'golden': 'ffb030', 'gold': 'ffb030', 'purple': 'a040ff', 'violet': 'a040ff', 'green': '40ff80', 'orange': 'ff7020', 'white': 'e0e8ff'}
OUTFIT = {'armor': ['armor', 'armour', 'armored', 'armoured', 'knight', 'paladin', 'warrior', 'plate', 'guardian', 'soldier', 'godslayer'], 'robe': ['robe', 'robes', 'mage', 'sorcerer', 'sorceress', 'wizard', 'witch', 'priest', 'priestess', 'cleric'], 'coat': ['coat', 'longcoat', 'trenchcoat', 'hunter', 'duelist', 'exile', 'noble', 'swordsman', 'swordswoman'], 'light': ['rogue', 'assassin', 'thief', 'ranger', 'scout', 'ninja', 'tunic', 'leather']}
WEAPON = {'greatsword': ['greatsword', 'claymore', 'zweihander'], 'katana': ['katana', 'odachi'], 'staff': ['staff', 'mage', 'sorceress', 'sorcerer', 'wizard', 'priestess', 'priest'], 'daggers': ['dagger', 'daggers', 'assassin', 'rogue', 'thief', 'knives'], 'sword': ['sword', 'longsword', 'blade', 'knight', 'paladin', 'swordsman', 'swordswoman', 'duelist', 'warrior', 'saber']}
STYLE = {'ponytail': ['ponytail', 'topknot'], 'short': ['short', 'cropped', 'pixie'], 'bob': ['bob', 'shoulder-length', 'chin-length'], 'long': ['long', 'flowing', 'waist-length']}
FILL = set('a an the with and of in wearing holding wields wielding carrying who has her his their she he they is from to for by on at very female male woman man girl boy lady character hero heroine design game ready 3d model deep light outfit clothes twin dual pair style some young'.split())


def lin(h):
    """sRGB hex -> linear RGB."""
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


def tint(h, l=1.0, s=1.0):
    r, g, b = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    hh, ll, ss = colorsys.rgb_to_hls(r, g, b)
    return ''.join('%02x' % round(255 * x) for x in colorsys.hls_to_rgb(hh, min(1, ll * l), min(1, ss * s)))


def parse(prompt):
    words = re.findall(r"[a-z]+(?:-[a-z]+)*", prompt.lower())
    used = set()
    seed = int(hashlib.sha256(prompt.strip().lower().encode()).hexdigest()[:8], 16)

    def has(*names):
        hit = [w for w in words if w in names]
        used.update(hit)
        return bool(hit)

    def pick(table, default):
        """First category any of whose words appears, in order of appearance in the prompt."""
        best = None
        for k, names in table.items():
            for n in names:
                if n in words and (best is None or words.index(n) < best[0]):
                    best = (words.index(n), k)
                    used.add(n)
        return best[1] if best else default

    def colour(table, nouns, default, back=3):
        """Nearest colour word before one of the nouns: 'long silver hair'."""
        for i, w in enumerate(words):
            if w in nouns:
                for j in range(i - 1, max(-1, i - 1 - back), -1):
                    if words[j] in table:
                        used.update((words[j], w))
                        return table[words[j]]
                    if words[j] in ('and', 'with'):
                        break
        return default

    def pre(noun, adj, back=3):
        for i, w in enumerate(words):
            if w == noun:
                got = [x for x in words[max(0, i - back):i] if x in adj]
                if got:
                    used.update(got + [w])
                    return got[-1]
        return None

    male = has('male', 'man', 'boy', 'king', 'prince', 'lord', 'he', 'his', 'swordsman', 'sorcerer', 'wizard', 'priest')
    female = has('female', 'woman', 'girl', 'lady', 'queen', 'princess', 'she', 'her', 'swordswoman', 'sorceress', 'witch', 'priestess', 'heroine')
    sex = 'male' if male and not female else 'female'
    outfit = pick(OUTFIT, 'coat')
    armor = outfit == 'armor' or has('pauldron', 'pauldrons', 'gauntlets')
    weapon = pick(WEAPON, 'sword')
    if weapon == 'sword' and has('great', 'giant', 'huge'):
        weapon = 'greatsword'
    if has('unarmed', 'weaponless'):
        weapon = 'none'
    hair = None
    for k, names in STYLE.items():
        for n in names:
            if n in ('ponytail', 'topknot', 'pixie', 'bob', 'cropped') and n in words or pre('hair', [n], 4):
                hair = k
                used.add(n)
                break
        if hair:
            break
    hair = 'bald' if has('bald', 'hairless') else hair or ('long' if sex == 'female' else 'short')
    glow = colour(GLOW, ('glow', 'glowing', 'runes', 'rune', 'energy', 'magic', 'aura'), None)
    if not glow:
        for i, w in enumerate(words[:-1]):
            if w == 'glowing' and words[i + 1] in GLOW:
                glow = GLOW[words[i + 1]]
                used.update((w, words[i + 1]))
    main = colour(MAIN, ('coat', 'longcoat', 'robe', 'robes', 'cloak', 'tunic', 'outfit', 'clothes', 'leather', 'dress', 'cloth', 'uniform'), '1f1c24')
    metal = colour(STEEL, ('armor', 'armour', 'plate', 'pauldrons', 'pauldron'), '6b6e7a')
    trim = colour(STEEL, ('trim', 'trims', 'embroidery', 'ornaments', 'filigree', 'details'), 'a87838')
    acc = colour(MAIN, ('cape', 'scarf', 'sash', 'lining'), '6d1220')
    cape = has('cape', 'cloak', 'mantle')
    spec = {
        'prompt': prompt, 'seed': seed,
        'body': {'sex': sex, 'height': 1.90 if has('tall', 'towering') else 1.62 if has('petite', 'small') else 1.74 if sex == 'female' else 1.84,
                 'muscle': 0.9 if has('muscular', 'brawny', 'strong') else 0.2 if has('slender', 'slim', 'lean') else 0.45, 'age': 'adult'},
        'face': {'eye_open': 0.78 if has('stern', 'cold', 'fierce', 'tired') else 1.0, 'eye_tilt': 0.10 if sex == 'female' else 0.05,
                 'mouth': 1.0 if sex == 'female' else 1.12, 'lips': 1.28 if sex == 'female' else 0.72, 'ears': 'pointed' if has('elf', 'elven', 'pointed') else 'human',
                 'skin': colour(SKIN, ('skin', 'skinned'), SKIN['fair']), 'eyes': colour(EYE_COL, ('eyes', 'eyed', 'eye'), EYE_COL['amber'])},
        'hair': {'style': hair, 'color': colour(HAIR_COL, ('hair', 'haired', 'ponytail', 'bob'), HAIR_COL['silver'] if sex == 'female' else HAIR_COL['brown'], 4)},
        'outfit': {'kind': outfit, 'armor': armor, 'main': main, 'accent': acc, 'metal': metal, 'trim': trim, 'leather': '3a2820', 'glow': glow, 'cape': cape,
                   'horns': has('horned', 'horns', 'demon'), 'crown': has('crown', 'circlet', 'tiara', 'queen', 'king'), 'scarf': has('scarf')},
        'headwear': {'kind': 'hood' if has('hood', 'hooded') else 'closed_helmet' if has('helmet', 'helm', 'visor') else 'none', 'crest': 0.5, 'asymmetric': has('asymmetrical', 'asymmetric')},
        'weapon': {'kind': weapon, 'glow': glow},
    }
    spec['unused'] = sorted({w for w in words if w not in used and w not in FILL})
    return spec


if __name__ == '__main__':                                      # prompt on stdin, specification on stdout
    import json
    import sys
    print(json.dumps(parse(sys.stdin.buffer.read().decode('utf8'))))
