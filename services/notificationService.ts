import { supabase } from '../lib/supabase.ts';

const BOT_TOKEN = '8476978247:AAFeZzBazbcoVTz4XsBMmc3MY10E6kKUvnE';
const CHAT_ID = '5787803431';

export async function sendTelegramMessage(message: string) {
  if (!BOT_TOKEN) return null;
  try {
    const url = `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: CHAT_ID,
        text: message,
        parse_mode: 'Markdown'
      })
    });
    const result = await response.json();
    return result.ok ? result : null;
  } catch (error) {
    console.error('Telegram Error:', error);
    return null;
  }
}

const isOverdue = (dueTime: string) => {
  const [hours, minutes] = dueTime.split(':').map(Number);
  const now = new Date();
  const due = new Date();
  due.setHours(hours, minutes, 0, 0);
  return now > due;
};

export async function checkPendingTasks(force: boolean = false) {
  // Check if we should run the sweep (every 30 mins)
  const lastCheck = localStorage.getItem('last_ward_sweep');
  const now = Date.now();
  const THIRTY_MINS = 30 * 60 * 1000;

  if (!force && lastCheck && (now - parseInt(lastCheck)) < THIRTY_MINS) {
    return; // Not time yet
  }

  const { data: tasks, error } = await supabase
    .from('reminders')
    .select('*')
    .eq('is_completed', false)
    .order('room', { ascending: true });

  if (error || !tasks || tasks.length === 0) {
    if (force && tasks?.length === 0) {
      await sendTelegramMessage("✅ *Ward Status Report*\n\nAll tasks are currently completed! Excellent work.");
    }
    return;
  }

  // Organize tasks
  const overdue: string[] = [];
  const active: string[] = [];

  tasks.forEach(task => {
    const roomPrefix = task.room === 'Ward' ? 'General' : `R${task.room}`;
    const taskLine = `• [${roomPrefix}] *${task.title}*${task.due_time ? ` (Due ${task.due_time})` : ''}`;
    
    if (task.due_time && isOverdue(task.due_time)) {
      overdue.push(taskLine);
    } else {
      active.push(taskLine);
    }
  });

  // Build Message
  let message = `📋 *WARD STATUS REPORT*\n_${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}_\n\n`;

  if (overdue.length > 0) {
    message += `🔴 *OVERDUE / URGENT*\n${overdue.join('\n')}\n\n`;
  }

  if (active.length > 0) {
    message += `⚪ *ACTIVE TASKS*\n${active.join('\n')}\n\n`;
  }

  message += `\n🕒 _Next update in 30 minutes._`;

  const success = await sendTelegramMessage(message);
  if (success) {
    localStorage.setItem('last_ward_sweep', now.toString());
  }
}
