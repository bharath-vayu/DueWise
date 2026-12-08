// Screen lock: Face ID / Touch ID / Windows Hello through a passkey kept on this device, with a passcode as the fallback.
// This is a lock on the screen. It keeps other people out of the app; it does not encrypt the saved data.
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rand = n => crypto.getRandomValues(new Uint8Array(n));

export async function hashPin(pin, salt) {
  salt = salt || b64(rand(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: 150000 }, key, 256);
  return { hash: b64(bits), salt };
}
export async function checkPin(pin, lock) { if (!lock.pinHash) return false; return (await hashPin(pin, lock.pinSalt)).hash === lock.pinHash; }

export async function biometricsAvailable() {
  try { return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch (e) { return false; }
}

// Create the passkey. Returns its id to store, or throws if the person cancels or the device refuses.
export async function enroll(name) {
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: rand(32), rp: { name: 'Duewise', id: location.hostname },
    user: { id: rand(16), name: name || 'me', displayName: name || 'Me' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
    timeout: 60000, attestation: 'none'
  } });
  return b64(cred.rawId);
}

// Ask for Face ID. Resolves true only when the device confirmed it is the owner.
export async function verify(credId) {
  try {
    const res = await navigator.credentials.get({ publicKey: { challenge: rand(32), rpId: location.hostname, allowCredentials: [{ type: 'public-key', id: unb64(credId), transports: ['internal'] }], userVerification: 'required', timeout: 60000 } });
    return !!res;
  } catch (e) { return false; }
}
