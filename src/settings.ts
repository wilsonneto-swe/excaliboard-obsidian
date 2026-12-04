/**
 * Two settings: the folder for new drawings (empty: where Obsidian puts new notes, in Settings > Files and links), and
 * the toolbar's mode (modes.ts), which the toolbar's own menu switches too. Obsidian builds the tab from
 * getSettingDefinitions(), so the settings show up in the settings search, with a folder picker and a dropdown.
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
  'Simple shows the essentials in the toolbar (a database, a message, a queue, a user and an agent); full shows every ' +
  "figure, in a row of its own under it. The menu after the toolbar's figures switches it too.";

export class SettingsTab extends PluginSettingTab {
  constructor(private readonly plugin: ExcaliboardPlugin) {
    super(plugin.app, plugin);
  }

  override getSettingDefinitions(): SettingDefinitionItem[] {
    const options = Object.fromEntries(TOOLBAR_MODE_IDS.map((id) => [id, TOOLBAR_MODES[id].title]));
    return [
      { name: NAME, desc: DESC, control: { type: 'folder', key: 'folder', placeholder: PLACEHOLDER } },
      { name: MODE_NAME, desc: MODE_DESC, control: { type: 'dropdown', key: 'toolbarMode', options } },
    ];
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
