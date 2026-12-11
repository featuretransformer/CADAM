import { isGoogleProviderEnabled, supabase, ssoProvider } from '@/lib/supabase';

// Build an absolute, same-frontend redirect URL for the OAuth return leg.
// Uses the current origin + Vite base path so the provider sends the user
// back to whichever frontend initiated the redirect (adam.new/cadam,
// app.adamcad.com, Vercel previews).
function getAppRedirectUrl(path: string) {
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

  return `${window.location.origin}${basePath}${path}`;
}

// Kick off the SSO provider redirect. `redirectPath` is the in-app path
// (router space, no base path) the user should land on after the provider
// round-trip. signInWithOAuth reports provider/config failures via the
// returned error rather than throwing — surface it so callers can react.
export async function signInWithSsoProvider(redirectPath: string = '/') {
  if (!ssoProvider) return;

  const { error } = await supabase.auth.signInWithOAuth({
    provider: ssoProvider,
    options: {
      redirectTo: getAppRedirectUrl(redirectPath),
    },
  });
  if (error) {
    throw error;
  }
}

// Start the native "Continue with Google" flow. Check the provider first:
// Supabase answers a disabled provider with a 400 page *after* the browser
// navigates away, which strands the user on raw JSON. Throw instead so the
// auth views can show their toast/inline error.
export async function startGoogleSignIn(redirectPath: string = '/') {
  if (!(await isGoogleProviderEnabled())) {
    throw new Error(
      'Google sign-in is not enabled for this project yet. Use email and password, or enable the Google provider in Supabase.',
    );
  }

  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: getAppRedirectUrl(redirectPath),
    },
  });
  if (error) {
    throw error;
  }
}
