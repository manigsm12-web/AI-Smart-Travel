import React, {useEffect, useState} from 'react';
import {APIProvider} from '@vis.gl/react-google-maps';
import {apiFetch, setAuthToken} from './lib/api';
import {
  INITIAL_BUDGET,
  INITIAL_CALENDAR_EVENTS,
  INITIAL_GROUP_EXPENSES,
  INITIAL_GROUP_MEMBERS,
  INITIAL_TRIP_FORM,
} from './lib/data';
import {AuthModal} from './components/AuthModal';
import {AdminView} from './components/AdminView';
import {ProfileView} from './components/ProfileView';
import {OverviewHero} from './components/OverviewHero';
import {PlannerView} from './components/PlannerView';
import {AgentView} from './components/AgentView';
import {BudgetView} from './components/BudgetView';
import {GroupSplitView} from './components/GroupSplitView';
import {MapExplorerView} from './components/MapExplorerView';
import {HotelsView} from './components/HotelsView';
import {CalendarView} from './components/CalendarView';
import {WeatherView} from './components/WeatherView';
import {ReportView} from './components/ReportView';
import {ChatbotDrawer} from './components/ChatbotDrawer';
import type {
  AiStatus,
  AuthUser,
  BudgetCategories,
  CalendarActivity,
  GroupExpenseItem,
  HotelPlaceItem,
  ItineraryResponse,
  TripFormState,
  WorkspaceTab,
} from './types';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

const PRIMARY_NAV: Array<{id: WorkspaceTab; label: string}> = [
  {id: 'planner', label: 'Plan'},
  {id: 'agent', label: 'Agent'},
  {id: 'budget', label: 'Budget'},
  {id: 'map', label: 'Map'},
  {id: 'calendar', label: 'Calendar'},
];

