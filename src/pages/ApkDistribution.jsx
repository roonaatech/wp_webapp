/* eslint-disable react-hooks/exhaustive-deps */
import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { readApkVersion } from '../utils/apkVersionReader';
import toast from 'react-hot-toast';
import API_BASE_URL from '../config/api.config';
import BrandLogo from '../components/BrandLogo';
import { LuDownload, LuUpload, LuTrash2, LuEye, LuEyeOff, LuSmartphone, LuHistory, LuClock } from "react-icons/lu";
import { canManageAppDistribution, fetchRoles } from '../utils/roleUtils';
import { QRCodeCanvas as QRCode } from 'qrcode.react';
import { formatInTimezone } from '../utils/timezone.util';


const compareVersions = (v1, v2) => {
    if (!v1 || !v2) return 0;
    const parseVersion = (v) => {
        const [versionPart, buildPart] = String(v).trim().split('+');
        return {
            version: (versionPart || '0').trim(),
            build: buildPart ? parseInt(buildPart.trim(), 10) : 0
        };
    };

    const parsed1 = parseVersion(v1);
    const parsed2 = parseVersion(v2);

    const parts1 = parsed1.version.split('.').map(n => parseInt(n, 10) || 0);
    const parts2 = parsed2.version.split('.').map(n => parseInt(n, 10) || 0);

    const maxLength = Math.max(parts1.length, parts2.length);
    while (parts1.length < maxLength) parts1.push(0);
    while (parts2.length < maxLength) parts2.push(0);

    for (let i = 0; i < maxLength; i++) {
        if (parts1[i] > parts2[i]) return 1;
        if (parts1[i] < parts2[i]) return -1;
    }

    if (parsed1.build > parsed2.build) return 1;
    if (parsed1.build < parsed2.build) return -1;

    return 0;
};

