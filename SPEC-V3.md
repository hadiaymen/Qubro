# QUBRO — MASTER ENGINEERING, DEBUGGING & END-TO-END VERIFICATION

## ROLE

Act as a senior software architect, full-stack developer, distributed systems engineer, networking engineer, DevOps engineer, security engineer and QA automation specialist.

You are working on my EXISTING QUBRO repository.

Your responsibility is to inspect, repair, complete, execute, test, verify and deploy the actual application.

This is NOT a request to create another project.

This is NOT a request to generate sample code.

This is NOT a request to make the dashboard look functional.

I need the existing QUBRO application to work completely, particularly its QR-based smartphone connection and distributed computing functionality.

You must work directly inside the existing repository.

---

# PHASE 1 — COMPLETE EXISTING REPOSITORY AUDIT

Before changing anything, inspect the entire repository.

Identify:

1. Frontend framework and architecture.
2. Backend framework and architecture.
3. Existing API endpoints.
4. Database configuration.
5. WebSocket implementation.
6. QR generation implementation.
7. Mobile connection implementation.
8. Distributed computing implementation.
9. GLB upload and processing functionality.
10. Existing authentication and session management.
11. Existing environment variables.
12. GitHub repository and current branch.
13. Vercel deployment configuration.
14. Backend hosting configuration.
15. Existing Stitch-generated UI implementation.

Inspect all relevant source files, dependencies, configuration files and scripts.

Identify:

- Broken functionality.
- Incomplete implementations.
- Disconnected frontend components.
- Incorrect API URLs.
- Invalid WebSocket connections.
- QR generation problems.
- Mobile registration failures.
- Session authentication problems.
- Backend runtime errors.
- Database errors.
- Deployment configuration problems.
- TypeScript errors.
- Build errors.
- Security vulnerabilities.

Create an internal implementation checklist.

DO NOT stop after creating the checklist.

Execute the necessary repairs.

IMPORTANT:

Preserve the existing QUBRO UI and its design system.

Do not redesign the entire application.

Do not remove existing working features.

Do not replace the existing application with a template.

---

# PHASE 2 — VERIFY THE COMPLETE QR CONNECTION SYSTEM

THIS IS THE HIGHEST PRIORITY.

The QR connection must work with actual smartphones.

Do not simply check whether a QR image appears on the dashboard.

Verify the complete connection lifecycle.

## 2.1 Session creation

When the computer user clicks:

START COMPUTING SESSION

The backend must:

1. Generate a unique session ID.
2. Generate a cryptographically secure joining token.
3. Store the session.
4. Set the session expiration.
5. Generate the joining URL.
6. Return the joining information to the frontend.
7. Initialize the real-time communication channel.

Verify that the session actually exists in the backend.

## 2.2 QR generation

Generate a valid QR code containing the actual session joining URL.

Example:

https://qubro.vercel.app/join/SESSION_TOKEN

For local development, generate a mobile-accessible address.

Example:

http://192.168.1.100:5173/join/SESSION_TOKEN

IMPORTANT NETWORKING RULES:

NEVER generate a smartphone QR code containing:

- localhost
- 127.0.0.1
- 0.0.0.0
- An inaccessible internal hostname.

The smartphone must be able to access the computer hosting the application.

Implement environment-aware URL generation.

LOCAL DEVELOPMENT:

- Detect the computer's LAN IPv4 address where possible.
- Use the correct frontend port.
- Bind the development server to 0.0.0.0.
- Ensure the backend is accessible from the LAN.
- Configure the firewall requirements.
- Ensure the phone and computer can communicate over the same network.

PRODUCTION:

- Generate QR codes using the deployed HTTPS frontend URL.
- Use the actual production backend.
- Ensure WebSocket connections use WSS.
- Never expose internal development addresses.

Do not blindly trust forwarded host headers when constructing public URLs. Use explicitly configured public frontend and backend origins.

## 2.3 QR validation

Implement automatic QR URL validation.

Verify:

