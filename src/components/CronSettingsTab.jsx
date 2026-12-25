import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
    FiClock, FiBell, FiGift, FiAward, FiCalendar, FiSave, FiRefreshCw,
    FiCheckCircle, FiXCircle, FiAlertTriangle, FiMinusCircle, FiSearch, FiX, FiList, FiSliders
} from 'react-icons/fi';
import API_BASE_URL from '../config/api.config';
import MultiSelectDropdown from './MultiSelectDropdown';
import ModernLoader from './ModernLoader';

const parseCronToTime = (cronStr) => {
    const parts = (cronStr || '').trim().split(/\s+/);
    let minute = 0;
    let hour24 = 8;
    if (parts.length === 5) {
        const m = parseInt(parts[0], 10);
        const h = parseInt(parts[1], 10);
        if (!isNaN(m) && m >= 0 && m <= 59) minute = m;
        if (!isNaN(h) && h >= 0 && h <= 23) hour24 = h;
    }
    const ampm = hour24 >= 12 ? 'PM' : 'AM';
    let hour12 = hour24 % 12;
    if (hour12 === 0) hour12 = 12;
    return { hour12, minute, ampm };
};

const formatTimeToCron = (hour12, minute, ampm) => {
    let hour24 = parseInt(hour12, 10);
    if (ampm === 'PM' && hour24 !== 12) hour24 += 12;
    if (ampm === 'AM' && hour24 === 12) hour24 = 0;
    return `${parseInt(minute, 10)} ${hour24} * * *`;
};

const STATUS_BADGE = {
    success: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    sent: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    partial: 'bg-amber-100 text-amber-800 border-amber-200',
    skipped: 'bg-slate-100 text-slate-700 border-slate-200',
    not_sent: 'bg-slate-100 text-slate-600 border-slate-200',
    failed: 'bg-red-100 text-red-800 border-red-200',
    running: 'bg-blue-100 text-blue-800 border-blue-200'
};

