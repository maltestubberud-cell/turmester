import { createApp } from './app.js';
import { createAI } from './ai.js';
import { createStore } from './store.js';

const port = Number(process.env.PORT) || 3000;

const { store, warnings } = await createStore();
const ai = createAI();
const app = createApp({ store, ai, storeWarnings: warnings });

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`[turmester] listening on http://0.0.0.0:${port}`);
  console.log(`[turmester] store=${store.kind} ai=${ai.enabled ? `openai (${ai.model})` : 'offline practice engine'}`);
  for (const warning of warnings) console.warn(`[turmester] ${warning}`);
});

server.on('error', (error) => {
  console.error(`[turmester] failed to start: ${error.message}`);
  process.exit(1);
});
