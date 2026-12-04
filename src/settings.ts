/**
 * The settings: the folder for new drawings (empty: where Obsidian puts new notes, in Settings > Files and links), and,
 * when there are modes to switch, the toolbar's mode (modes.ts), which the toolbar's last button switches too. With
 * System design the only mode so far, only the folder shows. Obsidian builds the tab from getSettingDefinitions(), so
 * the settings show up in the settings search, with a folder picker and a dropdown.
 */
import { PluginSettingTab, type SettingDefinitionItem } from 'obsidian';
import type ExcaliboardPlugin from './main';
import { DEFAULT_TOOLBAR_MODE, TOOLBAR_MODES, TOOLBAR_MODE_IDS, isToolbarMode, type ToolbarMode } from './modes';

export type Settings = { folder: string; toolbarMode: ToolbarMode };
export const DEFAULT_SETTINGS: Settings = { folder: '', toolbarMode: DEFAULT_TOOLBAR_MODE };

const NAME = 'Folder for new drawings';
const DESC = 'Leave empty to put new drawings where Obsidian puts new notes (Settings > Files and links).';
const PLACEHOLDER = 'Example: Drawings';
const MODE_NAME = 'Toolbar';
const MODE_DESC =
  'The kind of drawing the toolbar is made for: its main figures, in the toolbar, and the others, in the menu before ' +
  "\"More tools\". The toolbar's last button switches it too.";

export class SettingsTab extends PluginSettingTab {
  constructor(private readonly plugin: ExcaliboardPlugin) {
    super(plugin.app, plugin);
  }

  override getSettingDefinitions(): SettingDefinitionItem[] {
    const folder: SettingDefinitionItem = {
      name: NAME,
      desc: DESC,
      control: { type: 'folder', key: 'folder', placeholder: PLACEHOLDER },
    };
    if (TOOLBAR_MODE_IDS.length < 2) return [folder];
    const options = Object.fromEntries(TOOLBAR_MODE_IDS.map((id) => [id, TOOLBAR_MODES[id].title]));
    return [folder, { name: MODE_NAME, desc: MODE_DESC, control: { type: 'dropdown', key: 'toolbarMode', options } }];
  }

  override getControlValue(key: string): unknown {
    if (key === 'folder') return this.plugin.settings.folder;
    return key === 'toolbarMode' ? this.plugin.settings.toolbarMode : undefined;
  }

  // Not the default, which would save the settings alone and drop the view states kept in the same data.json.
  override async setControlValue(key: string, value: unknown): Promise<void> {
    if (key === 'folder' && typeof value === 'string') await this.plugin.setFolder(value);
    if (key === 'toolbarMode' && isToolbarMode(value)) await this.plugin.setToolbarMode(value);
  }
}
