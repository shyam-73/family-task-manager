import type { LocationRow } from '../types';
import { rpc } from './api';

export const startSession = (room: string) => rpc<string>('start_location_session', { p_room: room, p_consent: true });
export const pushLocation = (session: string, lat: number, lng: number, acc: number | null) =>
  rpc<boolean>('push_location', { p_session: session, p_lat: lat, p_lng: lng, p_accuracy: acc });
export const endSession = (session: string) => rpc('end_location_session', { p_session: session });
export const reportIssue = (room: string, reason: string) => rpc('report_location_issue', { p_room: room, p_reason: reason });
export const roomLocations = (room: string) => rpc<LocationRow[]>('room_locations', { p_room: room });
export const trail = (room: string, user: string, minutes = 120) =>
  rpc<{ lat: number; lng: number; recorded_at: string }[]>('member_location_trail', { p_room: room, p_user: user, p_minutes: minutes });