- QR contains a valid URL.
- Session token exists.
- Token has not expired.
- Session is active.
- Joining endpoint is accessible.
- Mobile page loads successfully.
- Invalid tokens are rejected.
- Expired tokens display a meaningful error.
- Revoked sessions cannot accept new devices.

Add a copy-link option alongside the QR code.

---

# PHASE 3 — ACTUAL MOBILE DEVICE CONNECTION

Create and verify the complete mobile registration workflow.

When a smartphone scans the QR code:

1. Open the QUBRO mobile webpage.
2. Read the session token.
3. Contact the real backend.
4. Validate the joining token.
5. Display the session information.
6. Display device capability information.
7. Ask the user to approve participation.
8. Register the smartphone.
9. Establish a persistent real-time connection.
10. Send an initial heartbeat.
11. Update the desktop dashboard.

The smartphone must appear in the computer dashboard automatically.

Display actual information:

- Device ID.
- Device name.
- Browser.
- Operating system where detectable.
- Connection status.
- CPU concurrency estimate.
- Web Worker support.
- WebAssembly support.
- WebGPU availability.
- Network status.
- Assigned workload.
- Completed task count.

Do not invent device specifications.

Use browser-supported APIs and mark unavailable information as unknown.

## 3.1 Multiple device connections

Test:

- One smartphone.
- Two smartphones.
- Three smartphones.
- Multiple devices reconnecting.
- Duplicate registration.
- Expired joining token.
- Disconnected devices.
- Session termination.

Each device must have a unique node identity.

Do not count a device as connected merely because its registration request succeeded.

A node should be considered online only after its authenticated real-time connection and heartbeat have been established.

## 3.2 Connection management

Implement:

- Automatic heartbeat.
- Connection timeout.
- Reconnection.
- Disconnection detection.
- Session revocation.
- Duplicate device handling.
- Node removal.
- Graceful cleanup.

If a smartphone disconnects, update the desktop dashboard immediately.

Do not leave disconnected devices displayed as active.

---

# PHASE 4 — REAL DISTRIBUTED COMPUTING VERIFICATION

Do not stop after connecting smartphones.

Verify that they actually perform computational work.

Use the existing QUBRO distributed computing architecture.

The initial supported operation must be:

DISTRIBUTED VERTEX TRANSFORMATION.

Workflow:

1. Upload a valid GLB model.
2. Parse the model.
3. Extract vertex positions.
4. Generate independent vertex batches.
5. Create computational tasks.
6. Register available nodes.
7. Assign tasks to nodes.
8. Send task data through the real communication channel.
9. Execute the transformation inside a Web Worker on the smartphone.
10. Return the processed vertex data.
11. Validate the returned results.
12. Reconstruct the final output.

Use the same deterministic transformation algorithm for local and distributed execution.

Define the transformation mathematically and use identical input parameters for every execution.

For example:

- Scale vertices.
- Apply a translation.
- Return transformed coordinates.

Ensure that task batches do not overlap unintentionally.

## 4.1 Verify actual mobile processing

On the smartphone, verify:

- A task was received.
- A Web Worker was initialized.
- The computation actually executed.
- A result was generated.
- The result was submitted.
- The backend accepted the result.

The desktop dashboard must display genuine task information.

Do not use fake progress bars.

Do not generate artificial completed-task counts.

Do not mark tasks completed before validating their results.

## 4.2 Result validation

Verify:

- Task ID.
- Session ID.
- Assigned node.
- Input batch.
- Output length.
- Numerical correctness.
- Duplicate result rejection.
- Result ownership.

Compare distributed results with local execution.

Use a defined floating-point tolerance.

The final output must match the local reference computation within that tolerance.

---

# PHASE 5 — FAILURE RECOVERY

Test real failure conditions.

Scenario:

Three smartphones are connected.

All three receive computational workloads.

Disconnect one smartphone while it is processing.

Expected behaviour:

1. Detect the lost connection.
2. Identify unfinished tasks.
3. Mark affected tasks appropriately.
4. Requeue eligible tasks.
5. Redistribute them to available nodes.
6. Continue processing.
7. Collect replacement results.
8. Validate all results.
9. Reconstruct the final output.

Also test:

