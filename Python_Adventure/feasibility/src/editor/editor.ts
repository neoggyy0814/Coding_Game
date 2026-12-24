import { acceptCompletion, autocompletion } from '@codemirror/autocomplete';
import { indentWithTab, isolateHistory } from '@codemirror/commands';
import { python } from '@codemirror/lang-python';
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { lintGutter, setDiagnostics } from '@codemirror/lint';
import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, keymap, type DecorationSet } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { basicSetup } from 'codemirror';
import { complete, keyBadge } from './completion.ts';
import type { RunError } from '../runtime/protocol.ts';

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

/** 羊皮紙底色上的程式碼配色 */
const colors = HighlightStyle.define([
  { tag: tags.function(tags.propertyName), color: '#1f4c94', fontWeight: '700' },
  { tag: tags.propertyName, color: '#1f4c94' },
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword], color: '#8a1826', fontWeight: '700' },
  { tag: [tags.string, tags.special(tags.string)], color: '#175c37' },
  { tag: [tags.number, tags.bool, tags.null], color: '#7a3b06' },
  { tag: tags.comment, color: '#60502f' },
]);

export class CodeEditor {
  readonly view: EditorView;
  private line = 0;

  constructor(parent: HTMLElement, code: string, onChange: () => void) {
    this.view = new EditorView({
      parent,
      doc: code,
      extensions: [
        basicSetup, syntaxHighlighting(colors), python(), indentUnit.of('    '), keymap.of([{ key: 'Tab', run: acceptCompletion }, indentWithTab]), lintGutter(), runningLine,
        autocompletion({ override: [complete], icons: false, addToOptions: [keyBadge] }),
        EditorView.updateListener.of((update) => { if (update.docChanged) onChange(); }),
        EditorView.contentAttributes.of({ 'aria-label': 'Python 程式碼' }),
      ],
    });
  }

  get code(): string { return this.view.state.doc.toString(); }
  set code(text: string) {
    if (text === this.code) return;
    // 自成一步，按一次 Ctrl+Z 就能復原
    this.view.dispatch({ annotations: isolateHistory.of('full'), changes: { from: 0, to: this.view.state.doc.length, insert: text } });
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
