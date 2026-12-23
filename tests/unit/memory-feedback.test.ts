// Memories and combinational feedback in the virtual-board simulator.
import { describe, expect, it } from 'vitest';
import { iverilogSimulate } from '../../app/main/toolchain/iverilog';
import { runYosysCommands } from '../../app/main/toolchain/yosys';
import { compileNetlist, virtualBoardYosysScript } from '../../app/shared/netsim/compile';

async function build(src: string) {
  const r = await runYosysCommands({ 't.v': src }, ['read_verilog -defer t.v', ...virtualBoardYosysScript('top'), 'write_json o.json'], ['o.json']);
  if (!r.ok) throw new Error(r.log);
  return compileNetlist(JSON.parse(r.outputs['o.json']), 'top');
}

const MEMORIES: { label: string; width: number; first: number; last: number; body: string }[] = [
  { label: 'write enable, registered read (old data)', width: 8, first: 0, last: 15, body: 'always @(posedge clk) begin if (we) m[a] <= d; q <= m[a]; end' },
  { label: 'asynchronous read', width: 8, first: 0, last: 15, body: 'always @(posedge clk) if (we) m[a] <= d; always @* q = m[b];' },
  { label: 'registered address (new data)', width: 8, first: 0, last: 15, body: 'reg [3:0] ra; always @(posedge clk) begin if (we) m[a] <= d; ra <= b; end always @* q = m[ra];' },
  { label: 'two write ports, part write', width: 8, first: 0, last: 15, body: 'always @(posedge clk) begin if (we) m[a] <= d; if (b[0]) m[b][3:0] <= d[7:4]; q <= m[b]; end' },
  { label: 'addresses from 2 to 9, falling edge', width: 8, first: 2, last: 9, body: 'always @(negedge clk) begin if (we) m[a] <= d; q <= m[b]; end' },
  { label: '40-bit words', width: 40, first: 0, last: 15, body: 'always @(posedge clk) begin if (we) m[a] <= d; q <= m[b]; end' },
  { label: 'cleared by a loop on reset', width: 8, first: 0, last: 15, body: 'integer i; always @(posedge clk) begin if (a == 0 && b == 0) for (i = 0; i < 16; i = i + 1) m[i] <= 0; else if (we) m[a] <= d; q <= m[b]; end' },
];

