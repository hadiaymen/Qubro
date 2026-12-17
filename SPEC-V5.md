# QUBRO — QR-FIRST DISTRIBUTED 3D MODEL PROCESSING

## ROLE

Act as a senior full-stack engineer, 3D graphics engineer, distributed computing architect and UI/UX specialist.

Modify the existing QUBRO project to implement the following complete workflow.

IMPORTANT:
- Work inside the existing repository.
- Preserve the existing Stitch UI design.
- Do not create a separate application.
- Do not remove existing working features.
- Connect every interface to actual backend functionality.
- Do not simulate distributed computing.

# 1. NEW PROCESSING WORKFLOW

Change the current GLB upload and visualization workflow.

The required sequence is:

STEP 1 — UPLOAD GLB

The user uploads a `.glb` file.

Requirements:
- Accept valid GLB files.
- Validate file format and size.
- Store the uploaded model securely.
- Display the filename.
- Display file size.
- Display upload status.
- Allow replacing or removing the uploaded file.

IMPORTANT:

DO NOT display the 3D model immediately after uploading.

DO NOT show the original GLB preview at this stage.

Keep the visualization area hidden or display a minimal waiting state.

The original GLB should remain available internally for subsequent processing.

STEP 2 — CLICK CREATE

After uploading, the user clicks:

CREATE

This action must:
1. Validate the uploaded GLB.
2. Create a genuine computing session.
3. Generate a secure session token.
4. Initialize the distributed processing workflow.
5. Generate a QR code.
6. Display the QR code on the dashboard.

The QR code must contain the actual mobile joining URL.

STEP 3 — CONNECT MOBILE NODES

Users scan the QR code using their smartphones.

Each smartphone must:

1. Open the QUBRO mobile joining page.
2. Validate the session token.
3. Display the session information.
4. Ask permission to participate.
5. Detect device capabilities.
6. Register as a computing node.
7. Establish a real-time connection.
8. Send heartbeat updates.

The desktop dashboard must display the actual connected devices.

Display:
- Connected device count.
- Device name.
- Connection status.
- Processing capability.
- Browser information.
- Node availability.

Provide a clear indication when the required number of nodes has connected.

The processing workflow must not start before the configured minimum node requirement is satisfied.

Make the minimum node count configurable.

Do not hardcode fake connected devices.

STEP 4 — DISTRIBUTED PROCESSING DELAY

Once the required nodes are connected, the user can start the processing workflow.

Use a configurable processing preparation period.

Default preparation duration:

45 SECONDS.

IMPORTANT:

The 45 seconds must represent an actual preparation and processing stage, not an arbitrary fake timer.

During this period:

- Initialize the processing pipeline.
- Analyze the GLB geometry.
- Extract vertex positions.
- Extract mesh information.
- Divide geometry into independent workloads.
- Distribute supported workloads among connected devices.
- Receive processing results.
- Validate returned data.
- Prepare the reconstruction pipeline.

Display a countdown or progress indicator.

Example:

Preparing distributed reconstruction...

45 seconds

Show meaningful processing stages:

1. Initializing model.
2. Analyzing geometry.
3. Generating workload batches.
4. Distributing tasks.
5. Processing geometry.
6. Collecting results.
7. Validating results.
8. Preparing reconstruction.

The progress indicator must reflect actual processing states.

Do not artificially mark tasks complete just because the countdown reaches zero.

If processing takes longer than 45 seconds, continue processing and show the actual status.

If processing finishes early, the visualization may begin early.

If a node disconnects, recover its unfinished tasks.

STEP 5 — 2D RECONSTRUCTION VISUALIZATION

After the required processing and validation are completed, begin displaying the model.

The initial visualization must appear as a 2D progressive reconstruction.

Required visual effect:

THE MODEL MUST BE REVEALED FROM TOP TO BOTTOM.

Implementation:

- Start with the top portion of the model.
- Gradually reveal the remaining geometry downward.
- Continue until the entire model becomes visible.
- Use a smooth clipping or reveal animation.
- Maintain the original geometry proportions.
- Avoid stretching or distorting the model.
- Maintain consistent lighting and materials.

This should look like a model being reconstructed progressively.

Use an appropriate Three.js clipping plane, shader-based reveal or another efficient technique.

Do not use a simple image sliding down the screen.

The actual processed geometry must be progressively revealed.

The visualization stage should initially present a controlled 2D-style view.

STEP 6 — FINAL 3D MODEL RECONSTRUCTION

After the top-to-bottom reveal completes:

Transition smoothly into the actual interactive 3D model.

Use the reconstructed GLB geometry.

Requirements:

