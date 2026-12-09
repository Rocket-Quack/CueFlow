import { initializeDatabase, pool, retainData } from '../lib/db';
async function main() {
  try { await initializeDatabase(); await retainData(); console.log('CueFlow database initialized. Expired holds released; past reservations deleted.'); }
  catch (error) { console.error('Database initialization failed:', error); process.exitCode = 1; }
  finally { if (process.env.DATABASE_URL) await pool().end(); }
}
void main();
