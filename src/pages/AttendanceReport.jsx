import React, { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import API_BASE_URL from '../config/api.config';
import ModernLoader from '../components/ModernLoader';
import DateFilterInput from '../components/DateFilterInput';
import SingleSelectDropdown from '../components/SingleSelectDropdown';
import { fetchRoles, canViewAttendanceReport, canManageAttendance, canEditAttendance, canDeleteAttendance, canEditAttendanceAll, canDeleteAttendanceAll } from '../utils/roleUtils';
import { formatDateOnly, formatTimeOnly, formatInTimezone, getCurrentInAppTimezone, parseAppTimezone } from '../utils/timezone.util';
import { LuFilter, LuUser, LuCalendar, LuInfo, LuChevronLeft, LuChevronRight, LuChevronDown, LuEye, LuX, LuPencil, LuTrash2, LuLock, LuFileSpreadsheet, LuShieldCheck, LuQrCode, LuSmartphone, LuLaptop, LuLayers, LuShield, LuShieldAlert, LuClock, LuSearch } from 'react-icons/lu';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { getComplianceHours, getFullTimeComplianceHours, getPartTimeComplianceHours } from '../utils/attendanceConfig';

const PUNCH_SOURCE_OPTIONS = [
    { value: '', label: 'All Sources', icon: LuLayers, iconClass: 'text-slate-400' },
    { value: 'KIOSK_QR', label: 'Kiosk QR', icon: LuQrCode, iconClass: 'text-emerald-600' },
    { value: 'MOBILE_WFH', label: 'Mobile WFH', icon: LuSmartphone, iconClass: 'text-blue-600' },
    { value: 'WEB_WFH', label: 'Web WFH', icon: LuLaptop, iconClass: 'text-sky-600' },
    { value: 'MANUAL', label: 'Manual Regularized', icon: LuPencil, iconClass: 'text-amber-600' }
];

const renderPunchSourceBadge = (source) => {
    if (source === 'MOBILE_WFH') {
        return (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 mt-0.5">
                <LuSmartphone size={11} className="text-blue-600 shrink-0" />
                <span>WFH (Mob)</span>
            </span>
        );
    }
    if (source === 'WEB_WFH') {
        return (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200 mt-0.5">
                <LuLaptop size={11} className="text-sky-600 shrink-0" />
                <span>WFH (Web)</span>
            </span>
        );
    }
    if (source === 'MANUAL') {
        return (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 mt-0.5">
                <LuPencil size={11} className="text-amber-600 shrink-0" />
                <span>Manual</span>
            </span>
        );
    }
    return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 mt-0.5">
            <LuQrCode size={11} className="text-emerald-600 shrink-0" />
            <span>Kiosk QR</span>
        </span>
    );
};

