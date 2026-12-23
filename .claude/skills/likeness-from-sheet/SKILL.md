---
name: likeness-from-sheet
description: Make a face, mask, helmet or emblem match its concept picture by tracing measurements into code. Use when a model "does not look like the picture", when a face reads as generic, round or soft, or before modelling any head that has a front and a side view on the sheet.
---

# Matching a face to its picture

A face borrowed from another character and adjusted by eye never becomes the one on the sheet. Measure it. `tools/character/blender/thrall_mask.py` is the worked example: one depth function, every number read from the picture.

## 1. Enlarge and put a grid on it

Cut the head from the sheet, front and side, with **the same rows in both cuts**, enlarge to about 1000 px and draw a line at every tenth. Look at both pictures yourself. Note the scale: picture pixels per unit of the model, from the figure's height.

Correct for the pose first. If the head is thrust forward or lowered on the sheet and the script moves it later, measure in the space before that move.

## 2. Write down curves, not adjectives

| Table | View | Reads |
|---|---|---|
| outline | front | row -> half width; use the unbroken side |
| base | side | row -> how far the middle of the face lies behind the brow, **without** nose and lips |
| nose | side | row -> height above the base |
| rim | side | row -> where the surface ends under hood or hair |
| brow edge | front | column -> row |
| cheek break | front | row -> column where the plane turns inwards |

10 to 20 points each, closer together where the curve turns. Smooth the tables (`soften`): straight pieces show as bands on metal.

Check these positions first, because they decide the likeness: height of the eye line, width of the eyes against the distance between them, underside of the nose, mouth line, widest row, chin width. In the first thrall the eyes sat 0.016 units too high, and nothing done to the materials could hide it.

## 3. One surface

`depth(x, z)` = outline and base joined by a superellipse, then features added in this order: eye hollow with a **hard upper edge**, ball of the eye, nose with a flat ridge and a sharp underside, cheekbone, hollow below it (only if the sheet draws one), temples, lips and seam, chin. Turn it into a distance by dividing by the gradient's length and give it to `plate()`.

- Planes make a face lean: hard on one side, soft on the other. Smooth blends everywhere give a doll.
- Cheeks are full unless the sheet shows a hollow: read the outline at the eyes, nose, mouth and jaw, and let it draw in evenly. A hollow carved by eye, or a jaw much narrower than the cheeks, reads as starvation in the game's light. `cantor_mask.py` is the full-cheeked example.
- The mouth is a groove with two swellings; the expression is in the corners.
- Eye slits, breaks and the outline are cut by a mask function. Draw breaks as polygons from the picture; noise never looks like a real break.
- Put something behind every opening: flesh behind a break, black behind the eyes. Paint the iris on the black surface.

## 4. Draw the shadows too

A painted sheet has ink lines at brow, nose, mouth and cheek. In the game's light they vanish. Trace them as strokes and darken the colour by about half. Trace cracks the same way, with depth.

## 5. Compare

Build the head alone (`THRALL_ONLY=head`) and render front, side and three-quarter at the size of the enlarged cut. Lay them next to the picture and name the three largest differences **in shape**, then in value, then in colour. Correct those three. Repeat until the difference left is style, not shape.

Last, look at it in the game, from the player's camera and in the game's light: colours that match on a white background are often too bright and too saturated there.

## The body: measure the outline before believing a critic

```bash
blender -b --factory-startup -P tools/forge/outline.py -- <concept front.png> <render front.png> <out.png>
```

It scales both figures to one height, prints where every row begins and ends, and paints the concept's surplus red and the model's surplus blue. Turn row differences into units and change the parts that are off, widest first.

A reviewer, human or model, judges against the usual proportions, not against the sheet. The thrall was told to grow his legs by 15%; the rows showed that his legs were right, and that the hood was 32% too wide, the arms 20% too thin and the skirt 17% too deep. Correcting those made him look tall and lean.

- A thin ray or horn that vanishes in one render changes the scale of that view. Compare heights only when both outlines have the same highest point.
- In the side view centre on the head: the offset of back, hips and heels then shows the stoop.
- For close-ups use `views.py --views headfront --head x,y,z,radius` at about 440 px. Rendering the whole figure large is slow.