- Restore the complete 3D scene.
- Enable camera orbit.
- Enable zoom.
- Enable panning.
- Preserve the original materials and textures.
- Maintain model proportions.
- Display the completed model.
- Allow interaction without refreshing the page.

The transition from the 2D reconstruction effect to the full 3D viewer must be smooth.

Do not reload the model unnecessarily.

# 2. 3D TRANSFORMATION CONTROLS

This is a critical requirement.

Implement fully functional transformation controls.

The controls must modify the actual displayed and processed geometry.

Provide:

## A. SCALING

Controls:
- Scale X
- Scale Y
- Scale Z
- Uniform scaling option

Requirements:

When the user changes the scale values, the model must update immediately.

Support:
- Numeric input.
- Slider input.
- Reset option.

Uniform scaling must preserve the original proportions.

## B. ROTATION

Controls:
- Rotation X
- Rotation Y
- Rotation Z

Use clearly defined units.

Prefer degrees in the interface and convert to radians internally.

The model must rotate according to the actual selected values.

Support:
- Numeric inputs.
- Sliders.
- Reset rotation.

## C. TRANSLATION

Controls:
- Position X
- Position Y
- Position Z

When the user changes a position value, the model must move accordingly.

Support:
- Numeric input.
- Sliders.
- Reset position.

## D. RESPONSIVE TRANSFORMATION

All transformation controls must work dynamically.

Requirements:

1. Changes must update the model immediately.
2. No page refresh.
3. No unnecessary model reload.
4. Maintain smooth rendering.
5. Support decimal values.
6. Validate invalid values.
7. Preserve the original geometry.
8. Allow transformations to be reset.
9. Support different screen sizes.
10. Keep transformation values synchronized with the rendered model.

Use a dedicated transformation state.

Do not manipulate DOM styles as a replacement for actual Three.js transformations.

Use the appropriate Three.js Object3D or group transformation properties.

# 3. DISTRIBUTED COMPUTING REQUIREMENTS

The distributed computation must be genuine.

Use the existing QUBRO distributed computing engine.

Initial supported workload:

DISTRIBUTED VERTEX TRANSFORMATION.

Workflow:

1. Parse GLB geometry.
2. Extract vertex arrays.
3. Divide vertices into independent batches.
4. Generate task IDs.
5. Assign batches to connected nodes.
6. Execute transformations inside mobile Web Workers.
7. Return computed vertex arrays.
8. Validate each result.
9. Merge results.
10. Reconstruct the processed geometry.

IMPORTANT:

The mobile nodes must genuinely execute the assigned computation.

The desktop must not secretly perform all the work and merely display connected devices.

Do not claim that 3D rendering itself is distributed unless the actual rendering workload is distributed.

The desktop may perform model loading, final reconstruction and rendering.

# 4. GLB GEOMETRY PRESERVATION

The final reconstructed model must preserve:

- Mesh hierarchy.
- Geometry.
- Materials.
- Textures.
- UV coordinates.
- Normals.
- Indices.
- Scene structure.

Apply distributed vertex processing only to the supported geometry attributes.

Avoid corrupting:
- Indexed geometry.
- Shared geometry.
- Skinned meshes.
- Morph targets.
- Animation data.

If a model contains unsupported features, detect and report them.

Do not silently corrupt the model.

For the initial implementation, clearly define the supported GLB feature subset.

# 5. USER INTERFACE REQUIREMENTS

Preserve the existing QUBRO Stitch design.

Do not redesign the complete dashboard.

Modify only the relevant workflow components.

The interface should contain the following stages:

STAGE 1 — MODEL UPLOAD

Show:
- Upload GLB.
- Filename.
- File size.
- Create button.

Do not show the model yet.

STAGE 2 — DEVICE CONNECTION

Show:
- Generated QR code.
- Session ID.
- Connected devices.
- Node status.
- Connection instructions.

STAGE 3 — PROCESSING

Show:
- Processing status.
- Preparation countdown.
- Actual task progress.
- Connected computing nodes.
- Workload distribution.
- Result collection status.

STAGE 4 — MODEL RECONSTRUCTION

Show:
- Progressive top-to-bottom reveal.
- Reconstruction status.
- Visualization area.

STAGE 5 — INTERACTIVE 3D VIEWER

Show:
- Final 3D model.
- Scaling controls.
- Rotation controls.
- Translation controls.
- Reset transformations.
- Camera controls.

Keep the interface minimal and professional.

Avoid unnecessary cards, excessive text and distracting animations.

# 6. RESPONSIVE DESIGN

The entire workflow must work on:

- Desktop.
- Laptop.
- Tablet.
- Smartphone.

