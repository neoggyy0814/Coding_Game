"""在瀏覽器的 Python（Pyodide）中執行學生程式。

此檔與學生程式同在一個直譯器，只負責教學介面、逐行追蹤與友善錯誤；
安全邊界由瀏覽器的隔離框架負責，不依賴此檔的任何限制。
"""
import ast
import difflib
import json
import random
import sys
import traceback

FILENAME = "<學生程式>"
STEP_BUDGET = 200_000  # 兩次「會花時間的動作」之間最多執行的行數
TRACE_LIMIT = 20_000   # 供畫面標示執行行的最大筆數

_mon = sys.monitoring
_TOOL = 4
_EVENTS = _mon.events.LINE | _mon.events.JUMP


class RunEnded(BaseException):
    """世界已結束（過關、失敗、時間到）。"""


class StepLimit(BaseException):
    """長時間沒有任何動作，判定為停不下來的迴圈。"""


class GameError(Exception):
    """角色指令用法錯誤；訊息為繁體中文。"""


class _State:
    line = 0
    budget = STEP_BUDGET
    trace = []
    tick = 0
    call_js = None
    spell = None  # 魔法書裡的魔法：(函式名稱, 第一行, 內容幾行)


def _spend():
    _State.budget -= 1
    if _State.budget < 0:
        raise StepLimit()


def _on_line(code, line):
    _State.line = line
    if len(_State.trace) < TRACE_LIMIT:
        _State.trace.append((_State.tick, line))
    _spend()


def _on_jump(code, offset, destination):
    # 單行迴圈（例如 while True: pass）不會換行，只能由跳躍事件計數。
    _spend()


def _call(name, *args):
    reply = json.loads(_State.call_js(name, json.dumps(args), _State.line))
    if reply["tick"] != _State.tick:
        _State.tick = reply["tick"]
        _State.budget = STEP_BUDGET
    if reply.get("ended"):
        raise RunEnded()
    if reply.get("error"):
        raise GameError(reply["error"])
    return reply.get("value")


class _Status:
    """數值由遊戲計算，學生只能讀取。"""

    __slots__ = ()

    def __setattr__(self, name, value):
        if isinstance(getattr(type(self), name, None), property):
            raise GameError(f"「{name}」是遊戲算出來的數值，只能查看，不能自己改。要比較是不是相等，請用兩個等號「==」。")
        super().__setattr__(name, value)


class Enemy(_Status):
    """敵人。屬性每次讀取都是當下的最新狀態。"""

    __slots__ = ("_id",)

    def __init__(self, entity_id):
        self._id = entity_id

    def _get(self, key):
        return _call("entity", self._id)[key]

    x = property(lambda self: self._get("x"))
    y = property(lambda self: self._get("y"))
    health = property(lambda self: self._get("health"))
    attack = property(lambda self: self._get("attack"))
    defense = property(lambda self: self._get("defense"))
    name = property(lambda self: self._get("name"))
    preparing = property(lambda self: self._get("action") in ("prepare", "charge"))

    def __repr__(self):
        return f"<敵人 {self.name}>"


class Trap:
    """找到的陷阱。"""

    __slots__ = ("x", "y")

    def __init__(self, x, y):
        self.x, self.y = x, y

    def __repr__(self):
        return f"<陷阱 ({self.x}, {self.y})>"


class Chest:
    """看到的寶箱。"""

    __slots__ = ("_id", "x", "y")

    def __init__(self, chest_id, x, y):
        self._id, self.x, self.y = chest_id, x, y

    def __repr__(self):
        return f"<寶箱 ({self.x}, {self.y})>"


def _is_whole(value):
    return isinstance(value, int) and not isinstance(value, bool)


def _spell_here():
    """技能是不是直接寫在魔法書的那一招裡；是的話傳回名稱與行數，由遊戲計算魔力。"""
    if _State.spell is None:
        return []
    frame = sys._getframe(1)
    while frame is not None and frame.f_code.co_filename != FILENAME:
        frame = frame.f_back
    name, first, lines = _State.spell
    if frame is None or (frame.f_code.co_name, frame.f_code.co_firstlineno) != (name, first):
        return []
    return [{"name": name, "lines": lines}]


_MISSING = object()  # 括號裡什麼都沒放
_DIRECTIONS = ("right", "left", "up", "down")


