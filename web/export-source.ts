// FILES (web/app.tsx): a drawing saved from the web version names Excaliboard as its `source`, as the plugin's do
// (src/constants.ts SOURCE), not this page's address. Excalidraw reads the setting once, as its module loads, so this
// module comes first in app.tsx's imports.
import { SOURCE } from '../src/constants';

(window as unknown as { EXCALIDRAW_EXPORT_SOURCE: string }).EXCALIDRAW_EXPORT_SOURCE = SOURCE;
