# CRITICAL BUG FIX: QUBRO QR CODE GENERATION AND MOBILE DEVICE PAIRING

Act as a senior full-stack engineer, networking engineer and debugging specialist.

I have an existing project called QUBRO.

CURRENT CRITICAL PROBLEM:

The QR code is not generating correctly. Because of this, smartphones cannot scan the QR code and connect to the computer as computing nodes.

Your primary responsibility is to identify the exact root cause, fix it and verify the entire QR-based connection workflow.

DO NOT redesign the application.

DO NOT replace the existing UI.

DO NOT create a separate demonstration.

Work directly inside the existing repository.

# PHASE 1 — IDENTIFY THE ROOT CAUSE

Inspect the complete QR generation and connection implementation.

Check:

1. QR code generation library.
2. QR component implementation.
3. QR component imports.
4. Dependency installation.
5. Package compatibility.
6. Session creation API.
7. Backend session response.
8. Session token generation.
9. Joining URL construction.
10. Frontend state management.
11. QR rendering conditions.
12. API response parsing.
13. WebSocket initialization.
14. Browser console errors.
15. Backend runtime errors.
16. Network request failures.
17. Environment variable configuration.

Identify why the QR code is not appearing.

Possible causes to investigate:

- QR library missing.
- Incorrect QR library import.
- Invalid QR component properties.
- Session API returning an unexpected response.
- Session creation failing.
- Missing session token.
- Undefined joining URL.
- Incorrect frontend state updates.
- QR component rendering before data is available.
- Invalid URL construction.
- CORS errors.
- Backend unavailable.
- Incorrect API base URL.
- React rendering errors.
- Invalid environment variables.

Do not randomly change libraries.

Find the actual cause first.

# PHASE 2 — REPAIR QR GENERATION

Ensure that a reliable QR generation library is installed and correctly integrated.

Prefer an existing compatible library if one is already configured.

Otherwise, use a suitable maintained React QR library.

The QR must be generated dynamically from the real session joining URL.

Required workflow:

1. User clicks START COMPUTING SESSION.
2. Frontend sends a request to the backend.
3. Backend creates a genuine session.
4. Backend generates a secure random session token.
5. Backend returns session information.
6. Frontend validates the response.
7. Frontend constructs the joining URL.
8. QR library converts the URL into a QR image.
9. QR image appears in the existing QR panel.

The QR must not contain a hardcoded example URL.

It must not contain an undefined value.

It must not contain an empty string.

It must not contain a fake session token.

# PHASE 3 — FIX QR URL GENERATION

Implement separate URL handling for local development and production.

LOCAL DEVELOPMENT:

The QR must contain the computer's accessible LAN IP.

Example:

http://192.168.1.100:5173/join/SESSION_TOKEN

Never generate:

http://localhost:5173/join/SESSION_TOKEN

for a smartphone connection.

Never use 127.0.0.1 or 0.0.0.0 as the QR destination.

Configure the frontend development server to listen on:

0.0.0.0

Configure the backend to accept connections from the local network where appropriate.

Detect the computer's LAN IPv4 address where possible.

If automatic detection is unavailable, provide an explicit configurable LAN URL.

PRODUCTION:

Use the actual deployed HTTPS frontend URL.

Example:

https://qubro.vercel.app/join/SESSION_TOKEN

Use the actual production backend URL for API and WebSocket communication.

Do not mix local and production URLs.

Do not construct public URLs using untrusted forwarded host headers.

# PHASE 4 — REPAIR THE EXISTING QR UI

Keep the existing QUBRO Stitch design unchanged.

Fix the existing QR component.

When no session exists, display:

"No active computing session"

When creating a session, display:

"Creating secure session..."

When successful, display:

- Actual QR code.
- Session ID.
- Connection status.
- Session expiration.
- Number of connected devices.
- Copy joining link button.
- Regenerate QR / New Session action where appropriate.

When QR generation fails, display a meaningful error.

Do not display an empty QR placeholder indefinitely.

Add proper loading and error states.

Ensure the QR is large enough for smartphone camera scanning.

Use an appropriate error correction level and quiet zone.

# PHASE 5 — VERIFY SESSION TOKEN

Inspect the backend token generation.

Requirements:

- Use cryptographically secure random tokens.
- Store the token securely.
- Set an expiration time.
- Validate the token during joining.
- Reject expired tokens.
- Reject revoked sessions.
- Prevent unauthorized node registration.
- Prevent duplicate registration where required.

Never expose database credentials or private backend secrets in the QR code.

The QR should contain only the temporary joining credential required for pairing.

# PHASE 6 — FIX THE MOBILE JOINING PAGE

When the smartphone scans the QR:

It must open:

/join/:sessionToken

Implement or repair this route.

The mobile page must:

1. Extract the session token.
2. Contact the real backend.
3. Validate the session.
4. Display session information.
5. Display device information.
6. Request permission to participate.
7. Register the smartphone.
8. Establish the real-time connection.
9. Send an initial heartbeat.
10. Display connection confirmation.

Show clear states:

