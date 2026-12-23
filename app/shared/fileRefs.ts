// Finds the files a Verilog source refers to by name: `include files, memory
// contents for $readmemh/$readmemb, and other data files named in a string
// (for example a ROM file name passed as a parameter).

export interface FileRef {
  kind: 'include' | 'readmem' | 'other';
  /** The name with forward slashes and without Verilog escapes. */
  name: string;
  /** Position of the text between the quotes. */
  start: number;
  end: number;
  line: number;
}

export function findFileRefs(src: string): FileRef[] {
  const out: FileRef[] = [];
  let line = 1;
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? src.length : end + 2;
      for (; i < stop; i++) if (src[i] === '\n') line++;
    } else if (c === '"') {
      const start = i + 1;
      let end = start;
      while (end < src.length && src[end] !== '"' && src[end] !== '\n') end += src[end] === '\\' ? 2 : 1;
      i = end + 1;
      if (src[end] !== '"') {
        i = end;
        continue;
      }
      const before = src.slice(Math.max(0, start - 80), start - 1);
      const name = src.slice(start, end).replace(/\\\\/g, '\\').replace(/\\/g, '/');
      if (/`include\s*$/.test(before)) out.push({ kind: 'include', name, start, end, line });
      else if (/\$readmem[hb]\s*\(\s*$/.test(before)) out.push({ kind: 'readmem', name, start, end, line });
      else if (!/\$dumpfile\s*\(\s*$/.test(before) && /^[^%\n]{1,250}\.[A-Za-z0-9]{1,6}$/.test(name)) out.push({ kind: 'other', name, start, end, line });
    } else i++;
  }
  return out;
}

/** A relative name that can be used unchanged inside a tool's workspace or an export folder. */
export function isPlainRelative(name: string): boolean {
  return /^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/.test(name) && !name.split('/').some((s) => s === '..' || s === '.');
}
