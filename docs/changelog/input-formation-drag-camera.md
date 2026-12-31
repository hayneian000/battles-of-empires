## agent/input-formation-drag-camera - formation drag faces away from camera (#22)

- `dragFormation` no longer flips facing to stay near the regiment's
  old facing. The facing side is picked against the camera yaw
  (away from camera, whichever end the drag starts from), re-picked
  while the pointer is within 26px of the press point so long-press
  finger drift cannot lock it backwards, then held for the rest of
  the drag, so swinging the line round turns the facing smoothly
  and can face back at the camera.
  Pure core `dragFacingSide`/`dragLineFacing` in `src/input.ts`.
- Drag arrow cone tip now points the facing way (was rearward),
  drawn with depthTest off so troops/hedges/ground cannot hide it;
  window blur now clears the preview, so the arrow shows only while
  dragging. Plain clicks unchanged.
- New `tests/formation-drag-camera.test.mjs`: real mouse drags at
  camera N/E/S/W both directions, swing continuity, arrow tip vs
  preview facing, cancel/plain-click arrow absence, group drag,
  deployment drag, phone long-press drag including drift opposite
  the drag and up at camera north and south, mouse first-move
  opposite the drag.
