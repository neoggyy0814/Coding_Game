/**
 * 縮排色塊：行首每 4 個空白畫成一個淺藍色塊，Tab 多一塊、Shift+Tab 少一塊。
 * 平常不顯示；滑鼠移到任一塊上，或插入點在行首空白裡、緊貼第一個字前時，整份程式一起出現。不滿一塊的錯誤色一直顯示。
 * 只改顯示與按鍵，程式裡仍是一般空白。Backspace 一次刪一塊是 CodeMirror 原有的行為。
 */
import { acceptCompletion, completionStatus } from '@codemirror/autocomplete';
import { EditorSelection, Prec, RangeSetBuilder, type ChangeSpec, type EditorState, type Line } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type Command, type DecorationSet, type KeyBinding, type ViewUpdate } from '@codemirror/view';

export const INDENT = 4;

const leading = (text: string): string => /^[ \t]*/.exec(text)![0];
/** 行首空白有多寬；定位字元（\t）跳到下一塊的開頭 */
export const widthOf = (space: string): number => [...space].reduce((n, c) => (c === '\t' ? (Math.floor(n / INDENT) + 1) * INDENT : n + 1), 0);
/** 多一塊或少一塊後的寬度；不滿一塊的先對齊 */
export const stepIndent = (width: number, by: 1 | -1): number => Math.max(0, (by > 0 ? Math.floor(width / INDENT) + 1 : Math.ceil(width / INDENT) - 1) * INDENT);

/** 行首空白分成一塊一塊；最後一塊可能不滿 */
function pieces(space: string): string[] {
  const list: string[] = [];
  for (let i = 0; i < space.length; i += list.at(-1)!.length) list.push(/^ {1,4}/.exec(space.slice(i))?.[0] ?? '\t');
  return list;
}
const nameOf = (piece: string): string => (piece.length < INDENT ? 'indent-part' : 'indent-block');
/** 滑鼠指著縮排 */
const onBlock = ({ target }: MouseEvent): boolean => target instanceof Element && target.closest('.indent-block, .indent-part') !== null;

/** 相鄰的色塊要有不同的屬性，才不會被合併成一塊 */
const block = (level: number, piece: string) => Decoration.mark({ class: nameOf(piece), attributes: { 'data-level': String(level) } });

function blocksIn(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  let done = -1;
  for (const { from, to } of view.visibleRanges) {
    for (let at = from; at <= to;) {
      const line = view.state.doc.lineAt(at);
      at = line.to + 1;
      if (line.from <= done) continue;
      done = line.from;
      let from = line.from;
      for (const [i, piece] of pieces(leading(line.text)).entries()) builder.add(from, from += piece.length, block(i + 1, piece));
    }
  }
  return builder.finish();
}

/** 插入點在行首空白裡，或緊貼縮排後的第一個字前 */
function beside({ doc, selection: { main } }: EditorState): boolean {
  const line = doc.lineAt(main.head);
  const { length } = leading(line.text);
  return length > 0 && main.head - line.from <= length;
}

const blocks = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  pointed = false;
  constructor(view: EditorView) { this.decorations = blocksIn(view); }
  update(update: ViewUpdate): void { if (update.docChanged || update.viewportChanged) this.decorations = blocksIn(update.view); }
  point(view: EditorView, pointed: boolean): void {
    if (pointed === this.pointed) return;
    this.pointed = pointed;
    view.dispatch({}); // 重算外框的 class
  }
}, {
  decorations: (plugin) => plugin.decorations,
  eventHandlers: {
    mousemove(event, view) { this.point(view, onBlock(event)); },
    mouseleave(_, view) { this.point(view, false); },
  },
});

export const indentBlocks = [
  blocks,
  Prec.low(EditorView.editorAttributes.of((view): Record<string, string> => (view.plugin(blocks)?.pointed || (view.hasFocus && beside(view.state)) ? { class: 'show-indent' } : {}))),
];

/** 唯讀的程式也畫色塊；沒有插入點，只看滑鼠。文字內容不變 */
export function showProgram(box: HTMLElement, code: string): void {
  box.replaceChildren(...code.split('\n').flatMap((text, i) => {
    const space = leading(text);
    return [i ? '\n' : '', ...pieces(space).map((piece) => {
      const span = document.createElement('span');
      span.className = nameOf(piece);
      span.textContent = piece;
      return span;
    }), text.slice(space.length)];
  }));
  box.classList.remove('show-indent');
  box.onmousemove = (event) => box.classList.toggle('show-indent', onBlock(event));
  box.onmouseleave = () => box.classList.remove('show-indent');
}

/** 選到的每一行；只選到下一行開頭時，那一行不算 */
function selectedLines({ doc, selection }: EditorState): Line[] {
  const lines = new Map<number, Line>();
  for (const { from, to, empty } of selection.ranges) {
    for (let n = doc.lineAt(from).number; n <= doc.lines; n++) {
      const line = doc.line(n);
      if (line.from > to || (!empty && n > doc.lineAt(from).number && line.from === to)) break;
      lines.set(n, line);
    }
  }
  return [...lines.values()];
}

const shift = (by: 1 | -1): Command => (view) => {
  const { state } = view;
  const lines = selectedLines(state);
  const changes = state.changes(lines.flatMap((line): ChangeSpec[] => {
    const space = leading(line.text);
    if (lines.length > 1 && space.length === line.length && by > 0) return []; // 選取多行時，空行不加
    const next = stepIndent(widthOf(space), by);
    if (space.includes('\t')) return [{ from: line.from, to: line.from + space.length, insert: ' '.repeat(next) }];
    return next > space.length ? [{ from: line.from, insert: ' '.repeat(next - space.length) }] : next < space.length ? [{ from: line.from, to: line.from + space.length - next }] : [];
  }));
  if (!changes.empty) view.dispatch({
    changes, scrollIntoView: true, userEvent: by > 0 ? 'input.indent' : 'delete.dedent',
    selection: EditorSelection.create(state.selection.ranges.map((r) => EditorSelection.range(changes.mapPos(r.anchor, 1), changes.mapPos(r.head, 1))), state.selection.mainIndex),
  });
  return true;
};

/** 已經打了字，而且指令選單開著時選指令；其他時候多一塊 */
const tab: Command = (view) => {
  const { main } = view.state.selection;
  const line = view.state.doc.lineAt(main.head);
  if (main.empty && main.head - line.from > leading(line.text).length && completionStatus(view.state) === 'active') {
    acceptCompletion(view); // 選單剛打開的一瞬間還不能選，也不要變成縮排
    return true;
  }
  return shift(1)(view);
};

/** 游標在行首空白裡時，往後刪到這一塊的結尾 */
const deleteBlock: Command = (view) => {
  const { main, ranges } = view.state.selection;
  const line = view.state.doc.lineAt(main.head);
  const [column, space] = [main.head - line.from, leading(line.text)];
  if (!main.empty || ranges.length > 1 || column >= space.length || space.includes('\t')) return false;
  view.dispatch({ changes: { from: main.head, to: line.from + Math.min(space.length, stepIndent(column, 1)) }, userEvent: 'delete.forward' });
  return true;
};

export const indentKeys: KeyBinding[] = [
  { key: 'Tab', run: tab, shift: shift(-1) },
  { key: 'Delete', run: deleteBlock },
];

/** 多行的範本放進某一行時，後面每一行都跟著那一行的層數 */
export const indentLike = (text: string, line: string): string => text.replaceAll('\n', `\n${leading(line)}`);
