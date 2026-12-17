# QUBRO — COMPLETE ENGINEERING, IMPLEMENTATION, TESTING & DEPLOYMENT

**Project:** Qubro  
**Tagline:** Your Network Is Your Supercomputer.  
**Primary objective:** Turn the existing Qubro project into a fully functional, tested, GitHub-pushed, and publicly deployed distributed computing platform.

You are acting as the lead full-stack engineer, software architect, UI engineer, QA engineer, DevOps engineer, and deployment specialist for Qubro.

Your responsibility is not simply to review the project or suggest improvements. You must inspect the existing codebase, identify incomplete or broken functionality, implement the missing parts, run the application, test the actual workflows, fix errors, and deploy the working application.

Do not stop after generating code. Verify that the implemented features actually work.

---

# PHASE 1 — COMPLETE PROJECT AUDIT

First, inspect the entire existing Qubro project.

Examine:

- Frontend architecture and components.
- Backend architecture and API endpoints.
- Database configuration and schema.
- Authentication and session management, if implemented.
- WebSocket connections.
- QR-code generation and device pairing.
- Distributed task allocation and execution.
- GLB upload, parsing, and preview.
- Mobile-device interface.
- Stitch-generated UI and assets.
- Environment variables.
- Package dependencies.
- GitHub repository and current branch.
- Existing deployment configuration.

Identify:

1. Features that are fully implemented.
2. Features that are partially implemented.
3. Features that are only UI demonstrations.
4. Features that are not connected to the backend.
5. Broken API endpoints.
6. Missing database operations.
7. Security vulnerabilities.
8. Build errors and runtime errors.
9. Deployment configuration problems.
10. Incomplete user workflows.

Create an internal implementation checklist and use it throughout the task.

Do not replace working code unnecessarily. Preserve the existing architecture wherever practical.

Do not delete existing functionality simply to make the build pass.

---

# PHASE 2 — COMPLETE THE STITCH UI INTEGRATION

The Stitch-generated Qubro design is the primary visual reference.

Inspect the existing Stitch files, screenshots, components, and design assets.

Integrate the actual design into the functional application.

## Visual requirements

Preserve the intended design:

- Dark charcoal and grayscale visual system.
- Premium industrial control-panel appearance.
- Thick off-white borders.
- Rounded rectangular panels.
- Modular dashboard layout.
- Minimal typography.
- Clean spacing.
- Smooth, subtle animations.
- Responsive desktop and mobile layouts.

Use the established palette:

- Background: #252525
- Primary panel: #303030
- Secondary panel: #383838
- Highlight: #454545
- Primary border: #F0F0F0
- Secondary border: #D5D5D5
- Primary text: #F5F5F5
- Secondary text: #B8B8B8
- Muted text: #858585

Do not introduce unrelated colorful gradients or redesign the interface.

## Required pages

Ensure the following pages are implemented and connected:

1. Landing page.
2. Main dashboard.
3. GLB upload and workspace.
4. QR device-pairing page.
5. Connected devices page.
6. Live computation dashboard.
7. Results page.
8. Mobile computing-node page.
9. Settings page.

## UI functionality

Every button, card, navigation item, dropdown, toggle, and action must work.

Remove:

- Dead buttons.
- Placeholder links.
- Fake statistics.
- Static device counts.
- Non-functional animations pretending to represent computation.
- Hardcoded session information.
- Dummy QR codes.

Dashboard statistics must come from actual application state or clearly identified demo data.

The UI must display real backend information wherever the feature is implemented.

The Stitch design must be integrated into the application rather than remaining a disconnected collection of generated screens.

---

# PHASE 3 — COMPLETE BACKEND IMPLEMENTATION

Inspect the existing backend before modifying it.

Implement or repair the following functionality.

## 3.1 Session management

The desktop user must be able to:

1. Open Qubro.
2. Create a computing session.
3. Receive a unique session identifier.
4. Generate a temporary secure joining token.
5. Generate a QR code for that session.
6. View connected computing nodes.
7. Start and stop a computation.
8. View the final results.

