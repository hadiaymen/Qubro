# PROJECT: QUBRO
## Democratizing Compute via the Browser
### Complete Full-Stack Engineering, UI/UX, Distributed Computing, Deployment and Quality Assurance Instructions

You are operating as a senior software architect, full-stack engineer, distributed systems engineer, frontend specialist, backend developer, DevOps engineer and QA engineer.

Your responsibility is to BUILD, TEST, DEBUG, DEPLOY AND VERIFY a complete production-quality application named:

# QUBRO

Project tagline:

"Democratizing Compute via the Browser."

Qubro is a browser-based distributed computing platform that transforms ordinary smartphones, laptops and desktop computers into interconnected computing nodes.

Users should be able to upload a GLB 3D model through a computer browser, generate a QR code, connect multiple smartphones to the computer, distribute computational workloads among the connected devices, receive processing results and reconstruct the final output.

This must be a genuinely functional application.

Do not create a static demonstration, frontend-only prototype, simulated dashboard or collection of disconnected components.

Every major interface must connect to a working backend and real application functionality.

==================================================
1. CORE ENGINEERING OBJECTIVES
==================================================

Build Qubro with the following capabilities:

1. Browser-based computing dashboard.
2. GLB file uploading and processing.
3. 3D model visualization.
4. Automatic computational workload generation.
5. QR-based mobile device pairing.
6. Multiple smartphone connections.
7. Dynamic computing node registration.
8. Distributed task allocation.
9. Browser-based task execution.
10. Web Worker-based parallel processing.
11. WebAssembly support for performance-intensive workloads.
12. WebGPU acceleration when supported.
13. WebSocket-based real-time communication.
14. WebRTC peer-to-peer communication architecture.
15. Result collection and validation.
16. Automatic failed-task redistribution.
17. Live computing network monitoring.
18. Device capability detection.
19. Battery-aware workload allocation where browser APIs permit.
20. Secure session and node management.

The application must support graceful degradation when particular hardware capabilities are unavailable.

Do not pretend that unsupported GPU, CPU or background-processing capabilities exist.

==================================================
2. FIRST: INSPECT THE EXISTING PROJECT
==================================================

Before writing code, inspect the entire existing workspace.

Perform the following:

- Identify the current framework.
- Identify the existing frontend architecture.
- Identify the backend architecture.
- Inspect package.json and dependencies.
- Inspect existing environment variables.
- Inspect existing Git configuration.
- Inspect the current GitHub remote URL.
- Inspect existing deployment configuration.
- Identify existing reusable components.
- Identify existing authentication and database integrations.
- Identify incomplete features and errors.

IMPORTANT:

Preserve the existing GitHub repository and project history.

Do not create an unnecessary new repository.

If a GitHub remote already exists, use that repository.

If no remote exists, identify the correct repository associated with the current project before creating one.

Never push secrets, API keys, database credentials, .env files or private tokens to GitHub.

Create a detailed implementation plan before making architectural changes.

Do not stop after producing the plan. Execute it.

==================================================
3. PREMIUM FRONTEND DESIGN
==================================================

The frontend must look like a premium computing infrastructure product.

Design inspiration:

- Apple
- Linear
- Raycast
- Vercel
- Stripe
- Framer
- Arc Browser
- Modern cloud infrastructure dashboards.

Use Google Stitch as the primary interface design tool.

FIRST STITCH TASK:

Create a complete design system and all essential application screens.

Design the following:

A. Landing page
B. Computer dashboard
C. GLB upload interface
D. 3D model preview
E. Computing session interface
F. QR pairing interface
G. Connected node dashboard
H. Live processing dashboard
I. Mobile node interface
J. Processing results interface
K. Settings and resource management interface.

The Stitch design must be converted into actual working application components.

Do not merely insert Stitch screenshots into the frontend.

Follow the generated design accurately.

PREMIUM GITHUB FRONTEND LIBRARIES:

Inspect and use suitable components from these repositories:

