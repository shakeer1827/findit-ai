import React, { Suspense, lazy } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ThemeProvider } from './lib/theme'
import { ToastProvider } from './lib/toast'
import { AuthProvider } from './lib/auth'
import { PwaProvider } from './lib/pwa'
import { ProtectedRoute } from './components/ProtectedRoute'

const LandingPage = lazy(() => import('./pages/LandingPage').then((m) => ({ default: m.LandingPage })))
const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })))
const RegisterPage = lazy(() => import('./pages/RegisterPage').then((m) => ({ default: m.RegisterPage })))
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })))
const PrivacyPolicyPage = lazy(() => import('./pages/LegalAndHelpPages').then((m) => ({ default: m.PrivacyPolicyPage })))
const TermsPage = lazy(() => import('./pages/LegalAndHelpPages').then((m) => ({ default: m.TermsPage })))
const HelpSupportPage = lazy(() => import('./pages/LegalAndHelpPages').then((m) => ({ default: m.HelpSupportPage })))
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const ReportLostPage = lazy(() => import('./pages/ReportLostPage').then((m) => ({ default: m.ReportLostPage })))
const ReportFoundPage = lazy(() => import('./pages/ReportFoundPage').then((m) => ({ default: m.ReportFoundPage })))
const MyReportsPage = lazy(() => import('./pages/MyReportsPage').then((m) => ({ default: m.MyReportsPage })))
const SearchPage = lazy(() => import('./pages/SearchPage').then((m) => ({ default: m.SearchPage })))
const RecoveryHistoryPage = lazy(() => import('./pages/RecoveryHistoryPage').then((m) => ({ default: m.RecoveryHistoryPage })))
const MatchesPage = lazy(() => import('./pages/MatchesPage').then((m) => ({ default: m.MatchesPage })))
const ImageMatchingPage = lazy(() => import('./pages/ImageMatchingPage').then((m) => ({ default: m.ImageMatchingPage })))
const VoiceReportPage = lazy(() => import('./pages/VoiceReportPage').then((m) => ({ default: m.VoiceReportPage })))
const MapPage = lazy(() => import('./pages/MapPage').then((m) => ({ default: m.MapPage })))
const VerificationChatbotPage = lazy(() => import('./pages/VerificationChatbotPage').then((m) => ({ default: m.VerificationChatbotPage })))
const QrRegistrationPage = lazy(() => import('./pages/QrPages').then((m) => ({ default: m.QrRegistrationPage })))
const QrScannerPage = lazy(() => import('./pages/QrPages').then((m) => ({ default: m.QrScannerPage })))
const BluetoothPage = lazy(() => import('./pages/BluetoothPage').then((m) => ({ default: m.BluetoothPage })))
const CctvManagementPage = lazy(() => import('./pages/CctvManagementPage').then((m) => ({ default: m.CctvManagementPage })))
const SmartKioskConfigPage = lazy(() => import('./pages/SmartKioskPage').then((m) => ({ default: m.SmartKioskConfigPage })))
const KioskModePage = lazy(() => import('./pages/SmartKioskPage').then((m) => ({ default: m.KioskModePage })))
const InstitutionsPage = lazy(() => import('./pages/InstitutionsPage').then((m) => ({ default: m.InstitutionsPage })))
const NotificationsPage = lazy(() => import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })))
const ProfilePage = lazy(() => import('./pages/ProfileAndSettingsPages').then((m) => ({ default: m.ProfilePage })))
const SettingsPage = lazy(() => import('./pages/ProfileAndSettingsPages').then((m) => ({ default: m.SettingsPage })))
const InstitutionDashboardPage = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.InstitutionDashboardPage })))
const AdminDashboardPage = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.AdminDashboardPage })))

function PageFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
      <div className="flex flex-col items-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />
        <p className="text-xs font-medium text-slate-500">Loading section...</p>
      </div>
    </div>
  )
}

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { error: null }
  }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
          <div className="max-w-md w-full rounded-2xl border border-rose-200 bg-white dark:bg-slate-900 p-6 space-y-3 text-center">
            <h1 className="text-lg font-bold text-rose-600">Something went wrong</h1>
            <p className="text-xs text-slate-600 dark:text-slate-400">{this.state.error.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white"
            >
              Reload Page
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <PwaProvider>
              <BrowserRouter>
              <Suspense fallback={<PageFallback />}>
                <Routes>
                  {/* Public Pages */}
                  <Route path="/" element={<LandingPage />} />
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<RegisterPage />} />
                  <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                  <Route path="/privacy" element={<PrivacyPolicyPage />} />
                  <Route path="/terms" element={<TermsPage />} />
                  <Route path="/help" element={<HelpSupportPage />} />
                  <Route path="/qr/scan/:token" element={<QrScannerPage />} />
                  <Route path="/qr-scan" element={<QrScannerPage />} />
                  <Route path="/kiosk-mode" element={<KioskModePage />} />

                  {/* Authenticated User Pages */}
                  <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
                  <Route path="/report-lost" element={<ProtectedRoute><ReportLostPage /></ProtectedRoute>} />
                  <Route path="/report-found" element={<ProtectedRoute><ReportFoundPage /></ProtectedRoute>} />
                  <Route path="/my-reports" element={<ProtectedRoute><MyReportsPage /></ProtectedRoute>} />
                  <Route path="/search" element={<ProtectedRoute><SearchPage /></ProtectedRoute>} />
                  <Route path="/recovery" element={<ProtectedRoute><RecoveryHistoryPage /></ProtectedRoute>} />
                  <Route path="/matches" element={<ProtectedRoute><MatchesPage /></ProtectedRoute>} />
                  <Route path="/image-matching" element={<ProtectedRoute><ImageMatchingPage /></ProtectedRoute>} />
                  <Route path="/voice-report" element={<ProtectedRoute><VoiceReportPage /></ProtectedRoute>} />
                  <Route path="/map" element={<ProtectedRoute><MapPage /></ProtectedRoute>} />
                  <Route path="/verification" element={<ProtectedRoute><VerificationChatbotPage /></ProtectedRoute>} />
                  <Route path="/qr-register" element={<ProtectedRoute><QrRegistrationPage /></ProtectedRoute>} />
                  <Route path="/bluetooth" element={<ProtectedRoute><BluetoothPage /></ProtectedRoute>} />
                  <Route path="/cctv" element={<ProtectedRoute><CctvManagementPage /></ProtectedRoute>} />
                  <Route path="/kiosk" element={<ProtectedRoute><SmartKioskConfigPage /></ProtectedRoute>} />
                  <Route path="/institutions" element={<ProtectedRoute><InstitutionsPage /></ProtectedRoute>} />
                  <Route path="/notifications" element={<ProtectedRoute><NotificationsPage /></ProtectedRoute>} />
                  <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
                  <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />

                  {/* Role-Protected Administration Dashboards */}
                  <Route
                    path="/institution-dashboard"
                    element={
                      <ProtectedRoute allowedRoles={['institution_admin', 'super_admin']}>
                        <InstitutionDashboardPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin"
                    element={
                      <ProtectedRoute allowedRoles={['institution_admin', 'super_admin']}>
                        <AdminDashboardPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </BrowserRouter>
            </PwaProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  )
}
