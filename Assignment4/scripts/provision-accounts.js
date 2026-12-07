// Create or update sign-in accounts and map each to an A3 customer row.
// Accounts come from PROVISION_ACCOUNTS in .env ("email:password:Name,...")
// or from arguments: npm run accounts:provision -- you@example.com 'a-long-password' "Your Name"
// Public sign-up is disabled, so this is how class and grader accounts are made.
import { auth } from '../src/auth/auth.js';
import { withTransaction, closePool } from '../src/db/pool.js';

function parseEntries() {
  const args = process.argv.slice(2);
  if (args.length >= 2) return [{ email: args[0], password: args[1], name: args[2] || args[0].split('@')[0] }];
  return (process.env.PROVISION_ACCOUNTS || '')
    .split(',').map((s) => s.trim()).filter(Boolean)
    .map((entry) => {
      const [email, password, ...rest] = entry.split(':');
      return { email, password, name: rest.join(':') || email.split('@')[0] };
    });
}

const entries = parseEntries();
if (!entries.length) {
  console.error('No accounts given. Set PROVISION_ACCOUNTS in .env or pass: email password "Name"');
  process.exit(1);
}

const ctx = await auth.$context;
for (const { email: rawEmail, password, name } of entries) {
  const email = rawEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error(`invalid email: ${rawEmail}`);
  if (!password || password.length < 8) throw new Error(`password for ${email} must be at least 8 characters`);
  const hash = await ctx.password.hash(password);

  let found = await ctx.internalAdapter.findUserByEmail(email, { includeAccounts: true });
  let userId = found?.user?.id;
  if (!userId) {
    const user = await ctx.internalAdapter.createUser({ email, name, emailVerified: true });
    userId = user.id;
    await ctx.internalAdapter.linkAccount({ userId, providerId: 'credential', accountId: userId, password: hash });
  } else if (found.accounts?.some((a) => a.providerId === 'credential')) {
    await ctx.internalAdapter.updatePassword(userId, hash);
  } else {
    await ctx.internalAdapter.linkAccount({ userId, providerId: 'credential', accountId: userId, password: hash });
  }

  const [first, ...last] = name.split(' ');
  await withTransaction(async (conn) => {
    const [cust] = await conn.execute('SELECT Email FROM customer WHERE Email = ?', [email]);
    if (!cust.length) {
      const base = email.split('@')[0].replace(/[^A-Za-z0-9_]/g, '_').slice(0, 22);
      const username = `${base}_${userId.slice(0, 6)}`.slice(0, 30);
      await conn.execute(
        'INSERT INTO customer (Email, Username, FirstName, LastName) VALUES (?, ?, ?, ?)',
        [email, username, first.slice(0, 50) || 'User', last.join(' ').slice(0, 50) || '-'],
      );
    }
    await conn.execute(
      `INSERT INTO app_account (auth_user_id, customer_email) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE customer_email = VALUES(customer_email)`,
      [userId, email],
    );
  });
  console.log(`provisioned ${email}`);
}
await closePool();
