import fs from 'node:fs/promises';
import path from 'node:path';
import { findFileRefs, isPlainRelative, type FileRef } from '../../shared/fileRefs';
import type { Message, MessageSource } from '../../shared/messages';
import { yosysQuote } from './yosys';

/** A source file staged into a toolchain's in-memory workspace. */
export interface StagedSource {
  /** Absolute path on disk. */
  abs: string;
  /** Path inside the tool's virtual workspace (forward slashes, no spaces or ".."). */
  virt: string;
  /** Path shown to the user: relative to the project folder, forward slashes. */
  display: string;
  text: string;
}

/** A file that a source refers to by name (an include or memory file). */
export interface StagedExtra extends StagedSource {
  kind: FileRef['kind'];
  /** Every place that refers to it: the name used, and the absolute path of the file using it. */
  uses: { ref: string; by: string }[];
  /** The text as it is on disk (`text` can have file names replaced for the tools). */
  original: string;
}

export interface StagedProject {
  sources: StagedSource[];
  extras: StagedExtra[];
  /** Everything the tool needs, by virtual path. */
  files: Record<string, string>;
  /** `include and $readmem files that do not exist. */
  missing: { kind: FileRef['kind']; ref: string; file: string; line: number }[];
  /** True if any source is a SystemVerilog (.sv) file. */
  systemVerilog: boolean;
}

/** Larger files are not copied into a tool's memory just because a string names them. */
const MAX_EXTRA_BYTES = 16 * 1024 * 1024;

/** Read a text file, without the byte order mark that some Windows editors add (the tools reject it). */
export async function readSource(abs: string): Promise<string> {
  return (await fs.readFile(abs, 'utf8')).replace(/^\uFEFF/, '');
}

export function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

/** Project-relative display path for an absolute file. */
export function displayPath(projectDir: string, abs: string): string {
  return toPosix(path.relative(projectDir, abs)) || path.basename(abs);
}

function safeSegment(s: string): string {
  return s.replace(/[^A-Za-z0-9_.-]/g, '_');
}

/**
 * Stage files for a WebAssembly tool. Virtual paths keep the directory layout
 * (so messages stay readable) but never contain "..", spaces or drive letters.
 * `overrides` supplies unsaved editor contents keyed by absolute path.
 */
export async function stageSources(
  projectDir: string,
  files: string[],
  overrides: Record<string, string> = {},
): Promise<StagedSource[]> {
  const used = new Set<string>();
  const out: StagedSource[] = [];
  for (const abs of files) {
    const display = displayPath(projectDir, abs);
    const parts = display.split('/').map((seg) => (seg === '..' ? 'up' : safeSegment(seg)));
    let virt = parts.join('/');
    let n = 1;
    while (used.has(virt)) virt = `${parts.slice(0, -1).concat(`${n++}_${parts[parts.length - 1]}`).join('/')}`;
    used.add(virt);
    let text = overrides[abs];
    if (text === undefined) {
      try {
        text = await readSource(abs);
      } catch (e) {
        const why = (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'was not found. It may have been moved, renamed or deleted' : `could not be read (${(e as Error).message})`;
        throw new Error(`The project file "${display}" ${why}.`);
      }
    }
    out.push({ abs, virt, display, text });
  }
  return out;
}

/**
 * Stage the project's files together with the files they include or load.
 * Names are looked up next to the file that uses them, then in the project
 * folder, then next to any other source, as Quartus and ModelSim setups expect.
 */
export async function stageProject(projectDir: string, files: string[], overrides: Record<string, string> = {}): Promise<StagedProject> {
  const sources = await stageSources(projectDir, files, overrides);
  const extras: StagedExtra[] = [];
  const missing: StagedProject['missing'] = [];
  const virtOf = new Map(sources.map((s) => [s.abs, s.virt]));
  const extraOf = new Map<string, StagedExtra>();
  const used = new Set(sources.map((s) => s.virt));
  const dirs = [...new Set([projectDir, ...sources.map((s) => path.dirname(s.abs))])];
  const queue: StagedSource[] = [...sources];
  for (let file = queue.shift(); file; file = queue.shift()) {
    const renames: { start: number; end: number; virt: string }[] = [];
    for (const ref of findFileRefs(file.text)) {
      const found = await findReferenced(ref.name, [path.dirname(file.abs), ...dirs], overrides);
      if (!found) {
        if (ref.kind !== 'other') missing.push({ kind: ref.kind, ref: ref.name, file: file.display, line: ref.line });
        continue;
      }
      let virt = virtOf.get(found.abs);
      if (!virt) {
        virt = isPlainRelative(ref.name) && !used.has(ref.name) ? ref.name : `nl_ref${extras.length}/${safeSegment(path.basename(found.abs))}`;
        used.add(virt);
        virtOf.set(found.abs, virt);
        const extra: StagedExtra = { abs: found.abs, virt, display: displayPath(projectDir, found.abs), text: found.text, kind: ref.kind, uses: [], original: found.text };
        extras.push(extra);
        extraOf.set(found.abs, extra);
        if (ref.kind === 'include') queue.push(extra);
      }
      extraOf.get(found.abs)?.uses.push({ ref: ref.name, by: file.abs });
      if (virt !== ref.name) renames.push({ start: ref.start, end: ref.end, virt });
    }
    for (const r of renames.reverse()) file.text = file.text.slice(0, r.start) + r.virt + file.text.slice(r.end);
  }
  return {
    sources,
    extras,
    files: Object.fromEntries([...sources, ...extras].map((s) => [s.virt, s.text])),
    missing,
    systemVerilog: sources.some((s) => /\.sv$/i.test(s.abs)),
  };
}

async function findReferenced(name: string, dirs: string[], overrides: Record<string, string>): Promise<{ abs: string; text: string } | undefined> {
  for (const dir of dirs) {
    const abs = path.resolve(dir, name);
    if (overrides[abs] !== undefined) return { abs, text: overrides[abs] };
    try {
      const st = await fs.stat(abs);
      if (st.isFile() && st.size <= MAX_EXTRA_BYTES) return { abs, text: await readSource(abs) };
    } catch {
      // try the next folder
    }
  }
  return undefined;
}

/** Messages for included or memory files that do not exist. */
export function missingMessages(staged: StagedProject, source: MessageSource, severity: Message['severity']): Message[] {
  return staged.missing.map((m) => ({
    severity,
    text:
      m.kind === 'include'
        ? `Include file "${m.ref}" was not found. Put it next to this file or in the project folder.`
        : `Memory file "${m.ref}" was not found, so the memory has no contents. Put it next to this file or in the project folder.`,
    file: m.file,
    line: m.line,
    source,
  }));
}

/**
 * Yosys command that reads the staged sources. With -defer, a module is only
 * built with the parameters it is used with (its defaults may not be usable,
 * e.g. an empty ROM file name).
 */
export function readVerilogCommand(staged: StagedProject): string {
  return `read_verilog -defer ${staged.systemVerilog ? '-sv ' : ''}${staged.sources.map((s) => yosysQuote(s.virt)).join(' ')}`;
}

/** Replace virtual paths in tool output with the user-facing display paths. */
export function virtToDisplay(sources: StagedSource[]): (file: string) => string {
  const map = new Map(sources.map((s) => [s.virt, s.display]));
  return (file: string) => map.get(file) ?? map.get(file.replace(/^\.\//, '')) ?? file;
}
