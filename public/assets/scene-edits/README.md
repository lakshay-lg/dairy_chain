# Scene edit project files

The local development server writes one JSON file per source scene into this folder.
Each file contains the exact source `sceneId`, stable object-path transforms, and the
road graph/settings for that scene. The editor validates the scene identity before
applying or saving a file.

These JSON files are the authoritative, editable project data. Source GLB files are
never overwritten. Use **Download Edited GLB** in debug mode when a baked copy is
needed for another tool or build pipeline.
