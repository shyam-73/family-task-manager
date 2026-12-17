import { supabase } from '../lib/supabase';
import type { AuditRow, DirectoryEntry, Invite, JoinRequestRow, Membership, MyJoinRequest } from '../types';
import { callFunction, must, rpc } from './api';


export async function myMemberships(userId: string): Promise<Membership[]> {
  return must<Membership[]>(supabase.from('room_members').select('*, family_rooms(*)').eq('user_id', userId).order('joined_at'));
}
export const createRoom = (name: string, timezone: string) => rpc<{ room_id: string; code: string }>('create_room', { p_name: name, p_timezone: timezone });
export const requestJoin = (code: string) => rpc<{ ok: boolean; error?: string; request_id?: string; room_name?: string }>('request_join', { p_code: code });
export const myJoinRequests = () => rpc<MyJoinRequest[]>('my_join_requests');
export const cancelJoinRequest = (id: string) => rpc('cancel_join_request', { p_request_id: id });
export const listJoinRequests = (room: string) => rpc<JoinRequestRow[]>('list_join_requests', { p_room: room });
export const approveJoin = (id: string, role: 'child' | 'parent', perms: Record<string, boolean>, label: string | null) =>
  rpc('approve_join_request', { p_request_id: id, p_role: role, p_perms: perms, p_label: label });
export const rejectJoin = (id: string) => rpc('reject_join_request', { p_request_id: id });
export async function currentInvite(room: string): Promise<Invite | null> {
  const rows = await must<Invite[]>(supabase.from('room_invites').select('id, code, is_active, expires_at, created_at').eq('room_id', room).order('created_at', { ascending: false }).limit(1));
  return rows[0] ?? null;
}
export const rotateInvite = (room: string, days: number | null) => rpc<string>('rotate_invite', { p_room: room, p_expires_in_days: days });
export const setInviteActive = (room: string, active: boolean) => rpc('set_invite_active', { p_room: room, p_active: active });
export const directory = (room: string) => rpc<DirectoryEntry[]>('room_directory', { p_room: room });
export const updateMember = (room: string, user: string, role: 'parent' | 'child' | null, perms: Record<string, boolean> | null, label: string | null) =>
  rpc('update_member', { p_room: room, p_user: user, p_role: role, p_perms: perms, p_label: label });
export const removeMember = (room: string, user: string) => rpc('remove_member', { p_room: room, p_user: user });
export const leaveRoom = (room: string) => rpc('leave_room', { p_room: room });
export const transferOwnership = (room: string, user: string) => rpc('transfer_ownership', { p_room: room, p_new_owner: user });
export const updateRoom = (room: string, f: { name?: string; timezone?: string; location_enabled?: boolean; retention_days?: number | null; clearRetention?: boolean }) =>
  rpc('update_room', { p_room: room, p_name: f.name ?? null, p_timezone: f.timezone ?? null, p_location_enabled: f.location_enabled ?? null,
    p_retention_days: f.retention_days ?? null, p_clear_retention: f.clearRetention ?? false });
export const auditLogs = (room: string) =>
  must<AuditRow[]>(supabase.from('audit_logs').select('id, actor_id, action, target_user, details, created_at').eq('room_id', room).order('created_at', { ascending: false }).limit(200));
export const updateProfile = (name: string) => rpc('update_profile', { p_display_name: name });
export const deleteRoom = (room: string) => callFunction('delete-room', { room_id: room, confirm: true });
export const deleteAccount = () => callFunction('delete-account', { confirm: true });
