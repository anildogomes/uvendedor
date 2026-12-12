import type { Database as GeneratedDatabase, Json } from "@/integrations/supabase/types";

// Local contracts for the committed CRM migrations; never edit generated Supabase types.
type ServiceRow = GeneratedDatabase["public"]["Tables"]["service_interactions"]["Row"] & {
  seller_type: string | null;
  visit_location: string | null;
  follow_up_of: string | null;
  objective: string | null;
  result_notes: string | null;
  cancel_reason: string | null;
  rescheduled_at: string | null;
  rescheduled_by: string | null;
  record_kind: string | null;
  prospect_id: string | null;
  appointment_id: string | null;
  source_contact_id: string | null;
  previous_appointment_id: string | null;
  next_appointment_id: string | null;
};
type CustomerFields = {
  customer_name: string | null;
  customer_phone: string | null;
  customer_document: string | null;
  customer_city: string | null;
  prospect_company_name: string | null;
  prospect_contact_name: string | null;
  prospect_status: string | null;
  seller_name: string | null;
  company_timezone: string;
  completed_local: string | null;
  company_today: string;
};
type AppointmentRow = ServiceRow & CustomerFields & {
  status_derived: string;
  scheduled_local: string | null;
  origin_kind: string | null;
  origin_subject: string | null;
  origin_scheduled_at: string | null;
  origin_status: string | null;
  origin_completed_at: string | null;
};
type CustomerInteractionRow = Omit<ServiceRow, "assigned_to" | "type"> & CustomerFields & {
  seller_id: string | null;
  interaction_type: string;
  next_action: string | null;
};
type ProspectRow = {
  id: string;
  company_id: string;
  company_name: string;
  status: string;
  created_at: string;
  updated_at: string;
} & Record<
  "contact_name" | "phone" | "whatsapp" | "city" | "owner_id" | "origin" | "first_contact_at"
  | "opportunity" | "customer_id" | "next_contact_at" | "notes" | "created_by" | "document" | "email"
  | "state" | "address" | "seller_type" | "prospect_date" | "loss_reason" | "loss_notes" | "lost_at"
  | "lost_by" | "converted_at" | "converted_by", string | null>;
type HistoryRow = {
  id: string;
  company_id: string;
  action: string;
  created_at: string;
  from_status: string | null;
  to_status: string | null;
  notes: string | null;
  actor_id: string | null;
  previous_values: Json;
  new_values: Json;
};
type InteractionHistoryRow = HistoryRow & {
  interaction_id: string;
  from_scheduled_at: string | null;
  to_scheduled_at: string | null;
  result: string | null;
  interaction_subject: string | null;
  interaction_scheduled_at: string | null;
  interaction_assigned_to: string | null;
  interaction_created_by: string | null;
};
type ProspectOverviewRow = ProspectRow & Record<
  "owner_name" | "seller_type_resolved" | "customer_name" | "customer_phone" | "customer_document"
  | "customer_city" | "last_contact_at" | "last_contact_result" | "last_contact_channel"
  | "next_contact_id" | "next_contact_at_view" | "next_contact_objective" | "follow_up_status" | "next_contact_status", string | null>;
type TimelineRow = {
  event_id: string;
  company_id: string;
  event_at: string;
  event_kind: string;
  created_at: string;
} & Record<
  "interaction_id" | "customer_id" | "resolved_customer_id" | "customer_name" | "prospect_id"
  | "prospect_name" | "channel" | "subject" | "description" | "result" | "result_notes"
  | "next_action" | "seller_id" | "seller_name" | "seller_type" | "status_derived" | "actor_id"
  | "notes" | "origin", string | null>;
type NotificationRow = {
  id: string;
  company_id: string;
  type: string;
  title: string;
  created_at: string;
  severity: string;
} & Record<
  "user_id" | "interaction_id" | "body" | "read_at" | "dedupe_key" | "viewed_at" | "prospect_id"
  | "scheduled_at" | "seller_type" | "seller_name" | "client_name" | "action_kind" | "action_label", string | null>;
