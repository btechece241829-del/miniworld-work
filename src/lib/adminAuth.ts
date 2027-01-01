import { useEffect, useState } from 'react';

export interface AdminAuthSnapshot {
  loaded: boolean;
  configured: boolean;
  source: 'env' | 'claimed' | 'none';
  unlocked: boolean;
}

// Keep verified admin Bearer token strictly in memory (never localStorage/sessionStorage)
let adminToken: string | null = null;
let snapshot: AdminAuthSnapshot = {
  loaded: false,
  configured: false,
  source: 'none',
  unlocked: false,
};

const listeners = new Set<(next: AdminAuthSnapshot) => void>();

function notify() {
  const current = { ...snapshot };
  for (const fn of listeners) fn(current);
}

function authHeaders(): HeadersInit {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
  return headers;
}

export async function refreshAdminStatus(): Promise<AdminAuthSnapshot> {
  try {
    const res = await fetch('/api/admin/status', {
      method: 'GET',
      headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : {},
    });
    if (!res.ok) throw new Error('status failed');
    const data = (await res.json()) as {
      configured?: boolean;
      source?: 'env' | 'claimed' | 'none';
      unlocked?: boolean;
    };
    const unlocked = Boolean(data.unlocked && adminToken);
    if (!unlocked) adminToken = null;
    snapshot = {
      loaded: true,
      configured: Boolean(data.configured),
      source: data.source ?? 'none',
      unlocked,
    };
    notify();
    return snapshot;
  } catch {
    snapshot = { ...snapshot, loaded: true };
    notify();
    return snapshot;
  }
}

export async function setupAdminPin(pin: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch('/api/admin/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; token?: string; error?: string };
  if (!res.ok || !data.ok || !data.token) {
    return { ok: false, error: data.error || 'Could not set Master Admin PIN.' };
  }
  adminToken = data.token;
  snapshot = { loaded: true, configured: true, source: 'claimed', unlocked: true };
  notify();
  return { ok: true };
}

export async function verifyAdminPin(pin: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch('/api/admin/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; token?: string; error?: string };
  if (!res.ok || !data.ok || !data.token) {
    return { ok: false, error: data.error || 'Incorrect Master Admin PIN.' };
  }
  adminToken = data.token;
  snapshot = { ...snapshot, loaded: true, configured: true, unlocked: true };
  notify();
  return { ok: true };
}

export async function changeAdminPin(
  currentPin: string,
  nextPin: string
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch('/api/admin/change', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ currentPin, nextPin }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; token?: string; error?: string };
  if (!res.ok || !data.ok || !data.token) {
    return { ok: false, error: data.error || 'Could not update Master Admin PIN.' };
  }
  adminToken = data.token;
  snapshot = { ...snapshot, loaded: true, configured: true, unlocked: true };
  notify();
  return { ok: true };
}

export async function lockAdmin(): Promise<void> {
  try {
    if (adminToken) {
      await fetch('/api/admin/logout', { method: 'POST', headers: authHeaders() });
    }
  } catch {
    // ignore network error during lock
  }
  adminToken = null;
  snapshot = { ...snapshot, unlocked: false };
  notify();
}

export function isAdminUnlocked(): boolean {
  return snapshot.unlocked && adminToken !== null;
}

export function getAdminBearerToken(): string | null {
  return snapshot.unlocked ? adminToken : null;
}

export function useAdminAuth(): AdminAuthSnapshot {
  const [state, setState] = useState<AdminAuthSnapshot>(snapshot);
  useEffect(() => {
    listeners.add(setState);
    void refreshAdminStatus();
    return () => {
      listeners.delete(setState);
    };
  }, []);
  return state;
}
