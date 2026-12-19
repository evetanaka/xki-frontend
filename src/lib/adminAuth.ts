import { API_BASE, CHAIN_ID } from './constants';

/**
 * Admin session shared by the admin pages ($XKI claims, NFT claims).
 *
 * Login is a challenge / response with the admin Keplr wallet:
 *   1. POST /admin/auth/challenge -> the server returns a single-use nonce and the message to sign
 *   2. Keplr signs that message as is (signArbitrary)
 *   3. POST /admin/auth           -> the server checks the signature and returns a token (1 hour)
 *
 * No secret lives in this code: the token only exists after the wallet has signed.
 */

export const ADMIN_WALLET = 'ki1ypnke0r4uk6u82w4gh73kc5tz0qsn0ahek0653';

const STORAGE_KEY = 'xki_admin_auth';

export interface AdminSession {
  address: string;
  token: string;
}

export function getAdminSession(): AdminSession | null {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    if (!stored) return null;
    const data = JSON.parse(stored);
    if (data && data.address === ADMIN_WALLET && typeof data.token === 'string' && data.token) {
      return { address: data.address, token: data.token };
    }
  } catch {
    // unreadable entry: fall through and drop it
  }
  sessionStorage.removeItem(STORAGE_KEY);
  return null;
}

export function clearAdminSession(): void {
  sessionStorage.removeItem(STORAGE_KEY);
}

async function postJson(path: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data: Record<string, unknown> | null = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Authentication failed (HTTP ${res.status})`);
  }
  return data;
}

/**
 * Full admin login with Keplr. Throws an Error with a readable message on failure.
 */
export async function loginAdminWithKeplr(): Promise<AdminSession> {
  if (!window.keplr) throw new Error('Keplr wallet not found. Please install the extension.');

  await window.keplr.enable(CHAIN_ID);
  const accounts = await window.keplr.getOfflineSigner(CHAIN_ID).getAccounts();
  const address: string | undefined = accounts[0]?.address;
  if (address !== ADMIN_WALLET) throw new Error('Access denied. This wallet is not authorized.');

  // The message comes from the server and is signed without any change
  const challenge = await postJson('/admin/auth/challenge', { address });
  if (typeof challenge.message !== 'string' || typeof challenge.nonce !== 'string') {
    throw new Error('Authentication failed: unexpected answer from the server');
  }
  const sig = await window.keplr.signArbitrary(CHAIN_ID, address, challenge.message);

  const data = await postJson('/admin/auth', {
    address,
    nonce: challenge.nonce,
    signature: sig.signature,
    pubKey: sig.pub_key.value,
  });
  if (typeof data.token !== 'string' || !data.token) throw new Error('Authentication failed');

  const session: AdminSession = { address, token: data.token };
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  return session;
}
