import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';

type FolderEntry = { name: string; path: string };

interface FolderPickerModalProps {
  open: boolean;
  initialPath?: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}

export default function FolderPickerModal({ open, initialPath = '', onSelect, onClose }: FolderPickerModalProps) {
  const [path, setPath] = useState('');
  const [parent, setParent] = useState<string | null>(null);
  const [entries, setEntries] = useState<FolderEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (target: string): Promise<boolean> => {
    setLoading(true);
    setError('');
    try {
      const res = await api.listFolders(target);
      setPath(res.path);
      setParent(res.parent);
      setEntries(res.entries);
      return true;
    } catch (err: any) {
      setError(err?.message || 'Failed to list folders.');
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    (async () => {
      const ok = await load(initialPath);
      if (!ok && initialPath) await load('');
    })();
  }, [open, initialPath, load]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const selectCurrent = () => {
    if (path) {
      onSelect(path);
      onClose();
    }
  };

  return (
    <div
      className="folder-picker-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Select export folder"
      onClick={onClose}
    >
      <div
        className="folder-picker"
        onClick={event => event.stopPropagation()}
      >
        <div className="folder-picker-header">
          <span style={{ fontWeight: 700, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span className="material-symbols-outlined" style={{ fontSize: '18px', color: 'var(--accent)' }}>folder_open</span>
            Select Export Folder
          </span>
          <button type="button" className="btn btn-ghost" onClick={onClose} style={{ padding: '4px' }} aria-label="Close folder picker">
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        <div className="folder-picker-path" title={path}>{path || '…'}</div>

        {error && <div className="folder-picker-error">{error}</div>}

        <div className="folder-picker-list">
          {loading && <div className="folder-picker-hint">Loading folders…</div>}

          {!loading && parent && (
            <button type="button" className="folder-picker-row" onClick={() => load(parent)}>
              <span className="material-symbols-outlined" style={{ fontSize: '18px', color: 'var(--text-muted)' }}>arrow_upward</span>
              <span style={{ color: 'var(--text-muted)' }}>Up one level</span>
            </button>
          )}

          {!loading && entries.map(entry => (
            <button key={entry.path} type="button" className="folder-picker-row" onClick={() => load(entry.path)}>
              <span className="material-symbols-outlined" style={{ fontSize: '18px', color: 'var(--accent)' }}>folder</span>
              <span className="folder-picker-row-name">{entry.name}</span>
            </button>
          ))}

          {!loading && entries.length === 0 && !error && (
            <div className="folder-picker-hint">No subfolders here. You can still select this folder.</div>
          )}
        </div>

        <div className="folder-picker-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={selectCurrent} disabled={loading || !path}>
            Select this folder
          </button>
        </div>
      </div>
    </div>
  );
}