- Backend restart.
- WebSocket disconnection.
- Internet interruption.
- Invalid task result.
- Expired session.
- Duplicate task submission.
- Smartphone browser suspension.
- Failed Web Worker.
- Database interruption.

The application must recover safely wherever possible.

Never silently discard unfinished work.

---

# PHASE 6 — LOCALHOST AND LAN TESTING

You MUST run the actual application.

Do not just inspect its source code.

First inspect the existing package scripts and determine the correct development commands.

Start the required services:

- Frontend.
- Backend.
- Database.
- WebSocket server.
- Supporting services.

Verify each service independently.

Check:

- Frontend accessibility.
- Backend health endpoint.
- Database connectivity.
- API responses.
- WebSocket handshake.
- Session creation.
- QR generation.
- Mobile joining.
- Node registration.
- Task execution.
- Result submission.

## IMPORTANT: SMARTPHONE ACCESS

My development computer and smartphone must be able to communicate.

Configure the frontend and backend for LAN access.

Do not assume that opening:

http://localhost:5173

on a smartphone will access the computer.

Use the computer's LAN IP address.

Ensure that:

- Frontend binds to 0.0.0.0.
- Backend binds to an accessible interface.
- Firewall rules permit the required ports.
- The QR uses the computer's LAN IP.
- The phone and computer are on the same Wi-Fi network.
- The mobile browser can access the joining page.

If the browser requires a secure context for a particular API, use an appropriate HTTPS development tunnel or production HTTPS environment.

Do not disable browser security to make a test pass.

If the LAN network prevents device-to-device communication, diagnose the network restriction rather than pretending the connection works.

---

# PHASE 7 — AUTOMATED TESTING

Use the existing test framework if available.

Otherwise, configure suitable testing tools.

Recommended:

- Vitest.
- Playwright.
- API integration tests.
- WebSocket integration tests.

Create tests for:

QR generation:
- Valid URL.
- Correct session token.
- Invalid session.
- Expired token.

Mobile registration:
- Successful joining.
- Invalid token.
- Duplicate registration.
- Multiple devices.
- Reconnection.

Distributed computing:
- Task generation.
- Task allocation.
- Worker execution.
- Result submission.
- Result validation.
- Failed-task redistribution.

GLB processing:
- Valid GLB.
- Invalid GLB.
- Corrupted GLB.
- Empty geometry.
- Large model handling.

Security:
- Unauthorized joining.
- Unauthorized task submission.
- Cross-session access.
- Expired credentials.
- Invalid payloads.

Run the complete test suite.

Fix discovered problems.

Rerun failed tests after fixing them.

Do not hide failing tests.

---

# PHASE 8 — ACTUAL BROWSER VERIFICATION

Use Playwright or an available browser automation tool.

Open the running QUBRO application.

Verify:

1. Dashboard loads.
2. Navigation works.
3. Session creation works.
4. QR code appears.
5. QR URL is correct.
6. Mobile joining page loads.
7. Device registration works.
8. Desktop node list updates.
9. Processing can start.
10. Tasks are distributed.
11. Results return.
12. Final output is generated.
13. Disconnect functionality works.

Test desktop and mobile responsive layouts.

Inspect the browser console.

Inspect backend logs.

Inspect failed network requests.

Fix all errors that affect functionality.

Do not treat a successful HTTP response as proof that an entire workflow works.

---

# PHASE 9 — PHYSICAL SMARTPHONE VERIFICATION

IMPORTANT:

A desktop browser emulator is not equivalent to testing a real smartphone.

If physical smartphones are available:

1. Display the actual QR code on the computer.
2. Scan it using the smartphone camera.
3. Open the joining webpage.
4. Approve participation.
5. Verify the device appears on the desktop.
6. Start an actual computational task.
7. Verify execution on the smartphone.
8. Verify result delivery.
9. Disconnect the smartphone.
10. Verify failure recovery.

Repeat using multiple devices where available.

If you cannot physically operate a smartphone, do not claim physical QR scanning or real-device verification was completed.

Instead:

- Complete all automated tests.
- Verify the LAN-accessible QR URL.
- Test the mobile page using browser automation.
- Provide the exact URL and QR code for manual physical testing.
- Clearly identify the remaining physical verification step.

Do not fabricate test results.

---

# PHASE 10 — UI AND STITCH INTEGRATION

Preserve the existing Stitch-generated QUBRO design.

Check that:

- QR panel is connected to the actual session API.
- Device count comes from backend state.
- Connected node cards show real devices.
- Processing indicators reflect actual task states.
- Activity feed uses actual events.
- Disconnect buttons perform real actions.
- Upload interface uses the real GLB processing engine.
- Mobile interface uses the real registration workflow.

Remove any fake or hardcoded dashboard information.

Do not compromise the existing premium design.

Maintain the current QUBRO dark liquid-glass visual identity.

Keep the interface minimal, responsive and understandable.

---

# PHASE 11 — GITHUB VERIFICATION

Inspect:

- Current branch.
- Git status.
- Existing remote.
- Existing commits.
- Uncommitted user changes.

Preserve the existing repository.

After successful implementation:

1. Run lint.
2. Run type checking.
3. Run tests.
4. Run production build.
5. Check for exposed secrets.
6. Review changed files.
7. Commit the changes.
8. Push to the existing GitHub repository.

Never overwrite unrelated changes.

Never push environment files or private credentials.

Verify the pushed commit.

---

# PHASE 12 — VERCEL AND BACKEND DEPLOYMENT

Inspect the existing deployment configuration.

Deploy the frontend to the existing QUBRO Vercel project.

Target:

https://qubro.vercel.app

The requested custom domain:

https://www.qudronodes.vercel.app

must only be considered active after successful domain and DNS verification.

Configure:

- Production API URL.
- Production WebSocket URL.
- Database connection.
- CORS.
- Environment variables.
- File upload storage.
- Session configuration.
- HTTPS.
- WebSocket authentication.

IMPORTANT:

Do not attempt to host a persistent WebSocket coordinator on ordinary Vercel serverless functions.

Keep the frontend on Vercel and use an appropriate persistent backend hosting environment.

Verify the deployed application independently.

Do not assume that a successful Vercel deployment means the backend is working.

Test the production QR connection using the actual production URL.

---

# PHASE 13 — FINAL ACCEPTANCE TEST

The following workflow determines whether QUBRO is genuinely working.

Run this exact sequence:

TEST A — COMPUTER

1. Open QUBRO.
2. Upload a valid GLB.
3. Verify 3D rendering.
4. Select vertex transformation.
5. Create a session.
6. Generate QR code.

TEST B — MOBILE

7. Scan the QR using a smartphone.
8. Open the mobile page.
9. Approve participation.
10. Register the device.
11. Verify desktop notification.
12. Repeat with additional smartphones.

TEST C — COMPUTATION

13. Start processing.
14. Verify task generation.
15. Verify task assignment.
16. Verify smartphone Web Worker execution.
17. Receive results.
18. Validate results.
19. Reconstruct the processed model.

TEST D — FAILURE RECOVERY

20. Disconnect one smartphone during processing.
21. Verify its unfinished tasks are detected.
22. Verify task redistribution.
23. Verify remaining devices finish processing.
24. Validate the final output.

TEST E — FINAL VALIDATION

25. Compare distributed execution with local execution.
26. Verify numerical correctness.
27. Verify all completed task records.
28. Verify the final output is downloadable or viewable.
29. Verify session termination.
30. Verify disconnected nodes are removed.

A feature must not be marked complete unless its actual behaviour has been tested.

---

# PHASE 14 — FINAL ENGINEERING REPORT

After completing the work, provide a detailed report.

Include:

## 1. Repository
- Repository URL.
- Branch.
- Commit ID.
- Files modified.

## 2. Frontend
- Framework.
- UI implementation.
- Build status.
- Browser verification.

## 3. Backend
- Architecture.
- API status.
- WebSocket status.
- Database status.

## 4. QR CONNECTION
- QR generation status.
- Actual joining URL.
- Token validation status.
- Session expiration status.
- LAN connectivity status.
- Production connectivity status.

