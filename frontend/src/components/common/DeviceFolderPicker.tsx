import React, { useState } from 'react';
import { useDeviceFolder } from '../../stores/deviceFolderStore';

interface DeviceFolderPickerProps {
  compact?: boolean;
}

export default function DeviceFolderPicker({ compact = false }: DeviceFolderPickerProps) {
  const { supported, name, permission, pick, clear } = useDeviceFolder();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!supported) {
    if (compact) return null;
    return (
      <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
        Choosing a folder on this device needs Chrome or Edge. Use the server folder path above instead.
      </span>
    );
  }

  const handlePick = async () => {
    setBusy(true);
    setError('');
    try {
      await pick();
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setError(err?.message || 'Could not open the folder picker.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setError('');
    try {
      await clear();
    } catch {
      // Clearing only affects local browser state.
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600 }}>
        Folder on this device
      </label>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-secondary" onClick={handlePick} disabled={busy}>
          {busy ? 'Opening…' : name ? 'Change folder' : 'Choose folder…'}
        </button>
        {name && (
          <span
            title={name}
            style={{
              fontSize: '0.75rem',
              color: 'var(--text-primary)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              padding: '4px 8px',
              maxWidth: '220px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap'
            }}
          >
            {name}
          </span>
        )}
        {name && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleClear}>
            Clear
          </button>
        )}
      </div>
      {!compact && (
        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
          Picked in your browser and remembered here. Saving writes the PDF straight into this folder
          from your device — nothing is stored on the server.
        </span>
      )}
      {permission === 'prompt' && name && (
        <span style={{ fontSize: '0.7rem', color: 'var(--warning, #f59e0b)' }}>
          Your browser has not granted write access yet — it will ask when you save.
        </span>
      )}
      {permission === 'denied' && (
        <span style={{ fontSize: '0.7rem', color: 'var(--danger)' }}>
          Write access was denied. Choose the folder again to re-grant it.
        </span>
      )}
      {error && <span style={{ fontSize: '0.7rem', color: 'var(--danger)' }}>{error}</span>}
    </div>
  );
}
