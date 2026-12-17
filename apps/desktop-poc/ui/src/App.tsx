import React, { useEffect, useState } from 'react';

interface HostBridgeInfo {
  daemonPort: number;
  apiToken: string;
  hostPid: number;
  webview2Version: string;
  singleInstanceMutex: string;
}

interface DaemonHealth {
  pid: number;
  integrityCheck: string;
  probeWrites: number;
  disciplineCount?: number;
  uptimeSec: number;
}

declare global {
  interface Window {
    chrome?: {
      webview?: {
        postMessage: (msg: string) => void;
        addEventListener: (type: 'message', listener: (ev: { data: unknown }) => void) => void;
        removeEventListener: (type: 'message', listener: (ev: { data: unknown }) => void) => void;
      };
    };
  }
}

export default function App() {
  const [hostInfo, setHostInfo] = useState<HostBridgeInfo | null>(null);
  const [health, setHealth] = useState<DaemonHealth | null>(null);
  const [libraryTrackCount, setLibraryTrackCount] = useState<number>(0);
  const [unauthBlockedStatus, setUnauthBlockedStatus] = useState<number | null>(null);
  const [dpapiStatus, setDpapiStatus] = useState<string>('Pending probe');
  const [navBlockedLog, setNavBlockedLog] = useState<string>('Pending probe');
  const [eventLog, setEventLog] = useState<string[]>([]);

  const pushLog = (msg: string) => {
    setEventLog(prev => [`${new Date().toISOString().slice(11, 19)} ${msg}`, ...prev].slice(0, 8));
  };

  useEffect(() => {
    const wv = window.chrome?.webview;
    const onMsg = async (ev: { data: unknown }) => {
      const payload = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
      if (payload?.type === 'host_handshake') {
        const info = payload as HostBridgeInfo;
        setHostInfo(info);
        pushLog(`Authenticated bridge established (host PID ${info.hostPid}, WebView2 ${info.webview2Version})`);

        // 1. Verify unauthenticated loopback HTTP calls fail cleanly with 401
        const unauthRes = await fetch('/api/health');
        setUnauthBlockedStatus(unauthRes.status);
        pushLog(`Unauthenticated /api/health rejected with HTTP ${unauthRes.status}`);

        // 2. Verify authenticated call succeeds cleanly & persists SQLite row
        const authRes = await fetch('/api/db-probe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-pursuit-token': info.apiToken },
          body: JSON.stringify({ marker: 'webview2-react-mount' }),
        });
        if (authRes.ok) {
          const data = (await authRes.json()) as DaemonHealth;
          setHealth(data);
          const libRes = await fetch('/api/library', { headers: { 'x-pursuit-token': info.apiToken } });
          if (libRes.ok) {
            const lib = (await libRes.json()) as { total_active_disciplines: number };
            setLibraryTrackCount(lib.total_active_disciplines);
            pushLog(`Application Service returned ${lib.total_active_disciplines} live SQLite disciplines`);
          }
          pushLog(`Daemon PID ${data.pid} authenticated write #${data.probeWrites} (SQLite: ${data.integrityCheck})`);
          wv?.postMessage(JSON.stringify({ type: 'ui_verified', reactVersion: React.version, unauthStatus: unauthRes.status, probeWrites: data.probeWrites }));
        }
      } else if (payload?.type === 'dpapi_result') {
        setDpapiStatus(String(payload.summary));
        pushLog(`DPAPI roundtrip: ${String(payload.summary)}`);
      } else if (payload?.type === 'nav_blocked') {
        setNavBlockedLog(String(payload.url));
        pushLog(`External navigation blocked cleanly: ${String(payload.url)}`);
      } else if (payload?.type === 'daemon_recovered') {
        pushLog(`Daemon restarted after crash (new PID ${payload.newPid}, total restarts ${payload.restartCount})`);
      }
    };

    wv?.addEventListener('message', onMsg);
    wv?.postMessage(JSON.stringify({ type: 'ui_ready', reactVersion: React.version }));
    return () => wv?.removeEventListener('message', onMsg);
  }, []);

  const sendHostCommand = (type: string) => {
    window.chrome?.webview?.postMessage(JSON.stringify({ type }));
  };

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 24, maxWidth: 820, margin: '0 auto', lineHeight: 1.5, color: '#111827' }}>
      <header style={{ borderBottom: '1px solid #d1d5db', paddingBottom: 12, marginBottom: 16 }}>
        <div style={{ fontSize: 12, color: '#6b7280', fontWeight: 600 }}>NEUTRAL OPTION A RUNTIME POC · DESIGN UNLOCKED</div>
        <h1 style={{ fontSize: 22, margin: '4px 0' }}>The Pursuit — Embedded WebView2 + React {React.version} Host</h1>
        <p style={{ margin: 0, fontSize: 13, color: '#4b5563' }}>
          Zero final visual identity applied. Strictly validates Option A architecture, IPC auth, tray lifecycle, DPAPI &amp; SQLite WAL.
        </p>
      </header>

      <section style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
        <div style={{ border: '1px solid #d1d5db', borderRadius: 8, padding: 14 }}>
          <strong>Embedded Bridge &amp; Security</strong>
          <div style={{ fontSize: 13, marginTop: 6 }}>WebView2 Engine: <code>{hostInfo?.webview2Version ?? 'Waiting host...'}</code></div>
          <div style={{ fontSize: 13 }}>Unauth API Reject: <code>{unauthBlockedStatus !== null ? `HTTP ${unauthBlockedStatus}` : 'Pending'}</code></div>
          <div style={{ fontSize: 13 }}>DPAPI Secret Store: <code>{dpapiStatus}</code></div>
          <div style={{ fontSize: 13 }}>Nav Restriction: <code>{navBlockedLog}</code></div>
        </div>
        <div style={{ border: '1px solid #d1d5db', borderRadius: 8, padding: 14 }}>
          <strong>Daemon &amp; SQLite WAL</strong>
          <div style={{ fontSize: 13, marginTop: 6 }}>Node Daemon PID: <code>{health?.pid ?? 'Starting...'}</code></div>
          <div style={{ fontSize: 13 }}>SQLite Integrity: <code>{health?.integrityCheck ?? 'Pending'}</code></div>
          <div style={{ fontSize: 13 }}>Committed Probes: <code>{health?.probeWrites ?? 0}</code> · Disciplines: <code>{libraryTrackCount || health?.disciplineCount || 0}</code></div>
          <div style={{ fontSize: 13 }}>Single-Instance Mutex: <code>{hostInfo?.singleInstanceMutex ?? 'Checking'}</code></div>
        </div>
      </section>

      <section style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
        <button onClick={() => sendHostCommand('dpapi_roundtrip')}>Test DPAPI Encrypt/Decrypt</button>
        <button onClick={() => sendHostCommand('test_blocked_nav')}>Test External URL Block</button>
        <button onClick={() => sendHostCommand('hide_to_tray')}>Minimize/Close to Tray</button>
        <button onClick={() => sendHostCommand('exit_app')}>Explicit Exit Application</button>
      </section>

      <section style={{ border: '1px solid #d1d5db', borderRadius: 8, padding: 12, background: '#f9fafb' }}>
        <strong style={{ fontSize: 13 }}>Runtime Audit Trail</strong>
        <ul style={{ margin: '8px 0 0 18px', padding: 0, fontSize: 12, fontFamily: 'monospace' }}>
          {eventLog.map((item, i) => <li key={i}>{item}</li>)}
        </ul>
      </section>
    </main>
  );
}