1. Magic UI — https://github.com/magicuidesign/magicui
2. Aceternity UI — https://github.com/aceternity/aceternity-ui
3. React Bits — https://github.com/DavidHDev/react-bits
4. Motion Primitives — https://github.com/ibelick/motion-primitives
5. shadcn/ui — https://github.com/shadcn-ui/ui
6. Origin UI — https://github.com/origin-space/originui

Reference websites:

https://ui.magicui.design/
https://ui.aceternity.com/
https://reactbits.dev/
https://motion-primitives.com/
https://ui.shadcn.com/
https://originui.com/
https://21st.dev/

Engineering requirements:

- Inspect the actual repositories.
- Select components appropriate for Qubro.
- Install only necessary dependencies.
- Check component compatibility.
- Adapt components to the unified design system.
- Avoid excessive animations.
- Maintain responsive behaviour.
- Avoid unnecessary dependencies.

Do not copy an entire template without understanding its implementation.

==================================================
4. QUBRO DESIGN SYSTEM
==================================================

Create a premium dark interface.

Visual direction:

Dark computing infrastructure + Liquid Glass + minimal futuristic design.

Suggested palette:

Background: #080B12
Secondary background: #101622
Card background: #141D2A
Primary accent: #8B7CFF
Secondary accent: #45D6C5
Text primary: #F5F7FF
Text secondary: #929DB1
Borders: rgba(255,255,255,0.09)

Use a consistent design system.

Design requirements:

- Premium typography.
- Rounded glass-effect cards.
- Subtle background gradients.
- Smooth transitions.
- Minimal visual clutter.
- Beautiful charts.
- Clear node status indicators.
- Professional data visualization.
- Responsive layouts.
- Consistent spacing.
- Accessible contrast.

Use Framer Motion or Motion for animations.

Avoid excessive neon colours and distracting visual effects.

The interface should feel like a professional distributed computing platform rather than a gaming dashboard.

==================================================
5. FRONTEND ARCHITECTURE
==================================================

Recommended stack:

- React
- TypeScript
- Vite or the existing compatible framework
- Tailwind CSS
- shadcn/ui
- Framer Motion / Motion
- Three.js
- React Three Fiber
- React Three Drei
- Zustand
- TanStack Query
- Recharts
- Lucide React

Use the existing framework if it is already configured correctly.

Create a modular frontend architecture.

Suggested structure:

src/
  app/
  components/
    common/
    dashboard/
    nodes/
    sessions/
    qr/
    models/
    charts/
    mobile/
  pages/
  hooks/
  services/
  store/
  workers/
  types/
  utils/
  styles/

Separate UI components from business logic.

Never place the entire application inside one enormous component.

==================================================
6. MAIN COMPUTER DASHBOARD
==================================================

Build a professional dashboard.

The main dashboard must contain:

- Total connected nodes.
- Active computing nodes.
- Total completed tasks.
- Pending tasks.
- Failed tasks.
- Network status.
- Current session.
- Processing speed.
- Workload distribution.
- Recent activity.
- Available computing resources.

Provide a clear primary action:

"Start Computing Session"

Another important action:

"Upload GLB Model"

Dashboard sections:

1. Overview
2. Compute Network
3. Model Processing
4. Sessions
5. Activity
6. Settings

All displayed values must originate from actual application state or backend data.

Never hardcode fake device counts or fake processing statistics.

Use clear empty states when no devices are connected.

==================================================
7. GLB UPLOAD AND PROCESSING
==================================================

Implement genuine GLB file handling.

Use:

- Three.js
- GLTFLoader
- React Three Fiber
- glTF Transform where appropriate.

Requirements:

1. Upload GLB files.
2. Validate file type.
3. Validate file size.
4. Parse model structure.
5. Display the 3D model.
6. Display model dimensions.
7. Display vertex count.
8. Display triangle count.
9. Display mesh count.
10. Display texture information.
11. Display model hierarchy.
12. Allow camera rotation and zoom.
13. Show loading progress.
14. Handle corrupted files.
15. Handle unsupported features.

The preview must be interactive.

Create a model-processing engine.

IMPORTANT:

A GLB file is an asset, not an executable computing workload.

Create a proper workload generation system that converts supported operations on the GLB model into independent tasks.

Initial supported operation:

DISTRIBUTED VERTEX TRANSFORMATION.

