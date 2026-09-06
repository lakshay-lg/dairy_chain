# NPC navigation authoring

Enter the map or facility you want to edit, press **Shift+G**, and select **NPC Navigation** in the **Editor Mode** dropdown under **World, Road & River Editor**. Its **NPC Navigation & Animation Stops** controls appear in that folder. MCC, MPP, GPP and DC workflows expose their loaded anchors; additional route and facing targets appear when their animation sequences are created.

Navigation authoring is off by default, including in ordinary debug mode. Its gizmo is created on first use; leaving the mode removes and disposes its markers. Normal play skips navigation authoring scans and update wrappers unless you have explicitly edited or imported overrides. Switching environments returns this mode to **Play**.

Select a point from **Animation point**, or click its sphere in the scene. **Focus selected point** opens the editor camera at that point. Drag its translation gizmo or edit **x**, **y**, and **z**. Coordinates are local to the facility/environment root. Lines connect authored path points. Arrows show travel direction or the fixed heading you choose.

Use **Find point / NPC** to filter markers and the dropdown by name. **Point labels** defaults to the selected point to keep the view clear; choose **All** for the full set. **Save status** shows when edits have not been saved to the project. **Shift+G** also exits debug while using the focused editor camera (finish typing in a field first).

**Face travel / target** keeps the animation's normal facing behavior. Turn it off or change **Facing degrees** to use a fixed direction: 0 faces local +Z, 90 faces +X. Editing a shared named anchor affects routes using that anchor. A facing-target point can also be moved to change where an NPC looks during a stopped action.

Workflows pause by default while debug navigation is visible. Uncheck **Pause NPC workflows** to preview animations and discover dynamically created routes. Edited navigation destinations are replanned; existing collision constraints still apply. Choose clear positions away from walls and equipment. Turn debug off to resume normal gameplay.

**Save navigation to project** writes the current edits to `public/assets/scene-edits/npc-navigation.json` through the project's development server (`npm run dev`). Nothing is downloaded. Saving is manual; the game automatically loads the saved layout on startup, even with editor mode disabled. Include this JSON file when committing or deploying the project. Static hosting can load the layout but cannot save changes; failed saves are reported and keep your edits in memory for retry.

**Load navigation JSON** can still import an older downloaded file; press **Save navigation to project** afterward to persist it. Loaded overrides also apply when a facility's workflow is recreated during the session. **Reset selected point** restores that point's authored position and automatic facing; save to persist the reset.

The app spawns directly into the map while preserving existing journey progress. The **⇌** button switches between the main and GCC maps when map switching is available.

Run `npm run test:npc-navigation` for route, heading, and save/load validation.
