import React, { Suspense, useContext, useEffect, useState } from 'react';
import { Routes, Route, useLocation } from 'react-router-dom';
import Navbar from './components/Navbar';
import PrivateRoute from './components/PrivateRoute';
import { useStore } from './store/useStore';
import { AuthContext } from './context/AuthContext';
import { apiConfigError } from './api/client';
import { useMeridian } from './hooks/useMeridian';
import { flags } from './config/flags';
import { takeFlashNotice } from './lib/flashNotice';

const Home = React.lazy(() => import('./pages/home'));
const Login = React.lazy(() => import('./pages/Login'));
const Dashboard = React.lazy(() => import('./pages/Dashboard'));
const Signup = React.lazy(() => import('./pages/Signup'));
const Account = React.lazy(() => import('./pages/Account'));
const NotFound = React.lazy(() => import('./pages/NotFound'));

const AppLoader = () => (
  <div className="grid min-h-screen place-items-center px-6" role="status" aria-live="polite">
    <div className="flex items-center gap-3 text-sm text-[var(--muted-color)]">
      <span className="h-4 w-4 rounded-full border-2 border-[var(--hairline-strong)] border-t-[var(--accent-primary)] animate-spin" />
      Loading
    </div>
  </div>
);

function App() {
  const store = useStore();
  const auth = useContext(AuthContext);
  const { prefs } = store;
  const { pathname } = useLocation();
  // Set by the "Your data" page after an account is deleted (spec 012). Taken once on "/", so
  // Back or a reload does not show it again; it disappears when the user moves to another page.
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (pathname !== '/') {
      setNotice(null);
      return;
    }
    const text = takeFlashNotice();
    if (text) setNotice(text);
  }, [pathname]);
  useMeridian(!!prefs?.darkMode);

  return (
    <div className={`${prefs?.darkMode ? 'dark' : 'light'} relative min-h-screen bg-[var(--bg-color)] text-[var(--text-color)]`}>
      <div className="mesh" aria-hidden="true">
        <div className="mesh__blob mesh__blob--1" />
        <div className="mesh__blob mesh__blob--2" />
        <div className="mesh__blob mesh__blob--3" />
        <div className="mesh__grain" />
      </div>
      <div className="app-layer">
      <Navbar />
      {auth?.configError && (
        <div role="alert" className="relative z-50 mx-auto mt-24 w-[min(92vw,920px)] rounded-xl glass-panel px-5 py-4 text-sm leading-relaxed text-[var(--muted-color)]">
          <span className="font-medium text-[var(--accent-warm)]">Deployment configuration required.</span>{' '}
          Firebase environment variables are missing on this deployment. Public pages are available, but login, signup, dashboard persistence, and generation are disabled until Vercel <code className="font-mono text-[var(--text-color)]">VITE_FIREBASE_*</code> variables are configured and redeployed.
        </div>
      )}
      {apiConfigError && (
        <div role="status" className="relative z-50 mx-auto mt-4 w-[min(92vw,920px)] rounded-xl glass-panel px-5 py-4 text-sm leading-relaxed text-[var(--muted-color)]">
          <span className="font-medium text-[var(--text-color)]">Backend API not configured.</span>{' '}
          Generation and repurposing need a persistent backend. Set <code className="font-mono text-[var(--text-color)]">VITE_API_BASE_URL</code> in Vercel to the deployed backend URL and redeploy.
        </div>
      )}
      {notice && (
        <div role="status" className="relative z-50 mx-auto mt-24 w-[min(92vw,920px)] rounded-xl glass-panel px-5 py-4 text-sm leading-relaxed text-[var(--text-color)]">
          {notice}
        </div>
      )}
      <Suspense fallback={<AppLoader />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route
            path="/dashboard"
            element={
              <PrivateRoute>
                <Dashboard />
              </PrivateRoute>
            }
          />
          <Route
            path="/generate"
            element={
              <PrivateRoute>
                <Dashboard />
              </PrivateRoute>
            }
          />
          {flags.dataControls && (
            <Route
              path="/account"
              element={
                <PrivateRoute>
                  <Account />
                </PrivateRoute>
              }
            />
          )}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
      </div>
    </div>
  );
}

export default App;
