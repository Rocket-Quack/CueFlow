export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  // PostgreSQL uses Node-only modules; the Edge instrumentation bundle must not import it.
  const { retainData } = await import('./lib/db');
  const state = globalThis as unknown as { cueflowCleanup?: NodeJS.Timeout };
  if (state.cueflowCleanup) return;
  async function cleanup() {
    try { await retainData(); }
    catch (error) { console.error('CueFlow reservation cleanup failed:', error); }
    finally { state.cueflowCleanup = setTimeout(cleanup, 60_000); state.cueflowCleanup.unref(); }
  }
  await cleanup();
}
