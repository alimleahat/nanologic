// Design tokens: every colour, size and spacing used by the UI, modelled on
// the macOS light appearance. Change values here, not in components.
export const tokens = {
  color: {
    // macOS light appearance: system greys, separators and the system blue accent.
    bg: '#ffffff',
    bgSubtle: '#f5f5f7',
    bgSidebar: '#f5f5f7',
    bgHover: 'rgba(0, 0, 0, 0.05)',
    bgSelected: 'rgba(0, 0, 0, 0.08)',
    bgControl: 'rgba(118, 118, 128, 0.12)',
    text: '#1d1d1f',
    textSecondary: '#6e6e73',
    textDisabled: '#b0b0b5',
    border: '#d2d2d7',
    separator: '#e5e5ea',
    borderStrong: '#86868b',
    accent: '#007aff',
    accentHover: '#0066d6',
    accentSoft: 'rgba(0, 122, 255, 0.12)',
    onAccent: '#ffffff',
    focus: 'rgba(0, 122, 255, 0.45)',
    // Colour only where it carries meaning.
    error: '#d70015',
    warning: '#c93400',
    success: '#248a3d',
    running: '#007aff',
    ledOn: '#ff3b30',
    ledOff: '#ececef',
    segOn: '#ff3b30',
    segOff: '#efeff2',
    boardBg: '#fbfbfd',
    waveLine: '#1d1d1f',
    waveBus: '#1d1d1f',
    waveX: '#d70015',
    waveZ: '#c93400',
    waveCursor: '#007aff',
    waveGrid: '#ededf0',
  },
  font: {
    // San Francisco on macOS; Inter (bundled, close to it) on Windows and Linux.
    ui: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', system-ui, 'Segoe UI', sans-serif",
    mono: "ui-monospace, 'SF Mono', Menlo, 'JetBrains Mono', Consolas, monospace",
    sizeXs: '11px',
    sizeSm: '12px',
    sizeMd: '13px',
    sizeLg: '15px',
    sizeXl: '28px',
  },
  space: {
    xxs: '2px',
    xs: '4px',
    sm: '8px',
    md: '12px',
    lg: '16px',
    xl: '24px',
    xxl: '40px',
  },
  size: {
    menuBar: '30px',
    toolbar: '46px',
    tabBar: '34px',
    statusBar: '24px',
    panelHeader: '32px',
    borderWidth: '1px',
    radius: '6px',
    radiusLarge: '12px',
    rowHeight: '24px',
  },
  shadow: {
    control: '0 0.5px 1px rgba(0, 0, 0, 0.12), 0 0 0 0.5px rgba(0, 0, 0, 0.12)',
    popup: '0 10px 30px rgba(0, 0, 0, 0.16), 0 0 0 0.5px rgba(0, 0, 0, 0.14)',
    sheet: '0 24px 70px rgba(0, 0, 0, 0.24), 0 0 0 0.5px rgba(0, 0, 0, 0.12)',
  },
} as const;

function kebab(s: string): string {
  return s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

/** CSS custom properties for the tokens, e.g. --color-text-secondary. */
export function tokensToCss(): string {
  const lines: string[] = [];
  for (const [group, values] of Object.entries(tokens)) {
    for (const [k, v] of Object.entries(values)) lines.push(`--${group}-${kebab(k)}: ${v};`);
  }
  return `:root {\n  ${lines.join('\n  ')}\n}`;
}