type Relation<Row> = { Row: Row; Insert: Partial<Row>; Update: Partial<Row>; Relationships: [] };
type View<Row> = { Row: Row; Relationships: [] };
type Rpc<Args, Returns = Json> = { Args: Args; Returns: Returns };
type CrmFunctionName =
  | "crm_period_bounds" | "crm_company_sellers" | "crm_alerts" | "crm_create_appointment"
  | "crm_register_contact" | "crm_update_appointment" | "crm_reschedule_appointment"
  | "crm_cancel_appointment" | "crm_create_prospect" | "crm_update_prospect"
  | "crm_convert_prospect" | "crm_link_origin" | "crm_link_prospect_customer"
  | "crm_set_prospect_stage" | "crm_alerts_center" | "crm_set_alert_viewed"
  | "crm_sync_alerts" | "crm_management_dashboard";
type CompanyPayload = { p_company: string; p_payload: Json };
type InteractionPayload = { p_interaction: string; p_payload: Json };

export type CrmDatabase = Omit<GeneratedDatabase, "public"> & {
  public: Omit<GeneratedDatabase["public"], "Tables" | "Views" | "Functions"> & {
    Tables: Omit<GeneratedDatabase["public"]["Tables"], "companies" | "service_interactions"> & {
      companies: Relation<GeneratedDatabase["public"]["Tables"]["companies"]["Row"] & { timezone: string }>;
      service_interactions: Relation<ServiceRow>;
      crm_prospects: Relation<ProspectRow>;
      crm_prospect_history: Relation<HistoryRow & { prospect_id: string }>;
      service_interaction_history: Relation<InteractionHistoryRow>;
      crm_notifications: Relation<NotificationRow>;
    };
    Views: GeneratedDatabase["public"]["Views"] & {
      crm_appointments: View<AppointmentRow>;
      crm_customer_interactions: View<CustomerInteractionRow>;
      crm_prospect_overview: View<ProspectOverviewRow>;
      crm_commercial_timeline: View<TimelineRow>;
      crm_classifications: View<{ categoria: string; codigo: string; ordem: number; rotulo: string; valor: string }>;
    };
    Functions: Omit<GeneratedDatabase["public"]["Functions"], CrmFunctionName> & {
      crm_period_bounds: Rpc<{ p_company: string; p_period: string; p_anchor?: string | undefined }, { start_at: string; end_at: string }[]>;
      crm_company_sellers: Rpc<{ p_company: string }>;
      crm_alerts: Rpc<{ p_company: string }>;
      crm_create_appointment: Rpc<CompanyPayload>;
      crm_register_contact: Rpc<{ p_interaction: string; p_result: string; p_notes: string; p_next: Json; p_close: boolean }>;
      crm_update_appointment: Rpc<InteractionPayload>;
      crm_reschedule_appointment: Rpc<{ p_interaction: string; p_scheduled_at: string; p_reason: string }>;
      crm_cancel_appointment: Rpc<{ p_interaction: string; p_reason: string }>;
      crm_create_prospect: Rpc<CompanyPayload>;
      crm_update_prospect: Rpc<{ p_prospect: string; p_payload: Json }>;
      crm_convert_prospect: Rpc<{ p_prospect: string; p_payload: Json }>;
      crm_link_origin: Rpc<{ p_interaction: string; p_origin: string }>;
      crm_link_prospect_customer: Rpc<{ p_prospect: string; p_customer: string }>;
      crm_set_prospect_stage: Rpc<{ p_prospect: string; p_stage: string; p_reason?: string | null; p_notes?: string | null }, string>;
      crm_alerts_center: Rpc<{ p_company: string }>;
      crm_set_alert_viewed: Rpc<{ p_company: string; p_notification?: string | null; p_dedupe_key?: string | null }>;
      crm_sync_alerts: Rpc<{ p_company: string }>;
      crm_management_dashboard: Rpc<{
        p_company: string; p_start: string; p_end: string; p_seller: string | null;
        p_seller_type: string | null; p_channel: string | null; p_status: string | null; p_stage: string | null;
      }>;
    };
  };
};