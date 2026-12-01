### Changed and fixed

- Public AI Inference Utility now records its prompt data policy: deleted chats (prompts and outputs) are removed from active systems within 30 days, subject to legal holds; technical logs are kept no longer than 90 days. The terms also route prompts to the model providers the user enables, who act as independent controllers with their own retention and training practices. Checked 2026-11-28 (#1102, issue #744).
