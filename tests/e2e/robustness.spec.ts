// Things that must not go wrong while working: saving the right file, keeping
// unsaved edits, keeping projects apart, and surviving a design that oscillates.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { launch } from './app';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const TOP = 'module top(input [9:0] SW, output [9:0] LEDR);\n sub u(SW, LEDR);\nendmodule\n';
const SUB = 'module sub(input [9:0] a, output [9:0] y);\n assign y = a;\nendmodule\n';

function makeProject(tmp: string, name: string, files: Record<string, string>, top = 'top'): string {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), text);
  const file = path.join(dir, `${name}.nlproj`);
  fs.writeFileSync(file, JSON.stringify({ format: 'nanologic-project', version: 1, name, topLevelEntity: top, designFiles: Object.keys(files) }));
  return file;
}

/** Open a project with Ctrl/Cmd+O, answering the file dialog. */
async function open(app: ElectronApplication, page: Page, file: string) {
  await app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [f] })) as typeof dialog.showOpenDialog;
  }, file);
  await page.keyboard.press(`${mod}+o`);
}
const projectName = (page: Page) => page.evaluate(() => (window as any).__nanologicStore.get().project?.project.name);
const analysed = (page: Page) => expect(page.getByTestId('task-analysis')).toHaveAttribute('data-status', 'passed', { timeout: 60_000 });

async function typeInEditor(page: Page, text: string) {
  await page.getByTestId('verilog-editor').locator('.view-line').first().click();
  await page.keyboard.type(text);
}

test('Ctrl/Cmd+S saves the file on screen after switching tabs, and Ctrl/Cmd+K analyses from the editor', async () => {
  const { app, page, tmp } = await launch();
  await open(app, page, makeProject(tmp, 'pa', { 'top.v': TOP, 'sub.v': SUB }));
  await expect(page.getByTestId('tab-file:top.v')).toBeVisible();
  await expect(page.locator('.monaco-editor .view-line').first()).toBeVisible();
  await analysed(page);
  await page.getByTestId('nav-files').click();
  await page.getByTestId('file-sub.v').dblclick();
  await expect(page.locator('[data-file="sub.v"]')).toBeVisible();
  await expect(page.locator('.view-lines')).toContainText('module sub');
  await typeInEditor(page, '/*edited*/');
  await expect(page.getByTestId('dirty-indicator')).toBeVisible();
  await page.keyboard.press(`${mod}+s`);
  await expect(page.getByTestId('dirty-indicator')).toHaveCount(0);
  expect(fs.readFileSync(path.join(tmp, 'pa/sub.v'), 'utf8')).toContain('/*edited*/');
  await typeInEditor(page, ' oops ');
  await page.keyboard.press(`${mod}+k`);
  await expect(page.getByTestId('task-analysis')).toHaveAttribute('data-status', 'failed', { timeout: 60_000 });
  await page.keyboard.press(`${mod}+s`); // or closing the window asks about the edit
  await expect(page.getByTestId('dirty-indicator')).toHaveCount(0);
  await app.close();
});

test('unsaved edits: asks before another project replaces them', async () => {
  const { app, page, tmp } = await launch();
  const [a, b] = ['pa', 'pb'].map((n) => makeProject(tmp, n, { 'top.v': TOP, 'sub.v': SUB }));
  await open(app, page, a);
  await expect(page.locator('.view-lines')).toContainText('module top');
  await analysed(page);
  await typeInEditor(page, '/*edited*/');
  let accept = false;
  const asked: string[] = [];
  page.on('dialog', (d) => {
    asked.push(d.message());
    void (accept ? d.accept() : d.dismiss());
  });
  await open(app, page, b);
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toContain('top.v has unsaved changes');
  await page.waitForTimeout(500);
  expect(await projectName(page)).toBe('pa');
  await expect(page.locator('.view-lines')).toContainText('/*edited*/');
  accept = true;
  await open(app, page, b);
  await expect.poll(() => projectName(page)).toBe('pb');
  await app.close();
});

test('opening another project during analysis does not mix up their pins', async () => {
  const { app, page, tmp } = await launch();
  const a = makeProject(tmp, 'pa', { 'top.v': TOP, 'sub.v': SUB });
  const b = makeProject(tmp, 'pb', { 'other.v': 'module other(input [1:0] KEY, output [7:0] HEX0);\n assign HEX0 = {8{KEY[0]}};\nendmodule\n' }, 'other');
  await open(app, page, a);
  await expect.poll(() => projectName(page)).toBe('pa');
  await open(app, page, b);
  await expect.poll(() => projectName(page)).toBe('pb');
  await analysed(page);
  const ports = () => [...new Set((JSON.parse(fs.readFileSync(b, 'utf8')).pinAssignments ?? []).map((p: { port: string }) => p.port))].sort();
  await expect.poll(ports).toEqual(['HEX0', 'KEY']);
  await app.close();
});

test('a design that oscillates shows an error on the board and keeps working', async () => {
  const { app, page, tmp } = await launch();
  await app.evaluate(() => {
    (globalThis as any).uncaught = [];
    process.on('uncaughtException', (e) => (globalThis as any).uncaught.push(String(e)));
  });
  await open(
    app,
    page,
    makeProject(tmp, 'pa', {
      'top.v': 'module top(input [9:0] SW, output reg [9:0] LEDR);\n always @* if (SW[0]) LEDR[0] = ~LEDR[0];\n always @* LEDR[9:1] = SW[9:1];\nendmodule\n',
    }),
  );
  await expect.poll(() => page.evaluate(() => (window as any).__nanologicStore.get().project?.project.pinAssignments.length)).toBe(20);
  await page.getByTestId('tb-board').click();
  await expect(page.getByTestId('task-board')).toHaveAttribute('data-status', 'passed', { timeout: 60_000 });
  await page.getByTestId('board-SW0').click();
  await expect(page.getByText('does not settle')).toBeVisible();
  await page.getByTestId('board-SW0').click();
  await expect(page.getByText('does not settle')).toHaveCount(0);
  await page.getByTestId('board-SW3').click();
  await expect(page.getByTestId('board-LEDR3')).toHaveAttribute('data-lit', '1');
  // The chosen clock speed survives leaving the tab.
  await page.getByTestId('board-speed-1000').click();
  await page.getByTestId('tab-welcome').click();
  await page.getByTestId('tab-board').click();
  await expect(page.getByTestId('board-speed-1000')).toHaveClass(/active/);
  expect(await app.evaluate(() => (globalThis as any).uncaught)).toEqual([]);
  await app.close();
});

test('a missing file is explained and can be removed from the project', async () => {
  const { app, page, tmp } = await launch();
  const file = makeProject(tmp, 'pa', { 'top.v': SUB.replace('sub', 'top'), 'gone.v': SUB });
  fs.rmSync(path.join(tmp, 'pa/gone.v'));
  await open(app, page, file);
  await expect(page.getByTestId('task-analysis')).toHaveAttribute('data-status', 'failed', { timeout: 60_000 });
  await expect(page.getByTestId('messages-table')).toContainText('"gone.v" was not found');
  await page.getByTestId('nav-files').click();
  await page.getByTestId('file-gone.v').click({ button: 'right' });
  await page.getByTestId('ctx-remove-file').click();
  await expect(page.getByTestId('file-gone.v')).toHaveCount(0);
  await page.keyboard.press(`${mod}+k`);
  await analysed(page);
  await app.close();
});
