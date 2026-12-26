ALTER TABLE "data_subject_requests" DROP CONSTRAINT "dsr_status_valid";--> statement-breakpoint
ALTER TABLE "suppression_list" DROP CONSTRAINT "suppression_list_kind_valid";--> statement-breakpoint
ALTER TABLE "data_subject_requests" ADD CONSTRAINT "dsr_status_valid" CHECK ("data_subject_requests"."status" in ('open', 'in_progress', 'done', 'rejected', 'unidentified'));--> statement-breakpoint
ALTER TABLE "suppression_list" ADD CONSTRAINT "suppression_list_kind_valid" CHECK ("suppression_list"."value_kind" in ('email', 'phone', 'domain', 'identity'));