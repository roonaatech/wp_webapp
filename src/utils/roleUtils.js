/**
 * Role Utilities - Dynamic role management based on database roles
 * All role checks should use these utilities instead of hardcoded role IDs
 */

import axios from 'axios';
import API_BASE_URL from '../config/api.config';

// Cache for roles data
let rolesCache = null;
let rolesCacheTime = null;
const CACHE_DURATION = 5 * 60 * 1000; // 5 minutes

/**
 * Fetch all roles from the API
 * Uses caching to avoid excessive API calls
 */
export const fetchRoles = async (forceRefresh = false) => {
    const now = Date.now();

    // Return cached data if still valid
    if (!forceRefresh && rolesCache && rolesCacheTime && (now - rolesCacheTime < CACHE_DURATION)) {
        return rolesCache;
    }

    try {
        const token = localStorage.getItem('token');
        if (!token) return rolesCache || [];

        const response = await axios.get(`${API_BASE_URL}/api/roles`, {
            headers: { 'x-access-token': token }
        });

        rolesCache = response.data;
        rolesCacheTime = now;

        // Also store in localStorage for initial load before API call
        localStorage.setItem('cachedRoles', JSON.stringify(rolesCache));

        return rolesCache;
    } catch (error) {
        console.error('Error fetching roles:', error);
        // Try to get from localStorage cache
        const cached = localStorage.getItem('cachedRoles');
        if (cached) {
            rolesCache = JSON.parse(cached);
            return rolesCache;
        }
        return [];
    }
};

/**
 * Get roles from cache (synchronous, for immediate use)
 * Falls back to localStorage cache if memory cache is empty
 */
export const getCachedRoles = () => {
    if (rolesCache) return rolesCache;

    const cached = localStorage.getItem('cachedRoles');
    if (cached) {
        rolesCache = JSON.parse(cached);
        return rolesCache;
    }

    return [];
};

/**
 * Get role by ID
 */
export const getRoleById = (roleId) => {
    if (!roleId) return null;
    const roles = getCachedRoles();
    if (typeof roleId === 'object') {
        const id = roleId.id || roleId.roleId || roleId.role;
        if (id) {
            const found = roles.find(r => r.id === parseInt(id));
            if (found) return found;
        }
        return roleId;
    }
    const numId = parseInt(roleId, 10);
    if (!isNaN(numId)) {
        const found = roles.find(r => r.id === numId);
        if (found) return found;
    }
    if (typeof roleId === 'string') {
        const foundByName = roles.find(r => r.name === roleId || r.name?.toLowerCase() === roleId.toLowerCase());
        if (foundByName) return foundByName;
    }
    return null;
};

/**
 * Get role display name by ID
 */
export const getRoleDisplayName = (roleId) => {
    if (roleId === null || roleId === undefined) {
        return 'Pending Role Assignment';
    }
    const role = getRoleById(roleId);
    if (role) {
        return role.display_name || role.name;
    }
    return 'Pending Role Assignment';
};

/**
 * Check if a role has permission to access the webapp
 * Uses the explicit can_access_webapp permission field
 */
export const canAccessWebApp = (roleId) => {
    // Self-service employees awaiting role assignment by HR have basic web app access
    if (roleId === null || roleId === undefined) {
        return true;
    }

    const role = getRoleById(roleId);

    if (!role) {
        return false;
    }

    // If role is inactive, deny access
    if (role.active === false) {
        return false;
    }

    // Use the explicit can_access_webapp permission
    // Strict check - no fallbacks
    const hasAccess = role.can_access_webapp == true;

    return hasAccess;
};

/**
 * Check if a role has permission to view dashboard items
 * If false, the dashboard will be displayed completely blank
 */
export const canViewDashboard = (roleId) => {
    const role = getRoleById(roleId);

    if (!role) {
        return false;
    }

    if (role.active === false) {
        return false;
    }

    // Strict role permission check - respect the toggle state for all roles
    return role.can_view_dashboard === true ||
           role.can_view_dashboard === 1 ||
           role.can_view_dashboard === 'true';
};

/**
 * Check if user has admin-level permissions
 * Based on can_manage_users permission being 'subordinates' or 'all'
 */
