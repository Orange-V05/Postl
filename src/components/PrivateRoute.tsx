import React, { useContext, ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { AuthContext } from "../context/AuthContext";
import { hasFlashNotice } from "../lib/flashNotice";

interface PrivateRouteProps {
  children: ReactNode;
}

export default function PrivateRoute({ children }: PrivateRouteProps) {
  const auth = useContext(AuthContext);

  if (!auth) return null;
  const { user, loading } = auth;

  if (loading) {
    // Wait for Firebase to check auth state
    return (
      <div className="min-h-screen aurora-bg flex items-center justify-center">
        <div className="w-10 h-10 border-4 border-accent/30 border-t-accent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (!user) {
    // Just signed out after deleting the account: go home, where App shows the notice.
    if (hasFlashNotice()) return <Navigate to="/" replace />;
    // Not logged in, redirect to login
    return <Navigate to="/login" replace />;
  }

  // Logged in, render children
  return <>{children}</>;
}
