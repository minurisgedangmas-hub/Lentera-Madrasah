import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { PendingApprovalView } from './components/PendingApprovalView';
import { DashboardWorkspace } from './components/DashboardWorkspace';
import { OfflineIndicator } from './components/PWAInstallButton';

function AppRouter() {
  const { firebaseUser, profile, authReady } = useAuth();

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FAFAF7] flex items-center justify-center p-6">
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="text-center space-y-3"
        >
          <div className="w-8 h-8 rounded-full border-2 border-emerald-700 border-t-transparent animate-spin mx-auto" />
          <p className="text-sm text-slate-600">Memuat Portal Lentera Madrasah...</p>
        </motion.div>
      </div>
    );
  }

  const routeKey = !firebaseUser
    ? 'landing'
    : !profile || profile.role === 'pending'
    ? 'pending'
    : 'workspace';

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={routeKey}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      >
        {routeKey === 'landing' ? (
          <LandingPage />
        ) : routeKey === 'pending' ? (
          <PendingApprovalView />
        ) : (
          <DashboardWorkspace />
        )}
      </motion.div>
    </AnimatePresence>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <AuthProvider>
          <AppRouter />
          <OfflineIndicator />
        </AuthProvider>
      </ErrorBoundary>
    </MotionConfig>
  );
}
