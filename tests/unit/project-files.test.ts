// Projects as students really have them: include files, memory files,
// SystemVerilog, files with a byte order mark, and files that went missing.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportProject } from '../../app/main/exportProject';
import { analyseProject } from '../../app/main/toolchain/analysis';
import { buildBoardNetlist } from '../../app/main/toolchain/boardNetlist';
import { buildRtlView } from '../../app/main/toolchain/rtlNetlist';
import { simulateTestbench } from '../../app/main/toolchain/simulation';
import { findFileRefs } from '../../app/shared/fileRefs';
import { compileNetlist } from '../../app/shared/netsim/compile';
import { createProject } from '../../app/shared/project';

function setup(files: Record<string, string>, init: { design: string[]; tb?: string; boardId?: string }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nanologic-files-'));
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  return { dir, project: createProject({ name: 'p', topLevelEntity: 'top', boardId: init.boardId, designFiles: init.design, testbenchFiles: init.tb ? [init.tb] : [] }) };
}
const errors = (r: { messages: { severity: string; text: string }[] }) => r.messages.filter((m) => m.severity === 'error').map((m) => m.text);
const tools = { run: async <T,>(_kind: 'analyse', args: unknown[]) => (await analyseProject(...(args as Parameters<typeof analyseProject>))) as T };

const ROM = {
  'inc/defs.vh': '`include "more.vh"\n`define WIDTH 8\n',
  'inc/more.vh': '`define DEPTH 4\n',
  'data/rom.hex': '01\n02\n04\n08\n',
  'rtl/top.v':
    '`include "../inc/defs.vh"\nmodule rom #(parameter FILE = "") (input [1:0] a, output [`WIDTH-1:0] q);\n reg [`WIDTH-1:0] m [0:`DEPTH-1];\n initial $readmemh(FILE, m);\n assign q = m[a];\nendmodule\nmodule top(input [1:0] SW, output [7:0] LEDR);\n rom #(.FILE("data/rom.hex")) r (SW, LEDR);\nendmodule\n',
  'top_tb.v': 'module top_tb;\n reg [1:0] s = 2; wire [7:0] l;\n top u (s, l);\n initial begin #1 $display("LEDR=%h", l); $finish; end\nendmodule\n',
};

describe('files referred to by name', () => {
  it('finds includes, memory files and data files, but not comments or $dumpfile', () => {
    const refs = findFileRefs('// "a.hex"\n`include "x.vh"\n/* "b.hex"\n */ $readmemh( "m\\\\r.hex", m); $dumpfile("w.vcd"); $display("%d.txt", 1); p #("d.mem");');
    expect(refs.map((r) => [r.kind, r.name, r.line])).toEqual([['include', 'x.vh', 2], ['readmem', 'm/r.hex', 4], ['other', 'd.mem', 4]]);
  });

  it('analyses, simulates, draws and runs a design with includes and a ROM file', async () => {
    const { dir, project } = setup(ROM, { design: ['rtl/top.v'], tb: 'top_tb.v' });
    const a = await analyseProject(dir, project);
    expect(errors(a)).toEqual([]);
    const s = await simulateTestbench(dir, project, 'top_tb.v');
    expect(s.messages.map((m) => m.text)).toContain('LEDR=04');
    expect((await buildRtlView(dir, project, 'rtl')).ok).toBe(true);
    const b = await buildBoardNetlist(dir, project);
    const sim = compileNetlist(b.design!, 'top');
    sim.setInput('SW', 3);
    sim.settle();
    expect(sim.getOutput('LEDR')).toBe(8);
  });

  it('names the missing include or memory file and where it is used', async () => {
    const inc = setup({ 'top.v': '\n`include "nope.vh"\nmodule top(input a, output b); assign b = a; endmodule\n' }, { design: ['top.v'] });
    const a = await analyseProject(inc.dir, inc.project);
    expect(a.messages.find((m) => m.severity === 'error')).toMatchObject({ file: 'top.v', line: 2, text: expect.stringContaining('"nope.vh" was not found') });
    const mem = setup({ 'top.v': 'module top(input a, output b); reg m [0:1]; initial $readmemb("nope.mem", m); assign b = m[a]; endmodule\n' }, { design: ['top.v'] });
    expect(errors(await buildBoardNetlist(mem.dir, mem.project)).join()).toContain('"nope.mem" was not found');
  });

  it('says which project file is missing', async () => {
    const { dir, project } = setup({ 'top.v': '' }, { design: ['top.v', 'gone.v'] });
    expect(errors(await analyseProject(dir, project)).join()).toContain('"gone.v" was not found');
    await expect(buildBoardNetlist(dir, project)).rejects.toThrow('"gone.v" was not found');
  });

  it('accepts SystemVerilog files and files with a byte order mark', async () => {
    const { dir, project } = setup(
      {
        'top.sv': 'module top(input logic clk, input logic [3:0] SW, output logic [3:0] LEDR);\n always_ff @(posedge clk) LEDR <= SW;\nendmodule\n',
        'bom.v': '\uFEFFmodule other(input a, output b);\r\n assign b = a;\r\nendmodule\r\n',
      },
      { design: ['top.sv', 'bom.v'] },
    );
    expect(errors(await analyseProject(dir, project))).toEqual([]);
    expect((await buildBoardNetlist(dir, project)).ok).toBe(true);
  });
});