export const hasAdminPermission = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_users === 'all';
};

/**
 * Check if user can manage leave types (global permission - boolean)
 */
export const canManageLeaveTypes = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_leave_types == true;
};

/**
 * Check if user can manage holidays (global permission - boolean)
 */
export const canManageHolidays = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_holidays == true;
};

/**
 * Check if user can manage onboarding processes (global permission - boolean)
 */
export const canManageOnboarding = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_onboarding == true;
};

/**
 * Check if user can manage manual attendance regularization (global permission - boolean)
 */
export const canManageManualAttendance = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_manual_attendance == true;
};


/**
 * Check if user can approve leave requests (any level - subordinates or all)
 */
export const canApproveLeave = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_approve_leave === 'subordinates' || role.can_approve_leave === 'all';
};

/**
 * Check if user can approve leave for all users
 */
export const canApproveLeaveAll = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_approve_leave === 'all';
};

/**
 * Check if user can approve on-duty requests (any level - subordinates or all)
 */
export const canApproveOnDuty = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_approve_onduty === 'subordinates' || role.can_approve_onduty === 'all';
};

/**
 * Check if user can approve on-duty for all users
 */
export const canApproveOnDutyAll = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_approve_onduty === 'all';
};

/**
 * Check if user can approve time-off requests (any level - subordinates or all)
 */
export const canApproveTimeOff = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_approve_timeoff === 'subordinates' || role.can_approve_timeoff === 'all';
};

/**
 * Check if user can approve time-off for all users
 */
export const canApproveTimeOffAll = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_approve_timeoff === 'all';
};

/**
 * Check if user can view reports (any level - subordinates or all)
 */
export const canViewReports = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_view_reports === 'subordinates' || role.can_view_reports === 'all';
};

/**
 * Check if user can view reports for all users
 */
export const canViewReportsAll = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_view_reports === 'all';
};

/**
 * Check if user can manage users (any level - subordinates or all)
 */
export const canManageUsers = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_users === 'subordinates' || role.can_manage_users === 'all';
};

/**
 * Check if user can manage all users
 */
export const canManageUsersAll = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_users === 'all';
};

/**
 * Check if user can view users (any level - subordinates or all)
 * This is view-only access without edit/manage capabilities
 */
export const canViewUsers = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_view_users === 'subordinates' || role.can_view_users === 'all';
};

/**
 * Check if user can view all users
 */
export const canViewUsersAll = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_view_users === 'all';
};

/**
 * Check if user has any access to users page (manage or view)
 */
export const canAccessUsersPage = (roleId) => {
    return canManageUsers(roleId) || canViewUsers(roleId);
};

/**
 * Check if user can view staff change history (any level - subordinates or all)
 */
export const canViewChangeHistoryAny = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_view_change_history === 'subordinates' || role.can_view_change_history === 'all';
};

/**
 * Check if user can view staff change history for all users
 */
export const canViewChangeHistoryAll = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_view_change_history === 'all';
};

/**
 * Check if user can view staff change history for a specific target user
 */
export const canViewChangeHistory = (roleId, targetUser = null, currentUserId = null) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    if (role.can_view_change_history === 'all') {
        return true;
    }
    if (role.can_view_change_history === 'subordinates') {
        if (!targetUser || !currentUserId) return true;
        const targetId = targetUser.staffid || targetUser.id;
        const currId = currentUserId;
        return targetId === currId || targetUser.approving_manager_id === currId;
    }
    return false;
};

/**
 * Check if user can manage active on-duty records (any level - subordinates or all)
 */
export const canManageActiveOnDuty = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_active_onduty === 'subordinates' || role.can_manage_active_onduty === 'all';
};

/**
 * Check if user can manage all active on-duty records
 */
export const canManageActiveOnDutyAll = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_active_onduty === 'all';
};

/**
 * Check if user can manage schedule (any level - subordinates or all)
 */
export const canManageSchedule = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_schedule === 'subordinates' || role.can_manage_schedule === 'all';
};

/**
 * Check if user can manage schedule for all users
 */
export const canManageScheduleAll = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_schedule === 'all';
};

/**
 * Check if user can view activities (any level - subordinates or all)
 */