Example:

- Read model geometry.
- Extract vertex positions.
- Divide vertices into batches.
- Assign batches to computing nodes.
- Process vertices in parallel.
- Return transformed vertex data.
- Validate the results.
- Reconstruct the processed model.

Create a clearly defined processing operation so the output can be independently verified.

Do not claim to implement complete distributed 3D rendering unless an actual rendering pipeline is implemented.

==================================================
8. QR-BASED DEVICE CONNECTION
==================================================

This is one of the most important features.

The computer must generate a unique computing session.

Example:

Session ID: QUBRO-82941

Generate a QR code that directs smartphones to a temporary session-joining URL.

Example:

https://your-domain.com/join/session-token

Use a secure random session token.

Never expose private session credentials.

Workflow:

1. User clicks Start Computing Session.
2. Backend creates a session.
3. Backend generates a temporary joining token.
4. Frontend generates a QR code.
5. Smartphone scans the QR code.
6. Smartphone opens the mobile webpage.
7. User approves participation.
8. Smartphone registers with the backend.
9. Backend authenticates the joining token.
10. Computer receives a real-time node notification.
11. The node appears on the dashboard.

Use:

- QRCode library.
- Node.js backend.
- WebSockets.
- Secure session management.

Implement token expiration.

Implement session revocation.

Implement node disconnection.

Implement duplicate registration protection.

==================================================
9. MOBILE COMPUTING NODE
==================================================

Create a dedicated mobile-first interface.

The mobile interface must work in modern mobile browsers.

Do not require a native application for the initial version.

Mobile workflow:

1. Scan QR.
2. Open Qubro webpage.
3. Display session details.
4. Request permission to participate.
5. Detect available browser capabilities.
6. Register device.
7. Connect to the computing session.
8. Receive computational tasks.
9. Execute assigned tasks.
10. Return results.
11. Display contribution statistics.

Mobile interface:

QUBRO NODE

Connection: Connected

Device: Detected device information

Processing: Active / Idle

Tasks completed: Actual count

Current workload: Actual assigned workload

Network status: Actual connection status

Provide a Disconnect button.

The mobile interface must be responsive and lightweight.

Device capability detection must distinguish:

- Browser CPU execution.
- Web Worker support.
- WebAssembly support.
- WebGPU support.
- Available memory estimates where permitted.
- Network connectivity.

Never assume that browser-reported hardware information is completely accurate.

Do not attempt to access restricted device hardware.

==================================================
10. DISTRIBUTED COMPUTING ENGINE
==================================================

This is the core of Qubro.

Implement an actual distributed task-management system.

Architecture:

MAIN COMPUTER
    |
    v
COMPUTE COORDINATOR
    |
    v
TASK GENERATOR
    |
    +----------+----------+
    |          |          |
    v          v          v
  NODE 1     NODE 2     NODE 3
    |          |          |
    v          v          v
 PROCESS    PROCESS    PROCESS
    |          |          |
    +----------+----------+
               |
               v
        RESULT COLLECTOR
               |
               v
        RESULT VALIDATOR
               |
               v
        FINAL OUTPUT

Implement the following modules:

A. Task Generator
B. Task Queue
C. Node Registry
D. Node Capability Manager
E. Task Scheduler
F. Task Dispatcher
G. Worker Execution Engine
H. Result Collector
I. Result Validator
J. Retry Manager
K. Session Manager
L. Network Monitor

Each task must have:

- Unique task ID.
- Session ID.
- Workload type.
- Input data or input reference.
- Assigned node.
- Status.
- Creation timestamp.
- Deadline.
- Retry count.
- Result reference.

Task statuses:

- Pending
- Assigned
- Processing
- Completed
- Failed
- Requeued

Implement automatic redistribution when a node disconnects.

Avoid assigning duplicate active work unless a retry or verification policy requires it.

==================================================
11. COMPUTING TECHNOLOGIES
==================================================

Use the following technologies appropriately.

WEB WORKERS:

Run computational workloads separately from the UI thread.

WEBASSEMBLY:

Use WASM for computationally intensive operations where suitable.

WEBGPU:

