import { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw, Server, Users, Music2, FerrisWheel } from 'lucide-react';
import { getAdminBearerToken } from '../lib/adminAuth';

interface Overview {
  uptimeSeconds: number;
  visitors: number;
  memoryMb: number;
  node: string;
  music: { uploaded: number; builtins: number };
  wheel: { occupied: number; available: number; total: number; cabins: number };
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days ? `${days}d ${hours}h ${minutes}m` : `${hours}h ${minutes}m`;
}

export function AdminSystemPanel({ unlocked }: { unlocked: boolean }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    const token = getAdminBearerToken();
    if (!token) {
      setOverview(null);
      setError('Unlock Master Admin to view live server status.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/admin/overview', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json() as { ok?: boolean; error?: string } & Partial<Overview>;
      if (!response.ok || !data.ok) throw new Error(data.error || 'Could not read server status.');
      setOverview(data as Overview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read server status.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (unlocked) void refresh();
  }, [unlocked, refresh]);

  return (
    <section className="space-y-5 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-serif text-2xl">System status</h3>
          <p className="mt-1 text-xs opacity-70">Live operational metrics from the MiniWorld server.</p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={busy || !unlocked}
          className="inline-flex items-center gap-2 border border-[#8d7960]/40 px-3 py-2 text-xs disabled:opacity-50">
          <RefreshCw size={14} className={busy ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>
      {!unlocked && <p className="border border-[#b58b55]/40 p-3">Unlock Master Admin above to view server metrics.</p>}
      {error && <p role="alert" className="border border-red-500/50 p-3">{error}</p>}
      {overview && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Metric icon={<Activity size={16} />} label="Server" value="Healthy" detail={`Uptime ${formatUptime(overview.uptimeSeconds)}`} />
            <Metric icon={<Users size={16} />} label="Visitors" value={String(overview.visitors)} detail="Connected now" />
            <Metric icon={<FerrisWheel size={16} />} label="Wheel seats" value={`${overview.wheel.available}/${overview.wheel.total}`} detail={`${overview.wheel.cabins} player cabins available`} />
            <Metric icon={<Music2 size={16} />} label="Music" value={String(overview.music.uploaded + overview.music.builtins)} detail={`${overview.music.uploaded} uploaded · ${overview.music.builtins} built-in`} />
          </div>
          <div className="border border-[#8d7960]/30 p-4 text-xs opacity-80">
            <div className="flex items-center gap-2"><Server size={15} /> Node {overview.node} · Memory {overview.memoryMb} MB RSS</div>
            <p className="mt-2">Use this panel to confirm the server is live before opening the world on another device.</p>
          </div>
        </>
      )}
    </section>
  );
}

function Metric({ icon, label, value, detail }: { icon: React.ReactNode; label: string; value: string; detail: string }) {
  return <div className="border border-[#8d7960]/30 p-4"><div className="flex items-center gap-2 text-xs opacity-70">{icon}{label}</div><p className="mt-2 font-serif text-2xl">{value}</p><p className="mt-1 text-[11px] opacity-65">{detail}</p></div>;
}