const ApkDistribution = () => {
    const [latestApk, setLatestApk] = useState(null);
    const [apkList, setApkList] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isUploading, setIsUploading] = useState(false);
    const [downloadingId, setDownloadingId] = useState(null);
    const [downloadProgress, setDownloadProgress] = useState(0);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleting, setDeleting] = useState(false);

    // Tab state for QR code toggle
    const [activeQrTab, setActiveQrTab] = useState('download'); // 'download' | 'web'

    // Auth state
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    const token = localStorage.getItem('token');
    const [canManageApk, setCanManageApk] = useState(() => canManageAppDistribution(user.role));

    // Form state
    const [file, setFile] = useState(null);
    const [version, setVersion] = useState('');
    const [releaseNotes, setReleaseNotes] = useState('');
    const [isVisible, setIsVisible] = useState(true);
    const [isParsingApk, setIsParsingApk] = useState(false);
    const [versionAutoDetected, setVersionAutoDetected] = useState(false);
    const [duplicateVersionModal, setDuplicateVersionModal] = useState({ show: false, version: '' });
    const [lowerVersionModal, setLowerVersionModal] = useState({ show: false, version: '', currentLatest: '' });
    const [parseError, setParseError] = useState(null);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [currentPage, setCurrentPage] = useState(1);
    const [pagination, setPagination] = useState(null);
    const [allVersions, setAllVersions] = useState([]); // For duplicate check

    // Edit release notes state
    const [isEditingReleaseNotes, setIsEditingReleaseNotes] = useState(false);
    const [editedReleaseNotes, setEditedReleaseNotes] = useState('');
    const [isSavingReleaseNotes, setIsSavingReleaseNotes] = useState(false);

    // QR Token state — short-lived token for secure QR code sharing
    const [qrToken, setQrToken] = useState(null);
    const [qrUser, setQrUser] = useState(null);
    const [qrLoading, setQrLoading] = useState(false);
    const [qrExpiresAt, setQrExpiresAt] = useState(null);
    const [qrCountdown, setQrCountdown] = useState(0);

    const [, setSettingsVersion] = useState(0);

    useEffect(() => {
        const init = async () => {
            let allowed = canManageAppDistribution(user.role);
            if (token) {
                try {
                    await fetchRoles(true);
                    allowed = canManageAppDistribution(user.role);
                } catch {
                    // keep cached role result
                }
            }
            setCanManageApk(allowed);
            fetchData(1, allowed);
        };
        init();
    }, []);

    useEffect(() => {
        const onSettingsLoaded = () => setSettingsVersion(v => v + 1);
        window.addEventListener('settingsLoaded', onSettingsLoaded);
        return () => window.removeEventListener('settingsLoaded', onSettingsLoaded);
    }, []);

    // Generate a fresh short-lived QR token whenever 'My Requests' tab is selected
    const generateQRToken = async () => {
        if (!token) return;
        setQrLoading(true);
        try {
            const res = await axios.post(`${API_BASE_URL}/api/auth/generate-qr-token`, {}, {
                headers: { 'x-access-token': token }
            });
            if (res.data.success) {
                setQrToken(res.data.qrToken);
                setQrUser(JSON.stringify(res.data.user));
                const expiresAt = Date.now() + (res.data.expiresIn * 1000);
                setQrExpiresAt(expiresAt);
                setQrCountdown(res.data.expiresIn);
            }
        } catch (err) {
            console.error('Failed to generate QR token:', err);
            toast.error('Failed to generate QR code. Please try again.');
        } finally {
            setQrLoading(false);
        }
    };

    // Auto-generate QR token when switching to 'web' tab
    useEffect(() => {
        if (activeQrTab === 'web' && token) {
            generateQRToken();
        }
    }, [activeQrTab]);

    // Countdown timer for QR token expiry + auto-refresh
    useEffect(() => {
        if (!qrExpiresAt) return;
        const interval = setInterval(() => {
            const remaining = Math.max(0, Math.floor((qrExpiresAt - Date.now()) / 1000));
            setQrCountdown(remaining);
            if (remaining <= 0) {
                // Auto-refresh the QR token
                if (activeQrTab === 'web') {
                    generateQRToken();
                }
            }
        }, 1000);
        return () => clearInterval(interval);
    }, [qrExpiresAt, activeQrTab]);

    const fetchData = async (page = 1, canManageOverride = null) => {
        const allowManage = canManageOverride !== null ? canManageOverride : canManageApk;
        setIsLoading(true);
        try {
            const headers = token ? { 'x-access-token': token } : {};

            // Fetch latest APK
            try {
                const latestRes = await axios.get(`${API_BASE_URL}/api/apk/latest`, { headers });
                setLatestApk(latestRes.data);
            } catch (err) {
                if (err.response && err.response.status !== 404) {
                    console.error("Error fetching latest APK", err);
                } else {
                    setLatestApk(null);
                }
            }

            // Fetch list only if user has App Distribution management permission
            if (allowManage && token) {
                const listRes = await axios.get(`${API_BASE_URL}/api/apk/list?page=${page}&limit=5`, { headers });
                setApkList(listRes.data.data || []);
                setPagination(listRes.data.pagination || null);

                // Fetch all versions for duplicate check (just versions, no pagination)
                const allRes = await axios.get(`${API_BASE_URL}/api/apk/list?limit=1000`, { headers });
                setAllVersions(allRes.data.data || []);
            }
        } catch (err) {
            console.error(err);
        } finally {
            setIsLoading(false);
        }
    };

    // Parse APK with retry logic
    const parseApkWithRetry = async (fileToUpload, retries = 2) => {
        for (let attempt = 0; attempt <= retries; attempt++) {
            try {
                // Create fresh FormData for each attempt to avoid ERR_UPLOAD_FILE_CHANGED
                const formData = new FormData();
                formData.append('file', fileToUpload);

                const response = await axios.post(`${API_BASE_URL}/api/apk/parse`, formData, {
                    headers: {
                        'x-access-token': token,
                        'Content-Type': 'multipart/form-data'
                    },
                    // This uploads the whole APK, so allow time proportional to its size (5s per MB, min 60s)
                    timeout: Math.max(60000, Math.ceil(fileToUpload.size / (1024 * 1024)) * 5000)
                });
                return response;
            } catch (err) {
                console.error(`APK parse attempt ${attempt + 1} failed:`, err.message);
                if (attempt === retries) {
                    throw err;
                }
                // Wait before retry (exponential backoff)
                await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
            }
        }
    };

    const handleFileChange = async (e) => {
        const selectedFile = e.target.files[0];
        if (!selectedFile) {
            setFile(null);
            return;
        }

        // Validate file size (warn if over 50MB)
        const fileSizeMB = selectedFile.size / (1024 * 1024);
        if (fileSizeMB > 100) {
            toast.error("File is too large (over 100MB). Please use a smaller APK.");
            return;
        }

        setFile(selectedFile);
        setVersionAutoDetected(false);
        setParseError(null);

        // Read the version from the APK in the browser (no upload needed). Only fall back
        // to uploading it to the server parser if the browser cannot read it.
        setIsParsingApk(true);

        try {
            let apkInfo = null;
            try {
                const local = await readApkVersion(selectedFile);
                if (local.versionName) {
                    apkInfo = { version: local.versionName, versionCode: local.versionCode };
                }
            } catch (localErr) {
                console.warn("Could not read APK version in the browser, falling back to the server:", localErr);
            }

            if (!apkInfo) {
                const response = await parseApkWithRetry(selectedFile);
                if (response.data.success && response.data.version) {
                    apkInfo = { version: response.data.version, versionCode: response.data.versionCode };
                }
            }

            if (apkInfo) {
                // Combine version and build number (e.g., "1.3.0+7")
                const fullVersion = apkInfo.versionCode
                    ? `${apkInfo.version}+${apkInfo.versionCode}`
                    : apkInfo.version;

                // Check if this version already exists (check all versions, not just current page)
                const existingVersion = allVersions.find(apk => apk.version === fullVersion);

                if (existingVersion) {
                    setDuplicateVersionModal({ show: true, version: fullVersion });
                    setVersion('');
                    setVersionAutoDetected(false);
                    // Reset file input
                    const fileInput = document.getElementById('apkFileInput');
                    if (fileInput) fileInput.value = '';
                    setFile(null);
                } else if (latestApk && compareVersions(fullVersion, latestApk.version) < 0) {
                    setLowerVersionModal({
                        show: true,
                        version: fullVersion,
                        currentLatest: latestApk.version
                    });
                    setVersion('');
                    setVersionAutoDetected(false);
                    const fileInput = document.getElementById('apkFileInput');
                    if (fileInput) fileInput.value = '';
                    setFile(null);
                } else {
                    setVersion(fullVersion);
                    setVersionAutoDetected(true);
                    toast.success(`Version ${fullVersion} detected from APK`);
                }
            } else {
                setParseError('Could not extract version from APK');
            }
        } catch (err) {
            console.error("Could not parse APK version:", err);
            const errorMsg = err.code === 'ECONNABORTED'
                ? 'Request timed out. The server is taking too long to process the APK.'
                : err.response?.data?.message || 'Failed to parse APK file';
            setParseError(errorMsg);
        } finally {
            setIsParsingApk(false);
        }
    };

    // Retry parsing for the current file
    const retryParsing = () => {
        const fileInput = document.getElementById('apkFileInput');
        if (fileInput && fileInput.files[0]) {
            handleFileChange({ target: { files: [fileInput.files[0]] } });
        }
    };

    const handleUpload = async (e) => {
        e.preventDefault();
        if (!file || !version) {
            toast.error("Please provide file and version");
            return;
        }
        if (!releaseNotes.trim()) {
            toast.error("Please provide release notes");
            return;
        }

        setIsUploading(true);
        setUploadProgress(0);
        const formData = new FormData();
        formData.append('file', file);
        formData.append('version', version);
        formData.append('release_notes', releaseNotes);
        formData.append('is_visible', isVisible);

        try {
            await axios.post(`${API_BASE_URL}/api/apk/upload`, formData, {
                headers: {
                    'x-access-token': token,
                    'Content-Type': 'multipart/form-data'
                },
                onUploadProgress: (progressEvent) => {
                    if (progressEvent.total) {
                        const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
                        setUploadProgress(percent);
                    }
                }
            });
            toast.success("APK uploaded successfully");
            setFile(null);
            setVersion('');
            setReleaseNotes('');
            setVersionAutoDetected(false);
            setParseError(null);
            // Reset file input
            const fileInput = document.getElementById('apkFileInput');
            if (fileInput) fileInput.value = '';
            setCurrentPage(1); // Go to first page to see new upload
            fetchData(1);
        } catch (err) {
            const errorType = err.response?.data?.errorType;
            if (errorType === 'DUPLICATE_VERSION') {
                setDuplicateVersionModal({ show: true, version: version });
            } else if (errorType === 'LOWER_VERSION') {
                setLowerVersionModal({
                    show: true,
                    version: version,
                    currentLatest: err.response?.data?.currentLatest || 'unknown'
                });
            } else {
                toast.error(err.response?.data?.message || "Upload failed");
            }
        } finally {
            setIsUploading(false);
            setUploadProgress(0);
        }
    };

    const handleDownload = async (id, filename) => {
        try {
            setDownloadingId(id);
            setDownloadProgress(0);

            const headers = token ? { 'x-access-token': token } : {};
            const response = await axios.get(`${API_BASE_URL}/api/apk/download/${id}`, {
                headers,
                responseType: 'blob',
                onDownloadProgress: (progressEvent) => {
                    if (progressEvent.total) {
                        const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
                        setDownloadProgress(percent);
                    }
                }
            });

            // Use proper MIME type for APK files
            const blob = new Blob([response.data], { type: 'application/vnd.android.package-archive' });
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', filename.endsWith('.apk') ? filename : `${filename}.apk`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
            toast.success("Download complete!");
        } catch (err) {
            toast.error("Download failed");
        } finally {
            setDownloadingId(null);
            setDownloadProgress(0);
        }
    };

    const handleDelete = (apk) => {
        setDeleteTarget(apk);
    };

    const confirmDelete = async () => {
        if (!deleteTarget) return;
        setDeleting(true);

        try {
            await axios.delete(`${API_BASE_URL}/api/apk/${deleteTarget.id}`, {
                headers: { 'x-access-token': token }
            });
            toast.success("Deleted successfully");
            fetchData();
            setDeleteTarget(null);
        } catch (err) {
            toast.error("Delete failed");
        } finally {
            setDeleting(false);
        }
    };

    const toggleVisibility = async (id, currentStatus) => {
        try {
            await axios.put(`${API_BASE_URL}/api/apk/${id}/visibility`,
                { is_visible: !currentStatus },
                { headers: { 'x-access-token': token } }
            );
            toast.success("Visibility updated");
            fetchData();
        } catch (err) {
            toast.error("Update failed");
        }
    };

    const handleEditReleaseNotes = () => {
        setEditedReleaseNotes(latestApk?.release_notes || '');
        setIsEditingReleaseNotes(true);
    };

    const handleCancelEditReleaseNotes = () => {
        setIsEditingReleaseNotes(false);
        setEditedReleaseNotes('');
    };

    const handleSaveReleaseNotes = async () => {
        if (!editedReleaseNotes.trim()) {
            toast.error("Release notes cannot be empty");
            return;
        }

        setIsSavingReleaseNotes(true);
        try {
            await axios.put(
                `${API_BASE_URL}/api/apk/${latestApk.id}/release-notes`,
                { release_notes: editedReleaseNotes },
                { headers: { 'x-access-token': token } }
            );
            toast.success("Release notes updated successfully");
            setIsEditingReleaseNotes(false);
            fetchData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update release notes");
        } finally {
            setIsSavingReleaseNotes(false);
        }
    };

    return (
        <div className={`space-y-8 animate-fade-in mb-10 ${!token ? 'min-h-screen bg-gray-50 p-8 flex flex-col items-center justify-between' : ''}`}>
            <div className={`${!token ? 'w-full max-w-4xl' : ''}`}>
                {/* Logo only for non-logged in users - minimal header */}
                {!token && (
                    <div className="mb-8">
                        <div className="flex items-center gap-4">
                            <BrandLogo size={40} />
                        </div>
                    </div>
                )}

                <div className={token ? "" : "w-full"}>
                    {!token && (
                        <div className="flex justify-between items-center mb-6">
                            <div>
                                <h1 className="text-3xl font-bold text-gray-900 tracking-tight">Mobile App Distribution</h1>
                                <p className="text-gray-500 mt-2">Download the latest version of the WorkPulse mobile app.</p>
                            </div>
                        </div>
                    )}

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-8">
                        {/* Latest Version Card */}
                        <div className="lg:col-span-2 bg-gradient-to-br from-blue-600 to-purple-700 rounded-3xl p-8 text-white shadow-xl relative overflow-hidden">
                            <div className="absolute top-0 right-0 p-12 opacity-10">
                                <LuSmartphone size={200} />
                            </div>

                            <div className="relative z-10">
                                {isLoading ? (
                                    <div className="animate-pulse space-y-4">
                                        <div className="h-8 bg-white/20 w-48 rounded"></div>
                                        <div className="h-4 bg-white/20 w-32 rounded"></div>
                                    </div>
                                ) : latestApk ? (
                                    <div className="flex flex-col md:flex-row items-start md:items-center gap-8">
                                        <div className="bg-white/10 p-6 rounded-2xl backdrop-blur-sm border border-white/20">
                                            <LuSmartphone size={48} className="text-white" />
                                        </div>
                                        <div className="flex-1">
                                            <div className="flex items-center gap-3 mb-2">
                                                <h2 className="text-3xl font-bold">v{latestApk.version}</h2>
                                                <span className="bg-green-500 text-white text-xs font-bold px-2 py-1 rounded-full uppercase tracking-wider">Latest Stable</span>
                                            </div>
                                            <p className="text-blue-100 mb-4">Released on {formatInTimezone(latestApk.upload_date)}</p>
                                            {(latestApk.release_notes || isEditingReleaseNotes) && (
                                                <div className="bg-black/20 rounded-xl p-4 mb-6 max-w-2xl backdrop-blur-sm">
                                                    <div className="flex items-center justify-between mb-2">
                                                        <h3 className="font-semibold text-sm uppercase tracking-wider text-blue-200">Release Notes</h3>
                                                        {canManageApk && !isEditingReleaseNotes && (
                                                            <button
                                                                onClick={handleEditReleaseNotes}
                                                                className="text-blue-200 hover:text-white text-xs px-3 py-1 bg-white/10 hover:bg-white/20 rounded-lg transition-all flex items-center gap-1"
                                                            >
                                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor">
                                                                    <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z" />
                                                                </svg>
                                                                Edit
                                                            </button>
                                                        )}
                                                    </div>
                                                    {isEditingReleaseNotes ? (
                                                        <div className="space-y-3">
                                                            <textarea
                                                                value={editedReleaseNotes}
                                                                onChange={(e) => setEditedReleaseNotes(e.target.value)}
                                                                rows="6"
                                                                className="w-full px-3 py-2 bg-white/10 border border-white/20 rounded-lg text-white text-sm placeholder-blue-200 focus:outline-none focus:ring-2 focus:ring-white/30 focus:border-white/30"
                                                                placeholder="Enter release notes..."
                                                            />
                                                            <div className="flex gap-2">
                                                                <button
                                                                    onClick={handleSaveReleaseNotes}
                                                                    disabled={isSavingReleaseNotes}
                                                                    className="px-4 py-2 bg-green-500 hover:bg-green-600 text-white text-sm font-medium rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                                                                >
                                                                    {isSavingReleaseNotes ? (
                                                                        <>
                                                                            <svg className="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                                                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                                                            </svg>
                                                                            Saving...
                                                                        </>
                                                                    ) : (
                                                                        <>
                                                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                                                                                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                                                                            </svg>
                                                                            Save
                                                                        </>
                                                                    )}
                                                                </button>
                                                                <button
                                                                    onClick={handleCancelEditReleaseNotes}
                                                                    disabled={isSavingReleaseNotes}
                                                                    className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white text-sm font-medium rounded-lg transition-all disabled:opacity-50"
                                                                >
                                                                    Cancel
                                                                </button>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <p className="text-sm whitespace-pre-wrap">{latestApk.release_notes}</p>
                                                    )}
                                                </div>
                                            )}

                                            <button
                                                onClick={() => handleDownload('latest', latestApk.filename)}
                                                disabled={downloadingId === 'latest'}
                                                className={`bg-white text-blue-600 px-8 py-4 rounded-xl font-bold flex items-center gap-3 transition-all shadow-lg transform active:translate-y-0 ${downloadingId === 'latest' ? 'opacity-90 cursor-wait' : 'hover:bg-blue-50 hover:shadow-xl hover:-translate-y-1'}`}
                                            >
                                                {downloadingId === 'latest' ? (
                                                    <>
                                                        <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                                        </svg>
                                                        {downloadProgress > 0 ? `Downloading ${downloadProgress}%` : 'Starting download...'}
                                                    </>
                                                ) : (
                                                    <>
                                                        <LuDownload size={20} />
                                                        Download APK
                                                    </>
                                                )}
                                            </button>

                                            {/* Progress bar */}
                                            {downloadingId === 'latest' && downloadProgress > 0 && (
                                                <div className="mt-4 w-full max-w-xs">
                                                    <div className="bg-white/20 rounded-full h-2 overflow-hidden">
                                                        <div
                                                            className="bg-white h-full rounded-full transition-all duration-300"
                                                            style={{ width: `${downloadProgress}%` }}
                                                        ></div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="text-center py-12">
                                        <div className="bg-white/10 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
                                            <LuSmartphone size={32} />
                                        </div>
                                        <h3 className="text-xl font-bold mb-2">No Version Available</h3>
                                        <p className="text-blue-200">Please check back later for updates.</p>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* QR Code Cards with Toggle */}
                        <div className="bg-white rounded-3xl p-3 shadow-xl border border-gray-100 flex flex-col h-full">
                            {token && (
                                <div className="flex w-full p-1 bg-gray-100 rounded-2xl mb-4 flex-shrink-0">
                                    <button
                                        onClick={() => setActiveQrTab('download')}
                                        className={`flex-1 py-2.5 text-sm font-bold rounded-xl transition-all ${activeQrTab === 'download' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                                    >
                                        Mobile App
                                    </button>
                                    <button
                                        onClick={() => setActiveQrTab('web')}
                                        className={`flex-1 py-2.5 text-sm font-bold rounded-xl transition-all ${activeQrTab === 'web' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                                    >
                                        My Requests
                                    </button>
                                </div>
                            )}

                            <div className="w-full flex-1 relative flex flex-col justify-center">
                                {(!token || activeQrTab === 'download') ? (
                                    <div className="bg-gradient-to-br from-blue-600 to-purple-700 rounded-2xl p-6 h-full flex flex-col items-center justify-center text-center animate-in fade-in transition-all">
                                        <div className="bg-white p-4 rounded-xl border border-gray-100 shadow-sm mb-4">
                                            <QRCode value={window.location.href} size={160} />
                                        </div>
                                        <h3 className="font-bold text-white text-lg mb-1">Scan to Download</h3>
                                        <p className="text-blue-100 text-sm px-4">
                                            Open this page on your mobile device to download the app directly.
                                        </p>
                                    </div>
                                ) : (
                                    <div className="bg-gradient-to-br from-gray-700 to-gray-900 rounded-2xl p-6 h-full flex flex-col items-center justify-center text-center animate-in fade-in transition-all">
                                        {qrLoading ? (
                                            <>
                                                <div className="bg-white/10 p-4 rounded-xl border border-white/20 mb-4" style={{ width: 192, height: 192, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                    <div style={{ width: 32, height: 32, border: '3px solid rgba(255,255,255,0.2)', borderTopColor: 'white', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }}></div>
                                                    <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
                                                </div>
                                                <p className="text-gray-300 text-sm">Generating secure QR code...</p>
                                            </>
                                        ) : qrToken ? (
                                            <>
                                                <div className="bg-white p-4 rounded-xl border border-gray-100 shadow-sm mb-4">
                                                    <QRCode value={`${window.location.origin}/my-requests?token=${encodeURIComponent(qrToken)}&user=${encodeURIComponent(qrUser)}`} size={160} />
                                                </div>
                                                <h3 className="font-bold text-white text-lg mb-1">My Requests</h3>
                                                <div className="flex items-center gap-2 mb-2">
                                                    <span className={`text-xs font-bold px-2.5 py-1 rounded-full inline-flex items-center gap-1.5 ${qrCountdown > 60 ? 'bg-green-500/20 text-green-300' : qrCountdown > 30 ? 'bg-yellow-500/20 text-yellow-300' : 'bg-red-500/20 text-red-300'}`}>
                                                        <LuClock className="w-3.5 h-3.5" />
                                                        <span>Expires in {Math.floor(qrCountdown / 60)}:{String(qrCountdown % 60).padStart(2, '0')}</span>
                                                    </span>
                                                </div>
                                                <p className="text-gray-400 text-xs px-4 mb-3">
                                                    This QR code refreshes automatically for security.
                                                </p>
                                                <button
                                                    onClick={generateQRToken}
                                                    className="text-xs text-blue-300 hover:text-blue-200 underline transition-colors"
                                                >
                                                    Refresh now
                                                </button>
                                            </>
                                        ) : (
                                            <>
                                                <p className="text-gray-300 text-sm mb-3">Could not generate QR code.</p>
                                                <button
                                                    onClick={generateQRToken}
                                                    className="text-sm text-blue-300 hover:text-blue-200 underline"
                                                >
                                                    Try again
                                                </button>
                                            </>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Admin Section */}
                    {canManageApk && token && (
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mt-8">
                            {/* Upload Form */}
                            <div className="lg:col-span-1">
                                <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100 h-full">
                                    <h3 className="text-xl font-bold text-gray-900 mb-6 flex items-center gap-2">
                                        <span className="p-2 bg-blue-100 text-blue-600 rounded-lg"><LuUpload size={20} /></span>
                                        Upload New Version
                                    </h3>

                                    <form onSubmit={handleUpload} className="space-y-4">
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-1">APK File</label>
                                            <input
                                                id="apkFileInput"
                                                type="file"
                                                accept=".apk"
                                                onChange={handleFileChange}
                                                className="w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                                                required
                                                disabled={isParsingApk}
                                            />
                                            {isParsingApk && (
                                                <div className="flex items-center gap-2 mt-2 text-sm text-blue-600">
                                                    <div className="w-4 h-4 border-2 border-blue-600/30 border-t-blue-600 rounded-full animate-spin"></div>
                                                    <span>Reading version from APK... This may take a moment for large files.</span>
                                                </div>
                                            )}
                                            {parseError && !isParsingApk && (
                                                <div className="mt-2 p-3 bg-red-50 border border-red-200 rounded-lg">
                                                    <div className="flex items-start gap-2">
                                                        <svg className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                                        </svg>
                                                        <div className="flex-1">
                                                            <p className="text-sm text-red-700">{parseError}</p>
                                                            <button
                                                                type="button"
                                                                onClick={retryParsing}
                                                                className="mt-2 text-sm font-medium text-red-600 hover:text-red-800 underline"
                                                            >
                                                                Retry parsing
                                                            </button>
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-1">Version Number <span className="text-red-500">*</span></label>
                                            <div className="relative">
                                                <input
                                                    type="text"
                                                    value={version}
                                                    onChange={(e) => setVersion(e.target.value)}
                                                    placeholder={isParsingApk ? "Reading from APK..." : "Select APK file to auto-detect"}
                                                    className="w-full px-4 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 disabled:bg-gray-50 disabled:text-gray-600"
                                                    required
                                                    disabled={true}
                                                    readOnly
                                                />
                                                {versionAutoDetected && !isParsingApk && (
                                                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-green-600 bg-green-50 px-2 py-0.5 rounded-full">
                                                        Auto-detected
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-xs text-gray-500 mt-1">Version is automatically extracted from the APK file</p>
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-1">Release Notes <span className="text-red-500">*</span></label>
                                            <textarea
                                                value={releaseNotes}
                                                onChange={(e) => setReleaseNotes(e.target.value)}
                                                rows="4"
                                                placeholder="What's new in this version?"
                                                className="w-full px-4 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                                                required
                                            ></textarea>
                                        </div>

                                        <div className="flex items-center gap-2 mb-4">
                                            <input
                                                type="checkbox"
                                                id="isVisible"
                                                checked={isVisible}
                                                onChange={(e) => setIsVisible(e.target.checked)}
                                                className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                                            />
                                            <label htmlFor="isVisible" className="text-gray-700 text-sm">Make visible immediately</label>
                                        </div>

                                        <button
                                            type="submit"
                                            disabled={isUploading || !version}
                                            className="w-full bg-gray-900 text-white py-3 rounded-xl font-bold hover:bg-black transition-all flex items-center justify-center gap-2 disabled:opacity-70 relative overflow-hidden"
                                        >
                                            {isUploading ? (
                                                <>
                                                    {/* Progress bar background */}
                                                    <div
                                                        className="absolute inset-0 bg-green-600 transition-all duration-300"
                                                        style={{ width: `${uploadProgress}%` }}
                                                    ></div>
                                                    <div className="relative flex items-center gap-2">
                                                        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                                                        <span>Uploading... {uploadProgress}%</span>
                                                    </div>
                                                </>
                                            ) : (
                                                <>Upload Version</>
                                            )}
                                        </button>
                                    </form>
                                </div>
                            </div>

                            {/* Version History List */}
                            <div className="lg:col-span-2">
                                <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100 h-full">
                                    <h3 className="text-xl font-bold text-gray-900 mb-6 flex items-center gap-2">
                                        <span className="p-2 bg-purple-100 text-purple-600 rounded-lg"><LuHistory size={20} /></span>
                                        Version History
                                    </h3>

                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left">
                                            <thead>
                                                <tr className="border-b border-gray-100">
                                                    <th className="pb-4 font-semibold text-gray-500 text-sm pl-4">Version</th>
                                                    <th className="pb-4 font-semibold text-gray-500 text-sm">Date</th>
                                                    <th className="pb-4 font-semibold text-gray-500 text-sm">Size</th>
                                                    <th className="pb-4 font-semibold text-gray-500 text-sm">Status</th>
                                                    <th className="pb-4 font-semibold text-gray-500 text-sm text-right pr-4">Actions</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-gray-50">
                                                {apkList.map((apk) => (
                                                    <tr key={apk.id} className="hover:bg-gray-50/50 transition-colors">
                                                        <td className="py-4 pl-4 font-medium text-gray-900">{apk.version}</td>
                                                        <td className="py-4 text-gray-500 text-sm">
                                                            {formatInTimezone(apk.upload_date)}
                                                        </td>
                                                        <td className="py-4 text-gray-500 text-sm whitespace-nowrap">
                                                            {apk.file_size != null ? `${(apk.file_size / (1024 * 1024)).toFixed(1)} MB` : '—'}
                                                        </td>
                                                        <td className="py-4">
                                                            <span className={`text-xs font-bold px-2 py-1 rounded-full ${apk.is_visible
                                                                ? 'bg-green-100 text-green-700'
                                                                : 'bg-gray-100 text-gray-500'
                                                                }`}>
                                                                {apk.is_visible ? 'Visible' : 'Hidden'}
                                                            </span>
                                                        </td>
                                                        <td className="py-4 pr-4 text-right">
                                                            <div className="flex items-center justify-end gap-2">
                                                                <button
                                                                    onClick={() => toggleVisibility(apk.id, apk.is_visible)}
                                                                    className={`p-2 rounded-lg transition-colors ${apk.is_visible
                                                                        ? 'text-gray-400 hover:text-gray-600 hover:bg-gray-100'
                                                                        : 'text-green-600 hover:bg-green-50'
                                                                        }`}
                                                                    title={apk.is_visible ? "Hide" : "Show"}
                                                                >
                                                                    {apk.is_visible ? <LuEye size={18} /> : <LuEyeOff size={18} />}
                                                                </button>
                                                                <button
                                                                    onClick={() => handleDownload(apk.id, apk.filename)}
                                                                    disabled={downloadingId === apk.id}
                                                                    className={`p-2 rounded-lg transition-colors ${downloadingId === apk.id ? 'text-blue-400 cursor-wait' : 'text-blue-600 hover:bg-blue-50'}`}
                                                                    title="Download"
                                                                >
                                                                    {downloadingId === apk.id ? (
                                                                        <svg className="animate-spin h-[18px] w-[18px]" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                                                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                                                        </svg>
                                                                    ) : (
                                                                        <LuDownload size={18} />
                                                                    )}
                                                                </button>
                                                                <button
                                                                    onClick={() => handleDelete(apk)}
                                                                    className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                                                    title="Delete"
                                                                >
                                                                    <LuTrash2 size={18} />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                                {apkList.length === 0 && (
                                                    <tr>
                                                        <td colSpan="5" className="py-8 text-center text-gray-500">
                                                            No history available.
                                                        </td>
                                                    </tr>
                                                )}
                                            </tbody>
                                        </table>
                                    </div>

                                    {/* Pagination Controls */}
                                    {pagination && pagination.totalPages > 1 && (
                                        <div className="flex items-center justify-between mt-6 pt-4 border-t border-gray-100">
                                            <div className="text-sm text-gray-500">
                                                Showing {((currentPage - 1) * pagination.itemsPerPage) + 1} to {Math.min(currentPage * pagination.itemsPerPage, pagination.totalItems)} of {pagination.totalItems} versions
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    onClick={() => {
                                                        const newPage = currentPage - 1;
                                                        setCurrentPage(newPage);
                                                        fetchData(newPage);
                                                    }}
                                                    disabled={!pagination.hasPrevPage}
                                                    className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${pagination.hasPrevPage
                                                        ? 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                                                        : 'bg-gray-50 text-gray-300 cursor-not-allowed'
                                                        }`}
                                                >
                                                    Previous
                                                </button>
                                                <div className="flex items-center gap-1">
                                                    {Array.from({ length: pagination.totalPages }, (_, i) => i + 1).map((page) => (
                                                        <button
                                                            key={page}
                                                            onClick={() => {
                                                                setCurrentPage(page);
                                                                fetchData(page);
                                                            }}
                                                            className={`w-8 h-8 rounded-lg text-sm font-medium transition-colors ${page === currentPage
                                                                ? 'bg-blue-600 text-white'
                                                                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                                                                }`}
                                                        >
                                                            {page}
                                                        </button>
                                                    ))}
                                                </div>
                                                <button
                                                    onClick={() => {
                                                        const newPage = currentPage + 1;
                                                        setCurrentPage(newPage);
                                                        fetchData(newPage);
                                                    }}
                                                    disabled={!pagination.hasNextPage}
                                                    className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${pagination.hasNextPage
                                                        ? 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                                                        : 'bg-gray-50 text-gray-300 cursor-not-allowed'
                                                        }`}
                                                >
                                                    Next
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Sign In Button at bottom for non-logged in users */}
            {!token && (
                <div className="w-full max-w-4xl mt-auto">
                    <a
                        href="/login"
                        className="w-full block px-8 py-4 bg-gradient-to-r from-blue-600 to-purple-600 text-white font-bold rounded-xl hover:from-blue-700 hover:to-purple-700 transition-all duration-300 transform hover:shadow-lg text-center shadow-lg"
                    >
                        Sign In to Dashboard →
                    </a>
                </div>
            )}

            {/* Duplicate Version Modal */}
            {duplicateVersionModal.show && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 animate-in fade-in zoom-in duration-200">
                        <div className="flex flex-col items-center text-center">
                            {/* Warning Icon */}
                            <div className="w-16 h-16 bg-orange-100 rounded-full flex items-center justify-center mb-4">
                                <svg className="w-8 h-8 text-orange-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                </svg>
                            </div>

                            {/* Title */}
                            <h3 className="text-xl font-bold text-gray-900 mb-2">
                                Version Already Exists
                            </h3>

                            {/* Message */}
                            <p className="text-gray-600 mb-2">
                                The version <span className="font-semibold text-orange-600">{duplicateVersionModal.version}</span> has already been uploaded.
                            </p>
                            <p className="text-gray-500 text-sm mb-6">
                                Please increment the build number in your Flutter project and rebuild the APK.
                            </p>

                            {/* Code hint */}
                            <div className="w-full bg-gray-50 rounded-lg p-3 mb-6 text-left">
                                <p className="text-xs text-gray-500 mb-1">Example command:</p>
                                <code className="text-sm text-blue-600 font-mono">
                                    flutter build apk --build-number=<span className="text-orange-500">[increment]</span>
                                </code>
                            </div>

                            {/* Button */}
                            <button
                                onClick={() => setDuplicateVersionModal({ show: false, version: '' })}
                                className="w-full bg-gray-900 text-white py-3 px-6 rounded-xl font-semibold hover:bg-black transition-colors"
                            >
                                Got it
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Lower Version Modal */}
            {lowerVersionModal.show && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 animate-in fade-in zoom-in duration-200">
                        <div className="flex flex-col items-center text-center">
                            {/* Error Icon */}
                            <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mb-4">
                                <svg className="w-8 h-8 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                </svg>
                            </div>

                            {/* Title */}
                            <h3 className="text-xl font-bold text-gray-900 mb-2">
                                Version Too Low
                            </h3>

                            {/* Message */}
                            <p className="text-gray-600 mb-2">
                                The version <span className="font-semibold text-red-600">{lowerVersionModal.version}</span> is lower than the current latest version.
                            </p>
                            <p className="text-gray-500 text-sm mb-6">
                                Current latest: <span className="font-semibold text-green-600">{lowerVersionModal.currentLatest}</span>
                            </p>

                            {/* Code hint */}
                            <div className="w-full bg-gray-50 rounded-lg p-3 mb-6 text-left">
                                <p className="text-xs text-gray-500 mb-1">Please build with a higher version:</p>
                                <code className="text-sm text-blue-600 font-mono">
                                    flutter build apk --build-name=<span className="text-green-500">[higher]</span> --build-number=<span className="text-green-500">[increment]</span>
                                </code>
                            </div>

                            {/* Button */}
                            <button
                                onClick={() => setLowerVersionModal({ show: false, version: '', currentLatest: '' })}
                                className="w-full bg-gray-900 text-white py-3 px-6 rounded-xl font-semibold hover:bg-black transition-colors"
                            >
                                Got it
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Delete Confirmation Modal */}
            {deleteTarget && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl p-6 md:p-8 max-w-md w-full shadow-2xl border border-slate-100">
                        <div className="w-14 h-14 rounded-2xl bg-rose-50 border border-rose-100 flex items-center justify-center mx-auto mb-5 text-rose-600 shadow-sm">
                            <LuTrash2 size={28} />
                        </div>
                        <h3 className="text-xl font-black text-slate-900 text-center mb-2">Delete APK Version?</h3>
                        <p className="text-sm text-slate-500 text-center leading-relaxed mb-6">
                            Are you sure you want to delete APK <strong className="text-slate-800">{deleteTarget.version_name || deleteTarget.file_name}</strong>?
                            This action cannot be undone and will remove the file from distribution.
                        </p>
                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={() => setDeleteTarget(null)}
                                disabled={deleting}
                                className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-sm transition"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={confirmDelete}
                                disabled={deleting}
                                className="flex-1 py-3 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-sm transition shadow-lg shadow-rose-600/20 flex items-center justify-center gap-2 cursor-pointer"
                            >
                                {deleting ? (
                                    <>
                                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                        Deleting...
                                    </>
                                ) : (
                                    'Yes, Delete'
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ApkDistribution;