Sessions must have proper lifecycle management.

Implement:

- Unique session IDs.
- Secure, temporary joining tokens.
- Token expiration.
- Session status.
- Node registration.
- Node disconnection handling.
- Session termination.
- Cleanup of expired sessions.

Never expose sensitive server credentials in the frontend.

## 3.2 Real-time communication

Implement reliable communication between the desktop client, backend coordinator, and mobile nodes.

Use the existing WebSocket or Socket.IO architecture if available.

Verify:

- Connection establishment.
- Node registration.
- Session updates.
- Task assignment.
- Task completion.
- Result transmission.
- Disconnect notifications.
- Reconnection handling.
- Error reporting.

Avoid relying on simulated events to represent real communication.

## 3.3 Database

Inspect the existing database.

Ensure the application can persist the necessary information, including:

- Users, if authentication exists.
- Computing sessions.
- Registered nodes.
- Task information.
- Task status.
- Computation results.
- Session timestamps.

Use the existing database architecture where practical.

If PostgreSQL and Prisma are already configured, verify the schema, migrations, connection string, and production compatibility.

Do not introduce unnecessary database dependencies.

---

# PHASE 4 — QR CODE AND DEVICE CONNECTION VERIFICATION

This is one of the most important features of Qubro.

The QR code must genuinely connect another device to the active computing session.

Do not use a static QR image or a hardcoded URL.

## Required workflow

1. Open Qubro on the desktop.
2. Create a new session.
3. Generate a unique joining token.
4. Generate a QR code containing the correct public joining URL.
5. Display the QR code on the desktop.
6. Scan it using an Android or iPhone camera.
7. Open the mobile webpage.
8. Validate the joining token through the backend.
9. Display the session information.
10. Ask the user to consent to joining as a computing node.
11. Register the device with the backend.
12. Update the desktop dashboard immediately.
13. Allow the node to receive and execute supported tasks.

## QR validation checklist

Verify all of the following:

- QR code is generated dynamically.
- QR code contains the correct public URL.
- QR code does not contain localhost in production.
- Joining token is unique.
- Joining token expires appropriately.
- Invalid tokens are rejected.
- Expired tokens are rejected.
- Already terminated sessions cannot be joined.
- Unauthorized users cannot join without a valid token.
- The same device cannot register repeatedly through uncontrolled duplicate connections.
- Multiple devices can join one session.
- Disconnected devices are removed or marked offline.
- Desktop receives real-time connection updates.

## Important mobile requirement

Test the QR workflow using a real mobile-accessible URL.

A phone cannot access the desktop computer's `localhost` through its own browser.

For local-network testing, use the computer's LAN IP address and configure the development server to accept connections from the local network.

For public testing, use the deployed frontend URL and ensure the backend is publicly reachable.

Generate a new production QR code using the deployed application URL.

Do not claim that QR pairing works until the complete joining workflow has been tested.

---

# PHASE 5 — GLB PROCESSING AND DISTRIBUTED COMPUTING

Verify that the GLB upload and computation pipeline works end to end.

## GLB workflow

1. Upload a valid GLB file.
2. Validate its file type and size.
3. Parse the file.
4. Display a 3D preview.
5. Extract supported model data.
6. Prepare a supported computational operation.
7. Divide the workload into independent tasks.
8. Assign tasks to available nodes.
9. Receive task results.
10. Validate the results.
11. Reconstruct the final output.
12. Display the result.

Use the existing Three.js or GLTFLoader implementation where possible.

## Critical engineering requirement

A GLB file is a 3D asset, not an executable workload.

Implement a clearly defined computational operation that can be applied to its extracted data.

For example, implement a distributed vertex transformation operation:

- Extract vertex data.
- Divide vertices into independent batches.
- Assign batches to available nodes.
- Execute the transformation in each node's browser.
- Return transformed vertex data.
- Validate returned results.
- Reassemble the output.
- Display the transformed model.

The operation must produce verifiable results.

Do not simply distribute arbitrary tasks and claim that the GLB has been processed.

## Browser computing

Use appropriate technologies based on actual browser capabilities:

- JavaScript.
- Web Workers.
- WebAssembly where beneficial.
- WebGPU when supported.
- CPU fallback for unsupported devices.

Implement capability detection.

Do not assume every smartphone supports WebGPU.

Do not allow a node to consume unlimited CPU or memory.

Provide appropriate controls for users to stop participating.

---

# PHASE 6 — TASK COORDINATION AND RELIABILITY

Implement a proper task management system.

Each task should have:

- Unique task ID.
- Session ID.
- Assigned node.
- Task type.
- Input data reference.
- Execution status.
- Creation timestamp.
- Completion timestamp.
- Result reference.
- Error information.

Required states:

- Pending.
- Assigned.
- Running.
- Completed.
- Failed.
- Reassigned.

Implement:

1. Task allocation.
2. Node availability checks.
3. Task completion tracking.
4. Timeout handling.
5. Failed-task detection.
6. Task reassignment.
7. Duplicate-result protection.
8. Result validation.
9. Session progress updates.

Use a sensible strategy for assigning tasks based on node capability.

Do not assume that adding more devices always improves performance.

Measure task execution time and communication overhead.

Display actual performance information.

---

# PHASE 7 — MOBILE RESPONSIVENESS

The mobile experience must work as a proper browser-based computing node.

Test:

- Android Chrome.
- iOS Safari.
- Different screen sizes.
- QR joining.
- Session validation.
- Consent screen.
- Node registration.
- Task reception.
- Task execution.
- Result transmission.
- Disconnect and reconnect.
- Stop-computing controls.

The mobile interface must match the Qubro Stitch design.

Ensure that mobile users can understand:

- Which session they joined.
- Whether they are connected.
- Whether a task is running.
- How much work they have completed.
- Whether an error occurred.
- How to stop participating.

Account for browser background suspension and mobile resource restrictions.

---

# PHASE 8 — SECURITY AND ERROR HANDLING

Perform a security review before deployment.

Verify:

- Input validation.
- File upload validation.
- File size restrictions.
- Secure session tokens.
- Token expiration.
- CORS configuration.
- WebSocket origin validation.
- Rate limiting.
- API error handling.
- Database access controls.
- Environment variable protection.
- No exposed API keys.
- No hardcoded production credentials.
- No sensitive information in GitHub commits.

Do not expose private backend URLs, database credentials, or secrets unnecessarily.

Use `.env.example` containing variable names and safe example placeholders only.

Ensure production environment variables are configured through the relevant hosting dashboards.

Implement understandable error messages in the frontend and useful logs in the backend.

---

# PHASE 9 — LOCALHOST TESTING

You must actually run the application locally.

Do not treat a successful build as proof that the application works.

## Start the services

Start the frontend and backend using the correct development commands.

Verify:

- Frontend starts successfully.
- Backend starts successfully.
- Database connects.
- API endpoints respond.
- WebSocket connection works.
- No critical console errors.
- No server runtime errors.
- No missing environment variables.
- No broken routes.

Open the application in the browser and inspect the actual rendered UI.

## Test complete user journeys

### Test A — Desktop

- Open Qubro.
- Navigate through the dashboard.
- Upload a valid GLB file.
- Preview the model.
- Create a computing session.
- Generate a QR code.
- Start a supported computation.
- View task progress.
- View the final output.

### Test B — Mobile

- Open the mobile joining page.
- Join using a valid QR token.
- Register the device.
- Verify the desktop dashboard updates.
- Receive a task.
- Execute the task.
- Return the result.

### Test C — Multiple nodes

Test with at least three simulated browser nodes if physical devices are unavailable.

Verify that:

- Each node receives valid tasks.
- Tasks are distributed correctly.
- Results are collected correctly.
- Duplicate tasks do not corrupt results.
- Disconnected nodes are handled.
- Failed tasks can be reassigned.

Clearly distinguish simulated nodes from physical devices.

### Test D — Failure cases

Test:

- Invalid QR token.
- Expired QR token.
- Invalid GLB file.
- Oversized upload.
- Backend unavailable.
- Database connection failure.
- WebSocket disconnection.
- Node disconnect during computation.
- Task timeout.
- Invalid task result.
- Repeated join attempts.

Fix all reproducible errors.

Repeat failed tests after making corrections.

---

# PHASE 10 — GITHUB SYNCHRONIZATION

Inspect the existing GitHub repository and remote configuration.

Do not create an unrelated replacement repository.

Preserve existing Git history.

Before pushing:

1. Check Git status.
2. Inspect the current branch.
3. Inspect the remote URL.
4. Review changed files.
5. Remove unnecessary build artifacts.
6. Check for exposed credentials.
7. Verify `.gitignore`.
8. Ensure `.env` files are not committed.
9. Run tests.
10. Run the production build.

Then:

- Commit the completed implementation.
- Push to the correct GitHub repository.
- Verify that the push succeeded.
- Verify that the latest commit appears on GitHub.
- Confirm that required source files are present.

Use a meaningful commit message, such as:

`Complete Qubro distributed computing implementation and deployment`

Do not force-push or overwrite remote history without explicit authorization.

If authentication or repository permissions prevent pushing, report the exact issue and the action required.

---

# PHASE 11 — VERCEL FRONTEND DEPLOYMENT

Deploy the frontend to Vercel.

First inspect the existing framework and project configuration.

Configure:

- Correct project root.
- Correct build command.
- Correct output directory.
- Required environment variables.
- Production API URL.
- Production WebSocket URL.
- Correct routing and rewrite configuration.
- Production build settings.

Ensure that the frontend does not use:

- `localhost` API URLs.
- Development-only WebSocket URLs.
- Hardcoded local IP addresses.
- Development QR links.

Deploy the frontend.

Open the deployed URL and verify:

- Website loads.
- Pages work.
- Assets load.
- Navigation works.
- Backend API requests succeed.
- WebSocket connection succeeds.
- QR code uses the production URL.
- Mobile layout works.

Do not claim successful deployment until the deployed website has actually been opened and tested.

---

# PHASE 12 — RENDER BACKEND DEPLOYMENT

Deploy the backend to Render if the existing architecture requires a separately hosted persistent backend.

Verify:

- Correct repository.
- Correct backend root directory.
- Correct build command.
- Correct start command.
- Required environment variables.
- PostgreSQL connection.
- Database migrations.
- Health-check endpoint.
- CORS configuration.
- WebSocket support.
- Production logging.

Use an appropriate Render service type for the backend.

Do not deploy a persistent WebSocket coordinator as a short-lived serverless function.

After deployment, verify:

1. Backend health endpoint.
2. API availability.
3. Database connectivity.
4. WebSocket connection.
5. Session creation.
6. QR token validation.
7. Device registration.
8. Task allocation.
9. Result transmission.

Connect the Vercel frontend to the actual Render backend URL.

If Render requires a paid service for the required reliability or availability, explain the limitation rather than silently choosing an unsuitable deployment configuration.

---

# PHASE 13 — PUBLIC WEBSITE AND QR VERIFICATION

After both deployments are complete:

1. Open the Vercel production website.
2. Create a real computing session.
3. Generate the production QR code.
4. Scan it using a physical smartphone if available.
5. Open the joining webpage.
6. Verify the joining token.
7. Register the mobile device.
8. Confirm the device appears on the desktop dashboard.
9. Run a supported computational task.
10. Verify that the result returns to the desktop.
11. Verify the final output.

If physical devices are unavailable, use browser-based test clients and clearly report that physical-device testing remains pending.

The final QR code must use the deployed public URL, not localhost.

---

# PHASE 14 — FINAL QA AND PERFORMANCE REVIEW

Perform a final review of:

- UI consistency.
- Desktop responsiveness.
- Mobile responsiveness.
- API reliability.
- WebSocket reliability.
- QR pairing.
- GLB parsing.
- Distributed task execution.
- Task recovery.
- Database persistence.
- Security.
- Performance.
- Build output.
- Deployment health.

Remove debugging artifacts and unnecessary console logs.