describe('export', () => {
  it('takes include and memory files along, for Quartus and Vivado', async () => {
    for (const boardId of ['de10-lite', 'basys3']) {
      const { dir, project } = setup(ROM, { design: ['rtl/top.v'], boardId });
      const r = await exportProject(tools, dir, project, 3, dir);
      expect(r.ok, errors(r).join()).toBe(true);
      expect(r.files).toEqual(expect.arrayContaining(['src/top.v', 'inc/defs.vh', 'inc/more.vh', 'src/data/rom.hex']));
      // The names in the exported sources still lead to the files.
      expect(fs.readFileSync(path.join(r.folder, 'src/top.v'), 'utf8')).toBe(ROM['rtl/top.v']);
      expect(fs.existsSync(path.join(r.folder, 'src', '../inc/defs.vh'))).toBe(true);
      expect(fs.readFileSync(path.join(r.folder, 'inc/defs.vh'), 'utf8')).toBe(ROM['inc/defs.vh']);
    }
  });

  it('uses unsaved editor text, and the right file type for .sv', async () => {
    const { dir, project } = setup({ 'top.sv': 'module top(input a, output b); assign b = a; endmodule\n' }, { design: ['top.sv'] });
    const text = 'module top(input a, output b); assign b = ~a; endmodule\n';
    const r = await exportProject(tools, dir, project, 3, dir, { [path.join(dir, 'top.sv')]: text });
    expect(fs.readFileSync(path.join(r.folder, 'src/top.sv'), 'utf8')).toBe(text);
    expect(fs.readFileSync(path.join(r.folder, 'p.qsf'), 'utf8')).toContain('-name SYSTEMVERILOG_FILE src/top.sv');
  });

  it('reports a sources-only export of unfinished code as done, with a warning', async () => {
    const { dir, project } = setup({ 'top.v': 'module top(input a, output b)\n assign b = a;\nendmodule\n' }, { design: ['top.v'] });
    const one = await exportProject(tools, dir, project, 1, dir);
    expect(one.ok).toBe(true);
    expect(one.messages.some((m) => m.severity === 'warning')).toBe(true);
    const three = await exportProject(tools, dir, project, 3, path.join(dir, 'x'));
    expect(three.ok).toBe(false);
    expect(fs.existsSync(path.join(dir, 'x'))).toBe(false);
  });

  it('writes nothing when two ports use the same pin', async () => {
    const { dir, project } = setup({ 'top.v': 'module top(input a, input c, output b); assign b = a & c; endmodule\n' }, { design: ['top.v'] });
    project.pinAssignments = [{ port: 'a', bit: null, board: 'SW[0]' }, { port: 'c', bit: null, board: 'SW[0]' }];
    const r = await exportProject(tools, dir, project, 3, path.join(dir, 'x'));
    expect(errors(r).join()).toContain('Each pin can only be used once');
    expect(fs.existsSync(path.join(dir, 'x'))).toBe(false);
  });
});
