import { supabase } from '../lib/supabase';
import type { AppNotification } from '../types';
import { must, rpc } from './api';

export const listNotifications = (limit = 100) =>
  must<AppNotification[]>(supabase.from('notifications').select('id, room_id, task_id, type, title, body, read_at, created_at').order('created_at', { ascending: false }).limit(limit));
export const markRead = (ids: string[] | null) => rpc('mark_notifications_read', { p_ids: ids });
