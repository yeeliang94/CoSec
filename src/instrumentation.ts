/** Lets the web process read bulk imports itself while no background worker is running. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { startImportRunner } = await import('./server/imports/runner');
  startImportRunner({ standby: true });
}