export const canViewActivities = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_view_activities === 'subordinates' || role.can_view_activities === 'all';
};

/**
 * Check if user can view activities for all users
 */
export const canViewActivitiesAll = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_view_activities === 'all';
};

/**
 * Get permission level for a specific permission
 * Returns: 'none', 'subordinates', or 'all'
 */
export const getPermissionLevel = (roleId, permissionName) => {
    const role = getRoleById(roleId);
    if (!role) return 'none';
    return role[permissionName] || 'none';
};

/**
 * Check if user can manage roles (global permission - boolean)
 */
export const canManageRoles = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_roles == true;
};

/**
 * Check if user can manage service accounts (global permission - boolean)
 */
export const canManageServiceAccounts = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_service_accounts === true;
};

/**
 * Check if user can manage email settings (global permission - boolean)
 */
export const canManageEmailSettings = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_email_settings == true;
};

/**
 * Check if user can manage cron jobs and view cron audit logs (global permission - boolean)
 */
export const canManageCrons = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_crons == true;
};

/**
 * Check if user can manage App Distribution (upload, edit release notes, visibility, history, delete)
 */
export const canManageAppDistribution = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_app_distribution == true;
};

/**
 * Check if user can manage system settings (enum: none/all)
 */
export const canManageSystemSettings = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_system_settings === 'all';
};

/**
 * Check if user can manage module configuration (global permission - boolean)
 */
export const canManageModules = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_manage_modules === true || role.can_manage_modules === 1 || role.can_manage_modules === 'true';
};

/**
 * Check if user can access the kiosk attendance scanner terminal (global permission - boolean)
 * Strictly requires can_access_attendance_portal / can_access_kiosk permission to be enabled.
 */
export const canAccessAttendancePortal = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_access_attendance_portal === true ||
           role.can_access_attendance_portal === 1 ||
           role.can_access_attendance_portal === 'true' ||
           role.can_access_kiosk === true ||
           role.can_access_kiosk === 1 ||
           role.can_access_kiosk === 'true';
};

/**
 * Alias for canAccessAttendancePortal
 */
export const canAccessKiosk = canAccessAttendancePortal;

/**
 * Check if user can view attendance report (any level - subordinates or all)
 */
export const canViewAttendanceReport = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_view_attendance_report === 'subordinates' || role.can_view_attendance_report === 'all';
};

/**
 * Check if user can view attendance report for all users
 */
export const canViewAttendanceReportAll = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_view_attendance_report === 'all';
};

/**
 * Check if user can edit attendance records (any level - subordinates or all)
 */
export const canEditAttendance = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    if (role.can_edit_attendance !== undefined && role.can_edit_attendance !== null) {
        return role.can_edit_attendance === 'subordinates' || role.can_edit_attendance === 'all';
    }
    return role.can_manage_attendance === 'subordinates' || role.can_manage_attendance === 'all';
};

/**
 * Check if user can edit attendance records for all users
 */
export const canEditAttendanceAll = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    if (role.can_edit_attendance !== undefined && role.can_edit_attendance !== null) {
        return role.can_edit_attendance === 'all';
    }
    return role.can_manage_attendance === 'all';
};

/**
 * Check if user can delete attendance records (any level - subordinates or all)
 */
export const canDeleteAttendance = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    if (role.can_delete_attendance !== undefined && role.can_delete_attendance !== null) {
        return role.can_delete_attendance === 'subordinates' || role.can_delete_attendance === 'all';
    }
    return role.can_manage_attendance === 'subordinates' || role.can_manage_attendance === 'all';
};

/**
 * Check if user can delete attendance records for all users
 */
export const canDeleteAttendanceAll = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    if (role.can_delete_attendance !== undefined && role.can_delete_attendance !== null) {
        return role.can_delete_attendance === 'all';
    }
    return role.can_manage_attendance === 'all';
};

/**
 * Check if user can edit/delete attendance records (any level - subordinates or all)
 */
export const canManageAttendance = (roleId) => {
    return canEditAttendance(roleId) || canDeleteAttendance(roleId);
};

/**
 * Check if user can edit/delete attendance records for all users
 */
