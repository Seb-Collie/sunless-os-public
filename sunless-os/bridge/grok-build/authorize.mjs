import { Cursor } from '@cursor/sdk';

try {
  const status = await Cursor.auth.status();
  if (status.status === 'logged-in') {
    console.log('SDK authorization already active.');
  } else {
    await Cursor.auth.login({
      apiKeyName: 'Sunless OS Local Build',
      signal: AbortSignal.timeout(240_000),
      onLoginUrl(url) { console.log('BROWSER_AUTH_URL ' + url); }
    });
    console.log('SDK authorization complete.');
  }
} catch (error) {
  console.error('SDK authorization did not complete: ' + (error?.name || 'Error'));
  process.exitCode = 1;
}
