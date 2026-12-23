# NanoLogic test build

NanoLogic is a desktop app for learning digital design: write Verilog, check it, simulate it, view waveforms and schematics, try the design on a virtual DE10-Lite (or Basys 3) board, then export a project for Quartus Prime Lite 17.1 or Vivado. Everything runs offline inside the app; nothing else needs to be installed.

## New in 0.2.1

- Fixes for unsaved work: saving after switching tabs, opening another project with unsaved edits, and exporting before saving.
- Projects with `` `include `` files, `$readmemh` memory files, RAMs, latches built from gates and SystemVerilog (`.sv`) files now work.
- Clearer messages when a file is missing or a design never settles.

To update from 0.2.0, install this version over the old one. Your projects are kept.

## Download

| Computer | File |
| --- | --- |
| Mac with Apple silicon (M1 or later) | `NanoLogic-<version>-mac-arm64.dmg` |
| Mac with an Intel processor | `NanoLogic-<version>-mac-x64.dmg` |
| Windows 10 or 11 | `NanoLogic-<version>-windows-setup.exe` |

To check which kind of Mac you have, open the Apple menu > About This Mac: "Chip: Apple M…" means Apple silicon.

## Install on a Mac

1. Open the `.dmg` and drag **NanoLogic** into **Applications**.
2. Open NanoLogic from Applications. This test build is not yet notarised by Apple, so macOS says it cannot check the app. Click **Done** (or **OK**).
3. Open **System Settings > Privacy & Security**, scroll down to the message about NanoLogic, click **Open Anyway** and confirm with your password.

macOS remembers this choice, so the app opens normally from then on.

## Install on Windows

1. Run `NanoLogic-<version>-windows-setup.exe`.
2. This test build is not yet signed, so Windows SmartScreen may show "Windows protected your PC". Click **More info**, then **Run anyway**.
3. Follow the installer. NanoLogic appears in the Start menu.

## A first look (about five minutes)

1. On the Home tab, open **Traffic Light Controller** under Examples. The design is checked automatically and its module tree appears in the sidebar.
2. Click **Run Board**, then **Run**, to see the lights cycle on the virtual DE10-Lite. Hold **KEY0** to press the pedestrian button.
3. Choose **Tools > Netlist Viewers > RTL Viewer** to see the design as a schematic. Double-click a block to look inside it.
4. Click **Simulate**, pick a testbench and click **Run** to see the waveforms.
5. Click **Export to Quartus** to create a project that opens in Quartus Prime Lite 17.1.

## Known limitations of this test build

- The Basys 3 board support is experimental and has not been checked on a real board yet.
- The installers are not yet signed, hence the extra steps above.
