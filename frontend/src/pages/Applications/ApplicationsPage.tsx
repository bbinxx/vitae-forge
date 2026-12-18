import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useApplications, applicationStore } from '../../stores/applicationStore';
import { settingsStore } from '../../stores/settingsStore';
import { api } from '../../services/api';
import { Application } from '../../types';
import LoadingState from '../../components/common/LoadingState';
import JsonEditor from '../../components/common/JsonEditor';
import LivePdfPreview from '../../components/common/LivePdfPreview';
import FolderPickerModal from '../../components/common/FolderPickerModal';
import DeviceFolderPicker from '../../components/common/DeviceFolderPicker';

const buildPdfName = (...parts: (string | null | undefined)[]) =>
  parts.filter(Boolean).join('-')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/[-_]{2,}/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .toUpperCase();
import SectionToggleBar from '../../components/SectionToggleBar';

export default function ApplicationsPage() {
  const { apps, loading, error, loadApps } = useApplications();
  const [filterText, setFilterText] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [sortField, setSortField] = useState('date');
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 768px)').matches);
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  // Bulk actions selection
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Studio Modal States
  const [showStudioModal, setShowStudioModal] = useState(false);
  const [isCreatingNewApp, setIsCreatingNewApp] = useState(false);
  const [selectedApp, setSelectedApp] = useState<Application | null>(null);
  
  const [studioCompany, setStudioCompany] = useState('');
  const [studioRole, setStudioRole] = useState('');
  const [studioStatus, setStudioStatus] = useState('APPLIED');
  const [studioPriority, setStudioPriority] = useState('MEDIUM');

  const [jsonData, setJsonData] = useState<any>({});
  const [jsonValid, setJsonValid] = useState(true);
  const draftRevision = useRef(0);

  const markDraftEdited = () => { draftRevision.current += 1; };

  const loadStudioConfig = () => {
    const revision = draftRevision.current;
    api.getConfig().then(config => {
      if (revision !== draftRevision.current) return;
      const data = config.master || config;
      if (data && Object.keys(data).length) setJsonData(data);
    }).catch(() => {});
  };

  const closeStudio = () => {
    markDraftEdited();
    setShowStudioModal(false);
    setSelectedApp(null);
  };
  const [previewType, setPreviewType] = useState<'resume' | 'cover_letter'>('resume');
  const [includePhoto, setIncludePhoto] = useState(false);
  const [activeMobileTab, setActiveMobileTab] = useState<'editor' | 'preview'>('editor');
  const [savingConfig, setSavingConfig] = useState(false);
  const [syncingSheets, setSyncingSheets] = useState(false);

  // Studio PDF Settings modal states
  const [showStudioSettings, setShowStudioSettings] = useState(false);
  const [showFolderPicker, setShowFolderPicker] = useState(false);
  const [settingPrefix, setSettingPrefix] = useState('RESUME-');
  const [settingFolder, setSettingFolder] = useState('');
  const [settingSheetsUrl, setSettingSheetsUrl] = useState('');

  useEffect(() => {
    loadApps();
  }, []);

  useEffect(() => {
    const query = window.matchMedia('(max-width: 768px)');
    const onChange = (event: MediaQueryListEvent) => setIsMobile(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const handleSyncToSheets = async () => {
    setSyncingSheets(true);
    try {
      const res = await api.syncSheets();
      if (res && res.ok) {
        alert(`Google Sheets Sync Success!\n${res.message}`);
      } else {
        alert(`Sync Notice: ${res.message || 'Please configure Google Sheets Webhook URL in Settings.'}`);
      }
    } catch (e: any) {
      alert('Sync Failed: ' + e.message);
    } finally {
      setSyncingSheets(false);
    }
  };

  const handleOpenStudioSettings = async () => {
    try {
      await settingsStore.load();
      const s = settingsStore.getSettings();
      setSettingPrefix(s.file_name_prefix || 'RESUME-');
      setSettingFolder(s.export_folder || '');
      setSettingSheetsUrl(s.google_sheets_webhook_url || '');
    } catch {}
    setShowStudioSettings(true);
  };

  const handleSaveStudioSettings = async () => {
    try {
      const current = settingsStore.getSettings();
      await settingsStore.save({
        ...current,
        file_name_prefix: settingPrefix.trim(),
        export_folder: settingFolder.trim(),
        google_sheets_webhook_url: settingSheetsUrl.trim()
      });
      setShowStudioSettings(false);
      alert('PDF naming, export & Google Sheets settings saved!');
    } catch (e: any) {
      alert('Failed to save settings: ' + e.message);
    }
  };

  const handleOpenNewAppStudio = () => {
    markDraftEdited();
    setJsonValid(true);
    setActiveMobileTab("editor");
    setIsCreatingNewApp(true);
    setSelectedApp(null);
    setStudioCompany('');
    setStudioRole('');
    setStudioStatus('APPLIED');
    setStudioPriority('MEDIUM');
    // Set initial template immediately so modal renders INSTANTLY (SUDDENLY)
    const initialTemplate = {
      personal: { name: "", email: "", phone: "", location: "" },
      sections: { experience: true, education: true, skills: true, projects: true },
      experience: [],
      education: [],
      skills: []
    };
    setJsonData(initialTemplate);
    setShowStudioModal(true);

    loadStudioConfig();
  };

  const handleOpenAppEditor = (app: Application) => {
    markDraftEdited();
    setJsonValid(true);
    setActiveMobileTab("editor");
    setIsCreatingNewApp(false);
    setSelectedApp(app);
    setStudioCompany(app.company || '');
    setStudioRole(app.role || '');
    setStudioStatus(app.status || 'APPLIED');
    setStudioPriority(app.priority || 'MEDIUM');
    const initialTemplate = app.resume_template || {
      personal: { name: "", email: "" },
      sections: { experience: true, education: true, skills: true }
    };
    setJsonData(initialTemplate);
    setShowStudioModal(true);

    if (!app.resume_template) loadStudioConfig();
  };

  const handleCopyPdfName = () => {
    const settings = settingsStore.getSettings();
    const rawPrefix = (settings.file_name_prefix || 'RESUME').replace(/[-_\s]+$/, '');
    const finalCompany = studioCompany.trim() || jsonData?.company || jsonData?.name || 'COMPANY';
    const finalRole = studioRole.trim() || jsonData?.role || jsonData?.title || 'ROLE';
    const parts = [rawPrefix, finalRole, finalCompany];
    const pdfName = buildPdfName(...parts) + '.PDF';

    navigator.clipboard.writeText(pdfName);
    alert(`Copied PDF filename to clipboard:\n${pdfName}`);
  };

  const handleSaveConfig = async () => {
    const finalCompany = studioCompany.trim() || jsonData?.company || jsonData?.name || jsonData?.company_name || 'Untitled Company';
    const finalRole = studioRole.trim() || jsonData?.role || jsonData?.title || jsonData?.job_title || jsonData?.position || 'Untitled Role';

    if (!jsonValid || savingConfig) return;
    markDraftEdited();
    setSavingConfig(true);
    try {
      if (isCreatingNewApp) {
        await applicationStore.createFromJson({
          company: finalCompany,
          role: finalRole,
          status: studioStatus,
          priority: studioPriority,
          resume_template: jsonData
        });
      } else if (selectedApp) {
        const updatedApp = {
          ...selectedApp,
          company: finalCompany,
          role: finalRole,
          status: studioStatus,
          priority: studioPriority,
          resume_template: jsonData
        };
        await api.updateApplication(selectedApp.id, updatedApp);
        await loadApps();
      }

      // Auto-export PDF copy to local settings location folder if set
      const settings = settingsStore.getSettings();
      if (settings && settings.export_folder) {
        const rawPrefix = (settings.file_name_prefix || 'RESUME').replace(/[-_\s]+$/, '');
        const parts = [rawPrefix, finalRole, finalCompany];
        const pdfName = buildPdfName(...parts);

        api.exportPdfLocal(jsonData, pdfName, previewType, includePhoto).catch(err => {
          console.warn('Local export folder save notice:', err.message);
        });
      }

      closeStudio();
    } catch (e: any) {
      alert('Failed to save application configuration: ' + e.message);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleOpenGmail = (app: Application) => {
    const appJson = app.resume_template || {};
    const company = app.company || appJson.company || appJson.company_name || 'Company';
    const role = app.role || appJson.role || appJson.title || appJson.position || 'Role';
    const contactName = appJson.contact_name || appJson.contactName || app.contact_name || '';
    const toEmail = appJson.email?.to || appJson.contact_email || appJson.to || app.contact_email || app.email?.to || '';
    const ccEmail = appJson.email?.cc || appJson.cc || app.email?.cc || '';
    const applicantName = appJson.personal?.name || appJson.applicant_name || 'Applicant';

    const defaultSubject = `Application for ${role} position - ${applicantName}`;
    const subject = appJson.email?.subject || appJson.subject || app.email?.subject || defaultSubject;

    const defaultBody = `Dear ${contactName ? contactName : 'Hiring Team'},\n\nI am writing to express my strong interest in the ${role} position at ${company}.\n\nMy resume is attached for your review. I would welcome the opportunity to discuss how my background and skills align with your team's needs.\n\nThank you for your time and consideration.\n\nBest regards,\n${applicantName}`;
    const body = appJson.email?.body || appJson.cover_letter?.text || appJson.cover_letter?.body || appJson.body || app.email?.body || defaultBody;

    const url = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(toEmail)}&cc=${encodeURIComponent(ccEmail)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleOpenGmailInStudio = () => {
    const appJson = jsonData || selectedApp?.resume_template || {};
    const company = studioCompany || appJson.company || selectedApp?.company || 'Company';
    const role = studioRole || appJson.role || selectedApp?.role || 'Role';
    const contactName = appJson.contact_name || appJson.contactName || selectedApp?.contact_name || '';
    const toEmail = appJson.email?.to || appJson.contact_email || appJson.to || selectedApp?.contact_email || selectedApp?.email?.to || '';
    const ccEmail = appJson.email?.cc || appJson.cc || selectedApp?.email?.cc || '';
    const applicantName = appJson.personal?.name || appJson.applicant_name || 'Applicant';

    const defaultSubject = `Application for ${role} position - ${applicantName}`;
    const subject = appJson.email?.subject || appJson.subject || selectedApp?.email?.subject || defaultSubject;

    const coverText = appJson.cover_letter?.text || appJson.cover_letter?.body || appJson.email?.body || appJson.body;
    const defaultBody = `Dear ${contactName ? contactName : 'Hiring Team'},\n\nI am writing to express my strong interest in the ${role} position at ${company}.\n\nMy resume is attached for your review. I would welcome the opportunity to discuss how my background and skills align with your team's needs.\n\nThank you for your time and consideration.\n\nBest regards,\n${applicantName}`;
    const body = coverText || selectedApp?.email?.body || defaultBody;

    const url = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(toEmail)}&cc=${encodeURIComponent(ccEmail)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleDeleteApp = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm('Are you sure you want to delete this application?')) {
      await applicationStore.delete(id);
    }
  };

  const handleQuickStatusChange = async (appId: string, newStatus: string) => {
    await applicationStore.update(appId, { status: newStatus });
  };

  const handleToggleSection = (sectionName: string) => {
    if (!jsonData || !jsonValid) return;
    markDraftEdited();
    const sections = { ...(jsonData.sections || {}) };
    sections[sectionName] = !sections[sectionName];
    setJsonData({ ...jsonData, sections });
  };

  // Bulk actions triggers
  const handleBulkDelete = async () => {
    if (confirm(`Are you sure you want to delete ${selectedIds.length} selected applications?`)) {
      await applicationStore.bulkDelete(selectedIds);
      setSelectedIds([]);
    }
  };

  const handleBulkStatusChange = async (status: string) => {
    await applicationStore.bulkStatusUpdate(selectedIds, status);
    setSelectedIds([]);
  };

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    const ids = sortedApps.map(app => app.id);
    const visible = new Set(ids);
    setSelectedIds(previous => e.target.checked
      ? [...new Set([...previous, ...ids])]
      : previous.filter(id => !visible.has(id)));
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  // Memoized Filtering & Sorting
  const sortedApps = useMemo(() => {
    const filtered = apps.filter(app => {
      const text = (filterText || '').toLowerCase();
      const matchesText = 
        (app.company || '').toLowerCase().includes(text) ||
        (app.role || '').toLowerCase().includes(text);
      const matchesStatus = statusFilter === 'ALL' || app.status === statusFilter;
      const matchesPriority = priorityFilter === 'ALL' || app.priority === priorityFilter;
      return matchesText && matchesStatus && matchesPriority;
    });

    return [...filtered].sort((a, b) => {
      let result = 0;
      if (sortField === 'company') {
        result = (a.company || '').localeCompare(b.company || '');
      } else if (sortField === 'role') {
        result = (a.role || '').localeCompare(b.role || '');
      } else if (sortField === 'date') {
        const getAppTime = (app: Application) => {
          if (app.created_at) {
            const t = new Date(app.created_at).getTime();
            if (!isNaN(t) && t > 0) return t;
          }
          if (app.date_applied) {
            const t = new Date(app.date_applied).getTime();
            if (!isNaN(t) && t > 0) return t;
          }
          return 0;
        };
        result = getAppTime(a) - getAppTime(b);
        if (result === 0) {
          result = (a.created_at || a.id || '').localeCompare(b.created_at || b.id || '');
        }
      }
      return sortOrder === 'asc' ? result : -result;
    });
  }, [apps, filterText, statusFilter, priorityFilter, sortField, sortOrder]);

  const getStatusBadgeColor = (statusStr: string) => {
    const s = (statusStr || '').toUpperCase().replace(/ /g, '_');
    if (s === 'OFFER') return { bg: 'rgba(5, 150, 105, 0.15)', color: 'var(--success)' };
    if (s === 'INTERVIEW') return { bg: 'rgba(59, 130, 246, 0.15)', color: '#3b82f6' };
    if (s === 'REJECTED') return { bg: 'rgba(220, 38, 38, 0.15)', color: 'var(--danger)' };
    if (s === 'BOT_APPLIED') return { bg: 'rgba(139, 92, 246, 0.15)', color: '#8b5cf6' };
    if (s === 'BOT_PENDING') return { bg: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b' };
    return { bg: 'var(--accent-dim)', color: 'var(--accent)' };
  };

  const getPriorityColor = (p: string) => {
    const pv = (p || '').toUpperCase();
    if (pv === 'HIGH') return 'var(--danger)';
    if (pv === 'LOW') return 'var(--text-muted)';
    return 'var(--warning)';
  };

  const formatAppDate = (app: Application) => {
    const rawDate = app.date_applied || app.created_at || (app as any).date || (app as any).applied_date;
    if (!rawDate) return "—";
    return rawDate.includes('T') ? rawDate.split('T')[0] : rawDate;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Title */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 600, margin: 0 }}>Job Applications</h2>
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>Track positions and configure tailored versions of your resume.</p>
        </div>
        <button className="btn btn-primary" onClick={handleOpenNewAppStudio}>
          <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>add</span> Add Application
        </button>
      </div>

      {/* Control Bar */}
      <div style={{
        display: 'flex',
        gap: '8px',
        flexWrap: 'wrap',
        alignItems: 'center',
        background: 'var(--bg-card)',
        padding: '12px',
        borderRadius: 'var(--radius)',
        border: '1px solid var(--border)'
      }}>
        <input
          type="text"
          className="search-input"
          aria-label="Search applications"
          placeholder="Search by company or role…"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          style={{ flex: 1, minWidth: '160px', maxWidth: '240px' }}
        />

        <select
          className="input-field"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{ width: '120px' }}
        >
          <option value="ALL">All Status</option>
          <option value="APPLIED">Applied</option>
          <option value="BOT_APPLIED">Bot Applied</option>
          <option value="BOT_PENDING">Bot Pending</option>
          <option value="INTERVIEW">Interview</option>
          <option value="OFFER">Offer</option>
          <option value="REJECTED">Rejected</option>
        </select>

        <select
          className="input-field"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          style={{ width: '120px' }}
        >
          <option value="ALL">All Priority</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>

        <select
          className="input-field"
          value={`${sortField}-${sortOrder}`}
          onChange={(e) => {
            const [field, order] = e.target.value.split('-');
            setSortField(field);
            setSortOrder(order as any);
          }}
          style={{ width: '140px' }}
        >
          <option value="date-desc">Newest First</option>
          <option value="date-asc">Oldest First</option>
          <option value="company-asc">Company A-Z</option>
          <option value="company-desc">Company Z-A</option>
        </select>

        <button
          className="btn btn-secondary btn-sm"
          onClick={handleSyncToSheets}
          disabled={syncingSheets}
          title="Sync all current and historical applications to Google Sheet"
          style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.78rem' }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#10b981' }}>table_chart</span>
          {syncingSheets ? 'Syncing...' : 'Sync Sheets'}
        </button>

        {/* Bulk action buttons */}
        {selectedIds.length > 0 && (
          <div style={{ display: 'flex', gap: '6px', marginLeft: 'auto', alignItems: 'center' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginRight: '4px' }}>
              {selectedIds.length} selected
            </span>
            <button className="btn btn-secondary btn-sm" onClick={() => handleBulkStatusChange('INTERVIEW')}>
              Interview
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => handleBulkStatusChange('OFFER')}>
              Offer
            </button>
            <button className="btn btn-danger btn-sm" onClick={handleBulkDelete}>
              Delete
            </button>
          </div>
        )}
      </div>

      {loading && <LoadingState label={apps.length ? 'Refreshing applications…' : 'Loading applications…'} skeleton={!apps.length} />}
      {error && <div className="loading-error" role="alert">{error} <button className="btn btn-secondary" onClick={loadApps}>Retry</button></div>}

      {!loading && !error && sortedApps.length === 0 && (
        <p className="loading-state-panel">{apps.length ? 'No applications match these filters.' : 'No applications yet. Use Add Application to get started.'}</p>
      )}

      {/* ── DESKTOP: Table View ── */}
      {!isMobile && sortedApps.length > 0 && <div className="app-table-wrapper" style={{
        background: 'var(--bg-card)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        overflow: 'hidden'
      }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
          <thead>
            <tr style={{ background: 'var(--bg-surface)', borderBottom: '1px solid var(--border)', textAlign: 'left' }}>
              <th style={{ padding: 'var(--application-row-padding) 16px', width: '4%' }}>
                <input 
                  type="checkbox" 
                  onChange={handleSelectAll}
                  aria-label="Select all filtered applications"
                  checked={sortedApps.length > 0 && sortedApps.every(app => selectedIds.includes(app.id))}
                />
              </th>
              <th style={{ padding: 'var(--application-row-padding) 16px', width: '22%' }}>Company</th>
              <th style={{ padding: 'var(--application-row-padding) 16px', width: '26%' }}>Role</th>
              <th style={{ padding: 'var(--application-row-padding) 16px', width: '14%' }}>Status</th>
              <th style={{ padding: 'var(--application-row-padding) 16px', width: '12%' }}>Priority</th>
              <th style={{ padding: 'var(--application-row-padding) 16px', width: '12%' }}>Applied Date</th>
              <th style={{ padding: 'var(--application-row-padding) 16px', textAlign: 'right', width: '10%' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {sortedApps.map((app) => {
              const badge = getStatusBadgeColor(app.status);
              const isSelected = selectedIds.includes(app.id);
              return (
                <tr key={app.id} style={{ borderBottom: '1px solid var(--border-soft)', background: isSelected ? 'var(--bg-hover)' : 'transparent' }}>
                  <td style={{ padding: 'var(--application-row-padding) 16px' }}>
                    <input 
                      type="checkbox" 
                      aria-label={`Select ${app.company} application`}
                      checked={isSelected}
                      onChange={() => handleToggleSelect(app.id)}
                    />
                  </td>
                  <td style={{ padding: 'var(--application-row-padding) 16px', fontWeight: 600 }}>{app.company}</td>
                  <td style={{ padding: 'var(--application-row-padding) 16px' }}>{app.role}</td>
                  <td style={{ padding: 'var(--application-row-padding) 16px' }}>
                    <select
                      aria-label={`Status for ${app.company}`}
                      value={app.status || 'APPLIED'}
                      onChange={(e) => handleQuickStatusChange(app.id, e.target.value)}
                      style={{
                        padding: '2px 8px',
                        borderRadius: '4px',
                        fontSize: '10px',
                        fontWeight: 600,
                        background: badge.bg,
                        color: badge.color,
                        border: 'none',
                        cursor: 'pointer'
                      }}
                    >
                      <option value="APPLIED" style={{ background: 'var(--bg-card)', color: 'var(--text-primary)' }}>APPLIED</option>
                      <option value="BOT_APPLIED" style={{ background: 'var(--bg-card)', color: '#8b5cf6' }}>BOT APPLIED</option>
                      <option value="BOT_PENDING" style={{ background: 'var(--bg-card)', color: '#f59e0b' }}>BOT PENDING</option>
                      <option value="INTERVIEW" style={{ background: 'var(--bg-card)', color: '#3b82f6' }}>INTERVIEW</option>
                      <option value="OFFER" style={{ background: 'var(--bg-card)', color: 'var(--success)' }}>OFFER</option>
                      <option value="REJECTED" style={{ background: 'var(--bg-card)', color: 'var(--danger)' }}>REJECTED</option>
                    </select>
                  </td>
                  <td style={{ padding: 'var(--application-row-padding) 16px', fontWeight: 600, color: getPriorityColor(app.priority) }}>
                    {app.priority || 'MEDIUM'}
                  </td>
                  <td style={{ padding: 'var(--application-row-padding) 16px', color: 'var(--text-muted)' }}>{formatAppDate(app)}</td>
                  <td style={{ padding: 'var(--application-row-padding) 16px', textAlign: 'right' }}>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                      <button className="btn btn-secondary btn-sm" onClick={() => handleOpenGmail(app)} title="Open Gmail with pre-filled application details">
                        <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>mail</span> Email
                      </button>
                      <button className="btn btn-secondary btn-sm" onClick={() => handleOpenAppEditor(app)}>
                        Open Studio
                      </button>
                      <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} aria-label={`Delete ${app.company} application`} onClick={(e) => handleDeleteApp(app.id, e)}>
                        <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>delete</span>
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>}

      {/* ── MOBILE: Card Grid View ── */}
      {isMobile && sortedApps.length > 0 && <div className="app-cards-wrapper">
        {sortedApps.map((app) => {
          const badge = getStatusBadgeColor(app.status);
          return (
            <div key={app.id} className="app-card">
              <div className="app-card-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{app.company}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '2px' }}>{app.role}</div>
                </div>
                <select
                  aria-label={`Status for ${app.company}`}
                      value={app.status || 'APPLIED'}
                  onChange={(e) => handleQuickStatusChange(app.id, e.target.value)}
                  style={{
                    padding: '3px 8px',
                    borderRadius: '4px',
                    fontSize: '10px',
                    fontWeight: 600,
                    background: badge.bg,
                    color: badge.color,
                    border: 'none',
                    cursor: 'pointer'
                  }}
                >
                  <option value="APPLIED" style={{ background: 'var(--bg-card)', color: 'var(--text-primary)' }}>APPLIED</option>
                  <option value="BOT_APPLIED" style={{ background: 'var(--bg-card)', color: '#8b5cf6' }}>BOT APPLIED</option>
                  <option value="BOT_PENDING" style={{ background: 'var(--bg-card)', color: '#f59e0b' }}>BOT PENDING</option>
                  <option value="INTERVIEW" style={{ background: 'var(--bg-card)', color: '#3b82f6' }}>INTERVIEW</option>
                  <option value="OFFER" style={{ background: 'var(--bg-card)', color: 'var(--success)' }}>OFFER</option>
                  <option value="REJECTED" style={{ background: 'var(--bg-card)', color: 'var(--danger)' }}>REJECTED</option>
                </select>
              </div>
              <div className="app-card-row" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                <span>Priority: <strong style={{ color: getPriorityColor(app.priority) }}>{app.priority || 'MEDIUM'}</strong></span>
                <span>{formatAppDate(app)}</span>
              </div>
              <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                <button className="btn btn-secondary btn-sm" onClick={() => handleOpenGmail(app)} title="Open Gmail">
                  <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>mail</span> Email
                </button>
                <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={() => handleOpenAppEditor(app)}>
                  Open Studio
                </button>
                <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} aria-label={`Delete ${app.company} application`} onClick={(e) => handleDeleteApp(app.id, e)}>
                  <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>delete</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>}

      {/* Full-screen Studio Modal */}
      {showStudioModal && jsonData && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', zIndex: 1200, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className="studio-modal" style={{ background: 'var(--bg-base)', width: '96%', height: '94vh', display: 'flex', flexDirection: 'column', border: '1px solid var(--border)', borderRadius: '12px', overflow: 'hidden' }}>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-card)', flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <input
                    type="text"
                    aria-label="Company name"
                    placeholder="Company name"
                    value={studioCompany}
                    onChange={e => setStudioCompany(e.target.value)}
                    style={{
                      fontWeight: 700,
                      fontSize: '0.95rem',
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border)',
                      borderRadius: '4px',
                      padding: '3px 8px',
                      color: 'var(--text-primary)',
                      minWidth: '180px'
                    }}
                  />
                  <input
                    type="text"
                    aria-label="Role title"
                    placeholder="Role title"
                    value={studioRole}
                    onChange={e => setStudioRole(e.target.value)}
                    style={{
                      fontSize: '0.78rem',
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border)',
                      borderRadius: '4px',
                      padding: '2px 8px',
                      color: 'var(--text-muted)',
                      minWidth: '180px'
                    }}
                  />
                </div>

                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <select
                    className="input-field"
                    value={studioStatus}
                    onChange={e => setStudioStatus(e.target.value)}
                    style={{ fontSize: '0.75rem', padding: '3px 6px', height: 'auto', width: '110px' }}
                  >
                    <option value="APPLIED">Applied</option>
                    <option value="BOT_APPLIED">Bot Applied</option>
                    <option value="BOT_PENDING">Bot Pending</option>
                    <option value="INTERVIEW">Interview</option>
                    <option value="OFFER">Offer</option>
                    <option value="REJECTED">Rejected</option>
                  </select>

                  <select
                    className="input-field"
                    value={studioPriority}
                    onChange={e => setStudioPriority(e.target.value)}
                    style={{ fontSize: '0.75rem', padding: '3px 6px', height: 'auto', width: '110px' }}
                  >
                    <option value="HIGH">High Priority</option>
                    <option value="MEDIUM">Medium Priority</option>
                    <option value="LOW">Low Priority</option>
                  </select>
                </div>
              </div>

              {/* Mobile tabs switch buttons */}
              <div className="mobile-only" style={{ gap: '4px', background: 'var(--bg-surface)', padding: '2px', borderRadius: '6px', border: '1px solid var(--border)' }}>
                <button className={`btn btn-sm ${activeMobileTab === 'editor' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setActiveMobileTab('editor')}>
                  Editor
                </button>
                <button className={`btn btn-sm ${activeMobileTab === 'preview' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setActiveMobileTab('preview')}>
                  Preview
                </button>
              </div>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={handleCopyPdfName}
                  style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.78rem' }}
                  title="Copy generated PDF filename to clipboard"
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>content_copy</span> Copy PDF Name
                </button>

                <button
                  className="btn btn-secondary btn-sm"
                  onClick={handleOpenGmailInStudio}
                  style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.78rem' }}
                  title="Open Gmail with pre-filled application details"
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>mail</span> Open Gmail
                </button>

                <button
                  className="btn btn-secondary btn-sm"
                  onClick={handleOpenStudioSettings}
                  style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.78rem' }}
                  title="Configure PDF Naming Prefix and Export Location"
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>settings</span> PDF Settings
                </button>

                <button className="btn btn-ghost" onClick={closeStudio}>
                  <span className="material-symbols-outlined">close</span>
                </button>
              </div>
            </div>

            <div className="studio-grid" style={{ overflowY: 'auto' }}>
              {/* Json Editor Pane */}
              <div className={`editor-pane ${activeMobileTab === 'preview' ? 'hidden-mobile' : ''}`} style={{ display: 'flex', flexDirection: 'column', gap: '8px', minHeight: '300px', flex: 1, height: '100%' }}>
                <SectionToggleBar sections={jsonData.sections} onToggleSection={handleToggleSection} />
                <div className="studio-editor-frame">
                  <JsonEditor value={jsonData} onEdit={markDraftEdited} onChange={setJsonData} onValidityChange={setJsonValid} />
                </div>
              </div>

              {/* Preview Pane */}
              <div className={`preview-pane ${activeMobileTab === 'editor' ? 'hidden-mobile' : ''}`} style={{ display: 'flex', flexDirection: 'column', flex: 1, height: '100%' }}>
                <LivePdfPreview
                  jsonPayload={jsonData}
                  canCompile={jsonValid}
                  fileLabel={[studioRole.trim(), studioCompany.trim()].filter(Boolean).join('-')}
                  previewType={previewType}
                  includePhoto={includePhoto}
                  onToggleType={setPreviewType}
                  onTogglePhoto={setIncludePhoto}
                />
              </div>
            </div>

            {/* Modal footer */}
            <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: '8px', background: 'var(--bg-card)', flexShrink: 0 }}>
              <button className="btn btn-secondary" onClick={closeStudio}>Close Studio</button>
              <button className="btn btn-primary" onClick={handleSaveConfig} disabled={savingConfig || !jsonValid}>
                {savingConfig ? (isCreatingNewApp ? 'Creating...' : 'Saving...') : (isCreatingNewApp ? 'Create Application' : 'Save Configuration')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Studio Settings Dialog Modal */}
      {showStudioSettings && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 1400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '12px', width: '100%', maxWidth: '480px', overflow: 'hidden' }}>
            <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 700, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span className="material-symbols-outlined" style={{ fontSize: '18px', color: 'var(--accent)' }}>settings</span>
                PDF Naming & Export Settings
              </span>
              <button className="btn btn-ghost" onClick={() => setShowStudioSettings(false)} style={{ padding: '4px' }}>
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '4px' }}>File Name Prefix</label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="e.g. RESUME- or Bibin_Raju-"
                  value={settingPrefix}
                  onChange={e => setSettingPrefix(e.target.value)}
                />
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Prefix used when generating and downloading PDF files.</span>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '4px' }}>Export Destination Folder</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    className="input-field"
                    placeholder="/path/to/export/folder"
                    value={settingFolder}
                    onChange={e => setSettingFolder(e.target.value)}
                    style={{ flex: 1 }}
                  />
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowFolderPicker(true)}>
                    Pick...
                  </button>
                </div>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Local folder path on system where PDFs are saved.</span>
              </div>

              <DeviceFolderPicker compact />

              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '4px' }}>Google Apps Script Webhook URL</label>
                <input
                  type="url"
                  className="input-field"
                  placeholder="https://script.google.com/macros/s/.../exec"
                  value={settingSheetsUrl}
                  onChange={e => setSettingSheetsUrl(e.target.value)}
                />
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Web app URL to sync job applications to Google Sheets.</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowStudioSettings(false)}>Cancel</button>
                <button type="button" className="btn btn-primary" onClick={handleSaveStudioSettings}>Save Settings</button>
              </div>
            </div>
          </div>
        </div>
      )}

      <FolderPickerModal
        open={showFolderPicker}
        initialPath={settingFolder}
        onSelect={setSettingFolder}
        onClose={() => setShowFolderPicker(false)}
      />
    </div>
  );
}
