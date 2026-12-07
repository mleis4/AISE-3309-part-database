import { app } from './app.js';
import { config } from './config.js';

app.listen(config.port, () => {
  console.log(`Engineering Part Sourcer listening on ${config.baseUrl} (database ${config.db.database})`);
});
