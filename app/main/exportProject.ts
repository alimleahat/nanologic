// "Export to Quartus/Vivado": checks the design, generates the files and writes them.
import path from 'node:path';
import type { ExportResult } from '../shared/api';
import { getBoard } from '../shared/board';
import { generateBoardExport } from '../shared/boardExport';
import type { Message } from '../shared/messages';
import type { ExportLevel, NanoLogicProject } from '../shared/project';
import { exportSourceNames, type ExportExtra } from '../shared/quartusExport';
import type { AnalysisResult } from '../shared/toolTypes';
import { writeExport } from './exportFs';
import { readSource, stageProject, type StagedProject } from './toolchain/sources';

interface Tools {
  run<T>(kind: 'analyse', args: unknown[]): Promise<T>;
}

/** `unsaved` holds editor contents that are not on disk yet, so the export matches what is on screen. */
export async function exportProject(
  tools: Tools,
  projectDir: string,
  project: NanoLogicProject,
  level: ExportLevel,
  destFolder: string,
  unsaved: Record<string, string> = {},
): Promise<ExportResult> {
  const messages: Message[] = [];
  const stop = (text: string): ExportResult => ({
    ok: false,
    folder: '',
    files: [],
    messages: [...messages, { severity: 'error', text, source: 'export' }],
  });
  const analysis = await tools.run<AnalysisResult>('analyse', [projectDir, project, unsaved]);
  if (!analysis.ok) {
    const errors = analysis.messages.filter((m) => m.severity === 'error');
    messages.push(...errors.map((m): Message => ({ ...m, source: 'export', severity: level > 1 ? 'error' : 'warning' })));
    if (level > 1) return stop('Export stopped: fix the analysis errors first (Processing > Start Analysis).');
  }
  const files = project.designFiles.map((f) => path.resolve(projectDir, f));
  const stage = await stageProject(projectDir, files, unsaved);
  // The staged text can have file names rewritten for the tools; export the original.
  const sources = await Promise.all(project.designFiles.map(async (f, i) => ({ path: f, text: unsaved[files[i]] ?? (await readSource(files[i])) })));
  const names = exportSourceNames(sources);
  const extras = placeExtras(stage, new Map(files.map((abs, i) => [abs, names.get(project.designFiles[i])!])), messages);
  const out = generateBoardExport({ project, board: getBoard(project.boardId), ports: analysis.ports, sources, extras, level, date: new Date() });
  // Pins are not part of a sources-only export.
  if (level > 1) messages.push(...out.messages);
  if (messages.some((m) => m.severity === 'error')) return stop('Export stopped: fix the pin assignment errors first (Assignments > Pin Planner). Nothing was written.');
  const folder = path.join(destFolder, out.folderName);
  await writeExport(folder, out.files);
  messages.push({ severity: 'info', text: `Exported ${out.files.length} files to ${folder}`, source: 'export' });
  return { ok: true, folder, files: out.files.map((f) => f.path), messages };
}

/**
 * Sources are exported flat into src/, so an included file goes where its name
 * leads from there. Memory files are also copied to the top folder, because the
 * vendor tools may look them up from the project folder.
 */
function placeExtras(stage: StagedProject, exported: Map<string, string>, messages: Message[]): ExportExtra[] {
  const placed = new Map<string, { abs: string; text: string }>([...exported].map(([abs, p]) => [p, { abs, text: '' }]));
  const sources = new Set(placed.keys());
  for (const x of stage.extras) {
    for (const use of x.uses) {
      const from = exported.get(use.by) ?? 'src/x';
      const targets = [path.posix.normalize(path.posix.join(path.posix.dirname(from), use.ref))];
      if (x.kind !== 'include') targets.push(path.posix.normalize(use.ref));
      targets.forEach((target, i) => {
        const outside = target.startsWith('..') || path.posix.isAbsolute(use.ref) || /^[A-Za-z]:/.test(use.ref);
        const other = placed.get(target);
        if (outside || (other && other.abs !== x.abs)) {
          if (i === 0) {
            messages.push({ severity: 'warning', text: `"${use.ref}" could not be placed in the export. Copy ${x.display} by hand or use a simpler path.`, source: 'export' });
          }
          return;
        }
        placed.set(target, { abs: x.abs, text: x.original });
        if (!exported.has(x.abs)) exported.set(x.abs, target);
      });
    }
  }
  return [...placed].filter(([p]) => !sources.has(p)).map(([p, v]) => ({ path: p, text: v.text }));
}
