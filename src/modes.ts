/**
 * MODES: what the toolbar offers (figure-tools.tsx), which its figures' menu switches between and the host keeps for
 * the user: the plugin in its settings (data.json), the web version in the browser. No Excalidraw here, so that the
 * plugin's settings tab can list the modes without loading the editor.
 *  - System design (simple), the default: the essentials in the toolbar itself, after Excalidraw's rectangle: a
 *    database, a message (which stands for an event too), a queue, a user and an agent.
 *  - System design (full): every figure, in a row of its own under the toolbar.
 * Another kind of drawing to come (UI/UX, say) is one more mode here, with its own figures.
 */
import type { FigureKind } from './figures';

export interface ToolbarModeSpec {
  title: string;
  /** Whether the desktop layout shows the figures in a row of their own under the toolbar, rather than in it. */
  row: boolean;
  /** The figures the toolbar shows, in its order; 'all' for every one, in its groups. */
  kinds: readonly FigureKind[] | 'all';
}

export const TOOLBAR_MODES = {
  'system-design-simple': {
    title: 'System design (simple)',
    row: false,
    kinds: ['database', 'message', 'queue', 'user', 'agent'],
  },
  'system-design': { title: 'System design (full)', row: true, kinds: 'all' },
} as const satisfies Record<string, ToolbarModeSpec>;

export type ToolbarMode = keyof typeof TOOLBAR_MODES;
export const TOOLBAR_MODE_IDS = Object.keys(TOOLBAR_MODES) as ToolbarMode[];
export const DEFAULT_TOOLBAR_MODE: ToolbarMode = 'system-design-simple';

export const isToolbarMode = (value: unknown): value is ToolbarMode =>
  typeof value === 'string' && Object.hasOwn(TOOLBAR_MODES, value);
