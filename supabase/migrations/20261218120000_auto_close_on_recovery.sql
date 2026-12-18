-- Incidents close automatically once recovery is verified (owner's request, 18 Dec 2026: "make closing the incident
-- automatic after recovery"). Recovery is still verified the same way (sensor readings, or a qualified check at the
-- site) and announced once (the "flow restored" message to administrators, owner/operator, committee and the
-- assigned technician); the close follows in the same transaction, audited as a system action, without a second
-- message. Outcome: "fault repaired" when a repair was recorded, otherwise "no action needed", with the reason in words.
-- A fault that comes back after this opens a new incident (supersedes "reopen the recovered incident", 17 Dec).
-- Expand-only: one function redefined. Copied from 20261217020000_fault_recurrence_alerts.sql; change: the close.

create or replace function public._mark_recovered(p_incident uuid, p_method public.recovery_method, p_actor uuid,
  p_channel public.action_channel, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_inc public.incidents;
  v_outcome public.incident_outcome;
  v_reason text;
begin
  update public.incidents set status = 'recovered', recovered_at = now(), recovery_method = p_method
    where id = p_incident and status in ('open', 'acknowledged', 'assigned')
    returning * into v_inc;
  if v_inc.id is null then return; end if;
  perform public._audit(p_actor, p_channel, v_inc.site_id, 'incident', v_inc.id, 'recovery_verified',
    jsonb_build_object('method', p_method, 'note', p_note));
  perform public._notify('incident_recovered', v_inc.site_id, 'incident', v_inc.id, v_inc.id,
    public._incident_data(v_inc.id) || jsonb_build_object('technician_id', v_inc.assigned_to,
      'dedupe', 'recovered:' || (select count(*) from public.audit_log
                                  where entity_id = v_inc.id and action = 'recovery_verified')::text),
    case when v_inc.assigned_to is null then array['admin', 'operator', 'committee']
         else array['admin', 'operator', 'committee', 'technician'] end,
    p_actor);
  perform public._notify_service_restored(v_inc.id);

  -- Automatic close (18 Dec 2026).
  v_outcome := case when v_inc.action_taken is not null then 'fault_repaired'::public.incident_outcome
                    else 'no_action_needed'::public.incident_outcome end;
  v_reason := case p_method when 'telemetry' then 'Closed automatically: recovery verified by the readings.'
                            else 'Closed automatically: recovery confirmed at the site.' end;
  update public.incidents set status = 'closed', closed_at = now(), closed_by = null, outcome = v_outcome,
    close_reason = v_reason where id = v_inc.id and status = 'recovered';
  perform public._audit(null, 'system', v_inc.site_id, 'incident', v_inc.id, 'closed',
    jsonb_build_object('outcome', v_outcome, 'reason', v_reason, 'automatic', true));
end;
$$;

-- Incidents already waiting in "recovered" are closed the same way now (no message: their recovery was announced).
with closed as (
  update public.incidents set status = 'closed', closed_at = now(), closed_by = null,
    outcome = case when action_taken is not null then 'fault_repaired'::public.incident_outcome
                   else 'no_action_needed'::public.incident_outcome end,
    close_reason = case recovery_method when 'telemetry' then 'Closed automatically: recovery verified by the readings.'
                                        else 'Closed automatically: recovery confirmed at the site.' end
  where status = 'recovered'
  returning id, site_id, outcome, close_reason
)
select public._audit(null, 'system', c.site_id, 'incident', c.id, 'closed',
  jsonb_build_object('outcome', c.outcome, 'reason', c.close_reason, 'automatic', true))
from closed c;
