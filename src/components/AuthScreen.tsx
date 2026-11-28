import React, { useState } from 'react';
import { Cpu, Lock, Mail, Moon, Sun, User } from 'lucide-react';
import { loginAccount, registerAccount } from '../lib/api.ts';
import type { PublicUser } from '../types/pcb.ts';

interface AuthScreenProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onAuthenticated: (user: PublicUser) => void;
  initialNotice?: string | null;
}

export function AuthScreen({
  theme,
  onToggleTheme,
  onAuthenticated,
  initialNotice,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialNotice ? 'login' : 'register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(initialNotice || null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'register'
          ? await registerAccount({ name, email, password })
          : await loginAccount({ email, password });
      onAuthenticated(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f7f8fc] dark:bg-[#0b101b] text-[#1a2033] dark:text-[#edf1fb] transition-colors">
      <div className="flex items-center justify-between px-6 py-4 border-b border-[#e2e6f2] dark:border-[#232e46]">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#e8edfc] dark:bg-[#1e2944] flex items-center justify-center text-[#5c76e0] dark:text-[#8ea5ff]">
            <Cpu className="w-4 h-4" />
          </div>
          <span className="font-display font-semibold text-base tracking-tight whitespace-nowrap">
            CircuitAgent
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] text-xs font-medium text-[#535c75] dark:text-[#a7b3cf] hover:text-[#1a2033] dark:hover:text-white transition-colors"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          <span>{theme === 'dark' ? 'Light Theme' : 'Dark Theme'}</span>
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 rounded-2xl border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] overflow-hidden shadow-sm">
          {/* Left editorial hardware overview */}
          <div className="lg:col-span-6 p-8 lg:p-10 bg-[#eff2f9] dark:bg-[#101726] flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#e2e6f2] dark:border-[#232e46]">
            <div className="space-y-4">
              <p className="text-xs font-medium text-[#5c76e0] dark:text-[#8ea5ff]">
                AI Hardware &amp; KiCad Workspace
              </p>
              <h1 className="font-display text-2xl lg:text-3xl font-semibold tracking-tight text-balance leading-snug">
                Schematic capture, Edge.Cuts autorouting, and 3D stack-up in one studio.
              </h1>
              <p className="text-sm text-[#535c75] dark:text-[#a7b3cf] leading-relaxed">
                Upload your custom KiCad symbols and footprints in bulk ZIP bundles, configure
                board Edge.Cuts upfront, choose your routing engine, and export ready-to-open KiCad 8
                projects.
              </p>
            </div>

            <div className="mt-8 pt-6 border-t border-[#e2e6f2] dark:border-[#232e46] grid grid-cols-2 gap-4 text-xs">
              <div>
                <div className="font-medium text-[#1a2033] dark:text-[#edf1fb]">
                  KiCad 8 Native S-Expr
                </div>
                <div className="text-[#7b849e] dark:text-[#7684a3] mt-0.5">
                  .kicad_sym · .kicad_mod · .kicad_pcb
                </div>
              </div>
              <div>
                <div className="font-medium text-[#1a2033] dark:text-[#edf1fb]">
                  3 Autoroute Engines
                </div>
                <div className="text-[#7b849e] dark:text-[#7684a3] mt-0.5">
                  A* Lee · Push &amp; Shove · Fan-Out
                </div>
              </div>
              <div>
                <div className="font-medium text-[#1a2033] dark:text-[#edf1fb]">
                  Three.js 3D &amp; Stack-Up
                </div>
                <div className="text-[#7b849e] dark:text-[#7684a3] mt-0.5">
                  2L–8L copper &amp; exploded view
                </div>
              </div>
              <div>
                <div className="font-medium text-[#1a2033] dark:text-[#edf1fb]">
                  Pre-Order Verification
                </div>
                <div className="text-[#7b849e] dark:text-[#7684a3] mt-0.5">
                  DRC · SPICE · IBIS · STA slack
                </div>
              </div>
            </div>
          </div>

          {/* Right auth form */}
          <div className="lg:col-span-6 p-8 lg:p-10 flex flex-col justify-center">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#eff2f9] dark:bg-[#1a2337] mb-6 w-fit">
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'register'
                    ? 'bg-white dark:bg-[#131a2a] text-[#1a2033] dark:text-white shadow-xs'
                    : 'text-[#535c75] dark:text-[#a7b3cf] hover:text-[#1a2033] dark:hover:text-white'
                }`}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-white dark:bg-[#131a2a] text-[#1a2033] dark:text-white shadow-xs'
                    : 'text-[#535c75] dark:text-[#a7b3cf] hover:text-[#1a2033] dark:hover:text-white'
                }`}
              >
                Sign In
              </button>
            </div>

            <h2 className="font-display text-xl font-semibold mb-1">
              {mode === 'register' ? 'Start your engineering workspace' : 'Sign in to CircuitAgent'}
            </h2>
            <p className="text-xs text-[#7b849e] dark:text-[#7684a3] mb-6">
              {mode === 'register'
                ? 'Your designs and KiCad libraries are scoped privately to your account.'
                : 'Access your saved PCB schematics, Edge.Cuts boards, and KiCad libraries.'}
            </p>

            {error && (
              <div className="mb-4 px-3.5 py-2.5 rounded-lg border border-[#e8b4aa] dark:border-[#703b35] bg-[#fdf2f0] dark:bg-[#2a1719] text-xs text-[#b54537] dark:text-[#f4a48e]">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-[#535c75] dark:text-[#a7b3cf] mb-1.5">
                    Engineer Name
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#7b849e] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Alya Pratama"
                      className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b] focus:outline-none focus:ring-2 focus:ring-[#5c76e0]/40"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#535c75] dark:text-[#a7b3cf] mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#7b849e] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="engineer@hardwarelab.io"
                    className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b] focus:outline-none focus:ring-2 focus:ring-[#5c76e0]/40"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#535c75] dark:text-[#a7b3cf] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#7b849e] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b] focus:outline-none focus:ring-2 focus:ring-[#5c76e0]/40"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg bg-[#5c76e0] hover:bg-[#4c65cd] dark:bg-[#7b94f8] dark:hover:bg-[#6b84eb] text-white dark:text-[#0b101b] text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {loading
                  ? 'Please wait...'
                  : mode === 'register'
                  ? 'Create Workspace Account'
                  : 'Sign In to Workspace'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