describe('memories match Icarus Verilog', () => {
  for (const mem of MEMORIES) {
    it(mem.label, async () => {
      const w = mem.width;
      const src = `module top(input clk, input we, input [3:0] a, input [3:0] b, input [${w - 1}:0] d, output reg [${w - 1}:0] q);
        reg [${w - 1}:0] m [${mem.first}:${mem.last}];
        integer k; initial for (k = ${mem.first}; k <= ${mem.last}; k = k + 1) m[k] = k * 3;
        ${mem.body}
      endmodule`;
      let seed = 12345;
      const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
      const vectors = Array.from({ length: 400 }, () => ({ we: rnd(97) % 2, a: rnd(1009) % 16, b: rnd(1013) % 16, d: (BigInt(rnd(2 ** 30)) * 1031n) & ((1n << BigInt(w)) - 1n) }));
      const tb = `module tb; reg clk = 0; reg we = 0; reg [3:0] a = 0, b = 0; reg [${w - 1}:0] d = 0; wire [${w - 1}:0] q; top u(clk, we, a, b, d, q); initial begin
        ${vectors.map((v) => `we=${v.we}; a=${v.a}; b=${v.b}; d=${w}'h${v.d.toString(16)}; #1 clk=1; #1 $display("Q %b", q); clk=0; #1 $display("Q %b", q);`).join('\n')}
        $finish; end endmodule`;
      const ref = await iverilogSimulate([{ path: 't.v', text: src }, { path: 'tb.v', text: tb }], ['t.v', 'tb.v'], [], 30_000);
      const expected = [...ref.output.matchAll(/^Q ([01xz]+)$/gm)].map((m) => m[1]);
      expect(expected.length).toBe(800);
      const sim = await build(src);
      let compared = 0;
      const got: string[] = [];
      const check = () => {
        const e = expected[got.length];
        const g = BigInt(sim.getOutput('q')).toString(2).padStart(w, '0');
        got.push(g);
        if (/[xz]/.test(e)) return;
        compared++;
        expect(g, `sample ${got.length - 1}`).toBe(e);
      };
      for (const v of vectors) {
        for (const [n, x] of Object.entries(v)) sim.setInput(n, x);
        sim.settle();
        sim.setInput('clk', 1);
        sim.settle();
        check();
        sim.setInput('clk', 0);
        sim.settle();
        check();
      }
      expect(compared).toBeGreaterThan(300);
    });
  }

  it('builds a 32K memory quickly and restores its contents on reset', async () => {
    const t0 = Date.now();
    const sim = await build(`module top(input clk, input we, input [14:0] a, input [7:0] d, output [7:0] q);
      reg [7:0] m [0:32767]; initial m[5] = 8'h5a; always @(posedge clk) if (we) m[a] <= d; assign q = m[a]; endmodule`);
    expect(Date.now() - t0).toBeLessThan(15_000);
    sim.setInput('a', 5);
    sim.settle();
    expect(sim.getOutput('q')).toBe(0x5a);
    sim.setInput('we', 1);
    sim.setInput('d', 7);
    sim.setInput('clk', 1);
    sim.settle();
    expect(sim.getOutput('q')).toBe(7);
    sim.setInput('clk', 0);
    sim.reset();
    expect(sim.getOutput('q')).toBe(0x5a);
  });
});

describe('combinational feedback', () => {
  it('runs a carry-lookahead adder whose carry vector refers to itself', async () => {
    const sim = await build(`module top(input [7:0] a, b, input cin, output [8:0] s);
      wire [7:0] g = a & b, p = a ^ b; wire [8:0] c; assign c[0] = cin; assign c[8:1] = g | (p & c[7:0]); assign s = {c[8], p ^ c[7:0]}; endmodule`);
    for (const [a, b, c] of [[255, 1, 0], [170, 85, 1], [200, 100, 0], [0, 0, 0], [255, 255, 1], [127, 1, 0]]) {
      sim.setInput('a', a);
      sim.setInput('b', b);
      sim.setInput('cin', c);
      sim.settle();
      expect(sim.getOutput('s')).toBe(a + b + c);
    }
  });

  it('runs an SR latch and a gated D latch built from gates', async () => {
    const sim = await build(`module top(input s, r, d, en, output q, qn, l);
      nor (q, r, qn); nor (qn, s, q); wire ln; assign l = ~(~(d & en) & ln); assign ln = ~(~(~d & en) & l); endmodule`);
    const set = (v: Record<string, number>) => {
      for (const [k, x] of Object.entries(v)) sim.setInput(k, x);
      sim.settle();
      return [sim.getOutput('q'), sim.getOutput('qn')];
    };
    expect(set({ s: 1 })).toEqual([1, 0]);
    expect(set({ s: 0 })).toEqual([1, 0]);
    expect(set({ r: 1 })).toEqual([0, 1]);
    expect(set({ r: 0 })).toEqual([0, 1]);
    set({ d: 1, en: 1 });
    expect(sim.getOutput('l')).toBe(1);
    set({ en: 0 });
    set({ d: 0 });
    expect(sim.getOutput('l')).toBe(1);
    set({ en: 1 });
    expect(sim.getOutput('l')).toBe(0);
  });

  it('explains a design that oscillates', async () => {
    const gated = await build('module top(input en, output y); wire a; assign a = ~(a & en); assign y = a; endmodule');
    expect(gated.getOutput('y')).toBe(1);
    gated.setInput('en', 1);
    expect(() => gated.settle()).toThrow(/does not settle/);
  });
});
