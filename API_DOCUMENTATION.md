# MediCore API Documentation

- **OpenAPI 3.0.3 Spec:** [docs/api/openapi.json](docs/api/openapi.json) (also served at `GET /api/v1/docs/openapi.json`)
- **Postman Collection:** [docs/api/medicore.postman_collection.json](docs/api/medicore.postman_collection.json)

## Response Envelope
Success responses return:
```json
{
  "success": true,
  "data": {},
  "meta": { "page": 1, "limit": 20, "total": 1, "totalPages": 1, "correlationId": "uuid" }
}
```
Error responses return:
```json
{
  "success": false,
  "error": { "code": "ERROR_CODE", "message": "Human readable message", "correlationId": "uuid" }
}
```

## Core API Examples

### 1. Login
```bash
curl -X POST http://localhost:4000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"doctor.cardio@medicore.synthetic","password":"MediCore#Synthetic2026!"}'
```

### 2. Book Appointment (Conflict-Guarded)
```bash
curl -X POST http://localhost:4000/api/v1/appointments \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"patientId":"<UUID>","doctorId":"<UUID>","departmentId":"<UUID>","startAt":"2026-12-22T10:00:00.000Z","endAt":"2026-12-22T10:30:00.000Z","reason":"Routine synthetic checkup"}'
```

### 3. FastAPI Operational Analytics (Admin/Staff Scoped)
```bash
curl http://localhost:8000/api/v1/analytics/overview \
  -H "Authorization: Bearer <ACCESS_TOKEN>"
```

### 4. FastAPI AI Assistant with HITL
```bash
curl -X POST http://localhost:8000/api/v1/ai/chat \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"message":"Book an appointment for 2026-12-25 in Cardiology","promptVersion":"v2"}'
```
