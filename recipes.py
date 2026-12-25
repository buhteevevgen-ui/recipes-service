#!/usr/bin/env python3
"""Книга рецептов: хранение и поиск рецептов в папке data/.

Команды:
  python recipes.py add               — добавить рецепт (интерактивно)
  python recipes.py list              — список всех рецептов
  python recipes.py list гриль        — рецепты одного раздела или одной темы
  python recipes.py sections          — список разделов
  python recipes.py topics            — список тем (курица, свинина и т. д.)
  python recipes.py search орзо сыр   — поиск (все слова должны встретиться)
  python recipes.py show 1            — показать рецепт по номеру
  python recipes.py delete 1          — удалить рецепт
  python recipes.py migrate           — один раз разнести старый recipes.json по файлам data/

Хранение: data/index.json (разделы, темы, синонимы поиска и список файлов с темами рецептов)
и data/recipes/<номер>.json. Нужен только Python 3, без внешних библиотек.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
INDEX_PATH = DATA_DIR / "index.json"
RECIPES_DIR = DATA_DIR / "recipes"
LEGACY_PATH = ROOT / "recipes.json"

# Веса полей при поиске: совпадение в названии важнее остального. Те же правила, что в app.js.
WEIGHTS = {"title": 5, "topics": 3, "ingredients": 2, "steps": 1, "notes": 1, "bbq": 1}
STEM_LEN = 5


def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
        f.write("\n")


def read_json(path):
    with path.open(encoding="utf-8") as f:
        return json.load(f)


def recipe_file(rid):
    return f"recipes/{rid}.json"


def load():
    """Данные сайта. Темы рецептов лежат в индексе, а не в файлах рецептов: recipe_topics = {номер: [id тем]}."""
    if not INDEX_PATH.exists():
        return {"sections": [], "topics": [], "synonyms": [], "recipes": [], "recipe_topics": {}}
    index = read_json(INDEX_PATH)
    items = index.get("recipes", [])
    return {
        "sections": index.get("sections", []),
        "topics": index.get("topics", []),
        "synonyms": index.get("synonyms", []),
        "recipes": [read_json(DATA_DIR / item["file"]) for item in items],
        "recipe_topics": {item["id"]: item["topics"] for item in items if item.get("topics")},
    }


def save(data):
    recipe_topics = data.get("recipe_topics", {})
    items = []
    for r in data["recipes"]:
        item = {"id": r["id"], "file": recipe_file(r["id"])}
        if recipe_topics.get(r["id"]):
            item["topics"] = recipe_topics[r["id"]]
        items.append(item)
    index = {"sections": data["sections"]}
    if data.get("topics"):
        index["topics"] = data["topics"]
    if data.get("synonyms"):
        index["synonyms"] = data["synonyms"]
    index["recipes"] = items
    keep = set()
    for r in data["recipes"]:
        write_json(DATA_DIR / recipe_file(r["id"]), r)
        keep.add((DATA_DIR / recipe_file(r["id"])).resolve())
    if RECIPES_DIR.exists():
        for p in RECIPES_DIR.glob("*.json"):
            if p.resolve() not in keep:
                p.unlink()
    write_json(INDEX_PATH, index)


def cmd_migrate():
    if INDEX_PATH.exists():
        print("data/index.json уже есть: миграция не нужна, ничего не изменено.")
        return 1
    if not LEGACY_PATH.exists():
        print("recipes.json не найден.")
        return 1
    legacy = read_json(LEGACY_PATH)
    if isinstance(legacy, list):
        legacy = {"recipes": legacy}
    legacy.setdefault("sections", [])
    ids = [r["id"] for r in legacy["recipes"]]
    if len(ids) != len(set(ids)):
        print("В recipes.json повторяются номера рецептов, миграция остановлена.")
        return 1
    save(legacy)
    back = load()
    if back["recipes"] != legacy["recipes"] or back["sections"] != legacy["sections"]:
        print("ОШИБКА: данные после записи не совпали с исходными. Проверьте папку data/.")
        return 1
    print(f"Готово: рецептов {len(legacy['recipes'])}, разделов {len(legacy['sections'])}. "
          "Данные после записи сверены с recipes.json, различий нет.")
    return 0


def section_title(data, sid):
    return next((s["title"] for s in data["sections"] if s["id"] == sid), sid)


def topic_title(data, tid):
    return next((t["title"] for t in data["topics"] if t["id"] == tid), tid)


def recipe_topic_ids(data, r):
    return data.get("recipe_topics", {}).get(r["id"], [])


def fold(text):
    return text.lower().replace("ё", "е")


def find_by_name(items, name):
    """Раздел или тема по id или названию (целиком, затем по части названия)."""
    name = fold(name)
    for s in items:
        if name in (s["id"].lower(), fold(s["title"])):
            return s
    return next((s for s in items if name in fold(s["title"])), None)


def normalize(text):
    """Нижний регистр, ё→е, слова обрезаются до STEM_LEN букв."""
    return [w[:STEM_LEN] for w in re.findall(r"\w+", fold(text))]


def match(word, stem):
    """«голубого сыра» найдёт «голубым сыром»: основы сравниваются без последней буквы."""
    if len(stem) < 3 or len(word) < 3:
        return word.startswith(stem)
    n = max(3, min(len(word), len(stem)) - 1)
    return word[:n] == stem[:n]


def near(a, b):
    """Опечатка в одну букву: замена, пропуск, лишняя буква или две соседние буквы наоборот."""
    if a == b:
        return True
    if len(a) != len(b):
        if abs(len(a) - len(b)) > 1:
            return False
        short, long_ = (a, b) if len(a) < len(b) else (b, a)
        return any(long_[:k] + long_[k + 1:] == short for k in range(len(long_)))
    diff = [i for i in range(len(a)) if a[i] != b[i]]
    if len(diff) == 1:
        return True
    return len(diff) == 2 and diff[1] == diff[0] + 1 and a[diff[0]] == b[diff[1]] and a[diff[1]] == b[diff[0]]


def build_synonyms(groups):
    result = {}
    for group in groups if isinstance(groups, list) else []:
        if not isinstance(group, list):
            continue
        stems = [normalize(w)[0] for w in group if isinstance(w, str) and normalize(w)]
        for s in stems:
            result[s] = result.get(s, []) + [o for o in stems if o != s]
    return result


def same(word, stem):
    """Совпадение для синонимов: основа целиком (у коротких слов — начало слова), без обрезки на букву."""
    return word == stem or (len(stem) < STEM_LEN and word.startswith(stem))


def alternatives(stem, synonyms):
    """Синонимы слова запроса: ищутся по точной основе, чтобы «паста» не находила «пастрами»."""
    alts = []
    for key, others in synonyms.items():
        if same(key, stem) or same(stem, key):
            alts += [o for o in others if o not in alts and o != stem]
    return alts


def ing_text(x):
    """Ингредиент: строка или словарь {item, qty, qty_max, unit, note, optional} -> текст для показа и поиска."""
    if isinstance(x, str):
        return x
    if not isinstance(x, dict):
        return "" if x is None else str(x)

    def num(v):
        if isinstance(v, float) and v.is_integer():
            v = int(v)
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            return str(v).replace(".", ",")
        return v if isinstance(v, str) else ""

    q, qmax, parts = num(x.get("qty")), num(x.get("qty_max")), []
    if q and qmax:
        q += "–" + qmax
    unit = x.get("unit")
    if isinstance(unit, str) and unit:
        q += (" " if q else "") + unit
    if q:
        parts.append(q)
    note = x.get("note")
    if isinstance(note, str) and note:
        parts.append(note)
    if x.get("optional") is True:
        parts.append("по желанию")
    item = x.get("item")
    item = str(item) if isinstance(item, (str, int, float)) and not isinstance(item, bool) else ""
    return item + (((" — " if item else "") + ", ".join(parts)) if parts else "")


def bbq_text(b):
    """Текст блока bbq для поиска (как fieldText('bbq') в app.js)."""
    if not isinstance(b, dict):
        return ""
    parts = [b.get("meat"), b.get("wood"), b.get("heat"), b.get("marinade_note"), b.get("marinade_variant")]
    parts += [ing_text(x) for x in (b.get("marinade") if isinstance(b.get("marinade"), list) else [])]
    parts += b.get("tips") if isinstance(b.get("tips"), list) else []
    for f in b.get("summary") if isinstance(b.get("summary"), list) else []:
        parts += [f.get("label"), f.get("value"), f.get("note")]
    for s in b.get("stages") if isinstance(b.get("stages"), list) else []:
        parts += [s.get("title"), s.get("note")]
    return " ".join(str(p) for p in parts if p)


def field_text(data, recipe, field):
    if field == "topics":
        return " ".join(topic_title(data, t) for t in recipe_topic_ids(data, recipe))
    if field == "bbq":
        return bbq_text(recipe.get("bbq"))
    value = recipe.get(field, "")
    if isinstance(value, list):
        if field == "ingredients":
            return " ".join(ing_text(v) for v in value)
        return " ".join(str(v) for v in value)
    return str(value or "")


def score(data, recipe, query_stems, synonyms):
    words = {f: normalize(field_text(data, recipe, f)) for f in WEIGHTS}
    total = 0
    for stem in query_stems:
        alts = alternatives(stem, synonyms)
        found = 0
        for field, weight in WEIGHTS.items():
            found += weight * sum(1 for w in words[field] if match(w, stem) or any(same(w, a) for a in alts))
        if found == 0 and len(stem) == STEM_LEN:
            for field, weight in WEIGHTS.items():
                found += weight * sum(1 for w in words[field] if len(w) == STEM_LEN and near(w, stem))
        if found == 0:
            return 0  # каждое слово запроса должно встретиться
        total += found
    return total


def print_short(r, data=None):
    meta = []
    if r.get("servings"):
        meta.append(f"{r['servings']} порц.")
    if r.get("time_minutes"):
        meta.append(f"{r['time_minutes']} мин")
    topics = ", ".join(topic_title(data, t) for t in recipe_topic_ids(data, r)) if data else ""
    line = f"[{r['id']}] {r['title']}"
    if meta:
        line += " — " + ", ".join(meta)
    if topics:
        line += f"  #{topics}"
    print(line)


def print_full(r, data=None):
    if data and r.get("sections"):
        print("\n" + " · ".join(section_title(data, sid) for sid in r["sections"]))
    print(f"\n{r['title']}")
    print("=" * len(r["title"]))
    if r.get("servings") or r.get("time_minutes"):
        print(f"Порции: {r.get('servings', '—')}, время: {r.get('time_minutes', '—')} мин")
    if data and recipe_topic_ids(data, r):
        print("Темы: " + ", ".join(topic_title(data, t) for t in recipe_topic_ids(data, r)))
    print("\nИнгредиенты:")
    for item in r.get("ingredients", []):
        print(f"  - {ing_text(item)}")
    print("\nПриготовление:")
    for i, step in enumerate(r.get("steps", []), 1):
        print(f"  {i}. {step}")
    if r.get("notes"):
        print(f"\nЗаметки: {r['notes']}")
    print()


def ask_lines(prompt):
    print(f"{prompt} (по одному на строку, пустая строка — конец):")
    lines = []
    while True:
        line = input("  > ").strip()
        if not line:
            break
        lines.append(line)
    return lines


def to_int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def ask_numbers(items, prompt):
    if not items:
        return []
    for i, s in enumerate(items, 1):
        print(f"  {i}. {s['title']}")
    raw = input(prompt)
    picked = []
    for part in raw.split(","):
        n = to_int(part.strip())
        if n and 1 <= n <= len(items) and items[n - 1]["id"] not in picked:
            picked.append(items[n - 1]["id"])
    return picked


def cmd_add(data):
    title = input("Название: ").strip()
    if not title:
        print("Название обязательно.")
        return
    recipe = {
        "id": max((r["id"] for r in data["recipes"]), default=0) + 1,
        "title": title,
        "sections": ask_numbers(data["sections"], "Разделы — номера через запятую: "),
        "servings": to_int(input("Порций: ").strip()),
        "time_minutes": to_int(input("Время, мин: ").strip()),
        "ingredients": ask_lines("Ингредиенты"),
        "steps": ask_lines("Шаги"),
        "notes": input("Заметки: ").strip(),
    }
    topics = ask_numbers(data["topics"], "Темы — номера через запятую (можно пусто): ")
    data["recipes"].append(recipe)
    if topics:
        data.setdefault("recipe_topics", {})[recipe["id"]] = topics
    save(data)
    print(f"Добавлен рецепт [{recipe['id']}] {title}")


def find(data, rid):
    rid = to_int(rid)
    return next((r for r in data["recipes"] if r["id"] == rid), None)


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return
    cmd, args = argv[1], argv[2:]
    if cmd == "migrate":
        sys.exit(cmd_migrate())
    data = load()

    if cmd == "add":
        cmd_add(data)
    elif cmd == "sections":
        for sec in data["sections"]:
            n = sum(1 for r in data["recipes"] if sec["id"] in r.get("sections", []))
            print(f"{sec['title']} ({n})")
    elif cmd == "topics":
        for t in data["topics"]:
            n = sum(1 for r in data["recipes"] if t["id"] in recipe_topic_ids(data, r))
            if n:
                print(f"{t['title']} ({n})")
    elif cmd == "list":
        recipes = data["recipes"]
        if args:
            name = " ".join(args)
            sec = find_by_name(data["sections"], name)
            top = None if sec else find_by_name(data["topics"], name)
            if sec:
                recipes = [r for r in recipes if sec["id"] in r.get("sections", [])]
            elif top:
                recipes = [r for r in recipes if top["id"] in recipe_topic_ids(data, r)]
            else:
                print("Такого раздела или темы нет. Разделы: " + ", ".join(s["title"] for s in data["sections"])
                      + ". Темы: " + ", ".join(t["title"] for t in data["topics"]))
                return
        if not recipes:
            print("Рецептов пока нет.")
        for r in recipes:
            print_short(r, data)
    elif cmd == "search":
        stems = normalize(" ".join(args))
        if not stems:
            print("Укажите слова для поиска.")
            return
        synonyms = build_synonyms(data["synonyms"])
        results = [(score(data, r, stems, synonyms), r) for r in data["recipes"]]
        results = sorted([x for x in results if x[0] > 0], key=lambda x: -x[0])
        if not results:
            print("Ничего не найдено.")
        for _, r in results:
            print_short(r, data)
    elif cmd == "show" and args:
        r = find(data, args[0])
        print_full(r, data) if r else print("Рецепт не найден.")
    elif cmd == "delete" and args:
        r = find(data, args[0])
        if not r:
            print("Рецепт не найден.")
            return
        if input(f"Удалить «{r['title']}»? [y/N] ").strip().lower() in ("y", "д", "да", "yes"):
            data["recipes"].remove(r)
            save(data)
            print("Удалено.")
    else:
        print(__doc__)


if __name__ == "__main__":
    main(sys.argv)