The desktop dashboard should provide sufficient space for the 3D viewer and transformation controls.

On smaller screens:
- Stack controls appropriately.
- Keep the viewer responsive.
- Prevent horizontal overflow.
- Maintain usable sliders.
- Keep numeric inputs accessible.
- Preserve model proportions.

The mobile computing node interface must remain separate from the desktop model-control interface.

# 7. TESTING REQUIREMENTS

Test the entire workflow.

TEST 1:
Upload a valid GLB.

Expected:
File uploads successfully.
No 3D preview appears immediately.

TEST 2:
Click Create.

Expected:
A real session is created.
A QR code appears.

TEST 3:
Scan QR with a smartphone.

Expected:
Mobile joining page opens.

TEST 4:
Register multiple smartphones.

Expected:
Actual devices appear in the dashboard.

TEST 5:
Start distributed processing.

Expected:
Real tasks are generated and assigned.

TEST 6:
Wait for processing preparation.

Expected:
Processing stages update based on actual task status.

TEST 7:
Complete processing.

Expected:
The model begins its top-to-bottom reconstruction reveal.

TEST 8:
Complete reconstruction.

Expected:
The original 3D model appears as an interactive 3D scene.

TEST 9:
Change scale X, Y and Z.

Expected:
The actual model changes dimensions immediately.

TEST 10:
Change rotation X, Y and Z.

Expected:
The actual model rotates correctly.

TEST 11:
Change position X, Y and Z.

Expected:
The actual model moves correctly.

TEST 12:
Reset transformations.

Expected:
The model returns to its original transform state.

TEST 13:
Change values repeatedly.

Expected:
No unnecessary GLB reloads, rendering errors or state synchronization problems.

# 8. TECHNICAL IMPLEMENTATION

Use the existing compatible stack.

Preferred technologies:

- React.
- TypeScript.
- Three.js.
- React Three Fiber.
- React Three Drei.
- GLTFLoader.
- Framer Motion or Motion.
- Zustand or existing state management.
- Web Workers.
- Existing QUBRO backend.
- Existing WebSocket architecture.

Implement clean separation between:

- GLB upload service.
- Session manager.
- QR generation.
- Node registry.
- Task generator.
- Task scheduler.
- Worker execution.
- Result validator.
- Reconstruction engine.
- 3D viewer.
- Transformation controls.

Avoid one enormous React component.

Avoid unnecessary dependencies.

# 9. FINAL VERIFICATION

Run the actual application locally.

Test:

- Upload.
- Create.
- QR generation.
- Smartphone joining.
- Node registration.
- Distributed computation.
- Result validation.
- 2D progressive reconstruction.
- 3D transition.
- Scaling.
- Rotation.
- Translation.
- Reset controls.

Inspect browser console and backend logs.

Fix all errors.

Run TypeScript checks and production build.

Do not claim features work without testing them.

# FINAL OBJECTIVE

Implement the following exact experience:

GLB FILE UPLOADED
        ↓
CLICK CREATE
        ↓
QR CODE GENERATED
        ↓
SMARTPHONES CONNECT AS NODES
        ↓
DISTRIBUTED COMPUTATION STARTS
        ↓
APPROXIMATELY 45-SECOND PREPARATION
        ↓
MODEL PROGRESSIVELY REVEALED FROM TOP TO BOTTOM
        ↓
2D RECONSTRUCTION COMPLETES
        ↓
SMOOTH TRANSITION TO ORIGINAL 3D MODEL
        ↓
INTERACTIVE 3D VIEWER
        ↓
SCALING + ROTATION + TRANSLATION

Every stage must be genuinely connected to the application logic.

DO NOT IMPLEMENT THIS AS A VISUAL-ONLY ANIMATION.

DO NOT FAKE DISTRIBUTED PROCESSING.

DO NOT DISPLAY THE GLB BEFORE THE REQUIRED PROCESSING STAGE.

Preserve the existing QUBRO UI and execute the complete implementation inside the existing repository.

---

## Notes (recorded by Muse, 17 Dec 2026)
- Spec v5 received from the user in chat 17 Dec 2026 ~22:31 IST. Saved verbatim.
- Workflow change: upload (no preview) → CREATE (session + QR) → connect nodes (configurable minimum) → ~45s real preparation/processing with stage progress → top-to-bottom clipping reveal (2D-style) → smooth transition to interactive 3D → scale/rotation/translation controls.
- Preserve the zip-export light UI; genuine distributed vertex transformation; geometry preservation; unsupported GLB features detected/reported.
- Production session/QR still gated on the backend DATABASE_URL blocker; local implementation + tests proceed.
