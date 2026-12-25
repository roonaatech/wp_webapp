import React, { useEffect, useLayoutEffect, useState, useRef } from 'react';
import { FiEdit2, FiTrash2, FiPlus, FiX, FiAlertTriangle, FiKey, FiChevronDown, FiInfo, FiLock } from 'react-icons/fi';
import { LuSparkles, LuBuilding2, LuHouse, LuBriefcase, LuCalendar, LuCheck, LuHistory, LuClock, LuSearch, LuRefreshCw, LuUserCheck, LuUsers, LuShield, LuArrowRight, LuTag, LuMail, LuUser } from 'react-icons/lu';
import axios from 'axios';
import toast from 'react-hot-toast';
import { useLocation, useNavigate } from 'react-router-dom';
import API_BASE_URL from '../config/api.config';
import ModernLoader from '../components/ModernLoader';
import DateFilterInput from '../components/DateFilterInput';
import MermaidChart from '../components/MermaidChart';
import {
    hasAdminPermission,
    canApproveLeave,
    canApproveOnDuty,
    canManageUsers as canManageUsersUtil,
    canManageUsersAll as canManageUsersAllUtil,
    canViewUsers as canViewUsersUtil,
    canViewUsersAll as canViewUsersAllUtil,
    canViewChangeHistory,
    canAccessUsersPage,
    getRoleDisplayName,
    getRoleColor as getRoleColorUtil,
    getHierarchyLevel,
    canBeApproverFor,
    getCachedRoles,
    fetchRoles,
    needsApprover,
    getApproverLabel,
    getRoleById,
    canManageOnboarding,
    isAdminOrAbove
} from '../utils/roleUtils';
import TableSortIcon from '../components/TableSortIcon';
import { formatInTimezone, parseAppTimezone, formatDateOnly, formatTimeOnly, getCurrentInAppTimezone } from '../utils/timezone.util';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as ChartTooltip, ResponsiveContainer } from 'recharts';
import { isAttendanceEnabled } from '../utils/attendanceConfig';

const LEAVE_TYPE_PALETTES = [
    { border: 'border-blue-400 hover:border-blue-500', text: 'text-blue-600' },
    { border: 'border-emerald-400 hover:border-emerald-500', text: 'text-emerald-600' },
    { border: 'border-amber-400 hover:border-amber-500', text: 'text-amber-600' },
    { border: 'border-purple-400 hover:border-purple-500', text: 'text-purple-600' },
    { border: 'border-rose-400 hover:border-rose-500', text: 'text-rose-600' },
    { border: 'border-teal-400 hover:border-teal-500', text: 'text-teal-600' },
    { border: 'border-indigo-400 hover:border-indigo-500', text: 'text-indigo-600' },
    { border: 'border-cyan-400 hover:border-cyan-500', text: 'text-cyan-600' },
];

const getLeavePalette = (name = '', index = 0) => {
    const lower = (name || '').toLowerCase();
    if (lower.includes('casual')) return LEAVE_TYPE_PALETTES[0];
    if (lower.includes('annual') || lower.includes('earned') || lower.includes('vacation')) return LEAVE_TYPE_PALETTES[1];
    if (lower.includes('loss') || lower.includes('unpaid') || lower.includes('lop')) return LEAVE_TYPE_PALETTES[2];
    if (lower.includes('matern') || lower.includes('patern')) return LEAVE_TYPE_PALETTES[3];
    if (lower.includes('sick') || lower.includes('medical') || lower.includes('emergency')) return LEAVE_TYPE_PALETTES[4];
    if (lower.includes('bereav') || lower.includes('special')) return LEAVE_TYPE_PALETTES[5];
    if (lower.includes('comp') || lower.includes('duty')) return LEAVE_TYPE_PALETTES[6];
    return LEAVE_TYPE_PALETTES[index % LEAVE_TYPE_PALETTES.length];
};

