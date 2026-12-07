-- Kickoff v2 is replaced by the v3 per-mission action flow (clickup_kickoff via mc_actions and the
-- mission-control-kickoff-v3 n8n workflow). The dashboard's legacy v2 card and its
-- /api/mission-control/kickoff routes are removed, so nothing calls these functions any more.
-- Definitions and the mc_kickoff_approvals history are kept; only execute rights are withdrawn.
-- mc_kickoff_key_valid and mc_kickoff_control_key stay: the v3 actions still use the control key.
revoke all on function public.mc_kickoff_status() from public, anon, authenticated;
revoke all on function public.mc_kickoff_approve_v2(text) from public, anon, authenticated;
revoke all on function public.mc_kickoff_reject_v2(text) from public, anon, authenticated;
revoke all on function public.mc_kickoff_finish_v2(text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.mc_kickoff_reconcile_v2(text, text) from public, anon, authenticated;
revoke all on function public.mc_kickoff_consume_v2(text, uuid, uuid) from public, anon, authenticated;
