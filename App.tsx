import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { RoomID, Reminder } from './types.ts';
import { ROOMS } from './constants.tsx';
import { supabase } from './lib/supabase.ts';
import ReminderForm from './components/ReminderForm.tsx';
import RoomCard from './components/RoomCard.tsx';
import SummaryList from './components/SummaryList.tsx';
import { checkPendingTasks } from './services/notificationService.ts';

type View = 'dashboard' | 'directory';

const App: React.FC = () => {
  const [activeView, setActiveView] = useState<View>('dashboard');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [lastSynced, setLastSynced] = useState<Date>(new Date());
  const [isTestingTelegram, setIsTestingTelegram] = useState(false);

  const fetchReminders = useCallback(async () => {
    try {
      setLoading(true);
      const { data, error: supabaseError } = await supabase
        .from('reminders')
        .select('id, title, room, due_time, created_at, completed_at, is_completed, notified')
        .order('created_at', { ascending: false });

      if (supabaseError) {
        if (supabaseError.code === '42P01' || supabaseError.code === '42703') {
          setNeedsSetup(true);
          return;
        }
        throw supabaseError;
      }

      const mapped = (data || []).map(r => ({
        id: r.id,
        title: r.title,
        room: r.room as RoomID,
        dueTime: r.due_time,
        createdAt: Number(r.created_at),
        completedAt: r.completed_at ? Number(r.completed_at) : undefined,
        isCompleted: r.is_completed,
        notified: r.notified || false
      }));

      setReminders(mapped);
      setNeedsSetup(false);
      setLastSynced(new Date());
    } catch (err: any) {
      console.error('Fetch Error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleManualReport = async () => {
    setIsTestingTelegram(true);
    try {
      await checkPendingTasks(true);
      alert("Status Report sent to Telegram!");
    } catch (e) {
      alert("Failed to send report.");
    } finally {
      setIsTestingTelegram(false);
    }
  };

  useEffect(() => {
    fetchReminders();

    const channel = supabase
      .channel('ward_realtime_v7')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reminders' }, () => {
        setLastSynced(new Date());
        fetchReminders();
      })
      .subscribe();

    const handleResize = () => {
      if (window.innerWidth < 1024) setIsSidebarOpen(false);
      else setIsSidebarOpen(true);
    };
    
    const alertInterval = setInterval(() => {
      checkPendingTasks().catch(err => {
        if (err.code === '42703') setNeedsSetup(true);
      });
    }, 60 * 1000);

    window.addEventListener('resize', handleResize);
    handleResize();

    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener('resize', handleResize);
      clearInterval(alertInterval);
    };
  }, [fetchReminders]);

  const handleAddReminder = useCallback(async (title: string, room: RoomID, dueTime?: string) => {
    const newId = Math.random().toString(36).substring(2, 15);
    const createdAt = Date.now();
    const { error } = await supabase
      .from('reminders')
      .insert([{ 
        id: newId, title, room, due_time: dueTime, 
        created_at: createdAt, is_completed: false, notified: false 
      }]);
    if (error) alert(`Error: ${error.message}`);
  }, []);

  const handleToggleReminder = useCallback(async (id: string) => {
    const target = reminders.find(r => r.id === id);
    if (!target) return;
    const nextState = !target.isCompleted;
    const { error } = await supabase
      .from('reminders')
      .update({ is_completed: nextState, completed_at: nextState ? Date.now() : null })
      .eq('id', id);
    if (error) alert(`Error: ${error.message}`);
  }, [reminders]);

  const handleDeleteReminder = useCallback(async (id: string) => {
    const { error } = await supabase.from('reminders').delete().eq('id', id);
    if (error) alert(`Error: ${error.message}`);
  }, []);

  const groupedReminders = useMemo(() => {
    const groups: Record<string, Reminder[]> = {};
    ROOMS.forEach(room => groups[room] = []);
    reminders.forEach(r => { if (groups[r.room]) groups[r.room].push(r); });
    return groups;
  }, [reminders]);

  if (needsSetup) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-center">
        <div className="max-w-md w-full bg-white rounded-[40px] shadow-2xl p-10 border border-slate-100">
          <div className="w-16 h-16 bg-emerald-600 rounded-3xl flex items-center justify-center mb-8 shadow-lg mx-auto">
            <svg className="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 7v10c0 2 2 4 6 4s6-2 6-4V7M4 7c0 2 2 4 6 4s6-2 6-4" /></svg>
          </div>
          <h2 className="text-2xl font-black text-slate-900 mb-4">Connection Required</h2>
          <p className="text-slate-500 mb-8 font-medium">Database link missing. Please configure your clinical database.</p>
          <button onClick={fetchReminders} className="w-full py-4 bg-emerald-600 text-white font-black rounded-2xl shadow-xl hover:bg-emerald-700 transition-all uppercase tracking-widest text-sm">Retry System Link</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-row min-h-screen bg-[#fcfdfe] relative overflow-x-hidden">
      {/* Mobile Header - Always visible on small screens when sidebar is hidden */}
      <div className={`lg:hidden fixed top-0 left-0 right-0 h-16 bg-white border-b border-slate-100 flex items-center px-4 z-40 transition-opacity duration-300 ${isSidebarOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
        <button 
          onClick={() => setIsSidebarOpen(true)} 
          className="p-2.5 text-slate-600 hover:bg-slate-50 rounded-xl mr-3 active:scale-90 transition-all"
          aria-label="Open Navigation Menu"
        >
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 6h16M4 12h16m-16 6h12" /></svg>
        </button>
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-emerald-600 rounded-lg flex items-center justify-center shadow-md">
            <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
          </div>
          <span className="font-black text-slate-900 tracking-tight uppercase text-sm">Reminder System</span>
        </div>
      </div>

      {/* Sidebar Overlay for Mobile Only */}
      {isSidebarOpen && (
        <div 
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[55] lg:hidden animate-in fade-in duration-300" 
          onClick={() => setIsSidebarOpen(false)} 
        />
      )}

      {/* Persistent Sidebar with Left Toggle */}
      <aside 
        className={`fixed lg:sticky top-0 left-0 h-screen bg-white border-r border-slate-100 transition-all duration-300 ease-in-out z-[60] flex flex-col shadow-2xl lg:shadow-none ${
          isSidebarOpen ? 'w-72 translate-x-0' : 'w-0 lg:w-20 -translate-x-full lg:translate-x-0'
        } overflow-hidden`}
      >
        {/* Sidebar Header Container */}
        <div className={`h-20 flex items-center transition-all duration-300 border-b border-slate-50 ${isSidebarOpen ? 'px-6' : 'px-0 justify-center'}`}>
          <button 
            onClick={() => setIsSidebarOpen(!isSidebarOpen)} 
            className={`p-2.5 rounded-xl transition-all active:scale-90 ${isSidebarOpen ? 'text-slate-400 hover:text-emerald-600 hover:bg-emerald-50' : 'text-emerald-600 bg-emerald-50'}`}
            aria-label={isSidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
          >
            <svg className={`w-6 h-6 transition-transform duration-500 ${!isSidebarOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
            </svg>
          </button>
          
          <div className={`flex items-center gap-3 ml-4 transition-all duration-300 ${!isSidebarOpen ? 'opacity-0 scale-90 pointer-events-none w-0 overflow-hidden' : 'opacity-100 scale-100'}`}>
            <div className="w-9 h-9 bg-emerald-600 rounded-xl flex items-center justify-center shadow-lg shadow-emerald-200">
              <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            </div>
            <div className="flex flex-col">
              <span className="font-black text-slate-900 tracking-tighter leading-none whitespace-nowrap">REMINDER</span>
              <span className="font-bold text-emerald-600 text-[10px] uppercase tracking-widest mt-0.5 whitespace-nowrap">SYSTEM</span>
            </div>
          </div>
        </div>

        {/* Sidebar Navigation */}
        <nav className={`flex-1 space-y-2 mt-6 overflow-y-auto transition-all duration-300 ${isSidebarOpen ? 'px-4' : 'px-0 flex flex-col items-center'}`}>
          <button 
            onClick={() => { setActiveView('dashboard'); if(window.innerWidth < 1024) setIsSidebarOpen(false); }}
            title="Dashboard"
            className={`flex items-center rounded-2xl font-bold transition-all group ${
              activeView === 'dashboard' ? 'bg-emerald-600 text-white shadow-xl shadow-emerald-200' : 'text-slate-500 hover:bg-slate-50'
            } ${isSidebarOpen ? 'w-full gap-4 px-4 py-3.5' : 'p-3.5'}`}
          >
            <svg className={`w-6 h-6 flex-shrink-0 transition-colors ${activeView === 'dashboard' ? 'text-white' : 'text-slate-400 group-hover:text-emerald-500'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" /></svg>
            <span className={`whitespace-nowrap transition-opacity duration-200 ${!isSidebarOpen ? 'hidden opacity-0' : 'opacity-100'}`}>Dashboard</span>
          </button>
          
          <button 
            onClick={() => { setActiveView('directory'); if(window.innerWidth < 1024) setIsSidebarOpen(false); }}
            title="Ward Directory"
            className={`flex items-center rounded-2xl font-bold transition-all group ${
              activeView === 'directory' ? 'bg-emerald-600 text-white shadow-xl shadow-emerald-200' : 'text-slate-500 hover:bg-slate-50'
            } ${isSidebarOpen ? 'w-full gap-4 px-4 py-3.5' : 'p-3.5'}`}
          >
            <svg className={`w-6 h-6 flex-shrink-0 transition-colors ${activeView === 'directory' ? 'text-white' : 'text-slate-400 group-hover:text-emerald-500'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>
            <span className={`whitespace-nowrap transition-opacity duration-200 ${!isSidebarOpen ? 'hidden opacity-0' : 'opacity-100'}`}>Directory</span>
          </button>
        </nav>

        {/* Sidebar Status Footer */}
        <div className={`mt-auto p-4 space-y-3 shrink-0 transition-all duration-300 ${!isSidebarOpen ? 'items-center' : ''}`}>
          <button 
            onClick={handleManualReport}
            disabled={isTestingTelegram}
            title="Send Status Update"
            className={`flex items-center justify-center rounded-2xl font-black text-[10px] uppercase tracking-[0.2em] transition-all shadow-sm ${
              isTestingTelegram ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-blue-50 text-blue-600 hover:bg-blue-100 active:scale-95'
            } ${isSidebarOpen ? 'w-full gap-3 py-4' : 'w-12 h-12'}`}
          >
            <svg className={`w-5 h-5 shrink-0 ${isTestingTelegram && 'animate-spin'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
            <span className={!isSidebarOpen ? 'hidden' : 'block'}>{isTestingTelegram ? 'Syncing...' : 'Push Report'}</span>
          </button>

          <div className={`flex items-center gap-4 rounded-3xl transition-all ${isSidebarOpen ? 'bg-emerald-50/50 border border-emerald-100/50 p-4' : 'justify-center p-0'}`}>
            <div className="relative shrink-0">
              <div className="w-3 h-3 bg-emerald-500 rounded-full animate-pulse shadow-[0_0_12px_rgba(16,185,129,0.4)]"></div>
              <div className="absolute inset-0 w-3 h-3 bg-emerald-400 rounded-full animate-ping opacity-40"></div>
            </div>
            {isSidebarOpen && (
              <div className="flex flex-col min-w-0">
                <span className="text-[10px] font-black text-emerald-900 uppercase tracking-widest leading-none">Status</span>
                <span className="text-[8px] font-bold text-emerald-500 uppercase tracking-tighter mt-1 truncate">Online</span>
              </div>
            )}
          </div>

          <div className={`flex items-center gap-4 rounded-3xl transition-all ${isSidebarOpen ? 'bg-amber-50/50 border border-amber-100/50 p-4' : 'justify-center p-0'}`}>
            <div className="relative shrink-0">
              <div className="w-3 h-3 bg-amber-500 rounded-full shadow-[0_0_12px_rgba(245,158,11,0.4)]"></div>
            </div>
            {isSidebarOpen && (
              <div className="flex flex-col min-w-0">
                <span className="text-[10px] font-black text-amber-900 uppercase tracking-widest leading-none">Last Sync</span>
                <span className="text-[8px] font-bold text-amber-500 uppercase tracking-tighter mt-1 truncate">
                  {lastSynced.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 lg:p-10 p-4 pt-20 lg:pt-10 overflow-y-auto min-w-0">
        <div className="max-w-6xl mx-auto">
          {activeView === 'dashboard' ? (
            <div className="space-y-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
              <header className="flex flex-col md:flex-row md:items-end justify-between gap-6">
                <div>
                  <h2 className="text-4xl lg:text-7xl font-black text-slate-900 tracking-tight mb-2">Reminder System</h2>
                  <p className="text-slate-400 font-semibold text-lg max-w-lg leading-snug">Unified clinical task management for frontline ward staff.</p>
                </div>
                <div className="flex gap-4">
                  <div className="bg-white border border-slate-100 rounded-[2rem] p-6 flex flex-col min-w-[140px] shadow-sm">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Active Tasks</span>
                    <span className="text-3xl font-black text-emerald-600">{reminders.filter(r => !r.isCompleted).length}</span>
                  </div>
                  <div className="bg-white border border-slate-100 rounded-[2rem] p-6 flex flex-col min-w-[140px] shadow-sm">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Completed</span>
                    <span className="text-3xl font-black text-slate-200">{reminders.filter(r => r.isCompleted).length}</span>
                  </div>
                </div>
              </header>

              <div className="relative z-10">
                <ReminderForm onAdd={handleAddReminder} />
              </div>

              <div className="pb-24">
                <SummaryList 
                  reminders={reminders} 
                  onToggle={handleToggleReminder} 
                  onDelete={handleDeleteReminder} 
                />
              </div>
            </div>
          ) : (
            <div className="space-y-10 animate-in fade-in slide-in-from-right-4 duration-500 pb-24">
              <header>
                <h2 className="text-4xl lg:text-7xl font-black text-slate-900 tracking-tight">Ward Directory</h2>
                <p className="text-slate-400 font-semibold text-lg mt-2">Distribution of clinical clinical activities by location.</p>
              </header>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {ROOMS.map(room => (
                  <RoomCard key={room} room={room} reminders={groupedReminders[room]} onToggle={handleToggleReminder} onDelete={handleDeleteReminder} />
                ))}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default App;