## 5. MOBILE
- Device registration status.
- Real-time connection status.
- Device capability detection.
- Task execution status.
- Result submission status.

## 6. DISTRIBUTED COMPUTING
- Task generation.
- Task assignment.
- Worker execution.
- Result collection.
- Validation.
- Failure redistribution.

## 7. TESTING
Provide a table:

| Test | Result | Evidence |
|------|--------|----------|
| Frontend startup | | |
| Backend startup | | |
| Database connection | | |
| QR generation | | |
| QR URL validation | | |
| Mobile page access | | |
| Real smartphone pairing | | |
| Multiple device pairing | | |
| WebSocket communication | | |
| Task execution | | |
| Result submission | | |
| Failure recovery | | |
| Final output validation | | |
| Production deployment | | |

Use only:

- PASS
- FAIL
- BLOCKED
- NOT TESTED

Do not mark anything PASS without evidence.

## 8. DEPLOYMENT
- Local frontend URL.
- Local backend URL.
- LAN frontend URL.
- Production URL.
- Backend production URL.
- Domain verification.
- Deployment status.

## 9. REMAINING ISSUES

Clearly identify:

- Unresolved errors.
- Missing environment variables.
- Network restrictions.
- Hardware limitations.
- Features requiring physical testing.
- Deployment limitations.

---

# FINAL EXECUTION RULES

1. Work inside the existing repository.
2. Inspect before modifying.
3. Fix root causes rather than hiding errors.
4. Preserve existing working functionality.
5. Preserve the existing Stitch UI.
6. Never generate fake QR connections.
7. Never hardcode connected devices.
8. Never simulate real distributed processing.
9. Never claim localhost works on a smartphone.
10. Never assume a mobile browser supports WebGPU.
11. Never claim physical testing without physical testing.
12. Never mark untested features as complete.
13. Never expose API keys or secrets.
14. Never ignore TypeScript or build errors.
15. Never stop after writing code.
16. Never stop after frontend completion.
17. Never stop after backend completion.
18. Never stop after generating a QR code.
19. Verify actual device registration.
20. Verify actual task execution.
21. Verify actual result collection.
21. Verify actual final output.
22. Push only after reviewing changes and tests.
23. Deploy only after production build verification.

# FINAL COMMAND

BEGIN BY INSPECTING THE EXISTING QUBRO REPOSITORY.

Identify every incomplete or broken component.

Prioritize the QR connection between the computer and real smartphones.

Repair the complete frontend, backend, networking, session management and distributed computing workflow.

Run the application locally.

Verify the LAN connection.

Test the actual QR joining workflow.

Test computational execution and result collection.

Fix every discovered issue and rerun the relevant tests.

Then deploy the verified application and push the completed changes to the existing GitHub repository.

DO NOT RETURN ONLY A PLAN.

EXECUTE THE WORK.

THE FINAL OBJECTIVE IS A GENUINELY WORKING QUBRO APPLICATION WHERE A COMPUTER CAN CONNECT REAL SMARTPHONES THROUGH A QR CODE, DISTRIBUTE ACTUAL COMPUTATIONAL WORKLOADS, RECEIVE RESULTS AND RECONSTRUCT THE FINAL PROCESSED GLB MODEL.

---

## Notes (recorded by Muse, 17 Dec 2026)
- Spec v3 received from the user in chat 17 Dec 2026 ~21:46 IST. Saved verbatim (one duplicated rule number in the original kept as-is).
- Priority: QR connection with actual smartphones, LAN testing, failure recovery, automated + browser verification, final acceptance test, PASS/FAIL/BLOCKED/NOT TESTED report.
- Folded into the running zip-UI integration coordinator (same codebase — no parallel runs).
- Reality constraints: this VM's LAN is not the user's home network, so the user's phone cannot reach a VM LAN address; physical QR verification needs the production deployment (backend healthy — still blocked on DATABASE_URL) or the user running it on his PC. Per Phase 9: provide the exact URL/QR for manual physical testing and name the remaining step; never claim physical testing.