Do not hide errors simply to make the dashboard look clean.

Do not replace failed functionality with fake success messages.

---

# PHASE 15 — FINAL DELIVERY REPORT

When implementation and testing are complete, provide a concise but detailed report.

Include:

## 1. Project status
- Overall implementation status.
- Features completed.
- Features repaired.
- Features still incomplete.

## 2. Local testing
- Local frontend URL.
- Local backend URL.
- Services started.
- Tests performed.
- Test results.
- Remaining errors.

## 3. GitHub
- Repository URL.
- Branch.
- Latest commit.
- Push status.

## 4. Vercel
- Production website URL.
- Deployment status.
- Frontend verification results.

## 5. Render
- Backend URL.
- Health endpoint.
- Deployment status.
- Database status.
- WebSocket status.

## 6. QR code
- QR generation status.
- Public joining URL.
- Token validation status.
- Physical-device testing status.
- Multi-node testing status.

## 7. UI
- Stitch integration status.
- Desktop UI verification.
- Mobile UI verification.
- Remaining visual differences.

## 8. Remaining issues
List every issue that could not be resolved and explain why.

Use the following status labels:

- VERIFIED — Tested successfully.
- IMPLEMENTED — Code exists but complete runtime verification is pending.
- PARTIALLY WORKING — Some functionality works, but limitations remain.
- NOT IMPLEMENTED — Feature is missing.
- BLOCKED — Requires credentials, permissions, external access, or user action.

Never mark something VERIFIED merely because code was generated or a deployment command succeeded.

---

# FINAL EXECUTION RULES

1. Work directly inside the existing Qubro project.
2. Do not create a separate demonstration project.
3. Do not replace the Stitch UI with a different design.
4. Do not leave important buttons non-functional.
5. Do not use fake QR codes.
6. Do not use fake computing statistics.
7. Do not simulate successful backend responses in production.
8. Do not claim that physical devices were tested if they were not.
9. Do not expose credentials.
10. Do not force-push or destroy existing GitHub history.
11. Do not stop after finding errors; fix them wherever possible.
12. Do not stop after local testing; complete deployment where access permits.
13. Do not stop after deployment; test the public website.
14. Do not claim success without evidence.
15. Preserve the existing Qubro identity, architecture, and design direction.

## EXECUTION PRIORITY

Follow this exact order:

1. Inspect existing project.
2. Audit implementation.
3. Integrate Stitch UI.
4. Complete frontend.
5. Complete backend.
6. Complete QR pairing.
7. Complete distributed computation.
8. Complete mobile node.
9. Fix security and reliability issues.
10. Run locally.
11. Test complete workflows.
12. Fix errors.
13. Run production build.
14. Push to GitHub.
15. Deploy backend to Render.
16. Deploy frontend to Vercel.
17. Test the public website.
18. Verify production QR pairing.
19. Perform final QA.
20. Deliver the final report.

**Start executing immediately. Do not respond with only a plan, checklist, or recommendations. Inspect the project and perform the actual engineering work. If a required action is blocked by missing credentials or permissions, complete everything else possible and clearly identify the exact blocker.**

---

## Notes (recorded by Muse, 17 Dec 2026)
- Spec v2 received from the user in chat 17 Dec 2026 ~20:12 IST, right after the v1 build completed. Saved verbatim.
- Tagline changed: "Your Network Is Your Supercomputer." (was "Democratizing Compute via the Browser.")
- Palette given precisely: bg #252525, primary panel #303030, secondary panel #383838, highlight #454545, primary border #F0F0F0, secondary border #D5D5D5, primary text #F5F5F5, secondary text #B8B8B8, muted text #858585; thick off-white borders, rounded rectangular panels, industrial control-panel. No colorful gradients, no redesign.
- Known blocker from the v1 build: Render backend not healthy — DATABASE_URL missing (user must paste the Supabase connection URI into the Render env). Phases 12–13 depend on it.
- The binding Stitch project (5004728373382669745) remains the design authority; reconcile the v2 palette against it and report any mismatch rather than silently redesigning.
