# GoMailSNS

Email and SMS sending API compatible with [Resend](https://resend.com), powered by AWS SES + SNS + Lambda + API Gateway.

## API Details

- **Base URL**: `https://ey8liy6n59.execute-api.us-east-1.amazonaws.com/v1`
- **Auth**: `Authorization: Bearer <API_KEY>`
- **Sender Domain**: `goinnovation.ai`

## Endpoints

### POST /emails

Send a single email.

**Request:**

```json
{
  "from": "GoInnovation <noreply@goinnovation.ai>",
  "to": ["user@example.com"],
  "subject": "Hello World",
  "html": "<p>Hello!</p>",
  "text": "Hello! (plain text fallback)",
  "reply_to": "support@goinnovation.ai",
  "cc": ["cc@example.com"],
  "bcc": ["bcc@example.com"],
  "tags": [
    { "name": "category", "value": "transactional" }
  ],
  "headers": {
    "X-Custom-Header": "value"
  }
}
```

**Response (200):**

```json
{
  "id": "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794"
}
```

### POST /emails/batch

Send up to 100 emails in a single request.

**Request:** Array of email objects (same format as single).

```json
[
  {
    "from": "GoInnovation <noreply@goinnovation.ai>",
    "to": ["user1@example.com"],
    "subject": "Hello User 1",
    "html": "<p>Hello User 1!</p>"
  },
  {
    "from": "GoInnovation <noreply@goinnovation.ai>",
    "to": ["user2@example.com"],
    "subject": "Hello User 2",
    "html": "<p>Hello User 2!</p>"
  }
]
```

**Response (200):**

```json
{
  "data": [
    { "id": "uuid-1" },
    { "id": "uuid-2" }
  ]
}
```

### POST /sms

Send an SMS message via Amazon SNS.

**Request:**

```json
{
  "to": "+5511999999999",
  "message": "Your verification code is 123456",
  "type": "transactional",
  "sender_id": "GoInno"
}
```

| Field | Required | Description |
|-------|----------|-------------|
| `to` | Yes | Phone number in E.164 format (e.g. `+5511999999999`) |
| `message` | Yes | SMS text (max 160 characters) |
| `type` | No | `transactional` (default) or `promotional` |
| `sender_id` | No | Sender ID displayed on the phone (max 11 chars, not supported in all countries) |

**Response (200):**

```json
{
  "id": "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794",
  "sns_message_id": "abcdef-1234-5678"
}
```

## Error Responses

```json
{
  "statusCode": 401,
  "message": "API key is invalid or missing",
  "name": "authentication_error"
}
```

```json
{
  "statusCode": 400,
  "message": "Missing required field: from",
  "name": "validation_error"
}
```

## Migration from Resend

Replace the Resend SDK with a simple HTTP call:

**Before (Resend):**

```javascript
import { Resend } from 'resend'
const resend = new Resend('re_xxxxxxxxx')

const { data, error } = await resend.emails.send({
  from: 'Acme <onboarding@resend.dev>',
  to: ['user@example.com'],
  subject: 'Hello',
  html: '<p>Hello World</p>',
})
```

**After (GoMailSNS):**

```javascript
const response = await fetch('https://ey8liy6n59.execute-api.us-east-1.amazonaws.com/v1/emails', {
  method: 'POST',
  headers: {
    'Authorization': 'Bearer YOUR_API_KEY',
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    from: 'Acme <noreply@goinnovation.ai>',
    to: ['user@example.com'],
    subject: 'Hello',
    html: '<p>Hello World</p>',
  }),
})

const data = await response.json()
// { id: "uuid" }
```

## Infrastructure

| Component | Resource |
|-----------|----------|
| **Lambda** | `gomail-sns-api` (Node.js 20, 256MB) |
| **API Gateway** | HTTP API `gomail-sns` |
| **IAM Role** | `gomail-sns-lambda-role` |
| **SNS** | SMS sending (Transactional + Promotional) |
| **SES Domain** | `goinnovation.ai` (verified + DKIM) |
| **Region** | `us-east-1` |

## Deploy

```bash
API_KEYS="key1,key2" bash deploy.sh
```

Multiple API keys can be set as comma-separated values. Each project can have its own key.

## Environment Variables (Lambda)

| Variable | Description |
|----------|-------------|
| `API_KEYS` | Comma-separated list of valid API keys |
