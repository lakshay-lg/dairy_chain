/* Design notes — preserved as comments so this file remains valid JavaScript.
UI CHANGES:
joystick is fixed and always visible
the run button should be above the joystick.
move the autopilot to the lower half
move the tap button to enter to the middle right of the screen for android devices and changes the text to simply click to enter

arrow pointing to the target location in objective

mcc animation flow -> single loop should mark completion and should start tanker flow, rest of the animation can continue,
also provide a disclaimer screen when exiting the animation flow early : "you will lose your reward, complete the whole flow to get rewarded" something along these lines but still allow him to exit anyways(make it distinct enough)


watch three approved farmer changes to watch the whole process.(not three batches)
tanker is filled. whenever exiting a building after completion -> reward granted exit the facility to claim the reward(in a pleasing font to attract focus)

make the voice dialogue window slightly more transparent.
remove the voice x/37 part
give the bullet points typewriter effect.

hygience maintained caption increase box size and font size and also make it visible from a distance.
move the 6 creates near the cream seperator area. from it goes to cold storage. them npc move them to cream churner (north of cream churner on ground).
the two of the delivery guy move back, 1 stay back, the iot guy reaches the cream churner iot. cold storage guy will one by one move the crate and put them in cream churner. after 3-5 s, the iot guy will move to boiler tank iot. then it will move to iot between sedementation tank and boiler tank, then it moves to uv filtration iot tank. then from filtration it moves to the packaging iot panelw
the crate should be placed in lowest row of the aisle and the delivery people should be kept idle.

packaging from packaging line:
there are 2 npc here, one moves the packages to the crate while the other one takes the first package and move it to the laboratory.
once enough crate a packed, people from cold storage arrive and picks up the crate at packaging line.
once crate are moved to cold storage, the iot guy back to his initial position marking the completion

upon exiting the gpp, the character should spawn at new THREE.Vector3(-88.1, 1.0, -63.3), facing the other end of the road.

the final truck should end by the other end of the road

iot panels : entry gate -> pasteurizer -> phe -> cream seperator -> cream churner -> motor iot -> b/w sedimentation and boiling tank -> uv filtration -> packaging line -> cold storage iot

try to keep the animation dots along the pipeline only

create a navigation system that basically allow us to adjust all the points and direction the npc is facing while moving during animations in debug mode, show the required stop points in debug mode relevant for animation, I'll move these points accordingly and save them manually.


use double displacement reaction arrow for switching between maps.
remove entry begin journey directly spawn in map.
*/