const Users = () => {
    // Permission check state
    const [permissionChecked, setPermissionChecked] = useState(false);
    const [hasPermission, setHasPermission] = useState(false);
    const [systemSettings, setSystemSettings] = useState(() => {
        try {
            return JSON.parse(localStorage.getItem('settings') || '{}');
        } catch {
            return {};
        }
    });

    const attendanceEnabled = isAttendanceEnabled(systemSettings);

    useEffect(() => {
        const handleSettingsLoaded = () => {
            try {
                setSystemSettings(JSON.parse(localStorage.getItem('settings') || '{}'));
            } catch {
                // ignore
            }
        };
        window.addEventListener('settingsLoaded', handleSettingsLoaded);
        return () => window.removeEventListener('settingsLoaded', handleSettingsLoaded);
    }, []);

    const getDurationHours = (checkInStr, checkOutStr) => {
        if (!checkInStr || !checkOutStr) return 0;
        try {
            const checkIn = new Date(checkInStr);
            const checkOut = new Date(checkOutStr);
            const diffMs = checkOut.getTime() - checkIn.getTime();
            if (diffMs <= 0) return 0;
            return parseFloat((diffMs / (1000 * 60 * 60)).toFixed(2));
        } catch {
            return 0;
        }
    };

    const getChartData = (presentLogs, activeHolidays = new Set()) => {
        const dailyRawHours = {};
        (presentLogs || []).forEach(log => {
            if (!log.check_in_time || !log.date) return;
            const dateParts = String(log.date).split('-');
            const logDate = dateParts.length === 3
                ? new Date(Number(dateParts[0]), Number(dateParts[1]) - 1, Number(dateParts[2]))
                : new Date(log.date);

            // Ignore Sundays (day 0)
            if (logDate.getDay() === 0) return;

            // Ignore Holidays
            const dateStr = String(log.date).split('T')[0];
            if (activeHolidays && (
                (activeHolidays.has && activeHolidays.has(dateStr)) ||
                (Array.isArray(activeHolidays) && activeHolidays.includes(dateStr))
            )) {
                return;
            }

            const hrs = getDurationHours(log.check_in_time, log.check_out_time);
            dailyRawHours[dateStr] = (dailyRawHours[dateStr] || 0) + hrs;
        });

        const sortedRaw = Object.entries(dailyRawHours).sort((a, b) => a[0].localeCompare(b[0]));
        return sortedRaw.map(([rawDate, hours]) => {
            return {
                date: formatDateOnly(rawDate),
                hours: parseFloat(hours.toFixed(2))
            };
        });
    };

    // Leave Types Modal State
    const [showLeaveModal, setShowLeaveModal] = useState(false);
    const [leaveModalUser, setLeaveModalUser] = useState(null);
    const [leaveModalLoading, setLeaveModalLoading] = useState(false);
    const [leaveModalError, setLeaveModalError] = useState('');
    const [leaveModalSaving, setLeaveModalSaving] = useState(false);
    const [modalLeaveTypes, setModalLeaveTypes] = useState([]); // unified: all types, with assigned/unassigned


    // Handler to open the Edit Leave Types modal and fetch leave types for a user
    const handleEditLeaveTypes = async (user) => {
        setLeaveModalUser(user);
        setShowLeaveModal(true);
        setLeaveModalLoading(true);
        setLeaveModalError('');
        try {
            const token = localStorage.getItem('token');
            // Get all leave types
            const allTypesRes = await axios.get(`${API_BASE_URL}/api/leavetypes/admin/all`, {
                headers: { 'x-access-token': token }
            });
            // Get user assignments
            const userTypesRes = await axios.get(`${API_BASE_URL}/api/user/${user.staffid}/leave-types`, {
                headers: { 'x-access-token': token }
            });
            // Build a map of assigned leave_type_id
            const assignedMap = {};
            userTypesRes.data.forEach(lt => {
                if (lt.assigned) assignedMap[lt.leave_type_id] = lt;
            });
            // Filter leave types based on gender restriction AND active status
            const userGender = user.gender;
            const filteredLeaveTypes = allTypesRes.data.filter(lt => {
                // Only show active leave types
                if (!lt.status) {
                    return false;
                }
                // If no gender restriction or empty array, show to all
                if (!lt.gender_restriction || lt.gender_restriction.length === 0) {
                    return true;
                }
                // If user has no gender set, show all leave types
                if (!userGender) {
                    return true;
                }
                // Check if user's gender is in the restriction list
                return lt.gender_restriction.includes(userGender);
            });
            // All leave types: only mark as assigned if present in user_leave_types
            const merged = filteredLeaveTypes.map(lt => {
                const assigned = assignedMap[lt.id];
                return {
                    leave_type_id: lt.id,
                    name: lt.name,
                    assigned: !!assigned,
                    days_allowed: assigned ? assigned.days_allowed : '',
                    days_used: assigned ? assigned.days_used : 0
                };
            });
            setModalLeaveTypes(merged);
        } catch (err) {
            setLeaveModalError('Failed to load leave types');
        } finally {
            setLeaveModalLoading(false);
        }
    };

    // Handler to save leave types for a user
    const handleSaveLeaveTypes = async () => {
        setLeaveModalSaving(true);
        setLeaveModalError('');
        try {
            const token = localStorage.getItem('token');
            // Only send assigned types with days_allowed
            const leaveTypesPayload = modalLeaveTypes.filter(lt => lt.assigned && lt.days_allowed !== '').map(lt => ({
                leave_type_id: lt.leave_type_id,
                days_allowed: Number(lt.days_allowed)
            }));
            await axios.put(`${API_BASE_URL}/api/user/${leaveModalUser.staffid}/leave-types`,
                { leaveTypes: leaveTypesPayload },
                { headers: { 'x-access-token': token } }
            );
            toast.success('Leave types updated successfully');
            // Refresh leave balance for this user to show updated data
            await fetchLeaveBalance(leaveModalUser.staffid);
            setShowLeaveModal(false);
        } catch (err) {
            console.error('Error saving leave types:', err);
            const errorMessage = err.response?.data?.message || err.message || 'Failed to save leave types';
            setLeaveModalError(errorMessage);
            toast.error(errorMessage);
        } finally {
            setLeaveModalSaving(false);
        }
    };

    // Handler to add a leave type to user
    const handleAddLeaveTypeToUser = (leaveTypeId) => {
        setModalLeaveTypes(prev => prev.map(lt =>
            lt.leave_type_id === leaveTypeId
                ? { ...lt, assigned: true, days_allowed: '' }
                : lt
        ));
    };

    // Handler to remove a leave type from user
    const handleRemoveLeaveTypeFromUser = (leaveTypeId) => {
        setModalLeaveTypes(prev => prev.map(lt =>
            lt.leave_type_id === leaveTypeId
                ? { ...lt, assigned: false, days_allowed: '' }
                : lt
        ));
    };

    // Handler to edit days_allowed for a leave type
    const handleEditDaysAllowed = (leaveTypeId, days) => {
        setModalLeaveTypes(prev => prev.map(lt =>
            lt.leave_type_id === leaveTypeId
                ? { ...lt, days_allowed: days }
                : lt
        ));
    };

    const [users, setUsers] = useState([]);
    const [allUsersRef, setAllUsersRef] = useState([]); // For Org Chart hierarchy
    const [fullScreenChart, setFullScreenChart] = useState(null); // Store chart data for full screen
    const [chartZoom, setChartZoom] = useState(1); // Zoom level for full-screen chart
    const [panX, setPanX] = useState(0); // Horizontal pan offset
    const [panY, setPanY] = useState(0); // Vertical pan offset
    const [isDragging, setIsDragging] = useState(false); // Is user dragging the chart
    const [dragStart, setDragStart] = useState({ x: 0, y: 0 }); // Starting position of drag
    const [managersAndAdmins, setManagersAndAdmins] = useState([]);
    const [availableRoles, setAvailableRoles] = useState([]); // All available roles for dropdown
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState(() => {
        const params = new URLSearchParams(window.location.search);
        const statusParam = params.get('status');
        if (statusParam) {
            return statusParam.split(',').filter(s => s.trim() !== '');
        }
        return ['active'];
    }); // Array of selected status values
    const [showStatusDropdown, setShowStatusDropdown] = useState(false); // Toggle status dropdown
    const [roleFilter, setRoleFilter] = useState([]); // Array of selected role ids
    const [showRoleDropdown, setShowRoleDropdown] = useState(false); // Toggle role dropdown
    const [managerFilter, setManagerFilter] = useState([]); // Array of selected manager ids
    const [showManagerDropdown, setShowManagerDropdown] = useState(false); // Toggle manager dropdown
    const [workModeFilter, setWorkModeFilter] = useState([]); // Array of selected work modes: 'Office', 'Work from home', 'Hybrid'
    const [showWorkModeDropdown, setShowWorkModeDropdown] = useState(false); // Toggle work mode dropdown
    const [employmentTypeFilter, setEmploymentTypeFilter] = useState([]); // Array of selected employment types: 'Full-time', 'Part-time'
    const [showEmploymentTypeDropdown, setShowEmploymentTypeDropdown] = useState(false); // Toggle employment type dropdown
    const [genderFilter, setGenderFilter] = useState([]); // Array of selected genders: 'Male', 'Female', 'Transgender', 'Unspecified'
    const [showGenderDropdown, setShowGenderDropdown] = useState(false); // Toggle gender dropdown

    // Refs for click-outside detection
    const statusDropdownRef = useRef(null);
    const roleDropdownRef = useRef(null);
    const managerDropdownRef = useRef(null);
    const workModeDropdownRef = useRef(null);
    const employmentTypeDropdownRef = useRef(null);
    const genderDropdownRef = useRef(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [totalPages, setTotalPages] = useState(0);
    const [totalItems, setTotalItems] = useState(0);
    const [pageSize, setPageSize] = useState(10);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const location = useLocation();
    const [showAddModal, setShowAddModal] = useState(false);
    const [showAuthInfo, setShowAuthInfo] = useState(true); // Show auth info first, then form
    const [editingUserId, setEditingUserId] = useState(null);
    const [editingUserFromPhp, setEditingUserFromPhp] = useState(false); // Track if user is from PHP app
    const [expandedUserId, setExpandedUserId] = useState(null);
    const [selectedUserForModal, setSelectedUserForModal] = useState(null);
    const [activeTab, setActiveTab] = useState('history');
    const [leaveBalances, setLeaveBalances] = useState({});
    const [loadingBalance, setLoadingBalance] = useState({});
    const [yearlyHistory, setYearlyHistory] = useState({});
    const [loadingHistory, setLoadingHistory] = useState({});
    const [attendanceHistory, setAttendanceHistory] = useState({});
    const [loadingAttendance, setLoadingAttendance] = useState({});
    const [userAvailableYears, setUserAvailableYears] = useState({}); // staffid -> [2026, 2025, ...]
    const [selectedHistoryYear, setSelectedHistoryYear] = useState({}); // staffid -> year
    const [changeHistory, setChangeHistory] = useState({});
    const [loadingChangeHistory, setLoadingChangeHistory] = useState({});
    const [changeHistoryFilter, setChangeHistoryFilter] = useState({}); // staffid -> 'all' | 'leave' | 'org' | 'profile' | 'attendance'
    const [changeHistoryDuration, setChangeHistoryDuration] = useState({}); // staffid -> 'all' | '7d' | '30d' | '90d' | 'this_month' | 'this_year' | 'custom'
    const [changeHistoryCustomDates, setChangeHistoryCustomDates] = useState({}); // staffid -> { start: '', end: '' }
    const [changeHistorySearch, setChangeHistorySearch] = useState({}); // staffid -> search text
    const [changeHistoryChangerFilter, setChangeHistoryChangerFilter] = useState({}); // staffid -> changer name | 'all'
    const [changeHistoryPage, setChangeHistoryPage] = useState({}); // staffid -> page number (default 1)
    const [changeHistoryPageSize, setChangeHistoryPageSize] = useState({}); // staffid -> items per page (default 10)
    const [holidaysSet, setHolidaysSet] = useState(new Set());
    const [holidaysMap, setHolidaysMap] = useState({});
    const [chartFilters, setChartFilters] = useState({}); // staffid -> '30d' | '60d' | '90d' | 'year'
    const [showAbsent, setShowAbsent] = useState({}); // staffid -> true when absent days are shown (hidden by default)
    const [historyTooltip, setHistoryTooltip] = useState({ show: false, events: [], anchor: null, date: null });
    const tooltipRef = useRef(null);
    const [tooltipCoords, setTooltipCoords] = useState({ left: 0, top: 0, ready: false });

    // Fetch active company holidays to ignore in chart and mark in calendar
    useEffect(() => {
        const fetchHolidays = async () => {
            try {
                const token = localStorage.getItem('token');
                if (!token) return;
                const res = await axios.get(`${API_BASE_URL}/api/holidays?status=1`, {
                    headers: { 'x-access-token': token }
                });
                const set = new Set();
                const map = {};
                (res.data || []).forEach(h => {
                    const dStr = (h.holiday_date || h.date)?.split('T')[0];
                    if (dStr) {
                        set.add(dStr);
                        map[dStr] = h.holiday_name || h.name || 'Holiday';
                    }
                });
                setHolidaysSet(set);
                setHolidaysMap(map);
            } catch (e) {
                console.error("Error fetching holidays in Users:", e);
            }
        };
        fetchHolidays();
    }, []);

    // Keep the Yearly History tooltip inside the viewport: flip to the left of the
    // hovered cell when it would overflow on the right, and clamp it vertically.
    useLayoutEffect(() => {
        if (!historyTooltip.show || !historyTooltip.anchor || !tooltipRef.current) {
            return;
        }
        const MARGIN = 8;
        const GAP = 10;
        const a = historyTooltip.anchor;
        const tw = tooltipRef.current.offsetWidth;
        const th = tooltipRef.current.offsetHeight;
        const vw = window.innerWidth;
        const vh = window.innerHeight;

        // Horizontal: prefer right side, flip to left if it would overflow
        let left = a.right + GAP;
        if (left + tw + MARGIN > vw) {
            left = a.left - GAP - tw;
        }
        left = Math.max(MARGIN, Math.min(left, vw - tw - MARGIN));

        // Vertical: align with the cell top, clamp within the viewport
        let top = a.top;
        top = Math.max(MARGIN, Math.min(top, vh - th - MARGIN));

        setTooltipCoords({ left, top, ready: true });
    }, [historyTooltip.show, historyTooltip.anchor, historyTooltip.events]);
    const [formData, setFormData] = useState({
        firstname: '',
        lastname: '',
        email: '',
        secondary_email: '',
        password: '',
        confirmPassword: '',
        role: '4',
        approving_manager_id: '',
        gender: '',
        work_mode: 'Office',
        hybrid_office_days: [],
        employment_type: 'Full-time'
    });
    const [formError, setFormError] = useState(null);
    const [submitting, setSubmitting] = useState(false);
    const [confirmationModal, setConfirmationModal] = useState({
        show: false,
        title: '',
        message: '',
        confirmText: '',
        confirmButtonColor: '',
        action: null,
        data: null
    });
    const [showPasswordResetModal, setShowPasswordResetModal] = useState(false);
    const [resetPasswordData, setResetPasswordData] = useState({ userId: null, userName: '', newPassword: '', confirmPassword: '' });
    const [resetPasswordError, setResetPasswordError] = useState(null);
    const [resettingPassword, setResettingPassword] = useState(false);
    const [showSuccessNotification, setShowSuccessNotification] = useState(false);
    const [successMessage, setSuccessMessage] = useState('');
    const [sortField, setSortField] = useState('staffid');
    const [sortDirection, setSortDirection] = useState('asc'); // 'asc' or 'desc'
    const [letterFilter, setLetterFilter] = useState(''); // '' means no filter, or single letter A-Z
    const [openActionMenu, setOpenActionMenu] = useState(null); // staffid of the open action dropdown, or null

    const navigate = useNavigate();
    const user = JSON.parse(localStorage.getItem('user') || '{}');

    // Check permission by fetching fresh role data from API - MUST BE FIRST EFFECT
    useEffect(() => {
        const checkPermission = async () => {
            try {
                // Force refresh roles from server to get latest permissions
                await fetchRoles(true);

                // Now check if user can manage or view users with fresh data
                const canAccess = canAccessUsersPage(user.role);

                if (!canAccess) {
                    navigate('/unauthorized', { replace: true });
                } else {
                    setHasPermission(true);
                }
            } catch (error) {
                console.error('Error checking permissions:', error);
                navigate('/unauthorized', { replace: true });
            } finally {
                setPermissionChecked(true);
            }
        };

        checkPermission();
    }, [user.role, navigate]);

    // Use permission-based checks for UI (after permission is confirmed)
    const isAdmin = hasAdminPermission(user.role);
    const canApprove = canApproveLeave(user.role) || canApproveOnDuty(user.role);
    const canManageUsers = canManageUsersUtil(user.role);
    const canManageAllUsers = canManageUsersAllUtil(user.role);
    const canViewAllUsers = canViewUsersAllUtil(user.role);
    const canViewUsersOnly = canViewUsersUtil(user.role) && !canManageUsers; // View-only if has view but not manage
    const hasAllStaffAccess = canManageAllUsers || canViewAllUsers || isAdmin;
    const currentUserIdStr = String(user.staffid || user.id || '');
    const isShowingMySubordinatesOnly = Boolean(currentUserIdStr) && managerFilter.length === 1 && managerFilter[0] === currentUserIdStr;
    const isAllowed = hasPermission; // Only use the verified permission

    // Helper function to check if current user can manage a specific user
    // Returns true if: isAdmin OR canManageAllUsers OR (canManageUsers && user is a subordinate)
    // Also checks hierarchy: users can only manage users with LOWER authority (higher hierarchy_level)
    // Exception: Can manage same-role users if current user is their approving manager
    const canManageSpecificUser = (targetUser) => {
        if (!canManageUsers && !isAdmin) return false;

        // Get hierarchy levels
        const currentUserLevel = getHierarchyLevel(user.role);
        const targetUserLevel = getHierarchyLevel(targetUser.role);
        const isApprovingManager = targetUser.approving_manager_id === user.staffid;

        // Super admin (level 0) can edit anyone
        if (currentUserLevel === 0) return true;

        // Cannot edit users with higher authority (lower hierarchy level)
        if (targetUserLevel < currentUserLevel) return false;

        // For same level: only allow if current user is the approving manager
        if (targetUserLevel === currentUserLevel) {
            return isApprovingManager;
        }

        // Now check manage permissions for lower authority users
        if (isAdmin || canManageAllUsers) return true;

        // Can only manage subordinates (users where approving_manager_id === current user's staffid)
        return isApprovingManager;
    };

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const statusParam = params.get('status');
        if (statusParam) {
            // Split comma-separated values into an array
            const statusArray = statusParam.split(',').filter(s => s.trim() !== '');
            setStatusFilter(statusArray);
        } else {
            setStatusFilter(['active']);
        }
    }, [location.search]);

    // Fetch Managers List (Once)
    useEffect(() => {
        if (isAllowed) {
            fetchManagersAndAdmins();
            fetchAvailableRoles();
        }
    }, [isAllowed]);

    // Reset page on filter change
    useEffect(() => {
        setCurrentPage(1);
    }, [searchTerm, statusFilter, pageSize, letterFilter, roleFilter, managerFilter, workModeFilter, employmentTypeFilter, genderFilter]);

    // Fetch Users when params change
    useEffect(() => {
        if (isAllowed) {
            const timeoutId = setTimeout(() => {
                fetchUsers(currentPage);
            }, 300); // Debounce
            return () => clearTimeout(timeoutId);
        }
    }, [isAllowed, currentPage, searchTerm, statusFilter, pageSize, letterFilter, roleFilter, managerFilter, workModeFilter, employmentTypeFilter, genderFilter]);

    // Close dropdowns when clicking outside
    useEffect(() => {
        const handleClickOutside = (event) => {
            if (statusDropdownRef.current && !statusDropdownRef.current.contains(event.target)) {
                setShowStatusDropdown(false);
            }
            if (roleDropdownRef.current && !roleDropdownRef.current.contains(event.target)) {
                setShowRoleDropdown(false);
            }
            if (managerDropdownRef.current && !managerDropdownRef.current.contains(event.target)) {
                setShowManagerDropdown(false);
            }
            if (workModeDropdownRef.current && !workModeDropdownRef.current.contains(event.target)) {
                setShowWorkModeDropdown(false);
            }
            if (employmentTypeDropdownRef.current && !employmentTypeDropdownRef.current.contains(event.target)) {
                setShowEmploymentTypeDropdown(false);
            }
            if (genderDropdownRef.current && !genderDropdownRef.current.contains(event.target)) {
                setShowGenderDropdown(false);
            }
        };

        // Add event listener when any dropdown is open
        if (showStatusDropdown || showRoleDropdown || showManagerDropdown || showWorkModeDropdown || showEmploymentTypeDropdown || showGenderDropdown) {
            document.addEventListener('mousedown', handleClickOutside);
        }

        // Cleanup
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [showStatusDropdown, showRoleDropdown, showManagerDropdown, showWorkModeDropdown, showEmploymentTypeDropdown, showGenderDropdown]);

    // Close action dropdown when clicking outside
    useEffect(() => {
        if (!openActionMenu) return;
        const handleOutside = () => {
            setOpenActionMenu(null);
        };
        document.addEventListener('click', handleOutside);
        return () => document.removeEventListener('click', handleOutside);
    }, [openActionMenu]);

    const fetchUsers = async (page) => {
        try {
            setLoading(true);
            setError(null);
            const token = localStorage.getItem('token');
            if (!token) {
                setError('No authentication token found. Please login first.');
                return;
            }

            const queryParams = new URLSearchParams({
                page: page,
                limit: pageSize,
                search: searchTerm,
                letter: letterFilter
            });

            // Add status filter if any statuses are selected
            if (statusFilter.length > 0) {
                queryParams.append('status', statusFilter.join(','));
            }

            // Add role filter if any roles are selected
            if (roleFilter.length > 0) {
                queryParams.append('role', roleFilter.join(','));
            }

            // Add manager filter
            if (managerFilter.length > 0) {
                queryParams.append('manager', managerFilter.join(','));
            }

            // Add work mode filter
            if (workModeFilter.length > 0) {
                queryParams.append('work_mode', workModeFilter.join(','));
            }

            // Add employment type filter
            if (employmentTypeFilter.length > 0) {
                queryParams.append('employment_type', employmentTypeFilter.join(','));
            }

            // Add gender filter
            if (genderFilter.length > 0) {
                queryParams.append('gender', genderFilter.join(','));
            }

            const response = await axios.get(`${API_BASE_URL}/api/admin/users?${queryParams.toString()}`, {
                headers: { 'x-access-token': token }
            });

            if (response.data.users) {
                setUsers(response.data.users); // users is now the current page
                setTotalPages(response.data.totalPages);
                setTotalItems(response.data.totalItems);
            } else {
                setUsers(response.data);
                setTotalPages(1);
                setTotalItems(response.data.length);
            }
        } catch (error) {
            console.error('Error fetching users:', error);
            setError(error.response?.data?.message || error.message || 'Failed to fetch users');
        } finally {
            setLoading(false);
        }
    };

    const fetchManagersAndAdmins = async () => {
        try {
            const token = localStorage.getItem('token');
            if (!token) return;
            const response = await axios.get(`${API_BASE_URL}/api/admin/managers-admins`, {
                headers: { 'x-access-token': token }
            });
            setManagersAndAdmins(response.data);
        } catch (error) {
            console.error('Error fetching managers and admins:', error);
        }
    };

    const fetchAvailableRoles = async () => {
        try {
            const token = localStorage.getItem('token');
            if (!token) return;
            const response = await axios.get(`${API_BASE_URL}/api/roles`, {
                headers: { 'x-access-token': token }
            });
            setAvailableRoles(response.data);
        } catch (error) {
            console.error('Error fetching roles:', error);
        }
    };

    const fetchAllUsersForChart = async () => {
        try {
            const token = localStorage.getItem('token');
            if (!token) return;
            const response = await axios.get(`${API_BASE_URL}/api/admin/users?limit=all&status=active`, {
                headers: { 'x-access-token': token }
            });
            if (response.data.users) {
                setAllUsersRef(response.data.users.filter(u => u.active === 1 || u.active === true));
            }
        } catch (error) {
            console.error('Error fetching all users for chart:', error);
        }
    };


    const fetchLeaveBalance = async (userId, yearOverride = null) => {
        try {
            setLoadingBalance(prev => ({ ...prev, [userId]: true }));
            const token = localStorage.getItem('token');
            if (!token) return;

            const year = yearOverride || selectedHistoryYear[userId] || getCurrentInAppTimezone().full.getFullYear();
            const response = await axios.get(`${API_BASE_URL}/api/leave/user-balance/${userId}?year=${year}`, {
                headers: { 'x-access-token': token }
            });

            setLeaveBalances(prev => ({
                ...prev,
                [userId]: response.data
            }));
        } catch (error) {
            console.error(`Error fetching leave balance for user ${userId}:`, error);
            const errorMessage = error.response?.data?.message || error.message || 'Failed to load leave balance';
            setLeaveBalances(prev => ({
                ...prev,
                [userId]: { error: errorMessage }
            }));
        } finally {
            setLoadingBalance(prev => ({ ...prev, [userId]: false }));
        }
    };

    const fetchUserAvailableYears = async (userId) => {
        try {
            const token = localStorage.getItem('token');
            if (!token) return null;
            const response = await axios.get(`${API_BASE_URL}/api/admin/users/${userId}/available-years`, {
                headers: { 'x-access-token': token }
            });
            const years = Array.isArray(response.data?.years) ? response.data.years : [];
            setUserAvailableYears(prev => ({ ...prev, [userId]: years }));
            const currentYear = getCurrentInAppTimezone().full.getFullYear();
            const defaultYear = years.includes(currentYear) ? currentYear : (years[0] || currentYear);
            setSelectedHistoryYear(prev => ({ ...prev, [userId]: prev[userId] || defaultYear }));
            return { years, defaultYear };
        } catch (error) {
            console.error(`Error fetching available years for user ${userId}:`, error);
            return null;
        }
    };

    const fetchYearlyHistory = async (userId, yearOverride = null) => {
        try {
            setLoadingHistory(prev => ({ ...prev, [userId]: true }));
            const token = localStorage.getItem('token');
            if (!token) return;
            const year = yearOverride || selectedHistoryYear[userId] || getCurrentInAppTimezone().full.getFullYear();

            const response = await axios.get(`${API_BASE_URL}/api/admin/users/${userId}/yearly-history?year=${year}`, {
                headers: { 'x-access-token': token }
            });

            setYearlyHistory(prev => ({
                ...prev,
                [userId]: response.data
            }));
        } catch (error) {
            console.error(`Error fetching yearly history for user ${userId}:`, error);
            const errorMessage = error.response?.data?.message || error.message || 'Failed to load history';
            setYearlyHistory(prev => ({
                ...prev,
                [userId]: { error: errorMessage }
            }));
        } finally {
            setLoadingHistory(prev => ({ ...prev, [userId]: false }));
        }
    };

    const fetchAttendanceHistory = async (userId, yearOverride = null) => {
        try {
            setLoadingAttendance(prev => ({ ...prev, [userId]: true }));
            const token = localStorage.getItem('token');
            if (!token) return;
            const year = yearOverride || selectedHistoryYear[userId] || getCurrentInAppTimezone().full.getFullYear();

            const response = await axios.get(`${API_BASE_URL}/api/admin/users/${userId}/attendance-history?year=${year}`, {
                headers: { 'x-access-token': token }
            });

            setAttendanceHistory(prev => ({
                ...prev,
                [userId]: response.data
            }));
        } catch (error) {
            console.error(`Error fetching attendance history for user ${userId}:`, error);
            const errorMessage = error.response?.data?.message || error.message || 'Failed to load attendance';
            setAttendanceHistory(prev => ({
                ...prev,
                [userId]: { error: errorMessage }
            }));
        } finally {
            setLoadingAttendance(prev => ({ ...prev, [userId]: false }));
        }
    };

    const fetchStaffChangeHistory = async (userId, category = 'all', duration = null, startDate = null, endDate = null) => {
        const targetUser = users.find(usr => usr.staffid === userId);
        if (!canViewChangeHistory(user.role, targetUser, user.id || user.staffid)) {
            return;
        }
        setLoadingChangeHistory(prev => ({ ...prev, [userId]: true }));
        try {
            const token = localStorage.getItem('token');
            const dur = duration !== null ? duration : (changeHistoryDuration[userId] || '30d');
            const custom = changeHistoryCustomDates[userId] || {};
            const sDate = startDate !== null ? startDate : custom.start;
            const eDate = endDate !== null ? endDate : custom.end;

            const params = { category, limit: 250 };
            if (dur && dur !== 'all') params.duration = dur;
            if (sDate) params.startDate = sDate;
            if (eDate) params.endDate = eDate;

            const res = await axios.get(`${API_BASE_URL}/api/admin/users/${userId}/change-history`, {
                params,
                headers: { 'x-access-token': token }
            });
            if (res.data && res.data.success) {
                setChangeHistory(prev => ({
                    ...prev,
                    [userId]: res.data
                }));
            }
        } catch (error) {
            console.error(`Error fetching change history for user ${userId}:`, error);
            const errorMessage = error.response?.data?.message || error.message || 'Failed to load change history';
            setChangeHistory(prev => ({
                ...prev,
                [userId]: { error: errorMessage }
            }));
        } finally {
            setLoadingChangeHistory(prev => ({ ...prev, [userId]: false }));
        }
    };

    const handleExpandUser = (userId) => {
        if (expandedUserId === userId) {
            setExpandedUserId(null);
            setSelectedUserForModal(null);
        } else {
            const targetUser = users.find(usr => usr.staffid === userId);
            setSelectedUserForModal(targetUser || null);
            setExpandedUserId(userId);
            setActiveTab('history');
            // Fetch leave balance if not already loaded
            if (!leaveBalances[userId]) {
                fetchLeaveBalance(userId);
            }
            if (!userAvailableYears[userId]) {
                fetchUserAvailableYears(userId);
            }
            if (!yearlyHistory[userId]) {
                fetchYearlyHistory(userId);
            }
            if (attendanceEnabled && !attendanceHistory[userId]) {
                fetchAttendanceHistory(userId);
            }
            // Fetch all users for org chart if not already loaded
            if (allUsersRef.length === 0) {
                fetchAllUsersForChart();
            }
            // Pre-fetch staff change history (default to 30 days)
            if (targetUser && canViewChangeHistory(user.role, targetUser, user.id || user.staffid)) {
                if (!changeHistory[userId]) {
                    fetchStaffChangeHistory(userId, 'all', '30d');
                }
            }
        }
    };

    const handleCloseUserModal = () => {
        setExpandedUserId(null);
        setSelectedUserForModal(null);
    };

    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                if (fullScreenChart) {
                    handleCloseFullScreen();
                } else if (expandedUserId) {
                    handleCloseUserModal();
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [fullScreenChart, expandedUserId]);

    const handleAddUserClick = () => {
        setShowAddModal(true);
        setShowAuthInfo(true); // Show auth info first
        setEditingUserId(null);
        setFormError(null);
    };

    const handleProceedToCreate = () => {
        setShowAuthInfo(false);
        setFormData({
            firstname: '',
            lastname: '',
            email: '',
            secondary_email: '',
            password: '',
            confirmPassword: '',
            role: '4',
            approving_manager_id: '',
            gender: '',
            work_mode: 'Office',
            hybrid_office_days: []
        });
    };

    const handleCloseModal = () => {
        setShowAddModal(false);
        setEditingUserId(null);
        setEditingUserFromPhp(false);
        setFormError(null);
        setFormData({
            firstname: '',
            lastname: '',
            email: '',
            secondary_email: '',
            password: '',
            confirmPassword: '',
            role: '4',
            approving_manager_id: '',
            gender: '',
            work_mode: 'Office',
            hybrid_office_days: []
        });
    };

    const handleEditUserClick = (editUser) => {
        console.log('Edit user data:', editUser); // Debug log to check userid field
        setShowAddModal(true);
        setShowAuthInfo(false); // Go directly to form when editing
        setEditingUserId(editUser.staffid || editUser.id);
        setEditingUserFromPhp(!!editUser.userid); // True if userid exists (from PHP app)
        setFormError(null);
        console.log('Setting role in form to:', editUser.role, 'Type:', typeof editUser.role);

        let days = editUser.hybrid_office_days;
        if (typeof days === 'string') {
            try { days = JSON.parse(days); } catch { days = []; }
        }
        if (!Array.isArray(days)) days = [];

        setFormData({
            firstname: editUser.firstname,
            lastname: editUser.lastname,
            email: editUser.email,
            secondary_email: editUser.secondary_email || '',
            password: '',
            confirmPassword: '',
            role: editUser.role ? String(editUser.role) : '4', // Default to Employee (4) if role is missing/null
            approving_manager_id: editUser.approving_manager_id || '',
            gender: editUser.gender || '',
            work_mode: editUser.work_mode === 'Regular' ? 'Office' : (editUser.work_mode || 'Office'),
            hybrid_office_days: days,
            employment_type: editUser.employment_type || 'Full-time'
        });
    };

    const toggleHybridDay = (day) => {
        setFormData(prev => {
            const currentDays = prev.hybrid_office_days || [];
            const exists = currentDays.includes(day);
            const newDays = exists ? currentDays.filter(d => d !== day) : [...currentDays, day];
            return { ...prev, hybrid_office_days: newDays };
        });
    };

    const selectMonToFri = () => {
        setFormData(prev => ({
            ...prev,
            hybrid_office_days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
        }));
    };

    const selectAllDays = () => {
        setFormData(prev => ({
            ...prev,
            hybrid_office_days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
        }));
    };

    const clearDays = () => {
        setFormData(prev => ({
            ...prev,
            hybrid_office_days: []
        }));
    };

    const DAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const DAY_SHORT_MAP = {
        'monday': 'M',
        'tuesday': 'Tu',
        'wednesday': 'W',
        'thursday': 'Th',
        'friday': 'F',
        'saturday': 'Sa',
        'sunday': 'Su',
        'mon': 'M',
        'tue': 'Tu',
        'wed': 'W',
        'thu': 'Th',
        'fri': 'F',
        'sat': 'Sa',
        'sun': 'Su',
        'm': 'M',
        'tu': 'Tu',
        'w': 'W',
        'th': 'Th',
        'f': 'F',
        'sa': 'Sa',
        'su': 'Su'
    };

    const formatHybridDays = (days) => {
        if (!days) return '';
        let arr = days;
        if (typeof arr === 'string') {
            try { arr = JSON.parse(arr); } catch { arr = []; }
        }
        if (!Array.isArray(arr) || arr.length === 0) return '';
        const sorted = [...arr].sort((a, b) => {
            const idxA = DAY_ORDER.findIndex(d => d.toLowerCase() === String(a).toLowerCase());
            const idxB = DAY_ORDER.findIndex(d => d.toLowerCase() === String(b).toLowerCase());
            return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
        });
        return sorted.map(d => DAY_SHORT_MAP[String(d).toLowerCase()] || d).join(', ');
    };

    const renderWorkModeBadge = (u) => {
        const mode = (u.work_mode === 'Regular' ? 'Office' : u.work_mode) || 'Office';
        let days = u.hybrid_office_days;
        if (typeof days === 'string') {
            try { days = JSON.parse(days); } catch { days = []; }
        }
        if (!Array.isArray(days)) days = [];

        if (mode === 'Work from home') {
            return (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200" title="Work from home">
                    <LuHouse className="w-3.5 h-3.5" />
                    WFH
                </span>
            );
        }
        if (mode === 'Hybrid') {
            const shortDays = formatHybridDays(days);
            return (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200" title={days.length > 0 ? `Office days: ${days.join(', ')}` : ''}>
                    <LuBriefcase className="w-3.5 h-3.5" />
                    <span>Hybrid{shortDays ? ` (${shortDays})` : ''}</span>
                </span>
            );
        }
        return (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                <LuBuilding2 className="w-3.5 h-3.5" />
                Office
            </span>
        );
    };

    const renderEmploymentTypeBadge = (u) => {
        const type = u?.employment_type || 'Full-time';
        const isPartTime = type === 'Part-time';
        return (
            <span
                className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                    isPartTime
                        ? 'bg-amber-100 text-amber-800 border border-amber-200'
                        : 'bg-purple-100 text-purple-800 border border-purple-200'
                }`}
                title={isPartTime ? 'Part-Time Employee' : 'Full-Time Employee'}
            >
                {isPartTime ? 'Part' : 'Full'}
            </span>
        );
    };

    const handleExpandChart = (user) => {
        console.log('Expanding chart for user:', user);
        setFullScreenChart({
            chart: generateOrgChart(user),
            user: user,
            uniqueId: `fullscreen-${user.staffid}`
        });
    };

    const handleCloseFullScreen = () => {
        setFullScreenChart(null);
        setChartZoom(1); // Reset zoom when closing
        setPanX(0); // Reset pan
        setPanY(0);
        setIsDragging(false);
    };

    const handleZoomIn = () => {
        setChartZoom(prev => Math.min(prev + 0.2, 10));
    };

    const handleZoomOut = () => {
        setChartZoom(prev => Math.max(prev - 0.2, 0.5));
    };

    const handleResetZoom = () => {
        setChartZoom(1);
        setPanX(0); // Reset pan
        setPanY(0);
    };

    const handleChartMouseDown = (e) => {
        if (chartZoom > 1.2) { // Enable dragging only when zoomed in
            setIsDragging(true);
            setDragStart({ x: e.clientX - panX, y: e.clientY - panY });
        }
    };

    const handleChartMouseMove = (e) => {
        if (isDragging && chartZoom > 1.2) {
            const newPanX = e.clientX - dragStart.x;
            const newPanY = e.clientY - dragStart.y;
            setPanX(newPanX);
            setPanY(newPanY);
        }
    };

    const handleChartMouseUp = () => {
        setIsDragging(false);
    };

    const handleFormChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({
            ...prev,
            [name]: value
        }));
    };

    const handleSubmitUser = async (e) => {
        e.preventDefault();
        setFormError(null);

        // Validation
        if (!formData.firstname.trim()) {
            setFormError('First name is required.');
            return;
        }
        if (!formData.lastname.trim()) {
            setFormError('Last name is required.');
            return;
        }
        if (!formData.email.trim()) {
            setFormError('Email is required.');
            return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
            setFormError('Please enter a valid email address.');
            return;
        }

        // For new users, password is required; for edits, password is optional
        if (!editingUserId) {
            if (!formData.password) {
                setFormError('Password is required.');
                return;
            }
            if (formData.password.length < 6) {
                setFormError('Password must be at least 6 characters long.');
                return;
            }
            if (formData.password !== formData.confirmPassword) {
                setFormError('Passwords do not match.');
                return;
            }
        } else if (formData.password) {
            // If editing and password is provided, validate it
            if (formData.password.length < 6) {
                setFormError('Password must be at least 6 characters long.');
                return;
            }
            if (formData.password !== formData.confirmPassword) {
                setFormError('Passwords do not match.');
                return;
            }
        }

        if (!formData.approving_manager_id) {
            setFormError('Reporting Manager is required.');
            return;
        }
        if (!formData.gender) {
            setFormError('Gender is required.');
            return;
        }

        if (formData.work_mode === 'Hybrid' && (!formData.hybrid_office_days || formData.hybrid_office_days.length === 0)) {
            setFormError('Please select at least one day in week (Monday to Saturday) for Hybrid in-office work.');
            return;
        }

        setSubmitting(true);
        try {
            const token = localStorage.getItem('token');
            const roleNum = parseInt(formData.role);
            console.log('Form role value:', formData.role, 'Parsed:', roleNum);
            const payload = {
                firstname: formData.firstname.trim(),
                lastname: formData.lastname.trim(),
                email: formData.email.trim(),
                secondary_email: formData.secondary_email?.trim() || null,
                role: roleNum, // Must be an integer
                gender: formData.gender,
                work_mode: formData.work_mode || 'Office',
                hybrid_office_days: formData.work_mode === 'Hybrid' ? (formData.hybrid_office_days || []) : null,
                employment_type: formData.employment_type || 'Full-time'
            };

            // Only include password if provided
            if (formData.password) {
                payload.password = formData.password;
            }

            // Reporting manager is mandatory - always include
            payload.approving_manager_id = parseInt(formData.approving_manager_id);

            let response;
            if (editingUserId) {
                // Update user - password not included in edit mode
                console.log('Sending update request with payload:', payload);
                console.log('Updating user with ID:', editingUserId);
                response = await axios.put(
                    `${API_BASE_URL}/api/admin/users/${editingUserId}`,
                    payload,
                    { headers: { 'x-access-token': token } }
                );

                // Update the user in the list
                console.log('Update response user:', response.data.user);
                console.log('Editing user ID:', editingUserId);
                const responseRole = parseInt(response.data.user.role);
                console.log('Response role:', response.data.user.role, 'Parsed:', responseRole);

                setUsers(users.map(u => {
                    // Compare by staffid since that's the primary key
                    if (String(u.staffid) === String(editingUserId)) {
                        // Merge response data with existing user to preserve all fields
                        const updatedUser = {
                            ...u,
                            ...response.data.user,
                            role: responseRole // Ensure role is an integer
                        };
                        console.log('Found matching user. Updated user object:', updatedUser);
                        return updatedUser;
                    }
                    return u;
                }));

                // Refetch users from current page to ensure complete data
                console.log('Refetching users from page:', currentPage);
                await fetchUsers(currentPage);

                handleCloseModal();
                toast.success(`User ${payload.firstname} ${payload.lastname} updated successfully`);
            } else {
                // Create new user - password required
                payload.password = formData.password;
                response = await axios.post(`${API_BASE_URL}/api/admin/users`, payload, {
                    headers: { 'x-access-token': token }
                });

                // Add new user to the list
                setUsers(prev => [...prev, response.data.user]);
                handleCloseModal();
                toast.success(`User ${payload.firstname} ${payload.lastname} created successfully`);
            }
        } catch (err) {
            console.error('Error:', err);
            const errorMsg = err.response?.data?.message || err.message || 'Failed to save user';
            setFormError(errorMsg);
            toast.error(errorMsg);
        } finally {
            setSubmitting(false);
        }
    };

    const handleToggleStatus = (user) => {
        const action = user.active ? 'deactivate' : 'activate';
        setConfirmationModal({
            show: true,
            title: `${user.active ? 'Deactivate' : 'Activate'} User`,
            message: `Are you sure you want to ${action} ${user.firstname} ${user.lastname}?`,
            confirmText: user.active ? 'Deactivate' : 'Activate',
            confirmButtonColor: user.active ? 'bg-red-600 hover:bg-red-700' : 'bg-green-600 hover:bg-green-700',
            action: 'toggle_status',
            data: user
        });
    };

    const confirmAction = async () => {
        if (!confirmationModal.data) return;

        const user = confirmationModal.data;
        if (confirmationModal.action === 'toggle_status') {
            try {
                const token = localStorage.getItem('token');
                const payload = {
                    firstname: user.firstname,
                    lastname: user.lastname,
                    email: user.email,
                    secondary_email: user.secondary_email || null,
                    role: user.role,
                    gender: user.gender,
                    approving_manager_id: user.approving_manager_id,
                    active: user.active ? 0 : 1
                };

                await axios.put(
                    `${API_BASE_URL}/api/admin/users/${user.staffid || user.id}`,
                    payload,
                    { headers: { 'x-access-token': token } }
                );

                setUsers(users.map(u => {
                    if (u.staffid === (user.staffid || user.id)) {
                        return { ...u, active: payload.active };
                    }
                    return u;
                }));
                closeConfirmationModal();
                const status = payload.active ? 'activated' : 'deactivated';
                toast.success(`User ${user.firstname} ${user.lastname} ${status} successfully`, {
                    style: {
                        background: payload.active ? '#059669' : '#4b5563', // Green for active, Gray for deactive
                        color: '#fff'
                    }
                });
            } catch (error) {
                console.error('Error updating status:', error);
                const errorMsg = error.response?.data?.message || error.message;
                toast.error(`Failed to update status: ${errorMsg}`);
            }
        }
    };

    const closeConfirmationModal = () => {
        setConfirmationModal({ ...confirmationModal, show: false });
    };

    const handleResetPasswordClick = (user) => {
        setResetPasswordData({
            userId: user.staffid || user.id,
            userName: `${user.firstname} ${user.lastname}`,
            newPassword: '',
            confirmPassword: '',
            firstname: user.firstname
        });
        setResetPasswordError(null);
        setShowPasswordResetModal(true);
    };

    const generateAndSetPassword = () => {
        const cleanName = (resetPasswordData.firstname || '').replace(/[^a-zA-Z]/g, '') || 'User';
        const firstLetter = cleanName.charAt(0);
        const lastLetter = cleanName.length > 1 ? cleanName.charAt(cleanName.length - 1) : cleanName.charAt(0);
        const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
        const now = getCurrentInAppTimezone().full;
        const currentMonthStr = months[now.getMonth()];
        const todayDay = now.getDate();
        const dayClamped = todayDay > 30 ? 30 : todayDay;
        const dayStr = String(dayClamped).padStart(2, '0');
        const alphabets = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
        const randomAlphabet = alphabets.charAt(Math.floor(Math.random() * alphabets.length));

        const generatedPassword = `${firstLetter}${lastLetter}${currentMonthStr}${dayStr}${randomAlphabet}`;

        setResetPasswordData(prev => ({
            ...prev,
            newPassword: generatedPassword,
            confirmPassword: generatedPassword
        }));
    };

    const handleResetPasswordSubmit = async (e) => {
        e.preventDefault();
        setResetPasswordError(null);

        // Validation
        if (!resetPasswordData.newPassword) {
            setResetPasswordError('Password is required.');
            return;
        }
        if (resetPasswordData.newPassword.length < 6) {
            setResetPasswordError('Password must be at least 6 characters long.');
            return;
        }
        if (resetPasswordData.newPassword !== resetPasswordData.confirmPassword) {
            setResetPasswordError('Passwords do not match.');
            return;
        }

        try {
            setResettingPassword(true);
            const token = localStorage.getItem('token');
            await axios.post(
                `${API_BASE_URL}/api/admin/users/${resetPasswordData.userId}/reset-password`,
                { newPassword: resetPasswordData.newPassword },
                { headers: { 'x-access-token': token } }
            );

            // Show success notification
            toast.success(`Password for ${resetPasswordData.userName} reset successfully`, {
                style: {
                    background: '#7c3aed', // Purple for password reset
                    color: '#fff'
                }
            });
            setSuccessMessage(`Password reset successfully for ${resetPasswordData.userName}`);
            setShowSuccessNotification(true);
            setShowPasswordResetModal(false);
            setResetPasswordData({ userId: null, userName: '', newPassword: '', confirmPassword: '' });
        } catch (error) {
            console.error('Error resetting password:', error);
            const errorMsg = error.response?.data?.message || error.message || 'Failed to reset password';
            setResetPasswordError(errorMsg);
            toast.error(errorMsg);
        } finally {
            setResettingPassword(false);
        }
    };

    // Server-side filtering is active, so we just use the users array directly
    const filteredUsers = users.slice().sort((a, b) => {
        let aValue, bValue;

        switch (sortField) {
            case 'staffid':
                aValue = parseInt(a.staffid);
                bValue = parseInt(b.staffid);
                break;
            case 'name':
                aValue = `${a.firstname} ${a.lastname}`.toLowerCase();
                bValue = `${b.firstname} ${b.lastname}`.toLowerCase();
                break;
            case 'email':
                aValue = a.email.toLowerCase();
                bValue = b.email.toLowerCase();
                break;
            case 'role':
                aValue = a.role;
                bValue = b.role;
                break;
            case 'work_mode':
                aValue = (a.work_mode === 'Regular' ? 'Office' : a.work_mode || 'Office').toLowerCase();
                bValue = (b.work_mode === 'Regular' ? 'Office' : b.work_mode || 'Office').toLowerCase();
                break;
            case 'employment_type':
                aValue = (a.employment_type || 'Full-time').toLowerCase();
                bValue = (b.employment_type || 'Full-time').toLowerCase();
                break;
            case 'status':
                aValue = a.active ? 1 : 0;
                bValue = b.active ? 1 : 0;
                break;
            case 'reporting': {
                const resolveName = (managerId) => {
                    if (!managerId) return '-';
                    const mgr = managersAndAdmins.find(m => (m.staffid || m.id) === managerId) ||
                        users.find(m => (m.staffid || m.id) === managerId) ||
                        allUsersRef.find(m => (m.staffid || m.id) === managerId) ||
                        ((user.staffid || user.id) === managerId ? user : null);
                    return mgr ? `${mgr.firstname} ${mgr.lastname}` : 'Unknown';
                };
                aValue = resolveName(a.approving_manager_id).toLowerCase();
                bValue = resolveName(b.approving_manager_id).toLowerCase();
                break;
            }
            default:
                return 0;
        }

        if (aValue < bValue) return sortDirection === 'asc' ? -1 : 1;
        if (aValue > bValue) return sortDirection === 'asc' ? 1 : -1;
        return 0;
    });

    const handleSort = (field) => {
        if (sortField === field) {
            setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
        } else {
            setSortField(field);
            setSortDirection('asc');
        }
    };

    const handleLetterFilter = (letter) => {
        setLetterFilter(letter === letterFilter ? '' : letter); // Toggle: click same letter to clear filter
    };

    // Use role utilities for dynamic role colors and names
    const getRoleColor = (roleId) => {
        return getRoleColorUtil(roleId);
    };

    const getRoleName = (roleId) => {
        return getRoleDisplayName(roleId);
    };

    const getManagerName = (managerId) => {
        if (!managerId) return '-';
        const mgr = managersAndAdmins.find(m => (m.staffid || m.id) === managerId) ||
            users.find(m => (m.staffid || m.id) === managerId) ||
            allUsersRef.find(m => (m.staffid || m.id) === managerId) ||
            ((user.staffid || user.id) === managerId ? user : null);
        return mgr ? `${mgr.firstname} ${mgr.lastname}` : 'Unknown';
    };

    const generateOrgChart = (currentUser) => {
        let definition = 'graph TD\n';

        // Define styles with role-specific colors
        definition += 'classDef current fill:#dbeafe,stroke:#2563eb,stroke-width:3px,color:#1e40af;\n';
        definition += 'classDef admin fill:#fee2e2,stroke:#dc2626,stroke-width:2px,color:#991b1b;\n';
        definition += 'classDef manager fill:#fef3c7,stroke:#f59e0b,stroke-width:2px,color:#92400e;\n';
        definition += 'classDef leader fill:#d1fae5,stroke:#10b981,stroke-width:2px,color:#065f46;\n';
        definition += 'classDef employee fill:#e0e7ff,stroke:#6366f1,stroke-width:1px,color:#3730a3;\n';
        definition += 'classDef other fill:#f3f4f6,stroke:#9ca3af,stroke-width:1px,color:#374151;\n';

        const safeId = (id) => `U${id}`;
        const buildLabel = (u) => {
            const role = getRoleName(u.role);
            return `${u.firstname} ${u.lastname}<br/>(${role})`;
        };

        const getRoleStyle = (u, isCurrent = false) => {
            if (isCurrent) return 'current';
            switch (u.role) {
                case 1: return 'admin';
                case 2: return 'manager';
                case 3: return 'leader';
                case 4: return 'employee';
                default: return 'other';
            }
        };

        const addedNodes = new Set();
        const addNode = (u, isCurrent = false) => {
            const id = u.staffid || u.id;
            if (addedNodes.has(id)) return;
            const styleClass = getRoleStyle(u, isCurrent);
            definition += `${safeId(id)}["${buildLabel(u)}"]:::${styleClass}\n`;
            addedNodes.add(id);
        };

        const addEdge = (parent, child) => {
            const pid = parent.staffid || parent.id;
            const cid = child.staffid || child.id;
            // Only add edge if both nodes are in our relevant set
            if (addedNodes.has(pid) && addedNodes.has(cid)) {
                definition += `${safeId(pid)} --> ${safeId(cid)}\n`;
            }
        };

        // 1. Traverse Up (Ancestors)
        let curr = currentUser;
        const ancestors = [];
        const visited = new Set(); // Avoid loops in bad data

        // Helper to find user in any available list
        const findUser = (id) => {
            return allUsersRef.find(u => (u.staffid || u.id) === id) ||
                users.find(u => (u.staffid || u.id) === id) ||
                managersAndAdmins.find(u => (u.staffid || u.id) === id) ||
                ((user.staffid || user.id) === id ? user : null);
        };

        while (curr.approving_manager_id) {
            const mgr = findUser(curr.approving_manager_id);
            if (mgr && !visited.has(mgr.staffid || mgr.id)) {
                ancestors.unshift(mgr); // Add to beginning
                visited.add(mgr.staffid || mgr.id);
                curr = mgr;
            } else {
                break;
            }
        }

        // Add Ancestors to Graph
        ancestors.forEach(a => {
            addNode(a, false);
        });

        // Add Current User (highlighted)
        addNode(currentUser, true);

        // 2. Traverse Down (Descendants) - Recursive
        // Guard against loops in bad data (e.g. a user set as their own approving manager).
        const expanded = new Set();
        const processDescendants = (parent) => {
            const pid = parent.staffid || parent.id;
            if (expanded.has(pid)) return;
            expanded.add(pid);
            const sourceList = allUsersRef.length > 0 ? allUsersRef : users;
            const directReports = sourceList.filter(u => u.approving_manager_id === pid && (u.staffid || u.id) !== pid);

            directReports.forEach(child => {
                addNode(child, false);
                processDescendants(child);
            });
        };

        processDescendants(currentUser);

        // 3. Draw edges for all added nodes (use Set to avoid duplicate edges)
        const addedEdges = new Set();
        const relevantUsers = [...allUsersRef, ...users, ...managersAndAdmins, user].filter(u => u && addedNodes.has(u.staffid || u.id));

        // Deduplicate users by ID before processing edges
        const uniqueUsers = [];
        const seenIds = new Set();
        relevantUsers.forEach(u => {
            const id = u.staffid || u.id;
            if (!seenIds.has(id)) {
                seenIds.add(id);
                uniqueUsers.push(u);
            }
        });

        uniqueUsers.forEach(u => {
            // Skip self-reporting users (e.g. the top of the hierarchy set as their own approver)
            if (u.approving_manager_id && u.approving_manager_id !== (u.staffid || u.id)) {
                const mgr = findUser(u.approving_manager_id);
                if (mgr) {
                    const edgeKey = `${mgr.staffid || mgr.id}-${u.staffid || u.id}`;
                    if (!addedEdges.has(edgeKey)) {
                        addEdge(mgr, u);
                        addedEdges.add(edgeKey);
                    }
                }
            }
        });

        return definition;
    };

    // Show loading while checking permissions
    if (!permissionChecked) {
        return (
            <div className="flex items-center justify-center min-h-screen">
                <ModernLoader />
            </div>
        );
    }

    // Prevent blank page if not allowed
    if (!hasPermission) {
        return (
            <div className="flex items-center justify-center min-h-[60vh]">
                <div className="text-center p-8 bg-white rounded-2xl shadow-sm border border-slate-200 max-w-md mx-auto">
                    <div className="w-14 h-14 bg-red-50 text-red-500 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-red-100">
                        <FiLock className="w-6 h-6" />
                    </div>
                    <h2 className="text-xl font-bold text-gray-900 mb-2">Access Restricted</h2>
                    <p className="text-sm text-gray-500 mb-6">You don't have permission to access employee management.</p>
                    <button
                        onClick={() => navigate('/my-requests')}
                        className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold text-sm shadow-sm transition-all"
                    >
                        Go to My Requests
                    </button>
                </div>
            </div>
        );
    }

    const selectedUserModal = users.find(usr => usr.staffid === expandedUserId) || selectedUserForModal;

    return (
        <div>
            {(canManageOnboarding(user.role) || (hasAllStaffAccess && currentUserIdStr)) && (
                <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                    {hasAllStaffAccess && currentUserIdStr ? (
                        <div className="inline-flex p-1 bg-white rounded-xl border border-gray-200 shadow-sm">
                            <button
                                type="button"
                                onClick={() => setManagerFilter([])}
                                className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all flex items-center gap-2 cursor-pointer ${
                                    !isShowingMySubordinatesOnly
                                        ? 'bg-indigo-600 text-white shadow-sm'
                                        : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                                }`}
                            >
                                All Staff
                            </button>
                            <button
                                type="button"
                                onClick={() => setManagerFilter([currentUserIdStr])}
                                className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all flex items-center gap-2 cursor-pointer ${
                                    isShowingMySubordinatesOnly
                                        ? 'bg-indigo-600 text-white shadow-sm'
                                        : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                                }`}
                                title="Filter to show only your direct subordinates"
                            >
                                <LuUsers className="w-4 h-4" />
                                My Subordinates
                            </button>
                        </div>
                    ) : <div />}

                    {canManageOnboarding(user.role) && (
                        <button
                            onClick={() => navigate('/onboard')}
                            className="px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl transition-colors font-semibold flex items-center gap-2 shadow-sm text-sm">
                            <span className="text-indigo-200 text-lg">+</span> Onboard Employee
                        </button>
                    )}
                </div>
            )}

            {/* Error Message */}
            {error && (
                <div className="mb-6 bg-red-50 border border-red-200 rounded-lg p-4">
                    <p className="text-red-800 font-medium flex items-center gap-1.5"><FiAlertTriangle className="w-4 h-4 shrink-0 text-red-600" /> {error}</p>
                </div>
            )}

            {/* Search and Filter Bar */}
            <div className="mb-6 bg-white rounded-lg shadow-sm border border-gray-100 p-4">
                <div className="flex flex-col md:flex-row md:flex-wrap gap-4">
                    {/* Search Input */}
                    <div className="relative flex-1 min-w-[280px] max-w-md">
                        <svg className="absolute left-3 top-3 w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                        </svg>
                        <input
                            type="text"
                            placeholder="Search users by name or email..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-600"
                        />
                    </div>

                    {/* Status Filter Dropdown */}
                    <div className="relative" ref={statusDropdownRef}>
                        <button
                            onClick={() => setShowStatusDropdown(!showStatusDropdown)}
                            className="px-4 py-2.5 rounded-lg font-medium transition-all bg-white border-2 border-gray-200 text-gray-700 hover:border-blue-400 hover:shadow-md flex items-center gap-2.5"
                        >
                            <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <span className="text-sm">Status</span>
                            {statusFilter.length > 0 && (
                                <span className="px-2 py-0.5 bg-blue-100 text-blue-700 text-xs font-semibold rounded-full">
                                    {statusFilter.length}
                                </span>
                            )}
                            <svg className={`w-4 h-4 ml-1 transition-transform ${showStatusDropdown ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                            </svg>
                        </button>

                        {showStatusDropdown && (
                            <div className="absolute top-full left-0 mt-2 bg-white rounded-xl shadow-xl border border-gray-200 z-10 w-56 overflow-hidden">
                                <div className="p-2">
                                    <div className="px-3 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                                        Filter by Status
                                    </div>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-gray-50 rounded-lg transition-colors ${statusFilter.length === 0 ? 'bg-blue-50' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={statusFilter.length === 0}
                                            onChange={() => setStatusFilter([])}
                                            className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-2 focus:ring-blue-500"
                                        />
                                        <span className="text-sm font-medium text-gray-900">All Statuses</span>
                                    </label>
                                    <div className="my-2 border-t border-gray-100"></div>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-green-50 rounded-lg transition-colors ${statusFilter.includes('active') ? 'bg-green-50' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={statusFilter.includes('active')}
                                            onChange={(e) => {
                                                if (e.target.checked) {
                                                    setStatusFilter([...statusFilter, 'active']);
                                                } else {
                                                    setStatusFilter(statusFilter.filter(s => s !== 'active'));
                                                }
                                            }}
                                            className="w-4 h-4 rounded border-gray-300 text-green-600 focus:ring-2 focus:ring-green-500"
                                        />
                                        <div className="w-3 h-3 rounded-full bg-green-500 shadow-sm"></div>
                                        <span className="text-sm font-medium text-gray-900 flex-1">Active</span>
                                    </label>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-red-50 rounded-lg transition-colors ${statusFilter.includes('inactive') ? 'bg-red-50' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={statusFilter.includes('inactive')}
                                            onChange={(e) => {
                                                if (e.target.checked) {
                                                    setStatusFilter([...statusFilter, 'inactive']);
                                                } else {
                                                    setStatusFilter(statusFilter.filter(s => s !== 'inactive'));
                                                }
                                            }}
                                            className="w-4 h-4 rounded border-gray-300 text-red-600 focus:ring-2 focus:ring-red-500"
                                        />
                                        <div className="w-3 h-3 rounded-full bg-red-500 shadow-sm"></div>
                                        <span className="text-sm font-medium text-gray-900 flex-1">Inactive</span>
                                    </label>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-orange-50 rounded-lg transition-colors ${statusFilter.includes('incomplete') ? 'bg-orange-50' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={statusFilter.includes('incomplete')}
                                            onChange={(e) => {
                                                if (e.target.checked) {
                                                    setStatusFilter([...statusFilter, 'incomplete']);
                                                } else {
                                                    setStatusFilter(statusFilter.filter(s => s !== 'incomplete'));
                                                }
                                            }}
                                            className="w-4 h-4 rounded border-gray-300 text-orange-600 focus:ring-2 focus:ring-orange-500"
                                        />
                                        <div className="w-3 h-3 rounded-full bg-orange-500 shadow-sm"></div>
                                        <span className="text-sm font-medium text-gray-900 flex-1">Setup Required</span>
                                    </label>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-amber-50 rounded-lg transition-colors ${statusFilter.includes('unapproved') ? 'bg-amber-50' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={statusFilter.includes('unapproved')}
                                            onChange={(e) => {
                                                if (e.target.checked) {
                                                    setStatusFilter([...statusFilter, 'unapproved']);
                                                } else {
                                                    setStatusFilter(statusFilter.filter(s => s !== 'unapproved'));
                                                }
                                            }}
                                            className="w-4 h-4 rounded border-gray-300 text-amber-600 focus:ring-2 focus:ring-amber-500"
                                        />
                                        <div className="w-3 h-3 rounded-full bg-amber-500 shadow-sm"></div>
                                        <span className="text-sm font-medium text-gray-900 flex-1">Unapproved Profiles</span>
                                    </label>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-indigo-50 rounded-lg transition-colors ${statusFilter.includes('update_required') ? 'bg-indigo-50' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={statusFilter.includes('update_required')}
                                            onChange={(e) => {
                                                if (e.target.checked) {
                                                    setStatusFilter([...statusFilter, 'update_required']);
                                                } else {
                                                    setStatusFilter(statusFilter.filter(s => s !== 'update_required'));
                                                }
                                            }}
                                            className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
                                        />
                                        <div className="w-3 h-3 rounded-full bg-indigo-500 shadow-sm"></div>
                                        <span className="text-sm font-medium text-gray-900 flex-1">Update Required</span>
                                    </label>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Role Filter Dropdown */}
                    <div className="relative" ref={roleDropdownRef}>
                        <button
                            onClick={() => setShowRoleDropdown(!showRoleDropdown)}
                            className="px-4 py-2.5 rounded-lg font-medium transition-all bg-white border-2 border-gray-200 text-gray-700 hover:border-blue-400 hover:shadow-md flex items-center gap-2.5"
                        >
                            <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                            </svg>
                            <span className="text-sm">Role</span>
                            {roleFilter.length > 0 && (
                                <span className="px-2 py-0.5 bg-purple-100 text-purple-700 text-xs font-semibold rounded-full">
                                    {roleFilter.length}
                                </span>
                            )}
                            <svg className={`w-4 h-4 ml-1 transition-transform ${showRoleDropdown ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                            </svg>
                        </button>

                        {showRoleDropdown && (
                            <div className="absolute top-full left-0 mt-2 bg-white rounded-xl shadow-xl border border-gray-200 z-10 w-64 max-h-96 overflow-hidden flex flex-col">
                                <div className="p-2">
                                    <div className="px-3 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                                        Filter by Role
                                    </div>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-gray-50 rounded-lg transition-colors ${roleFilter.length === 0 ? 'bg-blue-50' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={roleFilter.length === 0}
                                            onChange={() => setRoleFilter([])}
                                            className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-2 focus:ring-blue-500"
                                        />
                                        <span className="text-sm font-medium text-gray-900">All Roles</span>
                                    </label>
                                    <div className="my-2 border-t border-gray-100"></div>
                                </div>
                                <div className="overflow-y-auto flex-1 px-2 pb-2">
                                    {availableRoles
                                        .sort((a, b) => a.hierarchy_level - b.hierarchy_level)
                                        .map(role => (
                                            <label key={role.id} className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-purple-50 rounded-lg transition-colors ${roleFilter.includes(String(role.id)) ? 'bg-purple-50 border-l-2 border-purple-500' : ''}`}>
                                                <input
                                                    type="checkbox"
                                                    checked={roleFilter.includes(String(role.id))}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setRoleFilter([...roleFilter, String(role.id)]);
                                                        } else {
                                                            setRoleFilter(roleFilter.filter(r => r !== String(role.id)));
                                                        }
                                                    }}
                                                    className="w-4 h-4 rounded border-gray-300 text-purple-600 focus:ring-2 focus:ring-purple-500"
                                                />
                                                <div className="flex-1">
                                                    <div className="text-sm font-medium text-gray-900">{role.display_name}</div>
                                                    <div className="text-xs text-gray-500">Level {role.hierarchy_level}</div>
                                                </div>
                                            </label>
                                        ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Manager Filter Dropdown */}
                    <div className="relative" ref={managerDropdownRef}>
                        <button
                            onClick={() => setShowManagerDropdown(!showManagerDropdown)}
                            className="px-4 py-2.5 rounded-lg font-medium transition-all bg-white border-2 border-gray-200 text-gray-700 hover:border-blue-400 hover:shadow-md flex items-center gap-2.5"
                        >
                            <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
                            </svg>
                            <span className="text-sm">Manager</span>
                            {managerFilter.length > 0 && (
                                <span className="px-2 py-0.5 bg-blue-100 text-blue-700 text-xs font-semibold rounded-full">
                                    {managerFilter.length}
                                </span>
                            )}
                            <svg className={`w-4 h-4 ml-1 transition-transform ${showManagerDropdown ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                            </svg>
                        </button>

                        {showManagerDropdown && (
                            <div className="absolute top-full right-0 mt-2 bg-white rounded-xl shadow-xl border border-gray-200 z-10 w-64 max-h-96 overflow-hidden flex flex-col">
                                <div className="p-2">
                                    <div className="px-3 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                                        Filter by Manager
                                    </div>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-gray-50 rounded-lg transition-colors ${managerFilter.length === 0 ? 'bg-blue-50' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={managerFilter.length === 0}
                                            onChange={() => setManagerFilter([])}
                                            className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-2 focus:ring-blue-500"
                                        />
                                        <span className="text-sm font-medium text-gray-900">All Managers</span>
                                    </label>
                                    <div className="my-2 border-t border-gray-100"></div>
                                </div>
                                <div className="overflow-y-auto flex-1 px-2 pb-2">
                                    {managersAndAdmins.filter(manager => manager.has_reportees).map(manager => (
                                        <label
                                            key={manager.staffid || manager.id}
                                            className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-blue-50 rounded-lg transition-colors ${managerFilter.includes(String(manager.staffid || manager.id)) ? 'bg-blue-50 border-l-2 border-blue-500' : ''}`}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={managerFilter.includes(String(manager.staffid || manager.id))}
                                                onChange={(e) => {
                                                    const idStr = String(manager.staffid || manager.id);
                                                    if (e.target.checked) {
                                                        setManagerFilter([...managerFilter, idStr]);
                                                    } else {
                                                        setManagerFilter(managerFilter.filter(m => m !== idStr));
                                                    }
                                                }}
                                                className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-2 focus:ring-blue-500"
                                            />
                                            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-400 to-blue-600 flex items-center justify-center text-white font-bold text-xs flex-shrink-0">
                                                {manager.firstname.charAt(0)}{manager.lastname.charAt(0)}
                                            </div>
                                            <div className="flex-1 truncate">
                                                <div className="text-sm font-medium text-gray-900 truncate">{manager.firstname} {manager.lastname}</div>
                                            </div>
                                        </label>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Work Mode Filter Dropdown */}
                    <div className="relative" ref={workModeDropdownRef}>
                        <button
                            onClick={() => setShowWorkModeDropdown(!showWorkModeDropdown)}
                            className="px-4 py-2.5 rounded-lg font-medium transition-all bg-white border-2 border-gray-200 text-gray-700 hover:border-blue-400 hover:shadow-md flex items-center gap-2.5"
                        >
                            <LuBriefcase className="w-4 h-4 text-gray-500" />
                            <span className="text-sm">Work Mode</span>
                            {workModeFilter.length > 0 && (
                                <span className="px-2 py-0.5 bg-indigo-100 text-indigo-700 text-xs font-semibold rounded-full">
                                    {workModeFilter.length}
                                </span>
                            )}
                            <svg className={`w-4 h-4 ml-1 transition-transform ${showWorkModeDropdown ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                            </svg>
                        </button>

                        {showWorkModeDropdown && (
                            <div className="absolute top-full right-0 mt-2 bg-white rounded-xl shadow-xl border border-gray-200 z-10 w-64 overflow-hidden flex flex-col">
                                <div className="p-2">
                                    <div className="px-3 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                                        Filter by Work Mode
                                    </div>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-gray-50 rounded-lg transition-colors ${workModeFilter.length === 0 ? 'bg-blue-50' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={workModeFilter.length === 0}
                                            onChange={() => setWorkModeFilter([])}
                                            className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-2 focus:ring-blue-500"
                                        />
                                        <span className="text-sm font-medium text-gray-900">All Work Modes</span>
                                    </label>
                                    <div className="my-2 border-t border-gray-100"></div>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-slate-50 rounded-lg transition-colors ${workModeFilter.includes('Office') ? 'bg-slate-50 border-l-2 border-slate-500' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={workModeFilter.includes('Office')}
                                            onChange={(e) => {
                                                if (e.target.checked) {
                                                    setWorkModeFilter([...workModeFilter, 'Office']);
                                                } else {
                                                    setWorkModeFilter(workModeFilter.filter(m => m !== 'Office'));
                                                }
                                            }}
                                            className="w-4 h-4 rounded border-gray-300 text-slate-600 focus:ring-2 focus:ring-slate-500"
                                        />
                                        <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-700">
                                            <LuBuilding2 className="w-4 h-4" />
                                        </div>
                                        <div className="flex-1">
                                            <div className="text-sm font-medium text-gray-900">Office</div>
                                            <div className="text-xs text-gray-500">In Office</div>
                                        </div>
                                    </label>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-emerald-50 rounded-lg transition-colors ${workModeFilter.includes('Work from home') ? 'bg-emerald-50 border-l-2 border-emerald-500' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={workModeFilter.includes('Work from home')}
                                            onChange={(e) => {
                                                if (e.target.checked) {
                                                    setWorkModeFilter([...workModeFilter, 'Work from home']);
                                                } else {
                                                    setWorkModeFilter(workModeFilter.filter(m => m !== 'Work from home'));
                                                }
                                            }}
                                            className="w-4 h-4 rounded border-gray-300 text-emerald-600 focus:ring-2 focus:ring-emerald-500"
                                        />
                                        <div className="w-8 h-8 rounded-lg bg-emerald-100 flex items-center justify-center text-emerald-700">
                                            <LuHouse className="w-4 h-4" />
                                        </div>
                                        <div className="flex-1">
                                            <div className="text-sm font-medium text-gray-900">Work from home</div>
                                            <div className="text-xs text-gray-500">Remote / WFH</div>
                                        </div>
                                    </label>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-indigo-50 rounded-lg transition-colors ${workModeFilter.includes('Hybrid') ? 'bg-indigo-50 border-l-2 border-indigo-500' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={workModeFilter.includes('Hybrid')}
                                            onChange={(e) => {
                                                if (e.target.checked) {
                                                    setWorkModeFilter([...workModeFilter, 'Hybrid']);
                                                } else {
                                                    setWorkModeFilter(workModeFilter.filter(m => m !== 'Hybrid'));
                                                }
                                            }}
                                            className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
                                        />
                                        <div className="w-8 h-8 rounded-lg bg-indigo-100 flex items-center justify-center text-indigo-700">
                                            <LuBriefcase className="w-4 h-4" />
                                        </div>
                                        <div className="flex-1">
                                            <div className="text-sm font-medium text-gray-900">Hybrid</div>
                                            <div className="text-xs text-gray-500">Office & Remote</div>
                                        </div>
                                    </label>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Employment Type Filter Dropdown */}
                    <div className="relative" ref={employmentTypeDropdownRef}>
                        <button
                            onClick={() => setShowEmploymentTypeDropdown(!showEmploymentTypeDropdown)}
                            className="px-4 py-2.5 rounded-lg font-medium transition-all bg-white border-2 border-gray-200 text-gray-700 hover:border-purple-400 hover:shadow-md flex items-center gap-2.5"
                        >
                            <LuClock className="w-4 h-4 text-gray-500" />
                            <span className="text-sm">Type</span>
                            {employmentTypeFilter.length > 0 && (
                                <span className="px-2 py-0.5 bg-purple-100 text-purple-700 text-xs font-semibold rounded-full">
                                    {employmentTypeFilter.length}
                                </span>
                            )}
                            <svg className={`w-4 h-4 ml-1 transition-transform ${showEmploymentTypeDropdown ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                            </svg>
                        </button>

                        {showEmploymentTypeDropdown && (
                            <div className="absolute top-full right-0 mt-2 bg-white rounded-xl shadow-xl border border-gray-200 z-10 w-64 overflow-hidden flex flex-col">
                                <div className="p-2">
                                    <div className="px-3 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                                        Filter by Employment Type
                                    </div>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-gray-50 rounded-lg transition-colors ${employmentTypeFilter.length === 0 ? 'bg-blue-50' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={employmentTypeFilter.length === 0}
                                            onChange={() => setEmploymentTypeFilter([])}
                                            className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-2 focus:ring-blue-500"
                                        />
                                        <span className="text-sm font-medium text-gray-900">All Types</span>
                                    </label>
                                    <div className="my-2 border-t border-gray-100"></div>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-purple-50 rounded-lg transition-colors ${employmentTypeFilter.includes('Full-time') ? 'bg-purple-50 border-l-2 border-purple-500' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={employmentTypeFilter.includes('Full-time')}
                                            onChange={(e) => {
                                                if (e.target.checked) {
                                                    setEmploymentTypeFilter([...employmentTypeFilter, 'Full-time']);
                                                } else {
                                                    setEmploymentTypeFilter(employmentTypeFilter.filter(t => t !== 'Full-time'));
                                                }
                                            }}
                                            className="w-4 h-4 rounded border-gray-300 text-purple-600 focus:ring-2 focus:ring-purple-500"
                                        />
                                        <div className="w-8 h-8 rounded-lg bg-purple-100 flex items-center justify-center text-purple-700">
                                            <LuClock className="w-4 h-4" />
                                        </div>
                                        <div className="flex-1">
                                            <div className="text-sm font-medium text-gray-900">Full Time</div>
                                            <div className="text-xs text-gray-500">Standard Schedule</div>
                                        </div>
                                    </label>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-amber-50 rounded-lg transition-colors ${employmentTypeFilter.includes('Part-time') ? 'bg-amber-50 border-l-2 border-amber-500' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={employmentTypeFilter.includes('Part-time')}
                                            onChange={(e) => {
                                                if (e.target.checked) {
                                                    setEmploymentTypeFilter([...employmentTypeFilter, 'Part-time']);
                                                } else {
                                                    setEmploymentTypeFilter(employmentTypeFilter.filter(t => t !== 'Part-time'));
                                                }
                                            }}
                                            className="w-4 h-4 rounded border-gray-300 text-amber-600 focus:ring-2 focus:ring-amber-500"
                                        />
                                        <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center text-amber-700">
                                            <LuClock className="w-4 h-4" />
                                        </div>
                                        <div className="flex-1">
                                            <div className="text-sm font-medium text-gray-900">Part Time</div>
                                            <div className="text-xs text-gray-500">Flexible / Reduced</div>
                                        </div>
                                    </label>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Gender Filter Dropdown */}
                    <div className="relative" ref={genderDropdownRef}>
                        <button
                            onClick={() => setShowGenderDropdown(!showGenderDropdown)}
                            className="px-4 py-2.5 rounded-lg font-medium transition-all bg-white border-2 border-gray-200 text-gray-700 hover:border-pink-400 hover:shadow-md flex items-center gap-2.5"
                        >
                            <LuUser className="w-4 h-4 text-gray-500" />
                            <span className="text-sm">Gender</span>
                            {genderFilter.length > 0 && (
                                <span className="px-2 py-0.5 bg-pink-100 text-pink-700 text-xs font-semibold rounded-full">
                                    {genderFilter.length}
                                </span>
                            )}
                            <svg className={`w-4 h-4 ml-1 transition-transform ${showGenderDropdown ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                            </svg>
                        </button>

                        {showGenderDropdown && (
                            <div className="absolute top-full right-0 mt-2 bg-white rounded-xl shadow-xl border border-gray-200 z-10 w-64 overflow-hidden flex flex-col">
                                <div className="p-2">
                                    <div className="px-3 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                                        Filter by Gender
                                    </div>
                                    <label className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-gray-50 rounded-lg transition-colors ${genderFilter.length === 0 ? 'bg-blue-50' : ''}`}>
                                        <input
                                            type="checkbox"
                                            checked={genderFilter.length === 0}
                                            onChange={() => setGenderFilter([])}
                                            className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-2 focus:ring-blue-500"
                                        />
                                        <span className="text-sm font-medium text-gray-900">All Genders</span>
                                    </label>
                                    <div className="my-2 border-t border-gray-100"></div>
                                    {[
                                        { id: 'Male', label: 'Male', desc: 'Male employees' },
                                        { id: 'Female', label: 'Female', desc: 'Female employees' },
                                        { id: 'Transgender', label: 'Transgender', desc: 'Transgender employees' },
                                        { id: 'Unspecified', label: 'Not Specified', desc: 'Profile missing gender' }
                                    ].map((g) => (
                                        <label key={g.id} className={`flex items-center gap-3 cursor-pointer px-3 py-2.5 hover:bg-pink-50 rounded-lg transition-colors ${genderFilter.includes(g.id) ? 'bg-pink-50 border-l-2 border-pink-500' : ''}`}>
                                            <input
                                                type="checkbox"
                                                checked={genderFilter.includes(g.id)}
                                                onChange={(e) => {
                                                    if (e.target.checked) {
                                                        setGenderFilter([...genderFilter, g.id]);
                                                    } else {
                                                        setGenderFilter(genderFilter.filter(item => item !== g.id));
                                                    }
                                                }}
                                                className="w-4 h-4 rounded border-gray-300 text-pink-600 focus:ring-2 focus:ring-pink-500"
                                            />
                                            <div className="flex-1">
                                                <div className="text-sm font-medium text-gray-900">{g.label}</div>
                                                <div className="text-xs text-gray-500">{g.desc}</div>
                                            </div>
                                        </label>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Alphabet Filter */}
            <div className="mb-6 bg-white rounded-lg shadow-sm border border-gray-100 p-4">
                <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-center gap-2">
                        <span className="text-sm font-medium text-gray-700">Filter by First Letter:</span>
                        <button
                            onClick={() => setLetterFilter('')}
                            className={`px-3 py-1 rounded text-sm font-medium transition-colors ${letterFilter === ''
                                ? 'bg-blue-700 text-white'
                                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                                }`}
                        >
                            All
                        </button>
                    </div>
                    <div className="flex flex-wrap gap-1 justify-center">
                        {'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((letter) => (
                            <button
                                key={letter}
                                onClick={() => handleLetterFilter(letter)}
                                className={`w-8 h-8 rounded text-sm font-medium transition-colors ${letterFilter === letter
                                    ? 'bg-blue-700 text-white'
                                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                                    }`}
                                title={`Show users whose first name starts with ${letter}`}
                            >
                                {letter}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Users Table */}
            <div className="bg-white rounded-lg shadow-sm border border-gray-100 overflow-hidden relative min-h-[450px]">
                {loading && (
                    <ModernLoader size="container" message="Updating user data..." fullScreen={false} />
                )}
                <div className="overflow-x-auto md:overflow-x-visible min-h-[340px] pb-44">
                    <table className="w-full">
                        <thead className="bg-[#1e1b4b] text-white border-b border-[#1e1b4b]">
                            <tr>
                                <th
                                    className="px-6 py-3 text-left text-[10px] font-black text-white uppercase tracking-widest cursor-pointer hover:text-[#0ea5e9] transition-colors"
                                    onClick={() => handleSort('staffid')}
                                >
                                    <div className="flex items-center gap-1">
                                        ID
                                        <TableSortIcon column="staffid" sortConfig={{ key: sortField, direction: sortDirection }} />
                                    </div>
                                </th>
                                <th
                                    className="px-6 py-3 text-left text-[10px] font-black text-white uppercase tracking-widest cursor-pointer hover:text-[#0ea5e9] transition-colors"
                                    onClick={() => handleSort('name')}
                                >
                                    <div className="flex items-center gap-1">
                                        User
                                        <TableSortIcon column="name" sortConfig={{ key: sortField, direction: sortDirection }} />
                                    </div>
                                </th>
                                <th
                                    className="px-6 py-3 text-left text-[10px] font-black text-white uppercase tracking-widest cursor-pointer hover:text-[#0ea5e9] transition-colors"
                                    onClick={() => handleSort('email')}
                                >
                                    <div className="flex items-center gap-1">
                                        Email
                                        <TableSortIcon column="email" sortConfig={{ key: sortField, direction: sortDirection }} />
                                    </div>
                                </th>
                                <th
                                    className="px-6 py-3 text-left text-[10px] font-black text-white uppercase tracking-widest cursor-pointer hover:text-[#0ea5e9] transition-colors"
                                    onClick={() => handleSort('role')}
                                >
                                    <div className="flex items-center gap-1">
                                        Role
                                        <TableSortIcon column="role" sortConfig={{ key: sortField, direction: sortDirection }} />
                                    </div>
                                </th>
                                <th
                                    className="px-6 py-3 text-left text-[10px] font-black text-white uppercase tracking-widest cursor-pointer hover:text-[#0ea5e9] transition-colors"
                                    onClick={() => handleSort('work_mode')}
                                >
                                    <div className="flex items-center gap-1">
                                        Work Mode
                                        <TableSortIcon column="work_mode" sortConfig={{ key: sortField, direction: sortDirection }} />
                                    </div>
                                </th>
                                <th
                                    className="px-6 py-3 text-left text-[10px] font-black text-white uppercase tracking-widest cursor-pointer hover:text-[#0ea5e9] transition-colors"
                                    onClick={() => handleSort('reporting')}
                                >
                                    <div className="flex items-center gap-1">
                                        Reporting to
                                        <TableSortIcon column="reporting" sortConfig={{ key: sortField, direction: sortDirection }} />
                                    </div>
                                </th>
                                <th
                                    className="px-6 py-3 text-left text-[10px] font-black text-white uppercase tracking-widest cursor-pointer hover:text-[#0ea5e9] transition-colors"
                                    onClick={() => handleSort('status')}
                                >
                                    <div className="flex items-center gap-1">
                                        Status
                                        <TableSortIcon column="status" sortConfig={{ key: sortField, direction: sortDirection }} />
                                    </div>
                                </th>
                                {(canManageUsers || canViewUsersOnly) && (
                                    <th className="px-6 py-3 text-left text-[10px] font-black text-white uppercase tracking-widest">Actions</th>
                                )}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                            {filteredUsers.length > 0 ? (
                                filteredUsers.map((u) => (
                                    <tr key={u.staffid} className="hover:bg-gray-50 transition-colors">
                                        <td className="px-6 py-4 text-sm text-gray-600 font-mono">
                                            #{u.staffid}
                                        </td>
                                        <td className="px-6 py-4">
                                            <button
                                                type="button"
                                                onClick={() => handleExpandUser(u.staffid)}
                                                className="group flex items-center gap-3 text-left focus:outline-none cursor-pointer"
                                                title={`View details for ${u.firstname} ${u.lastname}`}
                                            >
                                                {(() => {
                                                    const profileImg = u.profile_info?.image_path || u.documents?.find(d => d.document_type === 'photo')?.file_path;
                                                    return profileImg ? (
                                                        <img
                                                            src={`${API_BASE_URL}/${profileImg.replace(/\\/g, '/')}`}
                                                            alt={`${u.firstname} ${u.lastname}`}
                                                            className="w-10 h-10 rounded-full object-cover border border-gray-100 shadow-sm group-hover:ring-2 group-hover:ring-indigo-500 transition-all shrink-0"
                                                        />
                                                    ) : (
                                                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-400 to-blue-700 flex items-center justify-center text-white font-bold group-hover:ring-2 group-hover:ring-indigo-500 transition-all shrink-0">
                                                            {u.firstname.charAt(0)}{u.lastname.charAt(0)}
                                                        </div>
                                                    );
                                                })()}
                                                <div>
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                        <p className="font-semibold text-gray-900 group-hover:text-indigo-600 group-hover:underline transition-colors">
                                                            {u.firstname} {u.lastname}
                                                        </p>
                                                        {renderEmploymentTypeBadge(u)}
                                                    </div>
                                                    {(() => {
                                                        const hasAllApprovalDetails = Boolean(
                                                            u.email &&
                                                            u.role &&
                                                            u.approving_manager_id &&
                                                            u.profile_info?.date_of_joining &&
                                                            u.work_mode &&
                                                            u.employment_type &&
                                                            (u.assigned_leave_count || 0) > 0
                                                        );
                                                        const hasNoLeavesAssigned = (u.assigned_leave_count || 0) === 0;
                                                        const isPendingHrApproval =
                                                            u.profile_info?.onboarding_status !== 'Pending_Candidate' &&
                                                            ((u.profile_info?.onboarding_status === 'Pending_HR_Approval' && !hasAllApprovalDetails) || hasNoLeavesAssigned);
                                                        return (
                                                            <>
                                                                {isPendingHrApproval && (
                                                                    <span className="inline-block mt-0.5 px-2 py-0.5 bg-amber-50 border border-amber-100 text-amber-700 text-[10px] font-bold rounded-md">
                                                                        Pending HR Approval
                                                                    </span>
                                                                )}
                                                                {/* Update Required: missing gender, reporting manager, email, date of birth, or declaration */}
                                                                {((!u.gender || !u.approving_manager_id || !u.email || !u.profile_info?.date_of_birth || !(u.profile_info?.consent_given || u.profile_info?.signature_path) || u.profile_info?.onboarding_status === 'Pending_Candidate') && !isPendingHrApproval && u.profile_info?.onboarding_status !== 'Pending_HR_Approval') && (
                                                                    <span className="inline-block mt-0.5 px-2 py-0.5 bg-orange-50 border border-orange-200 text-orange-700 text-[10px] font-bold rounded-md">
                                                                        Update Required
                                                                    </span>
                                                                )}
                                                            </>
                                                        );
                                                    })()}
                                                </div>
                                            </button>
                                        </td>
                                            <td className="px-6 py-4 text-sm text-gray-600">{u.email}</td>
                                            <td className="px-6 py-4">
                                                <span className={'px-3 py-1 rounded-full text-xs font-medium ' + getRoleColor(u.role)}>
                                                    {getRoleName(u.role)}
                                                </span>
                                            </td>
                                            <td className="px-6 py-4">
                                                {renderWorkModeBadge(u)}
                                            </td>
                                            <td className="px-6 py-4 text-sm text-gray-700 font-medium">
                                                {getManagerName(u.approving_manager_id)}
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="flex items-center gap-2">
                                                    {canManageSpecificUser(u) && (
                                                        <button
                                                            onClick={() => handleToggleStatus(u)}
                                                            className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 ${u.active ? 'bg-green-600' : 'bg-red-600'
                                                                }`}
                                                            role="switch"
                                                            aria-checked={u.active}
                                                        >
                                                            <span
                                                                aria-hidden="true"
                                                                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${u.active ? 'translate-x-5' : 'translate-x-0'
                                                                    }`}
                                                            />
                                                        </button>
                                                    )}
                                                    <span className={`text-sm font-medium ${u.active ? 'text-green-600' : 'text-red-600'}`}>
                                                        {u.active ? 'Active' : 'InActive'}
                                                    </span>
                                                </div>
                                            </td>
                                            {(canManageUsers || canViewUsersOnly) && (
                                                <td className="px-6 py-4">
                                                    {canManageSpecificUser(u) ? (
                                                        <div className="relative">
                                                            <button
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setOpenActionMenu(openActionMenu === u.staffid ? null : u.staffid);
                                                                }}
                                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 hover:border-gray-400 transition-all duration-150 shadow-sm"
                                                                title="Actions"
                                                            >
                                                                Actions
                                                                <svg className={`w-3.5 h-3.5 transition-transform duration-150 ${openActionMenu === u.staffid ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                                                </svg>
                                                            </button>

                                                            {openActionMenu === u.staffid && (
                                                                <div className="absolute right-0 top-full mt-1.5 w-44 bg-white rounded-xl shadow-xl border border-gray-100 z-50 overflow-hidden animate-dropdown">
                                                                    <div className="py-1">
                                                                        <button
                                                                            onClick={() => { navigate(`/staff-profile/${u.staffid}`); setOpenActionMenu(null); }}
                                                                            className="w-full flex items-center gap-3 px-4 py-2 text-xs text-gray-700 hover:bg-indigo-50 hover:text-indigo-700 transition-colors font-semibold"
                                                                        >
                                                                            <svg className="w-3.5 h-3.5 text-indigo-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                                                            </svg>
                                                                            View Profile
                                                                        </button>

                                                                        <button
                                                                            onClick={() => { handleEditLeaveTypes(u); setOpenActionMenu(null); }}
                                                                            className="w-full flex items-center gap-3 px-4 py-2 text-xs text-gray-700 hover:bg-green-50 hover:text-green-700 transition-colors font-semibold"
                                                                        >
                                                                            <svg className="w-3.5 h-3.5 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                                                                            </svg>
                                                                            Leave Types
                                                                        </button>
                                                                        <div className="my-1 border-t border-gray-100" />
                                                                        <button
                                                                            onClick={() => { handleResetPasswordClick(u); setOpenActionMenu(null); }}
                                                                            className="w-full flex items-center gap-3 px-4 py-2 text-xs text-gray-700 hover:bg-amber-50 hover:text-amber-700 transition-colors font-semibold"
                                                                        >
                                                                            <svg className="w-3.5 h-3.5 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                                                                            </svg>
                                                                            Reset Password
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : canViewUsersOnly ? (
                                                        <button
                                                            onClick={() => navigate(`/staff-profile/${u.staffid}`)}
                                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 hover:border-indigo-300 transition-all duration-150 shadow-sm cursor-pointer"
                                                            title="View Profile"
                                                        >
                                                            <svg className="w-3.5 h-3.5 text-indigo-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                                            </svg>
                                                            View Profile
                                                        </button>
                                                    ) : (
                                                        <span className="text-xs text-gray-400">—</span>
                                                    )}
                                                </td>
                                            )}
                                        </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan={(canManageUsers || canViewUsersOnly) ? 8 : 7} className="px-6 py-8 text-center text-gray-500">
                                        No users found
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Pagination */}
                <div className="bg-gray-50 border-t border-gray-200 px-6 py-4 flex flex-col md:flex-row items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                        <div className="flex items-center gap-2 text-sm text-gray-600">
                            <span>Show</span>
                            <select
                                value={pageSize}
                                onChange={(e) => {
                                    setPageSize(Number(e.target.value));
                                }}
                                className="border border-gray-300 rounded text-sm py-1 px-2 focus:outline-none focus:border-blue-500 bg-white"
                            >
                                <option value="5">5</option>
                                <option value="10">10</option>
                                <option value="25">25</option>
                                <option value="50">50</option>
                                <option value="100">100</option>
                            </select>
                            <span>per page</span>
                        </div>
                        <p className="text-sm text-gray-600 border-l border-gray-300 pl-4">
                            Showing <span className="font-medium">{totalItems > 0 ? (currentPage - 1) * pageSize + 1 : 0}</span> to <span className="font-medium">{Math.min(currentPage * pageSize, totalItems)}</span> of <span className="font-medium">{totalItems}</span> users
                        </p>
                    </div>

                    <div className="flex gap-2 items-center">
                        <button
                            onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                            disabled={currentPage === 1}
                            className={`px-3 py-1 border border-gray-300 rounded text-sm transition-colors ${currentPage === 1 ? 'bg-gray-50 text-gray-400 cursor-not-allowed' : 'hover:bg-gray-100 text-gray-700'}`}
                        >
                            Previous
                        </button>
                        <span className="text-sm text-gray-600 px-2 flex items-center gap-1">
                            Page
                            <span className="font-medium text-gray-900">{currentPage}</span>
                            of
                            <span className="font-medium text-gray-900">{Math.max(totalPages, 1)}</span>
                        </span>
                        <button
                            onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                            disabled={currentPage >= totalPages}
                            className={`px-3 py-1 border border-gray-300 rounded text-sm transition-colors ${currentPage >= totalPages ? 'bg-gray-50 text-gray-400 cursor-not-allowed' : 'hover:bg-gray-100 text-gray-700'}`}
                        >
                            Next
                        </button>
                    </div>
                </div>
            </div>
            {/* User Details Popup Modal */}
            {expandedUserId && selectedUserModal && (() => {
                const u = selectedUserModal;
                return (
                    <div
                        className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 z-50 animate-in fade-in duration-200"
                        onClick={(e) => {
                            if (e.target === e.currentTarget) {
                                handleCloseUserModal();
                            }
                        }}
                    >
                        <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-7xl max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
                            {/* Modal Header */}
                            <div className="bg-white border-b border-slate-200 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 flex-shrink-0">
                                <div className="flex items-center gap-4 min-w-0">
                                    {(() => {
                                        const profileImg = u.profile_info?.image_path || u.documents?.find(d => d.document_type === 'photo')?.file_path;
                                        return profileImg ? (
                                            <img
                                                src={`${API_BASE_URL}/${profileImg.replace(/\\/g, '/')}`}
                                                alt={`${u.firstname} ${u.lastname}`}
                                                className="w-12 h-12 rounded-full object-cover border-2 border-indigo-100 shadow-sm shrink-0"
                                            />
                                        ) : (
                                            <div className="w-12 h-12 rounded-full bg-gradient-to-br from-indigo-500 to-indigo-700 flex items-center justify-center text-white font-bold text-base shadow-sm shrink-0">
                                                {u.firstname?.charAt(0)}{u.lastname?.charAt(0)}
                                            </div>
                                        );
                                    })()}
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <h2 className="text-lg sm:text-xl font-bold text-slate-900 truncate">
                                                {u.firstname} {u.lastname}
                                            </h2>
                                            <span className="px-2 py-0.5 bg-slate-100 text-slate-700 text-xs font-mono font-semibold rounded-md border border-slate-200">
                                                #{u.staffid}
                                            </span>
                                            <span className={'px-2.5 py-0.5 rounded-full text-xs font-medium ' + getRoleColor(u.role)}>
                                                {getRoleName(u.role)}
                                            </span>
                                            {renderEmploymentTypeBadge(u)}
                                            {renderWorkModeBadge(u)}
                                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                                                u.active ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'
                                            }`}>
                                                <span className={`w-1.5 h-1.5 rounded-full ${u.active ? 'bg-emerald-500' : 'bg-red-500'}`}></span>
                                                {u.active ? 'Active' : 'Inactive'}
                                            </span>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs text-slate-500 font-medium">
                                            <span className="flex items-center gap-1.5 truncate">
                                                <LuMail className="w-3.5 h-3.5 text-slate-400" />
                                                {u.email}
                                            </span>
                                            <span className="text-slate-300 hidden sm:inline">•</span>
                                            <span className="flex items-center gap-1.5">
                                                <LuUserCheck className="w-3.5 h-3.5 text-slate-400" />
                                                Reporting to: <strong className="text-slate-700 font-semibold">{getManagerName(u.approving_manager_id)}</strong>
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                                    <button
                                        onClick={() => {
                                            handleCloseUserModal();
                                            navigate(`/staff-profile/${u.staffid}`);
                                        }}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 border border-slate-200 hover:border-indigo-200 rounded-lg transition cursor-pointer"
                                    >
                                        <span>Full Profile</span>
                                        <LuArrowRight className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                        onClick={handleCloseUserModal}
                                        className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                                        title="Close modal (Esc)"
                                    >
                                        <FiX className="w-5 h-5" />
                                    </button>
                                </div>
                            </div>

                            {/* Tabs Navigation */}
                            <div className="bg-slate-100/80 border-b border-slate-200 px-6 pt-2 flex items-center gap-2 overflow-x-auto flex-shrink-0">
                                <button
                                    onClick={() => {
                                        setActiveTab('history');
                                        if (!leaveBalances[u.staffid]) fetchLeaveBalance(u.staffid);
                                        if (attendanceEnabled && !attendanceHistory[u.staffid]) fetchAttendanceHistory(u.staffid);
                                        if (!yearlyHistory[u.staffid]) fetchYearlyHistory(u.staffid);
                                    }}
                                    className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs sm:text-sm font-bold transition-all border-t border-l border-r cursor-pointer ${
                                        activeTab === 'history'
                                            ? 'bg-white text-indigo-600 border-slate-200 shadow-xs -mb-px'
                                            : 'text-slate-600 hover:text-slate-900 border-transparent hover:bg-white/50'
                                    }`}
                                >
                                    <LuCalendar className={`w-4 h-4 ${activeTab === 'history' ? 'text-indigo-600' : 'text-slate-400'}`} />
                                    <span>{attendanceEnabled ? 'Leave & Attendance' : 'Leave History'}</span>
                                </button>

                                <button
                                    onClick={() => {
                                        setActiveTab('org');
                                        if (allUsersRef.length === 0) fetchAllUsersForChart();
                                    }}
                                    className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs sm:text-sm font-bold transition-all border-t border-l border-r cursor-pointer ${
                                        activeTab === 'org'
                                            ? 'bg-white text-indigo-600 border-slate-200 shadow-xs -mb-px'
                                            : 'text-slate-600 hover:text-slate-900 border-transparent hover:bg-white/50'
                                    }`}
                                >
                                    <LuBuilding2 className={`w-4 h-4 ${activeTab === 'org' ? 'text-indigo-600' : 'text-slate-400'}`} />
                                    <span>Organization Structure</span>
                                </button>

                                {canViewChangeHistory(user.role, u, user.id || user.staffid) && (
                                    <button
                                        onClick={() => {
                                            setActiveTab('change_history');
                                            if (!changeHistory[u.staffid]) {
                                                fetchStaffChangeHistory(u.staffid, 'all', changeHistoryDuration[u.staffid] || '30d');
                                            }
                                        }}
                                        className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs sm:text-sm font-bold transition-all border-t border-l border-r cursor-pointer ${
                                            activeTab === 'change_history'
                                                ? 'bg-white text-indigo-600 border-slate-200 shadow-xs -mb-px'
                                                : 'text-slate-600 hover:text-slate-900 border-transparent hover:bg-white/50'
                                        }`}
                                    >
                                        <LuHistory className={`w-4 h-4 ${activeTab === 'change_history' ? 'text-indigo-600' : 'text-slate-400'}`} />
                                        <span>Change &amp; Audit History</span>
                                    </button>
                                )}
                            </div>

                            {/* Modal Content */}
                            <div className="flex-1 overflow-y-auto p-5 sm:p-6 bg-slate-50/50">
                                                            {activeTab === 'org' && (
                                                                <div className="h-full flex flex-col min-h-[400px]">
                                                                    <h4 className="text-sm font-bold text-gray-800 uppercase tracking-wider mb-4 border-b pb-2 flex items-center justify-between">
                                                                        <div className="flex items-center gap-2">
                                                                            <span className="w-1 h-4 bg-purple-600 rounded-full"></span>
                                                                            Organization Structure
                                                                        </div>
                                                                        <button
                                                                            onClick={() => {
                                                                                console.log('Expand button clicked for user:', u);
                                                                                handleExpandChart(u);
                                                                            }}
                                                                            className="p-2 text-gray-400 hover:text-purple-600 hover:bg-purple-50 rounded-md transition-colors"
                                                                            title="Expand to full screen"
                                                                        >
                                                                            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v3m0 0v3m0-3h3m-3 0H7" />
                                                                            </svg>
                                                                        </button>
                                                                    </h4>
                                                                    <div className="flex-1 flex items-center justify-center bg-gray-50/50 rounded-xl overflow-hidden border border-gray-100">
                                                                        <MermaidChart chart={generateOrgChart(u)} uniqueId={u.staffid} />
                                                                    </div>
                                                                </div>
                                                            )}

                                                            {activeTab === 'history' && (
                                                                <div className="animate-fadeIn">
                                                                    {/* Simple Leave Balances Summary */}
                                                                    <div className="mb-5 p-3.5 bg-slate-50/70 rounded-xl border border-slate-200/80">
                                                                        <div className="flex items-center justify-between mb-2.5">
                                                                            <div className="flex items-center gap-2">
                                                                                <span className="w-1 h-3.5 bg-blue-600 rounded-full"></span>
                                                                                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">Leave Balance</span>
                                                                            </div>
                                                                            {leaveBalances[u.staffid]?.leaveTypes && leaveBalances[u.staffid].leaveTypes.length > 0 && (
                                                                                <div className="text-xs font-medium text-slate-500">
                                                                                    Total Available: <strong className="text-slate-800 font-bold ml-1">{
                                                                                        leaveBalances[u.staffid].leaveTypes.reduce((sum, lt) => sum + (lt.balance || 0), 0)
                                                                                    }</strong> days
                                                                                </div>
                                                                            )}
                                                                        </div>

                                                                        {loadingBalance[u.staffid] ? (
                                                                            <div className="flex items-center justify-center py-3 text-xs text-gray-500 gap-2">
                                                                                <div className="animate-spin rounded-full h-4 w-4 border-2 border-indigo-600 border-t-transparent"></div>
                                                                                <span>Loading leave balances...</span>
                                                                            </div>
                                                                        ) : leaveBalances[u.staffid]?.error ? (
                                                                            <div className="flex items-center justify-between text-xs text-red-600 bg-red-50 p-2.5 rounded-lg border border-red-100">
                                                                                <span>{leaveBalances[u.staffid].error}</span>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => fetchLeaveBalance(u.staffid)}
                                                                                    className="text-red-700 underline font-semibold hover:text-red-800"
                                                                                >
                                                                                    Retry
                                                                                </button>
                                                                            </div>
                                                                        ) : leaveBalances[u.staffid]?.leaveTypes && leaveBalances[u.staffid].leaveTypes.length > 0 ? (
                                                                            <div className="flex items-stretch gap-2 overflow-x-auto pb-0.5">
                                                                                {leaveBalances[u.staffid].leaveTypes.map((lt, idx) => {
                                                                                    const palette = getLeavePalette(lt.name, idx);
                                                                                    const balance = lt.balance ?? 0;
                                                                                    const used = lt.used ?? 0;
                                                                                    const total = lt.total_days ?? 0;
                                                                                    const isNegative = balance < 0;
                                                                                    const cardBorder = isNegative ? 'border-red-400 hover:border-red-500' : palette.border;
                                                                                    const numberColor = isNegative ? 'text-red-600' : palette.text;

                                                                                    return (
                                                                                        <div
                                                                                            key={lt.id || idx}
                                                                                            className={`flex-1 max-w-[220px] min-w-0 bg-white rounded-lg px-2.5 py-2 border ${cardBorder} shadow-sm hover:shadow transition-all flex items-center justify-between gap-2`}
                                                                                        >
                                                                                            <div className="min-w-0 flex-1">
                                                                                                <div className="text-xs font-bold text-slate-800 truncate" title={lt.name}>
                                                                                                    {lt.name}
                                                                                                </div>
                                                                                                <div className="text-[10px] text-slate-400 mt-0.5 truncate" title={total ? `${used} used · ${total} total` : `${used} used`}>
                                                                                                    {total ? `${used} used · ${total} total` : `${used} used`}
                                                                                                </div>
                                                                                            </div>
                                                                                            <div className="text-right flex-shrink-0 whitespace-nowrap pl-1">
                                                                                                <span className={`text-base font-extrabold ${numberColor}`}>
                                                                                                    {balance}
                                                                                                </span>
                                                                                                <span className="text-[10px] font-medium text-slate-400 ml-1">left</span>
                                                                                            </div>
                                                                                        </div>
                                                                                    );
                                                                                })}
                                                                            </div>
                                                                        ) : (
                                                                            <p className="text-xs text-slate-500 italic py-1">No leave types assigned.</p>
                                                                        )}
                                                                    </div>
                                                                    <h4 className="text-sm font-bold text-gray-800 uppercase tracking-wider mb-4 border-b pb-2 flex items-center justify-between gap-3 flex-wrap">
                                                                        <div className="flex items-center gap-2.5 flex-wrap">
                                                                            <span className="w-1 h-4 bg-emerald-600 rounded-full"></span>
                                                                            <span>{selectedHistoryYear[u.staffid] || getCurrentInAppTimezone().full.getFullYear()} {attendanceEnabled ? 'Leave & Attendance History' : 'Leave History'}</span>
                                                                            {(() => {
                                                                                const availableYears = userAvailableYears[u.staffid] || [];
                                                                                const activeYear = selectedHistoryYear[u.staffid] || getCurrentInAppTimezone().full.getFullYear();
                                                                                const options = availableYears.length > 0 ? availableYears : [activeYear];
                                                                                return (
                                                                                    <select
                                                                                        value={activeYear}
                                                                                        onChange={(e) => {
                                                                                            const yr = parseInt(e.target.value, 10);
                                                                                            setSelectedHistoryYear(prev => ({ ...prev, [u.staffid]: yr }));
                                                                                            fetchLeaveBalance(u.staffid, yr);
                                                                                            fetchYearlyHistory(u.staffid, yr);
                                                                                            if (attendanceEnabled) {
                                                                                                fetchAttendanceHistory(u.staffid, yr);
                                                                                            }
                                                                                        }}
                                                                                        className="ml-1 px-2.5 py-1 text-xs font-bold text-slate-700 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer normal-case tracking-normal shadow-xs"
                                                                                        title="Select year (based on available data)"
                                                                                    >
                                                                                        {options.map(yr => (
                                                                                            <option key={yr} value={yr}>{yr}</option>
                                                                                        ))}
                                                                                    </select>
                                                                                );
                                                                            })()}
                                                                        </div>
                                                                        {attendanceEnabled && (
                                                                            <div className="flex items-center gap-2 normal-case tracking-normal">
                                                                                <span className={`text-xs font-semibold ${showAbsent[u.staffid] ? 'text-red-600' : 'text-gray-400'}`}>
                                                                                    Show Absent
                                                                                </span>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => setShowAbsent(prev => ({ ...prev, [u.staffid]: !prev[u.staffid] }))}
                                                                                    role="switch"
                                                                                    aria-checked={!!showAbsent[u.staffid]}
                                                                                    title={showAbsent[u.staffid] ? 'Hide days marked absent' : 'Show days marked absent'}
                                                                                    className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2 ${showAbsent[u.staffid] ? 'bg-red-500' : 'bg-gray-300'}`}
                                                                                >
                                                                                    <span
                                                                                        aria-hidden="true"
                                                                                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${showAbsent[u.staffid] ? 'translate-x-4' : 'translate-x-0'}`}
                                                                                    />
                                                                                </button>
                                                                            </div>
                                                                        )}
                                                                    </h4>

                                                                    {(loadingHistory[u.staffid] || (attendanceEnabled && loadingAttendance[u.staffid])) ? (
                                                                        <div className="flex items-center justify-center p-8">
                                                                            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-600"></div>
                                                                        </div>
                                                                    ) : (yearlyHistory[u.staffid]?.error || (attendanceEnabled && attendanceHistory[u.staffid]?.error)) ? (
                                                                        <div className="p-4 bg-red-50 text-red-600 rounded-lg">
                                                                            {yearlyHistory[u.staffid]?.error || (attendanceEnabled && attendanceHistory[u.staffid]?.error)}
                                                                        </div>
                                                                    ) : (() => {
                                                                        const attData = attendanceHistory[u.staffid] || {};
                                                                        const presentMap = {};
                                                                        (attData.present || []).forEach(p => { presentMap[p.date] = p; });
                                                                        const excusedSet = new Set(attData.excused || []);
                                                                         const todayStr = attData.today || getCurrentInAppTimezone().date;
                                                                        const fmtTime = (t) => t ? formatTimeOnly(t) : '--';
                                                                        return (
                                                                            <div>
                                                                                <div className="flex flex-wrap items-center gap-4 mb-6 text-xs font-medium text-gray-500 bg-gray-50 px-4 py-2 rounded-lg">
                                                                                    {attendanceEnabled && (
                                                                                        <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-emerald-500 shadow-sm"></span> Present</div>
                                                                                    )}
                                                                                    {attendanceEnabled && (
                                                                                        <div className={`flex items-center gap-1.5 ${showAbsent[u.staffid] ? '' : 'opacity-40 line-through'}`}>
                                                                                            <span className={`w-3 h-3 rounded shadow-sm ${showAbsent[u.staffid] ? 'bg-red-500' : 'bg-gray-300'}`}></span> Absent
                                                                                        </div>
                                                                                    )}
                                                                                    <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-blue-500 shadow-sm"></span> Leave</div>
                                                                                    <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-purple-500 shadow-sm"></span> On-Duty</div>
                                                                                    <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-amber-500 shadow-sm"></span> Time-Off</div>
                                                                                    <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-pink-500 shadow-sm"></span> Holiday</div>
                                                                                    <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-slate-200 border border-slate-300"></span> Week-off</div>
                                                                                </div>
                                                                                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
                                                                                    {Array.from({ length: 12 }).map((_, monthIndex) => {
                                                                                        const year = selectedHistoryYear[u.staffid] || getCurrentInAppTimezone().full.getFullYear();
                                                                                        const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
                                                                                        const firstDayOfWeek = new Date(year, monthIndex, 1).getDay();
                                                                                        const monthName = formatInTimezone(new Date(year, monthIndex, 1), null, { month: 'short' });

                                                                                        return (
                                                                                            <div key={monthIndex} className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm hover:shadow-md transition-shadow">
                                                                                                <div className="text-xs font-extrabold text-gray-800 mb-2 text-center uppercase tracking-wide">{monthName}</div>
                                                                                                <div className="grid grid-cols-7 gap-1 text-[9px] font-semibold text-center text-gray-400 mb-1.5">
                                                                                                    <div>S</div><div>M</div><div>T</div><div>W</div><div>T</div><div>F</div><div>S</div>
                                                                                                </div>
                                                                                                <div className="grid grid-cols-7 gap-1">
                                                                                                    {Array.from({ length: firstDayOfWeek }).map((_, i) => (
                                                                                                        <div key={`empty-${i}`} className="aspect-square"></div>
                                                                                                    ))}
                                                                                                    {Array.from({ length: daysInMonth }).map((_, i) => {
                                                                                                        const day = i + 1;
                                                                                                        const dateStr = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                                                                                                        const isSunday = new Date(year, monthIndex, day).getDay() === 0;
                                                                                                        const isFuture = dateStr > todayStr;
                                                                                                        const p = presentMap[dateStr];

                                                                                                        const isHoliday = holidaysSet.has(dateStr) || (attData.holidays && attData.holidays.includes(dateStr));
                                                                                                        const holidayName = holidaysMap[dateStr] || attData.holidaysMap?.[dateStr] || (isHoliday ? 'Holiday' : null);

                                                                                                        const dayEvents = (yearlyHistory[u.staffid] || []).filter(e => e.date === dateStr);
                                                                                                        const hoverEvents = [...dayEvents];
                                                                                                        if (holidayName) {
                                                                                                            hoverEvents.push({
                                                                                                                type: 'holiday',
                                                                                                                title: holidayName,
                                                                                                                reason: 'Company Holiday'
                                                                                                            });
                                                                                                        }
                                                                                                        if (p) {
                                                                                                            hoverEvents.push({
                                                                                                                type: 'present',
                                                                                                                reason: `In ${fmtTime(p.check_in_time)}${p.check_out_time ? `, Out ${fmtTime(p.check_out_time)}` : ''}`
                                                                                                            });
                                                                                                        }

                                                                                                        let bgClass = "bg-gray-50 border border-gray-100 hover:border-gray-300 text-gray-400";
                                                                                                        let bgStyle = undefined;

                                                                                                        if (dayEvents.length > 0) {
                                                                                                            // Leave/On-Duty/Time-off takes priority over plain attendance status
                                                                                                            const TYPE_ORDER = ['leave', 'on_duty', 'time_off'];
                                                                                                            const TYPE_COLORS = { leave: '#3b82f6', on_duty: '#a855f7', time_off: '#f59e0b' };
                                                                                                            const types = dayEvents.map(e => e.type);
                                                                                                            // Keep a stable, deduplicated order of the event types present that day
                                                                                                            const presentTypes = TYPE_ORDER.filter(t => types.includes(t));

                                                                                                            bgClass = "border border-black/10 shadow-sm text-white";
                                                                                                            if (presentTypes.length === 1) {
                                                                                                                bgStyle = { backgroundColor: TYPE_COLORS[presentTypes[0]] };
                                                                                                            } else {
                                                                                                                // Multiple event types: split the cell into equal diagonal stripes,
                                                                                                                // one solid color per type, so it's clear there's more than one event
                                                                                                                const n = presentTypes.length;
                                                                                                                const stops = presentTypes.map((t, idx) => {
                                                                                                                    const start = ((idx / n) * 100).toFixed(2);
                                                                                                                    const end = (((idx + 1) / n) * 100).toFixed(2);
                                                                                                                    return `${TYPE_COLORS[t]} ${start}%, ${TYPE_COLORS[t]} ${end}%`;
                                                                                                                }).join(', ');
                                                                                                                bgStyle = { backgroundImage: `linear-gradient(135deg, ${stops})` };
                                                                                                            }
                                                                                                        } else if (p) {
                                                                                                            bgClass = "bg-emerald-500 border border-black/10 text-white shadow-sm";
                                                                                                        } else if (isHoliday) {
                                                                                                            bgClass = "bg-pink-500 border border-black/10 text-white shadow-sm";
                                                                                                        } else if (isSunday) {
                                                                                                            bgClass = "bg-slate-100 border border-slate-200 text-slate-400";
                                                                                                        } else if (isFuture) {
                                                                                                            bgClass = "bg-gray-50 border border-gray-100 text-gray-300";
                                                                                                        } else if (excusedSet.has(dateStr)) {
                                                                                                            bgClass = "bg-blue-500 border border-black/10 text-white shadow-sm";
                                                                                                        } else if (showAbsent[u.staffid]) {
                                                                                                            bgClass = "bg-red-500 border border-black/10 text-white shadow-sm";
                                                                                                        }
                                                                                                        // Absent hidden by default: the day keeps the neutral unmarked styling above

                                                                                                        const handleMouseEnter = (e) => {
                                                                                                            if (hoverEvents.length > 0) {
                                                                                                                const rect = e.currentTarget.getBoundingClientRect();
                                                                                                                setTooltipCoords(prev => ({ ...prev, ready: false }));
                                                                                                                setHistoryTooltip({
                                                                                                                    show: true,
                                                                                                                    events: hoverEvents,
                                                                                                                    anchor: { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right },
                                                                                                                    date: dateStr
                                                                                                                });
                                                                                                            }
                                                                                                        };

                                                                                                        const handleMouseLeave = () => {
                                                                                                            setHistoryTooltip(prev => ({ ...prev, show: false }));
                                                                                                        };

                                                                                                        return (
                                                                                                            <div
                                                                                                                key={day}
                                                                                                                onMouseEnter={handleMouseEnter}
                                                                                                                onMouseLeave={handleMouseLeave}
                                                                                                                style={bgStyle ? { ...bgStyle, textShadow: '0 1px 1px rgba(0,0,0,0.35)' } : undefined}
                                                                                                                className={`aspect-square rounded flex items-center justify-center text-[10px] font-bold transition-all ${hoverEvents.length > 0 ? 'cursor-pointer transform hover:scale-110 z-10' : 'cursor-default'} ${bgClass}`}
                                                                                                            >
                                                                                                                {day}
                                                                                                            </div>
                                                                                                        );
                                                                                                    })}
                                                                                                </div>
                                                                                            </div>
                                                                                        );
                                                                                    })}
                                                                                </div>

                                                                                {(() => {
                                                                                    const userId = u.staffid;
                                                                                    const activeFilter = chartFilters[userId] || '30d';
                                                                                    const FILTERS = [
                                                                                        { key: '7d',            label: '7 Days'        },
                                                                                        { key: '14d',           label: '14 Days'       },
                                                                                        { key: '30d',           label: '30 Days'       },
                                                                                        { key: '60d',           label: '60 Days'       },
                                                                                        { key: '90d',           label: '90 Days'       },
                                                                                        { key: 'this_week',     label: 'This Week'     },
                                                                                        { key: 'this_month',    label: 'This Month'    },
                                                                                        { key: 'last_month',    label: 'Last Month'    },
                                                                                        { key: 'last_3_months', label: 'Last 3 Months' },
                                                                                        { key: 'last_6_months', label: 'Last 6 Months' },
                                                                                        { key: 'year',          label: 'This Year'     },
                                                                                    ];
                                                                                    const now = getCurrentInAppTimezone().full;
                                                                                    const userHolidays = new Set([...holidaysSet, ...(attData.holidays || [])]);
                                                                                    const filteredLogs = (attData.present || []).filter(log => {
                                                                                        if (!log.date) return false;
                                                                                        const dateParts = String(log.date).split('-');
                                                                                        const logDate = dateParts.length === 3
                                                                                            ? new Date(Number(dateParts[0]), Number(dateParts[1]) - 1, Number(dateParts[2]))
                                                                                            : new Date(log.date);

                                                                                        // Ignore Sundays (day 0)
                                                                                        if (logDate.getDay() === 0) return false;

                                                                                        // Ignore Holidays
                                                                                        const dateStr = String(log.date).split('T')[0];
                                                                                        if (userHolidays.has(dateStr)) return false;

                                                                                        if (activeFilter === 'year') {
                                                                                            return logDate.getFullYear() === now.getFullYear();
                                                                                        }
                                                                                        if (activeFilter === 'this_week') {
                                                                                            const startOfWeek = new Date(now);
                                                                                            startOfWeek.setDate(now.getDate() - now.getDay());
                                                                                            startOfWeek.setHours(0, 0, 0, 0);
                                                                                            return logDate >= startOfWeek;
                                                                                        }
                                                                                        if (activeFilter === 'this_month') {
                                                                                            return logDate.getFullYear() === now.getFullYear() && logDate.getMonth() === now.getMonth();
                                                                                        }
                                                                                        if (activeFilter === 'last_month') {
                                                                                            const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
                                                                                            return logDate.getFullYear() === lm.getFullYear() && logDate.getMonth() === lm.getMonth();
                                                                                        }
                                                                                        if (activeFilter === 'last_3_months') {
                                                                                            const cutoff = new Date(now);
                                                                                            const targetMonth = cutoff.getMonth() - 3;
                                                                                            cutoff.setMonth(targetMonth);
                                                                                            const expectedMonth = ((targetMonth % 12) + 12) % 12;
                                                                                            if (cutoff.getMonth() !== expectedMonth) cutoff.setDate(0);
                                                                                            cutoff.setHours(0, 0, 0, 0);
                                                                                            return logDate >= cutoff;
                                                                                        }
                                                                                        if (activeFilter === 'last_6_months') {
                                                                                            const cutoff = new Date(now);
                                                                                            const targetMonth = cutoff.getMonth() - 6;
                                                                                            cutoff.setMonth(targetMonth);
                                                                                            const expectedMonth = ((targetMonth % 12) + 12) % 12;
                                                                                            if (cutoff.getMonth() !== expectedMonth) cutoff.setDate(0);
                                                                                            cutoff.setHours(0, 0, 0, 0);
                                                                                            return logDate >= cutoff;
                                                                                        }
                                                                                        const daysMap = { '7d': 7, '14d': 14, '30d': 30, '60d': 60, '90d': 90 };
                                                                                        const days = daysMap[activeFilter] || 30;
                                                                                        const cutoff = new Date(now);
                                                                                        cutoff.setDate(cutoff.getDate() - days);
                                                                                        cutoff.setHours(0, 0, 0, 0);
                                                                                        return logDate >= cutoff;
                                                                                    });
                                                                                    const chartData = getChartData(filteredLogs, userHolidays);
                                                                                    return (
                                                                                        <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4 mt-6 shadow-sm">
                                                                                            {/* Header row: title + filter pills */}
                                                                                            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                                                                                                <h5 className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-2">
                                                                                                    <span className="w-2 h-2 bg-indigo-600 rounded-full" />
                                                                                                    Work Duration Trend (Hours per Day)
                                                                                                </h5>
                                                                                                <div className="flex flex-wrap items-center gap-1">
                                                                                                    {FILTERS.map(f => (
                                                                                                        <button
                                                                                                            key={f.key}
                                                                                                            onClick={() => setChartFilters(prev => ({ ...prev, [userId]: f.key }))}
                                                                                                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all ${
                                                                                                                activeFilter === f.key
                                                                                                                    ? 'bg-indigo-600 text-white shadow-sm'
                                                                                                                    : 'bg-white border border-slate-200 text-slate-500 hover:border-indigo-400 hover:text-indigo-600'
                                                                                                            }`}
                                                                                                        >
                                                                                                            {f.label}
                                                                                                        </button>
                                                                                                    ))}
                                                                                                </div>
                                                                                            </div>
                                                                                            {chartData.length === 0 ? (
                                                                                                <div className="h-48 flex items-center justify-center text-slate-400 text-xs font-semibold italic">
                                                                                                    No attendance data for this period
                                                                                                </div>
                                                                                            ) : (
                                                                                                <div className="h-48 w-full pr-4">
                                                                                                    <ResponsiveContainer width="100%" height="100%">
                                                                                                        <LineChart data={chartData} margin={{ top: 5, right: 5, left: -25, bottom: 0 }}>
                                                                                                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                                                                                                            <XAxis
                                                                                                                dataKey="date"
                                                                                                                stroke="#94a3b8"
                                                                                                                fontSize={9}
                                                                                                                tickLine={false}
                                                                                                            />
                                                                                                            <YAxis
                                                                                                                stroke="#94a3b8"
                                                                                                                fontSize={9}
                                                                                                                tickLine={false}
                                                                                                                unit="h"
                                                                                                            />
                                                                                                            <ChartTooltip
                                                                                                                contentStyle={{
                                                                                                                    backgroundColor: '#ffffff',
                                                                                                                    border: '1px solid #e2e8f0',
                                                                                                                    borderRadius: '8px',
                                                                                                                    fontSize: '11px',
                                                                                                                    boxShadow: '0 2px 8px rgba(0,0,0,0.05)'
                                                                                                                }}
                                                                                                                labelClassName="font-bold text-slate-700"
                                                                                                            />
                                                                                                            <Line
                                                                                                                type="monotone"
                                                                                                                dataKey="hours"
                                                                                                                name="Hours Worked"
                                                                                                                stroke="#4f46e5"
                                                                                                                strokeWidth={2}
                                                                                                                activeDot={{ r: 6 }}
                                                                                                                dot={{ stroke: '#4f46e5', strokeWidth: 1.5, r: 3, fill: '#ffffff' }}
                                                                                                            />
                                                                                                        </LineChart>
                                                                                                    </ResponsiveContainer>
                                                                                                </div>
                                                                                            )}
                                                                                        </div>
                                                                                    );
                                                                                })()}
                                                                            </div>
                                                                        );
                                                                    })()}
                                                                </div>
                                                            )}

                                                            {activeTab === 'change_history' && canViewChangeHistory(user.role, u, user.id || user.staffid) && (
                                                                <div className="animate-fadeIn">
                                                                    {/* Header */}
                                                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 pb-3 border-b border-gray-100">
                                                                        <div>
                                                                            <h4 className="text-sm font-bold text-gray-800 uppercase tracking-wider flex items-center gap-2">
                                                                                <span className="w-1 h-4 bg-indigo-600 rounded-full"></span>
                                                                                Staff Change &amp; Audit History
                                                                            </h4>
                                                                            <p className="text-xs text-slate-500 mt-0.5">
                                                                                History of leave modifications, organization changes, and profile edits
                                                                            </p>
                                                                        </div>
                                                                        <div className="flex items-center gap-2 self-start sm:self-center flex-wrap">
                                                                            {/* Date Duration Selector */}
                                                                            <div className="relative">
                                                                                <LuCalendar className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                                                                                <select
                                                                                    value={changeHistoryDuration[u.staffid] || '30d'}
                                                                                    onChange={(e) => {
                                                                                        const newDur = e.target.value;
                                                                                        setChangeHistoryDuration(prev => ({ ...prev, [u.staffid]: newDur }));
                                                                                        setChangeHistoryPage(prev => ({ ...prev, [u.staffid]: 1 }));
                                                                                        if (newDur !== 'custom') {
                                                                                            fetchStaffChangeHistory(u.staffid, changeHistoryFilter[u.staffid] || 'all', newDur);
                                                                                        }
                                                                                    }}
                                                                                    className="pl-8 pr-7 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500 text-slate-700 font-medium transition cursor-pointer appearance-none"
                                                                                    title="Filter changes by date duration"
                                                                                >
                                                                                    <option value="30d">Last 30 Days</option>
                                                                                    <option value="7d">Last 7 Days</option>
                                                                                    <option value="90d">Last 90 Days</option>
                                                                                    <option value="this_month">This Month</option>
                                                                                    <option value="this_year">This Year</option>
                                                                                    <option value="all">All Time</option>
                                                                                    <option value="custom">Custom Range...</option>
                                                                                </select>
                                                                                <FiChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-400 pointer-events-none" />
                                                                            </div>

                                                                            {/* Custom Date Range Picker */}
                                                                            {changeHistoryDuration[u.staffid] === 'custom' && (
                                                                                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
                                                                                    <div className="w-28">
                                                                                        <DateFilterInput
                                                                                            value={changeHistoryCustomDates[u.staffid]?.start || ''}
                                                                                            onChange={(s) => {
                                                                                                setChangeHistoryCustomDates(prev => ({
                                                                                                    ...prev,
                                                                                                    [u.staffid]: { ...(prev[u.staffid] || {}), start: s }
                                                                                                }));
                                                                                            }}
                                                                                            className="text-xs bg-white border border-slate-200 rounded px-1.5 py-0.5 text-slate-700 focus:outline-none focus:border-indigo-500 w-full"
                                                                                            title="From Date"
                                                                                        />
                                                                                    </div>
                                                                                    <span className="text-slate-400 text-xs">to</span>
                                                                                    <div className="w-28">
                                                                                        <DateFilterInput
                                                                                            value={changeHistoryCustomDates[u.staffid]?.end || ''}
                                                                                            onChange={(ed) => {
                                                                                                setChangeHistoryCustomDates(prev => ({
                                                                                                    ...prev,
                                                                                                    [u.staffid]: { ...(prev[u.staffid] || {}), end: ed }
                                                                                                }));
                                                                                            }}
                                                                                            className="text-xs bg-white border border-slate-200 rounded px-1.5 py-0.5 text-slate-700 focus:outline-none focus:border-indigo-500 w-full"
                                                                                            title="To Date"
                                                                                        />
                                                                                    </div>
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => {
                                                                                            const custom = changeHistoryCustomDates[u.staffid] || {};
                                                                                            fetchStaffChangeHistory(u.staffid, changeHistoryFilter[u.staffid] || 'all', 'custom', custom.start, custom.end);
                                                                                        }}
                                                                                        className="px-2 py-0.5 bg-indigo-600 text-white rounded text-[11px] font-bold hover:bg-indigo-700 transition cursor-pointer"
                                                                                    >
                                                                                        Apply
                                                                                    </button>
                                                                                </div>
                                                                            )}

                                                                            {/* Search */}
                                                                            <div className="relative">
                                                                                <LuSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                                                                                <input
                                                                                    type="text"
                                                                                    placeholder="Search changes or changer..."
                                                                                    value={changeHistorySearch[u.staffid] || ''}
                                                                                    onChange={(e) => {
                                                                                        setChangeHistorySearch(prev => ({ ...prev, [u.staffid]: e.target.value }));
                                                                                        setChangeHistoryPage(prev => ({ ...prev, [u.staffid]: 1 }));
                                                                                    }}
                                                                                    className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500 w-40 sm:w-52 text-slate-700 placeholder:text-slate-400 transition"
                                                                                />
                                                                                {changeHistorySearch[u.staffid] && (
                                                                                    <button
                                                                                        onClick={() => {
                                                                                            setChangeHistorySearch(prev => ({ ...prev, [u.staffid]: '' }));
                                                                                            setChangeHistoryPage(prev => ({ ...prev, [u.staffid]: 1 }));
                                                                                        }}
                                                                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                                                                                    >
                                                                                        <FiX className="w-3 h-3" />
                                                                                    </button>
                                                                                )}
                                                                            </div>

                                                                            {/* Refresh Button */}
                                                                            <button
                                                                                onClick={() => {
                                                                                    const dur = changeHistoryDuration[u.staffid] || '30d';
                                                                                    const custom = changeHistoryCustomDates[u.staffid] || {};
                                                                                    fetchStaffChangeHistory(u.staffid, changeHistoryFilter[u.staffid] || 'all', dur, custom.start, custom.end);
                                                                                }}
                                                                                disabled={loadingChangeHistory[u.staffid]}
                                                                                className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg border border-slate-200 transition cursor-pointer"
                                                                                title="Refresh History"
                                                                            >
                                                                                <LuRefreshCw className={`w-3.5 h-3.5 ${loadingChangeHistory[u.staffid] ? 'animate-spin text-indigo-600' : ''}`} />
                                                                            </button>
                                                                        </div>
                                                                    </div>

                                                                    {/* Filter Pills */}
                                                                    {(() => {
                                                                        const histData = changeHistory[u.staffid] || {};
                                                                        const allItems = (histData.history || []).filter(e => attendanceEnabled || e.category !== 'attendance');
                                                                        const currentFilter = (!attendanceEnabled && changeHistoryFilter[u.staffid] === 'attendance') ? 'all' : (changeHistoryFilter[u.staffid] || 'all');
                                                                        const activeDuration = changeHistoryDuration[u.staffid] || '30d';
                                                                        const customDates = changeHistoryCustomDates[u.staffid] || {};
                                                                        const now = new Date();

                                                                        // Duration filtering
                                                                        let durationFiltered = allItems;
                                                                        if (activeDuration !== 'all') {
                                                                            durationFiltered = allItems.filter(e => {
                                                                                if (!e.createdAt) return false;
                                                                                const d = new Date(e.createdAt);
                                                                                if (isNaN(d.getTime())) return false;

                                                                                if (activeDuration === '7d') {
                                                                                    return d >= new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
                                                                                } else if (activeDuration === '30d') {
                                                                                    return d >= new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
                                                                                } else if (activeDuration === '90d') {
                                                                                    return d >= new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
                                                                                } else if (activeDuration === 'this_month') {
                                                                                    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
                                                                                } else if (activeDuration === 'this_year') {
                                                                                    return d.getFullYear() === now.getFullYear();
                                                                                } else if (activeDuration === 'custom') {
                                                                                    if (customDates.start) {
                                                                                        const s = new Date(customDates.start + 'T00:00:00');
                                                                                        if (d < s) return false;
                                                                                    }
                                                                                    if (customDates.end) {
                                                                                        const ed = new Date(customDates.end + 'T23:59:59');
                                                                                        if (d > ed) return false;
                                                                                    }
                                                                                    return true;
                                                                                }
                                                                                return true;
                                                                            });
                                                                        }

                                                                        const counts = {
                                                                            all: durationFiltered.length,
                                                                            leave: durationFiltered.filter(e => e.category === 'leave').length,
                                                                            org: durationFiltered.filter(e => e.category === 'org').length,
                                                                            profile: durationFiltered.filter(e => e.category === 'profile' || e.category === 'security').length,
                                                                            attendance: durationFiltered.filter(e => e.category === 'attendance').length
                                                                        };

                                                                        const filterPills = [
                                                                            { id: 'all', label: 'All Changes', count: counts.all },
                                                                            { id: 'leave', label: 'Leave & Balances', count: counts.leave },
                                                                            { id: 'org', label: 'Org Structure', count: counts.org },
                                                                            { id: 'profile', label: 'Profile & Account', count: counts.profile },
                                                                            ...(attendanceEnabled ? [{ id: 'attendance', label: 'Attendance & OD', count: counts.attendance }] : []),
                                                                        ];

                                                                        return (
                                                                            <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-4 scrollbar-none">
                                                                                {filterPills.map(pill => {
                                                                                    const isActive = currentFilter === pill.id;
                                                                                    return (
                                                                                        <button
                                                                                            key={pill.id}
                                                                                            onClick={() => {
                                                                                                setChangeHistoryFilter(prev => ({ ...prev, [u.staffid]: pill.id }));
                                                                                                setChangeHistoryPage(prev => ({ ...prev, [u.staffid]: 1 }));
                                                                                            }}
                                                                                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer flex-shrink-0 ${
                                                                                                isActive
                                                                                                    ? 'bg-slate-900 text-white shadow-sm'
                                                                                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                                                                                            }`}
                                                                                        >
                                                                                            <span>{pill.label}</span>
                                                                                            <span className={`text-[10px] font-extrabold px-1.5 py-0.2 rounded-full ${
                                                                                                isActive
                                                                                                    ? 'bg-white/20 text-white'
                                                                                                    : 'bg-white text-slate-700 shadow-2xs border border-slate-200'
                                                                                            }`}>
                                                                                                {pill.count || 0}
                                                                                            </span>
                                                                                        </button>
                                                                                    );
                                                                                })}
                                                                            </div>
                                                                        );
                                                                    })()}

                                                                    {/* Content Body */}
                                                                    {loadingChangeHistory[u.staffid] ? (
                                                                        <div className="flex flex-col items-center justify-center p-12">
                                                                            <ModernLoader size="md" message="Loading change history..." />
                                                                        </div>
                                                                    ) : changeHistory[u.staffid]?.error ? (
                                                                        <div className="p-4 bg-red-50 text-red-600 rounded-xl border border-red-100 text-xs flex items-center gap-2">
                                                                            <FiAlertTriangle className="w-4 h-4 flex-shrink-0" />
                                                                            <span>{changeHistory[u.staffid].error}</span>
                                                                        </div>
                                                                    ) : (() => {
                                                                        const histData = changeHistory[u.staffid] || {};
                                                                        const allItems = (histData.history || []).filter(e => attendanceEnabled || e.category !== 'attendance');
                                                                        const currentFilter = (!attendanceEnabled && changeHistoryFilter[u.staffid] === 'attendance') ? 'all' : (changeHistoryFilter[u.staffid] || 'all');
                                                                        const activeDuration = changeHistoryDuration[u.staffid] || '30d';
                                                                        const customDates = changeHistoryCustomDates[u.staffid] || {};
                                                                        const searchQuery = (changeHistorySearch[u.staffid] || '').toLowerCase().trim();
                                                                        const now = new Date();

                                                                        // Duration filter
                                                                        let durationFiltered = allItems;
                                                                        if (activeDuration !== 'all') {
                                                                            durationFiltered = allItems.filter(e => {
                                                                                if (!e.createdAt) return false;
                                                                                const d = new Date(e.createdAt);
                                                                                if (isNaN(d.getTime())) return false;

                                                                                if (activeDuration === '7d') {
                                                                                    return d >= new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
                                                                                } else if (activeDuration === '30d') {
                                                                                    return d >= new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
                                                                                } else if (activeDuration === '90d') {
                                                                                    return d >= new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
                                                                                } else if (activeDuration === 'this_month') {
                                                                                    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
                                                                                } else if (activeDuration === 'this_year') {
                                                                                    return d.getFullYear() === now.getFullYear();
                                                                                } else if (activeDuration === 'custom') {
                                                                                    if (customDates.start) {
                                                                                        const s = new Date(customDates.start + 'T00:00:00');
                                                                                        if (d < s) return false;
                                                                                    }
                                                                                    if (customDates.end) {
                                                                                        const ed = new Date(customDates.end + 'T23:59:59');
                                                                                        if (d > ed) return false;
                                                                                    }
                                                                                    return true;
                                                                                }
                                                                                return true;
                                                                            });
                                                                        }

                                                                        // Filter by active category
                                                                        let items = durationFiltered;
                                                                        if (currentFilter === 'leave') {
                                                                            items = durationFiltered.filter(e => e.category === 'leave');
                                                                        } else if (currentFilter === 'org') {
                                                                            items = durationFiltered.filter(e => e.category === 'org');
                                                                        } else if (currentFilter === 'profile') {
                                                                            items = durationFiltered.filter(e => e.category === 'profile' || e.category === 'security');
                                                                        } else if (currentFilter === 'attendance') {
                                                                            items = durationFiltered.filter(e => e.category === 'attendance');
                                                                        }

                                                                        // Unique changers for dropdown filter
                                                                        const rawHistoryList = durationFiltered;
                                                                        const uniqueChangers = Array.from(
                                                                            new Set(rawHistoryList.map(e => e.changer?.name).filter(Boolean))
                                                                        ).sort();

                                                                        // Search filter
                                                                        if (searchQuery) {
                                                                            items = items.filter(e =>
                                                                                (e.description || '').toLowerCase().includes(searchQuery) ||
                                                                                (e.actionTitle || '').toLowerCase().includes(searchQuery) ||
                                                                                (e.changer?.name || '').toLowerCase().includes(searchQuery) ||
                                                                                (e.changer?.role || '').toLowerCase().includes(searchQuery) ||
                                                                                (e.action || '').toLowerCase().includes(searchQuery)
                                                                            );
                                                                        }

                                                                        // Changer filter
                                                                        const activeChanger = changeHistoryChangerFilter[u.staffid] || 'all';
                                                                        if (activeChanger !== 'all') {
                                                                            items = items.filter(e => e.changer?.name === activeChanger);
                                                                        }

                                                                        if (items.length === 0) {
                                                                            return (
                                                                                <div className="text-center py-12 px-4 bg-slate-50/70 rounded-2xl border border-dashed border-slate-200">
                                                                                    <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 shadow-2xs flex items-center justify-center text-slate-400 mx-auto mb-3">
                                                                                        <LuHistory className="w-6 h-6" />
                                                                                    </div>
                                                                                    <h5 className="text-xs font-bold text-slate-700">No Change History Found</h5>
                                                                                    <p className="text-[11px] text-slate-500 mt-1 max-w-sm mx-auto">
                                                                                        {searchQuery 
                                                                                            ? `No changes match "${searchQuery}". Try a different keyword.` 
                                                                                            : `No modifications recorded yet for this category.`}
                                                                                    </p>
                                                                                </div>
                                                                            );
                                                                        }

                                                                        const formatDiffVal = (val) => {
                                                                            if (val === null || val === undefined || val === '') return <span className="italic text-slate-400 font-normal">none</span>;
                                                                            if (typeof val === 'boolean') return val ? 'Active / Yes' : 'Inactive / No';
                                                                            if (Array.isArray(val)) {
                                                                                if (val.length === 0) return <span className="italic text-slate-400 font-normal">none</span>;
                                                                                return val.map(item => {
                                                                                    if (typeof item === 'object' && item !== null) {
                                                                                        const typeName = item.name || item.leave_type_name || item.leave_name || item.title || (item.leave_type_id ? `Type #${item.leave_type_id}` : null);
                                                                                        const countVal = item.days_allowed !== undefined ? item.days_allowed : (item.quota !== undefined ? item.quota : (item.days !== undefined ? item.days : null));
                                                                                        if (typeName && countVal !== null) return `${typeName}: ${countVal}d`;
                                                                                        if (typeName) return typeName;
                                                                                        return Object.entries(item).filter(([k]) => !['id', 'created_at', 'updated_at'].includes(k)).map(([k, v]) => `${k}: ${v}`).join(' ');
                                                                                    }
                                                                                    return String(item);
                                                                                }).join(', ');
                                                                            }
                                                                            if (typeof val === 'object') {
                                                                                return Object.entries(val).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(', ');
                                                                            }
                                                                            if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(val)) {
                                                                                try {
                                                                                    const d = new Date(val);
                                                                                    if (!isNaN(d.getTime())) {
                                                                                        return formatInTimezone(d, null, {
                                                                                            month: 'short',
                                                                                            day: 'numeric',
                                                                                            year: 'numeric',
                                                                                            hour: 'numeric',
                                                                                            minute: '2-digit',
                                                                                            hour12: true
                                                                                        });
                                                                                    }
                                                                                } catch (e) {
                                                                                    // fallback
                                                                                }
                                                                            }
                                                                            return String(val);
                                                                        };

                                                                        // Pagination calculations
                                                                        const pageSize = changeHistoryPageSize[u.staffid] || 10;
                                                                        const currentPage = changeHistoryPage[u.staffid] || 1;
                                                                        const totalFiltered = items.length;
                                                                        const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
                                                                        const safePage = Math.min(Math.max(1, currentPage), totalPages);
                                                                        const startIdx = (safePage - 1) * pageSize;
                                                                        const endIdx = Math.min(startIdx + pageSize, totalFiltered);
                                                                        const pagedItems = items.slice(startIdx, endIdx);

                                                                        return (
                                                                            <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white shadow-2xs">
                                                                                <table className="w-full text-left border-collapse">
                                                                                    <thead className="bg-slate-100 border-b-2 border-slate-800 text-slate-800">
                                                                                        <tr className="border-b-2 border-slate-800">
                                                                                            <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider w-40 whitespace-nowrap border-b-2 border-slate-800">
                                                                                                Date &amp; Time
                                                                                            </th>
                                                                                            <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider w-36 whitespace-nowrap border-b-2 border-slate-800">
                                                                                                Category
                                                                                            </th>
                                                                                            <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider min-w-[280px] border-b-2 border-slate-800">
                                                                                                Change Details
                                                                                            </th>
                                                                                            <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider w-60 whitespace-nowrap border-b-2 border-slate-800">
                                                                                                <div className="flex items-center justify-between gap-2">
                                                                                                    <span>Changed By</span>
                                                                                                    {uniqueChangers.length > 0 && (
                                                                                                        <select
                                                                                                            value={activeChanger}
                                                                                                            onChange={(e) => {
                                                                                                                const val = e.target.value;
                                                                                                                setChangeHistoryChangerFilter(prev => ({ ...prev, [u.staffid]: val }));
                                                                                                                setChangeHistoryPage(prev => ({ ...prev, [u.staffid]: 1 }));
                                                                                                            }}
                                                                                                            onClick={(e) => e.stopPropagation()}
                                                                                                            className="text-[10px] font-medium normal-case py-1 pl-2 pr-6 bg-white border border-slate-300 rounded text-slate-700 focus:outline-none focus:ring-1 focus:ring-slate-500 shadow-2xs cursor-pointer hover:border-slate-400"
                                                                                                            title="Filter by person who made the change"
                                                                                                        >
                                                                                                            <option value="all">All ({uniqueChangers.length})</option>
                                                                                                            {uniqueChangers.map((name) => (
                                                                                                                <option key={name} value={name}>{name}</option>
                                                                                                            ))}
                                                                                                            {activeChanger !== 'all' && !uniqueChangers.includes(activeChanger) && (
                                                                                                                <option value={activeChanger}>{activeChanger}</option>
                                                                                                            )}
                                                                                                        </select>
                                                                                                    )}
                                                                                                </div>
                                                                                            </th>
                                                                                        </tr>
                                                                                    </thead>
                                                                                    <tbody className="divide-y divide-slate-100">
                                                                                        {pagedItems.map((item) => {
                                                                                            const isOrg = item.category === 'org';
                                                                                            const isLeave = item.category === 'leave';
                                                                                            const isProfile = item.category === 'profile';
                                                                                            const isSecurity = item.category === 'security';
                                                                                            const isAttendance = item.category === 'attendance';

                                                                                            // Category badge styling
                                                                                            let badgeBg = 'bg-slate-100 text-slate-700 border-slate-200';
                                                                                            if (isLeave) {
                                                                                                badgeBg = 'bg-emerald-50 text-emerald-700 border-emerald-200';
                                                                                            } else if (isOrg) {
                                                                                                badgeBg = 'bg-indigo-50 text-indigo-700 border-indigo-200';
                                                                                            } else if (isProfile) {
                                                                                                badgeBg = 'bg-sky-50 text-sky-700 border-sky-200';
                                                                                            } else if (isSecurity) {
                                                                                                badgeBg = 'bg-amber-50 text-amber-700 border-amber-200';
                                                                                            } else if (isAttendance) {
                                                                                                badgeBg = 'bg-purple-50 text-purple-700 border-purple-200';
                                                                                            }

                                                                                            // Parse date
                                                                                            const eventDate = item.createdAt ? new Date(item.createdAt) : null;
                                                                                            const datePart = eventDate ? formatDateOnly(eventDate) : '--';
                                                                                            const timePart = eventDate ? formatInTimezone(eventDate, null, {
                                                                                                hour: 'numeric',
                                                                                                minute: '2-digit',
                                                                                                hour12: true
                                                                                            }) : '';

                                                                                            // Diff details
                                                                                            const oldVals = item.old_values || {};
                                                                                            const newVals = item.new_values || {};
                                                                                            const diffKeys = Object.keys(newVals).filter(k => k !== 'allocations' && k !== 'login_device' && k !== 'password_changed');

                                                                                            const labelMap = {
                                                                                                role: 'Role',
                                                                                                approving_manager: 'Reporting Manager',
                                                                                                work_mode: 'Work Mode',
                                                                                                hybrid_office_days: 'Hybrid Office Days',
                                                                                                active: 'Account Status',
                                                                                                firstname: 'First Name',
                                                                                                lastname: 'Last Name',
                                                                                                email: 'Email',
                                                                                                secondary_email: 'Secondary Email',
                                                                                                gender: 'Gender',
                                                                                                check_in_time: 'Check In Time',
                                                                                                check_out_time: 'Check Out Time',
                                                                                                date_of_birth: 'Date of Birth',
                                                                                                date_of_joining: 'Date of Joining',
                                                                                                birthplace: 'Birth Place',
                                                                                                height_weight: 'Height & Weight',
                                                                                                blood_group: 'Blood Group',
                                                                                                marital_status: 'Marital Status',
                                                                                                no_of_children: 'Children Count',
                                                                                                hobbies: 'Hobbies',
                                                                                                nationality: 'Nationality',
                                                                                                religion: 'Religion',
                                                                                                present_address: 'Present Address',
                                                                                                present_contact_no: 'Present Contact',
                                                                                                permanent_address: 'Permanent Address',
                                                                                                permanent_contact_no: 'Permanent Contact',
                                                                                                father_name: 'Father Name',
                                                                                                father_age: 'Father Age',
                                                                                                father_occupation: 'Father Occupation',
                                                                                                father_work_status: 'Father Work Status',
                                                                                                mother_name: 'Mother Name',
                                                                                                mother_age: 'Mother Age',
                                                                                                mother_occupation: 'Mother Occupation',
                                                                                                bank_account_number: 'Bank Account Number',
                                                                                                bank_ifsc_code: 'Bank IFSC Code',
                                                                                                bank_name_address: 'Bank Name & Branch',
                                                                                                onboarding_place: 'Joining Place',
                                                                                                onboarding_status: 'Onboarding Status',
                                                                                                abis_access: 'ABIS Access',
                                                                                                has_disability: 'Disability Status',
                                                                                                disability_details: 'Disability Details',
                                                                                                profile_image: 'Profile Photo',
                                                                                                documents: 'Documents',
                                                                                                educations: 'Education',
                                                                                                experiences: 'Experience',
                                                                                                family_members: 'Family Details'
                                                                                            };

                                                                                            return (
                                                                                                <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                                                                                                    {/* Date & Time */}
                                                                                                    <td className="px-4 py-3 align-top whitespace-nowrap">
                                                                                                        <div className="font-semibold text-slate-800 text-xs">{datePart}</div>
                                                                                                        <div className="text-[11px] text-slate-400 font-medium">{timePart}</div>
                                                                                                    </td>

                                                                                                    {/* Category */}
                                                                                                    <td className="px-4 py-3 align-top whitespace-nowrap">
                                                                                                        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${badgeBg}`}>
                                                                                                            {isLeave && <LuCalendar className="w-3 h-3" />}
                                                                                                            {isOrg && <LuBriefcase className="w-3 h-3" />}
                                                                                                            {isProfile && <LuUserCheck className="w-3 h-3" />}
                                                                                                            {isSecurity && <LuShield className="w-3 h-3" />}
                                                                                                            {isAttendance && <LuClock className="w-3 h-3" />}
                                                                                                            {item.categoryLabel || item.category}
                                                                                                        </span>
                                                                                                    </td>

                                                                                                    {/* Change Details */}
                                                                                                    <td className="px-4 py-3 align-top">
                                                                                                        <div className="font-semibold text-slate-900 text-xs">
                                                                                                            {item.actionTitle || item.action}
                                                                                                        </div>
                                                                                                        <div className="text-xs text-slate-600 mt-0.5 leading-relaxed font-normal">
                                                                                                            {item.description}
                                                                                                        </div>

                                                                                                        {/* Diffs: Allocations */}
                                                                                                        {newVals.allocations && Array.isArray(newVals.allocations) && (
                                                                                                            <div className="flex flex-wrap gap-1.5 mt-2">
                                                                                                                {newVals.allocations.map((alloc, idx) => (
                                                                                                                    <span
                                                                                                                        key={idx}
                                                                                                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-50 border border-slate-200 text-[11px]"
                                                                                                                    >
                                                                                                                        <span className="text-slate-600 font-medium">{alloc.name}:</span>
                                                                                                                        <strong className="text-emerald-700 font-bold">{alloc.days_allowed}d</strong>
                                                                                                                    </span>
                                                                                                                ))}
                                                                                                            </div>
                                                                                                        )}

                                                                                                        {/* Diffs: Fields */}
                                                                                                        {diffKeys.length > 0 && (
                                                                                                            <div className="flex flex-wrap gap-2 mt-2">
                                                                                                                {diffKeys.map((key) => {
                                                                                                                    const oldV = oldVals[key];
                                                                                                                    const newV = newVals[key];
                                                                                                                    if (newV === undefined) return null;
                                                                                                                    const fieldLabel = labelMap[key] || key.replace(/_/g, ' ');

                                                                                                                    const isDiff = oldV !== undefined && (typeof oldV === 'object' || typeof newV === 'object' ? JSON.stringify(oldV) !== JSON.stringify(newV) : String(oldV).trim() !== String(newV).trim());
                                                                                                                    return (
                                                                                                                        <div key={key} className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[11px]">
                                                                                                                            <span className="font-semibold text-slate-600 capitalize">{fieldLabel}:</span>
                                                                                                                            {isDiff ? (
                                                                                                                                <>
                                                                                                                                    <span className="px-1.5 py-0.2 rounded bg-red-50 text-red-700 border border-red-200 line-through text-[10px] font-medium">
                                                                                                                                        {formatDiffVal(oldV)}
                                                                                                                                    </span>
                                                                                                                                    <LuArrowRight className="w-3 h-3 text-slate-400" />
                                                                                                                                    <span className="px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                                                                                                                                        {formatDiffVal(newV)}
                                                                                                                                    </span>
                                                                                                                                </>
                                                                                                                            ) : (
                                                                                                                                <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-800 border border-slate-200 text-[10px] font-semibold">
                                                                                                                                    {formatDiffVal(newV)}
                                                                                                                                </span>
                                                                                                                            )}
                                                                                                                        </div>
                                                                                                                    );
                                                                                                                })}
                                                                                                            </div>
                                                                                                        )}
                                                                                                    </td>

                                                                                                    {/* Changed By */}
                                                                                                    <td className="px-4 py-3 align-top whitespace-nowrap">
                                                                                                        {item.changer?.isSelf ? (
                                                                                                            <div className="flex flex-col items-start gap-0.5">
                                                                                                                <span className="font-semibold text-slate-800 text-xs">
                                                                                                                    {item.changer.name}
                                                                                                                </span>
                                                                                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                                                                                                    <LuUserCheck className="w-2.5 h-2.5" />
                                                                                                                    Self-service
                                                                                                                </span>
                                                                                                            </div>
                                                                                                        ) : (
                                                                                                            <div className="flex flex-col items-start gap-0.5">
                                                                                                                <span className="font-semibold text-slate-900 text-xs">
                                                                                                                    {item.changer?.name || 'System / Admin'}
                                                                                                                </span>
                                                                                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                                                                                    <LuUserCheck className="w-2.5 h-2.5" />
                                                                                                                    {item.changer?.role || 'Admin'}
                                                                                                                </span>
                                                                                                            </div>
                                                                                                        )}
                                                                                                    </td>
                                                                                                </tr>
                                                                                            );
                                                                                        })}
                                                                                    </tbody>
                                                                                </table>

                                                                                {/* Pagination Footer */}
                                                                                {totalFiltered > 0 && (
                                                                                    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-slate-50 border-t border-slate-200 text-xs text-slate-600">
                                                                                        <div className="flex items-center gap-3">
                                                                                            <span>
                                                                                                Showing <strong className="text-slate-800">{totalFiltered === 0 ? 0 : startIdx + 1}</strong> to <strong className="text-slate-800">{endIdx}</strong> of <strong className="text-slate-800">{totalFiltered}</strong> changes
                                                                                            </span>
                                                                                            <span className="text-slate-300">|</span>
                                                                                            <div className="flex items-center gap-1.5">
                                                                                                <span className="text-slate-500">Rows per page:</span>
                                                                                                <select
                                                                                                    value={pageSize}
                                                                                                    onChange={(e) => {
                                                                                                        const newSize = parseInt(e.target.value);
                                                                                                        setChangeHistoryPageSize(prev => ({ ...prev, [u.staffid]: newSize }));
                                                                                                        setChangeHistoryPage(prev => ({ ...prev, [u.staffid]: 1 }));
                                                                                                    }}
                                                                                                    className="py-0.5 px-2 bg-white border border-slate-300 rounded text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-primary-500 shadow-2xs cursor-pointer"
                                                                                                >
                                                                                                    <option value={5}>5</option>
                                                                                                    <option value={10}>10</option>
                                                                                                    <option value={20}>20</option>
                                                                                                    <option value={50}>50</option>
                                                                                                </select>
                                                                                            </div>
                                                                                        </div>

                                                                                        {totalPages > 1 && (
                                                                                            <div className="flex items-center gap-1">
                                                                                                <button
                                                                                                    onClick={() => setChangeHistoryPage(prev => ({ ...prev, [u.staffid]: Math.max(1, safePage - 1) }))}
                                                                                                    disabled={safePage <= 1}
                                                                                                    className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-600 text-xs font-medium hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                                                                                                >
                                                                                                    Prev
                                                                                                </button>
                                                                                                <div className="flex items-center gap-1 px-1">
                                                                                                    {Array.from({ length: totalPages }, (_, idx) => idx + 1)
                                                                                                        .filter(p => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
                                                                                                        .map((p, idx, arr) => {
                                                                                                            const prevP = arr[idx - 1];
                                                                                                            const showEllipsis = prevP && p - prevP > 1;
                                                                                                            return (
                                                                                                                <React.Fragment key={p}>
                                                                                                                    {showEllipsis && <span className="px-1 text-slate-400">...</span>}
                                                                                                                    <button
                                                                                                                        onClick={() => setChangeHistoryPage(prev => ({ ...prev, [u.staffid]: p }))}
                                                                                                                        className={`min-w-[28px] h-7 px-2 rounded text-xs font-semibold transition-colors ${
                                                                                                                            safePage === p
                                                                                                                                ? 'bg-slate-800 text-white shadow-2xs'
                                                                                                                                : 'bg-white border border-slate-300 text-slate-600 hover:bg-slate-100'
                                                                                                                        }`}
                                                                                                                    >
                                                                                                                        {p}
                                                                                                                    </button>
                                                                                                                </React.Fragment>
                                                                                                            );
                                                                                                        })}
                                                                                                </div>
                                                                                                <button
                                                                                                    onClick={() => setChangeHistoryPage(prev => ({ ...prev, [u.staffid]: Math.min(totalPages, safePage + 1) }))}
                                                                                                    disabled={safePage >= totalPages}
                                                                                                    className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-600 text-xs font-medium hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                                                                                                >
                                                                                                    Next
                                                                                                </button>
                                                                                            </div>
                                                                                        )}
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                        );
                                                                    })()}
                                                                </div>
                                                            )}

                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* Yearly History Hover Tooltip */}
            {historyTooltip.show && historyTooltip.events.length > 0 && (
                <div
                    ref={tooltipRef}
                    className="fixed z-[60] pointer-events-none bg-gray-900 text-white rounded-lg shadow-xl px-3 py-2 text-xs w-max max-w-[min(18rem,calc(100vw-1rem))] overflow-y-auto"
                    style={{
                        left: tooltipCoords.left,
                        top: tooltipCoords.top,
                        maxHeight: 'calc(100vh - 1rem)',
                        visibility: tooltipCoords.ready ? 'visible' : 'hidden'
                    }}
                >
                    <div className="font-semibold text-gray-200 mb-1.5 pb-1 border-b border-gray-700 whitespace-nowrap">
                        {historyTooltip.date && formatDateOnly(historyTooltip.date)}
                    </div>
                    <div className="space-y-2">
                        {historyTooltip.events.map((ev, idx) => {
                            const typeMeta = {
                                leave: { label: 'Leave', dot: 'bg-blue-400' },
                                on_duty: { label: 'On-Duty', dot: 'bg-purple-400' },
                                time_off: { label: 'Time-Off', dot: 'bg-amber-400' },
                                present: { label: 'Present', dot: 'bg-emerald-400' },
                                holiday: { label: 'Holiday', dot: 'bg-pink-400' }
                            }[ev.type] || { label: ev.type, dot: 'bg-gray-400' };
                            return (
                                <div key={idx}>
                                    <div className="flex items-start gap-1.5 font-semibold">
                                        <span className={`w-2 h-2 mt-1 shrink-0 rounded-full ${typeMeta.dot}`}></span>
                                        <span className="whitespace-nowrap">{typeMeta.label}</span>
                                        {ev.type === 'leave' && (ev.is_half_day === true || ev.is_half_day === 1) && (
                                            <span className="shrink-0 px-1 py-0.5 rounded bg-orange-400/20 text-orange-300 text-[10px] font-bold uppercase tracking-wide leading-none">Half Day</span>
                                        )}
                                        {ev.title && <span className="text-gray-300 font-normal break-words">· {ev.title}</span>}
                                    </div>
                                    <div className="text-gray-300 mt-0.5 pl-3.5 leading-snug break-words">
                                        {ev.reason ? ev.reason : <span className="italic text-gray-500">No reason provided</span>}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Edit Leave Types Modal */}
            {showLeaveModal && (
                <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center p-4 z-50">
                    <div className="bg-white rounded-lg shadow-xl max-w-3xl w-full max-h-[95vh] overflow-y-auto">
                        <div className="bg-gradient-to-r from-green-700 to-green-800 px-6 py-4">
                            <h2 className="text-2xl font-bold text-white">Edit Leave Types</h2>
                        </div>

                        <div className="p-6 space-y-4">
                            {leaveModalLoading ? (
                                <div className="flex items-center justify-center py-12">
                                    <ModernLoader size="md" message="Loading leave types..." />
                                </div>
                            ) : leaveModalError ? (
                                <div className="bg-red-50 border border-red-200 rounded p-3">
                                    <p className="text-red-800 text-sm font-medium flex items-center gap-1.5"><FiAlertTriangle className="w-4 h-4 shrink-0 text-red-600" /> {leaveModalError}</p>
                                </div>
                            ) : (
                                <>
                                    <div className="bg-green-50 border border-green-200 rounded-lg p-3 mb-4">
                                        <p className="text-sm text-green-800">
                                            <strong>Employee:</strong> {leaveModalUser?.firstname} {leaveModalUser?.lastname}
                                        </p>
                                    </div>

                                    <div className="overflow-x-auto border border-gray-200 rounded-lg">
                                        <table className="w-full">
                                            <thead>
                                                <tr className="bg-gray-50 border-b border-gray-200">
                                                    <th className="px-4 py-3 text-left text-sm font-medium text-gray-700">Leave Type</th>
                                                    <th className="px-4 py-3 text-center text-sm font-medium text-gray-700">Days Allowed</th>
                                                    <th className="px-4 py-3 text-center text-sm font-medium text-gray-700">Days Used</th>
                                                    <th className="px-4 py-3 text-center text-sm font-medium text-gray-700">Action</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {modalLeaveTypes.length === 0 ? (
                                                    <tr>
                                                        <td colSpan="4" className="text-center text-gray-400 py-6 text-sm">No leave types available.</td>
                                                    </tr>
                                                ) : modalLeaveTypes.map((lt, idx) => (
                                                    <tr key={lt.leave_type_id} className={`border-b border-gray-100 hover:bg-gray-50 transition-colors`}>
                                                        <td className="px-4 py-3 text-sm font-medium text-gray-800">{lt.name}</td>
                                                        <td className="px-4 py-3 text-center">
                                                            {lt.assigned ? (
                                                                <input
                                                                    type="number"
                                                                    min="0"
                                                                    value={lt.days_allowed}
                                                                    onChange={e => handleEditDaysAllowed(lt.leave_type_id, e.target.value)}
                                                                    className="w-24 px-3 py-2 text-base border border-gray-300 rounded-lg focus:outline-none focus:border-green-600"
                                                                    placeholder="0"
                                                                    autoFocus={lt.days_allowed === ''}
                                                                />
                                                            ) : (
                                                                <span className="text-gray-400 text-sm">-</span>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-3 text-center text-sm font-medium text-gray-700">{lt.days_used || 0}</td>
                                                        <td className="px-4 py-3 text-center">
                                                            {lt.assigned ? (
                                                                <button
                                                                    onClick={() => handleRemoveLeaveTypeFromUser(lt.leave_type_id)}
                                                                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
                                                                    title="Remove leave type"
                                                                >
                                                                    <FiTrash2 className="w-4 h-4" />
                                                                </button>
                                                            ) : (
                                                                <button
                                                                    onClick={() => handleAddLeaveTypeToUser(lt.leave_type_id)}
                                                                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-green-50 text-green-600 hover:bg-green-100 transition-colors"
                                                                    title="Add leave type"
                                                                >
                                                                    <FiPlus className="w-4 h-4" />
                                                                </button>
                                                            )}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>

                                    <div className="flex gap-3 pt-4">
                                        <button
                                            type="button"
                                            onClick={() => setShowLeaveModal(false)}
                                            disabled={leaveModalSaving}
                                            className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 font-medium transition-colors disabled:opacity-50"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleSaveLeaveTypes}
                                            disabled={leaveModalSaving}
                                            className="flex-1 px-4 py-2 bg-green-700 text-white rounded-lg hover:bg-green-800 font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                                        >
                                            {leaveModalSaving ? (
                                                <>
                                                    <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent"></div>
                                                    Saving...
                                                </>
                                            ) : (
                                                'Save Changes'
                                            )}
                                        </button>
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Add/Edit User Modal */}
            {showAddModal && (
                <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center p-4 z-50">
                    <div className="bg-white rounded-lg shadow-xl max-w-5xl w-full max-h-[95vh] overflow-y-auto">
                        <div className="bg-gradient-to-r from-blue-700 to-blue-800 px-6 py-4">
                            <h2 className="text-2xl font-bold text-white">{editingUserId ? 'Edit User' : 'Add New User'}</h2>
                        </div>

                        {showAuthInfo ? (
                            /* Authentication Information */
                            <div className="p-6 space-y-4">
                                <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                                    <div className="flex items-start">
                                        <div className="flex-shrink-0">
                                            <svg className="h-5 w-5 text-blue-400" fill="currentColor" viewBox="0 0 20 20">
                                                <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                                            </svg>
                                        </div>
                                        <div className="ml-3">
                                            <h3 className="text-xl font-bold text-blue-800">Authentication Managed by ABiS</h3>
                                            <div className="mt-2 text-lg text-blue-700">
                                                <p>User authentication and access management is handled through the ABiS application. Most users should have their accounts created and managed there.</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
                                    <div className="flex items-start">
                                        <div className="flex-shrink-0">
                                            <svg className="h-5 w-5 text-yellow-400" fill="currentColor" viewBox="0 0 20 20">
                                                <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                            </svg>
                                        </div>
                                        <div className="ml-3">
                                            <h3 className="text-xl font-bold text-yellow-800">Need WorkPulse Access Without ABiS?</h3>
                                            <div className="mt-2 text-lg text-yellow-700">
                                                <p>If a user needs access to WorkPulse but does not have login access in ABiS, you can create their account directly here.</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="flex justify-end space-x-3 pt-4">
                                    <button
                                        type="button"
                                        onClick={() => setShowAddModal(false)}
                                        className="px-6 py-3 border border-gray-300 rounded-md text-base font-semibold text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleProceedToCreate}
                                        className="px-6 py-3 bg-blue-600 border border-transparent rounded-md text-base font-semibold text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
                                    >
                                        Create Account Anyway
                                    </button>
                                </div>
                            </div>
                        ) : (
                            /* User Creation Form */
                            <form onSubmit={handleSubmitUser} className="p-6 space-y-4">
                                {formError && (
                                    <div className="bg-red-50 border border-red-200 rounded p-3">
                                        <p className="text-red-800 text-sm font-medium flex items-center gap-1.5"><FiAlertTriangle className="w-4 h-4 shrink-0 text-red-600" /> {formError}</p>
                                    </div>
                                )}

                                {editingUserFromPhp && (
                                    <div className="bg-amber-50 border border-amber-300 rounded-lg p-4">
                                        <div className="flex items-start gap-3">
                                            <div className="flex-shrink-0 text-amber-600 pt-0.5"><FiInfo className="w-6 h-6" /></div>
                                            <div>
                                                <h4 className="font-semibold text-amber-900 mb-1">User from ABiS System</h4>
                                                <p className="text-sm text-amber-800">
                                                    The <span className="font-bold">name and email</span> fields are managed through the ABiS application and cannot be edited here. To update this information, please edit the user profile in the ABiS system.
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                <div>
                                    <label className="block text-base font-medium text-gray-700 mb-1 flex items-center gap-2">
                                        First Name {!editingUserFromPhp && <span className="text-red-600 font-black text-lg ml-0.5 select-none">*</span>}
                                        {editingUserFromPhp && <span title="This user is from ABiS and cannot be edited" className="text-gray-400"><FiLock className="w-3.5 h-3.5 inline" /></span>}
                                    </label>
                                    <input
                                        type="text"
                                        name="firstname"
                                        value={formData.firstname}
                                        onChange={handleFormChange}
                                        placeholder="John"
                                        disabled={editingUserFromPhp}
                                        className={`w-full px-3 py-2 text-base border border-gray-300 rounded-lg focus:outline-none focus:border-blue-600 ${editingUserFromPhp ? 'bg-gray-100 cursor-not-allowed text-gray-500' : ''
                                            }`}
                                    />
                                </div>

                                <div>
                                    <label className="block text-base font-medium text-gray-700 mb-1 flex items-center gap-2">
                                        Last Name {!editingUserFromPhp && <span className="text-red-600 font-black text-lg ml-0.5 select-none">*</span>}
                                        {editingUserFromPhp && <span title="This user is from ABiS and cannot be edited" className="text-gray-400"><FiLock className="w-3.5 h-3.5 inline" /></span>}
                                    </label>
                                    <input
                                        type="text"
                                        name="lastname"
                                        value={formData.lastname}
                                        onChange={handleFormChange}
                                        placeholder="Doe"
                                        disabled={editingUserFromPhp}
                                        className={`w-full px-3 py-2 text-base border border-gray-300 rounded-lg focus:outline-none focus:border-blue-600 ${editingUserFromPhp ? 'bg-gray-100 cursor-not-allowed text-gray-500' : ''
                                            }`}
                                    />
                                </div>

                                <div>
                                    <label className="block text-base font-medium text-gray-700 mb-1 flex items-center gap-2">
                                        Email {!editingUserFromPhp && <span className="text-red-600 font-black text-lg ml-0.5 select-none">*</span>}
                                        {editingUserFromPhp && <span title="This user is from ABiS and cannot be edited" className="text-gray-400"><FiLock className="w-3.5 h-3.5 inline" /></span>}
                                    </label>
                                    <input
                                        type="email"
                                        name="email"
                                        value={formData.email}
                                        onChange={handleFormChange}
                                        placeholder="john@example.com"
                                        disabled={editingUserFromPhp}
                                        className={`w-full px-3 py-2 text-base border border-gray-300 rounded-lg focus:outline-none focus:border-blue-600 ${editingUserFromPhp ? 'bg-gray-100 cursor-not-allowed text-gray-500' : ''
                                            }`}
                                    />
                                </div>

                                <div>
                                    <label className="block text-base font-medium text-gray-700 mb-1 flex items-center gap-2">
                                        Secondary / Personal Email
                                        <span className="text-xs text-gray-400 font-normal ml-1">(Optional, for notifications)</span>
                                    </label>
                                    <input
                                        type="email"
                                        name="secondary_email"
                                        value={formData.secondary_email || ''}
                                        onChange={handleFormChange}
                                        placeholder="personal@example.com"
                                        className="w-full px-3 py-2 text-base border border-gray-300 rounded-lg focus:outline-none focus:border-blue-600"
                                    />
                                </div>

                                <div>
                                    <label className="block text-base font-medium text-gray-700 mb-1">Role <span className="text-red-600 font-black text-lg ml-0.5 select-none">*</span></label>
                                    <select
                                        name="role"
                                        value={formData.role}
                                        onChange={handleFormChange}
                                        className="w-full px-3 py-2 text-base border border-gray-300 rounded-lg focus:outline-none focus:border-blue-600"
                                    >
                                        <option value="">Select Role</option>
                                        {availableRoles
                                            .filter(role => {
                                                // Filter roles: show roles with equal or lower authority (same or higher hierarchy_level)
                                                // Super Admin (level 0) can see all roles
                                                const currentUserLevel = getHierarchyLevel(user.role);
                                                if (currentUserLevel === 0) return true;
                                                // Show roles with same or lower authority (hierarchy_level >= currentUserLevel)
                                                return role.hierarchy_level >= currentUserLevel;
                                            })
                                            .map((role) => (
                                                <option key={role.id} value={String(role.id)}>
                                                    {role.display_name || role.name}
                                                </option>
                                            ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-base font-medium text-gray-700 mb-1">Gender <span className="text-red-600 font-black text-lg ml-0.5 select-none">*</span></label>
                                    <select
                                        name="gender"
                                        value={formData.gender}
                                        onChange={handleFormChange}
                                        className="w-full px-3 py-2 text-base border border-gray-300 rounded-lg focus:outline-none focus:border-blue-600"
                                    >
                                        <option value="">Select Gender</option>
                                        <option value="Male">Male</option>
                                        <option value="Female">Female</option>
                                        <option value="Transgender">Transgender</option>
                                    </select>
                                </div>

                                {/* Reporting Manager Selection - Always shown, mandatory */}
                                <div>
                                    <label className="block text-base font-medium text-gray-700 mb-1">
                                        {getApproverLabel()} <span className="text-red-500">*</span>
                                    </label>
                                    <select
                                        name="approving_manager_id"
                                        value={formData.approving_manager_id}
                                        onChange={handleFormChange}
                                        required
                                            className="w-full px-3 py-2 text-base border border-gray-300 rounded-lg focus:outline-none focus:border-blue-600"
                                        >
                                            <option value="">Select Reporting Manager</option>
                                            {(() => {
                                                const combined = [...users, ...managersAndAdmins];
                                                const targetRoleId = parseInt(formData.role);
                                                const targetLevel = getHierarchyLevel(targetRoleId);

                                                // Deduplicate users
                                                const unique = combined.filter((user, index, self) =>
                                                    index === self.findIndex(u => (u.staffid || u.id) === (user.staffid || user.id))
                                                );

                                                // Filter to show only eligible reporting managers
                                                const filtered = unique.filter(u => {
                                                    const userId = u.staffid || u.id;
                                                    const userRoleId = u.role;
                                                    const userLevel = getHierarchyLevel(userRoleId);

                                                    // Don't show the user being edited
                                                    if (editingUserId && userId === editingUserId) return false;

                                                    // Treat undefined as active (backend already filters for active users)
                                                    const isActive = u.active === 1 || u.active === undefined;
                                                    if (!isActive) return false;

                                                    // Special rule for Employee role (typically highest hierarchy level)
                                                    // Employees can only report UP to higher authority, not to peers
                                                    // Other roles can report to same level or higher authority
                                                    const isEmployeeLevel = targetLevel >= 4; // Employee is usually level 4 or higher

                                                    if (isEmployeeLevel) {
                                                        // Employees: only show higher authority (no peers)
                                                        return userLevel < targetLevel;
                                                    } else {
                                                        // Other roles: show same level or higher authority
                                                        return userLevel <= targetLevel;
                                                    }
                                                });

                                                return filtered
                                                    .sort((a, b) => {
                                                        const levelA = getHierarchyLevel(a.role);
                                                        const levelB = getHierarchyLevel(b.role);
                                                        if (levelA !== levelB) return levelA - levelB;
                                                        return `${a.firstname} ${a.lastname}`.localeCompare(`${b.firstname} ${b.lastname}`);
                                                    })
                                                    .map((approver) => (
                                                        <option key={approver.staffid} value={approver.staffid}>
                                                            {approver.firstname} {approver.lastname} ({getRoleName(approver.role)})
                                                        </option>
                                                    ));
                                            })()}
                                        </select>
                                        {formError && formError.includes('Reporting Manager') && (
                                            <p className="text-xs text-red-600 mt-1 flex items-center gap-1"><FiAlertTriangle className="w-3.5 h-3.5 shrink-0" /> This field is required</p>
                                        )}
                                    </div>

                                {/* Work Mode Selection */}
                                <div>
                                    <label className="block text-base font-medium text-gray-700 mb-1.5">
                                        Work Mode <span className="text-red-600 font-black text-lg ml-0.5 select-none">*</span>
                                    </label>
                                    <div className="grid grid-cols-3 gap-3">
                                        {[
                                            { value: 'Office', label: 'Office', desc: 'In Office', icon: <LuBuilding2 className="w-5 h-5" /> },
                                            { value: 'Work from home', label: 'Work from home', desc: 'Remote', icon: <LuHouse className="w-5 h-5" /> },
                                            { value: 'Hybrid', label: 'Hybrid', desc: 'Office & Remote', icon: <LuBriefcase className="w-5 h-5" /> }
                                        ].map((mode) => {
                                            const currentMode = (formData.work_mode === 'Regular' ? 'Office' : formData.work_mode) || 'Office';
                                            const isSelected = currentMode === mode.value;
                                            return (
                                                <button
                                                    key={mode.value}
                                                    type="button"
                                                    onClick={() => setFormData(prev => ({ ...prev, work_mode: mode.value }))}
                                                    className={`flex flex-col items-center justify-center p-3 rounded-xl border text-center transition-all ${
                                                        isSelected
                                                            ? 'border-blue-600 bg-blue-50/70 text-blue-900 shadow-sm ring-2 ring-blue-500/20'
                                                            : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:bg-gray-50'
                                                    }`}
                                                >
                                                    <div className={`p-2 rounded-lg mb-1.5 ${isSelected ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-500'}`}>
                                                        {mode.icon}
                                                    </div>
                                                    <span className="text-xs font-bold leading-tight">{mode.label}</span>
                                                    <span className="text-[10px] text-gray-400 mt-0.5">{mode.desc}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* Hybrid In-Office Days Multi-Select (Monday to Saturday) */}
                                {formData.work_mode === 'Hybrid' && (
                                    <div className="bg-indigo-50/50 border border-indigo-100 rounded-xl p-4 space-y-3">
                                        <div className="flex items-center justify-between flex-wrap gap-2">
                                            <div>
                                                <label className="block text-xs font-black text-indigo-950 uppercase tracking-wider">
                                                    In-Office Days (Monday to Saturday) <span className="text-red-500">*</span>
                                                </label>
                                                <p className="text-[11px] text-gray-500">
                                                    Select the days employee should be coming to office
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-1.5 text-xs">
                                                <button
                                                    type="button"
                                                    onClick={selectMonToFri}
                                                    className="px-2 py-0.5 rounded text-[11px] font-semibold bg-white border border-indigo-200 text-indigo-700 hover:bg-indigo-50 transition-colors"
                                                >
                                                    Mon - Fri
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={selectAllDays}
                                                    className="px-2 py-0.5 rounded text-[11px] font-semibold bg-white border border-indigo-200 text-indigo-700 hover:bg-indigo-50 transition-colors"
                                                >
                                                    Mon - Sat
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={clearDays}
                                                    className="px-2 py-0.5 rounded text-[11px] font-semibold bg-white border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
                                                >
                                                    Clear
                                                </button>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                                            {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((day) => {
                                                const isSelected = (formData.hybrid_office_days || []).includes(day);
                                                return (
                                                    <button
                                                        key={day}
                                                        type="button"
                                                        onClick={() => toggleHybridDay(day)}
                                                        className={`px-2 py-2 rounded-lg text-xs font-bold border transition-all flex flex-col items-center justify-center gap-1 ${
                                                            isSelected
                                                                ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                                                                : 'bg-white border-gray-200 text-gray-700 hover:border-blue-300 hover:bg-blue-50/30'
                                                        }`}
                                                    >
                                                        <span>{day.slice(0, 3)}</span>
                                                        <span className="text-[9px] font-normal opacity-80">{day}</span>
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        {(!formData.hybrid_office_days || formData.hybrid_office_days.length === 0) ? (
                                            <p className="text-xs text-rose-500 font-semibold flex items-center gap-1">
                                                <FiAlertTriangle className="w-3.5 h-3.5" /> Please select at least one day in week.
                                            </p>
                                        ) : (
                                            <p className="text-xs text-indigo-900 font-medium">
                                                Office days ({formData.hybrid_office_days.length} days/week): <span className="font-bold">{formData.hybrid_office_days.join(', ')}</span>
                                            </p>
                                        )}
                                    </div>
                                )}

                                {/* Employment Type Selection */}
                                <div className="mt-4">
                                    <label className="block text-base font-medium text-gray-700 mb-1.5">
                                        Employment Type <span className="text-red-600 font-black text-lg ml-0.5 select-none">*</span>
                                    </label>
                                    <div className="grid grid-cols-2 gap-3">
                                        {[
                                            { value: 'Full-time', label: 'Full Time', desc: 'Standard full-time employment' },
                                            { value: 'Part-time', label: 'Part Time', desc: 'Flexible / reduced schedule' }
                                        ].map((type) => {
                                            const currentType = formData.employment_type || 'Full-time';
                                            const isSelected = currentType === type.value;
                                            return (
                                                <button
                                                    key={type.value}
                                                    type="button"
                                                    onClick={() => setFormData(prev => ({ ...prev, employment_type: type.value }))}
                                                    className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition-all ${
                                                        isSelected
                                                            ? 'border-purple-600 bg-purple-50/70 text-purple-900 shadow-sm ring-2 ring-purple-500/20'
                                                            : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:bg-gray-50'
                                                    }`}
                                                >
                                                    <div className={`p-2 rounded-lg ${isSelected ? 'bg-purple-600 text-white' : 'bg-gray-100 text-gray-500'}`}>
                                                        <LuClock className="w-4 h-4" />
                                                    </div>
                                                    <div>
                                                        <span className="text-xs font-bold block">{type.label}</span>
                                                        <span className="text-[10px] text-gray-400 block">{type.desc}</span>
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* Only show password fields for new users */}
                                {!editingUserId && (
                                    <>
                                        <div>
                                            <label className="block text-base font-medium text-gray-700 mb-1">Password <span className="text-red-600 font-black text-lg ml-0.5 select-none">*</span></label>
                                            <input
                                                type="password"
                                                name="password"
                                                value={formData.password}
                                                onChange={handleFormChange}
                                                placeholder="••••••••"
                                                className="w-full px-3 py-2 text-base border border-gray-300 rounded-lg focus:outline-none focus:border-blue-600"
                                            />
                                            <p className="text-xs text-gray-500 mt-1">Minimum 6 characters</p>
                                        </div>

                                        <div>
                                            <label className="block text-base font-medium text-gray-700 mb-1">Confirm Password <span className="text-red-600 font-black text-lg ml-0.5 select-none">*</span></label>
                                            <input
                                                type="password"
                                                name="confirmPassword"
                                                value={formData.confirmPassword}
                                                onChange={handleFormChange}
                                                placeholder="••••••••"
                                                className="w-full px-3 py-2 text-base border border-gray-300 rounded-lg focus:outline-none focus:border-blue-600"
                                            />
                                        </div>
                                    </>
                                )}

                                <div className="flex gap-3 pt-4">
                                    <button
                                        type="button"
                                        onClick={handleCloseModal}
                                        disabled={submitting}
                                        className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 font-medium transition-colors disabled:opacity-50"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={submitting}
                                        className="flex-1 px-4 py-2 bg-blue-700 text-white rounded-lg hover:bg-blue-800 font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                                    >
                                        {submitting ? (
                                            <>
                                                <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent"></div>
                                                {editingUserId ? 'Saving...' : 'Creating...'}
                                            </>
                                        ) : (
                                            editingUserId ? 'Save Changes' : 'Create User'
                                        )}
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </div>
            )}

            {/* Confirmation Modal */}
            {confirmationModal.show && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
                    <div className="bg-white rounded-lg shadow-2xl max-w-sm w-full transform transition-all scale-100">
                        <div className="p-6">
                            <div className="flex items-center justify-center w-12 h-12 mx-auto bg-blue-100 rounded-full mb-4">
                                <svg className="w-6 h-6 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                                </svg>
                            </div>
                            <h3 className="text-lg font-bold text-center text-gray-900 mb-2">{confirmationModal.title}</h3>
                            <p className="text-sm text-center text-gray-500 mb-6">{confirmationModal.message}</p>
                            <div className="flex gap-3 justify-center">
                                <button
                                    onClick={closeConfirmationModal}
                                    className="px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 font-medium transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={confirmAction}
                                    className={`px-4 py-2 text-white rounded-lg font-medium shadow-sm transition-colors ${confirmationModal.confirmButtonColor}`}
                                >
                                    {confirmationModal.confirmText}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Password Reset Modal */}
            {showPasswordResetModal && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
                    <div className="bg-white rounded-lg shadow-xl max-w-md w-full">
                        <div className="bg-gradient-to-r from-amber-600 to-amber-700 px-6 py-4">
                            <h2 className="text-xl font-bold text-white flex items-center gap-2"><FiKey className="w-5 h-5" /> Reset Password</h2>
                        </div>

                        <form onSubmit={handleResetPasswordSubmit} className="p-6 space-y-4">
                            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 mb-4">
                                <p className="text-sm text-blue-800">
                                    <strong>User:</strong> {resetPasswordData.userName}
                                </p>
                            </div>

                            {resetPasswordError && (
                                <div className="bg-red-50 border border-red-200 rounded p-3">
                                    <p className="text-red-800 text-sm font-medium flex items-center gap-1.5"><FiAlertTriangle className="w-4 h-4 shrink-0 text-red-600" /> {resetPasswordError}</p>
                                </div>
                            )}

                            <div>
                                <div className="flex justify-between items-center mb-1">
                                    <label className="block text-sm font-medium text-gray-700">New Password <span className="text-red-600 font-black text-lg ml-0.5 select-none">*</span></label>
                                    <button
                                        type="button"
                                        onClick={generateAndSetPassword}
                                        className="text-xs font-bold text-amber-600 hover:text-amber-700 transition flex items-center gap-1 bg-amber-50 hover:bg-amber-100/80 px-2 py-1 rounded-md"
                                    >
                                        <LuSparkles className="w-3.5 h-3.5" /> Auto-Generate
                                    </button>
                                </div>
                                <input
                                    type="password"
                                    value={resetPasswordData.newPassword}
                                    onChange={(e) => setResetPasswordData({ ...resetPasswordData, newPassword: e.target.value })}
                                    placeholder="Enter new password"
                                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-amber-600"
                                />
                                {resetPasswordData.newPassword && (
                                    <div className="mt-2 p-2.5 bg-amber-50/50 border border-amber-200/60 rounded-lg flex items-center justify-between animate-fade-in">
                                        <span className="text-xs font-semibold text-amber-800">Generated: <code className="text-xs font-mono font-black select-all bg-white px-1.5 py-0.5 border border-amber-200 rounded">{resetPasswordData.newPassword}</code></span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                navigator.clipboard.writeText(resetPasswordData.newPassword);
                                                toast.success('Password copied to clipboard!');
                                            }}
                                            className="text-[10px] font-bold text-amber-600 bg-white border border-amber-200 hover:bg-amber-50 px-2 py-1 rounded transition-colors"
                                        >
                                            Copy
                                        </button>
                                    </div>
                                )}
                                <p className="text-xs text-gray-500 mt-1">Minimum 6 characters</p>
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Confirm Password <span className="text-red-600 font-black text-lg ml-0.5 select-none">*</span></label>
                                <input
                                    type="password"
                                    value={resetPasswordData.confirmPassword}
                                    onChange={(e) => setResetPasswordData({ ...resetPasswordData, confirmPassword: e.target.value })}
                                    placeholder="Confirm new password"
                                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-amber-600"
                                />
                            </div>

                            <div className="flex gap-3 pt-4">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowPasswordResetModal(false);
                                        setResetPasswordData({ userId: null, userName: '', newPassword: '', confirmPassword: '' });
                                        setResetPasswordError(null);
                                    }}
                                    className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 font-medium transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={resettingPassword}
                                    className="flex-1 px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                                >
                                    {resettingPassword ? (
                                        <>
                                            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                                            <span>Resetting...</span>
                                        </>
                                    ) : (
                                        'Reset Password'
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Success Notification Modal */}
            {showSuccessNotification && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full transform scale-100 transition-all p-6 text-center">
                        <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
                            <svg className="w-8 h-8 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                            </svg>
                        </div>
                        <h3 className="text-xl font-bold text-gray-900 mb-2">Success!</h3>
                        <p className="text-gray-600 mb-6">{successMessage}</p>
                        <button
                            onClick={() => setShowSuccessNotification(false)}
                            className="w-full py-2.5 bg-green-600 text-white rounded-lg font-medium hover:bg-green-700 transition-colors"
                        >
                            OK
                        </button>
                    </div>
                </div>
            )}

            {/* Full Screen Chart Modal */}
            {fullScreenChart && (
                <div className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 z-[70]">
                    <div className="bg-white rounded-lg shadow-2xl w-full h-full max-w-7xl max-h-[90vh] flex flex-col">
                        {/* Header */}
                        <div className="flex items-center justify-between p-6 border-b border-gray-200">
                            <div className="flex items-center gap-3">
                                <span className="w-2 h-6 bg-purple-600 rounded-full"></span>
                                <div>
                                    <h2 className="text-xl font-bold text-gray-900">Organization Structure</h2>
                                    <p className="text-sm text-gray-600">{fullScreenChart.user.firstname} {fullScreenChart.user.lastname}</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-3">
                                {/* Zoom Control Panel */}
                                <div className="flex items-center gap-2 bg-gray-100 rounded-lg p-2">
                                    {/* Minus Button */}
                                    <button
                                        onClick={handleZoomOut}
                                        disabled={chartZoom <= 0.5}
                                        className="p-1.5 text-gray-600 hover:bg-white disabled:opacity-50 disabled:cursor-not-allowed rounded transition-colors"
                                        title="Zoom out"
                                    >
                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM13 10H7" />
                                        </svg>
                                    </button>

                                    {/* Zoom Slider */}
                                    <input
                                        type="range"
                                        min="0.5"
                                        max="10"
                                        step="0.1"
                                        value={chartZoom}
                                        onChange={(e) => setChartZoom(parseFloat(e.target.value))}
                                        className="w-24 h-2 bg-gray-300 rounded-lg appearance-none cursor-pointer slider"
                                        title="Drag to zoom"
                                    />

                                    {/* Plus Button */}
                                    <button
                                        onClick={handleZoomIn}
                                        disabled={chartZoom >= 10}
                                        className="p-1.5 text-gray-600 hover:bg-white disabled:opacity-50 disabled:cursor-not-allowed rounded transition-colors"
                                        title="Zoom in"
                                    >
                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v6m3-3H7" />
                                        </svg>
                                    </button>

                                    {/* Zoom Percentage */}
                                    <span className="text-xs font-medium text-gray-700 min-w-[45px] text-center">{Math.round(chartZoom * 100)}%</span>

                                    <div className="w-px h-6 bg-gray-300"></div>

                                    {/* Preset Zoom Buttons */}
                                    <div className="flex items-center gap-0.5">
                                        {[0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 7.5, 10].map((zoom) => (
                                            <button
                                                key={zoom}
                                                onClick={() => setChartZoom(zoom)}
                                                className={`px-2 py-1 text-xs font-medium rounded transition-colors ${Math.abs(chartZoom - zoom) < 0.05
                                                    ? 'bg-blue-600 text-white'
                                                    : 'text-gray-600 hover:bg-white'
                                                    }`}
                                                title={`Zoom ${Math.round(zoom * 100)}%`}
                                            >
                                                {Math.round(zoom * 100)}%
                                            </button>
                                        ))}
                                    </div>

                                    <div className="w-px h-6 bg-gray-300"></div>

                                    {/* Reset Button */}
                                    <button
                                        onClick={handleResetZoom}
                                        className="px-2 py-1 text-xs font-medium text-gray-600 hover:bg-white rounded transition-colors"
                                        title="Reset zoom to 100%"
                                    >
                                        Reset
                                    </button>
                                </div>
                                <button
                                    onClick={handleCloseFullScreen}
                                    className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                                    title="Close full screen"
                                >
                                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                    </svg>
                                </button>
                            </div>
                        </div>

                        {/* Chart Container */}
                        <div className="flex-1 p-6 overflow-hidden">
                            <div
                                className="w-full h-full min-h-[600px] bg-gray-50 rounded-lg border border-gray-200 flex items-center justify-center"
                                style={{
                                    cursor: chartZoom > 1.2 ? (isDragging ? 'grabbing' : 'grab') : 'default',
                                    overflow: 'hidden'
                                }}
                                onMouseDown={handleChartMouseDown}
                                onMouseMove={handleChartMouseMove}
                                onMouseUp={handleChartMouseUp}
                                onMouseLeave={handleChartMouseUp}
                            >
                                <div
                                    style={{
                                        transform: `translate(${panX}px, ${panY}px) scale(${chartZoom})`,
                                        transformOrigin: 'center center',
                                        transition: isDragging ? 'none' : 'transform 0.2s ease-out'
                                    }}
                                >
                                    <MermaidChart
                                        chart={fullScreenChart.chart}
                                        uniqueId={fullScreenChart.uniqueId}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <style>{`
                @keyframes dropdown-in {
                    from { opacity: 0; transform: translateY(-6px) scale(0.97); }
                    to   { opacity: 1; transform: translateY(0)   scale(1); }
                }
                .animate-dropdown {
                    animation: dropdown-in 0.15s ease-out forwards;
                }
            `}</style>
        </div>
    );
}

export default Users;