const WORKSPACE_TABS: Array<{id: WorkspaceTab; label: string}> = [
  {id: 'overview', label: 'Overview'},
  {id: 'planner', label: 'Trip Planner'},
  {id: 'agent', label: 'AI Agent'},
  {id: 'budget', label: 'Budget'},
  {id: 'split', label: 'Group Split'},
  {id: 'map', label: 'Map & Routes'},
  {id: 'hotels', label: 'Hotels'},
  {id: 'calendar', label: 'Calendar'},
  {id: 'weather', label: 'Weather'},
  {id: 'report', label: 'PDF & Email'},
  {id: 'profile', label: 'Profile'},
];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialPortal, setAuthInitialPortal] = useState<'traveller' | 'admin'>('traveller');
  const [chatOpen, setChatOpen] = useState(false);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [preferredProvider, setPreferredProvider] = useState<'gemini' | 'ollama'>('gemini');

  const [tripForm, setTripForm] = useState<TripFormState>(INITIAL_TRIP_FORM);
  const [budget, setBudget] = useState<BudgetCategories>(INITIAL_BUDGET);
  const [groupMembers, setGroupMembers] = useState<string[]>(INITIAL_GROUP_MEMBERS);
  const [groupExpenses, setGroupExpenses] = useState<GroupExpenseItem[]>(INITIAL_GROUP_EXPENSES);
  const [calendarEvents, setCalendarEvents] = useState<CalendarActivity[]>(INITIAL_CALENDAR_EVENTS);
  const [selectedHotels, setSelectedHotels] = useState<HotelPlaceItem[]>([]);
  const [itinerary, setItinerary] = useState<ItineraryResponse | null>(null);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  useEffect(() => {
    apiFetch<AiStatus>('/api/ai/status')
      .then((status) => {
        setAiStatus(status);
        setPreferredProvider(status.activeProvider);
      })
      .catch(() => {
        // Keep default gemini mode
      });
  }, []);

  const handleUpdateTrip = (patch: Partial<TripFormState>) => {
    setTripForm((prev) => ({...prev, ...patch}));
  };

  const handleAddCalendarEvents = (incoming: CalendarActivity[]) => {
    setCalendarEvents((prev) => [...prev, ...incoming]);
  };

  const isVerifiedAdmin = Boolean(user?.role === 'admin' && user.emailVerified);

  const openAuthModal = (portal: 'traveller' | 'admin' = 'traveller') => {
    setAuthInitialPortal(portal);
    setAuthModalOpen(true);
  };

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', {method: 'POST'}).catch(() => {});
    setAuthToken(null);
    setUser(null);
    if (activeTab === 'profile' || activeTab === 'admin') setActiveTab('overview');
  };

  const content = (
    <div className="flex min-h-screen flex-col bg-[#F7F8FA] text-[#0F172A]">
      {mapsQuotaExceeded && (
        <div className="sticky top-0 z-50 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-xs text-amber-900 shadow-sm md:text-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-amber-950 underline hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-8 px-6">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="whitespace-nowrap shrink-0 font-[var(--font-display)] text-lg font-bold tracking-tight text-slate-900"
          >
            AI Smart Travel
          </button>

          <nav aria-label="Primary navigation" className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex">
            {PRIMARY_NAV.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`whitespace-nowrap shrink-0 border-b-2 py-5 transition-colors ${
                  activeTab === item.id
                    ? 'border-[#1D4ED8] text-slate-900'
                    : 'border-transparent hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {!user && (
              <button
                type="button"
                onClick={() => openAuthModal('admin')}
                className="whitespace-nowrap shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                Admin
              </button>
            )}
            <button
              type="button"
              onClick={() => (user ? setActiveTab('profile') : openAuthModal('traveller'))}
              className="whitespace-nowrap shrink-0 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1E293B]"
            >
              {user ? `${user.name.split(' ')[0]}${isVerifiedAdmin ? ' (Admin)' : ''}` : 'Sign in'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="mx-auto w-full max-w-[1280px] flex-1 px-6 py-8">
        {/* Contextual Workspace Module Bar (kept out of <header>) */}
        <div className="mb-8 flex items-center gap-1 overflow-x-auto border-b border-slate-200 pb-3">
          {WORKSPACE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === tab.id
                  ? 'bg-[#1D4ED8] text-white'
                  : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
          {isVerifiedAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'admin'
                  ? 'bg-[#0F172A] text-white'
                  : 'text-slate-700 hover:bg-slate-200/70 hover:text-slate-900'
              }`}
            >
              Admin
            </button>
          )}
        </div>

        {activeTab === 'overview' && (
          <OverviewHero
            tripForm={tripForm}
            onUpdateTrip={handleUpdateTrip}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'planner' && (
          <PlannerView
            tripForm={tripForm}
            onUpdateTrip={handleUpdateTrip}
            preferredProvider={preferredProvider}
            ollamaConfigured={Boolean(aiStatus?.ollamaConfigured)}
            user={user}
            onRequireAuth={() => setAuthModalOpen(true)}
            itinerary={itinerary}
            onItineraryChange={setItinerary}
            onApplyBudget={setBudget}
            onAddCalendarEvents={handleAddCalendarEvents}
            selectedHotels={selectedHotels}
          />
        )}

        {activeTab === 'agent' && (
          <AgentView
            tripForm={tripForm}
            aiStatus={aiStatus}
            preferredProvider={preferredProvider}
            onChangeProvider={setPreferredProvider}
            onApplyBudget={setBudget}
            onAddCalendarEvents={handleAddCalendarEvents}
          />
        )}

        {activeTab === 'budget' && (
          <BudgetView
            tripForm={tripForm}
            onUpdateTrip={handleUpdateTrip}
            budget={budget}
            onBudgetChange={setBudget}
            user={user}
            onRequireAuth={() => setAuthModalOpen(true)}
          />
        )}

        {activeTab === 'split' && (
          <GroupSplitView
            currency={tripForm.currency}
            members={groupMembers}
            onMembersChange={setGroupMembers}
            expenses={groupExpenses}
            onExpensesChange={setGroupExpenses}
            user={user}
            onRequireAuth={() => setAuthModalOpen(true)}
          />
        )}

        {activeTab === 'map' && (
          <MapExplorerView tripForm={tripForm} mapsApiKey={MAPS_API_KEY} />
        )}

        {activeTab === 'hotels' && (
          <HotelsView
            tripForm={tripForm}
            mapsApiKey={MAPS_API_KEY}
            selectedHotels={selectedHotels}
            onSelectedHotelsChange={setSelectedHotels}
            preferredProvider={preferredProvider}
          />
        )}

        {activeTab === 'calendar' && (
          <CalendarView
            tripForm={tripForm}
            events={calendarEvents}
            onEventsChange={setCalendarEvents}
          />
        )}

        {activeTab === 'weather' && (
          <WeatherView defaultLocation={tripForm.destination || 'Kyoto'} />
        )}

        {activeTab === 'report' && (
          <ReportView
            user={user}
            tripForm={tripForm}
            budget={budget}
            groupMembers={groupMembers}
            groupExpenses={groupExpenses}
            selectedHotels={selectedHotels}
            itinerary={itinerary}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            user={user}
            onRequireAuth={() => setAuthModalOpen(true)}
            onUserUpdated={setUser}
            onLogout={() => void handleLogout()}
            onLoadTrip={(patch) => {
              handleUpdateTrip(patch);
              setActiveTab('planner');
            }}
          />
        )}

        {activeTab === 'admin' && (
          <AdminView
            user={user}
            onOpenAdminLogin={() => openAuthModal('admin')}
          />
        )}
      </main>

      <footer className="mt-12 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 px-6 py-6 text-xs text-slate-500">
          <span>AI Smart Travel</span>
          <span>
            AI budgets and itineraries are planning estimates. Live places, routes, weather, and currency rates come from external APIs.
          </span>
        </div>
      </footer>

      <ChatbotDrawer
        tripForm={tripForm}
        user={user}
        aiStatus={aiStatus}
        preferredProvider={preferredProvider}
        open={chatOpen}
        onToggle={setChatOpen}
      />

      <AuthModal
        open={authModalOpen}
        initialPortal={authInitialPortal}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(signedInUser) => {
          setUser(signedInUser);
          if (signedInUser.preferences?.homeCurrency) {
            handleUpdateTrip({currency: signedInUser.preferences.homeCurrency});
          }
          if (signedInUser.role === 'admin' && signedInUser.emailVerified) {
            setActiveTab('admin');
          }
        }}
      />
    </div>
  );

  if (!MAPS_API_KEY) {
    return content;
  }

  return (
    <APIProvider
      apiKey={MAPS_API_KEY}
      language="en"
      region="US"
    >
      {content}
    </APIProvider>
  );
}