Use GPU computing when supported by the browser and device.

Provide CPU fallback.

WEB SOCKETS:

Use real-time communication for:

- Node registration.
- Session events.
- Task assignment.
- Task status.
- Result notifications.
- Disconnect notifications.

WEBRTC:

Create an extensible peer-to-peer communication architecture.

Use a signaling server.

Use STUN/TURN when required.

For the initial reliable implementation, WebSockets may be used for task delivery and results.

Do not implement unnecessary communication complexity before the basic system works.

The architecture should permit migration toward peer-to-peer data transfer.

==================================================
12. BACKEND ARCHITECTURE
==================================================

Recommended backend:

- Node.js
- TypeScript
- Express or Fastify
- Socket.IO or compatible WebSocket implementation
- PostgreSQL
- Prisma ORM
- Redis for optional task queues and transient coordination state.

Suggested structure:

server/
  src/
    config/
    controllers/
    routes/
    services/
    websocket/
    middleware/
    models/
    workers/
    scheduler/
    security/
    database/
    utils/

Implement:

Authentication
Session management
Node registration
Task management
Task assignment
Result collection
Result validation
Activity logging
Error handling
Rate limiting
Input validation

Suggested API endpoints:

POST /api/sessions
GET /api/sessions/:id
POST /api/sessions/:id/join
DELETE /api/sessions/:id
GET /api/sessions/:id/nodes
GET /api/sessions/:id/tasks
POST /api/tasks
POST /api/tasks/:id/claim
POST /api/tasks/:id/result
POST /api/nodes/:id/heartbeat
DELETE /api/nodes/:id
GET /api/health

All endpoints must have proper validation and error handling.

Never trust a mobile node's submitted result automatically.

Validate task ownership, session membership and result integrity.

==================================================
13. DATABASE ARCHITECTURE
==================================================

Use PostgreSQL.

Suggested tables:

Users
Sessions
Nodes
Tasks
TaskResults
ActivityLogs

Suggested relationships:

User -> Sessions

Session -> Nodes

Session -> Tasks

Task -> TaskResults

Node -> Assigned Tasks

Store session and task metadata in the database.

Use efficient storage for larger model assets and processing outputs.

Do not store enormous binary model files directly in ordinary database rows.

Use appropriate object storage when necessary.

Use database migrations.

Ensure that the application can be deployed with production database credentials.

==================================================
14. SECURITY AND RESOURCE PROTECTION
==================================================

Security is mandatory.

Implement:

- HTTPS in production.
- Secure session tokens.
- Token expiration.
- Input validation.
- File validation.
- Upload size limits.
- Rate limiting.
- WebSocket authentication.
- CORS restrictions.
- Secure environment variables.
- Database access protection.
- Session isolation.
- Task ownership verification.
- Result validation.

Mobile users must explicitly consent before their devices process workloads.

Provide configurable resource limits.

Respect browser restrictions.

Never execute arbitrary uploaded JavaScript or WebAssembly from untrusted users.

Use a predefined set of supported computational operations.

Do not expose private model data or user information to unrelated nodes.

Implement a clear disconnect mechanism.

==================================================
15. PERFORMANCE AND RESOURCE MANAGEMENT
==================================================

Create an intelligent task scheduler.

Consider:

- Device capabilities.
- Current workload.
- Task size.
- Network latency.
- Available memory estimates.
- Processing history.
- Device responsiveness.
- Thermal and battery limitations where observable.

Do not overload mobile devices.

Allow users to select:

- Low resource usage.
- Balanced.
- High performance.

These settings must control actual task allocation limits.

Do not promise unrestricted CPU or GPU access through mobile browsers.

If a mobile browser suspends processing, mark the node unavailable and redistribute unfinished tasks.

==================================================
16. ERROR HANDLING AND RECOVERY
==================================================

Implement comprehensive error management.

Check:

- Invalid GLB files.
- Oversized uploads.
- Database connection failures.
- WebSocket disconnections.
- Expired QR tokens.
- Duplicate device connections.
- Invalid task assignments.
- Failed task execution.
- Invalid results.
- Browser capability limitations.
- WebGPU initialization errors.
- Web Worker errors.
- Network interruptions.
- Deployment configuration errors.