- Connecting...
- Session found.
- Awaiting approval.
- Registering device.
- Connected.
- Disconnected.
- Session expired.
- Connection failed.

Add a functional disconnect button.

# PHASE 7 — REPAIR BACKEND COMMUNICATION

Inspect and fix the complete API and WebSocket workflow.

Verify:

POST /api/sessions

GET /api/sessions/:id

POST /api/sessions/:id/join

GET /api/sessions/:id/nodes

GET /api/health

Use the actual routes defined by the existing project. Do not create duplicate endpoints unnecessarily.

Verify:

- Session creation response.
- Token generation.
- Token validation.
- Node registration.
- WebSocket authentication.
- Real-time node notification.
- Heartbeat.
- Disconnection.

Fix CORS and API URL configuration.

Ensure the frontend connects to the correct backend.

# PHASE 8 — ACTUAL LOCALHOST AND LAN TESTING

Run the actual application.

Start the frontend and backend.

Check their logs.

Test the following:

TEST 1:
Open the QUBRO dashboard.

TEST 2:
Click Start Computing Session.

TEST 3:
Verify backend session creation.

TEST 4:
Verify that the frontend receives the session token.

TEST 5:
Verify that the joining URL is correctly constructed.

TEST 6:
Verify that the QR code is rendered.

TEST 7:
Decode the generated QR programmatically and verify that its contents match the actual joining URL.

TEST 8:
Open the joining URL in a browser.

TEST 9:
Verify that the mobile joining page loads.

TEST 10:
Register a test node.

TEST 11:
Verify that the node appears in the desktop dashboard.

TEST 12:
Disconnect the test node.

TEST 13:
Verify that the desktop dashboard updates.

# PHASE 9 — REAL SMARTPHONE VERIFICATION

If physical smartphone access is available:

1. Open QUBRO on the computer.
2. Generate the QR code.
3. Scan it with an actual smartphone camera.
4. Open the joining webpage.
5. Approve participation.
6. Verify successful registration.
7. Check the desktop dashboard.
8. Confirm the real-time connection.
9. Verify heartbeat updates.
10. Disconnect the smartphone.

IMPORTANT:

A Playwright mobile emulator is not proof of a physical smartphone connection.

If physical testing is unavailable, report that honestly and provide the LAN URL and QR code for manual testing.

# PHASE 10 — FINAL TESTING AND ERROR CORRECTION

Run:

- TypeScript checks.
- ESLint.
- Production build.
- Frontend tests.
- Backend tests.
- API integration tests.
- QR generation tests.
- Session tests.
- Mobile registration tests.
- WebSocket tests.

Fix every discovered error.

Repeat the failed tests.

Inspect browser console errors and failed network requests.

Do not hide errors.

# FINAL ACCEPTANCE CRITERIA

The issue is considered fixed ONLY when:

[ ] Session creation works.

[ ] Secure session token is generated.

[ ] Backend returns the correct session data.

[ ] Joining URL is valid.

[ ] QR code is actually generated.

[ ] QR code can be decoded.

[ ] QR contains the correct joining URL.

[ ] QR does not contain localhost for LAN smartphone testing.

[ ] Mobile joining page opens.

[ ] Session token validates.

[ ] Smartphone can register as a node.

[ ] Node appears in the desktop dashboard.

[ ] WebSocket connection works.

[ ] Heartbeat works.

[ ] Disconnect works.

[ ] Error handling works.

[ ] Production build succeeds.

# FINAL REPORT

Provide:

1. Exact root cause of QR failure.
2. Files modified.
3. Dependencies added or repaired.
4. Backend changes.
5. Frontend changes.
5. Session-generation status.
6. QR-generation status.
7. QR decoding test result.
8. LAN URL.
9. Mobile joining URL.
10. WebSocket connection status.
11. Node registration test result.
12. Build and test results.
13. Remaining issues.

Use PASS, FAIL, BLOCKED or NOT TESTED.

Never claim physical smartphone verification unless it was actually performed.

FINAL INSTRUCTION:

DO NOT JUST MAKE THE QR CODE VISIBLE.

MAKE THE ENTIRE QR-BASED COMPUTER-TO-SMARTPHONE CONNECTION FUNCTIONAL.

Start by finding the root cause in the existing codebase, repair it, run the application, generate a real QR code, decode it, test the joining URL and verify actual node registration.

DO NOT STOP UNTIL THE ISSUE IS FIXED OR A SPECIFIC EXTERNAL BLOCKER IS IDENTIFIED.

---

## Notes (recorded by Muse, 17 Dec 2026)
- Bug report received from the user in chat 17 Dec 2026 ~21:49 IST: "The QR code is not generating correctly." Saved verbatim.
- Most likely production root cause: the Render backend is down (DATABASE_URL missing), so session creation fails, no token is issued, and no QR can be generated on qubro.vercel.app. Locally, E2E verified QR generation + decoding works against the local backend. The v3 verification run must confirm the exact root cause (including what the production QR panel shows on session-creation failure — it must show a meaningful error, never an empty placeholder indefinitely) and fix any genuine QR-path defects found.
- Folded into the running v3 verification coordinator as its top priority.
