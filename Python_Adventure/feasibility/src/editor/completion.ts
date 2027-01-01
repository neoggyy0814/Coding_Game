/** 仿照一般程式編輯器的自動完成：輸入代表字母或名稱開頭即列出候選，按 Enter 或 Tab 完成。 */
import { insertCompletionText, pickedCompletion, startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import type { EditorView } from '@codemirror/view';
import { CHEST_PROPERTIES, COMPARISONS, DIRECTIONS, ENEMY_PROPERTIES, HERO_PROPERTIES, LOCATE_PROPERTIES, PYTHON_TEMPLATES, PYTHON_WORDS, WORD_NEEDS, keyIndex, listCommands, type Command } from './commands.ts';
import { POTIONS, SKILLS, type PotionId, type SkillId } from '../engine/skills.ts';

/** 依身上的裝備決定列出哪些候選；沒列出的仍然可以自己輸入 */
let available: (needs: NonNullable<Command['needs']>) => boolean = () => true;
let skills: SkillId[] = [];
let potions: PotionId[] = [];
/** 這一關還沒教的指令 */
let hidden: string[] = [];
/** 這一關可以直接寫的敵人名字 */
let foes: { id: string; name: string }[] = [];
export function setLesson(names: string[] = [], enemies: typeof foes = []): void { [hidden, foes] = [names, enemies]; }
export function setAvailable(has: typeof available, skillIds: SkillId[], potionIds: PotionId[]): void {
  potions = potionIds;
  available = has;
  skills = skillIds;
}

interface Candidate { option: Completion; key?: number; variable?: boolean }

/** 完成後補上括號並把游標放到該填的位置；後面已有括號時只補名稱 */
function applyCommand(prefix: string, command: Command) {
  return (view: EditorView, completion: Completion, from: number, to: number) => {
    const call = view.state.sliceDoc(to, to + 1) === '(' ? '' : command.call;
    const text = prefix + command.name + call.replace('|', '');
    const cursor = call.includes('|') ? prefix.length + command.name.length + call.indexOf('|') : text.length;
    view.dispatch({
      ...insertCompletionText(view.state, text, from, to),
      selection: { anchor: from + cursor },
      annotations: pickedCompletion.of(completion),
    });
    if (foes.length && command.name === 'attackEnemy' && call) startCompletion(view); // 接著選名字
  };
}

const commands = (prefix: string): Candidate[] => listCommands(hidden, foes.length > 0).filter(({ needs }) => !needs || available(needs)).map((command) => ({
  option: { label: command.name, detail: command.detail, type: 'method', apply: applyCommand(prefix, command) },
  key: keyIndex(command.name),
}));
function applyKeyword(view: EditorView, completion: Completion, from: number, to: number): void {
  const { state } = view;
  const line = state.doc.lineAt(to);
  const rest = state.sliceDoc(to, line.to);
  const keyword = completion.label;
  let template = PYTHON_TEMPLATES[keyword] ?? keyword;
  if (template.endsWith(':')) {
    if (state.sliceDoc(line.from, from).trim() || !/^\s*:?\s*(?:#.*)?$/.test(rest)) template = keyword;
    else if (rest.trimStart().startsWith(':')) to += rest.indexOf(':') + 1;
  } else if (/^\s*\(/.test(rest)) template = keyword;
  const text = template.replace('|', '');
  const cursor = template.includes('|') ? template.indexOf('|') : text.length;
  view.dispatch({
    ...insertCompletionText(state, text, from, to),
    selection: { anchor: from + cursor },
    annotations: pickedCompletion.of(completion),
  });
}

const words = (list: [string, string][], type: string): Candidate[] =>
  list.map(([label, detail]) => ({ option: { label, detail, type, ...(type === 'keyword' && PYTHON_TEMPLATES[label] ? { apply: applyKeyword } : {}) } }));

/** 學生自己建立的變數與函式 */
function variables(code: string): Candidate[] {
  const names = new Set<string>();
  for (const m of code.matchAll(/^[ \t]*(?:for\s+(\w+)\s+in\b|def\s+(\w+)|([A-Za-z_]\w*)\s*[-+*/]?=(?!=))/gm)) names.add((m[1] ?? m[2] ?? m[3])!);
  names.delete('hero');
  return [
    { option: { label: 'hero', detail: '勇者', type: 'variable' }, variable: true },
    ...[...names].map((label) => ({ option: { label, detail: '你建立的名稱', type: 'variable' }, variable: true })),
  ];
}

/** 回傳排序（越小越前面）與符合的起點；不符合則為 null */
function match({ option, key, variable }: Candidate, typed: string): { rank: number; at: number } | null {
  const name = option.label.toLowerCase();
  const query = typed.toLowerCase();
  if (variable && name.startsWith(query)) return { rank: 0, at: 0 };
  if (name.startsWith(query)) return { rank: key === undefined ? 2 : query.length >= 2 ? 0.5 : key === 0 ? 1 : 2, at: 0 };
  if (key !== undefined && name.startsWith(query, key)) return { rank: 1, at: key };
  const at = query.length >= 2 ? name.indexOf(query) : -1;
  return at >= 0 ? { rank: 3, at } : null;
}

export function complete(context: CompletionContext): CompletionResult | null {
  // 技能名稱：引號裡列出現在會的技能
  const skill = context.matchBefore(/(?:castSkill|canCast|countDown)\(["']\w*$/);
  if (skill && skills.length > 0) {
    const from = skill.from + skill.text.search(/\w*$/);
    if (skills.some((id) => id === context.state.sliceDoc(from, context.pos))) return null;
    return { from, options: skills.map((id) => ({ label: id, detail: SKILLS[id].name, type: 'text' })) };
  }
  const potion = context.matchBefore(/usePotion\(["']\w*$/);
  if (potion && potions.length > 0) {
    const from = potion.from + potion.text.search(/\w*$/);
    if (potions.some((id) => id === context.state.sliceDoc(from, context.pos))) return null;
    return { from, options: potions.map((id) => ({ label: id, detail: POTIONS[id].name, type: 'text' })) };
  }
  // 敵人的名字：帶出成對的半形引號，選好後游標移到括號外
  const foe = foes.length > 0 && context.matchBefore(/(?:attackEnemy|shootArrow|distanceTo)\(\s*["']?\w*$/);
  if (foe) {
    const from = foe.from + foe.text.search(/["']?\w*$/);
    const written = context.state.sliceDoc(from, context.pos);
    if (foes.some(({ id }) => written.slice(1) === id && /^["']/.test(written))) return null;
    return {
      from,
      options: foes.map(({ id, name }) => ({
        label: `"${id}"`, detail: name === id ? '敵人的名字' : name, type: 'text',
        apply: (view: EditorView, completion: Completion, start: number, to: number) => {
          const rest = /^["']?\)?/.exec(view.state.sliceDoc(to, to + 2))![0];
          view.dispatch({ changes: { from: start, to: to + rest.length, insert: `"${id}")` }, selection: { anchor: start + id.length + 3 }, annotations: pickedCompletion.of(completion) });
        },
      })).filter(({ label }) => label.slice(1).toLowerCase().startsWith(written.replace(/^["']/, '').toLowerCase())),
      filter: false,
    };
  }
  // 文字與註解裡不出現候選
  for (let node = syntaxTree(context.state).resolveInner(context.pos, -1); ; node = node.parent!) {
    if (/String|Comment/.test(node.name)) return null;
    if (!node.parent) break;
  }
  // 條件寫到一半、剛按下空白時，列出比較的符號
  if (available('compare') && context.matchBefore(/\b(?:if|elif|while|and|or|not)\s+[\w.]+(?:\([\w.]*\))? $/)) {
    return { from: context.pos, options: words(COMPARISONS, 'text').map((c) => c.option), filter: false };
  }
  const word = context.matchBefore(/(?:[A-Za-z_]\w*\s*\.\s*)?(?:[A-Za-z_]\w*)?$/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  if (/[\w.]/.test(context.state.sliceDoc(word.from - 1, word.from))) return null; // 例如 3.x、a.b.c

  const code = context.state.doc.toString();
  const [, owner, typed] = /^(?:(\w+)\s*\.\s*)?(\w*)$/.exec(word.text)!;
  let candidates: Candidate[];
  // lookAt( 之後優先列出方向；key 為 1 表示略過開頭的引號
  const directions = /lookAt\(\s*$/.test(context.state.sliceDoc(Math.max(0, word.from - 20), word.from))
    ? words(DIRECTIONS, 'text').map((c) => ({ ...c, key: 1 })) : [];
  if (owner === undefined) candidates = [...directions, ...variables(code), ...commands('hero.'), ...words(PYTHON_WORDS.filter(([word]) => !WORD_NEEDS[word] || available(WORD_NEEDS[word])), 'keyword')];
  else if (owner === 'hero') candidates = [...commands(''), ...words(HERO_PROPERTIES, 'property')];
  else if (new RegExp(`\\b${owner}\\s*=\\s*hero\\s*\\.\\s*findNearest\\b`).test(code)) candidates = words(ENEMY_PROPERTIES.filter(([name]) => !LOCATE_PROPERTIES.includes(name) || available('locate')), 'property');
  else if (new RegExp(`\\b${owner}\\s*=\\s*hero\\s*\\.\\s*findItem\\b`).test(code) && available('locate')) candidates = words(CHEST_PROPERTIES, 'property');
  else return null;

  // 已經完整打完就不再跳出，避免 Enter 無法換行
  const called = context.state.sliceDoc(context.pos, context.pos + 1) === '(';
  if (candidates.some((c) => c.option.label === typed && (c.key === undefined || called))) return null;

  const found = candidates.flatMap((c, order) => {
    const m = match(c, typed!);
    return m ? [{ ...c, ...m, order }] : [];
  }).sort((a, b) => a.rank - b.rank || a.order - b.order);
  if (found.length === 0) return null;
  const highlights = new Map(found.map((f) => [f.option, [f.at, f.at + typed!.length]]));
  return {
    from: word.to - typed!.length,
    options: found.map((f) => f.option),
    filter: false,
    getMatch: (option) => (typed ? highlights.get(option)! : []),
  };
}

/** 候選清單前方的代表字母標示 */
export const keyBadge = {
  position: 20,
  render(option: Completion): Node {
    const badge = document.createElement('span');
    badge.className = 'command-key';
    if (option.type === 'method') badge.textContent = option.label[keyIndex(option.label)]!.toUpperCase();
    return badge;
  },
};