class Hero(_Status):
    """勇者。指令名稱為測試用，尚未定案。"""

    def _move(self, direction, steps):
        if not isinstance(steps, int) or isinstance(steps, bool) or steps < 0:
            raise GameError(f"hero.move{direction.capitalize()}() 的格數要是 0 以上的整數，你給的是 {steps!r}。")
        for _ in range(steps):
            _call("move", direction)

    def moveRight(self, steps=1): self._move("right", steps)
    def moveLeft(self, steps=1): self._move("left", steps)
    def moveUp(self, steps=1): self._move("up", steps)
    def moveDown(self, steps=1): self._move("down", steps)

    def lookAt(self, target):
        if isinstance(target, Enemy):
            _call("lookAt", target._id)
        elif isinstance(target, str):
            _call("lookAt", target)
        else:
            raise GameError('hero.lookAt() 的括號裡要放方向 "right"、"left"、"up"、"down"，或是一個敵人。')

    def jumpForward(self):
        _call("jumpForward")

    def jumpPosition(self, x, y):
        if not (_is_whole(x) and _is_whole(y)):
            raise GameError("hero.jumpPosition() 的括號裡要放兩個整數座標，例如 hero.jumpPosition(4, 2)。")
        _call("jumpPosition", x, y)

    def jumpHere(self):
        _call("jumpHere")

    def shieldBlock(self):
        return _call("shieldBlock")

    def waitMoment(self, turns=1):
        if not isinstance(turns, (int, float)) or isinstance(turns, bool) or not 0 < turns < float("inf"):
            raise GameError(f"hero.waitMoment() 的回合數要是大於 0 的數字，例如 1 或 0.5，你給的是 {turns!r}。")
        if turns * 2 != int(turns * 2):
            raise GameError(f"hero.waitMoment() 以半回合為單位，請填 0.5 的倍數，例如 0.5、1、1.5，你給的是 {turns!r}。")
        _call("wait", turns)

    def sayWords(self, text):
        _call("say", str(text))

    def attackEnemy(self, enemy=_MISSING):
        if isinstance(enemy, str):
            return _call("attack", enemy)
        if enemy is None:
            raise GameError("沒有敵人可以攻擊。用 hero.findNearest() 找的時候還看不到敵人，enemy 是 None。先走到看得到的地方，或用 if enemy: 確認有敵人再打。")
        if not isinstance(enemy, Enemy):
            names = _call("enemyNames")
            if names:
                raise GameError(f'hero.attackEnemy() 的括號裡要放敵人的名字，記得加引號，例如 hero.attackEnemy("{names[0]}")。')
            raise GameError("hero.attackEnemy() 的括號裡要放一個敵人，例如 hero.attackEnemy(enemy)。")
        return _call("attack", enemy._id)

    def shootArrow(self, enemy):
        if isinstance(enemy, str):
            return _call("shootArrow", enemy)
        if not isinstance(enemy, Enemy):
            raise GameError("hero.shootArrow() 的括號裡要放一個敵人，例如 hero.shootArrow(enemy)。" + ("現在還看不到敵人。" if enemy is None else ""))
        return _call("shootArrow", enemy._id)

    def castSkill(self, skill, *target):
        name = self._skill("castSkill", skill)
        if not target or (len(target) == 1 and isinstance(target[0], Hero)):
            return _call("castSkill", name, None, *_spell_here())
        if len(target) == 1 and isinstance(target[0], str):
            return _call("castSkill", name, target[0], *_spell_here())
        if len(target) == 1 and isinstance(target[0], (Enemy, Chest)):
            return _call("castSkill", name, target[0]._id, *_spell_here())
        if len(target) == 2 and all(_is_whole(n) for n in target):
            return _call("castSkill", name, list(target), *_spell_here())
        if target == (None,):
            raise GameError("沒有目標可以施放。用 hero.findNearest() 或 hero.findItem() 找的時候，還沒看到東西。")
        raise GameError(f'技能名稱後面要放一個敵人，或兩個整數座標，例如 hero.castSkill("{name}", enemy)。')

    def canCast(self, skill):
        return _call("canCast", self._skill("canCast", skill), *_spell_here())

    def countDown(self, skill):
        return _call("countDown", self._skill("countDown", skill))

    def _skill(self, command, skill):
        if not isinstance(skill, str):
            raise GameError(f'hero.{command}() 的括號裡要先放技能名稱，記得加引號，例如 hero.{command}("freeze")。')
        return skill

    def findNearest(self):
        found = _call("findEnemy")
        return Enemy(found["id"]) if found else None

    def search(self):
        return [Trap(x, y) for x, y in _call("findTraps")]

    def findItem(self):
        found = _call("findItem")
        return Chest(found["id"], found["x"], found["y"]) if found else None

    def openChest(self, chest):
        if chest is None:
            raise GameError("沒有寶箱可以打開。用 hero.findItem() 找的時候還看不到寶箱，請走到看得到的地方再找一次。")
        if not isinstance(chest, Chest):
            raise GameError("hero.openChest() 的括號裡要放一個寶箱，例如 hero.openChest(chest)。")
        return _call("openChest", chest._id)

    def usePotion(self, potion, target=None):
        if not isinstance(potion, str):
            raise GameError('hero.usePotion() 的括號裡要先放藥水名稱，記得加引號，例如 hero.usePotion("health")。')
        if target is not None and not isinstance(target, Hero):
            raise GameError("藥水現在只能給自己喝，括號裡只要放藥水名稱。")
        return _call("usePotion", potion)

    def useItem(self, item):
        if not isinstance(item, str):
            raise GameError('hero.useItem() 的括號裡要放道具名稱，記得加引號，例如 hero.useItem("smoke")。')
        return _call("useItem", item)

    def countKeys(self):
        return _call("keys")

    def distanceTo(self, target):
        if isinstance(target, str):
            foe = _call("entity", target)
            if not foe:
                raise GameError("找不到這個敵人。")
            return _call("distance", foe["x"], foe["y"])
        if target is None:
            raise GameError("沒有目標可以量距離。要先找到敵人、寶箱或陷阱。")
        return _call("distance", target.x, target.y)

    x = property(lambda self: _call("entity", "hero")["x"])
    y = property(lambda self: _call("entity", "hero")["y"])
    health = property(lambda self: _call("entity", "hero")["health"])
    mana = property(lambda self: _call("entity", "hero")["mana"])
    attack = property(lambda self: _call("entity", "hero")["attack"])
    defense = property(lambda self: _call("entity", "hero")["defense"])


