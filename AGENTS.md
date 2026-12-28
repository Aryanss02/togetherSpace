# TogetherSpace Project Instructions

## 1. Project Architecture

- Frontend: React 19, TypeScript, Vite, and Tailwind CSS.
- Backend: Node.js, Express 5, and TypeScript.
- Database: PostgreSQL with Prisma.
- Real-time communication: Socket.IO.
- YouTube integration: YouTube Data API v3.

## 2. Existing Features That Must Be Protected

Preserve existing behavior for these features when making changes:

- User registration, login, and authentication.
- Dashboard and room listing.
- Room creation, joining, and membership.
- Persistent room chat.
- Watch Together and synchronized YouTube playback.
- Games Hub.
- Multiplayer Tic-Tac-Toe.
- Existing deployment configuration.

## 3. Coding Rules

- Inspect existing code before editing.
- Reuse existing components, APIs, and architecture.
- Avoid unnecessary dependencies.
- Keep frontend and backend types consistent.
- Validate user input on the server.
- Never trust client-provided game state.
- Follow existing TypeScript conventions.
- Handle errors and disconnected sockets properly.
- Do not introduce duplicate implementations.

## 4. Security

- Never expose secrets or environment variables.
- Never hardcode API keys, passwords, or JWT secrets.
- Validate authentication and room membership on the server.
- Protect private room functionality.
- Never execute destructive database commands without explicit approval.

## 5. Database Rules

- Review the existing Prisma schema and migrations before making database changes.
- Never delete or reset production data.
- Create proper migrations for schema changes.
- Preserve existing user and room data.

## 6. Testing and Verification

- Run the relevant frontend and backend builds after changes.
- Add automated tests for new functionality.
- Test existing features affected by changes.
- Report warnings and errors honestly.
- Never claim tests passed if they were not executed.

## 7. Development Workflow

- Work on one feature at a time.
- Explain the implementation plan before substantial changes.
- Review Git changes before finishing.
- Never deploy automatically.
- Ask before destructive or security-sensitive operations.