export const canManageAttendanceAll = (roleId) => {
    return canEditAttendanceAll(roleId) || canDeleteAttendanceAll(roleId);
};


/**
 * Check if a user is "self-service only" - i.e. has NO management/admin/approval permissions.
 * These users should be directed to the My Requests page instead of the full dashboard.
 * Returns true if the user has NONE of the management permissions.
 */
export const isSelfServiceOnly = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return true; // If role not found, treat as self-service

    // Check all management/admin permissions
    const hasAnyManagement =
        role.can_manage_users === 'subordinates' || role.can_manage_users === 'all' ||
        role.can_view_users === 'subordinates' || role.can_view_users === 'all' ||
        role.can_approve_leave === 'subordinates' || role.can_approve_leave === 'all' ||
        role.can_approve_onduty === 'subordinates' || role.can_approve_onduty === 'all' ||
        role.can_approve_timeoff === 'subordinates' || role.can_approve_timeoff === 'all' ||
        role.can_view_reports === 'subordinates' || role.can_view_reports === 'all' ||
        role.can_manage_active_onduty === 'subordinates' || role.can_manage_active_onduty === 'all' ||
        role.can_manage_schedule === 'subordinates' || role.can_manage_schedule === 'all' ||
        role.can_view_activities === 'subordinates' || role.can_view_activities === 'all' ||
        role.can_manage_leave_types == true ||
        role.can_manage_holidays == true ||
        role.can_manage_roles == true ||
        role.can_manage_email_settings == true ||
        role.can_manage_system_settings === 'all' ||
        role.can_view_attendance_report === 'subordinates' || role.can_view_attendance_report === 'all' ||
        role.can_manage_attendance === 'subordinates' || role.can_manage_attendance === 'all' ||
        role.can_edit_attendance === 'subordinates' || role.can_edit_attendance === 'all' ||
        role.can_delete_attendance === 'subordinates' || role.can_delete_attendance === 'all';

    return !hasAnyManagement;
};

/**
 * Get hierarchy level for a role (lower = higher authority)
 */
export const getHierarchyLevel = (roleId) => {
    const role = getRoleById(roleId);
    return role ? role.hierarchy_level : 999;
};

/**
 * Check if a role is Super Admin in hierarchy (hierarchy_level === 0)
 */
export const isSuperAdmin = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    if (role.hierarchy_level === 0) return true;
    const name = (role.name || role.display_name || '').toLowerCase().replace(/[\s_-]/g, '');
    return name === 'superadmin';
};

/**
 * Check if a role is Admin or above in hierarchy (hierarchy_level <= 1: Super Admin or Admin)
 */
export const isAdminOrAbove = (roleId) => {
    const level = getHierarchyLevel(roleId);
    return level <= 1;
};

/**
 * Check if user can view staff birthdays (global permission - boolean)
 */
export const canViewBirthdays = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_view_birthdays == true;
};

/**
 * Check if user can view staff work anniversaries (global permission - boolean)
 */
export const canViewAnniversaries = (roleId) => {
    const role = getRoleById(roleId);
    if (!role) return false;
    return role.can_view_anniversaries == true;
};

/**
 * Check if roleA is higher in hierarchy than roleB
 * (i.e., roleA can approve/manage roleB)
 */
export const isHigherRole = (roleIdA, roleIdB) => {
    const levelA = getHierarchyLevel(roleIdA);
    const levelB = getHierarchyLevel(roleIdB);
    return levelA < levelB;
};

/**
 * Get all roles that can approve a given role
 * (roles with equal or lower hierarchy_level)
 */
export const getApproverRoles = (roleId) => {
    const roles = getCachedRoles();
    const targetLevel = getHierarchyLevel(roleId);

    return roles.filter(r =>
        r.hierarchy_level <= targetLevel &&
        (r.can_approve_leave !== 'none' || r.can_approve_onduty !== 'none' || r.can_approve_timeoff !== 'none')
    );
};

/**
 * Check if a user (by their role) can be an approver for another role
 */