class _Output:
    def __init__(self):
        self._buffer = ""

    def write(self, text):
        self._buffer += text
        while "\n" in self._buffer:
            line, self._buffer = self._buffer.split("\n", 1)
            _call("print", line)
        return len(text)

    def flush(self):
        if self._buffer:
            _call("print", self._buffer)
            self._buffer = ""


# ── 錯誤訊息中文化 ──

_FULLWIDTH = {"（": "(", "）": ")", "：": ":", "，": ",", "“": '"', "”": '"',
              "‘": "'", "’": "'", "＝": "=", "＋": "+", "－": "-", "　": "空白鍵"}

_SYNTAX_HINTS = (
    ("expected ':'", "這一行的結尾少了冒號「:」。"),
    ("was never closed", "有一個括號只有開頭，沒有關起來。"),
    ("unterminated string literal", "文字的引號沒有成對，請檢查開頭和結尾的引號。"),
    ("unmatched", "多了一個沒有配對的括號。"),
    ("Maybe you meant '==' or ':='", "比較是否相等要用兩個等號「==」。"),
    ("cannot assign to", "等號左邊必須是變數名稱。"),
)


def _syntax_message(error):
    message = error.msg or ""
    if isinstance(error, TabError):
        return "縮排混用了 Tab 和空白，請統一使用空白。"
    if isinstance(error, IndentationError):
        if "expected an indented block" in message:
            return "這一行應該要往右縮排（4 個空白），因為它屬於上面那個有冒號的區塊。"
        if "unindent does not match" in message:
            return "這一行的縮排和上面對不齊。"
        return "這一行多了不需要的縮排。"
    for wide, narrow in _FULLWIDTH.items():
        if f"'{wide}'" in message or f"U+{ord(wide):04X}" in message:
            return f"用到了全形符號「{wide}」，請切換成英文輸入法，改用半形「{narrow}」。"
    for key, text in _SYNTAX_HINTS:
        if key in message:
            return text
    return "Python 看不懂這一行的寫法，請檢查拼字、括號和標點。"


# 改過名字的指令：寫舊名稱時提示新名稱
_RENAMED = {"searchground": "search", "cooldownof": "countDown"}


def _suggest(name, options):
    renamed = _RENAMED.get(name.lower())
    if renamed in options:
        return f"這個指令改名了，請改成「{renamed}」。"
    for option in options:
        if option.lower() == name.lower():
            return f"大小寫要完全相同，請改成「{option}」。"
    match = difflib.get_close_matches(name, list(options), 1)
    return f"你是不是要寫「{match[0]}」？" if match else ""


