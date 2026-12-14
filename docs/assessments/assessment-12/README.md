# Assessment 12: Notifications & Background Jobs
- **Implementation:** [notification.queue.ts](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/api/src/jobs/notification.queue.ts), [notification.routes.ts](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/api/src/modules/notifications/notification.routes.ts).
- **Controls:** BullMQ queue dispatch with graceful DB sandbox fallback (`SENT_SANDBOX`), user-scoped read notifications with IDOR block, admin-only sandbox outbox view.
- **Verified Tests:** [clinical_ops.test.ts](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/api/src/tests/clinical_ops.test.ts).