export const canBeApproverFor = (approverRoleId, targetRoleId) => {
    const approverLevel = getHierarchyLevel(approverRoleId);
    const targetLevel = getHierarchyLevel(targetRoleId);
    const approverRole = getRoleById(approverRoleId);

    console.log('canBeApproverFor check:', {
        approverRoleId,
        targetRoleId,
        approverLevel,
        targetLevel,
        approverRole: approverRole ? { name: approverRole.name, can_approve_leave: approverRole.can_approve_leave, can_approve_onduty: approverRole.can_approve_onduty, can_approve_timeoff: approverRole.can_approve_timeoff } : null
    });

    // Approver must have equal or higher authority (lower or same level number) and approval permissions
    // e.g., Admin (level 1) can approve Leader (level 2), and Leader can also approve another Leader
    // For enum permissions, check if they're not 'none'
    const hasApprovalPermission = approverRole &&
        (approverRole.can_approve_leave !== 'none' || approverRole.can_approve_onduty !== 'none' || approverRole.can_approve_timeoff !== 'none');

    return approverLevel <= targetLevel && hasApprovalPermission;
};

/**
 * Check if a role needs an approving manager
 * A role needs an approver if there's at least one role with equal or higher authority that can approve
 */
export const needsApprover = (roleId) => {
    const roles = getCachedRoles();
    const targetLevel = getHierarchyLevel(roleId);

    // Check if there's any role with equal or higher authority (lower or same level) that can approve
    return roles.some(r =>
        r.hierarchy_level <= targetLevel &&
        (r.can_approve_leave !== 'none' || r.can_approve_onduty !== 'none' || r.can_approve_timeoff !== 'none')
    );
};

/**
 * Get label for the approver/reporting manager field
 */
export const getApproverLabel = () => {
    // Always return a simple, consistent label
    // The dropdown already shows role names next to each person
    return 'Reporting Manager';
};

/**
 * Get role color based on hierarchy level
 */
export const getRoleColor = (roleId) => {
    if (roleId === null || roleId === undefined) return 'bg-amber-50 text-amber-700 border border-amber-200';
    const role = getRoleById(roleId);
    if (!role) return 'bg-gray-50 text-gray-700';

    // Color based on hierarchy level
    if (role.hierarchy_level === 0) return 'bg-purple-50 text-purple-700'; // Super Admin
    if (role.hierarchy_level === 1) return 'bg-red-50 text-red-700';       // Admin
    if (role.hierarchy_level === 2) return 'bg-blue-50 text-blue-700';      // HR/Second level
    if (role.hierarchy_level === 3) return 'bg-green-50 text-green-700';    // Manager/Supervisor
    if (role.hierarchy_level === 4) return 'bg-yellow-50 text-yellow-700';  // Employee
    return 'bg-gray-50 text-gray-700';                                       // Other levels
};

/**
 * Clear roles cache (useful after role updates)
 */
export const clearRolesCache = () => {
    rolesCache = null;
    rolesCacheTime = null;
    try {
        localStorage.removeItem('cachedRoles');
    } catch (e) {
        console.error('Error clearing cachedRoles from localStorage:', e);
    }
};

export default {
    fetchRoles,
    getCachedRoles,
    getRoleById,
    getRoleDisplayName,
    canAccessWebApp,
    canViewDashboard,
    hasAdminPermission,
    canManageLeaveTypes,
    canManageHolidays,
    canManageOnboarding,
    canManageManualAttendance,
    canApproveLeave,
    canApproveOnDuty,
    canApproveTimeOff,
    canManageSystemSettings,
    canManageModules,
    canViewReports,
    canManageUsers,
    canViewUsers,
    canViewChangeHistory,
    canViewChangeHistoryAny,
    canViewChangeHistoryAll,
    canAccessUsersPage,
    canAccessAttendancePortal,
    canAccessKiosk,
    canViewAttendanceReport,
    canViewAttendanceReportAll,
    canManageAttendance,
    canManageAttendanceAll,
    canEditAttendance,
    canEditAttendanceAll,
    canDeleteAttendance,
    canDeleteAttendanceAll,
    getHierarchyLevel,
    isAdminOrAbove,
    canViewBirthdays,
    canViewAnniversaries,
    isHigherRole,
    getApproverRoles,
    canBeApproverFor,
    getRoleColor,
    clearRolesCache
};
