import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createMedia } from './media.js';
import { createStore } from './store.js';

const config = loadConfig();
mkdirSync(config.dataDir, { recursive: true });
const store = createStore(path.join(config.dataDir, 'dersler.db'));
const webDir = fileURLToPath(new URL('../dist', import.meta.url));
const server = createApp({ config, store, media: createMedia(config), webDir })
  .listen(config.port, config.host, (error) => {
    if (error) throw error;
    console.log(`Canlı Sınıf çalışıyor: ${config.publicUrl}`);
  });

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => { store.close(); process.exit(0); });
    server.closeAllConnections();
  });
}
