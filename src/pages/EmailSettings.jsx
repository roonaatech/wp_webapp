import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import { FiSave, FiSend, FiEdit2, FiInfo } from 'react-icons/fi';
import API_BASE_URL from '../config/api.config';
import ModernLoader from '../components/ModernLoader';
import { fetchRoles, getRoleById } from '../utils/roleUtils';

// Syntax Highlighting
import Editor from 'react-simple-code-editor';
import Prism from 'prismjs';
import 'prismjs/components/prism-markup'; // For HTML support
import 'prismjs/themes/prism.css'; // Standard light theme

export default function EmailSettings() {
    const navigate = useNavigate();
    const [permissionChecked, setPermissionChecked] = useState(false);
    const [hasPermission, setHasPermission] = useState(false);
    const [activeTab, setActiveTab] = useState('config');
    const [loading, setLoading] = useState(false);
    const user = JSON.parse(localStorage.getItem('user') || '{}');

    // Config State
    const [config, setConfig] = useState({
        provider_type: 'SMTP',
        host: '',
        port: 587,
        secure: false,
        auth_user: '',
        auth_pass: '',
        from_name: 'WorkPulse',
        from_email: ''
    });

    // Test Email State
    const [testEmail, setTestEmail] = useState('');
    const [testLoading, setTestLoading] = useState(false);
    const [testError, setTestError] = useState(null);

    // Templates State
    const [templates, setTemplates] = useState([]);
    const [editingTemplate, setEditingTemplate] = useState(null);
    const [editMode, setEditMode] = useState('edit'); // 'edit' or 'preview'

    const PREVIEW_DATA = {
        firstname: 'John',
        lastname: 'Doe',
        name: 'John Doe',
        days: '3',
        department: 'Engineering',
        start_date: '2026-02-01',
        end_date: '2026-02-03',
        reason: 'Family event',
        status: 'Approved',
        type: 'Sick Leave',
        staffid: '1234',
        manager_name: 'Jane Smith',
        applied_at: '2026-01-25',
        approver_name: 'Jane Smith',
        description: 'Testing the email template preview system.',
        year: '2027',
        employee_name: 'John Doe',
        first_name: 'John',
        employee_email: 'john.doe@example.com',
        previous_manager_name: 'Robert Brown',
        new_manager_name: 'Jane Smith',
        changed_by: 'HR Admin',
        effective_date: 'Jan 01, 2027'
    };

    const getPreviewHtml = (body) => {
        let html = body || '';
        Object.keys(PREVIEW_DATA).forEach(key => {
            const regex = new RegExp(`{{${key}}}`, 'g');
            html = html.replace(regex, PREVIEW_DATA[key]);
        });
        return html;
    };

    // Check permission first
    useEffect(() => {
        const checkPermission = async () => {
            try {
                await fetchRoles(true);
                const role = getRoleById(user.role);
                const canManage = role?.can_manage_email_settings === true;
                if (!canManage) {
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

    useEffect(() => {
        if (hasPermission) {
            fetchConfig();
            fetchTemplates();
        }
    }, [hasPermission]);

    const fetchConfig = async () => {
        setLoading(true);
        try {
            const token = localStorage.getItem('token');
            const response = await axios.get(`${API_BASE_URL}/api/email/config`, {
                headers: { 'x-access-token': token }
            });
            if (response.data) {
                setConfig(response.data);
            }
        } catch (err) {
            console.error('Error fetching email config:', err);
        } finally {
            setLoading(false);
        }
    };

    const fetchTemplates = async () => {
        setLoading(true);
        try {
            const token = localStorage.getItem('token');
            const response = await axios.get(`${API_BASE_URL}/api/email/templates`, {
                headers: { 'x-access-token': token }
            });
            setTemplates(response.data);
        } catch (err) {
            console.error('Error fetching templates:', err);
        } finally {
            setLoading(false);
        }
    };

    const handleToggleStatus = async (template) => {
        try {
            const token = localStorage.getItem('token');
            const updatedStatus = !template.is_active;
            await axios.put(`${API_BASE_URL}/api/email/templates/${template.id}`, { ...template, is_active: updatedStatus }, {
                headers: { 'x-access-token': token }
            });
            toast.success(`Template ${updatedStatus ? 'enabled' : 'disabled'} successfully`);
            fetchTemplates();
        } catch (err) {
            console.error('Error updating template status:', err);
            toast.error('Failed to update status');
        }
    };

    const handleConfigChange = (e) => {
        const { name, value, type, checked } = e.target;
        setConfig(prev => ({
            ...prev,
            [name]: type === 'checkbox' ? checked : value
        }));
    };

    const saveConfig = async (e) => {
        e.preventDefault();
        setLoading(true);
        try {
            const token = localStorage.getItem('token');
            await axios.post(`${API_BASE_URL}/api/email/config`, config, {
                headers: { 'x-access-token': token }
            });
            toast.success('Email configuration saved successfully');
        } catch (err) {
            console.error('Error saving config:', err);
            const msg = err.response?.data?.message || 'Failed to save configuration';
            toast.error(msg);
        } finally {
            setLoading(false);
        }
    };

    const sendTestEmail = async () => {
        if (!testEmail) return toast.error('Please enter an email address');

        setTestLoading(true);
        setTestError(null); // Clear previous errors
        try {
            const token = localStorage.getItem('token');
            await axios.post(`${API_BASE_URL}/api/email/test`, { to: testEmail }, {
                headers: { 'x-access-token': token }
            });
            toast.success('Test email sent successfully');
        } catch (err) {
            console.error('Error sending test email:', err);
            const msg = err.response?.data?.message || 'Failed to send test email';
            const details = err.response?.data?.error || err.message;

            toast.error(msg);
            setTestError(typeof details === 'object' ? JSON.stringify(details, null, 2) : details);
        } finally {
            setTestLoading(false);
        }
    };

    const handleTemplateUpdate = async (e) => {
        e.preventDefault();
        try {
            const token = localStorage.getItem('token');
            await axios.put(`${API_BASE_URL}/api/email/templates/${editingTemplate.id}`, editingTemplate, {
                headers: { 'x-access-token': token }
            });
            toast.success('Template updated successfully');
            setEditingTemplate(null);
            fetchTemplates();
        } catch (err) {
            console.error('Error updating template:', err);
            toast.error('Failed to update template');
        }
    };

    // Show loading while checking permissions
    if (!permissionChecked) {
        return (
            <div className="flex items-center justify-center min-h-screen">
                <ModernLoader />
            </div>
        );
    }

    // Don't render if no permission
    if (!hasPermission) {
        return null;
    }

    return (
        <div className="p-6">

            {/* Tabs */}
            <div className="flex border-b border-gray-200 mb-6 sticky top-0 bg-gray-50 z-10 transition-all duration-300">
                <button
                    className={`px-6 py-3 font-medium text-sm transition-colors ${activeTab === 'config'
                        ? 'border-b-2 border-blue-600 text-blue-600'
                        : 'text-gray-500 hover:text-gray-700'
                        }`}
                    onClick={() => setActiveTab('config')}
                >
                    Configuration
                </button>
                <button
                    className={`px-6 py-3 font-medium text-sm transition-colors ${activeTab === 'templates'
                        ? 'border-b-2 border-blue-600 text-blue-600'
                        : 'text-gray-500 hover:text-gray-700'
                        }`}
                    onClick={() => setActiveTab('templates')}
                >
                    Email Templates
                </button>
            </div>

            <div className="relative min-h-[400px]">
                {loading && (
                    <ModernLoader size="container" message="Fetching email settings..." />
                )}

            {activeTab === 'config' ? (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                    {/* Configuration Form */}
                    <div className="bg-white rounded-lg shadow p-6">
                        <h2 className="text-xl font-semibold mb-4">SMTP Settings</h2>
                        <form onSubmit={saveConfig} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Host</label>
                                <input
                                    type="text"
                                    name="host"
                                    value={config.host || ''}
                                    onChange={handleConfigChange}
                                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                                    placeholder="smtp.example.com"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Port</label>
                                    <input
                                        type="number"
                                        name="port"
                                        value={config.port || ''}
                                        onChange={handleConfigChange}
                                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                                        placeholder="587"
                                    />
                                </div>
                                <div className="flex items-center pt-6">
                                    <input
                                        type="checkbox"
                                        id="secure"
                                        name="secure"
                                        checked={config.secure || false}
                                        onChange={handleConfigChange}
                                        className="w-4 h-4 rounded accent-blue-700"
                                    />
                                    <label htmlFor="secure" className="ml-2 text-sm text-gray-700">
                                        Secure (SSL/TLS)
                                    </label>
                                </div>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Auth User</label>
                                <input
                                    type="text"
                                    name="auth_user"
                                    value={config.auth_user || ''}
                                    onChange={handleConfigChange}
                                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Auth Password</label>
                                <input
                                    type="password"
                                    name="auth_pass"
                                    value={config.auth_pass || ''}
                                    onChange={handleConfigChange}
                                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                                />
                            </div>
                            <hr className="my-4" />
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">From Name</label>
                                    <input
                                        type="text"
                                        name="from_name"
                                        value={config.from_name || ''}
                                        onChange={handleConfigChange}
                                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">From Email</label>
                                    <input
                                        type="email"
                                        name="from_email"
                                        value={config.from_email || ''}
                                        onChange={handleConfigChange}
                                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                                    />
                                </div>
                            </div>

                            <div className="pt-4">
                                <button
                                    type="submit"
                                    disabled={loading}
                                    className="flex items-center gap-2 px-6 py-2 bg-blue-700 text-white rounded-lg hover:bg-blue-800 transition disabled:opacity-50"
                                >
                                    <FiSave />
                                    {loading ? 'Saving...' : 'Save Configuration'}
                                </button>
                            </div>
                        </form>
                    </div>

                    {/* Test Email Section */}
                    <div className="bg-white rounded-lg shadow p-6 h-fit">
                        <h2 className="text-xl font-semibold mb-4">Test Configuration</h2>
                        <div className="space-y-4">
                            <p className="text-gray-600 text-sm">
                                Enter an email address to verify your SMTP settings. Ensure you have saved your configuration first.
                            </p>
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Recipient Email</label>
                                <input
                                    type="email"
                                    value={testEmail}
                                    onChange={(e) => setTestEmail(e.target.value)}
                                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                                    placeholder="you@example.com"
                                />
                            </div>
                            <button
                                onClick={sendTestEmail}
                                disabled={testLoading}
                                className="flex items-center gap-2 px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition disabled:opacity-50"
                            >
                                <FiSend />
                                {testLoading ? 'Sending...' : 'Send Test Email'}
                            </button>

                            {testError && (
                                <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg">
                                    <p className="text-sm font-bold text-red-800 mb-1">Error Details:</p>
                                    <pre className="text-xs text-red-700 whitespace-pre-wrap overflow-auto max-h-40 font-mono">
                                        {testError}
                                    </pre>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            ) : (
                <div className="space-y-6">
                    {!editingTemplate ? (
                        <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
                            <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                    <thead className="bg-[#1e1b4b] text-white">
                                        <tr>
                                            <th className="px-6 py-3.5 text-[10px] font-black uppercase tracking-widest">Template Name</th>
                                            <th className="px-6 py-3.5 text-[10px] font-black uppercase tracking-widest">Slug</th>
                                            <th className="px-6 py-3.5 text-[10px] font-black uppercase tracking-widest">Subject</th>
                                            <th className="px-6 py-3.5 text-[10px] font-black uppercase tracking-widest">CC Manager</th>
                                            <th className="px-6 py-3.5 text-[10px] font-black uppercase tracking-widest">Status</th>
                                            <th className="px-6 py-3.5 text-[10px] font-black uppercase tracking-widest text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {templates.length > 0 ? (() => {
                                            const GROUP_META = [
                                                { id: 'leave', label: 'Leave', badge: 'bg-blue-100 text-blue-800 border-blue-200', bar: 'bg-blue-500' },
                                                { id: 'timeoff', label: 'Time-Off', badge: 'bg-teal-100 text-teal-800 border-teal-200', bar: 'bg-teal-500' },
                                                { id: 'onduty', label: 'On-Duty', badge: 'bg-purple-100 text-purple-800 border-purple-200', bar: 'bg-purple-500' },
                                                { id: 'celebrations', label: 'Celebrations & Wishes', badge: 'bg-pink-100 text-pink-800 border-pink-200', bar: 'bg-pink-500' },
                                                { id: 'onboarding', label: 'Onboarding & Accounts', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200', bar: 'bg-emerald-500' },
                                                { id: 'attendance', label: 'Attendance & Reminders', badge: 'bg-amber-100 text-amber-800 border-amber-200', bar: 'bg-amber-500' },
                                                { id: 'other', label: 'Other', badge: 'bg-slate-200 text-slate-700 border-slate-300', bar: 'bg-slate-500' }
                                            ];
                                            const getGroupId = (tpl) => {
                                                const s = (tpl.slug || '').toLowerCase();
                                                if (s.startsWith('leave_') || s.includes('leave')) return 'leave';
                                                if (s.startsWith('timeoff_') || s.startsWith('time_off') || s.includes('timeoff') || s.includes('time_off')) return 'timeoff';
                                                if (s.startsWith('onduty_') || s.startsWith('on_duty') || s.includes('onduty') || s.includes('on_duty')) return 'onduty';
                                                if (s.includes('birthday') || s.includes('anniversary') || s.includes('new_year') || s.includes('rollover')) return 'celebrations';
                                                if (s.includes('onboard') || s.includes('welcome') || s.includes('password') || s.includes('invite') || s.includes('account') || s.includes('verify') || s.includes('manager_changed')) return 'onboarding';
                                                if (s.includes('attendance') || s.includes('reminder') || s.includes('digest')) return 'attendance';
                                                return 'other';
                                            };
                                            const grouped = {};
                                            templates.forEach((tpl) => {
                                                const gid = getGroupId(tpl);
                                                if (!grouped[gid]) grouped[gid] = [];
                                                grouped[gid].push(tpl);
                                            });
                                            return GROUP_META.filter(g => grouped[g.id]?.length).map(group => (
                                                <React.Fragment key={group.id}>
                                                    <tr className="bg-slate-50/90 border-t border-slate-200">
                                                        <td colSpan={6} className="px-6 py-2.5">
                                                            <div className="flex items-center gap-2.5">
                                                                <span className={`w-1 h-4 rounded-full ${group.bar}`}></span>
                                                                <span className="text-xs font-black uppercase tracking-wider text-slate-800">{group.label}</span>
                                                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${group.badge}`}>
                                                                    {grouped[group.id].length}
                                                                </span>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                    {grouped[group.id].map(template => (
                                                        <tr key={template.id} className="hover:bg-slate-50/80 transition-colors">
                                                            <td className="px-6 py-4">
                                                                <span className="font-semibold text-sm text-gray-900">{template.name}</span>
                                                            </td>
                                                            <td className="px-6 py-4">
                                                                <span className="text-xs text-gray-500 font-mono bg-gray-100 px-2 py-1 rounded">{template.slug}</span>
                                                            </td>
                                                            <td className="px-6 py-4 max-w-xs">
                                                                <p className="text-sm text-gray-600 truncate" title={template.subject}>{template.subject}</p>
                                                            </td>
                                                            <td className="px-6 py-4">
                                                                <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${template.cc_manager ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-gray-100 text-gray-500'}`}>
                                                                    {template.cc_manager ? 'Yes' : 'No'}
                                                                </span>
                                                            </td>
                                                            <td className="px-6 py-4">
                                                                <div className="flex items-center gap-2.5">
                                                                    <label className="relative inline-flex items-center cursor-pointer">
                                                                        <input
                                                                            type="checkbox"
                                                                            className="sr-only peer"
                                                                            checked={template.is_active}
                                                                            onChange={() => handleToggleStatus(template)}
                                                                        />
                                                                        <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-blue-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
                                                                    </label>
                                                                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${template.is_active ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                                                                        {template.is_active ? 'Active' : 'Inactive'}
                                                                    </span>
                                                                </div>
                                                            </td>
                                                            <td className="px-6 py-4 text-right">
                                                                <button
                                                                    onClick={() => setEditingTemplate(template)}
                                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition cursor-pointer"
                                                                    title="Edit Template"
                                                                >
                                                                    <FiEdit2 size={14} />
                                                                    Edit
                                                                </button>
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </React.Fragment>
                                            ));
                                        })() : (
                                            <tr>
                                                <td colSpan={6} className="px-6 py-10 text-center text-sm text-gray-500">
                                                    No email templates found.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    ) : (
                        <div className="bg-white rounded-lg shadow p-6">
                            <div className="flex justify-between items-center mb-6">
                                <h2 className="text-xl font-bold">Edit Template: {editingTemplate.name}</h2>
                                <button
                                    onClick={() => setEditingTemplate(null)}
                                    className="text-gray-500 hover:text-gray-700"
                                >
                                    Back to List
                                </button>
                            </div>
                            <form onSubmit={handleTemplateUpdate} className="space-y-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Subject</label>
                                    <input
                                        type="text"
                                        value={editingTemplate.subject}
                                        onChange={(e) => setEditingTemplate({ ...editingTemplate, subject: e.target.value })}
                                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                                    />
                                </div>

                                <div className="bg-gray-50 p-4 rounded-lg border border-gray-200">
                                    <div className="flex items-center gap-3">
                                        <input
                                            type="checkbox"
                                            id="cc_manager"
                                            checked={editingTemplate.cc_manager || false}
                                            onChange={(e) => setEditingTemplate({ ...editingTemplate, cc_manager: e.target.checked })}
                                            className="w-4 h-4 rounded accent-blue-700"
                                        />
                                        <label htmlFor="cc_manager" className="text-sm font-medium text-gray-700">
                                            CC Manager on this email
                                        </label>
                                    </div>
                                    <p className="text-xs text-gray-500 mt-2 ml-7">
                                        When enabled, the manager will be CC'd when this email is sent to the employee.
                                    </p>
                                </div>

                                <div>
                                    <div className="flex items-center justify-between mb-2">
                                        <label className="block text-sm font-medium text-gray-700">Body (HTML)</label>
                                        <div className="flex bg-gray-100 rounded-lg p-1">
                                            <button
                                                type="button"
                                                onClick={() => setEditMode('edit')}
                                                className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${editMode === 'edit' ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                                            >
                                                EDIT
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setEditMode('preview')}
                                                className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${editMode === 'preview' ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                                            >
                                                PREVIEW
                                            </button>
                                        </div>
                                    </div>

                                    {editMode === 'edit' ? (
                                        <div className="border border-gray-300 rounded-lg overflow-hidden bg-white focus-within:ring-2 focus-within:ring-blue-700">
                                            <Editor
                                                value={editingTemplate.body}
                                                onValueChange={code => setEditingTemplate({ ...editingTemplate, body: code })}
                                                highlight={code => Prism.highlight(code, Prism.languages.markup, 'markup')}
                                                padding={20}
                                                style={{
                                                    fontFamily: '"Fira code", "Fira Mono", monospace',
                                                    fontSize: 14,
                                                    minHeight: '400px',
                                                }}
                                                className="outline-none"
                                            />
                                        </div>
                                    ) : (
                                        <div className="w-full border border-gray-300 rounded-lg overflow-hidden bg-gray-50">
                                            <div className="bg-white p-6 min-h-[400px] overflow-auto shadow-inner">
                                                <div
                                                    className="preview-content"
                                                    dangerouslySetInnerHTML={{ __html: getPreviewHtml(editingTemplate.body) }}
                                                />
                                            </div>
                                            <div className="bg-blue-50 px-4 py-2 border-t border-gray-200 text-[10px] text-blue-600 font-medium uppercase tracking-wider">
                                                Visual Rendering Preview (Placeholders Filled with Sample Data)
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {editingTemplate.variables_hint && (
                                    <div className="bg-blue-50 p-4 rounded-lg flex gap-3 items-start">
                                        <FiInfo className="text-blue-600 mt-1 shrink-0" />
                                        <div>
                                            <p className="text-sm font-bold text-blue-800">Available Variables</p>
                                            <p className="text-sm text-blue-700 mt-1">
                                                Use these variables in your subject or body: <br />
                                                <code className="bg-blue-100 px-2 py-0.5 rounded text-blue-900 break-all">
                                                    {editingTemplate.variables_hint.split(',').map(v => `{{${v.trim()}}}`).join(', ')}
                                                </code>
                                            </p>
                                        </div>
                                    </div>
                                )}

                                <div className="pt-4 flex gap-3">
                                    <button
                                        type="submit"
                                        className="px-6 py-2 bg-blue-700 text-white rounded-lg hover:bg-blue-800 transition">
                                        Save Changes
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setEditingTemplate(null)}
                                        className="px-6 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition"
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </form>
                        </div>
                    )}
                </div>
            )}
            </div>
        </div>
    );
}