def _runtime_message(error, namespace):
    if isinstance(error, GameError):
        return str(error)
    if isinstance(error, NameError):
        for known in _call("enemyNames"):
            if known.lower() == (error.name or "").lower():
                return f'名字要放在引號裡，請寫 "{known}"。'
        names = [n for n in namespace if not n.startswith("_")] + ["print", "range", "len", "True", "False", "None"]
        return f"找不到「{error.name}」這個名稱。" + (_suggest(error.name or "", names) or "請檢查拼字，或先建立這個變數。")
    if isinstance(error, AttributeError):
        if error.obj is None:
            return f"這裡的值是 None（沒有東西），所以不能使用「.{error.name}」。使用前先用 if 檢查有沒有找到。"
        options = [n for n in dir(error.obj) if not n.startswith("_")]
        return f"沒有「{error.name}」這個指令。" + _suggest(error.name or "", options)
    if isinstance(error, ZeroDivisionError):
        return "不能除以 0。"
    if isinstance(error, RecursionError):
        return "函式一直呼叫自己，停不下來。"
    if isinstance(error, IndexError):
        return "清單裡沒有這個位置的資料，編號超出範圍了。"
    if isinstance(error, KeyError):
        return f"字典裡沒有 {error} 這個鍵。"
    if isinstance(error, (ImportError,)):
        return "這個模組不能在遊戲裡使用。"
    if isinstance(error, TypeError):
        if "object is not callable" in str(error):
            return "這是數值，不是指令，後面不要加括號。要攻擊敵人請寫 hero.attackEnemy(enemy)。" if "'int'" in str(error) else "這不是指令，後面不要加括號。"
        return "資料的類型或參數數量不對，請檢查括號裡放的東西。"
    if isinstance(error, ValueError):
        return "資料的內容不適合這個用法。"
    return "執行到這一行時發生錯誤。"


def _describe(error, namespace):
    raw = "".join(traceback.format_exception_only(error)).strip()
    if isinstance(error, SyntaxError) and error.filename == FILENAME:
        return {"type": type(error).__name__, "line": error.lineno or 1, "column": error.offset or 1,
                "message": _syntax_message(error), "raw": raw}
    line = 0
    for frame, lineno in traceback.walk_tb(error.__traceback__):
        if frame.f_code.co_filename == FILENAME:
            line = lineno
    return {"type": type(error).__name__, "line": line, "column": 1,
            "message": _runtime_message(error, namespace), "raw": raw}


def count_lines(source):
    """程式行數：以敘述計算，分號隔開的分開算，寫成多行的一個敘述只算 1；看不懂的程式傳回 None。

    空行與註解不算；def、while、for、if、elif、else 等開頭各算 1，裡面的內容也逐一計算。
    """
    try:
        return _count(list(ast.walk(ast.parse(source))))
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        return None


def _count(nodes):
    total = 0
    for node in nodes:
        # elif 在語法樹裡就是一個 if，已經算過；except 與 case 不是敘述，另外算
        total += isinstance(node, (ast.stmt, ast.ExceptHandler, ast.match_case))
        rest = getattr(node, "orelse", None)
        if isinstance(node, ast.stmt) and rest:
            is_elif = isinstance(node, ast.If) and isinstance(rest[0], ast.If) and rest[0].col_offset == node.col_offset
            total += not is_elif
        total += bool(getattr(node, "finalbody", None))
    return total


def _find_spell(source):
    """魔法書：程式中第一個 def 就是書裡的魔法；行數不含 def 那一行。沒有就是 None。"""
    try:
        found = [n for n in ast.walk(ast.parse(source)) if isinstance(n, ast.FunctionDef)]
        if not found:
            return None
        spell = min(found, key=lambda n: (n.lineno, n.col_offset))
        first = min([spell.lineno, *(d.lineno for d in spell.decorator_list)])
        return spell.name, first, _count([n for part in spell.body for n in ast.walk(part)])
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        return None


def _watch(code):
    _mon.set_local_events(_TOOL, code, _EVENTS)
    for const in code.co_consts:
        if hasattr(const, "co_code"):
            _watch(const)


def run(source, call_js, seed):
    _State.line, _State.tick, _State.budget = 0, 0, STEP_BUDGET
    _State.trace, _State.call_js = [], call_js
    _State.spell = _find_spell(source)
    random.seed(seed)  # 相同程式每次執行結果一致
    hero = Hero()
    namespace = {"__name__": "__main__", "hero": hero}
    result = {"status": "finished", "error": None, "lines": count_lines(source)}
    stdout, output = sys.stdout, _Output()
    try:
        code = compile(source, FILENAME, "exec")
        _watch(code)
        sys.stdout = output
        exec(code, namespace)
        output.flush()
    except RunEnded:
        result["status"] = "ended"
    except StepLimit:
        result["status"] = "stepLimit"
        result["error"] = {"type": "StepLimit", "line": _State.line, "column": 1, "raw": "",
                           "message": "迴圈一直重複，卻沒有讓勇者做任何動作。請檢查迴圈的條件，或在迴圈裡加入動作。"}
    except BaseException as error:  # 含學生程式呼叫 exit()
        result["status"] = "error"
        result["error"] = _describe(error, namespace)
    finally:
        sys.stdout = stdout
    result["trace"] = _State.trace
    return json.dumps(result, ensure_ascii=False)


if _mon.get_tool(_TOOL) is None:
    _mon.use_tool_id(_TOOL, "python-adventure")
_mon.register_callback(_TOOL, _mon.events.LINE, _on_line)
_mon.register_callback(_TOOL, _mon.events.JUMP, _on_jump)
