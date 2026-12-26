import '@fontsource/lilita-one/latin-400.css';
import '@fontsource/nunito/latin-600.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import '@fontsource/nunito/latin-900.css';
import './style.css';

import { App } from './app';
import { DebugPanel } from './debug';

const app = new App();

// Hidden debug surface: enabled in dev builds and whenever the page is opened
// with ?debug=1. Everything is also reachable from window.__ancientOnslaught
// (see tools/README.md and AGENTS.md).
if (app.debugEnabled) {
  const host = app.debugHost;
  const panel = new DebugPanel(host);
  const surface = {
    version: '1.0.0',
    app,
    panel,
    ...host,
    getState: () => app.state,
    get view() { return app.view; },
    toggleDebugPanel: () => panel.toggle(),
  };
  (window as unknown as { __ancientOnslaught: typeof surface }).__ancientOnslaught = surface;
}
