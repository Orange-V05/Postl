import React, { useContext, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { PenLine, Library, Repeat2, Fingerprint, Target, BarChart3 } from "lucide-react";
import GeneratePost from "../components/GeneratePost";
import PostHistory from "../components/PostHistory";
import BrandVoiceForm from "../components/BrandVoiceForm";
import CampaignForm from "../components/CampaignForm";
import RepurposeStudio from "../components/RepurposeStudio";
import { useStore } from "../store/useStore";
import { AuthContext } from "../context/AuthContext";
import { flags } from "../config/flags";

const ease = [0.22, 1, 0.36, 1] as const;

const tabs = [
  { id: "generate" as const, label: "Studio", icon: PenLine },
  { id: "history" as const, label: "Library", icon: Library },
  { id: "repurpose" as const, label: "Repurpose", icon: Repeat2 },
  { id: "brand" as const, label: "Your Voice", icon: Fingerprint },
  { id: "campaign" as const, label: "Campaign", icon: Target },
  { id: "analytics" as const, label: "Analytics", icon: BarChart3 },
];

type TabId = (typeof tabs)[number]["id"];

const platformLabels: Record<string, string> = {
  twitter: "X",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  tiktok: "TikTok",
  email: "Email",
  blog: "Blog",
  ad: "Ad copy",
};

/* ─── Analytics ─────────────────────────────────────────────────────────────── */
// The counts live in this browser's storage (useStore), not in the account, so the panel says "on this device".
export const AnalyticsPanel: React.FC<{ onOpenTab?: (tabId: TabId) => void }> = ({ onOpenTab }) => {
  const { usageStats } = useStore();
  const topPlatform = Object.entries(usageStats.platformCounts).sort((a, b) => b[1] - a[1])[0];
  const topTone = Object.entries(usageStats.toneCounts).sort((a, b) => b[1] - a[1])[0];

  if (usageStats.totalGenerations === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--hairline-strong)] px-6 py-20 text-center">
        <BarChart3 size={20} strokeWidth={1.75} className="text-[var(--faint-color)]" />
        <h4 className="mt-4 text-[15px] font-medium text-[var(--text-color)]">Nothing counted on this device yet.</h4>
        <p className="mt-2 max-w-xs text-sm leading-relaxed text-[var(--muted-color)]">
          Generate a few drafts here and you'll see which platforms and tones you use most.
        </p>
        {onOpenTab && (
          <button
            type="button"
            onClick={() => onOpenTab("generate")}
            className="mt-6 flex items-center gap-2 rounded-xl bg-accent px-6 py-3 text-xs font-medium text-on-accent"
          >
            Go to Studio
          </button>
        )}
      </div>
    );
  }

  const stats = [
    { label: "Posts generated", value: usageStats.totalGenerations.toLocaleString() },
    {
      label: "Most used platform",
      value: topPlatform ? platformLabels[topPlatform[0]] || topPlatform[0] : "—",
      sub: topPlatform ? `${topPlatform[1]} posts` : undefined,
    },
    {
      label: "Most used tone",
      value: topTone ? topTone[0].charAt(0).toUpperCase() + topTone[0].slice(1) : "—",
      sub: topTone ? `${topTone[1]} uses` : undefined,
    },
    {
      label: "Last generated",
      value: usageStats.lastGeneratedAt
        ? new Date(usageStats.lastGeneratedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })
        : "Never",
    },
  ];

  const breakdown = Object.entries(usageStats.platformCounts).sort((a, b) => b[1] - a[1]);
  const total = usageStats.totalGenerations || 1;

  return (
    <div className="space-y-6">
      <h4 className="text-sm font-medium text-[var(--text-color)]">On this device</h4>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-[var(--hairline)] bg-[var(--hairline)] lg:grid-cols-4">
        {stats.map((s, si) => (
          <div key={s.label} className="relative bg-[var(--surface-solid)] p-5"><span aria-hidden="true" className="absolute inset-x-0 top-0 h-1" style={{ background: `var(--c${(si % 3) + 1})` }} />
            <p className="text-xs text-[var(--faint-color)]">{s.label}</p>
            <p className="mt-2 text-2xl font-medium tabular-nums tracking-tight text-[var(--text-color)]">{s.value}</p>
            {s.sub && <p className="mt-1 text-xs tabular-nums text-[var(--muted-color)]">{s.sub}</p>}
          </div>
        ))}
      </div>

      {breakdown.length > 0 && (
        <div className="glass-panel rounded-2xl p-6">
          <h4 className="mb-5 text-sm font-medium text-[var(--text-color)]">By platform</h4>
          <div className="space-y-4">
            {breakdown.map(([platform, count], i) => {
              const pct = Math.round((count / total) * 100);
              return (
                <div key={platform}>
                  <div className="mb-1.5 flex items-center justify-between text-sm">
                    <span className="text-[var(--text-color)]">{platformLabels[platform] || platform}</span>
                    <span className="font-mono text-xs tabular-nums text-[var(--muted-color)]">
                      {count} · {pct}%
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${pct}%` }}
                      transition={{ duration: 0.6, delay: i * 0.05, ease }}
                      className="h-full rounded-full"
                      style={{ background: `var(--c${(i % 3) + 1})` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

// The studio is not here: it is rendered once below and only hidden, so its draft survives a tab switch.
// `openTab` lets empty states switch tabs without a reload (spec 015).
const renderPanel = (tab: Exclude<TabId, "generate">, openTab: (tabId: TabId) => void): React.ReactNode => {
  switch (tab) {
    case "history": return <PostHistory onOpenTab={openTab} />;
    case "repurpose": return <RepurposeStudio />;
    case "brand": return <BrandVoiceForm />;
    case "campaign": return <CampaignForm />;
    case "analytics": return <AnalyticsPanel onOpenTab={openTab} />;
  }
};

const isTabId = (id: string): id is TabId => tabs.some((t) => t.id === id);

/* ─── Dashboard ─────────────────────────────────────────────────────────────── */
const Dashboard: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>("generate");
  const auth = useContext(AuthContext);
  const { usageStats } = useStore();
  const reduce = useReducedMotion();
  // Spec 022: the Campaign tab is shown only with the `campaigns` flag on (its code and data are kept).
  const visibleTabs = tabs.filter((t) => t.id !== "campaign" || flags.campaigns);
  const active = visibleTabs.find((t) => t.id === activeTab) || visibleTabs[0];
  const openTab = (tabId: string) => {
    if (isTabId(tabId) && visibleTabs.some((t) => t.id === tabId)) setActiveTab(tabId);
  };

  return (
    <div className="page-container min-h-screen">
      <div className="mx-auto flex w-full max-w-6xl flex-col px-4 pb-16 sm:px-6">
        <header className="mb-8 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-2xl font-medium tracking-tight text-[var(--text-color)] sm:text-3xl">{active.label}</h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-sm text-[var(--muted-color)]">
              {auth?.user?.email && <span className="truncate">{auth.user.email}</span>}
              {usageStats.totalGenerations > 0 && (
                <>
                  <span className="text-[var(--faint-color)]">·</span>
                  <span className="tabular-nums">{usageStats.totalGenerations.toLocaleString()} generated</span>
                </>
              )}
            </p>
          </div>

          <nav
            role="tablist"
            aria-label="Studio sections"
            className="-mx-4 flex overflow-x-auto px-4 sm:mx-0 sm:px-0"
          >
            <div className="flex gap-0.5 rounded-xl glass-panel p-1">
              {visibleTabs.map((tab) => {
                const isActive = activeTab === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    aria-selected={isActive}
                    aria-label={tab.label}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative flex h-9 items-center gap-2 rounded-lg px-3 text-sm transition-colors duration-150 ${
                      isActive ? "text-[var(--text-color)]" : "text-[var(--muted-color)] hover:text-[var(--text-color)]"
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="tab-indicator"
                        className="absolute inset-0 overflow-hidden rounded-lg bg-[var(--surface-solid)] shadow-[var(--shadow-card)]"
                        transition={reduce ? { duration: 0 } : { duration: 0.25, ease }}
                      >
                        <span aria-hidden="true" className="tri-edge absolute inset-x-0 bottom-0 h-[3px]" />
                      </motion.span>
                    )}
                    <Icon size={15} strokeWidth={1.75} className="relative" />
                    <span className="relative hidden sm:inline">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </header>

        <main className="flex-grow">
          {/* Always mounted; `hidden` is display: none, so it adds no height while another tab is open. */}
          <div hidden={activeTab !== "generate"} data-testid="studio-panel">
            <GeneratePost active={activeTab === "generate"} onOpenTab={openTab} />
          </div>
          {/* `custom` is the tab being opened: going back to the studio, the old panel leaves at once
              instead of fading out underneath the studio. */}
          <AnimatePresence mode="wait" custom={activeTab}>
            {activeTab !== "generate" && (
              <motion.div
                key={activeTab}
                custom={activeTab}
                variants={{
                  exit: (next: TabId) => (next === "generate" ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -4 }),
                }}
                initial={reduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : "exit"}
                transition={{ duration: 0.2, ease }}
              >
                {renderPanel(activeTab, openTab)}
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
};

export default Dashboard;