For every major error:

1. Detect it.
2. Record meaningful logs.
3. Display a clear user-facing message.
4. Attempt safe recovery where possible.
5. Redistribute failed workloads.
6. Prevent data corruption.
7. Ensure the application remains usable.

Do not silently ignore errors.

Do not hide errors simply to make the interface appear functional.

==================================================
17. TESTING AND QUALITY ASSURANCE
==================================================

You must test the actual application.

Frontend tests:

- Page loading.
- Responsive layouts.
- Component functionality.
- GLB uploads.
- 3D model rendering.
- QR generation.
- Session creation.
- Mobile interfaces.

Backend tests:

- API responses.
- Database operations.
- Session creation.
- Node registration.
- Task assignment.
- Result submission.
- Authentication.
- Token expiration.

Distributed computing tests:

- One computer and one mobile node.
- One computer and three mobile nodes.
- Multiple simultaneous nodes.
- Node disconnection during processing.
- Failed task redistribution.
- Duplicate result submission.
- Invalid result rejection.
- Workload completion.
- Final output verification.

Use unit tests and integration tests.

Use Playwright for browser-based end-to-end testing where appropriate.

Use actual browser testing for mobile and desktop layouts.

Never mark an untested feature as fully working.

==================================================
18. GITHUB INTEGRATION
==================================================

Use the existing GitHub repository identified during workspace inspection.

Before pushing:

1. Inspect the current branch.
2. Inspect Git status.
3. Inspect the remote.
4. Check existing commits.
5. Review changed files.
6. Run tests.
7. Run production build.
8. Check for secrets.
9. Check .gitignore.
10. Create a meaningful commit.

Use clean commit messages.

Suggested commit:

feat: build Qubro browser-based distributed computing platform

Push the completed implementation to the existing repository.

If authentication fails, report the exact issue.

Never claim that code was pushed without verifying the remote repository.

Do not overwrite unrelated existing work.

==================================================
19. VERCEL DEPLOYMENT
==================================================

Deploy the production application through Vercel.

Requested project name:

qubro

Requested public address:

https://www.qudronodes.vercel.app

IMPORTANT DOMAIN REQUIREMENTS:

The deployment must not use or display the previous personal portfolio URL:

hadiaymen.vercel.app

Create a Vercel project named:

qubro

Use:

qubro.vercel.app

as the default deployment hostname if available.

Configure:

www.qudronodes.vercel.app

as the requested custom Vercel domain if the domain is available and its ownership/DNS requirements are satisfied.

Do not claim the custom hostname is active unless DNS and Vercel domain verification succeed.

If it is unavailable or requires domain ownership:

- Explain the exact DNS requirement.
- Keep the project deployed under qubro.vercel.app.
- Do not substitute an unrelated hostname.
- Do not misrepresent the deployment status.

Deployment checklist:

1. Verify build command.
2. Verify output directory.
3. Configure environment variables.
4. Configure production database.
5. Configure WebSocket-compatible backend hosting.
6. Configure CORS.
7. Configure API URLs.
8. Configure frontend routing.
9. Configure file storage.
10. Deploy.
11. Verify deployment.
12. Test production routes.
13. Test QR joining.
14. Test mobile connections.
15. Test processing workflow.

IMPORTANT:

Do not assume that Vercel serverless functions provide a persistent WebSocket server.

Choose a suitable persistent backend hosting environment for WebSocket coordination if required.

Keep the frontend on Vercel and connect it to the deployed backend through secure environment variables.

==================================================
20. FINAL END-TO-END ACCEPTANCE TEST
==================================================

The project is not complete until the following workflow works.

TEST SCENARIO:

One desktop computer and three smartphones.

