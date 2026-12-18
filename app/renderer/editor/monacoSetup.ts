// Monaco is bundled with the app (no CDN), with only the editor core and
// Verilog highlighting, so it works offline.
import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
import 'monaco-editor/esm/vs/basic-languages/systemverilog/systemverilog.contribution';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import { tokens } from '../theme';

export function setupMonaco() {
  (self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
    getWorker: () => new EditorWorker(),
  };
  loader.config({ monaco });
  monaco.editor.defineTheme('nanologic', {
    base: 'vs',
    inherit: true,
    // Close to Xcode's default light theme.
    rules: [
      { token: 'comment', foreground: '5d6c79', fontStyle: 'italic' },
      { token: 'keyword', foreground: '9b2393', fontStyle: 'bold' },
      { token: 'type', foreground: '0b4f79' },
      { token: 'number', foreground: '1c00cf' },
      { token: 'string', foreground: 'c41a16' },
    ],
    colors: {
      'editor.background': tokens.color.bg,
      'editor.foreground': tokens.color.text,
      'editor.lineHighlightBackground': '#eef5ff',
      'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': '#b4d8fd',
      'editor.inactiveSelectionBackground': '#dcdce0',
      'editorCursor.foreground': tokens.color.accent,
      'editorLineNumber.foreground': '#a6a6ab',
      'editorLineNumber.activeForeground': tokens.color.text,
      'editorIndentGuide.background1': '#ececf0',
      'editorWhitespace.foreground': '#d2d2d7',
      'scrollbarSlider.background': '#0000001f',
      'scrollbarSlider.hoverBackground': '#00000033',
      'scrollbarSlider.activeBackground': '#00000047',
      'editorError.foreground': tokens.color.error,
      'editorWarning.foreground': tokens.color.warning,
    },
  });
}

export { monaco };
