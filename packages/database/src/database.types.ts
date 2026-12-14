/** Baseline migration contract. Regenerate from the connected Supabase schema before adding new migrations. */
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];
export type ApplicationRow = {
  id: string;
  owner_id: string;
  source_key: string;
  stage: string;
  data: Json;
  created_at: string;
};
export type SettingsRow = {
  owner_id: string;
  data: Json;
  paused: boolean;
  live_enabled: boolean;
  dry_run_reviewed: boolean;
};
export type WorkMessage = {
  msg_id: number;
  read_ct: number;
  enqueued_at: string;
  vt: string;
  message: { owner: string; kind: "evaluate"; id: string };
};
export type ReservationRow = {
  application_id: string;
  owner_id: string;
  local_day: string;
  created_at: string;
};
