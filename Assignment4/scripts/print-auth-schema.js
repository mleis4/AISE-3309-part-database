import { getMigrations } from 'better-auth/db/migration';
const { auth } = await import('../src/auth/auth.js');
const { compileMigrations, toBeCreated } = await getMigrations(auth.options);
console.log(await compileMigrations());
process.exit(0);