const StatusBadge = ({ status }) => {
    const label = (status || 'unknown').replace('_', ' ').toUpperCase();
    const cls = STATUS_BADGE[status] || 'bg-gray-100 text-gray-700 border-gray-200';
    return (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-full border whitespace-nowrap ${cls}`}>
            {status === 'success' || status === 'sent' ? <FiCheckCircle size={11} /> : null}
            {status === 'failed' ? <FiXCircle size={11} /> : null}
            {status === 'partial' ? <FiAlertTriangle size={11} /> : null}
            {status === 'skipped' || status === 'not_sent' ? <FiMinusCircle size={11} /> : null}
            {label}
        </span>
    );
};

export default function CronSettingsTab({ settings, roles, savingKey, onSettingChange, onSaveSetting }) {
    const [subTab, setSubTab] = useState('schedules'); // 'schedules' | 'logs'
    const [cronStatus, setCronStatus] = useState([]);
    const [timezone, setTimezone] = useState(settings.application_timezone || 'Asia/Kolkata');
    const [logs, setLogs] = useState([]);
    const [loadingLogs, setLoadingLogs] = useState(false);
    const [filterCron, setFilterCron] = useState('all');
    const [filterStatus, setFilterStatus] = useState('all');
    const [page, setPage] = useState(1);
    const [pagination, setPagination] = useState({ total: 0, totalPages: 1 });

    // Log detail modal state
    const [selectedLog, setSelectedLog] = useState(null);
    const [entries, setEntries] = useState([]);
    const [loadingEntries, setLoadingEntries] = useState(false);
    const [entryStatusFilter, setEntryStatusFilter] = useState('all');
    const [entrySearch, setEntrySearch] = useState('');

    const fetchCronStatus = useCallback(async () => {
        try {
            const token = localStorage.getItem('token');
            const res = await axios.get(`${API_BASE_URL}/api/crons/status`, {
                headers: { 'x-access-token': token }
            });
            setCronStatus(res.data?.crons || []);
            if (res.data?.timezone) setTimezone(res.data.timezone);
        } catch (err) {
            console.error('Error loading cron status:', err);
        }
    }, []);

    const fetchLogs = useCallback(async () => {
        setLoadingLogs(true);
        try {
            const token = localStorage.getItem('token');
            const params = new URLSearchParams({
                page: String(page),
                limit: '15'
            });
            if (filterCron !== 'all') params.append('cron_name', filterCron);
            if (filterStatus !== 'all') params.append('status', filterStatus);

            const res = await axios.get(`${API_BASE_URL}/api/crons/logs?${params.toString()}`, {
                headers: { 'x-access-token': token }
            });
            setLogs(res.data?.logs || []);
            setPagination(res.data?.pagination || { total: 0, totalPages: 1 });
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to load cron audit logs.');
        } finally {
            setLoadingLogs(false);
        }
    }, [page, filterCron, filterStatus]);

    const fetchLogDetails = useCallback(async (logId, statusVal = 'all', searchVal = '') => {
        setLoadingEntries(true);
        try {
            const token = localStorage.getItem('token');
            const params = new URLSearchParams();
            if (statusVal !== 'all') params.append('status', statusVal);
            if (searchVal.trim()) params.append('search', searchVal.trim());

            const res = await axios.get(`${API_BASE_URL}/api/crons/logs/${logId}?${params.toString()}`, {
                headers: { 'x-access-token': token }
            });
            setSelectedLog(res.data?.log || null);
            setEntries(res.data?.entries || []);
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to load cron execution details.');
        } finally {
            setLoadingEntries(false);
        }
    }, []);

    useEffect(() => {
        fetchCronStatus();
    }, [fetchCronStatus]);

    useEffect(() => {
        if (subTab === 'logs') {
            fetchLogs();
        }
    }, [subTab, fetchLogs]);

    const handleOpenDetails = (log) => {
        setSelectedLog(log);
        setEntryStatusFilter('all');
        setEntrySearch('');
        fetchLogDetails(log.id, 'all', '');
    };

    const cronGroups = [
        {
            cronName: 'pending_request_reminder',
            title: 'Pending Request Reminders',
            description: 'Daily email reminders to managers for overdue pending Leave, Time-Off, and On-Duty requests.',
            icon: <FiBell className="text-amber-600" />,
            settings: [
                {
                    key: 'enable_pending_request_reminders',
                    label: 'Enable Reminders',
                    type: 'select',
                    options: [{ value: 'true', label: 'Enabled' }, { value: 'false', label: 'Disabled' }]
                },
                {
                    key: 'pending_request_reminder_days',
                    label: 'Reminder Delay (Days)',
                    type: 'number',
                    min: 1,
                    max: 30,
                    unit: 'days'
                },
                {
                    key: 'pending_request_reminder_schedule',
                    label: 'Daily Schedule',
                    type: 'cron-time'
                }
            ]
        },
        {
            cronName: 'birthday_notifications',
            title: 'Birthday Notifications & Wishes',
            description: 'Daily birthday wish emails to celebrants and summary digest to selected roles.',
            icon: <FiGift className="text-pink-500" />,
            settings: [
                {
                    key: 'enable_birthday_notifications',
                    label: 'Enable Birthday Job',
                    type: 'select',
                    options: [{ value: 'true', label: 'Enabled' }, { value: 'false', label: 'Disabled' }]
                },
                {
                    key: 'enable_birthday_wish_emails',
                    label: 'Send Wish Emails to Staff',
                    type: 'select',
                    options: [{ value: 'true', label: 'Enabled' }, { value: 'false', label: 'Disabled' }]
                },
                {
                    key: 'birthday_notification_schedule',
                    label: 'Daily Schedule',
                    type: 'cron-time'
                },
                {
                    key: 'birthday_digest_recipient_roles',
                    label: 'Digest Recipient Roles',
                    type: 'multiselect',
                    emptyHint: 'None selected — falls back to roles with the birthday permission.'
                }
            ]
        },
        {
            cronName: 'anniversary_notifications',
            title: 'Work Anniversary Notifications & Wishes',
            description: 'Daily work anniversary wish emails to celebrants and summary digest to selected roles.',
            icon: <FiAward className="text-teal-600" />,
            settings: [
                {
                    key: 'enable_anniversary_notifications',
                    label: 'Enable Anniversary Job',
                    type: 'select',
                    options: [{ value: 'true', label: 'Enabled' }, { value: 'false', label: 'Disabled' }]
                },
                {
                    key: 'enable_anniversary_wish_emails',
                    label: 'Send Wish Emails to Staff',
                    type: 'select',
                    options: [{ value: 'true', label: 'Enabled' }, { value: 'false', label: 'Disabled' }]
                },
                {
                    key: 'anniversary_notification_schedule',
                    label: 'Daily Schedule',
                    type: 'cron-time'
                },
                {
                    key: 'anniversary_digest_recipient_roles',
                    label: 'Digest Recipient Roles',
                    type: 'multiselect',
                    emptyHint: 'None selected — falls back to roles with the anniversary permission.'
                }
            ]
        }
    ];

    const rolloverStatus = cronStatus.find(c => c.cron_name === 'annual_year_rollover');

    const formatDateTime = (dt) => {
        if (!dt) return '—';
        try {
            return new Intl.DateTimeFormat('en-US', {
                timeZone: timezone,
                year: 'numeric',
                month: 'short',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            }).format(new Date(dt));
        } catch {
            return new Date(dt).toLocaleString();
        }
    };

    return (
        <div className="space-y-4">
            {/* Header Card */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
                <div className="bg-gradient-to-r from-indigo-50 to-slate-50 px-6 py-4 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-white rounded-lg shadow-sm">
                            <FiClock className="text-indigo-600" />
                        </div>
                        <div>
                            <h2 className="text-lg font-semibold text-gray-800">Cron Jobs & Audit Logs</h2>
                            <p className="text-sm text-gray-500">Manage all scheduled job settings and inspect per-user execution logs ({timezone})</p>
                        </div>
                    </div>
                    <div className="inline-flex bg-white p-1 rounded-lg border border-gray-200 shadow-xs">
                        <button
                            type="button"
                            onClick={() => setSubTab('schedules')}
                            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition cursor-pointer ${subTab === 'schedules' ? 'bg-indigo-600 text-white' : 'text-gray-600 hover:bg-gray-100'}`}
                        >
                            <FiSliders size={13} /> Schedules & Settings
                        </button>
                        <button
                            type="button"
                            onClick={() => setSubTab('logs')}
                            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition cursor-pointer ${subTab === 'logs' ? 'bg-indigo-600 text-white' : 'text-gray-600 hover:bg-gray-100'}`}
                        >
                            <FiList size={13} /> Audit Logs
                        </button>
                    </div>
                </div>

                {subTab === 'schedules' ? (
                    <div className="p-6 space-y-6">
                        {cronGroups.map(group => {
                            const statusInfo = cronStatus.find(c => c.cron_name === group.cronName);
                            const lastLog = statusInfo?.latest_log;
                            return (
                                <div key={group.cronName} className="border border-gray-200 rounded-xl overflow-hidden">
                                    <div className="bg-slate-50 px-5 py-3 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-2.5">
                                            <span className="p-1.5 bg-white rounded-md border border-gray-200">{group.icon}</span>
                                            <div>
                                                <h3 className="text-sm font-bold text-gray-900">{group.title}</h3>
                                                <p className="text-xs text-gray-500">{group.description}</p>
                                            </div>
                                        </div>
                                        {lastLog ? (
                                            <div className="flex items-center gap-2">
                                                <span className="text-[11px] text-gray-500">Last run: {formatDateTime(lastLog.started_at)}</span>
                                                <StatusBadge status={lastLog.status} />
                                            </div>
                                        ) : (
                                            <span className="text-[11px] text-gray-400 italic">No recorded runs yet</span>
                                        )}
                                    </div>
                                    <div className="divide-y divide-gray-100">
                                        {group.settings.map(s => (
                                            <div key={s.key} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-gray-50/60">
                                                <div className="min-w-[200px] flex-1">
                                                    <p className="text-sm font-medium text-gray-900">{s.label}</p>
                                                </div>
                                                <div className="flex items-center gap-2 flex-1 justify-end max-w-md">
                                                    {s.type === 'select' && (
                                                        <select
                                                            value={settings[s.key] ?? 'true'}
                                                            onChange={(e) => onSettingChange(s.key, e.target.value)}
                                                            className="w-40 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                                        >
                                                            {s.options.map(opt => (
                                                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                                                            ))}
                                                        </select>
                                                    )}
                                                    {s.type === 'number' && (
                                                        <div className="flex items-center gap-2">
                                                            <input
                                                                type="number"
                                                                min={s.min}
                                                                max={s.max}
                                                                value={settings[s.key] ?? ''}
                                                                onChange={(e) => onSettingChange(s.key, e.target.value)}
                                                                className="w-24 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                                            />
                                                            {s.unit && <span className="text-xs text-gray-500 font-medium">{s.unit}</span>}
                                                        </div>
                                                    )}
                                                    {s.type === 'cron-time' && (() => {
                                                        const t = parseCronToTime(settings[s.key] || '0 8 * * *');
                                                        return (
                                                            <div className="flex items-center gap-1.5">
                                                                <select
                                                                    value={t.hour12}
                                                                    onChange={(e) => onSettingChange(s.key, formatTimeToCron(e.target.value, t.minute, t.ampm))}
                                                                    className="px-2 py-2 border border-gray-300 rounded-lg text-sm"
                                                                >
                                                                    {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(h => (
                                                                        <option key={h} value={h}>{String(h).padStart(2, '0')}</option>
                                                                    ))}
                                                                </select>
                                                                <span className="text-gray-400 font-bold">:</span>
                                                                <select
                                                                    value={t.minute}
                                                                    onChange={(e) => onSettingChange(s.key, formatTimeToCron(t.hour12, e.target.value, t.ampm))}
                                                                    className="px-2 py-2 border border-gray-300 rounded-lg text-sm"
                                                                >
                                                                    {[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].map(m => (
                                                                        <option key={m} value={m}>{String(m).padStart(2, '0')}</option>
                                                                    ))}
                                                                </select>
                                                                <select
                                                                    value={t.ampm}
                                                                    onChange={(e) => onSettingChange(s.key, formatTimeToCron(t.hour12, t.minute, e.target.value))}
                                                                    className="px-2 py-2 border border-gray-300 rounded-lg text-sm"
                                                                >
                                                                    <option value="AM">AM</option>
                                                                    <option value="PM">PM</option>
                                                                </select>
                                                            </div>
                                                        );
                                                    })()}
                                                    {s.type === 'multiselect' && (() => {
                                                        const currentUser = JSON.parse(localStorage.getItem('user') || '{}');
                                                        const currentRoleObj = roles.find(r => Number(r.id) === Number(currentUser.role));
                                                        const currentUserLevel = currentRoleObj?.hierarchy_level ?? 999;
                                                        return (
                                                        <div className="flex-1 min-w-[220px]">
                                                            <MultiSelectDropdown
                                                                options={[...roles]
                                                                    .sort((a, b) =>
                                                                        (a.hierarchy_level ?? 999) - (b.hierarchy_level ?? 999) ||
                                                                        String(a.display_name || a.name).localeCompare(String(b.display_name || b.name))
                                                                    )
                                                                    .map(r => ({
                                                                        value: String(r.id),
                                                                        label: r.display_name || r.name,
                                                                        meta: r.hierarchy_level !== undefined ? `Level ${r.hierarchy_level}` : undefined,
                                                                        disabled: (r.hierarchy_level ?? 999) < currentUserLevel
                                                                    }))}
                                                                selected={
                                                                    settings[s.key]
                                                                        ? String(settings[s.key]).split(',').map(v => v.trim()).filter(Boolean)
                                                                        : []
                                                                }
                                                                onChange={(vals) => onSettingChange(s.key, vals.join(','))}
                                                                placeholder="Select roles..."
                                                                emptyHint={s.emptyHint}
                                                            />
                                                        </div>
                                                        );
                                                    })()}
                                                    <button
                                                        type="button"
                                                        disabled={savingKey === s.key}
                                                        onClick={async () => {
                                                            await onSaveSetting(s.key);
                                                            fetchCronStatus();
                                                        }}
                                                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg transition disabled:opacity-50 cursor-pointer shrink-0"
                                                    >
                                                        <FiSave size={13} />
                                                        {savingKey === s.key ? 'Saving...' : 'Save'}
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            );
                        })}

                        {/* Annual Year Rollover (fixed Jan 1 schedule) */}
                        <div className="border border-gray-200 rounded-xl overflow-hidden">
                            <div className="bg-slate-50 px-5 py-3 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2.5">
                                    <span className="p-1.5 bg-white rounded-md border border-gray-200">
                                        <FiCalendar className="text-indigo-600" />
                                    </span>
                                    <div>
                                        <h3 className="text-sm font-bold text-gray-900">Annual Year Rollover & New Year Wishes</h3>
                                        <p className="text-xs text-gray-500">Runs automatically on <strong>Jan 1 at 12:00 AM</strong> ({timezone}). Resets active staff quotas (Casual Leave: 6, Sick Leave: 6, no carry-forward) and sends New Year wishes.</p>
                                    </div>
                                </div>
                                {rolloverStatus?.latest_log ? (
                                    <div className="flex items-center gap-2">
                                        <span className="text-[11px] text-gray-500">Last run: {formatDateTime(rolloverStatus.latest_log.started_at)}</span>
                                        <StatusBadge status={rolloverStatus.latest_log.status} />
                                    </div>
                                ) : (
                                    <span className="text-[11px] text-gray-400 italic">No recorded runs yet</span>
                                )}
                            </div>
                            <div className="px-5 py-3 text-xs text-gray-600 flex flex-wrap items-center gap-4">
                                <span><strong>Schedule:</strong> <code>0 0 1 1 *</code> (Yearly, Jan 1)</span>
                                <span><strong>Last Completed Year:</strong> {rolloverStatus?.last_run_year || 'None'}</span>
                            </div>
                        </div>
                    </div>
                ) : (
                    /* AUDIT LOGS VIEW */
                    <div className="p-6 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <select
                                    value={filterCron}
                                    onChange={(e) => { setFilterCron(e.target.value); setPage(1); }}
                                    className="px-3 py-2 text-xs font-semibold border border-gray-300 rounded-lg bg-white"
                                >
                                    <option value="all">All Cron Jobs</option>
                                    <option value="pending_request_reminder">Pending Request Reminders</option>
                                    <option value="birthday_notifications">Birthday Notifications</option>
                                    <option value="anniversary_notifications">Anniversary Notifications</option>
                                    <option value="annual_year_rollover">Annual Year Rollover</option>
                                </select>
                                <select
                                    value={filterStatus}
                                    onChange={(e) => { setFilterStatus(e.target.value); setPage(1); }}
                                    className="px-3 py-2 text-xs font-semibold border border-gray-300 rounded-lg bg-white"
                                >
                                    <option value="all">All Statuses</option>
                                    <option value="success">Success</option>
                                    <option value="partial">Partial</option>
                                    <option value="skipped">Skipped</option>
                                    <option value="failed">Failed</option>
                                </select>
                            </div>
                            <button
                                type="button"
                                onClick={() => { fetchLogs(); fetchCronStatus(); }}
                                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 cursor-pointer"
                            >
                                <FiRefreshCw size={13} /> Refresh
                            </button>
                        </div>

                        {loadingLogs ? (
                            <div className="py-12 relative">
                                <ModernLoader size="container" message="Loading cron audit logs..." fullScreen={false} />
                            </div>
                        ) : logs.length === 0 ? (
                            <div className="text-center py-12 border border-dashed border-gray-300 rounded-xl bg-gray-50">
                                <FiClock className="mx-auto text-gray-400 mb-2" size={28} />
                                <p className="text-sm font-semibold text-gray-700">No cron execution logs found yet</p>
                                <p className="text-xs text-gray-500 mt-1">Logs will appear here automatically after scheduled or manual cron runs.</p>
                            </div>
                        ) : (
                            <div className="overflow-x-auto border border-gray-200 rounded-xl">
                                <table className="w-full text-left border-collapse">
                                    <thead className="bg-slate-50 border-b border-gray-200">
                                        <tr>
                                            <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-gray-600">Cron Job</th>
                                            <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-gray-600">Started At</th>
                                            <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-gray-600">Status</th>
                                            <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-gray-600 text-center">Active</th>
                                            <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-gray-600 text-center">Sent</th>
                                            <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-gray-600 text-center">Failed</th>
                                            <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-gray-600 text-center">Not Sent / Skip</th>
                                            <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-gray-600 text-right">Details</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {logs.map(log => (
                                            <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                                                <td className="px-4 py-3">
                                                    <div className="text-xs font-bold text-gray-900">{log.cron_label}</div>
                                                    <div className="text-[10px] text-gray-500 uppercase tracking-wide">{log.trigger_type} • {log.duration_ms != null ? `${log.duration_ms}ms` : '—'}</div>
                                                </td>
                                                <td className="px-4 py-3 text-xs text-gray-600 whitespace-nowrap">{formatDateTime(log.started_at)}</td>
                                                <td className="px-4 py-3"><StatusBadge status={log.status} /></td>
                                                <td className="px-4 py-3 text-xs font-bold text-gray-700 text-center">{log.total_users}</td>
                                                <td className="px-4 py-3 text-xs font-bold text-emerald-700 text-center">{log.sent_count}</td>
                                                <td className="px-4 py-3 text-xs font-bold text-red-600 text-center">{log.failed_count}</td>
                                                <td className="px-4 py-3 text-xs font-bold text-slate-500 text-center">{log.skipped_count}</td>
                                                <td className="px-4 py-3 text-right">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenDetails(log)}
                                                        className="px-2.5 py-1.5 text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg cursor-pointer"
                                                    >
                                                        View Users
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        {pagination.totalPages > 1 && (
                            <div className="flex items-center justify-between text-xs text-gray-600 pt-2">
                                <span>Total runs: {pagination.total}</span>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        disabled={page <= 1}
                                        onClick={() => setPage(p => Math.max(1, p - 1))}
                                        className="px-3 py-1 border border-gray-300 rounded-md disabled:opacity-40 cursor-pointer"
                                    >
                                        Prev
                                    </button>
                                    <span>Page {page} of {pagination.totalPages}</span>
                                    <button
                                        type="button"
                                        disabled={page >= pagination.totalPages}
                                        onClick={() => setPage(p => p + 1)}
                                        className="px-3 py-1 border border-gray-300 rounded-md disabled:opacity-40 cursor-pointer"
                                    >
                                        Next
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Per-User Audit Detail Modal */}
            {selectedLog && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden">
                        <div className="px-6 py-4 bg-slate-50 border-b border-gray-200 flex items-start justify-between gap-4">
                            <div>
                                <div className="flex items-center gap-2.5">
                                    <h3 className="text-base font-bold text-gray-900">{selectedLog.cron_label}</h3>
                                    <StatusBadge status={selectedLog.status} />
                                </div>
                                <p className="text-xs text-gray-600 mt-1">{selectedLog.summary}</p>
                                <p className="text-[11px] text-gray-500 mt-0.5">
                                    Started: {formatDateTime(selectedLog.started_at)} • Trigger: {selectedLog.trigger_type} • Duration: {selectedLog.duration_ms != null ? `${selectedLog.duration_ms}ms` : '—'}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelectedLog(null)}
                                className="p-1.5 text-gray-500 hover:bg-gray-200 rounded-lg cursor-pointer"
                            >
                                <FiX size={18} />
                            </button>
                        </div>

                        <div className="px-6 py-3 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3 bg-white">
                            <div className="relative flex-1 min-w-[200px] max-w-sm">
                                <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={14} />
                                <input
                                    type="text"
                                    value={entrySearch}
                                    onChange={(e) => {
                                        setEntrySearch(e.target.value);
                                        fetchLogDetails(selectedLog.id, entryStatusFilter, e.target.value);
                                    }}
                                    placeholder="Search employee, email, or details..."
                                    className="w-full pl-9 pr-3 py-1.5 text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                />
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                                {[
                                    { id: 'all', label: 'All' },
                                    { id: 'sent', label: 'Sent' },
                                    { id: 'not_sent', label: 'Not Sent' },
                                    { id: 'skipped', label: 'Skipped' },
                                    { id: 'failed', label: 'Failed' }
                                ].map(opt => (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => {
                                            setEntryStatusFilter(opt.id);
                                            fetchLogDetails(selectedLog.id, opt.id, entrySearch);
                                        }}
                                        className={`px-2.5 py-1 text-[11px] font-bold rounded-full border transition cursor-pointer ${entryStatusFilter === opt.id ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="overflow-y-auto flex-1">
                            {loadingEntries ? (
                                <div className="py-12 relative">
                                    <ModernLoader size="container" message="Loading user details..." fullScreen={false} />
                                </div>
                            ) : entries.length === 0 ? (
                                <p className="text-center text-sm text-gray-500 py-10">No matching user records for this run.</p>
                            ) : (
                                <table className="w-full text-left border-collapse">
                                    <thead className="bg-slate-50 border-b border-gray-200 sticky top-0">
                                        <tr>
                                            <th className="px-5 py-2.5 text-[10px] font-black uppercase tracking-wider text-gray-600">Employee</th>
                                            <th className="px-5 py-2.5 text-[10px] font-black uppercase tracking-wider text-gray-600">Action</th>
                                            <th className="px-5 py-2.5 text-[10px] font-black uppercase tracking-wider text-gray-600">Status</th>
                                            <th className="px-5 py-2.5 text-[10px] font-black uppercase tracking-wider text-gray-600">Details</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {entries.map(entry => (
                                            <tr key={entry.id} className="hover:bg-slate-50/70">
                                                <td className="px-5 py-3">
                                                    <div className="text-xs font-semibold text-gray-900">{entry.user_name}</div>
                                                    <div className="text-[11px] text-gray-500">{entry.email || 'No email'}</div>
                                                </td>
                                                <td className="px-5 py-3">
                                                    <span className="text-[11px] font-mono text-gray-600 bg-gray-100 px-2 py-0.5 rounded">{entry.action_type}</span>
                                                </td>
                                                <td className="px-5 py-3"><StatusBadge status={entry.status} /></td>
                                                <td className="px-5 py-3 text-xs text-gray-600">{entry.details || '—'}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
