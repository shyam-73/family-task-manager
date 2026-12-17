export type AccountType = 'parent' | 'child';
export type RoomRole = 'owner' | 'parent' | 'child';
export type PermKey = 'manage_members' | 'approve_joins' | 'manage_tasks' | 'review' | 'view_location';
export type TaskStatus = 'PENDING' | 'SUBMITTED' | 'COMPLETED' | 'REJECTED' | 'MISSED' | 'CANCELLED';
export type ProofType = 'PHOTO' | 'VIDEO';
export type Priority = 'low' | 'medium' | 'high';

export interface Profile { id: string; email: string; display_name: string; account_type: AccountType; created_at: string }
export interface Room { id: string; name: string; owner_id: string; timezone: string; location_enabled: boolean; proof_retention_days: number | null; created_at: string }
export interface PermFlags {
  can_manage_members: boolean; can_approve_joins: boolean; can_manage_tasks: boolean;
  can_review_submissions: boolean; can_view_location: boolean;
}
export interface Membership extends PermFlags {
  room_id: string; user_id: string; role: RoomRole; relationship_label: string | null; joined_at: string;
  family_rooms: Room;
}
export interface DirectoryEntry extends PermFlags {
  user_id: string; display_name: string; role: RoomRole; relationship_label: string | null; joined_at: string;
}
export interface JoinRequestRow { id: string; user_id: string; display_name: string; email: string; account_type: AccountType; created_at: string }
export interface MyJoinRequest { id: string; room_id: string; room_name: string; status: 'pending' | 'approved' | 'rejected' | 'cancelled'; created_at: string; decided_at: string | null }
export interface Invite { id: string; code: string; is_active: boolean; expires_at: string | null; created_at: string }
export interface Task {
  id: string; room_id: string; created_by: string | null; assigned_to: string; title: string; description: string;
  instructions: string; start_at: string; deadline_at: string; reminder_at: string | null; priority: Priority;
  proof_type: ProofType; max_resubmissions: number; attempts: number; status: TaskStatus; created_at: string;
}
export type SubmissionStatus = 'DRAFT' | 'VALIDATED' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'EXPIRED';
export interface Submission {
  id: string; room_id: string; task_id: string; member_id: string; attempt: number; proof_type: ProofType;
  status: SubmissionStatus; submitted_at: string | null; reviewed_by: string | null; reviewed_at: string | null;
  rejection_reason: string | null; created_at: string;
}
export interface Photo { id: string; submission_id: string; storage_path: string; captured_at: string; size_bytes: number }
export interface VideoRow { id: string; submission_id: string; storage_path: string; duration_seconds: number; size_bytes: number }
export type NotificationType =
  | 'task_new' | 'task_upcoming' | 'task_reminder' | 'task_submitted' | 'task_approved' | 'task_rejected'
  | 'deadline_approaching' | 'task_missed' | 'location_unavailable' | 'join_request' | 'join_approved'
  | 'join_rejected' | 'member_removed' | 'role_changed';
export interface AppNotification { id: string; room_id: string | null; task_id: string | null; type: NotificationType; title: string; body: string; read_at: string | null; created_at: string }
export interface LocationRow { user_id: string; display_name: string; lat: number | null; lng: number | null; accuracy_m: number | null; recorded_at: string | null; is_live: boolean }
export interface AuditRow { id: string; actor_id: string | null; action: string; target_user: string | null; details: Record<string, unknown>; created_at: string }
export interface RoomStats {
  members: number; total: number; completed: number; pending: number; missed: number; submitted: number; rejected: number; completion_pct: number;
  daily: { day: string; completed: number; missed: number }[];
  by_member: { user_id: string; name: string; completed: number; missed: number; open: number }[];
}