const AttendanceReport = () => {
    const navigate = useNavigate();
    const [permissionChecked, setPermissionChecked] = useState(false);
    const [hasPermission, setHasPermission] = useState(false);

    // Filter States
    const [selectedUserIds, setSelectedUserIds] = useState([]);
    const [isStaffDropdownOpen, setIsStaffDropdownOpen] = useState(false);
    const [staffDropdownSearch, setStaffDropdownSearch] = useState('');
    const staffDropdownRef = useRef(null);
    const defaultToday = getCurrentInAppTimezone().date;
    const [datePreset, setDatePreset] = useState('today');
    const [startDate, setStartDate] = useState(defaultToday);
    const [endDate, setEndDate] = useState(defaultToday);
    const [punchSource, setPunchSource] = useState('');
    const [complianceFilter, setComplianceFilter] = useState('');

    const getDatePresetRange = (presetKey) => {
        const nowInApp = getCurrentInAppTimezone();
        const todayStr = nowInApp.date;
        const nowFull = nowInApp.full;

        const toIso = (dateObj) => {
            const y = dateObj.getFullYear();
            const m = String(dateObj.getMonth() + 1).padStart(2, '0');
            const d = String(dateObj.getDate()).padStart(2, '0');
            return `${y}-${m}-${d}`;
        };

        if (presetKey === 'today') {
            return { start: todayStr, end: todayStr };
        }

        if (presetKey === 'yesterday') {
            const y = new Date(nowFull);
            y.setDate(y.getDate() - 1);
            const yStr = toIso(y);
            return { start: yStr, end: yStr };
        }

        if (presetKey === 'thisweek') {
            const d = new Date(nowFull);
            const day = d.getDay();
            const diffToMonday = day === 0 ? 6 : day - 1;
            d.setDate(d.getDate() - diffToMonday);
            return { start: toIso(d), end: todayStr };
        }

        if (presetKey === '7days') {
            const d = new Date(nowFull);
            d.setDate(d.getDate() - 6);
            return { start: toIso(d), end: todayStr };
        }

        if (presetKey === '30days') {
            const d = new Date(nowFull);
            d.setDate(d.getDate() - 29);
            return { start: toIso(d), end: todayStr };
        }

        if (presetKey === 'thismonth') {
            const y = nowFull.getFullYear();
            const m = nowFull.getMonth() + 1;
            const lastD = new Date(y, m, 0).getDate();
            const start = `${y}-${String(m).padStart(2, '0')}-01`;
            const end = `${y}-${String(m).padStart(2, '0')}-${String(lastD).padStart(2, '0')}`;
            return { start, end };
        }

        if (presetKey === 'lastmonth') {
            const prev = new Date(nowFull.getFullYear(), nowFull.getMonth() - 1, 1);
            const y = prev.getFullYear();
            const m = prev.getMonth() + 1;
            const lastD = new Date(y, m, 0).getDate();
            const start = `${y}-${String(m).padStart(2, '0')}-01`;
            const end = `${y}-${String(m).padStart(2, '0')}-${String(lastD).padStart(2, '0')}`;
            return { start, end };
        }

        return null;
    };

    const handlePresetChange = (preset) => {
        setDatePreset(preset);
        setPage(1);
        if (preset === 'custom') {
            return;
        }
        const range = getDatePresetRange(preset);
        if (range) {
            setStartDate(range.start);
            setEndDate(range.end);
        }
    };

    // Data States
    const [logs, setLogs] = useState([]);
    const [users, setUsers] = useState([]);
    const [totalItems, setTotalItems] = useState(0);
    const [totalPages, setTotalPages] = useState(1);
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(50);

    // UI States
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [isExporting, setIsExporting] = useState(false);

    // Edit Modal States
    const [editingLog, setEditingLog] = useState(null);
    const [editDate, setEditDate] = useState('');
    const [editCheckInTime, setEditCheckInTime] = useState('');
    const [editCheckOutTime, setEditCheckOutTime] = useState('');
    const [editCheckOutError, setEditCheckOutError] = useState('');
    const [isSaving, setIsSaving] = useState(false);

    // Delete Confirmation Modal State
    const [deletingLogId, setDeletingLogId] = useState(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [apiComplianceHours, setApiComplianceHours] = useState(null);
    const [apiComplianceHoursPartTime, setApiComplianceHoursPartTime] = useState(null);
    const [, setSettingsVersion] = useState(0);

    useEffect(() => {
        const onSettingsLoaded = () => setSettingsVersion(v => v + 1);
        window.addEventListener('settingsLoaded', onSettingsLoaded);

        const fetchSettings = async () => {
            try {
                const token = localStorage.getItem('token');
                if (!token) return;
                const res = await axios.get(`${API_BASE_URL}/api/settings`, {
                    headers: { 'x-access-token': token }
                });
                if (res.data?.map) {
                    const existingSettings = JSON.parse(localStorage.getItem('settings') || '{}');
                    const updated = { ...existingSettings, ...res.data.map };
                    if (updated.office_start_time && updated.office_end_time) {
                        const [sh, sm] = updated.office_start_time.split(':').map(Number);
                        const [eh, em] = updated.office_end_time.split(':').map(Number);
                        const diff = (eh * 60 + (em || 0)) - (sh * 60 + (sm || 0));
                        if (diff > 0) {
                            updated.attendance_compliance_hours = String(Math.round((diff / 60) * 100) / 100);
                        }
                    }
                    localStorage.setItem('settings', JSON.stringify(updated));
                    setSettingsVersion(v => v + 1);
                }
            } catch (err) {
                console.error('Error fetching settings in AttendanceReport:', err);
            }
        };
        fetchSettings();

        return () => window.removeEventListener('settingsLoaded', onSettingsLoaded);
    }, []);


    // Grouped Rows State
    const [expandedUsers, setExpandedUsers] = useState({});

    // Clear expanded list on logs refresh
    useEffect(() => {
        setExpandedUsers({});
    }, [logs]);

    const toggleUserExpand = (userId) => {
        setExpandedUsers(prev => ({
            ...prev,
            [userId]: !prev[userId]
        }));
    };

    const user = JSON.parse(localStorage.getItem('user') || '{}');
    const canEdit = canEditAttendance(user.role);
    const canDelete = canDeleteAttendance(user.role);
    const canEditAll = canEditAttendanceAll(user.role);
    const canDeleteAll = canDeleteAttendanceAll(user.role);
    const canManage = canEdit || canDelete;

    const canDeleteLog = (staffId) => {
        if (!canDelete) return false;
        if (canDeleteAll) return true;
        const targetStaff = users.find(u => (u.staffid || u.id) === staffId);
        return targetStaff && parseInt(targetStaff.approving_manager_id) === parseInt(user.staffid || user.id);
    };

    const canEditLog = (staffId) => {
        if (!canEdit) return false;
        if (canEditAll) return true;
        const targetStaff = users.find(u => (u.staffid || u.id) === staffId);
        return targetStaff && parseInt(targetStaff.approving_manager_id) === parseInt(user.staffid || user.id);
    };

    // 1. Check Permissions on Mount
    useEffect(() => {
        const checkPermission = async () => {
            try {
                await fetchRoles(true);
                const canView = canViewAttendanceReport(user.role);
                if (!canView) {
                    navigate('/unauthorized', { replace: true });
                } else {
                    setHasPermission(true);
                }
            } catch (err) {
                console.error('Error checking permissions:', err);
                navigate('/unauthorized', { replace: true });
            } finally {
                setPermissionChecked(true);
            }
        };
        checkPermission();
    }, [user.role, navigate]);

    // 2. Fetch Users List for dropdown
    useEffect(() => {
        if (hasPermission) {
            fetchUsersList();
        }
    }, [hasPermission]);

    // Close staff dropdown on outside click
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (staffDropdownRef.current && !staffDropdownRef.current.contains(e.target)) {
                setIsStaffDropdownOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const filteredStaffOptions = users.filter(s => {
        if (!staffDropdownSearch.trim()) return true;
        const q = staffDropdownSearch.toLowerCase();
        const fullName = `${s.firstname || ''} ${s.lastname || ''}`.toLowerCase();
        const email = (s.email || '').toLowerCase();
        const idStr = String(s.staffid || '');
        return fullName.includes(q) || email.includes(q) || idStr.includes(q);
    });

    const handleToggleStaff = (staffId) => {
        const numId = Number(staffId);
        setSelectedUserIds(prev =>
            prev.includes(numId) ? prev.filter(id => id !== numId) : [...prev, numId]
        );
        setPage(1);
    };

    const handleSelectAllStaff = () => {
        const visibleIds = filteredStaffOptions.map(s => Number(s.staffid));
        const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selectedUserIds.includes(id));
        if (allVisibleSelected) {
            setSelectedUserIds(prev => prev.filter(id => !visibleIds.includes(id)));
        } else {
            setSelectedUserIds(prev => Array.from(new Set([...prev, ...visibleIds])));
        }
        setPage(1);
    };

    const handleClearStaff = (e) => {
        if (e) e.stopPropagation();
        setSelectedUserIds([]);
        setPage(1);
    };

    // 3. Fetch logs whenever page, limit, filters change
    useEffect(() => {
        if (hasPermission) {
            fetchAttendanceLogs();
        }
    }, [hasPermission, selectedUserIds, startDate, endDate, page, limit, punchSource, complianceFilter]);

    const fetchUsersList = async () => {
        try {
            const token = localStorage.getItem('token');
            const response = await axios.get(`${API_BASE_URL}/api/admin/users?limit=all&status=active`, {
                headers: { 'x-access-token': token }
            });
            if (response.data && response.data.users) {
                setUsers(response.data.users);
            }
        } catch (err) {
            console.error('Error fetching users:', err);
        }
    };

    const fetchAttendanceLogs = async () => {
        try {
            setLoading(true);
            setError(null);
            const token = localStorage.getItem('token');
            if (!token) return;

            const params = {
                page,
                limit,
                userId: selectedUserIds.length > 0 ? selectedUserIds.join(',') : undefined,
                startDate,
                endDate,
                punchSource: punchSource || undefined,
                compliance: complianceFilter || undefined
            };

            const response = await axios.get(`${API_BASE_URL}/api/admin/attendance-logs`, {
                headers: { 'x-access-token': token },
                params
            });

            setLogs(response.data.reports || []);
            setTotalItems(response.data.totalItems || 0);
            setTotalPages(response.data.totalPages || 1);
            if (response.data.compliance_hours_full_time || response.data.compliance_hours) {
                setApiComplianceHours(parseFloat(response.data.compliance_hours_full_time || response.data.compliance_hours));
            }
            if (response.data.compliance_hours_part_time) {
                setApiComplianceHoursPartTime(parseFloat(response.data.compliance_hours_part_time));
            }
        } catch (err) {
            console.error('Error fetching attendance logs:', err);
            setError(err.response?.data?.message || err.message || 'Failed to retrieve attendance logs.');
            setLogs([]);
        } finally {
            setLoading(false);
        }
    };

    const calculateDuration = (checkInStr, checkOutStr) => {
        if (!checkInStr) return '-';
        if (!checkOutStr) return 'Active Check-In';

        try {
            const checkIn = parseAppTimezone(checkInStr);
            const checkOut = parseAppTimezone(checkOutStr);
            if (!checkIn || !checkOut || isNaN(checkIn.getTime()) || isNaN(checkOut.getTime())) {
                return '-';
            }

            let diffMs = checkOut.getTime() - checkIn.getTime();
            if (diffMs <= 0) {
                // Self-healing fallback: if checkIn and checkOut have mismatched dates
                // but the time-of-day indicates checkout is later than checkin on this log
                const inMins = checkIn.getHours() * 60 + checkIn.getMinutes();
                const outMins = checkOut.getHours() * 60 + checkOut.getMinutes();
                if (outMins > inMins) {
                    diffMs = (outMins - inMins) * 60 * 1000;
                }
            }

            if (diffMs <= 0) return '-';

            const diffMins = Math.floor(diffMs / 60000);
            const hours = Math.floor(diffMins / 60);
            const mins = diffMins % 60;

            if (hours > 0) return `${hours}h ${mins}m`;
            return `${mins}m`;
        } catch (e) {
            return '-';
        }
    };

    const calculateTotalDuration = (userLogs) => {
        let totalMs = 0;
        let hasActive = false;
        userLogs.forEach(log => {
            if (log.check_in_time && log.check_out_time) {
                const checkIn = parseAppTimezone(log.check_in_time);
                const checkOut = parseAppTimezone(log.check_out_time);
                if (checkIn && checkOut && !isNaN(checkIn.getTime()) && !isNaN(checkOut.getTime())) {
                    let diff = checkOut.getTime() - checkIn.getTime();
                    if (diff <= 0) {
                        const inMins = checkIn.getHours() * 60 + checkIn.getMinutes();
                        const outMins = checkOut.getHours() * 60 + checkOut.getMinutes();
                        if (outMins > inMins) {
                            diff = (outMins - inMins) * 60 * 1000;
                        }
                    }
                    if (diff > 0) totalMs += diff;
                }
            } else if (log.check_in_time && !log.check_out_time) {
                hasActive = true;
            }
        });

        if (totalMs === 0) {
            return hasActive ? 'Active' : '-';
        }

        const diffMins = Math.floor(totalMs / 60000);
        const hours = Math.floor(diffMins / 60);
        const mins = diffMins % 60;

        let timeStr = '';
        if (hours > 0) timeStr += `${hours}h ${mins}m`;
        else timeStr += `${mins}m`;

        if (hasActive) timeStr += ' + Active';
        return timeStr;
    };

    const calculateAverageDuration = (userLogs) => {
        let totalMs = 0;
        const uniqueDates = new Set();
        userLogs.forEach(log => {
            if (log.date) uniqueDates.add(log.date);
            if (log.check_in_time && log.check_out_time) {
                const checkIn = parseAppTimezone(log.check_in_time);
                const checkOut = parseAppTimezone(log.check_out_time);
                if (checkIn && checkOut && !isNaN(checkIn.getTime()) && !isNaN(checkOut.getTime())) {
                    let diff = checkOut.getTime() - checkIn.getTime();
                    if (diff <= 0) {
                        const inMins = checkIn.getHours() * 60 + checkIn.getMinutes();
                        const outMins = checkOut.getHours() * 60 + checkOut.getMinutes();
                        if (outMins > inMins) {
                            diff = (outMins - inMins) * 60 * 1000;
                        }
                    }
                    if (diff > 0) totalMs += diff;
                }
            } else if (log.check_in_time && !log.check_out_time) {
                const checkIn = parseAppTimezone(log.check_in_time);
                if (checkIn && !isNaN(checkIn.getTime())) {
                    const nowInApp = getCurrentInAppTimezone().full;
                    const diff = nowInApp.getTime() - checkIn.getTime();
                    if (diff > 0) totalMs += diff;
                }
            }
        });

        const dayCount = uniqueDates.size || 1;
        if (totalMs === 0 || dayCount <= 1) return null;

        const diffMins = Math.round(totalMs / 60000 / dayCount);
        const hours = Math.floor(diffMins / 60);
        const mins = diffMins % 60;
        return `${hours}h ${mins}m / day`;
    };

    const fullTimeComplianceHours = apiComplianceHours || getFullTimeComplianceHours();
    const partTimeComplianceHours = apiComplianceHoursPartTime || getPartTimeComplianceHours();
    const complianceHours = fullTimeComplianceHours;

    const getEmployeeTargetHours = (userOrType) => {
        const t = typeof userOrType === 'string' ? userOrType : (userOrType?.employment_type || 'Full-time');
        const isPt = String(t).trim().toLowerCase().replace(/[\s_-]+/g, '') === 'parttime';
        return isPt ? partTimeComplianceHours : fullTimeComplianceHours;
    };

    const complianceOptions = [
        { value: '', label: 'All Compliance', icon: LuShield, iconClass: 'text-slate-400' },
        { value: 'compliant', label: `Compliant (≥${fullTimeComplianceHours}h FT / ≥${partTimeComplianceHours}h PT)`, icon: LuShieldCheck, iconClass: 'text-emerald-600' },
        { value: 'non_compliant', label: `Non-Compliant (< Required)`, icon: LuShieldAlert, iconClass: 'text-rose-600' },
        { value: 'in_progress', label: 'In Progress', icon: LuClock, iconClass: 'text-amber-600' }
    ];

    const getAttendanceCompliance = (checkInStr, checkOutStr, threshold = null, employee = null, dayExtraMinutes = 0) => {
        const targetThreshold = threshold !== null && threshold !== undefined ? threshold : getEmployeeTargetHours(employee);
        if (!checkInStr) {
            return { isCompliant: false, isActive: false, hours: 0, targetHours: targetThreshold, label: '—' };
        }

        // Active check-in: checked in, but checkout has not been completed
        if (!checkOutStr) {
            return {
                isCompliant: false,
                isActive: true,
                hours: 0,
                targetHours: targetThreshold,
                label: 'In Progress'
            };
        }

        try {
            const checkIn = parseAppTimezone(checkInStr);
            const checkOut = parseAppTimezone(checkOutStr);
            if (!checkIn || !checkOut || isNaN(checkIn.getTime()) || isNaN(checkOut.getTime())) {
                return { isCompliant: false, isActive: false, hours: 0, targetHours: targetThreshold, label: 'Non-Compliant' };
            }

            let diffMs = checkOut.getTime() - checkIn.getTime();
            if (diffMs <= 0) {
                // Self-healing fallback
                const inMins = checkIn.getHours() * 60 + checkIn.getMinutes();
                const outMins = checkOut.getHours() * 60 + checkOut.getMinutes();
                if (outMins > inMins) {
                    diffMs = (outMins - inMins) * 60 * 1000;
                }
            }

            if (diffMs <= 0) return { isCompliant: false, isActive: false, hours: 0, targetHours: targetThreshold, label: 'Non-Compliant' };

            const totalMins = Math.floor(diffMs / 60000) + (Number(dayExtraMinutes) || 0);
            const hours = totalMins / 60;
            const isCompliant = hours >= targetThreshold;
            return {
                isCompliant,
                isActive: false,
                hours,
                targetHours: targetThreshold,
                label: isCompliant ? 'Compliant' : 'Non-Compliant'
            };
        } catch (e) {
            return { isCompliant: false, isActive: false, hours: 0, targetHours: targetThreshold, label: 'Non-Compliant' };
        }
    };

    const getGroupCompliance = (userLogs, threshold = null, employee = null) => {
        const emp = employee || userLogs[0]?.user;
        const targetThreshold = threshold !== null && threshold !== undefined ? threshold : getEmployeeTargetHours(emp);
        const dayTotals = {};
        const activeDays = new Set();
        userLogs.forEach(log => {
            const d = log.date || 'unknown';
            if (!dayTotals[d]) dayTotals[d] = 0;
            let mins = 0;
            if (log.check_in_time && log.check_out_time) {
                const checkIn = parseAppTimezone(log.check_in_time);
                const checkOut = parseAppTimezone(log.check_out_time);
                if (checkIn && checkOut && !isNaN(checkIn.getTime()) && !isNaN(checkOut.getTime())) {
                    let diffMs = checkOut.getTime() - checkIn.getTime();
                    if (diffMs <= 0) {
                        const inMins = checkIn.getHours() * 60 + checkIn.getMinutes();
                        const outMins = checkOut.getHours() * 60 + checkOut.getMinutes();
                        if (outMins > inMins) {
                            diffMs = (outMins - inMins) * 60 * 1000;
                        }
                    }
                    if (diffMs > 0) mins = Math.floor(diffMs / 60000);
                }
            } else if (log.check_in_time && !log.check_out_time) {
                activeDays.add(d);
            }
            const extraMins = (Number(log.day_onduty_minutes) || 0) + (Number(log.day_timeoff_minutes) || 0) - (Number(log.day_overlap_minutes) || 0);
            dayTotals[d] += mins + extraMins;
        });

        let compliantDays = 0;
        let nonCompliantDays = 0;
        let inProgressDays = 0;
        const thresholdMins = Math.round(targetThreshold * 60);

        Object.entries(dayTotals).forEach(([d, totalMins]) => {
            if (totalMins >= thresholdMins) {
                compliantDays++;
            } else if (activeDays.has(d)) {
                inProgressDays++;
            } else {
                nonCompliantDays++;
            }
        });

        const totalCompletedDays = compliantDays + nonCompliantDays;
        const isAllCompliant = nonCompliantDays === 0 && inProgressDays === 0 && compliantDays > 0;
        const isAllNonCompliant = compliantDays === 0 && inProgressDays === 0 && nonCompliantDays > 0;
        const isOnlyInProgress = compliantDays === 0 && nonCompliantDays === 0 && inProgressDays > 0;

        return {
            compliantDays,
            nonCompliantDays,
            inProgressDays,
            totalCompletedDays,
            isAllCompliant,
            isAllNonCompliant,
            isOnlyInProgress,
            isMixed: !isAllCompliant && !isAllNonCompliant && !isOnlyInProgress
        };
    };

    const complianceSummary = (() => {
        let compliantCount = 0;
        let nonCompliantCount = 0;
        let inProgressCount = 0;
        logs.forEach(log => {
            const extra = (Number(log.day_onduty_minutes) || 0) + (Number(log.day_timeoff_minutes) || 0) - (Number(log.day_overlap_minutes) || 0);
            const comp = getAttendanceCompliance(log.check_in_time, log.check_out_time, null, log.user, extra);
            if (comp.isActive) inProgressCount++;
            else if (comp.isCompliant) compliantCount++;
            else nonCompliantCount++;
        });
        return { compliantCount, nonCompliantCount, inProgressCount };
    })();

    const handleExport = async () => {
        try {
            setIsExporting(true);
            const token = localStorage.getItem('token');
            if (!token) {
                toast.error('Authentication session expired.');
                return;
            }

            // Fetch all matching records for the current filters (not just current page)
            const exportLimit = Math.max(totalItems || 0, 5000);
            const params = {
                page: 1,
                limit: exportLimit,
                userId: selectedUserIds.length > 0 ? selectedUserIds.join(',') : undefined,
                startDate,
                endDate,
                punchSource: punchSource || undefined,
                compliance: complianceFilter || undefined
            };

            const response = await axios.get(`${API_BASE_URL}/api/admin/attendance-logs`, {
                headers: { 'x-access-token': token },
                params
            });

            const exportLogs = response.data?.reports || [];
            if (exportLogs.length === 0) {
                toast.error('No attendance records found to export for the selected filter.');
                return;
            }

            const now = getCurrentInAppTimezone().full;
            const dd = String(now.getDate()).padStart(2, '0');
            const mm = String(now.getMonth() + 1).padStart(2, '0');
            const yyyy = now.getFullYear();
            const hh = String(now.getHours()).padStart(2, '0');
            const min = String(now.getMinutes()).padStart(2, '0');
            const ss = String(now.getSeconds()).padStart(2, '0');
            const timestamp = `${dd}-${mm}-${yyyy}_${hh}${min}${ss}`;

            // Excel (.xlsx) export via ExcelJS
            const workbook = new ExcelJS.Workbook();
            workbook.creator = 'WorkPulse HR';
            workbook.created = new Date();

            const sheet = workbook.addWorksheet('Attendance Review', {
                views: [{ showGridLines: true }]
            });

            // Title banner
            sheet.mergeCells('A1:K1');
            const titleCell = sheet.getCell('A1');
            titleCell.value = 'WORKPULSE - ATTENDANCE REVIEW REPORT';
            titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
            titleCell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: 'FF1E1B4B' }
            };
            titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
            sheet.getRow(1).height = 32;

            // Calculate total compliance statistics for the export
            let exportCompliantCount = 0;
            let exportNonCompliantCount = 0;
            let exportInProgressCount = 0;
            exportLogs.forEach((log) => {
                const extra = (Number(log.day_onduty_minutes) || 0) + (Number(log.day_timeoff_minutes) || 0) - (Number(log.day_overlap_minutes) || 0);
                const comp = getAttendanceCompliance(log.check_in_time, log.check_out_time, null, log.user, extra);
                if (comp.isActive) exportInProgressCount++;
                else if (comp.isCompliant) exportCompliantCount++;
                else exportNonCompliantCount++;
            });

            // Subtitle metadata
            sheet.mergeCells('A2:L2');
            const metaCell = sheet.getCell('A2');
            const compLabel = complianceFilter === 'compliant'
                ? `Compliant (≥${fullTimeComplianceHours}h FT / ≥${partTimeComplianceHours}h PT)`
                : complianceFilter === 'non_compliant'
                    ? `Non-Compliant (< Required)`
                    : complianceFilter === 'in_progress'
                        ? 'In Progress'
                        : 'All';
            const filterDesc = selectedUserIds.length > 0
                ? `Filtered by Employee ID(s): ${selectedUserIds.join(', ')} | Date Range: ${startDate || 'Start'} to ${endDate || 'End'} | Compliance: ${compLabel}`
                : `Filter: All Employees | Date Range: ${startDate || 'Start'} to ${endDate || 'End'} | Compliance: ${compLabel}`;
            const complianceSummaryText = `Compliant: ${exportCompliantCount} | Non-Compliant: ${exportNonCompliantCount}${exportInProgressCount > 0 ? ` | In Progress: ${exportInProgressCount}` : ''}`;
            metaCell.value = `${filterDesc} | Total Records: ${exportLogs.length} (${complianceSummaryText}) | Exported: ${formatInTimezone(new Date())}`;
            metaCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF64748B' } };
            metaCell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: 'FFF8FAFC' }
            };
            metaCell.alignment = { horizontal: 'center', vertical: 'middle' };
            sheet.getRow(2).height = 20;

            // Empty row 3
            sheet.getRow(3).height = 10;

            // Headers (row 4)
            const headers = [
                'Staff ID',
                'Employee Name',
                'Employment Type',
                'Email',
                'Date',
                'Check-In Time',
                'Check-Out Time',
                'Duration',
                'Compliance',
                'Status',
                'Check-In Timestamp',
                'Check-Out Timestamp'
            ];
            const headerRow = sheet.getRow(4);
            headerRow.values = headers;
            headerRow.height = 25;

            headerRow.eachCell((cell) => {
                cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
                cell.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: 'FF4338CA' } // Indigo 700
                };
                cell.alignment = { horizontal: 'center', vertical: 'middle' };
                cell.border = {
                    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
                    left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
                    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
                    right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
                };
            });

            // Data Rows
            exportLogs.forEach((log) => {
                const emp = log.user || {};
                const name = `${emp.firstname || ''} ${emp.lastname || ''}`.trim() || 'Unknown';
                const staffId = emp.staffid || log.staff_id || '—';
                const empType = emp.employment_type || 'Full-time';
                const email = emp.email || '—';
                const date = log.date ? formatDateOnly(log.date) : '—';
                const checkIn = log.check_in_time ? formatTimeOnly(log.check_in_time) : '-';
                const checkOut = log.check_out_time ? formatTimeOnly(log.check_out_time) : '-';
                const duration = calculateDuration(log.check_in_time, log.check_out_time);
                const extra = (Number(log.day_onduty_minutes) || 0) + (Number(log.day_timeoff_minutes) || 0) - (Number(log.day_overlap_minutes) || 0);
                const comp = getAttendanceCompliance(log.check_in_time, log.check_out_time, null, log.user, extra);
                const complianceStr = comp.label;
                const status = log.check_out_time ? 'Completed' : 'Active Check-In';
                const fullCheckIn = log.check_in_time || '—';
                const fullCheckOut = log.check_out_time || '—';

                const r = sheet.addRow([
                    staffId,
                    name,
                    empType,
                    email,
                    date,
                    checkIn,
                    checkOut,
                    duration,
                    complianceStr,
                    status,
                    fullCheckIn,
                    fullCheckOut
                ]);
                r.height = 20;

                r.eachCell((cell, colNumber) => {
                    cell.font = { name: 'Calibri', size: 9 };
                    cell.border = {
                        top: { style: 'thin', color: { argb: 'FFF1F5F9' } },
                        left: { style: 'thin', color: { argb: 'FFF1F5F9' } },
                        bottom: { style: 'thin', color: { argb: 'FFF1F5F9' } },
                        right: { style: 'thin', color: { argb: 'FFF1F5F9' } }
                    };

                    if ([1, 3, 5, 6, 7, 8, 9, 10].includes(colNumber)) {
                        cell.alignment = { horizontal: 'center', vertical: 'middle' };
                    } else {
                        cell.alignment = { horizontal: 'left', vertical: 'middle' };
                    }

                    if (colNumber === 9) { // Compliance
                        if (complianceStr === 'Compliant') {
                            cell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF15803D' } }; // Emerald
                        } else if (complianceStr === 'In Progress') {
                            cell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FFB45309' } }; // Amber
                        } else {
                            cell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FFBE123C' } }; // Rose / Red
                        }
                    }

                    if (colNumber === 10) { // Status
                        if (status === 'Completed') {
                            cell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF15803D' } };
                        } else {
                            cell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF4338CA' } };
                        }
                    }
                });
            });

            // Total / Summary Row
            const summaryRow = sheet.addRow([
                'TOTAL',
                `${exportLogs.length} Records`,
                '',
                '',
                '',
                '',
                '',
                '',
                complianceSummaryText,
                '',
                '',
                ''
            ]);
            summaryRow.height = 22;
            summaryRow.eachCell((cell, colNumber) => {
                cell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF1E1B4B' } };
                cell.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: 'FFF1F5F9' }
                };
                cell.border = {
                    top: { style: 'medium', color: { argb: 'FFCBD5E1' } },
                    left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
                    bottom: { style: 'medium', color: { argb: 'FFCBD5E1' } },
                    right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
                };
                if ([1, 9].includes(colNumber)) {
                    cell.alignment = { horizontal: 'center', vertical: 'middle' };
                }
            });

            sheet.columns = [
                { key: 'staffId', width: 12 },
                { key: 'name', width: 25 },
                { key: 'employmentType', width: 16 },
                { key: 'email', width: 28 },
                { key: 'date', width: 15 },
                { key: 'checkIn', width: 14 },
                { key: 'checkOut', width: 14 },
                { key: 'duration', width: 16 },
                { key: 'compliance', width: 18 },
                { key: 'status', width: 18 },
                { key: 'fullCheckIn', width: 22 },
                { key: 'fullCheckOut', width: 22 }
            ];

            const buffer = await workbook.xlsx.writeBuffer();
            const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            saveAs(blob, `WorkPulse_Attendance_Review_${timestamp}.xlsx`);
            toast.success(`Exported ${exportLogs.length} attendance records to Excel!`);
        } catch (err) {
            console.error('Export failed:', err);
            toast.error(err.response?.data?.message || err.message || 'Failed to export attendance review.');
        } finally {
            setIsExporting(false);
        }
    };



    const handleClearFilters = () => {
        setSelectedUserIds([]);
        setPunchSource('');
        setComplianceFilter('');
        const today = getCurrentInAppTimezone().date;
        setDatePreset('today');
        setStartDate(today);
        setEndDate(today);
        setPage(1);
    };

    const handleEditClick = (log) => {
        setEditingLog(log);
        setEditDate(log.date);

        // Parse check-in time safely into local HH:mm
        if (log.check_in_time) {
            const checkInDate = parseAppTimezone(log.check_in_time);
            if (checkInDate && !isNaN(checkInDate.getTime())) {
                const hh = String(checkInDate.getHours()).padStart(2, '0');
                const mm = String(checkInDate.getMinutes()).padStart(2, '0');
                setEditCheckInTime(`${hh}:${mm}`);
            } else {
                setEditCheckInTime('');
            }
        } else {
            setEditCheckInTime('');
        }

        // Parse check-out time safely into local HH:mm
        if (log.check_out_time) {
            const checkOutDate = parseAppTimezone(log.check_out_time);
            if (checkOutDate && !isNaN(checkOutDate.getTime())) {
                const hh = String(checkOutDate.getHours()).padStart(2, '0');
                const mm = String(checkOutDate.getMinutes()).padStart(2, '0');
                setEditCheckOutTime(`${hh}:${mm}`);
            } else {
                setEditCheckOutTime('');
            }
        } else {
            setEditCheckOutTime('');
        }
    };

    // Helper to parse time strings (HH:mm, HH:mm:ss, or 12h with AM/PM) into 24-hour parts
    const parseTimeTo24Hour = (timeStr, referenceInTime = null) => {
        if (!timeStr) return null;
        const str = String(timeStr).trim();
        const match = str.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i);
        if (!match) return null;

        let hh = parseInt(match[1], 10);
        const mm = parseInt(match[2], 10);
        const ss = parseInt(match[3] || '0', 10);
        const ampm = match[4]?.toUpperCase();

        if (ampm === 'PM' && hh < 12) {
            hh += 12;
        } else if (ampm === 'AM' && hh === 12) {
            hh = 0;
        } else if (!ampm && hh <= 12 && referenceInTime) {
            // Auto-detect PM when checkout hour is smaller than morning check-in hour (e.g. In: 09:30, Out: 06:30 -> 18:30)
            const inMatch = String(referenceInTime).match(/(\d{1,2}):(\d{2})/);
            if (inMatch) {
                const inH = parseInt(inMatch[1], 10);
                if (inH >= 7 && hh < inH && hh + 12 < 24) {
                    hh += 12;
                }
            }
        }

        const padH = String(hh).padStart(2, '0');
        const padM = String(mm).padStart(2, '0');
        const padS = String(ss).padStart(2, '0');

        return {
            hour: hh,
            minute: mm,
            second: ss,
            time24: `${padH}:${padM}:${padS}`,
            hhmm: `${padH}:${padM}`
        };
    };

    const handleSaveEdit = async (e) => {
        e.preventDefault();
        if (!editingLog) return;

        // Date and check-in time are captured via facial recognition and are locked;
        // only the check-out time can be edited (e.g. to close out a forgotten checkout).
        const targetDate = editingLog.date || editDate;
        const nowInApp = getCurrentInAppTimezone().full;
        const [y, mo, d] = targetDate.split('-').map(Number);

        let normalizedCheckOutTime = null;

        if (editCheckOutTime) {
            const parsedOut = parseTimeTo24Hour(editCheckOutTime, editCheckInTime);
            if (!parsedOut) {
                setEditCheckOutError('Invalid check-out time format.');
                return;
            }

            normalizedCheckOutTime = parsedOut.time24;
            const checkOutDateTime = new Date(y, mo - 1, d, parsedOut.hour, parsedOut.minute, parsedOut.second);

            // Block future check-outs
            if (checkOutDateTime.getTime() > nowInApp.getTime()) {
                setEditCheckOutError('Check-out time cannot be in the future.');
                return;
            }

            // Validate that check-out is after check-in
            if (editCheckInTime) {
                const parsedIn = parseTimeTo24Hour(editCheckInTime);
                if (parsedIn) {
                    const checkInDateTime = new Date(y, mo - 1, d, parsedIn.hour, parsedIn.minute, parsedIn.second);
                    if (checkOutDateTime.getTime() <= checkInDateTime.getTime()) {
                        setEditCheckOutError('Check-out time must be after check-in time.');
                        return;
                    }
                }
            }
        }

        try {
            setIsSaving(true);
            const token = localStorage.getItem('token');

            const payload = {
                check_out_time: normalizedCheckOutTime ? `${targetDate} ${normalizedCheckOutTime}` : null
            };

            const res = await axios.put(`${API_BASE_URL}/api/admin/attendance-logs/${editingLog.id}`, payload, {
                headers: { 'x-access-token': token }
            });

            if (res.data?.success || res.status === 200) {
                toast.success("Attendance log updated successfully.");
                setEditingLog(null);
                fetchAttendanceLogs(); // Refresh the list!
            }
        } catch (err) {
            console.error("Error updating log:", err);
            toast.error(err.response?.data?.message || "Failed to update attendance log.");
        } finally {
            setIsSaving(false);
        }
    };

    const handleDeleteClick = (id) => {
        setDeletingLogId(id);
    };

    const handleConfirmDelete = async () => {
        if (!deletingLogId) return;
        setIsDeleting(true);
        try {
            const token = localStorage.getItem('token');
            const res = await axios.delete(`${API_BASE_URL}/api/admin/attendance-logs/${deletingLogId}`, {
                headers: { 'x-access-token': token }
            });

            if (res.data.success) {
                toast.success("Attendance record deleted successfully.");
                fetchAttendanceLogs();
            }
        } catch (err) {
            console.error("Error deleting log:", err);
            toast.error(err.response?.data?.message || "Failed to delete attendance record.");
        } finally {
            setIsDeleting(false);
            setDeletingLogId(null);
        }
    };

    if (!permissionChecked || (loading && logs.length === 0 && users.length === 0)) {
        return <ModernLoader message="Loading attendance reports..." fullScreen={true} />;
    }

    // Current date/time in the app's configured timezone, used to block future entries in the edit modal
    const nowInApp = getCurrentInAppTimezone();
    const isEditDateToday = editDate === nowInApp.date;

    return (
        <div className="w-full max-w-[1600px] mx-auto space-y-4">
            {/* Export Action Button */}
            <div className="flex justify-end pb-2">
                <button
                    onClick={handleExport}
                    disabled={isExporting || totalItems === 0}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    title="Export all matching records to Microsoft Excel (.xlsx)"
                >
                    <LuFileSpreadsheet size={16} />
                    <span>{isExporting ? 'Exporting...' : 'Export Excel'}</span>
                </button>
            </div>

            {/* Filter Panel */}
            <div className="bg-white rounded-2xl border border-slate-100 p-4 shadow-sm space-y-3">
                <div className="flex items-center gap-2 text-slate-700 font-bold border-b border-slate-50 pb-2.5">
                    <LuFilter size={16} className="text-indigo-600" />
                    <span className="uppercase tracking-wider text-sm">Filter Reports</span>
                </div>

                <div className="flex flex-wrap items-end gap-3">
                    {/* Employee Filter */}
                    {/* Employee Multi-Select Filter */}
                    <div className="flex flex-col gap-1.5 flex-1 min-w-[200px] relative" ref={staffDropdownRef}>
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Employee</label>
                        <button
                            type="button"
                            onClick={() => setIsStaffDropdownOpen(prev => !prev)}
                            className="w-full h-[38px] px-3.5 bg-slate-50 hover:bg-slate-100/70 border border-slate-200 rounded-xl text-sm font-medium text-slate-700 flex items-center justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition text-left"
                        >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                                <LuUser size={16} className="text-slate-400 shrink-0" />
                                {selectedUserIds.length === 0 ? (
                                    <span className="text-slate-700 font-medium truncate">All Employees</span>
                                ) : selectedUserIds.length === 1 ? (
                                    <span className="font-semibold text-slate-800 truncate">
                                        {(() => {
                                            const emp = users.find(u => Number(u.staffid) === selectedUserIds[0]);
                                            return emp ? `${emp.firstname} ${emp.lastname}` : `Employee #${selectedUserIds[0]}`;
                                        })()}
                                    </span>
                                ) : (
                                    <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700 font-bold text-xs shrink-0">
                                        {selectedUserIds.length} Selected
                                    </span>
                                )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                                {selectedUserIds.length > 0 && (
                                    <span
                                        role="button"
                                        tabIndex={0}
                                        onClick={handleClearStaff}
                                        onKeyDown={(e) => e.key === 'Enter' && handleClearStaff(e)}
                                        className="p-1 hover:bg-slate-200 rounded-md text-slate-400 hover:text-slate-700 transition-colors"
                                        title="Clear employee selection"
                                    >
                                        <LuX size={13} />
                                    </span>
                                )}
                                <LuChevronDown size={15} className={`text-slate-400 transition-transform duration-200 ${isStaffDropdownOpen ? 'rotate-180' : ''}`} />
                            </div>
                        </button>

                        {/* Dropdown Menu */}
                        {isStaffDropdownOpen && (
                            <div className="absolute left-0 right-0 sm:right-auto sm:w-[320px] top-full mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                                {/* Search Filter Input inside Dropdown */}
                                <div className="p-2 border-b border-slate-100 bg-slate-50/70">
                                    <div className="relative">
                                        <LuSearch className="absolute left-2.5 top-2.5 text-slate-400 text-xs" />
                                        <input
                                            type="text"
                                            placeholder="Search by name, email, or ID..."
                                            value={staffDropdownSearch}
                                            onChange={(e) => setStaffDropdownSearch(e.target.value)}
                                            className="w-full pl-8 pr-7 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                                            autoFocus
                                        />
                                        {staffDropdownSearch && (
                                            <button
                                                type="button"
                                                onClick={() => setStaffDropdownSearch('')}
                                                className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                                            >
                                                <LuX className="text-xs" />
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* Action Bar */}
                                <div className="flex items-center justify-between px-3 py-1.5 bg-slate-100/60 border-b border-slate-100 text-[11px] font-semibold text-slate-500">
                                    <span>
                                        {selectedUserIds.length === 0 ? 'All Employees' : `${selectedUserIds.length} selected`}
                                    </span>
                                    <div className="flex items-center gap-3">
                                        <button
                                            type="button"
                                            onClick={handleSelectAllStaff}
                                            className="text-indigo-600 hover:text-indigo-800 hover:underline font-bold"
                                        >
                                            {(() => {
                                                const visibleIds = filteredStaffOptions.map(s => Number(s.staffid));
                                                const allVis = visibleIds.length > 0 && visibleIds.every(id => selectedUserIds.includes(id));
                                                return allVis ? 'Deselect All' : 'Select All';
                                            })()}
                                        </button>
                                        {selectedUserIds.length > 0 && (
                                            <button
                                                type="button"
                                                onClick={handleClearStaff}
                                                className="text-slate-500 hover:text-slate-700 hover:underline"
                                            >
                                                Clear
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* Scrollable Employee Checkboxes */}
                                <div className="max-h-60 overflow-y-auto divide-y divide-slate-50 p-1">
                                    {filteredStaffOptions.length === 0 ? (
                                        <div className="py-6 text-center text-xs text-slate-400 italic">
                                            No employees found matching "{staffDropdownSearch}"
                                        </div>
                                    ) : (
                                        filteredStaffOptions.map(staff => {
                                            const sid = Number(staff.staffid);
                                            const isChecked = selectedUserIds.includes(sid);
                                            const initials = `${(staff.firstname || '')[0] || ''}${(staff.lastname || '')[0] || ''}`.toUpperCase();

                                            return (
                                                <label
                                                    key={sid}
                                                    className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl cursor-pointer text-xs transition-colors ${isChecked ? 'bg-indigo-50/70 text-indigo-950 font-semibold' : 'hover:bg-slate-50 text-slate-700'
                                                        }`}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={isChecked}
                                                        onChange={() => handleToggleStaff(sid)}
                                                        className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                                                    />
                                                    <div className="w-6 h-6 rounded-full bg-slate-200 text-slate-700 font-bold text-[10px] flex items-center justify-center shrink-0">
                                                        {initials || <LuUser className="text-xs" />}
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <div className="truncate">
                                                            {staff.firstname} {staff.lastname}
                                                        </div>
                                                        <div className="text-[10px] text-slate-400 font-normal truncate">
                                                            {staff.email || `ID: ${sid}`}
                                                        </div>
                                                    </div>
                                                </label>
                                            );
                                        })
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Date Preset Filter */}
                    <div className="flex flex-col gap-1.5 flex-1 min-w-[180px]">
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Date Range</label>
                        <div className="relative">
                            <select
                                value={datePreset}
                                onChange={(e) => handlePresetChange(e.target.value)}
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition appearance-none"
                            >
                                <option value="today">Today</option>
                                <option value="yesterday">Yesterday</option>
                                <option value="thisweek">This Week</option>
                                <option value="7days">Last 7 Days</option>
                                <option value="thismonth">This Month</option>
                                <option value="lastmonth">Last Month</option>
                                <option value="30days">Last 30 Days</option>
                                <option value="custom">Custom Range</option>
                            </select>
                            <div className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                                <LuCalendar size={16} />
                            </div>
                        </div>
                    </div>

                    {/* From Date & To Date — only shown when Custom Range is active */}
                    {datePreset === 'custom' && (
                        <>
                            <div className="flex flex-col gap-1.5 w-full sm:w-[128px]">
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">From Date</label>
                                <DateFilterInput
                                    value={startDate}
                                    onChange={(iso) => {
                                        setStartDate(iso);
                                        setPage(1);
                                    }}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-3 pr-8 py-2 text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
                                />
                            </div>

                            <div className="flex flex-col gap-1.5 w-full sm:w-[128px]">
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">To Date</label>
                                <DateFilterInput
                                    value={endDate}
                                    onChange={(iso) => {
                                        setEndDate(iso);
                                        setPage(1);
                                    }}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-3 pr-8 py-2 text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
                                />
                            </div>
                        </>
                    )}

                    {/* Punch Source Filter */}
                    <div className="flex flex-col gap-1.5 flex-1 min-w-[170px]">
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Punch Source</label>
                        <SingleSelectDropdown
                            value={punchSource}
                            onChange={(val) => { setPunchSource(val); setPage(1); }}
                            options={PUNCH_SOURCE_OPTIONS}
                            placeholder="All Sources"
                        />
                    </div>

                    {/* Compliance Filter */}
                    <div className="flex flex-col gap-1.5 flex-1 min-w-[190px]">
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Compliance</label>
                        <SingleSelectDropdown
                            value={complianceFilter}
                            onChange={(val) => { setComplianceFilter(val); setPage(1); }}
                            options={complianceOptions}
                            placeholder="All Compliance"
                        />
                    </div>

                    {/* Clear Filters */}
                    <div className="flex items-end">
                        <button
                            type="button"
                            onClick={handleClearFilters}
                            className="px-4 py-2 border border-rose-200 bg-rose-50 rounded-xl hover:bg-rose-100 text-rose-600 text-xs font-bold transition uppercase tracking-wider cursor-pointer whitespace-nowrap"
                            title="Reset filters to Today and All Employees"
                        >
                            Clear Filters
                        </button>
                    </div>

                </div>

                {/* Selected Employees List Below Filter Controls */}
                {selectedUserIds.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mr-1">
                            Selected Employees ({selectedUserIds.length}):
                        </span>
                        {users
                            .filter(u => selectedUserIds.includes(Number(u.staffid)))
                            .map(emp => {
                                const sid = Number(emp.staffid);
                                const fullName = `${emp.firstname || ''} ${emp.lastname || ''}`.trim() || `Employee #${sid}`;
                                return (
                                    <span
                                        key={sid}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200/80 text-indigo-800 text-xs font-semibold"
                                    >
                                        <span>{fullName}</span>
                                        <button
                                            type="button"
                                            onClick={() => handleToggleStaff(sid)}
                                            className="text-indigo-400 hover:text-indigo-700 transition-colors cursor-pointer"
                                            title={`Remove ${fullName}`}
                                        >
                                            <LuX className="text-[11px]" />
                                        </button>
                                    </span>
                                );
                            })}
                    </div>
                )}
            </div>

            {/* Error alerts */}
            {error && (
                <div className="p-4 bg-rose-50 border border-rose-100 rounded-2xl flex items-center gap-3 text-rose-700 font-semibold text-sm">
                    <LuInfo size={18} />
                    <span>{error}</span>
                </div>
            )}

            {/* Attendance Table Panel */}
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                {loading ? (
                    <div className="p-12 flex justify-center">
                        <div className="w-10 h-10 border-4 border-slate-200 border-t-indigo-600 rounded-full animate-spin" />
                    </div>
                ) : logs.length === 0 ? (
                    <div className="p-16 text-center text-slate-400 font-medium space-y-2">
                        <LuUser size={48} className="mx-auto text-slate-300" />
                        <p className="text-base font-bold text-slate-600">No attendance logs found matching filters.</p>
                        <p className="text-xs text-slate-400">Try adjusting your date range or selecting a different employee.</p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-slate-50 border-b border-slate-100">
                                    <th className="px-4 py-2.5 text-xs font-bold text-slate-500 uppercase tracking-wider">Employee / Date</th>
                                    <th className="px-4 py-2.5 text-xs font-bold text-slate-500 uppercase tracking-wider">Check-In</th>
                                    <th className="px-4 py-2.5 text-xs font-bold text-slate-500 uppercase tracking-wider">Check-Out</th>
                                    <th className="px-4 py-2.5 text-xs font-bold text-slate-500 uppercase tracking-wider">Duration</th>
                                    <th className="px-4 py-2.5 text-xs font-bold text-slate-500 uppercase tracking-wider">Compliance ({complianceHours}h)</th>
                                    {canManage && <th className="px-4 py-2.5 text-xs font-bold text-slate-500 uppercase tracking-wider">Actions</th>}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {(() => {
                                    // Group logs by user
                                    const groupedLogs = [];
                                    logs.forEach(log => {
                                        const userId = log.user?.staffid || log.staff_id;
                                        let group = groupedLogs.find(g => g.userId === userId);
                                        if (!group) {
                                            group = {
                                                userId,
                                                user: log.user || {},
                                                logs: []
                                            };
                                            groupedLogs.push(group);
                                        }
                                        group.logs.push(log);
                                    });

                                    const hasAnyExpanded = groupedLogs.some(g => g.logs.length >= 2 && !!expandedUsers[g.userId]);
                                    const blurRowClass = 'blur-[2px] opacity-40 hover:blur-0 hover:opacity-85 transition-all duration-200';

                                    return groupedLogs.map((group) => {
                                        const emp = group.user || {};
                                        const profile = emp.profile_info || {};
                                        const initials = emp.firstname ? `${emp.firstname[0]}${emp.lastname[0]}`.toUpperCase() : 'EE';
                                        const isExpanded = !!expandedUsers[group.userId];
                                        const hasMultiple = group.logs.length >= 2;
                                        const isBlurred = hasAnyExpanded && !isExpanded;

                                        if (!hasMultiple) {
                                            const log = group.logs[0];
                                            return (
                                                <tr key={log.id} className={`hover:bg-slate-50/50 transition-all duration-200 ${hasAnyExpanded ? blurRowClass : ''}`}>
                                                    {/* Employee info */}
                                                    <td className="px-4 py-2.5">
                                                        <div className="flex items-center gap-3">
                                                            {profile.image_path ? (
                                                                <img
                                                                    src={`${API_BASE_URL}/${profile.image_path}`}
                                                                    alt=""
                                                                    className="w-8 h-8 rounded-full object-cover border border-slate-100"
                                                                    onError={(e) => { e.target.src = ''; e.target.className = 'w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold border border-slate-100'; }}
                                                                />
                                                            ) : (
                                                                <div className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold text-xs border border-slate-100">
                                                                    {initials}
                                                                </div>
                                                            )}
                                                            <div>
                                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                                    <p className="font-bold text-slate-800 leading-tight">
                                                                        {emp.firstname} {emp.lastname}
                                                                    </p>
                                                                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${emp.employment_type === 'Part-time'
                                                                        ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                                                        : 'bg-indigo-50 text-indigo-700 border border-indigo-100'
                                                                        }`}>
                                                                        {emp.employment_type === 'Part-time' ? `PT (${partTimeComplianceHours}h)` : `FT (${fullTimeComplianceHours}h)`}
                                                                    </span>
                                                                </div>
                                                                <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5">
                                                                    <span>{emp.email}</span>
                                                                    <span>•</span>
                                                                    <span className="font-semibold text-slate-600">{formatDateOnly(log.date)}</span>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </td>

                                                    {/* Check-In */}
                                                    <td className="px-4 py-2.5">
                                                        <p className="text-sm font-semibold text-slate-700">
                                                            {log.check_in_time ? formatTimeOnly(log.check_in_time) : '-'}
                                                        </p>
                                                        {renderPunchSourceBadge(log.punch_source)}
                                                    </td>

                                                    {/* Check-Out */}
                                                    <td className="px-4 py-2.5">
                                                        <p className="text-sm font-semibold text-slate-700">
                                                            {log.check_out_time ? formatTimeOnly(log.check_out_time) : '-'}
                                                        </p>
                                                    </td>

                                                    {/* Work Duration */}
                                                    <td className="px-4 py-2.5">
                                                        <span className={`inline-flex px-2.5 py-1 rounded-lg text-xs font-black ${log.check_out_time
                                                            ? 'bg-slate-100 text-slate-700'
                                                            : 'bg-indigo-50 text-indigo-700 animate-pulse'
                                                            }`}>
                                                            {calculateDuration(log.check_in_time, log.check_out_time)}
                                                        </span>
                                                    </td>

                                                    {/* Compliance */}
                                                    <td className="px-4 py-2.5">
                                                        {(() => {
                                                            const extra = (Number(log.day_onduty_minutes) || 0) + (Number(log.day_timeoff_minutes) || 0) - (Number(log.day_overlap_minutes) || 0);
                                                            const comp = getAttendanceCompliance(log.check_in_time, log.check_out_time, null, log.user, extra);
                                                            const targetHrs = (log.user?.employment_type === 'Part-time' ? partTimeComplianceHours : fullTimeComplianceHours);
                                                            if (comp.isActive) {
                                                                return (
                                                                    <span
                                                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200"
                                                                        title={`Target: ${targetHrs}h/day`}
                                                                    >
                                                                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                                                                        In Progress
                                                                    </span>
                                                                );
                                                            }
                                                            return comp.isCompliant ? (
                                                                <span
                                                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black bg-emerald-50 text-emerald-700 border border-emerald-200"
                                                                    title={`Meets threshold of ${targetHrs}h (${log.user?.employment_type || 'Full-time'})${extra > 0 ? ` [inc. ${Math.round(extra / 60 * 10) / 10}h OD/Time-off]` : ''}`}
                                                                >
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                                                    Compliant
                                                                </span>
                                                            ) : (
                                                                <span
                                                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black bg-rose-50 text-rose-700 border border-rose-200"
                                                                    title={`Below threshold of ${targetHrs}h (${log.user?.employment_type || 'Full-time'})`}
                                                                >
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                                                                    Non-Compliant
                                                                </span>
                                                            );
                                                        })()}
                                                    </td>

                                                    {canManage && (
                                                        <td className="px-4 py-2.5">
                                                            <div className="flex items-center gap-1.5">
                                                                {canEditLog(log.staff_id) && (
                                                                    <button
                                                                        onClick={() => handleEditClick(log)}
                                                                        className="p-2 bg-slate-50 border border-slate-200 hover:bg-indigo-50 hover:text-indigo-600 text-slate-600 rounded-xl transition shadow-sm font-semibold cursor-pointer"
                                                                        title="Edit Log"
                                                                    >
                                                                        <LuPencil size={14} />
                                                                    </button>
                                                                )}
                                                                {canDeleteLog(log.staff_id) && (
                                                                    <button
                                                                        onClick={() => handleDeleteClick(log.id)}
                                                                        className="p-2 bg-slate-50 border border-slate-200 hover:bg-rose-50 hover:text-rose-600 text-slate-600 rounded-xl transition shadow-sm font-semibold cursor-pointer"
                                                                        title="Delete Log"
                                                                    >
                                                                        <LuTrash2 size={14} />
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </td>
                                                    )}
                                                </tr>
                                            );
                                        } else {
                                            return (
                                                <React.Fragment key={group.userId}>
                                                    {/* Parent Row */}
                                                    <tr
                                                        onClick={() => toggleUserExpand(group.userId)}
                                                        className={`transition-all duration-200 cursor-pointer font-medium ${isExpanded ? 'bg-indigo-50/50 hover:bg-indigo-50/60' : 'bg-indigo-50/20 hover:bg-indigo-50/40'} ${isBlurred ? blurRowClass : ''}`}
                                                    >
                                                        <td className="px-4 py-3">
                                                            <div className="flex items-center gap-3">
                                                                <div className="text-indigo-600 p-0.5 hover:bg-indigo-100/50 rounded transition">
                                                                    {isExpanded ? <LuChevronDown size={16} /> : <LuChevronRight size={16} />}
                                                                </div>
                                                                {profile.image_path ? (
                                                                    <img
                                                                        src={`${API_BASE_URL}/${profile.image_path}`}
                                                                        alt=""
                                                                        className="w-8 h-8 rounded-full object-cover border border-slate-100"
                                                                        onError={(e) => { e.target.src = ''; e.target.className = 'w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold border border-slate-100'; }}
                                                                    />
                                                                ) : (
                                                                    <div className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold text-xs border border-slate-100">
                                                                        {initials}
                                                                    </div>
                                                                )}
                                                                <div>
                                                                    <div className="flex items-center gap-2 flex-wrap">
                                                                        <p className="font-bold text-slate-800 leading-tight">
                                                                            {emp.firstname} {emp.lastname}
                                                                        </p>
                                                                        <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${emp.employment_type === 'Part-time'
                                                                            ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                                                            : 'bg-indigo-50 text-indigo-700 border border-indigo-100'
                                                                            }`}>
                                                                            {emp.employment_type === 'Part-time' ? `PT (${partTimeComplianceHours}h)` : `FT (${fullTimeComplianceHours}h)`}
                                                                        </span>
                                                                        <span className="bg-indigo-100 text-indigo-700 text-[10px] font-black uppercase px-2 py-0.5 rounded-full tracking-wider animate-pulse">
                                                                            {group.logs.length} entries
                                                                        </span>
                                                                    </div>
                                                                    <p className="text-xs text-slate-400 mt-0.5">{emp.email}</p>
                                                                </div>
                                                            </div>
                                                        </td>
                                                        <td className="px-4 py-3 text-slate-350">—</td>
                                                        <td className="px-4 py-3 text-slate-350">—</td>
                                                        <td className="px-4 py-3">
                                                            <div className="flex flex-col gap-0.5">
                                                                <span className="inline-flex px-2.5 py-1 rounded-lg text-xs font-black bg-indigo-100/60 text-indigo-800">
                                                                    {calculateTotalDuration(group.logs)}
                                                                </span>
                                                                {(() => {
                                                                    const avg = calculateAverageDuration(group.logs);
                                                                    return avg ? (
                                                                        <span className="text-[10px] text-slate-400 font-medium pl-0.5">
                                                                            Avg: {avg}
                                                                        </span>
                                                                    ) : null;
                                                                })()}
                                                            </div>
                                                        </td>
                                                        <td className="px-4 py-3">
                                                            {(() => {
                                                                const comp = getGroupCompliance(group.logs, null, emp);
                                                                if (comp.isOnlyInProgress) {
                                                                    return (
                                                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                                                                            In Progress
                                                                        </span>
                                                                    );
                                                                }
                                                                if (comp.isAllCompliant) {
                                                                    return (
                                                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                                                            Compliant
                                                                        </span>
                                                                    );
                                                                }
                                                                if (comp.isAllNonCompliant) {
                                                                    return (
                                                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black bg-rose-50 text-rose-700 border border-rose-200">
                                                                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                                                                            Non-Compliant
                                                                        </span>
                                                                    );
                                                                }
                                                                return (
                                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                                        {comp.compliantDays > 0 && (
                                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                                                                {comp.compliantDays} Compliant
                                                                            </span>
                                                                        )}
                                                                        {comp.nonCompliantDays > 0 && (
                                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black bg-rose-50 text-rose-700 border border-rose-200">
                                                                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                                                                                {comp.nonCompliantDays} Non-Compliant
                                                                            </span>
                                                                        )}
                                                                        {comp.inProgressDays > 0 && (
                                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                                                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                                                                                {comp.inProgressDays} In Progress
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                );
                                                            })()}
                                                        </td>
                                                        {canManage && <td className="px-4 py-3 text-slate-350">—</td>}
                                                    </tr>

                                                    {/* Child Rows */}
                                                    {isExpanded && group.logs.map((log, index) => {
                                                        const isLast = index === group.logs.length - 1;
                                                        return (
                                                            <tr key={log.id} className="bg-slate-50/20 hover:bg-slate-50/50 border-l-2 border-indigo-500/30 transition">
                                                                <td className="px-4 py-2.5 pl-10">
                                                                    <div className="flex items-center gap-2 text-xs font-semibold">
                                                                        <span className="font-mono text-slate-300">{isLast ? '└─' : '├─'}</span>
                                                                        <span className="font-semibold text-slate-700">{formatDateOnly(log.date)}</span>
                                                                    </div>
                                                                </td>
                                                                <td className="px-4 py-2.5">
                                                                    <p className="text-sm font-semibold text-slate-700">
                                                                        {log.check_in_time ? formatTimeOnly(log.check_in_time) : '-'}
                                                                    </p>
                                                                    {renderPunchSourceBadge(log.punch_source)}
                                                                </td>
                                                                <td className="px-4 py-2.5">
                                                                    <p className="text-sm font-semibold text-slate-700">
                                                                        {log.check_out_time ? formatTimeOnly(log.check_out_time) : '-'}
                                                                    </p>
                                                                </td>
                                                                <td className="px-4 py-2.5">
                                                                    <span className={`inline-flex px-2.5 py-1 rounded-lg text-xs font-black ${log.check_out_time
                                                                        ? 'bg-slate-100 text-slate-700'
                                                                        : 'bg-indigo-50 text-indigo-700 animate-pulse'
                                                                        }`}>
                                                                        {calculateDuration(log.check_in_time, log.check_out_time)}
                                                                    </span>
                                                                </td>
                                                                <td className="px-4 py-2.5">
                                                                    {(() => {
                                                                        const extra = (Number(log.day_onduty_minutes) || 0) + (Number(log.day_timeoff_minutes) || 0) - (Number(log.day_overlap_minutes) || 0);
                                                                        const comp = getAttendanceCompliance(log.check_in_time, log.check_out_time, null, log.user, extra);
                                                                        const targetHrs = (log.user?.employment_type === 'Part-time' ? partTimeComplianceHours : fullTimeComplianceHours);
                                                                        if (comp.isActive) {
                                                                            return (
                                                                                <span
                                                                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200"
                                                                                    title={`Target: ${targetHrs}h/day`}
                                                                                >
                                                                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                                                                                    In Progress
                                                                                </span>
                                                                            );
                                                                        }
                                                                        return comp.isCompliant ? (
                                                                            <span
                                                                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black bg-emerald-50 text-emerald-700 border border-emerald-200"
                                                                                title={`Meets threshold of ${targetHrs}h (${log.user?.employment_type || 'Full-time'})${extra > 0 ? ` [inc. ${Math.round(extra / 60 * 10) / 10}h OD/Time-off]` : ''}`}
                                                                            >
                                                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                                                                Compliant
                                                                            </span>
                                                                        ) : (
                                                                            <span
                                                                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black bg-rose-50 text-rose-700 border border-rose-200"
                                                                                title={`Below threshold of ${targetHrs}h (${log.user?.employment_type || 'Full-time'})`}
                                                                            >
                                                                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                                                                                Non-Compliant
                                                                            </span>
                                                                        );
                                                                    })()}
                                                                </td>
                                                                {canManage && (
                                                                    <td className="px-4 py-2.5">
                                                                        <div className="flex items-center gap-2">
                                                                            {canEditLog(log.staff_id) && (
                                                                                <button
                                                                                    onClick={() => handleEditClick(log)}
                                                                                    className="p-2 bg-slate-50 border border-slate-200 hover:bg-indigo-50 hover:text-indigo-600 text-slate-600 rounded-xl transition shadow-sm cursor-pointer"
                                                                                    title="Edit Log"
                                                                                >
                                                                                    <LuPencil size={13} />
                                                                                </button>
                                                                            )}
                                                                            {canDeleteLog(log.staff_id) && (
                                                                                <button
                                                                                    onClick={() => handleDeleteClick(log.id)}
                                                                                    className="p-2 bg-slate-50 border border-slate-200 hover:bg-rose-50 hover:text-rose-600 text-slate-600 rounded-xl transition shadow-sm cursor-pointer"
                                                                                    title="Delete Log"
                                                                                >
                                                                                    <LuTrash2 size={13} />
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                )}
                                                            </tr>
                                                        );
                                                    })}
                                                </React.Fragment>
                                            );
                                        }
                                    });
                                })()}
                            </tbody>
                        </table>
                    </div>
                )}

                {/* Table Footer: Pagination controls */}
                {!loading && logs.length > 0 && (
                    <div className="flex flex-col sm:flex-row justify-between items-center gap-4 bg-slate-50 border-t border-slate-100 px-4 py-2.5">
                        <div className="flex items-center gap-2">
                            <span className="text-xs text-slate-500 font-bold uppercase">Rows per page:</span>
                            <select
                                value={limit}
                                onChange={(e) => { setLimit(parseInt(e.target.value)); setPage(1); }}
                                className="bg-white border rounded-lg px-2.5 py-1 text-xs font-bold text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                            >
                                <option value={10}>10</option>
                                <option value={20}>20</option>
                                <option value={50}>50</option>
                                <option value={100}>100</option>
                            </select>
                            <span className="text-xs text-slate-400 font-medium ml-3">
                                Showing {logs.length} of {totalItems} records
                            </span>
                            <div className="hidden sm:flex items-center gap-2 ml-3 pl-3 border-l border-slate-200">
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                    {complianceSummary.compliantCount} Compliant ({complianceHours}h+)
                                </span>
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                                    {complianceSummary.nonCompliantCount} Non-Compliant (&lt;{complianceHours}h)
                                </span>
                                {complianceSummary.inProgressCount > 0 && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                                        {complianceSummary.inProgressCount} In Progress
                                    </span>
                                )}
                            </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                            <button
                                onClick={() => setPage(prev => Math.max(1, prev - 1))}
                                disabled={page === 1}
                                className="p-2 border bg-white rounded-lg hover:bg-slate-100 transition disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                <LuChevronLeft size={16} />
                            </button>

                            <span className="text-xs text-slate-600 font-bold px-3">
                                Page {page} of {totalPages}
                            </span>

                            <button
                                onClick={() => setPage(prev => Math.min(totalPages, prev + 1))}
                                disabled={page === totalPages}
                                className="p-2 border bg-white rounded-lg hover:bg-slate-100 transition disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                <LuChevronRight size={16} />
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* Edit Log Modal */}
            {editingLog && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl max-w-md w-full border border-slate-100 shadow-2xl p-6 relative flex flex-col space-y-4 animate-modal-in animate-duration-200">
                        <button
                            onClick={() => setEditingLog(null)}
                            className="absolute top-4 right-4 p-2 bg-slate-50 hover:bg-slate-100 text-slate-500 rounded-full transition"
                        >
                            <LuX size={18} />
                        </button>

                        <div>
                            <h3 className="text-lg font-black text-slate-800 uppercase tracking-tight">Edit Attendance Record</h3>
                            <p className="text-xs text-slate-400 mt-0.5">
                                For {editingLog.user?.firstname} {editingLog.user?.lastname}
                            </p>
                        </div>

                        <form onSubmit={handleSaveEdit} className="space-y-4 pt-2">
                            {/* Date (locked - tied to the facial recognition check-in) */}
                            <div className="flex flex-col gap-1.5">
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                                    <LuLock size={11} /> Date
                                </label>
                                <input
                                    type="text"
                                    disabled
                                    value={editDate ? formatDateOnly(editDate) : ''}
                                    className="bg-slate-100 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-500 w-full cursor-not-allowed"
                                />
                            </div>

                            {/* Check-In (locked - captured via facial recognition) */}
                            <div className="flex flex-col gap-1.5">
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                                    <LuLock size={11} /> Check-In Time
                                </label>
                                <input
                                    type="time"
                                    disabled
                                    value={editCheckInTime}
                                    className="bg-slate-100 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-500 w-full cursor-not-allowed"
                                />
                                <p className="text-[10px] text-slate-400">Verified via facial recognition and cannot be edited.</p>
                            </div>

                            {/* Check-Out */}
                            <div className="flex flex-col gap-1.5">
                                <div className="flex justify-between items-center">
                                    <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Check-Out Time</label>
                                    {!editCheckOutTime && (
                                        <span className="text-[10px] text-amber-600 font-bold bg-amber-50 px-2 py-0.5 rounded-md">
                                            Currently Checked In
                                        </span>
                                    )}
                                </div>
                                <div className="flex gap-2">
                                    <input
                                        type="time"
                                        value={editCheckOutTime}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            setEditCheckOutTime(val);
                                            // Inline real-time validation
                                            if (val && isEditDateToday) {
                                                const [h, m] = val.split(':').map(Number);
                                                const [nh, nm] = nowInApp.time.split(':').map(Number);
                                                if (h > nh || (h === nh && m > nm)) {
                                                    setEditCheckOutError('Check-out time cannot be in the future.');
                                                    return;
                                                }
                                            }
                                            setEditCheckOutError('');
                                        }}
                                        className={`bg-slate-50 border rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 transition w-full ${editCheckOutError
                                            ? 'border-rose-400 focus:ring-rose-400'
                                            : 'border-slate-200 focus:ring-indigo-500'
                                            }`}
                                    />
                                    {editCheckOutTime && (
                                        <button
                                            type="button"
                                            onClick={() => { setEditCheckOutTime(''); setEditCheckOutError(''); }}
                                            className="px-3 border border-slate-200 rounded-xl text-slate-500 hover:bg-slate-50 text-xs font-bold transition"
                                            title="Clear checkout time (Currently checked in)"
                                        >
                                            Clear
                                        </button>
                                    )}
                                </div>
                                {editCheckOutError ? (
                                    <p className="text-[11px] text-rose-500 font-semibold flex items-center gap-1 mt-0.5">
                                        <svg xmlns="http://www.w3.org/2000/svg" className="w-3 h-3 shrink-0" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20A10 10 0 0 0 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" /></svg>
                                        {editCheckOutError}
                                    </p>
                                ) : (
                                    <p className="text-[10px] text-slate-400">Leave checkout blank if the employee is still active today.</p>
                                )}
                            </div>

                            <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setEditingLog(null)}
                                    className="px-4 py-2 border hover:bg-slate-50 text-slate-600 rounded-xl text-xs font-bold transition uppercase tracking-wider"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSaving}
                                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 uppercase tracking-wider disabled:opacity-50"
                                >
                                    {isSaving ? "Saving..." : "Save Changes"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}



            {/* Delete Confirmation Modal */}
            {deletingLogId && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl max-w-sm w-full border border-slate-100 shadow-2xl p-6 relative flex flex-col items-center text-center space-y-4">
                        <div className="w-14 h-14 rounded-full bg-red-50 flex items-center justify-center">
                            <LuTrash2 className="w-7 h-7 text-red-500" />
                        </div>

                        <div>
                            <h3 className="text-lg font-black text-slate-800 uppercase tracking-tight">Delete Record</h3>
                            <p className="text-sm text-slate-500 mt-1">
                                Are you sure you want to delete this attendance record? This action cannot be undone.
                            </p>
                        </div>

                        <div className="flex gap-3 pt-2 w-full">
                            <button
                                onClick={() => setDeletingLogId(null)}
                                disabled={isDeleting}
                                className="flex-1 px-4 py-2.5 border border-slate-200 hover:bg-slate-50 text-slate-600 rounded-xl text-xs font-bold transition uppercase tracking-wider disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleConfirmDelete}
                                disabled={isDeleting}
                                className="flex-1 px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 uppercase tracking-wider disabled:opacity-50"
                            >
                                {isDeleting ? "Deleting..." : "Delete"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AttendanceReport;
