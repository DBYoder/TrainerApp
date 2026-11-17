import { useEffect, useState } from 'react';
import type { DeviceClient, DeviceList, LinkStatus } from '../trainer/ws';

const label: Record<string, string> = { disconnected: 'Not connected', connecting: 'Connecting…', connected: 'Connected' };

export function DevicePanel({ client }: { client: DeviceClient }) {
  const [list, setList] = useState<DeviceList | null>(null);
  const [status, setStatus] = useState<LinkStatus>(client.status);
  const [trainer, setTrainer] = useState<string>('');
  const [controllers, setControllers] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    const offs = [
      client.onDevices((d) => {
        setList(d);
        setScanning(false);
        setTrainer((t) => (d.trainers.some((x) => x.id === t) ? t : (d.trainers[0]?.id ?? '')));
        setControllers(new Set(d.controllers.map((c) => c.id)));
      }),
      client.onStatus(setStatus),
      client.onError((m) => { setError(m); setScanning(false); }),
    ];
    return () => offs.forEach((off) => off());
  }, [client]);

  const toggle = (id: string) =>
    setControllers((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="card">
      <div className="row">
        <strong className="grow">Devices ({client.backend || 'service'})</strong>
        <span className="muted">Trainer: {label[status.trainer.state]}{status.trainer.name ? ` · ${status.trainer.name}` : ''}</span>
        <span className="muted">Controller: {label[status.controller.state]}{status.controller.name ? ` · ${status.controller.name}` : ''}</span>
      </div>
      <div className="row">
        <button disabled={scanning} onClick={() => { setError(''); setScanning(true); client.scan(); }}>
          {scanning ? 'Scanning…' : 'Scan'}
        </button>
        <button
          className="primary"
          disabled={!list || (!trainer && controllers.size === 0)}
          onClick={() => { setError(''); client.connectDevices(trainer || null, [...controllers]); }}
        >
          Connect
        </button>
        <button onClick={() => client.disconnectDevices()}>Disconnect</button>
      </div>
      {list && (
        <div className="fields">
          <label>
            Trainer
            <select value={trainer} onChange={(e) => setTrainer(e.target.value)}>
              <option value="">None</option>
              {list.trainers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
          <div>
            <span className="muted">Controller halves</span>
            {list.controllers.length === 0 && <div className="muted">None found. Wake it and close Zwift apps.</div>}
            {list.controllers.map((c) => (
              <label key={c.id} className="inline">
                <input type="checkbox" checked={controllers.has(c.id)} onChange={() => toggle(c.id)} /> {c.name}
              </label>
            ))}
          </div>
        </div>
      )}
      {error && <p role="alert" className="muted err">{error}</p>}
    </div>
  );
}
