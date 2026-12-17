const MAP: Record<string, string> = {
  not_authenticated: 'Please sign in again.', forbidden: 'You do not have permission to do that.',
  parent_account_required: 'Only parent accounts can create a Family Room.', invalid_or_expired: 'That invite code is invalid or expired.',
  rate_limited: 'Too many wrong codes. Please wait an hour and try again.', already_member: 'You are already a member of this room.',
  already_pending: 'You already have a pending request for this room.', cooldown: 'Your last request was declined. Try again after 24 hours.',
  too_many_pending: 'This room has too many pending requests right now.', room_full: 'This room has reached its member limit.',
  request_not_pending: 'This request was already handled.', only_owner_can_grant_parent: 'Only the room owner can grant the parent role.',
  account_type_mismatch: 'Only accounts registered as Parent can hold a parent role.', owner_protected: 'The room owner cannot be removed or demoted. Transfer ownership first.',
  cannot_remove_this_member: 'This member cannot be removed.', only_owner_can_remove_parent: 'Only the owner can remove a parent.',
  assignee_not_in_room: 'That person is not a member of this room.', deadline_in_past: 'The deadline must be in the future.',
  deadline_before_start: 'The deadline must be after the start time.', invalid_reminder: 'The reminder must be before the deadline.',
  invalid_title: 'Please enter a task name (max 120 characters).', task_limit_reached: 'This room reached its active task limit.',
  task_not_found: 'Task not found.', task_not_open: 'This task is no longer open for submissions.', task_not_started: 'This task has not started yet.',
  task_expired: 'The deadline has passed. This task can no longer be submitted.', no_resubmissions_left: 'No more resubmissions are allowed for this task.',
  storage_quota_exceeded: 'Storage is full. New uploads are paused — ask the room owner to free space.',
  invalid_photo_count: 'Exactly 4 photos are required.', video_too_short: 'The video must be at least 10 seconds long.',
  duplicate_submission: 'This proof was already submitted.', proof_not_validated: 'The files could not be verified. Please retake and try again.',
  invalid_file_type: 'A file had an unsupported type.', invalid_file_size: 'A file was too large or too small.',
  file_signature_mismatch: 'A file did not match its declared type and was rejected.', invalid_capture_time: 'The capture time looks invalid. Retake the proof.',
  rejection_reason_required: 'Please write a reason for the rejection.', cannot_review_own_submission: 'You cannot review your own submission.',
  consent_required: 'Location sharing needs your explicit consent.', children_only: 'Only child members share location.',
  location_disabled: 'Location sharing is switched off for this room.', session_closed: 'The location session ended.',
  room_limit_reached: 'You reached the maximum number of rooms you can own.', owns_rooms: 'Transfer ownership or delete your rooms before deleting the account.',
  not_a_member: 'You are not a member of this room.',
};
export function friendly(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  const key = Object.keys(MAP).find((k) => msg.includes(k));
  if (key) return MAP[key];
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'You appear to be offline. Check your connection and try again.';
  if (/Invalid login credentials/i.test(msg)) return 'Incorrect email or password.';
  if (/Email not confirmed/i.test(msg)) return 'Please verify your email first — check your inbox.';
  if (/rate limit|too many requests|over_.*_rate_limit/i.test(msg)) return 'Too many attempts. Please wait a moment and try again.';
  if (/User already registered/i.test(msg)) return 'An account with this email already exists.';
  if (/Bucket not found|exceeded|quota|Payload too large|413/i.test(msg)) return 'Storage limit reached. New uploads are paused.';
  if (/JWT expired|invalid.*jwt/i.test(msg)) return 'Your session expired. Please sign in again.';
  return msg || 'Something went wrong. Please try again.';
}
