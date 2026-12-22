import { autocompletion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { indentWithTab } from '@codemirror/commands';
import { python } from '@codemirror/lang-python';
import { indentUnit } from '@codemirror/language';
import { lintGutter, setDiagnostics } from '@codemirror/lint';
import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, keymap, type DecorationSet } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import type { RunError } from '../runtime/protocol.ts';

const HERO_COMMANDS = [
  ['right', '往右走，可填格數'], ['left', '往左走，可填格數'], ['up', '往上走，可填格數'], ['down', '往下走，可填格數'],
  ['say', '說出一段文字'], ['attack', '攻擊指定的敵人'], ['find_enemy', '找最近的敵人，沒有則得到 None'],
  ['distance_to', '與目標的距離'],
] as const;

function completeHero(context: CompletionContext): CompletionResult | null {
  const word = context.matchBefore(/\bhero\.\w*/);
  if (!word) return null;
  return {
    from: word.from + 'hero.'.length,
    options: [
      ...HERO_COMMANDS.map(([label, detail]) => ({ label, detail, type: 'method', apply: `${label}()` })),
      ...['x', 'y', 'health'].map((label) => ({ label, detail: '目前的數值', type: 'property' })),
    ],
  };
}

const setLine = StateEffect.define<number>();
const runningLine = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (!effect.is(setLine)) continue;
      const n = effect.value;
      return n >= 1 && n <= tr.state.doc.lines
        ? Decoration.set([Decoration.line({ class: 'running-line' }).range(tr.state.doc.line(n).from)])
        : Decoration.none;
    }
    return tr.docChanged ? Decoration.none : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export class CodeEditor {
  readonly view: EditorView;
  private line = 0;

  constructor(parent: HTMLElement, code: string) {
    this.view = new EditorView({
      parent,
      doc: code,
      extensions: [
        basicSetup, python(), indentUnit.of('    '), keymap.of([indentWithTab]), lintGutter(), runningLine,
        autocompletion({ override: [completeHero] }),
        EditorView.contentAttributes.of({ 'aria-label': 'Python 程式碼' }),
      ],
    });
  }

  get code(): string { return this.view.state.doc.toString(); }
  set code(text: string) {
    this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: text } });
  }

  highlight(line: number): void {
    if (line === this.line) return;
    this.line = line;
    this.view.dispatch({ effects: setLine.of(line) });
  }

  showError(error: RunError | null): void {
    const { doc } = this.view.state;
    if (!error || error.line < 1) {
      this.view.dispatch(setDiagnostics(this.view.state, []));
      return;
    }
    const line = doc.line(Math.min(error.line, doc.lines));
    this.view.dispatch(setDiagnostics(this.view.state, [
      { from: line.from, to: line.to, severity: 'error', message: error.message },
    ]));
  }
}