STEP 1: Open Qubro on the computer.
STEP 2: Upload a valid GLB model.
STEP 3: Verify the model appears in the 3D viewer.
STEP 4: Select the distributed vertex transformation operation.
STEP 5: Create a computing session.
STEP 6: Generate the QR code.
STEP 7: Scan the QR code using smartphone 1.
STEP 8: Register smartphone 1 as a node.
STEP 9: Repeat for smartphones 2 and 3.
STEP 10: Verify that all three nodes appear on the desktop dashboard.
STEP 11: Start processing.
STEP 12: Verify that computational tasks are distributed.
STEP 13: Verify that smartphones actually execute their assigned tasks.
STEP 14: Verify that results return to the computer.
STEP 15: Disconnect one smartphone during processing.
STEP 16: Verify that its unfinished tasks are reassigned.
STEP 17: Verify that the remaining nodes finish the workload.
STEP 18: Validate the returned results.
STEP 19: Reconstruct the final processed output.
STEP 20: Display the final output in the browser.

Compare the distributed output against a local execution of the same operation.

The results must match within the defined numerical tolerance.

Only after this test succeeds should the project be described as having a working distributed-computing workflow.

==================================================
21. FINAL DELIVERY REQUIREMENTS
==================================================

When development is complete, provide a clear engineering report.

Include:

1. Project architecture.
2. Frontend technologies.
3. Backend technologies.
4. Database architecture.
5. Distributed computing implementation.
6. QR pairing implementation.
7. GLB processing implementation.
8. Mobile node implementation.
9. Security implementation.
10. Testing results.
11. Errors discovered.
12. Errors fixed.
13. GitHub repository URL.
14. Commit ID.
15. Vercel deployment URL.
16. Custom domain verification status.
17. Environment variables required.
18. Remaining limitations, if any.

Create or update:

README.md
ARCHITECTURE.md
DEPLOYMENT.md
.env.example

Document how to run the project locally.

==================================================
22. NON-NEGOTIABLE ENGINEERING RULES
==================================================

1. Do not deliver a frontend-only project.
2. Do not use fake processing simulations.
3. Do not hardcode connected node counts.
4. Do not fake QR connections.
5. Do not create disconnected UI buttons.
6. Do not use placeholder backend responses as real functionality.
7. Do not ignore runtime errors.
8. Do not ignore TypeScript errors.
9. Do not ignore build errors.
10. Do not push secrets to GitHub.
11. Do not overwrite unrelated repository work.
12. Do not claim deployment success without verification.
13. Do not claim a custom domain is active without DNS verification.
14. Do not compromise the Stitch-generated design.
15. Do not remove existing working features without justification.
16. Do not introduce unnecessary dependencies.
17. Do not implement arbitrary code execution on mobile nodes.
18. Do not assume all mobile devices support WebGPU.
19. Do not stop after generating files.
20. Do not stop after the frontend is complete.

If an error occurs, investigate its root cause, fix it and rerun the relevant tests.

Work systematically.

Build the architecture first, then implement the frontend and backend, connect the modules, test the complete application, and deploy it.

FINAL GOAL:

Deliver QUBRO as a fully functional, responsive, secure and production-ready browser-based distributed computing platform.

A computer must be able to upload a GLB model, connect real smartphones through QR codes, distribute actual computational workloads, receive results and reconstruct the final output.

The finished application must be published to GitHub and deployed through Vercel under the project name Qubro.

BEGIN BY INSPECTING THE EXISTING WORKSPACE AND GITHUB REMOTE. THEN EXECUTE THE COMPLETE IMPLEMENTATION.

---

## Notes (recorded by Muse, 17 Dec 2026)
- Spec received from the user in chat 17 Dec 2026 ~18:52 IST. Saved verbatim.
- Qubro is new: no existing code, no GitHub repo, no prior memory. Confirmed by memory search + workspace grep 17 Dec 2026.
- The user first asked for "a space about Qubro"; the pasted spec is a full production build (frontend + backend + distributed engine + GitHub + Vercel), so the deliverable is the real application, not a static space page.
- Vercel: project name `qubro` → `qubro.vercel.app`; the requested `www.qudronodes.vercel.app` is a different Vercel-assigned subdomain (not a user-owned custom domain) — the deploy step must resolve which hostname is actually used and report honestly.
- Backend hosting: Vercel serverless cannot hold persistent WebSocket connections — the spec itself notes this; Render (connected) is the likely backend host, Supabase (connected) the likely Postgres.
