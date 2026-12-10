import React from "react";
import { ScanText, AlertCircle } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import GoogleIcon from "@/components/GoogleIcon";

export default function SignIn() {
  const { login, ready, authError, lastEmail } = useAuth();

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-50 px-4">
      <div className="w-full max-w-sm text-center">
        <span className="inline-grid h-14 w-14 place-items-center rounded-2xl bg-neutral-900 text-white mb-4">
          <ScanText className="h-7 w-7" />
        </span>
        <h1 className="text-3xl font-semibold tracking-tight text-neutral-900">EnergyScan</h1>
        <p className="text-neutral-500 mt-2 mb-8">
          Read equipment nameplates from photos and build an equipment list for your plant. Your
          photos and results are stored in your own Google Drive.
        </p>

        <button
          onClick={login}
          disabled={!ready}
          className="w-full flex items-center justify-center gap-3 h-12 rounded-xl border border-neutral-200 bg-white text-neutral-900 font-medium shadow-sm hover:bg-neutral-50 disabled:opacity-60"
        >
          <GoogleIcon />
          {lastEmail ? `Continue as ${lastEmail}` : "Sign in with Google"}
        </button>

        {authError && (
          <p className="mt-4 flex items-start justify-center gap-1.5 text-sm text-red-600">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" /> {authError}
          </p>
        )}

        <p className="mt-8 text-xs text-neutral-400">
          EnergyScan asks for Google Drive access so it can create an &ldquo;EnergyScan&rdquo;
          folder, save photos and results into it, and open site folders teammates share with you.
        </p>
      </div>
    </div>
  );
}
